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
  E2EE_FOUNDATION_V1: "e2ee_foundation_v1",
  CRYPTOGRAPHIC_DEVICE_REGISTRY_V1: "cryptographic_device_registry_v1",
  E2EE_PROTOCOL_V1: "e2ee_protocol_v1",
  E2EE_ENVELOPE_FORMAT_V1: "e2ee_envelope_format_v1",
  E2EE_ATTACHMENT_FORMAT_V1: "e2ee_attachment_format_v1",
  LOCAL_ENCRYPTED_SEARCH_V1: "local_encrypted_search_v1",
  GENERIC_ENCRYPTED_NOTIFICATIONS_V1:
    "generic_encrypted_notifications_v1",
  CRYPTOGRAPHIC_DEVICE_APPROVAL_V1: "cryptographic_device_approval_v1",
  E2EE_RECOVERY_FORMAT_V1: "e2ee_recovery_format_v1",
} as const;

export type ClientCapability =
  (typeof CLIENT_CAPABILITIES)[keyof typeof CLIENT_CAPABILITIES];

export const ORRBIT_DESKTOP_CAPABILITIES: readonly ClientCapability[] = [
  CLIENT_CAPABILITIES.MESSAGE_EDITING,
  CLIENT_CAPABILITIES.THREADS,
  CLIENT_CAPABILITIES.REACTIONS,
  CLIENT_CAPABILITIES.RESUMABLE_UPLOADS,
  CLIENT_CAPABILITIES.INTERACTIVE_NOTIFICATIONS,
  CLIENT_CAPABILITIES.EVENT_STREAM_SYNC,
  CLIENT_CAPABILITIES.ENCRYPTION_AES_GCM_V1,
  CLIENT_CAPABILITIES.ATTACHMENT_FORMAT_V1,
  CLIENT_CAPABILITIES.E2EE_FOUNDATION_V1,
  CLIENT_CAPABILITIES.CRYPTOGRAPHIC_DEVICE_REGISTRY_V1,
  CLIENT_CAPABILITIES.GENERIC_ENCRYPTED_NOTIFICATIONS_V1,
];

/** Capabilities that a future E2EE send must report explicitly. */
export const E2EE_SEND_REQUIRED_CAPABILITIES: readonly ClientCapability[] = [
  CLIENT_CAPABILITIES.E2EE_FOUNDATION_V1,
  CLIENT_CAPABILITIES.CRYPTOGRAPHIC_DEVICE_REGISTRY_V1,
  CLIENT_CAPABILITIES.E2EE_PROTOCOL_V1,
  CLIENT_CAPABILITIES.E2EE_ENVELOPE_FORMAT_V1,
  CLIENT_CAPABILITIES.CRYPTOGRAPHIC_DEVICE_APPROVAL_V1,
];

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
