import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";

test("participant tokens are short-lived, room-scoped, and non-administrative", async () => {
  process.env.DATABASE_URL = "postgresql://voice_test:voice_test@127.0.0.1:5432/voice_test";
  process.env.REDIS_URL = "redis://127.0.0.1:6379";
  process.env.JWT_ACCESS_SECRET = "voice-test-access-secret-0123456789abcdef";
  process.env.JWT_REFRESH_SECRET = "voice-test-refresh-secret-0123456789abcdef";
  process.env.VOICE_ENABLED = "true";
  process.env.LIVEKIT_API_KEY = "LKtestvoice01";
  process.env.LIVEKIT_API_SECRET =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  process.env.VOICE_TOKEN_TTL_SECONDS = "300";
  const { createParticipantToken, workspaceRoomName } = await import("./livekit.service.js");
  const room = workspaceRoomName("11111111-1111-4111-8111-111111111111");
  const issued = await createParticipantToken({
    room,
    userId: "22222222-2222-4222-8222-222222222222",
    displayName: "Test user",
    avatarUrl: null,
    canSpeak: true,
    canSubscribe: true,
    canUseVideo: false,
    canShareScreen: false,
    canStreamAudio: false,
    metadata: { scope: "workspace" },
  });
  const payload = jwt.decode(issued.token) as jwt.JwtPayload & {
    video: Record<string, unknown>;
  };
  assert.equal(payload.sub, "22222222-2222-4222-8222-222222222222");
  assert.equal(payload.video.room, room);
  assert.equal(payload.video.roomJoin, true);
  assert.notEqual(payload.video.roomCreate, true);
  assert.notEqual(payload.video.roomAdmin, true);
  assert.equal((payload.exp ?? 0) - (payload.nbf ?? 0), 300);
});
