# Orrbit security model

This document describes verified current behavior. The detailed per-data-type
evidence is in [SECURITY_CAPABILITIES.md](./SECURITY_CAPABILITIES.md), and the
future design is in [E2EE_ARCHITECTURE.md](./E2EE_ARCHITECTURE.md).

## Canonical security terminology

- **Encrypted in transit** — HTTPS and WSS protect network traffic. This does
  not prevent the Orrbit server from reading authorized content.
- **Encrypted at rest — readable by the Orrbit server** — Orrbit application
  code encrypts selected fields before database storage, and the API holds the
  decryption key. This is not E2EE.
- **Protected by storage encryption** — an encrypted filesystem/volume or
  object-store encryption protects stored bytes. Orrbit can still access
  plaintext when its workflow requires it. This is not E2EE.
- **End-to-end encryption is not currently available** — no production
  conversation currently has participant-device-only decryption keys.

## Verified current encryption

`apps/api/src/lib/encryption.ts` uses AES-256-GCM with a server-held
`ENCRYPTION_MASTER_KEY`. The current `Message`, `ConversationMessage`,
`DmMessage`, `MessageRevision`, and `DmMessageRevision` body fields use this
application-level protection. Legacy attachment `.enc` objects and TOTP secrets
also use the server-held key. After authorization, the API decrypts message
bodies and returns plaintext to the desktop renderer.

That protection does not cover every derivative. PostgreSQL currently stores
plaintext DM search text, previous revision search text, quotation excerpts,
server drafts, scheduled content, attachment captions, notification previews,
link-preview data, document extraction text, and media metadata. Reactions and
most routing/product metadata are also plaintext. Never generalize the
message-body statement into “all content is encrypted.”

Anyone who obtains both the relevant stored data and the server key can decrypt
the application-encrypted fields. A compromised running API or authorized
operator workflow can read current message content.

## Attachments and media

Two storage systems coexist:

1. Legacy `Attachment` objects are written as `.enc` blobs using the server-held
   application key. The API decrypts them after authorization.
2. The newer media pipeline does not encrypt local objects in Orrbit application
   code. Local deployments must use an encrypted filesystem or volume when
   at-rest media protection is required. S3/MinIO uploads request SSE-S3
   (`AES256`). The server receives plaintext and may validate, scan, transcode,
   extract, thumbnail, preview, and deduplicate it.

Both are server-readable and neither is E2EE. See
[ATTACHMENTS.md](./ATTACHMENTS.md).

## Authentication, sessions, and secrets

| Item | Current storage |
|---|---|
| Passwords | Argon2id hash |
| Refresh, verification, reset, and recovery-code tokens | Hashes |
| TOTP secrets and TOTP setup challenges | Server-held AES-256-GCM |
| Desktop refresh credential | Electron `safeStorage` encrypted file |
| Access token | Renderer memory because current REST/Socket clients run there |

`UserSession` is a login session: it answers whether that browser or desktop
installation may access the account. It is not a cryptographic device identity.
The foundation-only `CryptographicDevice` registry is separate, contains no
private-key field, and currently contains no real protocol public material.
Marking a login session “trusted” does not approve an encryption device.

On Windows, `safeStorage` protects data for the current Windows user; a process
running as the same user may still be able to request decryption. It is not an
E2EE or endpoint-compromise boundary.

## Foundation work that is not production E2EE

The schema now stores an immutable direct-conversation security mode. Existing
and newly created public workflows use `SERVER_ENCRYPTED`.
`END_TO_END_ENCRYPTED` creation is disabled. A future successor conversation
may coexist with legacy history instead of silently converting it.

The database has a separate opaque-envelope table and guards that reject the
current message, draft, scheduled-message, media-derivative, and notification
preview paths for an E2EE conversation. The API and desktop routing guards
return `E2EE_NOT_AVAILABLE`; they never fall back to the server-readable send
path.

The Electron renderer may display plaintext because the user must read and
compose messages, but it must not own long-term private keys or mutable protocol
state. Future cryptographic operations must stay behind a reviewed main/utility
process or native-service boundary with narrow conversation/device operations.
There must be no generic key export, arbitrary-data encryption, or
arbitrary-data decryption IPC.

No protocol library is selected, no production keys are generated, no E2EE
message is sent, recovery is undecided, atomic protocol persistence is not
proven, and independent review has not started. See
[E2EE_READINESS.md](./E2EE_READINESS.md).

## Backups and logs

Backups can include PostgreSQL, uploaded storage, encrypted configuration, and
the material needed to operate current server encryption. An operator with the
backup passphrase and restored server secrets can read current content after
restore. Backup-archive encryption is operational protection, not E2EE.

Security audit and diagnostics code centrally redacts credentials, private-key
names, protocol state, key packages, recovery secrets, verification codes, and
envelope fields. Audit events retain identifiers, state names, versions, and
reason codes—not message bodies or cryptographic material.

## Development and production

- Development may log verification links when SMTP is absent.
- Production requires strong independent JWT, encryption, backup, and signing
  secrets.
- Never commit real secrets.
- A public E2EE claim remains forbidden until every applicable readiness gate,
  including legal review, fault testing, release signing, and independent
  security review, is complete.
