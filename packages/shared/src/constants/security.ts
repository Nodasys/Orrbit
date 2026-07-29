export const SECURITY_LABELS = {
  TRANSPORT: "Encrypted in transit",
  SERVER_READABLE: "Encrypted at rest — readable by the Orrbit server",
  STORAGE: "Protected by storage encryption",
  E2EE_UNAVAILABLE: "End-to-end encryption is not currently available",
} as const;

export const CONVERSATION_SECURITY_MODES = {
  SERVER_ENCRYPTED: "SERVER_ENCRYPTED",
  END_TO_END_ENCRYPTED: "END_TO_END_ENCRYPTED",
} as const;

export type ConversationSecurityMode =
  (typeof CONVERSATION_SECURITY_MODES)[keyof typeof CONVERSATION_SECURITY_MODES];

export function parseConversationSecurityMode(value: unknown): ConversationSecurityMode {
  if (value === CONVERSATION_SECURITY_MODES.SERVER_ENCRYPTED) {
    return value;
  }
  if (value === CONVERSATION_SECURITY_MODES.END_TO_END_ENCRYPTED) {
    return value;
  }
  throw new Error("Unknown conversation security mode");
}

export interface ConversationSecurityStatus {
  mode: ConversationSecurityMode;
  label: string;
  detail: string;
  endToEndEncrypted: boolean;
}

export function conversationSecurityStatus(
  mode: ConversationSecurityMode,
): ConversationSecurityStatus {
  if (mode === CONVERSATION_SECURITY_MODES.SERVER_ENCRYPTED) {
    return {
      mode,
      label: SECURITY_LABELS.SERVER_READABLE,
      detail:
        "Orrbit encrypts selected content before database storage, but the API holds the decryption key. This is not end-to-end encryption.",
      endToEndEncrypted: false,
    };
  }
  if (mode === CONVERSATION_SECURITY_MODES.END_TO_END_ENCRYPTED) {
    return {
      mode,
      label: "End-to-end encrypted",
      detail: "Only participant devices can decrypt protected message content.",
      endToEndEncrypted: true,
    };
  }
  throw new Error("Unknown conversation security mode");
}

export const E2EE_READINESS_STATES = {
  NOT_STARTED: "not_started",
  IN_PROGRESS: "in_progress",
  BLOCKED: "blocked",
  COMPLETE: "complete",
  NOT_APPLICABLE: "not_applicable",
} as const;

export type E2eeReadinessState = (typeof E2EE_READINESS_STATES)[keyof typeof E2EE_READINESS_STATES];

export interface E2eeReadinessCheck {
  id: string;
  state: E2eeReadinessState;
  publicDetail: string;
}

/**
 * Sanitized build-time truth. Runtime diagnostics may add feature-flag state,
 * but a flag must never turn a blocked security gate into a completed gate.
 */
export const E2EE_READINESS: readonly E2eeReadinessCheck[] = [
  {
    id: "canonical_security_claims",
    state: "complete",
    publicDetail: "Canonical terminology and automated claim checks exist.",
  },
  {
    id: "no_misleading_ui_claims",
    state: "complete",
    publicDetail: "Current conversations use an explained server-readable status.",
  },
  {
    id: "conversation_security_modes",
    state: "complete",
    publicDetail: "Conversation modes are explicit and immutable.",
  },
  {
    id: "database_derivative_constraints",
    state: "complete",
    publicDetail: "Future encrypted mode cannot use current plaintext derivative tables.",
  },
  {
    id: "foundation_migration_validation",
    state: "complete",
    publicDetail: "Fresh, pre-foundation upgrade, and visible failure recovery paths pass.",
  },
  {
    id: "existing_dm_regression",
    state: "complete",
    publicDetail: "Current direct-message workflows remain server-encrypted.",
  },
  {
    id: "old_client_compatibility",
    state: "complete",
    publicDetail: "Legacy clients stay on legacy routes and unsupported modes fail closed.",
  },
  {
    id: "api_test_lifecycle",
    state: "complete",
    publicDetail: "API tests close shared resources and terminate naturally.",
  },
  {
    id: "static_analysis_and_ci",
    state: "complete",
    publicDetail: "Formatting, lint, type, security, migration, and regression gates are enforced.",
  },
  {
    id: "cryptographic_device_directory",
    state: "in_progress",
    publicDetail: "A foundation-only directory exists without protocol keys.",
  },
  {
    id: "device_directory_versioning",
    state: "complete",
    publicDetail: "Directory changes use a monotonic account version and events.",
  },
  {
    id: "capability_negotiation",
    state: "in_progress",
    publicDetail: "Foundation capabilities are explicit; no protocol is selected.",
  },
  {
    id: "no_downgrade_routing",
    state: "complete",
    publicDetail: "Unavailable encrypted sends fail closed.",
  },
  {
    id: "trusted_desktop_boundary",
    state: "in_progress",
    publicDetail: "Only non-cryptographic status operations are exposed.",
  },
  {
    id: "atomic_protocol_state",
    state: "blocked",
    publicDetail: "No selected protocol state engine has been proven.",
  },
  {
    id: "protocol_legal_approval",
    state: "blocked",
    publicDetail: "No protocol implementation has legal approval.",
  },
  {
    id: "protocol_technical_validation",
    state: "blocked",
    publicDetail: "No protocol implementation has passed the required spike.",
  },
  {
    id: "generic_notifications",
    state: "complete",
    publicDetail: "Future encrypted events have no server preview and lock forces generic text.",
  },
  {
    id: "windows_lock_validation",
    state: "in_progress",
    publicDetail:
      "Lock and notification policies pass; packaged OS lock/unlock evidence is pending.",
  },
  {
    id: "media_storage_validation",
    state: "in_progress",
    publicDetail:
      "Local and MinIO core workflows pass; full processor and native multipart evidence is pending.",
  },
  {
    id: "windows_installer_validation",
    state: "in_progress",
    publicDetail:
      "A real NSIS lifecycle passes; clean-profile upgrade and notification evidence is pending.",
  },
  {
    id: "initial_product_decisions",
    state: "complete",
    publicDetail: "The conservative text-only direct-message beta decisions are recorded.",
  },
  {
    id: "local_search",
    state: "in_progress",
    publicDetail: "Only a local partition and rebuild contract exists.",
  },
  {
    id: "recovery_policy",
    state: "blocked",
    publicDetail: "Encrypted-history recovery policy is not approved.",
  },
  {
    id: "device_approval_ux",
    state: "blocked",
    publicDetail: "No protocol identity exists to approve or verify.",
  },
  {
    id: "attachment_strategy",
    state: "blocked",
    publicDetail: "No client attachment format or metadata policy is approved.",
  },
  {
    id: "multi_device_protocol_tests",
    state: "not_started",
    publicDetail: "A selected protocol implementation is required.",
  },
  {
    id: "fault_injection_protocol_tests",
    state: "blocked",
    publicDetail: "A protocol transaction engine is required.",
  },
  {
    id: "independent_security_review",
    state: "not_started",
    publicDetail: "Independent review has not started.",
  },
  {
    id: "release_signing_configured",
    state: "complete",
    publicDetail: "Environment-driven signing and unsigned-publication rejection are configured.",
  },
  {
    id: "signed_windows_release",
    state: "blocked",
    publicDetail: "Authenticode evidence is required before a beta.",
  },
] as const;

export function isE2eeProductionReady(
  checks: readonly E2eeReadinessCheck[] = E2EE_READINESS,
): boolean {
  return checks.every(
    (check) =>
      check.state === E2EE_READINESS_STATES.COMPLETE ||
      check.state === E2EE_READINESS_STATES.NOT_APPLICABLE,
  );
}
