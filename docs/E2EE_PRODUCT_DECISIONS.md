# Initial E2EE product decisions

Status: accepted as the conservative baseline for a possible first beta. These
decisions authorize design work only; they do not enable E2EE.

## ADR-001 — Initial scope

Status: Accepted for initial beta.

A first beta is limited to newly created one-to-one direct conversations and
text messages. Workspace/workflow channels, bots, integrations, groups,
attachments, server search, and server previews are excluded. Existing
conversations are not converted. Unsupported operations fail explicitly; no
plaintext fallback exists.

## ADR-002 — Separate successor conversation

Status: Accepted for initial beta.

Starting E2EE creates a distinct successor conversation. The existing
`SERVER_ENCRYPTED` history remains separate, visible, and accurately labeled.
No old plaintext or server-readable history is copied automatically.

## ADR-003 — New-device history

Status: Accepted for initial beta.

A newly approved device receives future messages only. Past history is not
automatically transferred. A later device-to-device transfer design must be
reviewed independently, and the approval UI must explain the limitation.

## ADR-004 — Device approval

Status: Accepted for initial beta.

An already approved encryption device must approve a new encryption device.
Account login and an ordinary session do not approve it. The server cannot
silently approve it. Recovery-key approval and manual verification details
remain blocked pending protocol and recovery review.

## ADR-005 — Loss of all devices

Status: Proposed pending independent review.

Losing every approved encryption device does not delete the Orrbit account but
may permanently remove access to prior E2EE history. Operators and support
cannot recover plaintext, and there is no hidden server recovery key.

## ADR-006 — Revocation

Status: Accepted for initial beta.

Revocation must advance protocol membership, increment the device-directory
version, warn remaining devices, and prevent the device from receiving future
messages. It cannot erase plaintext or ciphertext already held by the revoked
device.

## ADR-007 — Search

Status: Accepted for initial beta.

Search is local-only over content decrypted and retained on the current
device. No server index and no custom searchable-encryption protocol are
introduced.

## ADR-008 — Notifications

Status: Accepted for initial beta.

Native notifications are generic: `New encrypted message`. Sender display and
plaintext previews remain disabled until metadata and lock-state policy receive
review.

## ADR-009 — Attachments

Status: Accepted for initial beta.

Attachments are excluded. An attempt in an E2EE conversation returns an
unsupported-feature response and must never use the legacy media pipeline.

## ADR-010 — Recovery

Status: Blocked pending review.

No production E2EE backup is selected. Future candidates are approval by an
existing device, a user-held recovery key, encrypted device-to-device transfer,
a user-password-protected client-encrypted backup, or no recovery. A
server-readable recovery mechanism is rejected.

## Consequences

These decisions favor an honest, narrow beta over feature parity. They require
a maintained reviewed protocol, a trusted non-renderer boundary, atomic
protocol state, future-only device semantics, no downgrade, signed packages,
and independent review before any user-facing beta.
