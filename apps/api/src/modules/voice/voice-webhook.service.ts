import { TrackSource, type WebhookEvent } from "livekit-server-sdk";
import { increment } from "../../lib/metrics.js";
import { getWebhookReceiver } from "./livekit.service.js";
import { finishVoiceCallFromMedia, recordVoiceCallParticipant } from "./voice-call.service.js";
import {
  addVoiceParticipant,
  clearVoiceRoom,
  patchVoiceParticipant,
  removeVoiceParticipant,
} from "./voice-presence.service.js";

const ROOM_PATTERN =
  /^orrbit-(voice|call)-([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

export async function parseVoiceWebhook(
  body: string,
  authorization: string | undefined,
): Promise<WebhookEvent> {
  return getWebhookReceiver().receive(body, authorization);
}

export async function handleVoiceWebhook(event: WebhookEvent): Promise<void> {
  const room = event.room?.name;
  const match = room?.match(ROOM_PATTERN);
  if (!room || !match) return;
  const scope = match[1] as "voice" | "call";
  const mediaRoomId = match[2] as string;
  const userId = event.participant?.identity;
  increment("orrbit_voice_webhooks_total", { event: event.event, scope });

  if (event.event === "room_finished") {
    await clearVoiceRoom(room);
    if (scope === "call") await finishVoiceCallFromMedia(mediaRoomId);
    return;
  }
  if (!userId) return;

  if (event.event === "participant_joined") {
    await addVoiceParticipant(room, userId);
    if (scope === "call") await recordVoiceCallParticipant(mediaRoomId, userId, true);
    return;
  }
  if (event.event === "participant_left" || event.event === "participant_connection_aborted") {
    await removeVoiceParticipant(room, userId);
    if (scope === "call") await recordVoiceCallParticipant(mediaRoomId, userId, false);
    return;
  }
  if (event.event !== "track_published" && event.event !== "track_unpublished") return;

  const published = event.event === "track_published";
  const source = event.track?.source;
  if (source === TrackSource.MICROPHONE) {
    await patchVoiceParticipant(room, userId, { microphonePublished: published });
  } else if (source === TrackSource.CAMERA) {
    await patchVoiceParticipant(room, userId, { cameraPublished: published });
  } else if (source === TrackSource.SCREEN_SHARE) {
    await patchVoiceParticipant(room, userId, { screenSharePublished: published });
  } else if (source === TrackSource.SCREEN_SHARE_AUDIO) {
    await patchVoiceParticipant(room, userId, { screenShareAudioPublished: published });
  }
}
