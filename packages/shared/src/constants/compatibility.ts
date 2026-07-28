/** Additive API/event contract understood by this build. */
export const ORRBIT_API_COMPATIBILITY_VERSION = 1;
export const ORRBIT_MIN_API_COMPATIBILITY_VERSION = 1;
export const ORRBIT_LOCAL_DATA_SCHEMA_VERSION = 1;
export const ORRBIT_PRODUCT_ID = "orrbit";

export const CLIENT_CAPABILITIES = {
  MESSAGE_EDITING: "message_editing",
  THREADS: "threads",
  REACTIONS: "reactions",
  RESUMABLE_UPLOADS: "resumable_uploads",
  INTERACTIVE_NOTIFICATIONS: "interactive_notifications",
  EVENT_STREAM_SYNC: "event_stream_sync",
  ENCRYPTION_AES_GCM_V1: "encryption_aes_gcm_v1",
  ATTACHMENT_FORMAT_V1: "attachment_format_v1",
} as const;

export type ClientCapability =
  (typeof CLIENT_CAPABILITIES)[keyof typeof CLIENT_CAPABILITIES];

export const ORRBIT_DESKTOP_CAPABILITIES: readonly ClientCapability[] =
  Object.values(CLIENT_CAPABILITIES);

export type CompatibilityStatus =
  | "fully_supported"
  | "upgrade_recommended"
  | "restricted"
  | "update_required"
  | "backend_temporarily_incompatible";

export interface ClientCompatibilityDescriptor {
  clientVersion: string;
  platform: string;
  channel: "stable" | "beta" | "internal";
  apiContractVersion: number;
  localDataSchemaVersion: number;
  capabilities: ClientCapability[];
}

export interface CompatibilityDTO {
  status: CompatibilityStatus;
  message: string;
  backendVersion: string;
  apiContractVersion: number;
  minimumApiContractVersion: number;
  minimumClientVersion: string;
  recommendedClientVersion: string;
  requiredCapabilities: ClientCapability[];
  missingCapabilities: ClientCapability[];
  deprecatedFeatures: Array<{
    id: string;
    removalAfter: string | null;
    replacementCapability: ClientCapability | null;
  }>;
  restrictions: string[];
  evaluatedAt: string;
}
