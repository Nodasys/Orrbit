# OpenMLS requirement matrix

Status: `BLOCKED_NOT_RUN`.

| Requirement group | Classification | Evidence |
|---|---|---|
| One-to-one MLS group and four devices | Blocked | Phase B not started |
| Offline, out-of-order, duplicate, replay | Blocked | Phase B not started |
| Device addition and revocation | Blocked | Phase B not started |
| Atomic persistence and crash recovery | Blocked | Phase B not started |
| Stable storage upgrades | Blocked | Phase B not started |
| Windows x64/ARM64 packaging | Blocked | Phase B not started |
| Electron trusted boundary | Unclear | No OpenMLS integration shape evaluated |
| Resource usage | Unclear | No measurements |
| License and long-term maintenance | Unclear | Legal/maintenance review not started |
| Production-package exclusion | Supported for current production package | Package scanner proves no OpenMLS artifact exists because none was added |

No OpenMLS go/conditional-go/no-go technical decision can be made from this
matrix. The current decision is only **NO-GO TO START PHASE B UNTIL PHASE A
PASSES**.
