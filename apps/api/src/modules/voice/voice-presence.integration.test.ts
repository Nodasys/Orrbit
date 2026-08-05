import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { createChannel } from "../channels/channel.service.js";
import {
  addVoiceParticipant,
  getChannelVoicePresence,
  getWorkspaceVoicePresence,
  removeVoiceParticipant,
} from "./voice-presence.service.js";
import { workspaceRoomName } from "./livekit.service.js";

assertDestructiveTestDatabase();

function voiceInput(name: string, type: "public" | "private" = "public") {
  return {
    name,
    topic: null,
    type,
    kind: "VOICE" as const,
    categoryId: null,
    position: 0,
    userLimit: 8,
    voiceBitrate: 64_000,
    voiceRegion: null,
    videoEnabled: true,
    screenShareEnabled: true,
    textChannelId: null,
  };
}

test("workspace voice presence is authorized, revised, and batchable", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const [owner, member, outsider] = await Promise.all(
    ["owner", "member", "outsider"].map((name) =>
      prisma.user.create({
        data: {
          email: `voice-presence-${name}-${suffix}@example.invalid`,
          username: `vp_${name}_${suffix}`,
          usernameNormalized: `vp_${name}_${suffix}`,
          displayName: name,
          passwordHash: "integration-test-only",
        },
      }),
    ),
  );
  assert(owner && member && outsider);

  const workspace = await prisma.workspace.create({
    data: {
      name: "Voice presence",
      slug: `vp-${suffix}`,
      ownerId: owner.id,
      members: {
        create: [
          { userId: owner.id, role: "owner" },
          { userId: member.id, role: "member" },
        ],
      },
    },
  });

  try {
    const publicVoice = await createChannel(owner.id, workspace.id, voiceInput("voice-public"));
    const privateVoice = await createChannel(
      owner.id,
      workspace.id,
      voiceInput("voice-private", "private"),
    );
    const text = await createChannel(owner.id, workspace.id, {
      name: "general",
      topic: null,
      type: "public",
      kind: "TEXT",
      categoryId: null,
      position: 0,
      userLimit: null,
      voiceBitrate: 64_000,
      voiceRegion: null,
      videoEnabled: true,
      screenShareEnabled: true,
      textChannelId: null,
    });

    const publicRoom = await prisma.channel.findUniqueOrThrow({
      where: { id: publicVoice.id },
      select: { mediaRoomId: true },
    });
    assert(publicRoom.mediaRoomId);
    await addVoiceParticipant(workspaceRoomName(publicRoom.mediaRoomId), member.id);

    const privateRoom = await prisma.channel.findUniqueOrThrow({
      where: { id: privateVoice.id },
      select: { mediaRoomId: true },
    });
    assert(privateRoom.mediaRoomId);
    await addVoiceParticipant(workspaceRoomName(privateRoom.mediaRoomId), owner.id);

    const memberSnapshot = await getWorkspaceVoicePresence(member.id, workspace.id);
    assert.equal(
      memberSnapshot.channels.some((channel) => channel.channelId === text.id),
      false,
    );
    const publicPresence = memberSnapshot.channels.find(
      (channel) => channel.channelId === publicVoice.id,
    );
    assert(publicPresence);
    assert.equal(publicPresence.participantCount, 1);
    assert.ok(publicPresence.revision >= 1);
    assert.equal(publicPresence.participants[0]?.userId, member.id);
    assert.equal(publicPresence.participants[0]?.username, member.username);
    assert.equal(
      memberSnapshot.channels.some((channel) => channel.channelId === privateVoice.id),
      false,
      "private voice roster must not leak to unauthorized members",
    );

    await assert.rejects(getChannelVoicePresence(member.id, privateVoice.id));
    await assert.rejects(getWorkspaceVoicePresence(outsider.id, workspace.id));

    const beforeLeave = publicPresence.revision;
    await removeVoiceParticipant(workspaceRoomName(publicRoom.mediaRoomId), member.id);
    const after = await getChannelVoicePresence(owner.id, publicVoice.id);
    assert.equal(after.participants.length, 0);
    assert.ok(after.revision > beforeLeave);
  } finally {
    await prisma.workspace.delete({ where: { id: workspace.id } }).catch(() => undefined);
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, member.id, outsider.id] } },
    });
  }
});
