import { createHash } from "node:crypto";
import { BadRequestError } from "./errors.js";
import { enforceDualRateLimit, enforceRateLimit, rateLimitKey } from "./rate-limit.js";

export async function enforceMessageAbuse(input: {
  userId: string;
  scopeId: string;
  content?: string | null;
  mentionCount?: number;
}): Promise<void> {
  if ((input.mentionCount ?? 0) > 20) throw new BadRequestError("Too many mentions");
  await enforceDualRateLimit(
    rateLimitKey("message-send", input.userId),
    { limit: 15, windowSeconds: 10 },
    { limit: 120, windowSeconds: 300 },
    "MESSAGE_RATE_LIMITED",
  );

  const normalized = input.content?.trim().replace(/\s+/g, " ").toLowerCase();
  if (normalized && normalized.length >= 4) {
    const digest = createHash("sha256").update(normalized).digest("hex");
    await enforceRateLimit(
      rateLimitKey("message-duplicate", `${input.userId}:${input.scopeId}:${digest}`),
      3,
      300,
      "DUPLICATE_MESSAGE_RATE_LIMITED",
    );
  }
}
