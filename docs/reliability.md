# Orrbit reliability, load, failure, and release validation

Last validated: 2026-07-28. This document separates measured results from planned
capacity work. It does not claim production scale or complete disaster recovery.

## Test architecture

`scripts/reliability/run.ts` is the single entry point for release, load, and
failure runs. Every run records build, commit, environment, seed, timeline,
expected and actual behavior, metrics, bounded redacted logs, and regressions as
an atomically written JSON file under `data/reliability/results`.

| Environment | Purpose | Isolation and guard |
| --- | --- | --- |
| Local | Normal development | Existing local Compose stack and developer data; no failure injection |
| Integration | Per-commit API tests | Explicit `TEST_DATABASE_URL` whose database name contains `test` |
| Load | Real HTTP/WebSocket workload | `orrbit-reliability` Compose project, loopback-only ports, disposable accounts |
| Failure | Restart faults plus live recovery checks | Same disposable project; exact arming phrase and project name required |
| Staging | Pre-release workload against a named target | Exact host allowlist and arming phrase; destructive faults remain restricted to the disposable loopback stack |
| Production | User traffic | Rejected by the runner, including production-like host/environment names |

The disposable stack uses PostgreSQL on `127.0.0.1:5444`, Redis on
`127.0.0.1:6380`, and the API on `127.0.0.1:4400`. PostgreSQL uses a
project-scoped volume so data survives a restart exercise; `reliability:down`
removes that volume. Redis and media scratch data use `tmpfs`. Seeded credentials
are random by default, written mode `0600`, stored only in ignored `data/`, and
the seeder refuses a database without `test` in its name.

The safety test proves production rejection, host allowlisting, timeout and
cancellation, atomic persistence, corrupt-result rejection, redaction, measured
budgets, and critical dashboard accessibility.

## Workload model

The scheduled workload currently models four distinct users and five device
sessions:

- independent login per device and refresh-token session restoration;
- workspace/channel discovery, gradual authenticated WebSocket ramp, navigation,
  search, sync-scope reads, and channel history;
- message send plus identical retry, with one authoritative message required;
- channel edit, reaction, thread reply, read marker, optimistic concurrent edit,
  and strictly ordered workspace catch-up events;
- direct-conversation resolution, request acceptance, message, edit, reaction,
  thread reply, and read marker between two users;
- channel-scoped image upload, attachment message, and exact-byte download by a
  second member;
- simultaneous reconnect after controlled token refresh.

The normal integration gates additionally cover permissions, message/thread/
reaction behavior, quota, resumable missing/out-of-order/corrupt chunk handling,
abuse controls, migration deployment, transactional sync ordering, backup
manifest verification, outbox ordering/retry policy, encrypted offline drafts,
cache corruption isolation, secure session storage, and update trust.

## Measured baselines

Host: Windows 11 10.0.26200, Intel Core i7-1260P (12 cores/16 logical), 15.6 GiB
RAM, Docker Desktop. These figures describe one local run and are not server
capacity claims.

The initial 20-iteration, 4-user/5-device baseline completed 100 mixed reads, 10
message sends, and 10 duplicate retries:

| Metric | Measured baseline | Regression gate |
| --- | ---: | ---: |
| Login p95 | 164 ms | 246 ms |
| API p95 | 85 ms | 127.5 ms |
| WebSocket connect p95 | 90 ms | 135 ms |
| Reconnect p95 | 289 ms | Recorded, not yet gated |

The checked-in baseline is `scripts/reliability/baseline.json`. The runner fails
at greater than 1.5 times the measured baseline; the multiplier is intentionally
conservative until repeated runs on stable target hardware establish variance.

The expanded 5-iteration end-to-end run passed with login p95 143 ms, API p95
91 ms, WebSocket p95 63 ms, reconnect p95 256 ms, 22 strictly ordered sync
events, one accepted concurrent edit, and a 68-byte exact file round trip.

An instantaneous post-workload container snapshot showed:

| Component | CPU | Container memory |
| --- | ---: | ---: |
| API | 0.90% | 203.8 MiB |
| PostgreSQL | 0.23% | 91.09 MiB |
| Redis | 2.53% | 5.766 MiB |

Redis reported 1,292,640 used bytes. These are single snapshots, not trends.
Client idle/tray CPU and RAM, memory per WebSocket, file throughput, storage
growth, and sustained CPU curves remain unmeasured and therefore have no
invented budgets.

## Failure scenarios and findings

The disposable restart tests always run cleanup in `finally`, then require an
HTTP-successful health check. Measured recovery was:

| Scenario | Result | Measured recovery |
| --- | --- | ---: |
| API restart | Passed | 3,596 ms; five connected clients reconnected, reconnect p95 318 ms |
| Redis restart | Passed | 1,979 ms |
| PostgreSQL restart | Passed | 1,564 ms |
| User workload after faults | Passed | Full login/WebSocket/read/write path |

The PostgreSQL test initially failed because its `tmpfs` was erased on container
restart. Replacing it with a disposable project volume made the test realistic
and preserved authoritative data. Other defects found and fixed were a CommonJS
incompatible seeder entry point, stale authorization expectations, integration
fixtures that leaked installation/owner state, DM request acceptance missing
from the workload, risky unscanned text uploads being correctly quarantined, and
an Electron 33/43 package-builder mismatch.

Redis-unavailable rate limiting is separately tested to fail closed. Media tests
verify quarantine when antivirus is unavailable for risky types, incomplete and
corrupt chunk rejection, idempotent chunk retry/finalization, temporary cleanup,
quota release, and denied download after access removal. Sync tests verify event
rollback with the business transaction and monotonic sequence allocation.

Not yet automated: network/proxy/certificate interruption, slow/non-acknowledging
consumers, sustained reconnect growth, database latency/pool exhaustion/
read-only/deadlock/migration interruption/disk pressure, Redis latency/pub-sub
loss/eviction pressure, storage `ENOSPC`/permission/object-store timeout/worker
crash, GPU/Explorer/Windows restart, multiple-monitor/high-DPI, and old-client
packaged UI exercises. Add these only with a disposable proxy, filesystem fault
mount, database proxy, or Windows VM; simulating them with sleeps would not test
the real failure boundary.

## Disaster-recovery exercise

Backup verification and isolated restore-test code are release gates, but a
complete disaster exercise was **not executed in this local implementation
run**. Disaster recovery must not be called complete until an operator records
all of the following on representative deployment hardware:

1. Record the newest committed message/file IDs and the outage start time.
2. Make the primary database unavailable and create a clean Orrbit environment.
3. Retrieve the encrypted `.orrbit` archive and manifest from the off-site copy.
4. Verify the manifest, decrypt with separately escrowed key material, and run
   the existing isolated `restore-test`.
5. Restore PostgreSQL, media, and required configuration with the documented
   `restore-rpi.sh BACKUP_ID` workflow.
6. Validate checksums, schema/backend compatibility, row counts, storage
   references, `/health`, and migration state.
7. Start Orrbit; authenticate two test users; verify the recorded messages and
   download the recorded files.
8. Record recovery duration from outage to verified service and calculate the
   data-loss window from the newest recovered record. Compare both with
   `BACKUP_RTO_MINUTES` and `BACKUP_RPO_HOURS`.
9. Save the sanitized exercise report and remediate any failed step before
   declaring recovery ready.

The detailed backup format, commands, safety backup, database swap, and recovery
copies are in `docs/operations.md`.

## Release gates and scheduling

`.github/workflows/ci.yml` runs on pull requests and main:

- formatting policy, shared/API/desktop/updater type checks;
- shared/updater/desktop unit and resilience tests;
- secure storage, update policy/trust/compatibility, connection backoff, critical
  accessibility, permission and operator-security tests;
- message idempotency and sync, media quota/upload, abuse/invite, migration, and
  backup verification;
- API and desktop builds plus production dependency audit;
- Windows NSIS build, silent install into a runner temporary directory, identity
  validation, five-second packaged startup, and process-tree cleanup.

`.github/workflows/reliability.yml` runs Tuesday and Friday or manually. Scheduled
runs seed and execute the measured mutating workload. Manual modes select load,
API restart, Redis restart, or PostgreSQL restart. Reports are retained as CI
artifacts for 30 days and the disposable environment is always removed.

The final fast consolidated run passed 22 executed gates in 57.993 seconds; the
two Windows gates were intentionally run separately and both built successfully.
The production dependency audit reported zero vulnerabilities. The full
development-tree audit still reports 16 high and one low advisory in
Electron-builder tooling transitives; it is not shipped in the runtime, but must
be monitored and upgraded when the upstream build chain resolves it.

The locally built unpacked Windows app and 113 MB NSIS installer passed packaging
and identity checks. They are unsigned development artifacts; a trusted
Authenticode certificate and signature verification are mandatory before a
production release.

## Dashboard and failure evidence

Operators with `VIEW_DIAGNOSTICS` can list the latest sanitized results and load
at most 200 log lines from Settings → Backups and operator tools. The view shows
environment, build/commit, duration, failures, regressions, migration status, and
backup status. The API reads bounded JSON files from the read-only
`RELIABILITY_RESULTS_DIR` mount; run IDs are validated and files over 3 MB,
partial files, corrupt JSON, and unsafe paths are ignored.

Every failed scenario contains its name, build, environment, reproduction seed,
timeline, sanitized error, relevant metrics, expected and actual behavior, and
artifact references. Secret-like keys, bearer/JWT values, and email addresses
are redacted before persistence.

## Commands

```powershell
npm run reliability:test
npm run reliability:up
# Export the guarded ORRBIT_RELIABILITY_* variables shown by `run.ts help`.
npm run reliability:seed
npm run reliability:load
npm run reliability:failure -- api
npm run reliability:failure -- redis
npm run reliability:failure -- postgres
npm run reliability:release
npm run desktop:pack:win
npm run dist:win --workspace @orrbit/desktop
npm run reliability:down
```

## Capacity and sizing conclusion

No production server size can be recommended from five connections, one short
workload, and instantaneous local Docker snapshots. The only evidence-supported
statement is that this workload completed within the values above on the
specified laptop. A sizing recommendation requires stepped connection and
message rates on the intended Linux server class, repeated to saturation while
collecting CPU/memory/database/Redis/event-lag curves and preserving an agreed
headroom target. Until then, publishing a user-count or hardware recommendation
would be fabricated.
