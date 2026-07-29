import {
  CONVERSATION_SECURITY_MODES,
  E2EE_SEND_REQUIRED_CAPABILITIES,
  type ClientCapability,
} from "@orrbit/shared";

export type DmSendRoute =
  | { pipeline: "server_encrypted" }
  | {
      pipeline: "blocked";
      code: "E2EE_NOT_AVAILABLE";
      reason:
        | "unknown_security_mode"
        | "feature_disabled"
        | "readiness_incomplete"
        | "missing_capability"
        | "missing_protocol"
        | "missing_device_directory_version";
    };

export function resolveDmSendRoute(input: {
  securityMode: unknown;
  clientCapabilities: readonly ClientCapability[];
  featureEnabled: boolean;
  productionReady: boolean;
  protocolId?: string | null;
  deviceDirectoryVersion?: bigint | null;
}): DmSendRoute {
  if (input.securityMode === CONVERSATION_SECURITY_MODES.SERVER_ENCRYPTED) {
    return { pipeline: "server_encrypted" };
  }
  if (input.securityMode !== CONVERSATION_SECURITY_MODES.END_TO_END_ENCRYPTED) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "unknown_security_mode",
    };
  }
  if (!input.featureEnabled) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "feature_disabled",
    };
  }
  if (!input.productionReady) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "readiness_incomplete",
    };
  }
  if (
    !E2EE_SEND_REQUIRED_CAPABILITIES.every((capability) =>
      input.clientCapabilities.includes(capability),
    )
  ) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "missing_capability",
    };
  }
  if (!input.protocolId) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "missing_protocol",
    };
  }
  if (input.deviceDirectoryVersion == null) {
    return {
      pipeline: "blocked",
      code: "E2EE_NOT_AVAILABLE",
      reason: "missing_device_directory_version",
    };
  }
  // The dedicated opaque-envelope writer is intentionally absent in this phase.
  return {
    pipeline: "blocked",
    code: "E2EE_NOT_AVAILABLE",
    reason: "readiness_incomplete",
  };
}
