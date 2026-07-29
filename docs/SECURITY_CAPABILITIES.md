# Orrbit security-capability matrix

This matrix describes current production behavior, not the intended future
architecture. “Transit” means **Encrypted in transit** when HTTPS/WSS is
correctly deployed. “App at rest” means Orrbit application code encrypts the
field before storage. “Storage” means **Protected by storage encryption** only
when the host volume/filesystem or object-store setting provides it.

No row below is currently E2EE. **End-to-end encryption is not currently
available.**

| Data type | Transit | App at rest | Storage | Server can decrypt/read | Renderer gets plaintext | Search | Notifications | E2EE | Important limitations |
|---|---|---|---|---|---|---|---|---|---|
| Workspace messages (`Message`) | HTTPS/WSS | Body: AES-256-GCM | Deployment-dependent | Yes | Yes | Current server search cannot reliably search ciphertext; derivatives may be plaintext | Body-derived previews may be generated after server decryption | No | Body row is encrypted; metadata, mentions, reactions, quotations, and media links are separate |
| Workflow messages (`ConversationMessage`) | HTTPS/WSS | Body: AES-256-GCM | Deployment-dependent | Yes | Yes | Server workflow metadata remains readable | Mentions/replies can include server-generated previews | No | Conversation title, description, status, assignment, priority, and routing metadata are plaintext |
| Direct messages (`DmMessage`) | HTTPS/WSS | Body: AES-256-GCM | Deployment-dependent | Yes | Yes | Plaintext `searchText` | Current preference may persist/display preview | No | Existing and current-created DMs are `SERVER_ENCRYPTED`; API decrypts bodies |
| Message edits and revisions | HTTPS/WSS | Revision body: AES-256-GCM | Deployment-dependent | Yes | Yes | DM `searchTextPrevious` is plaintext | Not normally a separate notification body | No | Revision metadata is plaintext |
| Replies and quotation snapshots | HTTPS/WSS | Referenced message body may be AES-GCM | Deployment-dependent | Yes | Yes | Snapshot can be returned with search/result context | May be used to derive current previews | No | `MessageQuotation.snapshotExcerpt` and `DmMessageQuotation.snapshotExcerpt` are plaintext |
| DM and channel drafts | HTTPS for server copy; local IPC | Server drafts: none; local file: `safeStorage` | Deployment/OS-dependent | Yes for server drafts | Yes | No dedicated search | No | `DmDraft.content` and `ChannelDraft.content` are plaintext DB fields; local decrypted draft is renderer-accessible |
| Scheduled messages | HTTPS | None for scheduled `content` | Deployment-dependent | Yes | Yes | No dedicated search | Delivery may later notify | No | Content, captions, mention/quotation IDs, and schedule metadata are server-readable |
| Reactions | HTTPS/WSS | None | Deployment-dependent | Yes | Yes | Not body search | Can trigger activity events | No | Emoji, actor, message, and timestamps are plaintext metadata |
| DM search index/text | HTTPS | None | Deployment-dependent | Yes | Yes, as results | PostgreSQL/plaintext `searchText` | No | No | Structurally forbidden for future E2EE envelopes |
| Link previews | HTTPS | None | Deployment-dependent | Yes | Yes | URL/domain/title/description may be queried | Preview data can appear in message UI | No | Fetching reveals URL to server/provider; unsuitable for automatic E2EE processing |
| Legacy attachments (`Attachment`, `.enc`) | HTTPS | Bytes: server-held AES-256-GCM | Deployment-dependent | Yes | Yes after authorized download | Metadata only | Filename may appear in current UI/events | No | Separate legacy path; API decrypts bytes |
| New media attachments | HTTPS | No application encryption for local/S3 objects | Local encrypted volume or accepted SSE-S3 request only | Yes | Yes after authorized download | Metadata and extracted content may be searchable | Filename/caption can appear in current UI | No | Server receives plaintext for validation/scanning/processing; `external_unverified` means no storage-encryption claim; S3 SSE is infrastructure encryption, never E2EE |
| Image thumbnails/previews | HTTPS | None in media application layer | Local volume or requested SSE-S3 | Yes | Yes | Metadata may be indexed | May appear visually | No | Server derives these from plaintext media |
| Video poster/compatibility frames | HTTPS | None in media application layer | Local volume or requested SSE-S3 | Yes | Yes | Metadata only | May appear visually | No | Server ffmpeg processing uses plaintext temporary input/output |
| Audio waveforms | HTTPS | None (`waveformJson`) | Deployment-dependent | Yes | Yes | Metadata only | May appear visually | No | Waveform is a body-derived plaintext database field |
| Document extraction text | HTTPS | None | Deployment-dependent | Yes | Yes as excerpt/results | PostgreSQL full-text search | Excerpts may appear in UI | No | `DocumentTextSegment.content` and preview excerpt are plaintext |
| Notification previews | HTTPS/WSS plus OS channel | None | Deployment/OS-dependent | Yes | Yes | No | Plaintext `Notification.preview`, up to 280 chars | No | Future E2EE mode enforces null; lock state forces generic native text |
| Local desktop cache | Local IPC | Whole file via Electron `safeStorage` | Windows-user protection | API already supplied plaintext; local main can decrypt | Yes | No local FTS | Can feed UI after unlock | No | Same-Windows-user processes may request decryption; renderer receives decrypted records |
| Offline outbox | Local IPC | Whole file via Electron `safeStorage` | Windows-user protection | Server reads after send | Yes | No | No content in activation payload | No | Contains plaintext content after local decryption; legacy send queue only |
| E2EE foundation state | Local IPC | Dedicated whole file via Electron `safeStorage` | Windows-user protection | No server copy in foundation | Renderer gets counts/status only | No | No | No | Contains identifiers, revisions, directory versions, and opaque outbox bytes only; no protocol private state exists |
| Refresh tokens | HTTPS | Server: SHA-256 hash; desktop: `safeStorage` | Deployment/OS-dependent | Server validates hash; main owns local token | No stored refresh token in renderer | No | No | No | Short-lived access token remains in renderer memory |
| TOTP secrets/challenges | HTTPS | Server-held AES-256-GCM | Deployment-dependent | Yes | Setup secret is displayed during enrollment | No | Security events only | No | Server must decrypt to validate codes |
| Database backups | Backup transport depends on destination | Outer archive: OpenSSL AES-256-CBC/PBKDF2 | Destination-dependent | Yes after restore with secrets | No normal renderer path | Restored indexes work | Restored previews work | No | Archive can include data and server decryption material; operator can restore/read |
| Media backups | Backup transport depends on destination | Outer backup archive when included | Destination-dependent | Yes after restore | No normal renderer path | Restored extraction/metadata may work | Restored media may appear | No | Database-only backup cannot restore S3 media; rclone source must be configured |
| Application/proxy logs | Transport depends on log sink | None by Orrbit | Host/log-sink dependent | Operator can read | Diagnostics may show redacted subset | Operational search only | Generic operational alerts | No | Policy forbids bodies/tokens; prevention relies on central redaction and disciplined call sites |
| Diagnostic reports | Local export | None for exported JSON | Destination-dependent | User/support can read report | Renderer supplies a bounded summary | No | No | No | Central redaction removes content/identity/path/credential and future protocol-state keys; report itself is not encrypted |
| Cryptographic device directory foundation | HTTPS | No secret material; public blob absent | Deployment-dependent | Yes | Typed status may be displayed internally | No | Device-change events only | No | Separate from login sessions; monotonic version and audit events do not prevent malicious-server equivocation |

## Code evidence

- Application encryption: `apps/api/src/lib/encryption.ts`,
  `apps/api/src/lib/message-crypto.ts`
- Current schemas and constraints: `apps/api/prisma/schema.prisma` and
  `apps/api/prisma/migrations/20260729120000_e2ee_foundation/migration.sql`
- Legacy attachment encryption:
  `apps/api/src/modules/attachments/attachment.service.ts`
- New media storage and processing: `apps/api/src/modules/media/`
- Notifications: `apps/api/src/modules/notifications/`,
  `apps/api/src/modules/dm/dm-notification.service.ts`,
  `apps/desktop/src/main/desktop-notifications.ts`
- Desktop protected files: `apps/desktop/src/main/session-store.ts`,
  `apps/desktop/src/main/offline-store.ts`,
  `apps/desktop/src/main/e2ee-state-store.ts`
- Backups: `apps/api/src/modules/operations/backup.service.ts`
- Central redaction: `packages/shared/src/utils/redaction.ts`,
  `apps/desktop/src/main/diagnostics-core.ts`

The matrix must be updated when a schema, storage driver, processor, search
path, notification policy, backup format, or security mode changes. The CI
security-claim check is a guardrail, not a substitute for that review.
