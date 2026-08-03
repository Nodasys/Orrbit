import assert from "node:assert/strict";
import test from "node:test";
import { voiceModerationSchema } from "./voice.js";

const targetUserId = "11111111-1111-4111-8111-111111111111";

test("voice moderation requires a destination only for moves", () => {
  assert.equal(
    voiceModerationSchema.parse({ action: "server_mute", targetUserId }).action,
    "server_mute",
  );
  assert.throws(() => voiceModerationSchema.parse({ action: "move", targetUserId }));
  assert.equal(
    voiceModerationSchema.parse({
      action: "move",
      targetUserId,
      destinationChannelId: "22222222-2222-4222-8222-222222222222",
    }).action,
    "move",
  );
});
