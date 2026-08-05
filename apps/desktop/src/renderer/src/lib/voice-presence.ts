import type { VoiceChannelPresenceDTO, VoicePresenceParticipantDTO } from "@orrbit/shared";

/** Ignore out-of-order voice presence snapshots/events. */
export function shouldApplyVoicePresenceRevision(
  existingRevision: number | undefined,
  incomingRevision: number,
): boolean {
  if (existingRevision === undefined) return true;
  return incomingRevision >= existingRevision;
}

export function normalizeVoicePresence(presence: VoiceChannelPresenceDTO): VoiceChannelPresenceDTO {
  const participants = presence.participants.map((participant) =>
    normalizeVoiceParticipant(participant),
  );
  return {
    channelId: presence.channelId,
    participants,
    participantCount: presence.participantCount ?? participants.length,
    revision: presence.revision ?? 0,
  };
}

export function normalizeVoiceParticipant(
  participant: VoicePresenceParticipantDTO,
): VoicePresenceParticipantDTO {
  return {
    serverMuted: Boolean(participant.serverMuted),
    serverDeafened: Boolean(participant.serverDeafened),
    videoAllowed: participant.videoAllowed !== false,
    screenShareAllowed: participant.screenShareAllowed !== false,
    userId: participant.userId,
    displayName: participant.displayName,
    username: participant.username ?? "",
    avatarUrl: participant.avatarUrl ?? null,
    microphonePublished: Boolean(participant.microphonePublished),
    selfDeafened: Boolean(participant.selfDeafened),
    cameraPublished: Boolean(participant.cameraPublished),
    screenSharePublished: Boolean(participant.screenSharePublished),
    screenShareAudioPublished: Boolean(participant.screenShareAudioPublished),
    speaking: Boolean(participant.speaking),
    connectionQuality: participant.connectionQuality ?? "unknown",
    joinedAt: participant.joinedAt,
  };
}

/**
 * Stable sidebar order: current user → screen sharers → camera → join time.
 * Documented rule for Phase 7 — do not reshuffle arbitrarily on each event.
 */
export function orderVoiceParticipants(
  participants: VoicePresenceParticipantDTO[],
  currentUserId: string | null | undefined,
): VoicePresenceParticipantDTO[] {
  return [...participants].sort((a, b) => {
    if (currentUserId) {
      if (a.userId === currentUserId) return -1;
      if (b.userId === currentUserId) return 1;
    }
    if (a.screenSharePublished !== b.screenSharePublished) {
      return a.screenSharePublished ? -1 : 1;
    }
    if (a.cameraPublished !== b.cameraPublished) {
      return a.cameraPublished ? -1 : 1;
    }
    const byJoin = a.joinedAt.localeCompare(b.joinedAt);
    if (byJoin !== 0) return byJoin;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function mergeVoicePresenceMap(
  current: Record<string, VoiceChannelPresenceDTO>,
  presence: VoiceChannelPresenceDTO,
): Record<string, VoiceChannelPresenceDTO> {
  const normalized = normalizeVoicePresence(presence);
  const existing = current[normalized.channelId];
  if (!shouldApplyVoicePresenceRevision(existing?.revision, normalized.revision)) {
    return current;
  }
  return { ...current, [normalized.channelId]: normalized };
}
