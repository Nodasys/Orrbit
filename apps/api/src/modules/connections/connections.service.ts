import { randomBytes } from "node:crypto";
import {
  LINKED_ACCOUNT_PROVIDERS,
  type LinkedAccountDTO,
  type LinkedAccountProvider,
  type LinkedAccountProviderDTO,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import type { LinkedAccount } from "@prisma/client";
import { NotFoundError, ServiceUnavailableError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { isPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { redis } from "../../lib/redis.js";
import { emitToUser } from "../../websocket/emitter.js";
import { canSeeConnections } from "../dm/privacy.resolver.js";
import {
  authorizeUrl,
  isProviderAvailable,
  LinkError,
  resolveIdentity,
  steamPersona,
} from "./providers.js";

const STATE_TTL_SECONDS = 10 * 60;
const stateKey = (state: string) => `orrbit:link-state:${state}`;
const NAME_RETRY_SECONDS = 15 * 60;
const nameRetryKey = (accountId: string) => `orrbit:linked-name-retry:${accountId}`;

/**
 * Steam sometimes refuses to give the public name at link time, which leaves the
 * numeric id shown. Ask again in the background, at most every 15 minutes.
 */
function retryMissingNames(rows: LinkedAccount[]): void {
  for (const row of rows) {
    if (row.provider !== "steam" || row.username !== row.externalId) continue;
    void (async () => {
      const claimed = await redis.set(nameRetryKey(row.id), "1", "EX", NAME_RETRY_SECONDS, "NX");
      if (claimed !== "OK") return;
      const name = await steamPersona(row.externalId);
      if (!name || name === row.username) return;
      const { count } = await prisma.linkedAccount.updateMany({
        where: { id: row.id, username: row.externalId },
        data: { username: name },
      });
      if (count > 0) emitToUser(row.userId, SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, {});
    })().catch(() => undefined);
  }
}

export function toLinkedAccountDTO(row: LinkedAccount): LinkedAccountDTO {
  return {
    id: row.id,
    provider: row.provider,
    username: row.username,
    displayName: row.displayName,
    profileUrl: row.profileUrl,
    visible: row.visible,
    linkedAt: row.createdAt.toISOString(),
  };
}

export function listProviders(): LinkedAccountProviderDTO[] {
  return LINKED_ACCOUNT_PROVIDERS.map((provider) => ({
    provider,
    available: isProviderAvailable(provider),
  }));
}

export async function listMine(userId: string): Promise<LinkedAccountDTO[]> {
  const rows = await prisma.linkedAccount.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  retryMissingNames(rows);
  return rows.map(toLinkedAccountDTO);
}

/** Accounts shown on `subjectId`'s profile to `viewerId`. */
export async function listVisible(
  viewerId: string,
  subjectId: string,
): Promise<LinkedAccountDTO[]> {
  if (!(await canSeeConnections(viewerId, subjectId))) return [];
  const rows = await prisma.linkedAccount.findMany({
    where: { userId: subjectId, visible: true },
    orderBy: { createdAt: "asc" },
  });
  retryMissingNames(rows);
  return rows.map(toLinkedAccountDTO);
}

/** Single-use, short-lived, tied to the person who asked: the callback trusts nothing else. */
export async function startLink(userId: string, provider: LinkedAccountProvider): Promise<string> {
  if (!isProviderAvailable(provider)) {
    throw new ServiceUnavailableError(
      "This service is not set up on this server",
      "LINKED_ACCOUNT_PROVIDER_UNAVAILABLE",
    );
  }
  const state = randomBytes(24).toString("base64url");
  await redis.set(stateKey(state), JSON.stringify({ userId, provider }), "EX", STATE_TTL_SECONDS);
  return authorizeUrl(provider, state);
}

async function takeState(state: string): Promise<{ userId: string; provider: string } | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(state)) return null;
  const [[, raw]] = (await redis.multi().get(stateKey(state)).del(stateKey(state)).exec()) as [
    [unknown, string | null],
    unknown,
  ];
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { userId: string; provider: string };
  } catch {
    return null;
  }
}

export type LinkOutcome =
  | { ok: true; account: LinkedAccountDTO }
  | { ok: false; reason: LinkError["reason"] | "expired" | "taken" };

export async function completeLink(
  provider: LinkedAccountProvider,
  query: Record<string, string | undefined>,
): Promise<LinkOutcome> {
  const state = typeof query.state === "string" ? query.state : "";
  const pending = await takeState(state);
  if (!pending || pending.provider !== provider) return { ok: false, reason: "expired" };

  let identity: Awaited<ReturnType<typeof resolveIdentity>>;
  try {
    identity = await resolveIdentity(provider, query, state);
  } catch (error) {
    if (error instanceof LinkError) return { ok: false, reason: error.reason };
    throw error;
  }

  const owner = await prisma.linkedAccount.findUnique({
    where: { provider_externalId: { provider, externalId: identity.externalId } },
    select: { userId: true },
  });
  if (owner && owner.userId !== pending.userId) return { ok: false, reason: "taken" };

  try {
    const row = await prisma.linkedAccount.upsert({
      where: { userId_provider: { userId: pending.userId, provider } },
      create: { userId: pending.userId, provider, ...identity },
      update: { ...identity },
    });
    emitToUser(pending.userId, SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, {});
    return { ok: true, account: toLinkedAccountDTO(row) };
  } catch (error) {
    if (isPrismaUniqueViolation(error)) return { ok: false, reason: "taken" };
    throw error;
  }
}

export async function setVisible(
  userId: string,
  accountId: string,
  visible: boolean,
): Promise<LinkedAccountDTO> {
  const row = await prisma.linkedAccount.findFirst({ where: { id: accountId, userId } });
  if (!row) throw new NotFoundError("Linked account not found");
  const updated = await prisma.linkedAccount.update({ where: { id: row.id }, data: { visible } });
  emitToUser(userId, SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, {});
  return toLinkedAccountDTO(updated);
}

export async function unlink(userId: string, accountId: string): Promise<void> {
  const { count } = await prisma.linkedAccount.deleteMany({ where: { id: accountId, userId } });
  if (count === 0) throw new NotFoundError("Linked account not found");
  emitToUser(userId, SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, {});
}
