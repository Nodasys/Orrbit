import assert from "node:assert/strict";
import test from "node:test";
import type { VoiceChannelPresenceDTO, VoicePresenceParticipantDTO } from "@orrbit/shared";
import {
  mergeVoicePresenceMap,
  orderVoiceParticipants,
  shouldApplyVoicePresenceRevision,
} from "./voice-presence.js";

function participant(
  partial: Partial<VoicePresenceParticipantDTO> & Pick<VoicePresenceParticipantDTO, "userId">,
): VoicePresenceParticipantDTO {
  return {
    serverMuted: false,
    serverDeafened: false,
    videoAllowed: true,
    screenShareAllowed: true,
    displayName: partial.displayName ?? partial.userId,
    username: partial.username ?? partial.userId,
    avatarUrl: null,
    microphonePublished: true,
    selfDeafened: false,
    cameraPublished: false,
    screenSharePublished: false,
    screenShareAudioPublished: false,
    speaking: false,
    connectionQuality: "good",
    joinedAt: partial.joinedAt ?? "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function presence(
  channelId: string,
  revision: number,
  participants: VoicePresenceParticipantDTO[],
): VoiceChannelPresenceDTO {
  return {
    channelId,
    revision,
    participants,
    participantCount: participants.length,
  };
}

test("stale voice presence revisions are ignored", () => {
  assert.equal(shouldApplyVoicePresenceRevision(12, 11), false);
  assert.equal(shouldApplyVoicePresenceRevision(12, 12), true);
  assert.equal(shouldApplyVoicePresenceRevision(undefined, 1), true);
});

test("mergeVoicePresenceMap is idempotent and revision-aware", () => {
  const first = presence("ch-a", 2, [participant({ userId: "u1", displayName: "Ada" })]);
  const stale = presence("ch-a", 1, [participant({ userId: "u2", displayName: "Stale" })]);
  const same = presence("ch-a", 2, [
    participant({ userId: "u1", displayName: "Ada", microphonePublished: false }),
  ]);
  let map = mergeVoicePresenceMap({}, first);
  map = mergeVoicePresenceMap(map, stale);
  assert.equal(map["ch-a"]?.participants[0]?.userId, "u1");
  map = mergeVoicePresenceMap(map, same);
  assert.equal(map["ch-a"]?.participants[0]?.microphonePublished, false);
});

test("orderVoiceParticipants prefers current user, screen share, then camera", () => {
  const ordered = orderVoiceParticipants(
    [
      participant({
        userId: "c",
        displayName: "Cam",
        cameraPublished: true,
        joinedAt: "2026-01-01T00:00:03.000Z",
      }),
      participant({
        userId: "s",
        displayName: "Share",
        screenSharePublished: true,
        joinedAt: "2026-01-01T00:00:02.000Z",
      }),
      participant({
        userId: "me",
        displayName: "Me",
        joinedAt: "2026-01-01T00:00:04.000Z",
      }),
      participant({
        userId: "a",
        displayName: "Alpha",
        joinedAt: "2026-01-01T00:00:01.000Z",
      }),
    ],
    "me",
  );
  assert.deepEqual(
    ordered.map((item) => item.userId),
    ["me", "s", "c", "a"],
  );
});

test("channel move never leaves a user in two channels after merges", () => {
  let map: Record<string, VoiceChannelPresenceDTO> = {};
  map = mergeVoicePresenceMap(
    map,
    presence("voice-a", 1, [participant({ userId: "u1", displayName: "Kevin" })]),
  );
  map = mergeVoicePresenceMap(map, presence("voice-a", 2, []));
  map = mergeVoicePresenceMap(
    map,
    presence("voice-b", 1, [participant({ userId: "u1", displayName: "Kevin" })]),
  );
  assert.equal(map["voice-a"]?.participants.length, 0);
  assert.equal(map["voice-b"]?.participants[0]?.userId, "u1");
  const ids = Object.values(map).flatMap((entry) => entry.participants.map((p) => p.userId));
  assert.equal(ids.filter((id) => id === "u1").length, 1);
});
