# E2EE readiness

Updated: 2026-07-29. The machine-readable source is `E2EE_READINESS` in
`packages/shared/src/constants/security.ts`. The API and diagnostics expose its
sanitized state. A feature flag cannot turn an incomplete gate into a complete
one.

| Gate | State | Evidence or blocker |
|---|---|---|
| Canonical wording and claim scan | Complete | Canonical labels plus CI claim scanner |
| Conversation modes and derivatives | Complete | Immutable mode and database guards |
| Fresh/upgrade/failure migrations | Complete | Disposable PostgreSQL 16 harness, 39 migrations |
| Existing DM regression | Complete | Current create/reopen/send/reconcile/edit/delete/reply/reaction/read/draft/search/session flow |
| Old-client compatibility | Complete | Legacy, server-only, malformed, missing registry, unknown mode, expired snapshot |
| API natural test exit | Complete | Shared runtime teardown; 37 API tests returned naturally |
| Lint, format, type, CI | Complete | Biome 2.5.6, static boundary scanner, root/CI/release commands |
| Cryptographic-device directory | In progress | Neutral records/versioning exist; no protocol key or approval flow |
| Device-directory versioning | Complete | Monotonic counter and events |
| Capability negotiation | In progress | Foundation contract exists; no protocol/version selected |
| No downgrade | Complete | Server-authoritative router plus DB backstops |
| Trusted desktop boundary | In progress | Narrow typed IPC and unavailable adapter; no crypto process/library |
| Generic E2EE notification policy | Complete | Main process ignores renderer preview and forces generic text |
| Packaged Windows lock/unlock | In progress | Policy tests pass; actual OS lock/unlock/suspend/logout evidence is unchecked |
| Local/MinIO media | In progress | Core workflows pass; processor, backup, native S3 multipart, and KMS success evidence missing |
| Real NSIS installer | In progress | Install/launch/single/startup/protocol/uninstall pass; clean-profile upgrade and notification checks missing |
| Signing integration | Complete | Environment-driven credentials, preflight, post-package signature gate |
| Signed production installer | Blocked | Current artifact is `NotSigned` |
| Initial product decisions | Complete | Ten conservative ADRs accepted/proposed/blocked explicitly |
| Local-only E2EE search | In progress | Product decision exists; encrypted local index does not |
| Recovery design | Blocked | No reviewed E2EE recovery mechanism |
| E2EE attachment design | Blocked | First beta excludes it; future format not selected |
| OpenMLS legal review | Not started | Phase B gate failed |
| OpenMLS technical spike | Not started | Phase B gate failed |
| OpenMLS packaging | Not started | No OpenMLS artifact exists |
| Atomic protocol state/crash safety | Blocked | Foundation store is not MLS state |
| Multi-device and fault injection | Not started | Requires selected protocol |
| Independent review planned | Not started | Owner, scope, and date not assigned |
| Independent review complete | Not started | Final integration does not exist |

## Phase A gate

Automated foundation results are strong: lifecycle, formatting, lint, type
checking, migrations, current DM behavior, compatibility, no-downgrade,
notification privacy policy, local/MinIO core storage, and a real NSIS lifecycle
all pass.

Phase A is nevertheless **NO-GO for Phase B** because mandatory evidence is
still missing:

1. actual packaged Windows workstation lock/unlock, suspend/resume, logout, and
   notification activation evidence;
2. full local-media processor/quarantine/backup evidence and native S3
   multipart or an explicit product decision to omit it;
3. MinIO SSE-S3 success with TLS and KMS/KES (failure without KMS is proven);
4. clean-profile reinstall/upgrade and installed notification/credential/update
   validation;
5. a valid signed production artifact remains unavailable, although the task
   explicitly permits this while keeping it a release blocker.

The explicit task rule says to stop before OpenMLS when a mandatory foundation
gate is unproven. Therefore no official OpenMLS evaluation or technical work
was started.

## Production gate

Production E2EE readiness is false. Existing/current conversations remain
`SERVER_ENCRYPTED`; the API can decrypt current content and many derivatives
and media are server-readable. There is no protocol implementation, production
private key, E2EE message, E2EE attachment, recovery mechanism, completed
independent review, or signed beta package.
