import { redis } from "./redis.js";

const IDEMPOTENCY_TTL_SECONDS = 86_400;

function idempotencyKey(userId: string, channelId: string, clientMessageId: string): string {
  return `idempotency:message:${userId}:${channelId}:${clientMessageId}`;
}

export async function getIdempotentMessageId(
  userId: string,
  channelId: string,
  clientMessageId: string,
): Promise<string | null> {
  return redis.get(idempotencyKey(userId, channelId, clientMessageId)).catch(() => null);
}

export async function rememberIdempotentMessageId(
  userId: string,
  channelId: string,
  clientMessageId: string,
  messageId: string,
): Promise<void> {
  await redis
    .set(
      idempotencyKey(userId, channelId, clientMessageId),
      messageId,
      "EX",
      IDEMPOTENCY_TTL_SECONDS,
    )
    .catch(() => undefined);
}
