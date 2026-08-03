import {
  type VoiceChannelPresenceDTO,
  type VoicePresenceParticipantDTO,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { AppError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireChannelPermission } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { emitVoicePresenceUpdated } from "../../websocket/emitter.js";
import { dmCallRoomName, workspaceRoomName } from "./livekit.service.js";

const PARTICIPANT_TTL_SECONDS = 90;
const membersKey = (room: string) => `voice:room:${room}:members`;
const participantKey = (room: string, userId: string) => `voice:room:${room}:participant:${userId}`;

const DEFAULT_MEDIA_STATE = {
  microphonePublished: false,
  cameraPublished: false,
  screenSharePublished: false,
  screenShareAudioPublished: false,
  speaking: false,
  connectionQuality: "unknown" as const,
};

export async function upsertVoiceParticipant(
  room: string,
  participant: VoicePresenceParticipantDTO,
): Promise<void> {
  await redis
    .multi()
    .sadd(membersKey(room), participant.userId)
    .set(
      participantKey(room, participant.userId),
      JSON.stringify(participant),
      "EX",
      PARTICIPANT_TTL_SECONDS,
    )
    .expire(membersKey(room), PARTICIPANT_TTL_SECONDS * 2)
    .exec();
}

export async function addVoiceParticipant(room: string, userId: string): Promise<void> {
  const [user, moderation] = await Promise.all([
    prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { displayName: true, username: true, avatarUrl: true },
    }),
    loadModerationForRoom(room, userId),
  ]);
  if (!user) return;
  await upsertVoiceParticipant(room, {
    userId,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl,
    ...DEFAULT_MEDIA_STATE,
    ...moderation,
    joinedAt: new Date().toISOString(),
  });
  await publishWorkspacePresence(room);
}

export async function patchVoiceParticipant(
  room: string,
  userId: string,
  patch: Partial<VoicePresenceParticipantDTO>,
): Promise<void> {
  const raw = await redis.get(participantKey(room, userId));
  if (!raw) {
    await addVoiceParticipant(room, userId);
  }
  const currentRaw = await redis.get(participantKey(room, userId));
  if (!currentRaw) return;
  const current = JSON.parse(currentRaw) as VoicePresenceParticipantDTO;
  const moderation = await loadModerationForRoom(room, userId);
  await upsertVoiceParticipant(room, { ...current, ...patch, ...moderation });
  await publishWorkspacePresence(room);
}

export async function removeVoiceParticipant(room: string, userId: string): Promise<void> {
  await redis.multi().srem(membersKey(room), userId).del(participantKey(room, userId)).exec();
  await publishWorkspacePresence(room);
}

export async function clearVoiceRoom(room: string): Promise<void> {
  const members = await redis.smembers(membersKey(room));
  if (members.length > 0) {
    await redis.del(...members.map((userId) => participantKey(room, userId)));
  }
  await redis.del(membersKey(room));
  await publishWorkspacePresence(room);
}

export async function listVoiceRoomParticipants(
  room: string,
): Promise<VoicePresenceParticipantDTO[]> {
  const members = await redis.smembers(membersKey(room));
  if (members.length === 0) return [];
  const values = await redis.mget(...members.map((userId) => participantKey(room, userId)));
  const stale: string[] = [];
  const participants: VoicePresenceParticipantDTO[] = [];
  values.forEach((value, index) => {
    if (!value) {
      const member = members[index];
      if (member) stale.push(member);
      return;
    }
    try {
      participants.push(JSON.parse(value) as VoicePresenceParticipantDTO);
    } catch {
      const member = members[index];
      if (member) stale.push(member);
    }
  });
  if (stale.length > 0) await redis.srem(membersKey(room), ...stale);
  return participants.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

export async function getChannelVoicePresence(
  userId: string,
  channelId: string,
): Promise<VoiceChannelPresenceDTO> {
  await requireChannelPermission(userId, channelId, WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL);
  const channel = await prisma.channel.findFirst({
    where: { id: channelId, deletedAt: null, kind: { in: ["VOICE", "STAGE"] } },
    select: { mediaRoomId: true },
  });
  if (!channel?.mediaRoomId) throw new NotFoundError("Voice channel not found");
  return {
    channelId,
    participants: await listVoiceRoomParticipants(workspaceRoomName(channel.mediaRoomId)),
  };
}

export async function resolveRoom(input: {
  channelId?: string | null;
  callId?: string | null;
}): Promise<string> {
  if (input.channelId) {
    const channel = await prisma.channel.findFirst({
      where: { id: input.channelId, deletedAt: null, kind: { in: ["VOICE", "STAGE"] } },
      select: { mediaRoomId: true },
    });
    if (!channel?.mediaRoomId) throw new NotFoundError("Voice channel not found");
    return workspaceRoomName(channel.mediaRoomId);
  }
  if (input.callId) {
    const call = await prisma.voiceCall.findFirst({
      where: { id: input.callId, status: { in: ["RINGING", "ACTIVE"] } },
      select: { mediaRoomId: true },
    });
    if (!call) throw new NotFoundError("Call not found");
    return dmCallRoomName(call.mediaRoomId);
  }
  throw new ForbiddenError("A voice channel or call is required");
}

export async function updateVoiceClientState(
  userId: string,
  input: {
    channelId?: string | null;
    callId?: string | null;
    speaking: boolean;
    connectionQuality: VoicePresenceParticipantDTO["connectionQuality"];
  },
): Promise<void> {
  if (input.channelId) {
    await requireChannelPermission(userId, input.channelId, WORKSPACE_PERMISSIONS.CONNECT_VOICE);
  } else if (input.callId) {
    const participant = await prisma.voiceCallParticipant.findFirst({
      where: {
        callId: input.callId,
        userId,
        declinedAt: null,
        call: {
          status: { in: ["RINGING", "ACTIVE"] },
          dmConversation: { members: { some: { userId, leftAt: null } } },
        },
      },
      select: { id: true },
    });
    if (!participant) throw new ForbiddenError("You cannot update this call state");
  } else {
    throw new ForbiddenError("A voice channel or call is required");
  }
  const room = await resolveRoom(input);
  const existing = await redis.get(participantKey(room, userId));
  if (!existing) throw new ForbiddenError("You are not connected to this voice room");
  const participant = JSON.parse(existing) as VoicePresenceParticipantDTO;
  const speaking = input.speaking && participant.microphonePublished;
  if (
    participant.speaking === speaking &&
    participant.connectionQuality === input.connectionQuality
  ) {
    await upsertVoiceParticipant(room, participant);
    return;
  }
  await patchVoiceParticipant(room, userId, {
    speaking,
    connectionQuality: input.connectionQuality,
  });
}

async function loadModerationForRoom(room: string, userId: string) {
  const mediaId = room.replace(/^orrbit-(?:voice|call)-/, "");
  if (room.startsWith("orrbit-call-")) {
    const participant = await prisma.voiceCallParticipant.findFirst({
      where: { userId, call: { mediaRoomId: mediaId } },
      select: {
        serverMuted: true,
        serverDeafened: true,
        videoAllowed: true,
        screenShareAllowed: true,
      },
    });
    return (
      participant ?? {
        serverMuted: false,
        serverDeafened: false,
        videoAllowed: true,
        screenShareAllowed: true,
      }
    );
  }
  const moderation = await prisma.voiceModerationState.findFirst({
    where: { userId, channel: { mediaRoomId: mediaId } },
    select: {
      serverMuted: true,
      serverDeafened: true,
      videoAllowed: true,
      screenShareAllowed: true,
    },
  });
  return (
    moderation ?? {
      serverMuted: false,
      serverDeafened: false,
      videoAllowed: true,
      screenShareAllowed: true,
    }
  );
}

async function publishWorkspacePresence(room: string): Promise<void> {
  if (!room.startsWith("orrbit-voice-")) return;
  const mediaRoomId = room.slice("orrbit-voice-".length);
  const channel = await prisma.channel.findFirst({
    where: { mediaRoomId, deletedAt: null },
    select: { id: true, workspaceId: true },
  });
  if (!channel) return;
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId: channel.workspaceId },
    select: { userId: true },
  });
  const viewers: string[] = [];
  for (const member of members) {
    try {
      await requireChannelPermission(
        member.userId,
        channel.id,
        WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL,
      );
      viewers.push(member.userId);
    } catch (error) {
      if (!(error instanceof AppError) || ![403, 404].includes(error.statusCode)) throw error;
    }
  }
  emitVoicePresenceUpdated(viewers, {
    channelId: channel.id,
    participants: await listVoiceRoomParticipants(room),
  });
}
