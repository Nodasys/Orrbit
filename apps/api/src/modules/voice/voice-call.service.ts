import type { VoiceCallDTO, VoiceCallMode, VoiceJoinDTO } from "@orrbit/shared";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { emitIncomingVoiceCall, emitVoiceCallUpdated } from "../../websocket/emitter.js";
import { assertNotBlocked, requireActiveDmMember } from "../dm/dm-access.js";
import { createNotification } from "../notifications/notification.service.js";
import {
  createParticipantToken,
  dmCallRoomName,
  ensureMediaRoom,
  getRoomService,
  publicVoiceUrl,
} from "./livekit.service.js";

export async function startVoiceCall(
  userId: string,
  conversationId: string,
  mode: VoiceCallMode,
): Promise<VoiceCallDTO> {
  await requireActiveDmMember(userId, conversationId);
  const members = await prisma.dmMember.findMany({
    where: { conversationId, leftAt: null },
    select: { userId: true, acceptedAt: true },
  });
  if (members.length < 2) throw new ConflictError("At least two members are required for a call");
  if (members.some((member) => !member.acceptedAt && member.userId !== userId)) {
    throw new ForbiddenError("All recipients must accept the conversation before a call");
  }
  for (const member of members) {
    if (member.userId !== userId) await assertNotBlocked(userId, member.userId);
  }
  const existing = await prisma.voiceCall.findFirst({
    where: { dmConversationId: conversationId, status: { in: ["RINGING", "ACTIVE"] } },
    select: { id: true },
  });
  if (existing) throw new ConflictError("A call is already active in this conversation");

  const call = await prisma.voiceCall.create({
    data: {
      dmConversationId: conversationId,
      startedById: userId,
      mode,
      participants: { create: members.map((member) => ({ userId: member.userId })) },
    },
    include: callInclude,
  });
  try {
    await ensureMediaRoom(dmCallRoomName(call.mediaRoomId), members.length, {
      scope: "dm",
      callId: call.id,
    });
  } catch (error) {
    await prisma.voiceCall.delete({ where: { id: call.id } }).catch(() => undefined);
    throw error;
  }
  const dto = toVoiceCallDTO(call);
  const recipients = members.map((member) => member.userId);
  emitVoiceCallUpdated(recipients, dto);
  for (const member of members) {
    if (member.userId === userId) continue;
    emitIncomingVoiceCall(member.userId, dto);
    await createNotification({
      userId: member.userId,
      type: "VOICE_CALL_INCOMING",
      conversationId,
      actorUserId: userId,
      preview: mode === "VIDEO" ? "Incoming video call" : "Incoming voice call",
      deduplicationKey: `voice-call:${call.id}:${member.userId}`,
      metadata: { callId: call.id, mode },
    });
  }
  return dto;
}

export async function getVoiceCall(userId: string, callId: string): Promise<VoiceCallDTO> {
  const call = await loadCallForMember(userId, callId);
  return toVoiceCallDTO(call);
}

export async function listVoiceCallHistory(
  userId: string,
  conversationId: string,
): Promise<VoiceCallDTO[]> {
  await requireActiveDmMember(userId, conversationId);
  const calls = await prisma.voiceCall.findMany({
    where: { dmConversationId: conversationId },
    include: callInclude,
    orderBy: { startedAt: "desc" },
    take: 50,
  });
  return calls.map(toVoiceCallDTO);
}

export async function acceptVoiceCall(userId: string, callId: string): Promise<VoiceCallDTO> {
  const call = await loadCallForMember(userId, callId);
  if (call.status === "ENDED") throw new ConflictError("This call has ended");
  if (call.startedById === userId) throw new ConflictError("The caller cannot accept this call");
  const updated = await prisma.voiceCall.update({
    where: { id: callId },
    data: {
      status: "ACTIVE",
      answeredAt: call.answeredAt ?? new Date(),
      participants: {
        update: {
          where: { callId_userId: { callId, userId } },
          data: { declinedAt: null },
        },
      },
    },
    include: callInclude,
  });
  return publishCall(updated);
}

export async function declineVoiceCall(userId: string, callId: string): Promise<VoiceCallDTO> {
  const call = await loadCallForMember(userId, callId);
  if (call.status === "ENDED") return toVoiceCallDTO(call);
  if (call.startedById === userId) throw new ConflictError("The caller cannot decline this call");
  const participant = call.participants.find((item) => item.userId === userId);
  if (!participant) throw new ForbiddenError("You are not invited to this call");
  const remaining = call.participants.filter(
    (item) => item.userId !== userId && !item.declinedAt,
  ).length;
  const updated = await prisma.voiceCall.update({
    where: { id: callId },
    data: {
      ...(remaining <= 1 && call.status === "RINGING"
        ? { status: "ENDED" as const, endedAt: new Date(), endReason: "declined" }
        : {}),
      participants: {
        update: {
          where: { callId_userId: { callId, userId } },
          data: { declinedAt: new Date(), leftAt: new Date() },
        },
      },
    },
    include: callInclude,
  });
  return publishCall(updated);
}

export async function joinVoiceCall(userId: string, callId: string): Promise<VoiceJoinDTO> {
  const call = await loadCallForMember(userId, callId);
  if (call.status === "ENDED") throw new ConflictError("This call has ended");
  const participant = call.participants.find((item) => item.userId === userId);
  if (!participant || participant.declinedAt) throw new ForbiddenError("You cannot join this call");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { displayName: true, username: true, avatarUrl: true },
  });
  const room = dmCallRoomName(call.mediaRoomId);
  await ensureMediaRoom(room, call.participants.length, { scope: "dm", callId });
  const issued = await createParticipantToken({
    room,
    userId,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl,
    canSpeak: !participant.serverMuted,
    canSubscribe: !participant.serverDeafened,
    canUseVideo: participant.videoAllowed,
    canShareScreen: participant.screenShareAllowed,
    canStreamAudio: participant.screenShareAllowed,
    metadata: { scope: "dm", callId },
  });
  return {
    scope: "dm",
    channelId: null,
    callId,
    serverUrl: publicVoiceUrl(),
    ...issued,
    permissions: {
      connect: true,
      speak: !participant.serverMuted,
      useVoiceActivity: true,
      useVideo: participant.videoAllowed,
      shareScreen: participant.screenShareAllowed,
      streamAudio: participant.screenShareAllowed,
      moderateMembers: false,
    },
    moderation: {
      serverMuted: participant.serverMuted,
      serverDeafened: participant.serverDeafened,
      videoAllowed: participant.videoAllowed,
      screenShareAllowed: participant.screenShareAllowed,
    },
    privacy: {
      encryptedInTransit: true,
      routedThroughOrrbitMediaServer: true,
      endToEndEncrypted: false,
      recording: false,
    },
  };
}

export async function leaveVoiceCall(userId: string, callId: string): Promise<VoiceCallDTO> {
  const call = await loadCallForMember(userId, callId);
  if (call.status !== "ENDED") {
    await getRoomService()
      .removeParticipant(dmCallRoomName(call.mediaRoomId), userId)
      .catch(() => undefined);
  }
  const updated = await prisma.voiceCall.update({
    where: { id: callId },
    data: {
      participants: {
        update: {
          where: { callId_userId: { callId, userId } },
          data: { leftAt: new Date() },
        },
      },
    },
    include: callInclude,
  });
  return publishCall(updated);
}

export async function endVoiceCall(userId: string, callId: string): Promise<VoiceCallDTO> {
  const call = await loadCallForMember(userId, callId);
  if (call.startedById !== userId) throw new ForbiddenError("Only the caller can end this call");
  if (call.status === "ENDED") return toVoiceCallDTO(call);
  await getRoomService()
    .deleteRoom(dmCallRoomName(call.mediaRoomId))
    .catch(() => undefined);
  const updated = await prisma.voiceCall.update({
    where: { id: callId },
    data: { status: "ENDED", endedAt: new Date(), endReason: "ended_by_caller" },
    include: callInclude,
  });
  return publishCall(updated);
}

export async function recordVoiceCallParticipant(
  mediaRoomId: string,
  userId: string,
  joined: boolean,
): Promise<void> {
  const call = await prisma.voiceCall.findUnique({
    where: { mediaRoomId },
    include: callInclude,
  });
  if (!call || call.status === "ENDED") return;
  const participant = call.participants.find((item) => item.userId === userId);
  if (!participant) return;
  const answered = joined && userId !== call.startedById;
  const now = new Date();
  await prisma.voiceCallParticipant.update({
    where: { callId_userId: { callId: call.id, userId } },
    data: joined
      ? { joinedAt: participant.joinedAt ?? now, leftAt: null, declinedAt: null }
      : { leftAt: now },
  });
  const connected = await getRoomService()
    .listParticipants(dmCallRoomName(mediaRoomId))
    .then((items) => items.length)
    .catch(() => 0);
  const updated = await prisma.voiceCall.update({
    where: { id: call.id },
    data: answered
      ? {
          status: "ACTIVE",
          answeredAt: call.answeredAt ?? now,
          peakParticipants: Math.max(call.peakParticipants, connected),
        }
      : joined
        ? { peakParticipants: Math.max(call.peakParticipants, connected) }
        : connected === 0 && call.answeredAt
          ? { status: "ENDED", endedAt: now, endReason: "empty" }
          : {},
    include: callInclude,
  });
  await publishCall(updated);
}

export async function finishVoiceCallFromMedia(mediaRoomId: string): Promise<void> {
  const call = await prisma.voiceCall.findUnique({ where: { mediaRoomId }, include: callInclude });
  if (!call || call.status === "ENDED") return;
  const now = new Date();
  const updated = await prisma.voiceCall.update({
    where: { id: call.id },
    data: {
      status: "ENDED",
      endedAt: now,
      endReason: call.answeredAt ? "room_finished" : "missed",
    },
    include: callInclude,
  });
  if (!call.answeredAt) {
    for (const participant of call.participants) {
      if (participant.userId === call.startedById || participant.declinedAt) continue;
      await createNotification({
        userId: participant.userId,
        type: "VOICE_CALL_MISSED",
        conversationId: call.dmConversationId,
        actorUserId: call.startedById,
        preview: "Missed call",
        deduplicationKey: `voice-call-missed:${call.id}:${participant.userId}`,
        metadata: { callId: call.id, mode: call.mode },
      });
    }
  }
  await publishCall(updated);
}

const callInclude = {
  participants: {
    select: {
      userId: true,
      joinedAt: true,
      leftAt: true,
      declinedAt: true,
      serverMuted: true,
      serverDeafened: true,
      videoAllowed: true,
      screenShareAllowed: true,
    },
  },
} as const;

type CallWithParticipants = Awaited<ReturnType<typeof loadCallForMember>>;

async function loadCallForMember(userId: string, callId: string) {
  const call = await prisma.voiceCall.findUnique({ where: { id: callId }, include: callInclude });
  if (!call) throw new NotFoundError("Call not found");
  await requireActiveDmMember(userId, call.dmConversationId);
  if (!call.participants.some((participant) => participant.userId === userId)) {
    throw new ForbiddenError("You are not invited to this call");
  }
  return call;
}

export function toVoiceCallDTO(call: CallWithParticipants): VoiceCallDTO {
  return {
    id: call.id,
    conversationId: call.dmConversationId,
    startedById: call.startedById,
    mode: call.mode,
    status: call.status,
    startedAt: call.startedAt.toISOString(),
    answeredAt: call.answeredAt?.toISOString() ?? null,
    endedAt: call.endedAt?.toISOString() ?? null,
    peakParticipants: call.peakParticipants,
    participants: call.participants.map((participant) => ({
      userId: participant.userId,
      joinedAt: participant.joinedAt?.toISOString() ?? null,
      leftAt: participant.leftAt?.toISOString() ?? null,
      declinedAt: participant.declinedAt?.toISOString() ?? null,
      moderation: {
        serverMuted: participant.serverMuted,
        serverDeafened: participant.serverDeafened,
        videoAllowed: participant.videoAllowed,
        screenShareAllowed: participant.screenShareAllowed,
      },
    })),
  };
}

async function publishCall(call: CallWithParticipants): Promise<VoiceCallDTO> {
  const dto = toVoiceCallDTO(call);
  emitVoiceCallUpdated(
    call.participants.map((participant) => participant.userId),
    dto,
  );
  return dto;
}
