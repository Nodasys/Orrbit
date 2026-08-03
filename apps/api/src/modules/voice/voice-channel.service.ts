import {
  type VoiceJoinDTO,
  type VoiceModerationInput,
  type VoiceModerationResultDTO,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { TrackSource } from "livekit-server-sdk";
import { AppError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  requireCanManageMember,
  requireChannelPermission,
  requireWorkspaceMembership,
} from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { emitVoiceModerationUpdated } from "../../websocket/emitter.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import {
  createParticipantToken,
  ensureMediaRoom,
  getRoomService,
  publicVoiceUrl,
  workspaceRoomName,
} from "./livekit.service.js";
import { patchVoiceParticipant, removeVoiceParticipant } from "./voice-presence.service.js";

const DISCONNECT_COOLDOWN_MS = 60_000;

export async function joinVoiceChannel(userId: string, channelId: string): Promise<VoiceJoinDTO> {
  await requireChannelPermission(userId, channelId, WORKSPACE_PERMISSIONS.CONNECT_VOICE);
  const channel = await prisma.channel.findFirst({
    where: { id: channelId, deletedAt: null, kind: { in: ["VOICE", "STAGE"] } },
    select: {
      mediaRoomId: true,
      userLimit: true,
      videoEnabled: true,
      screenShareEnabled: true,
      kind: true,
    },
  });
  if (!channel?.mediaRoomId) throw new NotFoundError("Voice channel not found");

  const moderation = await prisma.voiceModerationState.findUnique({
    where: { channelId_userId: { channelId, userId } },
  });
  if (
    moderation?.disconnectedAt &&
    Date.now() - moderation.disconnectedAt.getTime() < DISCONNECT_COOLDOWN_MS
  ) {
    throw new ForbiddenError("You were disconnected by a moderator. Try again shortly.");
  }

  const room = workspaceRoomName(channel.mediaRoomId);
  await ensureMediaRoom(room, channel.userLimit ?? 99, {
    scope: "workspace",
    channelId,
  });
  if (channel.userLimit) {
    const participants = await getRoomService().listParticipants(room);
    if (
      participants.length >= channel.userLimit &&
      !participants.some((participant) => participant.identity === userId)
    ) {
      throw new ForbiddenError("This voice channel is full");
    }
  }

  const [user, speak, voiceActivity, video, screen, streamAudio] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { displayName: true, username: true, avatarUrl: true },
    }),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.SPEAK),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.USE_VOICE_ACTIVITY),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.USE_VIDEO),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.SHARE_SCREEN),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.STREAM_AUDIO),
  ]);
  const state = {
    serverMuted: moderation?.serverMuted ?? false,
    serverDeafened: moderation?.serverDeafened ?? false,
    videoAllowed: moderation?.videoAllowed ?? true,
    screenShareAllowed: moderation?.screenShareAllowed ?? true,
  };
  const permissions = {
    connect: true,
    speak: speak && !state.serverMuted,
    useVoiceActivity: voiceActivity,
    useVideo: video && channel.videoEnabled && state.videoAllowed,
    shareScreen: screen && channel.screenShareEnabled && state.screenShareAllowed,
    streamAudio,
    moderateMembers: await canModerate(userId, channelId),
  };
  const issued = await createParticipantToken({
    room,
    userId,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl,
    canSpeak: permissions.speak,
    canSubscribe: !state.serverDeafened,
    canUseVideo: permissions.useVideo,
    canShareScreen: permissions.shareScreen,
    canStreamAudio: permissions.streamAudio,
    metadata: { scope: "workspace", channelId },
  });
  return {
    scope: "workspace",
    channelId,
    callId: null,
    serverUrl: publicVoiceUrl(),
    ...issued,
    permissions,
    moderation: state,
    privacy: {
      encryptedInTransit: true,
      routedThroughOrrbitMediaServer: true,
      endToEndEncrypted: false,
      recording: false,
    },
  };
}

export async function moderateVoiceChannel(
  actorId: string,
  channelId: string,
  input: VoiceModerationInput,
): Promise<VoiceModerationResultDTO> {
  const permission = moderationPermission(input.action);
  const access = await requireChannelPermission(actorId, channelId, permission);
  if (actorId === input.targetUserId) {
    throw new ForbiddenError("Moderator actions cannot target your own voice session");
  }
  const target = await requireWorkspaceMembership(input.targetUserId, access.workspaceId);
  await requireCanManageMember(actorId, access.workspaceId, target.role);
  const channel = await prisma.channel.findFirst({
    where: { id: channelId, deletedAt: null, kind: { in: ["VOICE", "STAGE"] } },
    select: { mediaRoomId: true },
  });
  if (!channel?.mediaRoomId) throw new NotFoundError("Voice channel not found");

  let state = await updateModerationState(actorId, access.workspaceId, channelId, input);
  const room = workspaceRoomName(channel.mediaRoomId);
  const client = getRoomService();
  const connected = await findParticipant(room, input.targetUserId);

  if (input.action === "disconnect") {
    if (connected) {
      await client.removeParticipant(room, input.targetUserId, {
        revokeTokenTs: BigInt(Math.floor(Date.now() / 1_000)),
      });
    }
  } else if (input.action === "move") {
    const destination = await requireDestination(
      actorId,
      input.targetUserId,
      access.workspaceId,
      input.destinationChannelId as string,
    );
    await ensureMediaRoom(workspaceRoomName(destination.mediaRoomId), destination.userLimit ?? 99, {
      scope: "workspace",
      channelId: destination.id,
    });
    if (connected) {
      const destinationRoom = workspaceRoomName(destination.mediaRoomId);
      const destinationParticipants = await client.listParticipants(destinationRoom);
      if (
        destination.userLimit &&
        destinationParticipants.length >= destination.userLimit &&
        !destinationParticipants.some((participant) => participant.identity === input.targetUserId)
      ) {
        throw new ForbiddenError("The destination voice channel is full");
      }
      state = await moderationState(destination.id, input.targetUserId);
      const sources = await allowedSources(input.targetUserId, destination.id, state);
      await client.updateParticipant(
        room,
        input.targetUserId,
        participantPermission(sources, !state.serverDeafened),
      );
      await client.moveParticipant(room, input.targetUserId, destinationRoom);
    }
  } else if (connected) {
    const sources = await allowedSources(input.targetUserId, channelId, state);
    await client.updateParticipant(
      room,
      input.targetUserId,
      participantPermission(sources, !state.serverDeafened),
    );
    if (input.action === "server_mute" || input.action === "server_unmute") {
      for (const track of connected.tracks.filter(
        (track) => track.source === TrackSource.MICROPHONE,
      )) {
        await client.mutePublishedTrack(
          room,
          input.targetUserId,
          track.sid,
          input.action === "server_mute",
        );
      }
    }
  }

  if (input.action === "disconnect" || input.action === "move") {
    await removeVoiceParticipant(room, input.targetUserId);
  } else {
    await patchVoiceParticipant(room, input.targetUserId, state);
  }
  await recordAuditEvent({
    actorId,
    workspaceId: access.workspaceId,
    action: `voice.${input.action}`,
    targetType: "user",
    targetId: input.targetUserId,
    metadata: {
      channelId,
      ...(input.destinationChannelId ? { destinationChannelId: input.destinationChannelId } : {}),
    },
  });
  const result = {
    action: input.action,
    targetUserId: input.targetUserId,
    channelId,
    callId: null,
    destinationChannelId: input.destinationChannelId ?? null,
    state,
  };
  emitVoiceModerationUpdated(input.targetUserId, result);
  return result;
}

async function allowed(userId: string, channelId: string, permission: string): Promise<boolean> {
  try {
    await requireChannelPermission(userId, channelId, permission);
    return true;
  } catch (error) {
    if (error instanceof AppError && [403, 404].includes(error.statusCode)) return false;
    throw error;
  }
}

async function canModerate(userId: string, channelId: string): Promise<boolean> {
  const checks = await Promise.all([
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.MUTE_MEMBERS),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.DEAFEN_MEMBERS),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.MOVE_MEMBERS),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.DISCONNECT_MEMBERS),
  ]);
  return checks.some(Boolean);
}

function moderationPermission(action: VoiceModerationInput["action"]): string {
  if (action === "server_mute" || action === "server_unmute") {
    return WORKSPACE_PERMISSIONS.MUTE_MEMBERS;
  }
  if (action === "server_deafen" || action === "server_undeafen") {
    return WORKSPACE_PERMISSIONS.DEAFEN_MEMBERS;
  }
  if (action === "move") return WORKSPACE_PERMISSIONS.MOVE_MEMBERS;
  if (action === "disconnect") return WORKSPACE_PERMISSIONS.DISCONNECT_MEMBERS;
  return WORKSPACE_PERMISSIONS.MANAGE_VOICE_CHANNEL;
}

async function updateModerationState(
  actorId: string,
  workspaceId: string,
  channelId: string,
  input: VoiceModerationInput,
) {
  const data: Record<string, boolean | Date | string | null> = { updatedById: actorId };
  if (input.action === "server_mute") data.serverMuted = true;
  if (input.action === "server_unmute") data.serverMuted = false;
  if (input.action === "server_deafen") data.serverDeafened = true;
  if (input.action === "server_undeafen") data.serverDeafened = false;
  if (input.action === "disable_video") data.videoAllowed = false;
  if (input.action === "enable_video") data.videoAllowed = true;
  if (input.action === "disable_screen_share") data.screenShareAllowed = false;
  if (input.action === "enable_screen_share") data.screenShareAllowed = true;
  if (input.action === "disconnect") data.disconnectedAt = new Date();
  const row = await prisma.voiceModerationState.upsert({
    where: { channelId_userId: { channelId, userId: input.targetUserId } },
    create: { workspaceId, channelId, userId: input.targetUserId, ...data },
    update: data,
    select: {
      serverMuted: true,
      serverDeafened: true,
      videoAllowed: true,
      screenShareAllowed: true,
    },
  });
  return row;
}

async function findParticipant(room: string, userId: string) {
  const participants = await getRoomService().listParticipants(room);
  return participants.find((participant) => participant.identity === userId) ?? null;
}

async function allowedSources(
  userId: string,
  channelId: string,
  state: {
    serverMuted: boolean;
    serverDeafened: boolean;
    videoAllowed: boolean;
    screenShareAllowed: boolean;
  },
): Promise<TrackSource[]> {
  const [speak, video, screen, streamAudio, channel] = await Promise.all([
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.SPEAK),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.USE_VIDEO),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.SHARE_SCREEN),
    allowed(userId, channelId, WORKSPACE_PERMISSIONS.STREAM_AUDIO),
    prisma.channel.findUniqueOrThrow({
      where: { id: channelId },
      select: { videoEnabled: true, screenShareEnabled: true },
    }),
  ]);
  const sources: TrackSource[] = [];
  if (speak && !state.serverMuted) sources.push(TrackSource.MICROPHONE);
  if (video && channel.videoEnabled && state.videoAllowed) sources.push(TrackSource.CAMERA);
  if (screen && channel.screenShareEnabled && state.screenShareAllowed) {
    sources.push(TrackSource.SCREEN_SHARE);
  }
  if (screen && channel.screenShareEnabled && state.screenShareAllowed && streamAudio) {
    sources.push(TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
}

function participantPermission(sources: TrackSource[], canSubscribe: boolean) {
  return {
    permission: {
      canPublish: sources.length > 0,
      canPublishSources: sources,
      canPublishData: false,
      canSubscribe,
      hidden: false,
      recorder: false,
      canUpdateMetadata: false,
    },
  };
}

async function moderationState(channelId: string, userId: string) {
  return (
    (await prisma.voiceModerationState.findUnique({
      where: { channelId_userId: { channelId, userId } },
      select: {
        serverMuted: true,
        serverDeafened: true,
        videoAllowed: true,
        screenShareAllowed: true,
      },
    })) ?? {
      serverMuted: false,
      serverDeafened: false,
      videoAllowed: true,
      screenShareAllowed: true,
    }
  );
}

async function requireDestination(
  actorId: string,
  targetUserId: string,
  workspaceId: string,
  destinationChannelId: string,
) {
  await requireChannelPermission(actorId, destinationChannelId, WORKSPACE_PERMISSIONS.MOVE_MEMBERS);
  await requireChannelPermission(
    targetUserId,
    destinationChannelId,
    WORKSPACE_PERMISSIONS.CONNECT_VOICE,
  );
  const channel = await prisma.channel.findFirst({
    where: {
      id: destinationChannelId,
      workspaceId,
      deletedAt: null,
      kind: { in: ["VOICE", "STAGE"] },
    },
    select: { id: true, mediaRoomId: true, userLimit: true },
  });
  if (!channel?.mediaRoomId) throw new NotFoundError("Destination voice channel not found");
  return { ...channel, mediaRoomId: channel.mediaRoomId };
}
