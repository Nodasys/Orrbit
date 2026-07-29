# E2EE foundation manual validation

Record date, build SHA, operator, platform, result, and evidence for each item.
Unchecked items are not evidence of readiness.

- [ ] Existing workspace channel still reads/sends and shows “Server-readable”
  explanation, not an E2EE badge.
- [ ] Private workspace channel explains membership restriction without a lock
  implying E2EE.
- [ ] Existing direct conversation/history remains `SERVER_ENCRYPTED`.
- [ ] Security explanation shows all four canonical labels accurately.
- [ ] Legacy `.enc` attachment uploads/downloads through its authorized path.
- [ ] New local media is tested on an encrypted host volume; confirm Orrbit does
  not claim application-level encryption.
- [ ] New S3/MinIO media request includes SSE-S3; confirm processing still reads
  plaintext.
- [ ] Legacy notification preview/sender/generic preferences still work while
  unlocked.
- [ ] Lock Windows and confirm main process forces generic notification text.
- [ ] Account page says “login sessions” and explains that trust is not E2EE.
- [ ] Internal foundation device list labels every no-key record `INCOMPLETE`.
- [ ] Register a foundation device; version increments once and audit metadata
  contains no protocol blob.
- [ ] Revoke it; version increments once and it is excluded from eligible IDs.
- [ ] Old/versionless client is rejected by foundation device endpoints.
- [ ] Unknown conversation mode blocks display/send.
- [ ] Disabled direct-creation gate returns no E2EE conversation.
- [ ] Attempted E2EE send returns `E2EE_NOT_AVAILABLE` and creates no `DmMessage`.
- [ ] Kill the atomic-state test before rename; old state remains.
- [ ] Kill after commit/before acknowledgement; opaque outbox remains.
- [ ] Corrupt foundation state; diagnostics reports `corrupt` and fails closed.
- [ ] Diagnostic report contains no message text, private key, protocol state,
  KeyPackage, recovery secret, verification code, or envelope.
- [ ] Confirm there is no configured custom crash-report uploader containing
  sensitive state.
- [ ] Review every public security document and release note with the claim
  checker.
- [ ] Build packaged Windows x64 app and inspect `app.asar`/resources; no
  `experiments/e2ee-protocol-spike` path is present.
- [ ] Windows ARM64 spike: mark blocked unless a supported candidate and Orrbit
  ARM64 distribution target are approved.
- [ ] Verify Authenticode `Valid` before any beta; unsigned development build
  must remain a blocked readiness gate.

## Validation recorded on 2026-07-29

Automated/local evidence completed:

- [x] Prisma generation and all 39 migrations deployed to PostgreSQL 16.
- [x] Live transaction proved a legacy and E2EE successor row can coexist and
  that in-place mode mutation raises a database check violation.
- [x] Concurrent foundation device registration/revocation produced monotonic
  versions `1,2,3`, three append-only events, and exactly one successful
  revocation.
- [x] Live envelope constraints allowed two recipient-device fanout rows for
  one client message and rejected an approved device owned by a non-member.
- [x] Versionless/missing-capability foundation calls and every E2EE send route
  fail closed in focused tests; no legacy writer is selected.
- [x] Crash-before-replace, crash-after-commit, idempotency, corruption,
  account isolation, IPC origin/window/frame validation, and no-generic-crypto
  surface tests passed.
- [x] Notification, diagnostics-redaction, current-conversation UI, claim
  policy, DM, media, desktop security, and desktop integration regressions
  passed.
- [x] Electron 43.2.0 Windows x64 unpacked package built successfully.
- [x] Packaged source/resource scan found no protocol-spike path, package name,
  or marker; production source also has no spike import.
- [x] Protocol-spike isolation/mock-transport checks passed; every protocol
  test remains honestly `BLOCKED_NOT_RUN`.

Manual evidence still required:

- The unchecked UI, real account/history, local/S3 media, Windows lock,
  notification, crash-report, and public-document review items above.
- The built `Orrbit.exe` returned Authenticode `NotSigned`; therefore the
  signing gates remain blocked.
- No Windows ARM64 build was attempted because no protocol candidate or ARM64
  Orrbit distribution target is approved.
