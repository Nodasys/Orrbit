import { redis } from "../../lib/redis.js";
import { DM_LIMITS } from "@orrbit/shared";
import { requireActiveDmMember } from "./dm-access.js";
import { emitDmTyping } from "./dm-emitter.js";
import { shouldSendTyping } from "./privacy.resolver.js";

function typingKey(conversationId: string): string {
  return `dm:typing:${conversationId}`;
}

export async function setDmTyping(
  userId: string,
  conversationId: string,
  typing: boolean,
): Promise<void> {
  const member = await requireActiveDmMember(userId, conversationId);
  if (!member.acceptedAt) return;
  if (!(await shouldSendTyping(userId))) return;

  const key = typingKey(conversationId);
  if (typing) {
    await redis.hset(key, userId, String(Date.now()));
    await redis.expire(key, DM_LIMITS.TYPING_TTL_SECONDS);
  } else {
    await redis.hdel(key, userId);
  }

  const all = await redis.hgetall(key);
  const now = Date.now();
  const userIds = Object.entries(all)
    .filter(([, ts]) => now - Number(ts) < DM_LIMITS.TYPING_TTL_SECONDS * 1000)
    .map(([id]) => id);

  emitDmTyping(conversationId, typing, { conversationId, userIds });
}

export async function clearDmTypingOnDisconnect(userId: string): Promise<void> {
  // Best-effort: clear from conversations the user recently typed in is expensive;
  // clients expire stale typing via TTL. No-op here is acceptable.
  void userId;
}
