import {
  type VoiceChannelPresenceDTO,
  type VoicePresenceParticipantDTO,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { AppError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireChannelPermission, requireWorkspaceMembership } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { emitVoicePresenceUpdated } from "../../websocket/emitter.js";
import { dmCallRoomName, workspaceRoomName } from "./livekit.service.js";

const PARTICIPANT_TTL_SECONDS = 90;
const membersKey = (room: string) => `voice:room:${room}:members`;
const participantKey = (room: string, userId: string) => `voice:room:${room}:participant:${userId}`;
const revisionKey = (room: string) => `voice:room:${room}:revision`;

const DEFAULT_MEDIA_STATE = {
  microphonePublished: false,
  selfDeafened: false,
  cameraPublished: false,
  screenSharePublished: false,
  screenShareAudioPublished: false,
  speaking: false,
  connectionQuality: "unknown" as const,
};

async function nextRoomRevision(room: string): Promise<number> {
  return redis.incr(revisionKey(room));
}

async function readRoomRevision(room: string): Promise<number> {
  const raw = await redis.get(revisionKey(room));
  return raw ? Number(raw) || 0 : 0;
}

function normalizeParticipant(
  participant: VoicePresenceParticipantDTO,
): VoicePresenceParticipantDTO {
  return {
    ...DEFAULT_MEDIA_STATE,
    ...participant,
    username: participant.username || "",
    selfDeafened: Boolean(participant.selfDeafened),
    speaking: Boolean(participant.speaking && participant.microphonePublished),
  };
}

export async function upsertVoiceParticipant(
  room: string,
  participant: VoicePresenceParticipantDTO,
): Promise<void> {
  const normalized = normalizeParticipant(participant);
  await redis
    .multi()
    .sadd(membersKey(room), normalized.userId)
    .set(
      participantKey(room, normalized.userId),
      JSON.stringify(normalized),
      "EX",
      PARTICIPANT_TTL_SECONDS,
    )
    .expire(membersKey(room), PARTICIPANT_TTL_SECONDS * 2)
    .expire(revisionKey(room), PARTICIPANT_TTL_SECONDS * 4)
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
    username: user.username,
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
      participants.push(normalizeParticipant(JSON.parse(value) as VoicePresenceParticipantDTO));
    } catch {
      const member = members[index];
      if (member) stale.push(member);
    }
  });
  if (stale.length > 0) await redis.srem(membersKey(room), ...stale);
  return participants.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
}

async function buildChannelPresence(
  channelId: string,
  room: string,
): Promise<VoiceChannelPresenceDTO> {
  const participants = await listVoiceRoomParticipants(room);
  const revision = await readRoomRevision(room);
  return {
    channelId,
    participants,
    participantCount: participants.length,
    revision,
  };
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
  return buildChannelPresence(channelId, workspaceRoomName(channel.mediaRoomId));
}

/** Authorized batch snapshot for sidebar previews — never joins LiveKit. */
export async function getWorkspaceVoicePresence(
  userId: string,
  workspaceId: string,
): Promise<{ channels: VoiceChannelPresenceDTO[] }> {
  await requireWorkspaceMembership(userId, workspaceId);
  const channels = await prisma.channel.findMany({
    where: { workspaceId, deletedAt: null, kind: { in: ["VOICE", "STAGE"] } },
    select: { id: true, mediaRoomId: true },
    orderBy: { createdAt: "asc" },
  });

  const visible = await Promise.all(
    channels.map(async (channel) => {
      if (!channel.mediaRoomId) return null;
      try {
        await requireChannelPermission(
          userId,
          channel.id,
          WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL,
        );
      } catch (error) {
        if (error instanceof AppError && [403, 404].includes(error.statusCode)) return null;
        throw error;
      }
      return buildChannelPresence(channel.id, workspaceRoomName(channel.mediaRoomId));
    }),
  );
  return { channels: visible.filter((entry): entry is VoiceChannelPresenceDTO => entry !== null) };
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
    microphonePublished: boolean;
    selfDeafened?: boolean;
    cameraPublished: boolean;
    screenSharePublished: boolean;
    screenShareAudioPublished: boolean;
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
  await patchVoiceParticipant(room, userId, {
    microphonePublished: input.microphonePublished,
    selfDeafened: Boolean(input.selfDeafened),
    cameraPublished: input.cameraPublished,
    screenSharePublished: input.screenSharePublished,
    screenShareAudioPublished: input.screenShareAudioPublished,
    speaking: input.speaking && input.microphonePublished,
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
  const revision = await nextRoomRevision(room);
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
  const participants = await listVoiceRoomParticipants(room);
  emitVoicePresenceUpdated(viewers, {
    channelId: channel.id,
    participants,
    participantCount: participants.length,
    revision,
  });
}
