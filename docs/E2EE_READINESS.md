# E2EE readiness

The machine-readable source is `E2EE_READINESS` in
`packages/shared/src/constants/security.ts`. `GET /api/e2ee/readiness` and
desktop diagnostics expose only the sanitized status.

| Gate | State | Evidence or blocker |
|---|---|---|
| Canonical documentation consistent | Complete | Canonical constants, security docs, capability matrix, claim CI |
| No misleading UI claims | Complete | Mode-driven status component; private-channel lock removed; session wording corrected |
| Conversation security modes | Complete | Prisma enum/default, typed DTO, immutable DB trigger |
| Database derivative constraints | Complete | Mode guards for messages, drafts, schedules, media, envelopes, notification preview |
| Cryptographic device registry | In progress | Foundation records/version/events exist; no protocol material or approval |
| Device-list versioning | Complete | Atomic user counter and unique append-only event version |
| Capability negotiation | In progress | Explicit capabilities and strict foundation endpoint check; no protocol identifier selected |
| No-downgrade routing | Complete | Typed server route and database backstop tests |
| Trusted crypto boundary | In progress | Narrow validated IPC and unavailable adapter; no selected crypto process/library |
| Atomic local protocol state | Blocked | Foundation outbox commit tested; protocol state/anti-rollback not proven |
| Protocol legal approval | Blocked | No candidate approved by counsel/distribution owner |
| Protocol technical validation | Blocked | No candidate dependency installed; required interop/platform matrix not run |
| Generic notifications | Complete | Null server preview for E2EE mode; lock and mode force generic desktop text |
| Local search | In progress | Isolation/migration contract only; no embedded encrypted FTS |
| Recovery decision | Blocked | Approval, history transfer, loss, backup, and revocation semantics undecided |
| Device approval UX | Blocked | No protocol-owned identity exists to verify |
| Attachment strategy | Blocked | Client streaming format, local scanning, metadata policy, and cache not approved |
| Multi-device protocol tests | Not started | Requires selected protocol |
| Fault-injection protocol tests | Blocked | Requires selected protocol transaction engine |
| Independent security review | Not started | Must review final integration, not only a library |
| Release signing configured | Blocked | Production key/certificate evidence is external to the repository |
| Windows Authenticode installers | Blocked | Local development packages are unsigned unless CI signing is supplied |

## Production gate

Production E2EE readiness is false if any applicable gate is not `Complete` or
`Not applicable`. Feature flags cannot override this function. The
`e2eeDirectMessageCreationEnabled` and `e2eeProtocolSpikeEnabled` defaults are
false, and the server is authoritative.

No percentage rollout is configured. A kill switch blocks sends and never
redirects them to a server-readable endpoint.

## Latest verification evidence

On 2026-07-29, Prisma deployed all 39 migrations to PostgreSQL 16. Live SQL
verified security-mode immutability and legacy/successor coexistence.
Database-backed concurrent device tests verified monotonic versions and one
successful revocation. Envelope tests verified multi-recipient-device fanout
and rejected a non-member recipient device. Focused security, shared, DM,
notification, media,
desktop integration/security/systems, and API suites passed.

Electron 43.2.0 produced a Windows x64 unpacked package. The package-boundary
scanner found no isolated protocol-spike marker or production import. The
executable is `NotSigned`, so this package is development evidence only and
both release-signing gates remain blocked. No ARM64 protocol package was built
because no candidate passed the earlier legal/support gate.

## Stop decision

Work stops before protocol integration because legal approval, technical
validation, protocol-state atomicity/anti-rollback, recovery, attachments,
signed release evidence, and independent review are unresolved. Custom
cryptography is not an acceptable workaround.
