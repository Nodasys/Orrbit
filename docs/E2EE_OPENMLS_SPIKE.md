# OpenMLS spike

Status: `BLOCKED_NOT_RUN` on 2026-07-29.

Phase B did not start because Phase A still lacks packaged Windows
lock/unlock/session evidence, complete media processor/native-multipart
coverage, clean-profile installer upgrade/reinstall evidence, and a signed
production artifact. The task requires stopping before OpenMLS when a
mandatory foundation gate is unproven.

No OpenMLS repository, version, commit, API, provider, binary, crate, addon,
WASM module, or sidecar was selected or added. No official OpenMLS research was
performed after the stop decision. No production code, database, conversation,
device record, feature flag, package, or user-data directory was modified for
OpenMLS.

Next entry condition: close the exact Phase A blockers in
`docs/E2EE_READINESS.md`, rerun `npm run validate`, verify the signed installer,
and obtain an explicit new review of the Phase A gate.
