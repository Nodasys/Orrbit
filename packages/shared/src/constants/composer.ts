export const COMPOSER_LIMITS = {
  MAX_FILES_PER_MESSAGE: 10,
  MAX_GALLERY_VISIBLE_ITEMS: 4,
  MAX_VOICE_DURATION_SECONDS: 300,
  MAX_VOICE_SIZE_BYTES: 10 * 1024 * 1024,
  MAX_SCHEDULE_DAYS_AHEAD: 30,
  MAX_SCHEDULED_PER_USER: 50,
  MAX_TEMPORARY_LIFETIME_SECONDS: 7 * 24 * 60 * 60,
  DRAFT_UPLOAD_RETENTION_HOURS: 24,
  TEMPORARY_GRACE_PERIOD_SECONDS: 60,
} as const;

export const TEMPORARY_POLICY_KINDS = [
  "view_once",
  "expire_after_duration",
  "expire_after_first_view",
] as const;

export type TemporaryPolicyKind = (typeof TEMPORARY_POLICY_KINDS)[number];

export const TEMPORARY_DURATION_PRESETS_SEC = [
  3600, // 1 hour
  86_400, // 24 hours
  604_800, // 7 days
] as const;

export const SCHEDULED_MESSAGE_STATUSES = [
  "scheduled",
  "preparing",
  "sending",
  "sent",
  "cancelled",
  "failed",
  "expired",
] as const;

export type ScheduledMessageStatus = (typeof SCHEDULED_MESSAGE_STATUSES)[number];

export const VOICE_PLAYBACK_SPEEDS = [1, 1.5, 2] as const;

export const REDIS_SCHEDULED_QUEUE_KEY = "orrbit:scheduled:jobs";
export const REDIS_TEMPORARY_CLEANUP_KEY = "orrbit:temporary:cleanup";
