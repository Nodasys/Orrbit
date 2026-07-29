# OpenMLS packaging spike

Status: `BLOCKED_NOT_RUN`.

No Rust sidecar, Node-API addon, or trusted-boundary WASM option was evaluated
or selected. No Windows x64 or ARM64 OpenMLS artifact was built. Binary size,
installer size, memory, startup, timing, IPC, private-state isolation, cleanup,
and native-toolchain requirements are therefore unknown.

The normal Orrbit NSIS package was scanned and contains no OpenMLS artifact.
That is production-isolation evidence, not OpenMLS packaging evidence.
