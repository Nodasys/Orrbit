import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { TrackSource } from "livekit-server-sdk";
import jwt from "jsonwebtoken";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { prisma } from "../../lib/prisma.js";
import { createChannel, listChannels } from "../channels/channel.service.js";
import { createGroupConversation, resolveOrCreateDirect } from "../dm/conversation.service.js";
import {
  acceptVoiceCall,
  declineVoiceCall,
  endVoiceCall,
  joinVoiceCall,
  startVoiceCall,
} from "./voice-call.service.js";
import { joinVoiceChannel, moderateVoiceChannel } from "./voice-channel.service.js";

assertDestructiveTestDatabase();

test("voice channels and DM calls enforce access, hierarchy, and durable moderation", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const users = await Promise.all(
    ["owner", "admin", "member", "outsider"].map((name) =>
      prisma.user.create({
        data: {
          email: `voice-${name}-${suffix}@example.invalid`,
          username: `voice_${name}_${suffix}`,
          usernameNormalized: `voice_${name}_${suffix}`,
          displayName: name,
          passwordHash: "integration-test-only",
        },
      }),
    ),
  );
  const [owner, admin, member, outsider] = users;
  assert(owner && admin && member && outsider);
  const workspace = await prisma.workspace.create({
    data: {
      name: "Voice integration",
      slug: `voice-${suffix}`,
      ownerId: owner.id,
      members: {
        create: [
          { userId: owner.id, role: "owner" },
          { userId: admin.id, role: "admin" },
          { userId: member.id, role: "member" },
        ],
      },
    },
  });

  try {
    const publicVoice = await createChannel(owner.id, workspace.id, voiceInput("voice-public"));
    const destination = await createChannel(
      owner.id,
      workspace.id,
      voiceInput("voice-destination"),
    );
    const privateVoice = await createChannel(
      owner.id,
      workspace.id,
      voiceInput("voice-private", "private"),
    );

    const joined = await joinVoiceChannel(member.id, publicVoice.id);
    const publicMediaRoom = await prisma.channel.findUniqueOrThrow({
      where: { id: publicVoice.id },
      select: { mediaRoomId: true },
    });
    assert.equal(joined.scope, "workspace");
    assert.equal(joined.serverUrl, "ws://127.0.0.1:57880");
    assert.equal(joined.permissions.speak, true);
    const grant = decodeVideoGrant(joined.token);
    assert.equal(grant.room, `orrbit-voice-${publicMediaRoom.mediaRoomId}`);
    assert.equal(grant.roomJoin, true);
    assert.notEqual(grant.roomAdmin, true);
    assert.notEqual(grant.roomCreate, true);

    await assert.rejects(joinVoiceChannel(outsider.id, publicVoice.id));
    assert.equal(
      (await listChannels(member.id, workspace.id)).some((item) => item.id === privateVoice.id),
      false,
    );
    assert.equal(
      (await listChannels(admin.id, workspace.id)).some((item) => item.id === privateVoice.id),
      true,
    );
    await assert.rejects(joinVoiceChannel(member.id, privateVoice.id));
    await prisma.channelMember.create({ data: { channelId: privateVoice.id, userId: member.id } });
    assert.equal((await joinVoiceChannel(member.id, privateVoice.id)).channelId, privateVoice.id);

    const muted = await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "server_mute",
      targetUserId: member.id,
    });
    assert.equal(muted.state.serverMuted, true);
    const mutedJoin = await joinVoiceChannel(member.id, publicVoice.id);
    assert.equal(mutedJoin.permissions.speak, false);
    assert.equal(
      (decodeVideoGrant(mutedJoin.token).canPublishSources as number[]).includes(
        TrackSource.MICROPHONE,
      ),
      false,
    );
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "server_unmute",
      targetUserId: member.id,
    });
    assert.equal((await joinVoiceChannel(member.id, publicVoice.id)).permissions.speak, true);
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "server_deafen",
      targetUserId: member.id,
    });
    assert.equal(
      decodeVideoGrant((await joinVoiceChannel(member.id, publicVoice.id)).token).canSubscribe,
      false,
    );
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "server_undeafen",
      targetUserId: member.id,
    });
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "disable_video",
      targetUserId: member.id,
    });
    assert.equal(
      (
        decodeVideoGrant((await joinVoiceChannel(member.id, publicVoice.id)).token)
          .canPublishSources as number[]
      ).includes(TrackSource.CAMERA),
      false,
    );
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "enable_video",
      targetUserId: member.id,
    });
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "disable_screen_share",
      targetUserId: member.id,
    });
    assert.equal(
      (
        decodeVideoGrant((await joinVoiceChannel(member.id, publicVoice.id)).token)
          .canPublishSources as number[]
      ).includes(TrackSource.SCREEN_SHARE),
      false,
    );
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "enable_screen_share",
      targetUserId: member.id,
    });
    await assert.rejects(
      moderateVoiceChannel(admin.id, publicVoice.id, {
        action: "server_mute",
        targetUserId: owner.id,
      }),
    );
    const moved = await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "move",
      targetUserId: member.id,
      destinationChannelId: destination.id,
    });
    assert.equal(moved.destinationChannelId, destination.id);
    await moderateVoiceChannel(owner.id, publicVoice.id, {
      action: "disconnect",
      targetUserId: member.id,
    });
    await assert.rejects(joinVoiceChannel(member.id, publicVoice.id));
    assert.equal(
      await prisma.auditEvent.count({
        where: { workspaceId: workspace.id, action: { startsWith: "voice." } },
      }),
      10,
    );

    const direct = await resolveOrCreateDirect(owner.id, { userId: member.id });
    await prisma.dmMember.updateMany({
      where: { conversationId: direct.id },
      data: { acceptedAt: new Date() },
    });
    const directCall = await startVoiceCall(owner.id, direct.id, "VOICE");
    await assert.rejects(acceptVoiceCall(owner.id, directCall.id));
    await assert.rejects(declineVoiceCall(owner.id, directCall.id));
    assert.equal((await acceptVoiceCall(member.id, directCall.id)).status, "ACTIVE");
    assert.equal((await joinVoiceCall(member.id, directCall.id)).callId, directCall.id);
    assert.equal((await endVoiceCall(owner.id, directCall.id)).status, "ENDED");

    const group = await createGroupConversation(owner.id, {
      memberIds: [admin.id, member.id],
      name: "Voice group",
      historyVisibility: "FROM_JOIN",
    });
    const groupCall = await startVoiceCall(owner.id, group.id, "VIDEO");
    await acceptVoiceCall(admin.id, groupCall.id);
    assert.equal((await joinVoiceCall(member.id, groupCall.id)).permissions.useVideo, true);
    assert.equal((await endVoiceCall(owner.id, groupCall.id)).status, "ENDED");
  } finally {
    await prisma.dmConversation.deleteMany({
      where: { members: { some: { userId: { in: users.map(({ id }) => id) } } } },
    });
    await prisma.workspace.delete({ where: { id: workspace.id } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
  }
});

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

function decodeVideoGrant(token: string): Record<string, unknown> {
  const decoded = jwt.decode(token);
  assert(decoded && typeof decoded === "object" && "video" in decoded);
  return decoded.video as Record<string, unknown>;
}
