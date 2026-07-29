import type {
  E2eeReadinessCheck,
} from "../constants/security.js";

export type CryptographicDeviceState =
  | "INCOMPLETE"
  | "REGISTERED"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REVOKED"
  | "UNSUPPORTED";

export interface CryptographicDeviceDTO {
  id: string;
  displayName: string;
  platform: string;
  state: CryptographicDeviceState;
  protocolSuite: string | null;
  hasProtocolPublicMaterial: boolean;
  directoryVersion: string;
  approvedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CryptographicDeviceDirectoryDTO {
  version: string;
  devices: CryptographicDeviceDTO[];
  eligibleDeviceIds: string[];
  limitation:
    "foundation_only_no_protocol_material"
    | "protocol_device_directory";
}

export interface E2eeReadinessDTO {
  productionReady: boolean;
  directMessageCreationEnabled: boolean;
  protocolSpikePackaged: false;
  featureFlags: {
    foundationEnabled: boolean;
    protocolSpikeEnabled: boolean;
    directMessageCreationEnabled: boolean;
  };
  checks: readonly E2eeReadinessCheck[];
}
