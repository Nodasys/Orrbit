# Orrbit Security Model

This document describes how Orrbit protects user data today and the roadmap toward stronger guarantees.

## What Orrbit is not

Orrbit does **not** claim WhatsApp-level end-to-end encryption (E2EE) in the current release. The API can decrypt stored messages and attachments when serving authorized users. Absolute security does not exist; we design for strong, auditable controls and honest documentation.

## Current model: application-level encryption at rest

### Messages and conversation messages

- Plaintext is **never** stored in PostgreSQL.
- Content is encrypted with **AES-256-GCM** before persistence.
- Each row stores: `encryptedContent`, `contentIv`, `contentAuthTag`, `encryptionKeyVersion`.
- Encryption and decryption are centralized in `apps/api/src/lib/encryption.ts`.
- The API decrypts content only after authorization checks and returns normal `content` fields to clients.

**Limitation:** The server holds the master key (`ENCRYPTION_MASTER_KEY`), so anyone with database **and** key access can decrypt data. This protects against casual DB leaks, not a compromised server.

### Attachments (message files)

- Binary files are encrypted on disk before storage.
- Metadata (IV, auth tag, key version, mime type, size) is stored in PostgreSQL.
- Files are served only through authenticated API routes after permission checks.
- Avatar images remain separately stored and may be publicly reachable as profile assets.

### Secrets at rest

| Secret | Storage |
|--------|---------|
| Passwords | Argon2 hash |
| Refresh tokens | SHA-256 hash |
| Email / login tokens | SHA-256 hash |
| Recovery codes | SHA-256 hash |
| TOTP secrets | AES-256-GCM encrypted blob |

## Authentication and account security

- Registration is **username-first** with normalized unique usernames.
- Password minimum length: **12** characters (client strength UX via zxcvbn; server enforces minimum).
- Email verification required before full access.
- Email changes use a pending + verification flow.
- Optional **TOTP 2FA** (authenticator apps) with hashed recovery codes.
- Sessions represent devices; refresh token rotation updates `lastActiveAt` without creating duplicate sessions.
- Redis-backed rate limiting on sensitive endpoints.
- Security events are appended to `SecurityAuditLog`.

## Key management

- `ENCRYPTION_MASTER_KEY`: base64-encoded, at least 32 bytes. Used for message/attachment/TOTP field encryption.
- `ENCRYPTION_KEY_VERSION`: integer version stored with ciphertext for future rotation.
- Rotation procedure (future): decrypt with old key version, re-encrypt with new key, bump version.

## Roadmap: true end-to-end encryption (E2EE)

Target for private conversations and direct messages:

1. **Client key generation** — X25519 or similar key pairs generated in the Electron renderer; private keys never sent to the server.
2. **Key exchange** — per-conversation or per-recipient session keys derived via ECDH; public keys published to the server.
3. **Encrypt before send** — renderer encrypts message body; API stores only ciphertext (+ metadata).
4. **Server blindness** — API cannot decrypt message content; search, moderation, and server-side previews require client-side or metadata-only approaches.
5. **Attachment E2EE** — encrypt file bytes client-side; server stores ciphertext blobs only.

Until E2EE ships, application-level encryption remains the production approach. Do not describe the current build as E2EE.

## Development vs production

- SMTP may be unset in development; verification links are logged to the API console.
- In production, SMTP and strong secrets (`ENCRYPTION_MASTER_KEY`, JWT secrets) are required.
- Never commit real secrets to the repository.
