export const CHANNEL_KINDS = ["TEXT", "VOICE", "STAGE"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const VOICE_CALL_MODES = ["VOICE", "VIDEO"] as const;
export type VoiceCallMode = (typeof VOICE_CALL_MODES)[number];

export const VOICE_CALL_STATUSES = ["RINGING", "ACTIVE", "ENDED"] as const;
export type VoiceCallStatus = (typeof VOICE_CALL_STATUSES)[number];

export const VOICE_CONNECTION_STATES = [
  "idle",
  "connecting",
  "connected",
  "reconnecting",
  "degraded",
  "disconnected",
  "failed",
] as const;
export type VoiceConnectionState = (typeof VOICE_CONNECTION_STATES)[number];

export const VOICE_MODERATION_ACTIONS = [
  "server_mute",
  "server_unmute",
  "server_deafen",
  "server_undeafen",
  "disconnect",
  "move",
  "disable_video",
  "enable_video",
  "disable_screen_share",
  "enable_screen_share",
] as const;
export type VoiceModerationAction = (typeof VOICE_MODERATION_ACTIONS)[number];

export const VOICE_TOKEN_TTL_SECONDS = 300;
