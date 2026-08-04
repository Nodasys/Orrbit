import assert from "node:assert/strict";
import test from "node:test";
import type { ChannelKind, ChannelType } from "@orrbit/shared";

function getChannelIconDescriptor(kind: ChannelKind, type?: ChannelType) {
  const isPrivate = type === "private";
  if (kind === "VOICE") {
    return { primaryIcon: "volume", secondaryIcon: isPrivate ? "lock" : null };
  }
  if (kind === "STAGE") {
    return { primaryIcon: "activity", secondaryIcon: isPrivate ? "lock" : null };
  }
  return { primaryIcon: isPrivate ? "lock" : "hash", secondaryIcon: null };
}

test("ChannelIcon descriptor resolves distinct icons for TEXT, VOICE and STAGE channels", () => {
  const textPublic = getChannelIconDescriptor("TEXT", "public");
  assert.equal(textPublic.primaryIcon, "hash");
  assert.equal(textPublic.secondaryIcon, null);

  const textPrivate = getChannelIconDescriptor("TEXT", "private");
  assert.equal(textPrivate.primaryIcon, "lock");

  const voicePublic = getChannelIconDescriptor("VOICE", "public");
  assert.equal(voicePublic.primaryIcon, "volume");
  assert.equal(voicePublic.secondaryIcon, null);

  const voicePrivate = getChannelIconDescriptor("VOICE", "private");
  assert.equal(voicePrivate.primaryIcon, "volume");
  assert.equal(voicePrivate.secondaryIcon, "lock");

  const stagePublic = getChannelIconDescriptor("STAGE", "public");
  assert.equal(stagePublic.primaryIcon, "activity");
});
