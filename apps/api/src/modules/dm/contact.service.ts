import {
  type ContactDTO,
  DM_LIMITS,
  directParticipantKey,
  NOTIFICATION_TYPES,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { createNotification } from "../notifications/notification.service.js";
import { getBlockState } from "./dm-access.js";
import { emitDmContactUpdated, emitDmRelationshipUpdated } from "./dm-emitter.js";
import { toDmUserSummary } from "./dm-mapper.js";
import {
  canSeePresence,
  canSendContactRequest as privacyAllowsContactRequest,
} from "./privacy.resolver.js";
import * as redisPresence from "../../websocket/presence.js";

const userSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  customStatus: true,
  presenceStatus: true,
} as const;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function error(status: number, code: string, message: string): AppError {
  return new AppError(status, code, message);
}

function toContact(
  row: {
    id: string;
    ownerId: string;
    peerId: string;
    status: "pending" | "accepted" | "declined";
    createdAt: Date;
  },
  viewerId: string,
  other: SelectedUser,
  showPresence: boolean,
  effectivePresence: string | null = null,
): ContactDTO {
  return {
    id: row.id,
    userId: other.id,
    user: toDmUserSummary(other, null, showPresence, effectivePresence),
    status: row.status,
    direction:
      row.status === "accepted" ? "accepted" : row.ownerId === viewerId ? "outgoing" : "incoming",
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listContacts(userId: string): Promise<{
  contacts: ContactDTO[];
  incoming: ContactDTO[];
  outgoing: ContactDTO[];
}> {
  const rows = await prisma.contactRelationship.findMany({
    where: {
      OR: [{ ownerId: userId }, { peerId: userId }],
      status: { in: ["pending", "accepted"] },
    },
    include: {
      owner: { select: userSelect },
      peer: { select: userSelect },
    },
    orderBy: { updatedAt: "desc" },
  });

  const contacts: ContactDTO[] = [];
  const incoming: ContactDTO[] = [];
  const outgoing: ContactDTO[] = [];
  const visibleRows = await Promise.all(
    rows.map(async (row) => ({
      row,
      showPresence: await canSeePresence(userId, row.ownerId === userId ? row.peerId : row.ownerId),
    })),
  );
  const displayStatuses = await redisPresence.getDisplayStatuses(
    rows.map((r) => (r.ownerId === userId ? r.peerId : r.ownerId)),
  );
  for (const { row, showPresence } of visibleRows) {
    const targetId = row.ownerId === userId ? row.peerId : row.ownerId;
    const dto = toContact(
      row,
      userId,
      row.ownerId === userId ? row.peer : row.owner,
      showPresence,
      showPresence ? displayStatuses[targetId] : null,
    );
    if (dto.direction === "accepted") contacts.push(dto);
    else if (dto.direction === "incoming") incoming.push(dto);
    else outgoing.push(dto);
  }
  return { contacts, incoming, outgoing };
}

export async function sendContactRequest(userId: string, peerId: string): Promise<ContactDTO> {
  if (userId === peerId) {
    throw error(400, "CANNOT_ADD_SELF", "Cannot add yourself");
  }

  const [peer, blocks] = await Promise.all([
    prisma.user.findFirst({
      where: {
        id: peerId,
        accountState: "active",
        deletedAt: null,
        disabledAt: null,
      },
      select: userSelect,
    }),
    getBlockState(userId, peerId),
  ]);
  if (!peer) throw error(404, "USER_NOT_FOUND", "User not found");
  if (blocks.blockedByMe || blocks.blockedMe) {
    throw error(403, "USER_BLOCKED", "This interaction is unavailable");
  }
  if (!(await privacyAllowsContactRequest(userId, peerId))) {
    throw error(403, "CONTACT_REQUEST_NOT_ALLOWED", "This user is not accepting contact requests");
  }

  const pairKey = directParticipantKey(userId, peerId);
  const existing = await prisma.contactRelationship.findUnique({ where: { pairKey } });
  if (existing?.status === "accepted") {
    return toContact(existing, userId, peer, await canSeePresence(userId, peerId));
  }
  if (existing?.status === "pending") {
    if (existing.ownerId === peerId) {
      return acceptContactRequest(userId, existing.id);
    }
    return toContact(existing, userId, peer, await canSeePresence(userId, peerId));
  }
  if (existing?.status === "declined") {
    const retryAt =
      existing.updatedAt.getTime() + DM_LIMITS.REQUEST_COOLDOWN_HOURS * 60 * 60 * 1000;
    if (retryAt > Date.now()) {
      throw error(
        429,
        "CONTACT_REQUEST_RATE_LIMITED",
        "Please wait before sending another request",
      );
    }
  }

  let row;
  try {
    row = existing
      ? await prisma.contactRelationship.update({
          where: { id: existing.id },
          data: {
            ownerId: userId,
            peerId,
            status: "pending",
            acceptedAt: null,
          },
        })
      : await prisma.contactRelationship.create({
          data: { pairKey, ownerId: userId, peerId, status: "pending" },
        });
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === "P2002") {
      return sendContactRequest(userId, peerId);
    }
    throw cause;
  }

  await createNotification({
    userId: peerId,
    type: NOTIFICATION_TYPES.DM_CONTACT_REQUEST,
    actorUserId: userId,
    preview: "sent you a contact request",
    deduplicationKey: `contact-request:${row.id}:${row.updatedAt.getTime()}`,
    metadata: { fromUserId: userId },
  });

  const dto = toContact(row, userId, peer, await canSeePresence(userId, peerId));
  emitDmContactUpdated(userId, dto);
  emitDmContactUpdated(peerId, { ...dto, direction: "incoming" });
  emitDmRelationshipUpdated(userId, { peerId, relationship: "outgoing_request" });
  emitDmRelationshipUpdated(peerId, { peerId: userId, relationship: "incoming_request" });
  return dto;
}

export async function acceptContactRequest(userId: string, requestId: string): Promise<ContactDTO> {
  const row = await prisma.contactRelationship.findUnique({
    where: { id: requestId },
    include: { owner: { select: userSelect }, peer: { select: userSelect } },
  });
  if (!row || row.peerId !== userId) {
    throw new NotFoundError("Contact request not found");
  }
  if (row.status !== "accepted") {
    const [updated] = await prisma.$transaction([
      prisma.contactRelationship.updateMany({
        where: { id: requestId, peerId: userId, status: "pending" },
        data: { status: "accepted", acceptedAt: new Date() },
      }),
      prisma.notification.deleteMany({
        where: {
          userId,
          actorUserId: row.ownerId,
          type: "DM_CONTACT_REQUEST",
          readAt: null,
        },
      }),
    ]);
    if (updated.count === 0) {
      throw error(409, "RELATIONSHIP_CONFLICT", "Contact request changed");
    }

    await createNotification({
      userId: row.ownerId,
      type: NOTIFICATION_TYPES.DM_CONTACT_ACCEPTED,
      actorUserId: userId,
      preview: "accepted your contact request",
      deduplicationKey: `contact-accepted:${row.id}`,
      metadata: { fromUserId: userId },
    });
  }

  const dto = toContact(
    { ...row, status: "accepted" },
    userId,
    row.owner,
    await canSeePresence(userId, row.ownerId),
  );
  const ownerDto = toContact(
    { ...row, status: "accepted" },
    row.ownerId,
    row.peer,
    await canSeePresence(row.ownerId, userId),
  );
  emitDmContactUpdated(userId, dto);
  emitDmContactUpdated(row.ownerId, ownerDto);
  emitDmRelationshipUpdated(userId, { peerId: row.ownerId, relationship: "contact" });
  emitDmRelationshipUpdated(row.ownerId, { peerId: userId, relationship: "contact" });
  return dto;
}

export async function declineContactRequest(userId: string, requestId: string): Promise<void> {
  const row = await prisma.contactRelationship.findUnique({ where: { id: requestId } });
  if (!row || row.peerId !== userId || row.status !== "pending") {
    throw new NotFoundError("Contact request not found");
  }
  await prisma.$transaction([
    prisma.contactRelationship.update({
      where: { id: requestId },
      data: { status: "declined" },
    }),
    prisma.notification.deleteMany({
      where: {
        userId,
        actorUserId: row.ownerId,
        type: "DM_CONTACT_REQUEST",
        readAt: null,
      },
    }),
  ]);
  emitDmRelationshipUpdated(userId, { peerId: row.ownerId, relationship: "none" });
  emitDmRelationshipUpdated(row.ownerId, { peerId: userId, relationship: "none" });
}

export async function cancelContactRequest(userId: string, requestId: string): Promise<void> {
  const row = await prisma.contactRelationship.findUnique({ where: { id: requestId } });
  if (!row || row.ownerId !== userId || row.status !== "pending") {
    throw new NotFoundError("Contact request not found");
  }
  await prisma.$transaction([
    prisma.contactRelationship.delete({ where: { id: requestId } }),
    prisma.notification.deleteMany({
      where: {
        userId: row.peerId,
        actorUserId: userId,
        type: "DM_CONTACT_REQUEST",
        readAt: null,
      },
    }),
  ]);
  emitDmRelationshipUpdated(userId, { peerId: row.peerId, relationship: "none" });
  emitDmRelationshipUpdated(row.peerId, { peerId: userId, relationship: "none" });
}

export async function removeContact(userId: string, peerId: string): Promise<void> {
  const pairKey = directParticipantKey(userId, peerId);
  await prisma.contactRelationship.deleteMany({
    where: { pairKey, status: "accepted" },
  });
  emitDmRelationshipUpdated(userId, { peerId, relationship: "none" });
  emitDmRelationshipUpdated(peerId, { peerId: userId, relationship: "none" });
}
