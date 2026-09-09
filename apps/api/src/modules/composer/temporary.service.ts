import { randomBytes } from "node:crypto";
import type {
  TemporaryOpenResultDTO,
  TemporaryPolicyDTO,
  TemporaryPolicyInput,
} from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { emitToUser } from "../../websocket/emitter.js";
import { requireActiveDmMember } from "../dm/dm-access.js";

const accessTokens = new Map<string, { policyId: string; viewerId: string; expiresAt: number }>();

function toPolicyDTO(
  row: {
    id: string;
    kind: TemporaryPolicyInput["kind"];
    durationSec: number | null;
    timerStartsOn: string;
    state: TemporaryPolicyDTO["state"];
    expiresAt: Date | null;
  },
  viewerHasOpened: boolean,
  canOpen: boolean,
): TemporaryPolicyDTO {
  return {
    id: row.id,
    kind: row.kind,
    durationSec: row.durationSec,
    timerStartsOn: row.timerStartsOn === "first_view" ? "first_view" : "send",
    state: row.state,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    viewerHasOpened,
    canOpen,
    externalCaptureDisclaimer: true,
  };
}

export async function createTemporaryPolicyForMessage(opts: {
  authorId: string;
  channelMessageId?: string;
  dmMessageId?: string;
  temporary: TemporaryPolicyInput;
}): Promise<TemporaryPolicyDTO> {
  if (!env.TEMPORARY_MESSAGES_ENABLED) {
    throw new BadRequestError("Temporary messages are disabled");
  }
  if (opts.temporary.kind === "view_once" && !env.VIEW_ONCE_ENABLED) {
    throw new BadRequestError("View-once media is disabled");
  }
  if (
    opts.temporary.durationSec != null &&
    opts.temporary.durationSec > env.TEMPORARY_MESSAGE_MAX_LIFETIME
  ) {
    throw new BadRequestError("Temporary duration exceeds server limit");
  }

  const timerStartsOn = opts.temporary.kind === "expire_after_first_view" ? "first_view" : "send";
  const expiresAt =
    timerStartsOn === "send" && opts.temporary.durationSec
      ? new Date(Date.now() + opts.temporary.durationSec * 1000)
      : null;

  const row = await prisma.temporaryMessagePolicy.create({
    data: {
      authorId: opts.authorId,
      channelMessageId: opts.channelMessageId ?? null,
      dmMessageId: opts.dmMessageId ?? null,
      kind: opts.temporary.kind,
      durationSec: opts.temporary.durationSec ?? null,
      timerStartsOn,
      state: "active",
      expiresAt,
    },
  });

  return toPolicyDTO(row, false, true);
}

export async function getTemporaryPolicyForMessage(opts: {
  viewerId: string;
  channelMessageId?: string;
  dmMessageId?: string;
}): Promise<TemporaryPolicyDTO | null> {
  const row = await prisma.temporaryMessagePolicy.findFirst({
    where: {
      channelMessageId: opts.channelMessageId ?? undefined,
      dmMessageId: opts.dmMessageId ?? undefined,
    },
    include: {
      views: { where: { viewerId: opts.viewerId }, take: 1 },
    },
  });
  if (!row) return null;

  const viewerHasOpened = row.views.length > 0;
  const expired =
    row.state === "expired" ||
    row.state === "deleted" ||
    row.state === "pending_deletion" ||
    (row.expiresAt != null && row.expiresAt <= new Date());
  const canOpen =
    !expired &&
    (row.kind !== "view_once" ||
      (!viewerHasOpened && row.authorId !== opts.viewerId
        ? !viewerHasOpened
        : row.authorId === opts.viewerId || !viewerHasOpened));

  // Sender may preview without consuming; recipients get one open for view_once.
  const recipientCanOpen =
    !expired && (row.authorId === opts.viewerId || row.kind !== "view_once" || !viewerHasOpened);

  return toPolicyDTO(row, viewerHasOpened, recipientCanOpen && canOpen);
}

/** Atomically consume a view-once / first-view open for an authorized recipient. */
export async function openTemporaryMedia(
  viewerId: string,
  policyId: string,
  sessionId?: string,
): Promise<TemporaryOpenResultDTO> {
  if (!env.TEMPORARY_MESSAGES_ENABLED) {
    throw new BadRequestError("Temporary messages are disabled");
  }

  const existingPolicy = await prisma.temporaryMessagePolicy.findUnique({
    where: { id: policyId },
    select: {
      id: true,
      authorId: true,
      channelMessage: { select: { channelId: true } },
      dmMessage: { select: { conversationId: true } },
    },
  });
  if (!existingPolicy) throw new NotFoundError("Temporary media not found");

  // Membership gate before any view consumption (prevents burn IDOR).
  if (existingPolicy.channelMessage) {
    await requireChannelAccess(viewerId, existingPolicy.channelMessage.channelId);
  } else if (existingPolicy.dmMessage) {
    await requireActiveDmMember(viewerId, existingPolicy.dmMessage.conversationId);
  } else if (existingPolicy.authorId !== viewerId) {
    throw new NotFoundError("Temporary media not found");
  }

  const result = await prisma.$transaction(async (tx) => {
    const policy = await tx.temporaryMessagePolicy.findUnique({
      where: { id: policyId },
    });
    if (!policy) throw new NotFoundError("Temporary media not found");
    if (
      policy.state === "expired" ||
      policy.state === "deleted" ||
      policy.state === "pending_deletion"
    ) {
      throw new ForbiddenError("Temporary media has expired");
    }
    if (policy.expiresAt && policy.expiresAt <= new Date()) {
      await tx.temporaryMessagePolicy.update({
        where: { id: policyId },
        data: { state: "expired" },
      });
      throw new ForbiddenError("Temporary media has expired");
    }

    // Sender preview does not consume recipient access.
    if (policy.authorId === viewerId) {
      return { policy, consumed: false, viewerHasOpened: false };
    }

    const existing = await tx.temporaryMessageView.findUnique({
      where: { policyId_viewerId: { policyId, viewerId } },
    });
    if (existing && policy.kind === "view_once") {
      throw new ForbiddenError("View-once media already opened");
    }

    if (!existing) {
      await tx.temporaryMessageView.create({
        data: { policyId, viewerId, sessionId: sessionId ?? null },
      });
    }

    let nextState = policy.state;
    let expiresAt = policy.expiresAt;
    let firstViewedAt = policy.firstViewedAt;

    if (!firstViewedAt) {
      firstViewedAt = new Date();
      if (policy.timerStartsOn === "first_view" && policy.durationSec) {
        expiresAt = new Date(Date.now() + policy.durationSec * 1000);
      }
    }

    if (policy.kind === "view_once") {
      nextState = "opened";
    } else if (policy.kind === "expire_after_first_view") {
      nextState = "partially_viewed";
    }

    const updated = await tx.temporaryMessagePolicy.update({
      where: { id: policyId },
      data: {
        state: nextState,
        firstViewedAt,
        expiresAt,
      },
    });

    return { policy: updated, consumed: true, viewerHasOpened: true };
  });

  const token = randomBytes(24).toString("hex");
  const accessExpiresAt = new Date(Date.now() + 60_000);
  accessTokens.set(token, {
    policyId,
    viewerId,
    expiresAt: accessExpiresAt.getTime(),
  });

  emitToUser(viewerId, SOCKET_EVENTS.TEMPORARY_MESSAGE_OPENED, {
    policyId,
    viewerId,
  });

  return {
    policy: toPolicyDTO(result.policy, result.viewerHasOpened, false),
    accessToken: token,
    accessExpiresAt: accessExpiresAt.toISOString(),
  };
}

export function consumeTemporaryAccessToken(
  token: string,
  viewerId: string,
  policyId: string,
): boolean {
  const entry = accessTokens.get(token);
  if (!entry) return false;
  if (entry.viewerId !== viewerId || entry.policyId !== policyId) return false;
  if (entry.expiresAt < Date.now()) {
    accessTokens.delete(token);
    return false;
  }
  return true;
}

export async function expireTemporaryPolicies(): Promise<number> {
  const now = new Date();
  const due = await prisma.temporaryMessagePolicy.findMany({
    where: {
      state: { in: ["active", "opened", "partially_viewed"] },
      expiresAt: { lte: now },
    },
    take: 100,
  });

  let count = 0;
  for (const policy of due) {
    await prisma.temporaryMessagePolicy.update({
      where: { id: policy.id },
      data: { state: "expired" },
    });
    if (policy.authorId) {
      emitToUser(policy.authorId, SOCKET_EVENTS.TEMPORARY_MESSAGE_EXPIRED, {
        policyId: policy.id,
      });
    }
    count += 1;
  }
  return count;
}
