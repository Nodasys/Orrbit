import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from "livekit-server-sdk";
import { env, voiceConfigured } from "../../config/env.js";
import { ServiceUnavailableError } from "../../lib/errors.js";

let roomClient: RoomServiceClient | null = null;
let webhookReceiver: WebhookReceiver | null = null;

function credentials(): { key: string; secret: string } {
  if (!voiceConfigured || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) {
    throw new ServiceUnavailableError(
      "Voice and video are not configured on this instance",
      "VOICE_UNAVAILABLE",
    );
  }
  return { key: env.LIVEKIT_API_KEY, secret: env.LIVEKIT_API_SECRET };
}

export function workspaceRoomName(mediaRoomId: string): string {
  return `orrbit-voice-${mediaRoomId}`;
}

export function dmCallRoomName(mediaRoomId: string): string {
  return `orrbit-call-${mediaRoomId}`;
}

export function getRoomService(): RoomServiceClient {
  if (!roomClient) {
    const { key, secret } = credentials();
    roomClient = new RoomServiceClient(env.LIVEKIT_API_URL, key, secret);
  }
  return roomClient;
}

export function getWebhookReceiver(): WebhookReceiver {
  if (!webhookReceiver) {
    const { key, secret } = credentials();
    webhookReceiver = new WebhookReceiver(key, secret);
  }
  return webhookReceiver;
}

export async function ensureMediaRoom(
  room: string,
  maxParticipants: number,
  metadata: Record<string, string>,
): Promise<void> {
  const client = getRoomService();
  const existing = await client.listRooms([room]);
  if (existing.length > 0) return;
  await client.createRoom({
    name: room,
    maxParticipants,
    emptyTimeout: 120,
    departureTimeout: 30,
    metadata: JSON.stringify(metadata),
  });
}

export async function createParticipantToken(input: {
  room: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  canSpeak: boolean;
  canSubscribe: boolean;
  canUseVideo: boolean;
  canShareScreen: boolean;
  canStreamAudio: boolean;
  metadata: Record<string, string>;
}): Promise<{ token: string; expiresAt: string }> {
  const { key, secret } = credentials();
  const sources: TrackSource[] = [];
  if (input.canSpeak) sources.push(TrackSource.MICROPHONE);
  if (input.canUseVideo) sources.push(TrackSource.CAMERA);
  if (input.canShareScreen) sources.push(TrackSource.SCREEN_SHARE);
  if (input.canShareScreen && input.canStreamAudio) {
    sources.push(TrackSource.SCREEN_SHARE_AUDIO);
  }
  const token = new AccessToken(key, secret, {
    identity: input.userId,
    name: input.displayName,
    ttl: env.VOICE_TOKEN_TTL_SECONDS,
    metadata: JSON.stringify({
      ...input.metadata,
      avatarUrl: input.avatarUrl ?? "",
    }),
  });
  token.addGrant({
    roomJoin: true,
    room: input.room,
    roomCreate: false,
    roomAdmin: false,
    canPublish: sources.length > 0,
    canPublishSources: sources,
    canSubscribe: input.canSubscribe,
    canPublishData: false,
    canUpdateOwnMetadata: false,
    hidden: false,
    recorder: false,
  });
  return {
    token: await token.toJwt(),
    expiresAt: new Date(Date.now() + env.VOICE_TOKEN_TTL_SECONDS * 1_000).toISOString(),
  };
}

export function publicVoiceUrl(): string {
  return env.LIVEKIT_WS_URL.replace(/\/$/, "");
}
