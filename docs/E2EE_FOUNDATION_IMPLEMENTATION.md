# E2EE foundation implementation

**Status:** non-cryptographic foundation; no production E2EE flow.

## Implemented

- Canonical security labels in `packages/shared/src/constants/security.ts`.
- Context-aware CI claim validation for documentation and renderer strings.
- Immutable `ConversationSecurityMode` persisted on `DmConversation`; all
  existing/current-created conversations are `SERVER_ENCRYPTED`.
- Direct-conversation uniqueness is `(participantKey, securityMode)`, and
  `successorOfId` permits a separate future successor without history conversion.
- `E2eeEnvelope` is an opaque, dedicated table. Database triggers reject current
  `DmMessage`, `DmDraft`, `ScheduledMessage`, and `MediaAttachment` writes for an
  E2EE conversation. E2EE notification previews must be null. Sender/recipient
  devices must be approved active-participant devices, recipient FKs are
  enforced, and idempotency permits per-recipient-device fanout.
- An authenticated `CryptographicDevice` directory distinct from `UserSession`.
  Registration creates `INCOMPLETE` records without fake public material.
  Account directory versions increment atomically on registration/revocation,
  concurrent serializable changes retry safely, and sanitized change events are
  append-only for updates. Optional login-session provenance is recorded.
- Explicit foundation/registry/protocol/envelope/attachment/search/notification/
  approval/recovery capabilities. The desktop advertises only the foundation,
  registry, and generic-notification capabilities it actually implements.
- A typed send router. `SERVER_ENCRYPTED` selects the existing path; all E2EE or
  unknown modes fail closed with `E2EE_NOT_AVAILABLE`.
- A main-process trusted boundary with main-window, main-frame, and origin checks.
  Preload exposes only foundation status/initialization—no key export, private
  state, primitive, arbitrary encryption, or arbitrary decryption method.
- A dedicated, versioned `safeStorage` file with serialized writes,
  temporary-file fsync/replace, per-account/per-device records, idempotency, and
  an opaque outbox commit. It contains no plaintext message or protocol private
  state.
- Future E2EE notifications have no server preview and are generic; Windows lock
  state forces generic text in the main process. Legacy preferences remain.
- Sanitized readiness fields in authenticated server diagnostics and desktop
  diagnostics. Three rollout flags exist in the database; direct creation and
  the spike are disabled.
- An internal feature-gated settings section lists only foundation device
  state/version, registers protected local metadata, and revokes a foundation
  record. It cannot approve a device or enable encryption.

## Deliberate limits

No protocol implementation is installed. No private key, prekey, KeyPackage,
ratchet state, MLS state, safety number, fingerprint, recovery key, encrypted
backup, E2EE attachment, or E2EE conversation can be created. Device approval
is not exposed because there is no protocol identity to approve.

The local file transaction proves process-crash behavior for foundation metadata
and an opaque outbox, but it does not prove a protocol library’s ratchet/epoch
transaction or detect an attacker replacing the whole file with an older valid
copy. `atomic_protocol_state` therefore remains blocked.

The local-search foundation is a non-available, main-process-only descriptor.
It defines per-account/per-device partitions and an initialize/reuse/
drop-and-rebuild schema migration decision. No embedded FTS engine or index
repository exists, and no search-readiness claim is made.

## No-downgrade property

The server reads the persisted mode before entering any current message logic.
The E2EE branch evaluates feature, readiness, capability, protocol, and device
directory prerequisites and returns only a blocked result in this phase. It
does not call the legacy message writer. Database triggers independently reject
legacy message/derivative records if an E2EE conversation somehow exists.

Rollback of the desktop application therefore cannot reinterpret an E2EE row as
an ordinary DM: the mode is explicit, unknown modes fail closed, and the legacy
database path rejects the write.

## Login sessions versus cryptographic devices

- `UserSession`: authorizes account access and refresh-token rotation. Its
  mutable `trusted` flag is an authentication preference only.
- `CryptographicDevice`: future recipient identity, directory state/version,
  optional session provenance, and optional protocol-owned public blob. No
  private field exists.

Revoking either does not silently revoke the other. Coordination policy remains
a later recovery/device-approval decision.
