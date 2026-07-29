# E2EE foundation and security-truthfulness final report

**Date:** 2026-07-29  
**Latest outcome:** Phase A hardening is materially improved but mandatory
manual/media/installer evidence remains incomplete; Phase B OpenMLS work was
not started and production E2EE remains blocked.

The dated hardening addendum at the end of this report is authoritative for the
latest run. Earlier sections preserve the prior foundation audit history.

## Verified current production behavior

- HTTPS/WSS protects traffic in transit when deployed correctly.
- Orrbit application code uses server-held AES-256-GCM for current
  `Message`, `ConversationMessage`, `DmMessage`, message-revision bodies,
  legacy `.enc` attachments, and TOTP secrets/challenges. The API can decrypt
  them after authorization.
- DM search text, revision search derivatives, quotations, server drafts,
  scheduled content, notification previews, link previews, captions, document
  extraction, checksums, and media metadata remain server-readable.
- New `MediaAttachment` objects have no Orrbit application encryption. Local
  storage relies on an encrypted host filesystem/volume where required;
  S3/MinIO writes request SSE-S3. The API/worker handles plaintext for
  validation, malware policy, processing, extraction, and previews.
- Electron `safeStorage` protects refresh credentials and local files for the
  Windows user. It is not an application-lock or endpoint-compromise boundary,
  and the renderer receives current message/draft plaintext for the UI.
- No production message protocol, private E2EE key, approved encryption
  device, encrypted-history recovery, E2EE attachment, or E2EE send flow exists.

## Contradictions and unsupported claims found

1. Security documentation mixed transport, application encryption, storage
   encryption, and E2EE terminology.
2. Old roadmap text proposed renderer-owned X25519 keys and raw primitives.
3. Attachment documentation generalized legacy `.enc` behavior to the newer
   plaintext media pipeline.
4. Drafts, search derivatives, quotations, previews, captions, extraction,
   scheduled content, and media metadata were not consistently disclosed as
   server-readable.
5. Private-channel lock icons implied a cryptographic property that membership
   restriction does not provide.
6. Login sessions, their mutable `trusted` flag, sync device IDs, and
   cryptographic devices were conflated.
7. Native notification privacy depended on renderer presentation and did not
   force generic text in the main process while Windows was locked.
8. DMs had no explicit immutable security mode, and participant-pair uniqueness
   could not represent a separate successor conversation.
9. There was no database backstop preventing current plaintext derivative
   writers from being used for a future E2EE conversation.
10. Client capability negotiation had no E2EE-specific gates, and no typed
    fail-closed route separated legacy messages from future opaque envelopes.
11. No trusted desktop protocol boundary, dedicated atomic state foundation,
    local-search contract, readiness model, or claim-policy CI check existed.
12. `storage/` in `.gitignore` accidentally hid the media storage-adapter source
    directory, even though production modules import it.
13. Desktop documentation still described Electron 33 behavior while the
    package uses Electron 43.2.0.
14. The first envelope schema review lacked a recipient-device FK and used an
    idempotency uniqueness that would block multi-recipient-device fanout.

## Canonical terminology

- `Encrypted in transit`
- `Encrypted at rest — readable by the Orrbit server`
- `Protected by storage encryption`
- `End-to-end encryption is not currently available`

The constants, DTOs, reusable conversation-status component, documentation,
diagnostics, and CI claim scanner use this model. Current conversations render
the explained server-readable state and never an E2EE badge. Remaining
private-channel/session lock icons were removed or replaced with precise text.

## Foundation implementation

### Conversation modes and database safety

- `DmConversation.securityMode` is persisted, typed, defaults existing/current
  data to `SERVER_ENCRYPTED`, and is immutable by database trigger.
- Direct uniqueness is `(participantKey, securityMode)`;
  `successorOfId` permits a separate future direct successor without converting
  history.
- No current route creates `END_TO_END_ENCRYPTED`.
- `E2eeEnvelope` is a dedicated opaque table. It requires an E2EE direct
  conversation, approved non-revoked devices with protocol public material,
  active sender/recipient membership, recipient-device FK integrity, and
  per-recipient-device idempotency.
- Triggers reject current `DmMessage`, `DmDraft`, `ScheduledMessage`, and
  `MediaAttachment` records for E2EE mode. Notification preview is constrained
  null for E2EE mode. Existing-data checks are validated.

Migrations:

- `20260729120000_e2ee_foundation`
- `20260729123000_e2ee_envelope_device_constraints`
- `20260729124000_validate_e2ee_foundation_constraints`

### Login sessions and cryptographic devices

- `UserSession` continues to authorize account access.
- `CryptographicDevice` is separate, has optional login-session provenance,
  protocol/public placeholders, explicit states, timestamps, and no private-key
  field.
- Foundation registration creates `INCOMPLETE` with no fake public blob.
- The account owns one monotonic directory-version counter. Serializable
  transactions retry bounded write conflicts; registration/revocation updates
  the version and append-only sanitized event.
- Revoked or incomplete devices are excluded from eligible-device reads.
- The renderer can register/revoke a feature-gated foundation record but cannot
  approve a device, upload protocol material through a profile API, or declare
  encryption trust.

### Capabilities, flags, and no downgrade

- Explicit capabilities cover foundation, registry, protocol, envelope,
  attachment format, local search, generic notifications, approval, and
  recovery. Desktop advertises only implemented foundation/registry/generic
  notification capabilities.
- Security-sensitive foundation endpoints require explicit client identity and
  capabilities. Missing capability and disabled-foundation attempts are
  audited.
- The typed send router chooses the existing writer only for
  `SERVER_ENCRYPTED`. E2EE/unknown mode, disabled flag, incomplete readiness,
  missing capability, protocol, or directory version returns
  `E2EE_NOT_AVAILABLE`; there is no legacy fallback.
- Flags are server-authoritative:
  `e2eeFoundationEnabled` may expose harmless foundation work;
  `e2eeProtocolSpikeEnabled` and
  `e2eeDirectMessageCreationEnabled` default false. Runtime diagnostics expose
  sanitized evaluated states, while readiness remains false regardless of a
  flag.
- Existing `FeatureFlagAudit` records changes. Central redaction now covers
  private/protocol/recovery/envelope keys; device actions, unsupported-client
  blocks, downgrade prevention, and local initialization failures record only
  identifiers, states, versions, and reason codes.

### Trusted desktop boundary and atomic state

- Main-process E2EE IPC validates the expected window, main frame, origin, and
  bounded UUID/version payload. Handler registration removes previous handlers.
- Preload exposes only status and foundation initialization. There is no raw
  private state, key export, generic encryption/decryption, or arbitrary
  primitive.
- `E2eeProtocolAdapter` names conversation/device operations but every protocol
  method explicitly throws `E2EE_NOT_AVAILABLE`.
- `e2ee-foundation-state.bin` is a dedicated, versioned `safeStorage` file.
  Writes serialize, fsync a temporary file, and atomically replace. State is
  partitioned per account/device and coordinates revision, directory version,
  idempotency key, and opaque outbox entry. It contains no plaintext message or
  protocol private state.
- This proves the foundation file’s crash behavior, not a future ratchet/MLS
  transaction or protection against rollback of an older valid whole file.
  Atomic protocol state therefore remains blocked.

### Notifications and local search

- Future E2EE notification rows have null preview. Main process independently
  forces `New encrypted message` for E2EE and generic text while Windows is
  locked. Current server-readable preferences remain unchanged.
- Activation uses validated opaque identifiers and commands, not content.
- Local E2EE search remains unavailable. A main-only foundation defines
  account/device partitioning and initialize/reuse/drop-and-rebuild migration
  decisions. There is no embedded encrypted FTS engine, renderer database
  access, server token hashing, or searchable encryption.

## Experimental protocol spike

`experiments/e2ee-protocol-spike` is private, outside npm workspaces, has no
dependency, rejects HTTP(S) transport, touches no production data, and is not
imported or packaged by production.

Candidate result:

| Candidate | Finding | Status |
|---|---|---|
| Signal libsignal | AGPL-3.0; upstream says external use is unsupported and APIs/bridge may change; native/Electron and experimental ARM64 support need proof | Blocked by legal/support review |
| OpenMLS | MIT; maintained Rust implementation; Windows x64 is tested upstream, but the Electron bridge, two-member policy, state migration, and prior critical fixes require review | Blocked by integration/storage proof |
| AWS mls-rs | Apache-2.0/MIT; flexible Rust/WASM/storage model; upstream states there is no full third-party audit and Orrbit has no Windows packaging proof | Blocked by audit/integration design |

Primary evidence:
[libsignal](https://github.com/signalapp/libsignal),
[OpenMLS](https://github.com/openmls/openmls),
[OpenMLS releases](https://github.com/openmls/openmls/releases),
[mls-rs](https://github.com/awslabs/mls-rs),
[mls-rs docs](https://docs.rs/crate/mls-rs/latest), and
[RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html).

No candidate dependency was installed. The required account/device,
offline/out-of-order/replay/corruption/upgrade/crash/Electron/Windows matrix is
honestly `BLOCKED_NOT_RUN`; a fake protocol simulator was not substituted.

## Documentation corrections

- `README.md`: security/readiness disclosure and links.
- `docs/security.md`: canonical current model, field evidence, renderer
  boundary, attachment split, sessions/devices, backups/logs, stop gates.
- `docs/E2EE_ARCHITECTURE.md`: implementation links, real Prisma/offline paths,
  audited implementation facts, and conservative primary direction.
- `docs/ATTACHMENTS.md`: legacy `.enc` versus new local/S3 media behavior,
  plaintext processing/derivatives, and E2EE attachment block.
- `docs/SECURITY_CAPABILITIES.md`: required per-data-type matrix.
- `docs/E2EE_FOUNDATION_IMPLEMENTATION.md`: implemented foundation and limits.
- `docs/E2EE_READINESS.md`: machine/human gates and latest evidence.
- `docs/E2EE_LIBRARY_EVALUATION.md`: candidate legal/support/platform findings
  and honest negative result.
- `docs/E2EE_FOUNDATION_VALIDATION.md`: automated evidence and remaining manual
  checklist.
- `docs/PRIVATE_MESSAGING.md`: server readability, mode/successor strategy,
  plaintext drafts/search/previews, no downgrade.
- `docs/NOTIFICATIONS.md`: preview storage, E2EE null/generic rule, lock behavior.
- `docs/synchronization-authorization.md`: sync IDs versus crypto devices and
  plaintext offline cache.
- `docs/operations.md`: backups contain current server-readable data and
  restoration material.
- `docs/desktop-security-update-recovery.md`: same-user `safeStorage` limit,
  foundation file/IPC, session wording, search status.
- `docs/desktop-background-offline-deeplinks-notifications-checklist.md`:
  Electron 43 behavior and lock/E2EE notification checks.
- `docs/desktop-diagnostics-resource-shortcut-accessibility.md`: sanitized E2EE
  diagnostic scope.
- `docs/updates/release-checklist.md`: claims, readiness, package-boundary, and
  Authenticode gates.
- `docs/GLOBAL_USER_DISCOVERY.md`: composite security-mode direct uniqueness.
- `docs/document-discovery.md`: server-readable extraction/search disclosure.
- `docs/windows-desktop-integration.md`: current Electron integration fact.

## Validation results

| Area | Result |
|---|---|
| Formatting | `git diff --check` passed; repository has no formatter script |
| Lint | No lint script/configured lint command exists |
| Shared build | Passed |
| Prisma generation | Passed |
| API build/type-check | Passed |
| Desktop type-check/build | Passed |
| Claim policy | Passed |
| Foundation tests | 12 passed plus claim-policy test |
| Shared tests | 72 passed |
| DM tests | 39 passed |
| Notification tests | 9 passed |
| Media tests | 18 passed |
| Desktop integration | 18 passed |
| Desktop reliability/security | 21 passed |
| Desktop systems/diagnostics | 8 passed |
| API tests | 36 passed with `--test-force-exit` |
| Migration deploy | 39/39 migrations passed on PostgreSQL 16 |
| Live database constraints | Mode immutability, successor coexistence, device concurrency, fanout, and non-member rejection passed |
| Spike isolation | 2 tests and boundary check passed; protocol matrix blocked/not run |
| Windows package | Electron 43.2.0 x64 `win-unpacked` package passed |
| Spike package exclusion | Production source/import and packaged marker scans passed |
| Authenticode | `NotSigned`; release gate blocked |
| Windows ARM64 protocol package | Not run; no approved candidate or target |
| Manual UI/OS checks | Still required; unchecked in validation document |

The normal API npm test command completed its assertions but retained an open
handle and hit the external 120-second command timeout. Re-running the same
five files with Node’s `--test-force-exit` produced 36/36 passing tests. The
stale test processes were stopped before final Prisma generation.

Principal commands:

```text
npm run build:shared
npm run prisma:generate
npm run prisma:deploy --workspace @orrbit/api
npm run typecheck --workspace @orrbit/api
npm run typecheck --workspace @orrbit/desktop
npm run build --workspace @orrbit/api
npm run build --workspace @orrbit/desktop
npm run security:claims
npx dotenv-cli -e .env -- npm run test:e2ee-foundation
npm run test:shared
npm run test:dm
npm run test:notifications
npm run test:media
npm run test:desktop-integration
npm run test:desktop-reliability
npm run test:desktop-systems
node --import tsx --test --test-force-exit <API test files>
npm test  (in experiments/e2ee-protocol-spike)
npm run pack:win --workspace @orrbit/desktop
npm run security:package-boundary
Get-AuthenticodeSignature apps/desktop/release/win-unpacked/Orrbit.exe
git diff --check
```

PostgreSQL transaction scripts additionally tested mode mutation, successor
coexistence, multi-device fanout, and outsider-device rejection. Docker
PostgreSQL/Redis were started for migration/integration checks and stopped
afterward.

## Modified files

```text
.github/workflows/ci.yml
.gitignore
README.md
apps/api/prisma/schema.prisma
apps/api/src/lib/security-audit.ts
apps/api/src/middlewares/authenticate.ts
apps/api/src/modules/compatibility/compatibility.service.ts
apps/api/src/modules/dm/conversation.service.ts
apps/api/src/modules/dm/dm-mapper.ts
apps/api/src/modules/dm/dm-notification.service.ts
apps/api/src/modules/dm/dm.routes.ts
apps/api/src/modules/dm/message.service.ts
apps/api/src/modules/feature-flags/feature-flag.service.ts
apps/api/src/modules/notifications/notification.mapper.ts
apps/api/src/modules/notifications/notification.service.ts
apps/api/src/routes/index.ts
apps/api/src/types/fastify.d.ts
apps/desktop/src/ipc-channels.ts
apps/desktop/src/main/app-activity.ts
apps/desktop/src/main/desktop-notifications.ts
apps/desktop/src/main/diagnostics-core.test.ts
apps/desktop/src/main/diagnostics.ts
apps/desktop/src/main/index.ts
apps/desktop/src/preload/bridge-types.ts
apps/desktop/src/preload/index.d.ts
apps/desktop/src/preload/index.ts
apps/desktop/src/renderer/src/components/ChannelSidebar.tsx
apps/desktop/src/renderer/src/components/ChatHeader.tsx
apps/desktop/src/renderer/src/components/dm/DmComposer.tsx
apps/desktop/src/renderer/src/components/dm/DmConversationView.tsx
apps/desktop/src/renderer/src/components/layout/NavigationSidebar.tsx
apps/desktop/src/renderer/src/components/modals/CreateChannelModal.tsx
apps/desktop/src/renderer/src/components/settings/SettingsControls.tsx
apps/desktop/src/renderer/src/components/settings/sections/AccountSections.tsx
apps/desktop/src/renderer/src/i18n/locales/en.json
apps/desktop/src/renderer/src/i18n/locales/fr.json
apps/desktop/src/renderer/src/lib/api.ts
apps/desktop/src/renderer/src/lib/feature-flags.ts
apps/desktop/src/renderer/src/lib/notification-presentation.test.ts
apps/desktop/src/renderer/src/lib/notification-presentation.ts
apps/desktop/src/renderer/src/store/notifications.ts
docs/ATTACHMENTS.md
docs/E2EE_ARCHITECTURE.md
docs/GLOBAL_USER_DISCOVERY.md
docs/NOTIFICATIONS.md
docs/PRIVATE_MESSAGING.md
docs/desktop-background-offline-deeplinks-notifications-checklist.md
docs/desktop-diagnostics-resource-shortcut-accessibility.md
docs/desktop-security-update-recovery.md
docs/document-discovery.md
docs/operations.md
docs/security.md
docs/synchronization-authorization.md
docs/updates/release-checklist.md
docs/windows-desktop-integration.md
package.json
packages/shared/src/constants/compatibility.ts
packages/shared/src/index.ts
packages/shared/src/schemas/notifications.ts
packages/shared/src/types/dm-dto.ts
packages/shared/src/utils/redaction.ts
```

## Created files

```text
apps/api/prisma/migrations/20260729120000_e2ee_foundation/migration.sql
apps/api/prisma/migrations/20260729123000_e2ee_envelope_device_constraints/migration.sql
apps/api/prisma/migrations/20260729124000_validate_e2ee_foundation_constraints/migration.sql
apps/api/src/modules/e2ee/device-directory.integration.test.ts
apps/api/src/modules/e2ee/device-directory.service.ts
apps/api/src/modules/e2ee/e2ee-routing.test.ts
apps/api/src/modules/e2ee/e2ee-routing.ts
apps/api/src/modules/e2ee/e2ee-schema.test.ts
apps/api/src/modules/e2ee/e2ee.routes.ts
apps/desktop/src/main/e2ee-ipc-core.ts
apps/desktop/src/main/e2ee-ipc.test.ts
apps/desktop/src/main/e2ee-ipc.ts
apps/desktop/src/main/e2ee-local-search.test.ts
apps/desktop/src/main/e2ee-local-search.ts
apps/desktop/src/main/e2ee-protocol-adapter.ts
apps/desktop/src/main/e2ee-state-core.test.ts
apps/desktop/src/main/e2ee-state-core.ts
apps/desktop/src/main/e2ee-state-store.ts
apps/desktop/src/renderer/src/components/security/ConversationSecurityStatus.test.tsx
apps/desktop/src/renderer/src/components/security/ConversationSecurityStatus.tsx
docs/E2EE_FOUNDATION_FINAL_REPORT.md
docs/E2EE_FOUNDATION_IMPLEMENTATION.md
docs/E2EE_FOUNDATION_VALIDATION.md
docs/E2EE_LIBRARY_EVALUATION.md
docs/E2EE_READINESS.md
docs/SECURITY_CAPABILITIES.md
experiments/e2ee-protocol-spike/candidate-results.json
experiments/e2ee-protocol-spike/mock-transport.mjs
experiments/e2ee-protocol-spike/package.json
experiments/e2ee-protocol-spike/README.md
experiments/e2ee-protocol-spike/spike.test.mjs
experiments/e2ee-protocol-spike/verify-boundary.mjs
packages/shared/src/constants/security.test.ts
packages/shared/src/constants/security.ts
packages/shared/src/types/e2ee-dto.ts
scripts/security/check-claims.mjs
scripts/security/check-claims.test.mjs
scripts/security/security-claims-allowlist.json
scripts/security/verify-package-boundary.mjs
```

The four files under `apps/api/src/modules/media/storage/` pre-existed this
phase but were accidentally ignored by the broad `storage/` rule. Narrowing the
rule makes those required sources visible to version control; they were not
rewritten as E2EE work.

## Remaining blockers and next phase

Orrbit must still not be described as E2EE because no reviewed protocol is
installed, no participant device owns production private material, the server
still decrypts current bodies and reads derivatives/media, no protocol state
transaction has been proven, recovery/approval/attachment/search policies are
unapproved, the Windows package is unsigned, manual OS/UI validation remains,
and independent review has not started.

Recommended next phase:

1. Obtain written legal/distribution and external-support decisions for one
   candidate.
2. Approve recovery, device-verification, attachment metadata, local retention,
   and abuse-reporting product policies.
3. On a disposable branch, integrate only that candidate behind the existing
   main-process boundary and its own storage contract.
4. Run the complete multi-device/crash/upgrade/Windows x64 matrix; add ARM64
   only for an approved distribution target.
5. Plan independent review and configure verifiable Authenticode signing.
6. Keep direct-message creation disabled until every applicable readiness gate
   is complete.

---

## Phase A hardening addendum — 2026-07-29

### Decision

**NO-GO TO PHASE B.** The task required stopping before OpenMLS when a
mandatory foundation gate was not proven. Packaged Windows workstation-session
evidence, complete media processor/native-multipart/KMS evidence, and
clean-profile installer upgrade/reinstall evidence remain incomplete. The
current installer is also unsigned, which the task permits only while signing
remains a release blocker.

No OpenMLS version, commit, official-source review, dependency, license
finding, integration boundary, four-device result, atomic-state result,
packaging result, benchmark, or technical go/no-go exists for this run.

### API lifecycle

Active-resource diagnostics reduced the post-test state to a
`TCPSocketWrap`. The root cause was the eagerly connected shared `ioredis`
client imported by message/link-preview paths. Runtime resources also lacked a
single testable owner.

`runtime.ts` now owns start/stop; Redis disconnect is idempotent; shared API
teardown closes Redis and Prisma; test teardown uses the same path. The normal
API suite passed 37 tests and returned naturally in about seven seconds. No
normal script uses forced exit or an arbitrary timeout.

### Static analysis and CI

Biome 2.5.6 is the single linter/formatter. Root commands now include `lint`,
`lint:fix`, `format`, `format:check`, `typecheck`, `test`, and `validate`.
Formatting is limited to changed source files to avoid an unrelated repository
rewrite. A standard-library scanner enforces renderer/process and suppression
boundaries.

Lint passed with 48 pre-existing React hook dependency warnings and zero
errors. Format check and type checking passed. CI now gates formatting, lint,
static boundaries, type checking, claims, 39-migration validation, the full
regression suite, local/MinIO media, reliability, the Windows build, package
exclusion, signing readiness, and real installer validation.

### Migrations

The disposable PostgreSQL 16 harness passed:

- fresh apply of all 39 migrations, required constraints/indexes/triggers, and
  API health with PostgreSQL and Redis;
- upgrade from 36 pre-foundation migrations with users, session, workspace,
  channel, workspace message/revision/reaction, direct conversation,
  messages/reply/revision/reaction/draft, sync cursor, notification, and media;
- retention and authorized decryption of legacy DM content, search text,
  notification, media, and identity;
- `SERVER_ENCRYPTED` defaults, no successor duplication, and zero fabricated
  cryptographic devices/envelopes;
- visible constraint failure with data retained, exact repair, rolled-back
  migration resolution, retry, and final schema validation.

No migration was created or modified by this hardening run.

### Current DM and compatibility

The database-backed current-DM regression passed create/reopen, request
acceptance, send and idempotent offline reconciliation, edit/revision, reply,
reaction add/remove, read state, draft, search, notification, multiple
sessions, revocation, and delete. It asserted `SERVER_ENCRYPTED` and zero E2EE
envelopes/cryptographic devices.

Compatibility tests passed for pre-mode, server-only, foundation-aware,
missing-registry, malformed/future, unknown-mode, and expired-snapshot clients.
Authentication remains separate. Renderer booleans and feature flags cannot
bypass authoritative capabilities or turn an E2EE request into a legacy send.

### Windows notifications and background

Main-process notification resolution now independently forces:

- future E2EE fixture: `Orrbit` / `New encrypted message`;
- locked legacy fixture: `Orrbit` / `You have a new notification`;
- unlocked legacy fixture: only the permitted renderer presentation.

Tests supplied message/draft/quote text, URL, link title, filename, caption,
invite code, protocol ciphertext, key package, and verification code and
proved none survives an E2EE notification. Focus, DND, pause, hidden/minimized,
system suspend, screen-lock policy, attention, and resource tests passed.

Actual packaged Windows lock/unlock, suspend/resume, logout, shutdown, and
notification activation were not manually executed. The checklist remains
unchecked.

### Media

Local integration passed resumable chunks, retry idempotency, checksum,
deduplication, quota, private authorization, removed-member denial, range
delivery, expiry, abandoned cleanup, adapter confinement, byte accounting, and
deletion.

The Docker MinIO integration passed bucket/credential setup, upload/download,
range, private unsigned denial, signed URL and expiry, wrong credentials,
missing object, traversal, outage, restart durability, and the same application
resumable workflow. An AES256 request against MinIO without KMS failed closed.
Objects written with the explicit test setting `none` record
`external_unverified`.

Native S3 multipart is not implemented: Orrbit assembles application chunks
and makes one final `PutObject`. Full antivirus/quarantine, media processor,
backup/diagnostic, temporary S3 cleanup, and TLS KMS/KES success evidence
remain incomplete.

### Installer and signing

The real assisted NSIS `Orrbit-0.1.0-win-x64.exe` passed silent installation,
PE x64/version/product checks, launch, single instance, start-with-Windows
creation/removal, installer-owned `orrbit://` creation/removal, silent
uninstall, and user-data retention. JSON evidence contains the exact artifact
hash.

The artifact is `NotSigned`. Local builds remain allowed and explicitly
non-public. `ORRBIT_PUBLIC_RELEASE=true` requires environment-driven signing
credentials before build and a `Valid` post-package Authenticode result. No
private certificate or key was created or committed.

Fresh-profile, tray/icon, installed notification, credential/cache/update,
reinstall, previous-installer upgrade, and SmartScreen observations remain
manual.

### Product decisions

Ten ADRs establish the proposed first beta: new one-to-one successor DMs,
text-only, future-only history for new devices, existing-device approval,
explicit loss semantics, future-content revocation, local-only search, generic
notifications, no attachments, and no selected recovery backup. Workspaces,
groups, bots, integrations, existing-history conversion, server previews,
server search, and plaintext fallback are excluded.

### Commands and results

Principal successful commands:

```text
npm test --workspace @orrbit/api
npm run lint
npm run format
npm run format:check
npm run typecheck
npm run test:migrations
npm run test:dm
npm run test:compatibility
npm run test:desktop-integration
npm run test:desktop-systems
npm run test:media
npm run test:media:local
npm run test:media:minio
npm run desktop:signing-readiness
npm run dist:win --workspace @orrbit/desktop
npm run desktop:validate-installer
```

The first disposable-schema media attempt failed because PostgreSQL extensions
are database-scoped; the repeatable harness was corrected to create a
disposable database. The first installer validator attempt exposed invalid
NSIS `/D=` quoting; the exact stale test record was removed and the harness was
corrected. The final local and MinIO tests and final real-installer lifecycle
passed.

Final `npm run validate` passed on 2026-07-29: formatting, lint (zero errors;
48 existing React Hook diagnostics remained warnings), type checking,
security-claim and package-boundary scans, migration validation, and all 254
automated tests completed successfully without skipped or cancelled tests.

### Files changed in this hardening run

Created:

```text
apps/api/src/lib/api-lifecycle.ts
apps/api/src/modules/dm/existing-dm-regression.integration.test.ts
apps/api/src/runtime.ts
apps/api/src/tests/api-lifecycle.test.ts
apps/api/src/tests/test-lifecycle.ts
apps/desktop/resources/installer.nsh
biome.json
docs/COMPATIBILITY_MATRIX.md
docs/E2EE_ATOMIC_STATE_TESTS.md
docs/E2EE_OPENMLS_LEGAL_AND_MAINTENANCE.md
docs/E2EE_OPENMLS_PACKAGING.md
docs/E2EE_OPENMLS_REQUIREMENT_MATRIX.md
docs/E2EE_OPENMLS_SPIKE.md
docs/E2EE_PRODUCT_DECISIONS.md
docs/MEDIA_STORAGE_VALIDATION.md
docs/TEST_LIFECYCLE.md
docs/WINDOWS_INSTALLER_VALIDATION.md
docs/WINDOWS_SIGNING_READINESS.md
scripts/desktop/check-signing-readiness.mjs
scripts/desktop/validate-windows-installer.ps1
scripts/format-changed.mjs
scripts/media/test-database.ts
scripts/media/validate-local.ts
scripts/media/validate-minio.ts
scripts/migrations/api-smoke.ts
scripts/migrations/validate.ts
scripts/security/check-static-boundaries.mjs
scripts/test/report-active-resources.mjs
```

Modified:

```text
.env.example
.github/workflows/ci.yml
apps/api/package.json
apps/api/src/config/env.ts
apps/api/src/lib/mappers.ts
apps/api/src/lib/redis.ts
apps/api/src/modules/auth/auth.service.ts
apps/api/src/modules/compatibility/compatibility.test.ts
apps/api/src/modules/conversations/conversation.service.ts
apps/api/src/modules/e2ee/e2ee-routing.test.ts
apps/api/src/modules/gifs/gif-settings.service.ts
apps/api/src/modules/gifs/gif.routes.ts
apps/api/src/modules/gifs/providers/custom.provider.ts
apps/api/src/modules/gifs/providers/resolve.ts
apps/api/src/modules/installation/installation.routes.ts
apps/api/src/modules/installation/installation.service.ts
apps/api/src/modules/instance-admin/ownership.service.ts
apps/api/src/modules/lifecycle/lifecycle.integration.test.ts
apps/api/src/modules/media/blob.service.ts
apps/api/src/modules/media/media-foundation.test.ts
apps/api/src/modules/media/storage/index.ts
apps/api/src/modules/media/storage/local.ts
apps/api/src/modules/media/storage/s3.ts
apps/api/src/modules/media/storage/types.ts
apps/api/src/modules/media/upload.integration.test.ts
apps/api/src/modules/messages/message.service.ts
apps/api/src/modules/search/search.service.ts
apps/api/src/modules/settings/avatar.service.ts
apps/api/src/routes/health.routes.ts
apps/api/src/server.ts
apps/api/src/websocket/index.ts
apps/desktop/electron-builder.yml
apps/desktop/src/main/app-recovery.ts
apps/desktop/src/main/desktop-integration.ts
apps/desktop/src/main/desktop-notification-core.test.ts
apps/desktop/src/main/desktop-notification-core.ts
apps/desktop/src/main/desktop-notifications.ts
apps/desktop/src/renderer/src/components/security/ConversationSecurityStatus.test.tsx
apps/desktop/src/renderer/src/components/security/ConversationSecurityStatus.tsx
apps/desktop/src/renderer/src/components/settings/SettingsControls.tsx
apps/desktop/src/renderer/src/components/settings/sections/AccountSections.tsx
apps/desktop/src/renderer/src/components/updates/DesktopUpdateHost.tsx
apps/desktop/src/renderer/src/lib/connection-manager.ts
apps/desktop/src/renderer/src/store/chat.ts
apps/desktop/src/renderer/src/store/startup.ts
apps/desktop/src/renderer/src/store/thread.ts
apps/desktop/src/renderer/src/views/entry/EntryAuthView.tsx
apps/desktop/src/renderer/src/views/startup/ConnectionErrorView.tsx
apps/desktop/src/renderer/src/views/startup/UnconfiguredInstanceView.tsx
apps/desktop/src/renderer/src/views/startup/WaitingForInstanceView.tsx
apps/desktop/src/renderer/src/views/startup/WelcomeView.tsx
apps/update-worker/src/extract/safe-tar.ts
apps/update-worker/src/recovery.ts
docker-compose.yml
docs/ATTACHMENTS.md
docs/desktop-background-offline-deeplinks-notifications-checklist.md
docs/E2EE_FOUNDATION_FINAL_REPORT.md
docs/E2EE_READINESS.md
docs/SECURITY_CAPABILITIES.md
docs/updates/release-checklist.md
package-lock.json
package.json
packages/shared/src/constants/security.test.ts
packages/shared/src/constants/security.ts
packages/shared/src/schemas/instance-admin.ts
scripts/reliability/run.ts
```

The broad modified list includes narrow Biome compliance fixes required to
turn lint errors into a working monorepo gate. It does not include a wholesale
format of unchanged files.
