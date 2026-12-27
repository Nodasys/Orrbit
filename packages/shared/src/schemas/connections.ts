import { z } from "zod";

/* ── Linked accounts ─────────────────────────────────────────────────────── */

export const LINKED_ACCOUNT_PROVIDERS = ["discord", "github", "steam"] as const;
export type LinkedAccountProvider = (typeof LINKED_ACCOUNT_PROVIDERS)[number];

export const linkedAccountProviderParamSchema = z.object({
  provider: z.enum(LINKED_ACCOUNT_PROVIDERS),
});

export const linkedAccountIdParamSchema = z.object({
  accountId: z.string().uuid(),
});

export const updateLinkedAccountSchema = z.object({
  /** Shown on the profile, to the audience chosen in privacy settings. */
  visible: z.boolean(),
});
export type UpdateLinkedAccountInput = z.infer<typeof updateLinkedAccountSchema>;

export interface LinkedAccountDTO {
  id: string;
  provider: LinkedAccountProvider;
  /** Handle on the other service (Discord username, GitHub login, Steam persona). */
  username: string;
  displayName: string | null;
  profileUrl: string | null;
  /** Only meaningful to the owner: others only ever receive visible accounts. */
  visible: boolean;
  linkedAt: string;
}

export interface LinkedAccountProviderDTO {
  provider: LinkedAccountProvider;
  /** False when the server administrator has not set this service up. */
  available: boolean;
}

/* ── Listening activity ──────────────────────────────────────────────────── */

export const LISTENING_LIMITS = {
  TEXT_MAX: 200,
  APP_NAME_MAX: 60,
  /** Clients refresh well before this; it clears activity left by a crashed client. */
  TTL_SECONDS: 5 * 60,
  MAX_DURATION_MS: 24 * 60 * 60 * 1000,
  LOOKUP_MAX: 100,
  /** A cover is a small square JPEG (128 px from the desktop helper). */
  ARTWORK_MAX_BYTES: 24 * 1024,
} as const;

/** `data:image/jpeg;base64,...`, at most ARTWORK_MAX_BYTES once decoded. */
export const LISTENING_ARTWORK_PREFIX = "data:image/jpeg;base64,";
const artworkField = z
  .string()
  .max(LISTENING_ARTWORK_PREFIX.length + Math.ceil(LISTENING_LIMITS.ARTWORK_MAX_BYTES / 3) * 4)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/);

/** Content id of a cover: the first 32 hex characters of its SHA-256. */
export const listeningArtworkIdSchema = z.string().regex(/^[a-f0-9]{32}$/);

const durationField = z
  .number()
  .int()
  .min(0)
  .max(LISTENING_LIMITS.MAX_DURATION_MS)
  .nullable()
  .default(null);

export const listeningActivitySchema = z.object({
  /** Normalised player id, e.g. "spotify", "deezer", "chrome". */
  appKey: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
    .max(40),
  appName: z.string().trim().min(1).max(LISTENING_LIMITS.APP_NAME_MAX),
  title: z.string().trim().min(1).max(LISTENING_LIMITS.TEXT_MAX),
  artist: z.string().trim().max(LISTENING_LIMITS.TEXT_MAX).default(""),
  album: z.string().trim().max(LISTENING_LIMITS.TEXT_MAX).default(""),
  durationMs: durationField,
  /** Where the track is right now, as the player reports it. */
  positionMs: durationField,
  paused: z.boolean().default(false),
  /**
   * The cover. Left out: keep the one already sent for this track. Null: none.
   * Sent once per track; viewers fetch it by `artworkId`.
   */
  artwork: artworkField.nullable().optional(),
});
export type ListeningActivityInput = z.infer<typeof listeningActivitySchema>;

export const listeningLookupSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(LISTENING_LIMITS.LOOKUP_MAX),
});

export interface ListeningDTO {
  appKey: string;
  appName: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number | null;
  /** When the track started (server clock). Null if unknown. */
  startedAt: string | null;
  /**
   * Where the track was when the server sent this. Viewers add the time since they
   * received it, so their own clock never shifts the bar. Null if unknown.
   */
  positionMs: number | null;
  paused: boolean;
  /** Fetch with GET /users/listening/artwork/:id. Null when there is no cover. */
  artworkId: string | null;
  updatedAt: string;
  /** Viewers drop the activity after this unless a newer update arrives. */
  expiresAt: string;
}

export interface ListeningUpdatedEvent {
  userId: string;
  listening: ListeningDTO | null;
}
