# E2EE protocol-library evaluation

**Evaluation date:** 2026-07-29  
**Result:** no candidate selected; protocol tests blocked and not run.

The isolated project is
`experiments/e2ee-protocol-spike/`. It is not an npm workspace, has no
production dependency, rejects HTTP(S) transport, and is excluded by the
desktop package’s `out/**/*` file allowlist.

## Candidate review

| Candidate | License/distribution | Support and API stability | Maintenance/advisories/audits | Native/platform implications | Upgrade/state risk | Current decision |
|---|---|---|---|---|---|---|
| Signal `libsignal` | AGPL-3.0; Orrbit distribution compatibility requires legal approval | Upstream explicitly says use outside Signal is unsupported and APIs/Node bridge may change without notice | Active upstream and security policy; Orrbit integration would still need independent review | Published Node package includes native Windows/macOS/Linux x64+arm64; Windows/Linux ARM64 are experimental. Rust/Clang/CMake/protobuf/Python toolchain is required to build | High: native bridge and serialized protocol state must track unsupported API changes | Blocked by legal/support review |
| OpenMLS | MIT | Maintained by Phoenix R&D and CE Labs; v0.8.1 released in February 2026 | v0.8.0 contained critical fixes from external security research; Orrbit must review the underlying research and commission integration review | Rust library; CI tests Windows x64, Linux x64/ARM64, macOS ARM64; WASM is built but listed unsupported. Electron needs an approved native/WASM boundary | Medium/high: prior releases document breaking APIs; MLS epoch/storage migration must be designed | Blocked by bridge, two-member policy, and storage proof |
| AWS `mls-rs` | Apache-2.0 or MIT | Public Rust API and configurable storage; current docs show 0.55.x | Upstream states RFC conformance but no full third-party security audit; security policy exists | Rust with OpenSSL/AWS-LC providers, WASM support, and SQLite traits. Windows x64/ARM64 Electron packaging is not demonstrated by this spike | Medium/high: provider/bridge/SQLite format and MLS epoch migration become Orrbit-owned | Blocked by audit and integration design |

Primary upstream evidence:

- [libsignal repository and support/platform notice](https://github.com/signalapp/libsignal)
- [OpenMLS repository/platform matrix](https://github.com/openmls/openmls)
- [OpenMLS releases](https://github.com/openmls/openmls/releases)
- [mls-rs repository/security notice](https://github.com/awslabs/mls-rs)
- [mls-rs current crate documentation](https://docs.rs/crate/mls-rs/latest)
- [MLS standard, RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html)

This is engineering evidence, not legal advice. Counsel and Orrbit’s
distribution owner must approve license/export obligations before installation.

## Required technical matrix

Two accounts, multiple devices, asynchronous initiation, text round-trip,
duplicate/out-of-order/missing delivery, device add/revoke, persistence, crash
before commit, crash after commit/before acknowledgement, restart, library
upgrade, invalid ciphertext, replay, corruption, packaged Electron, Windows x64,
and intended Windows ARM64 support are all recorded as `BLOCKED_NOT_RUN`.

No protocol dependency was installed, so running these with a fake protocol
would be misleading. The only executed spike checks validate isolation,
mock-only transport, and that no blocked case is reported as passing.

## Attachment primitive

A reviewed streaming attachment format remains a separate evaluation. A
primitive library cannot satisfy asynchronous multi-device message-protocol
requirements. No libsodium/secretstream dependency was added, and no E2EE
attachment format is approved.

## Next gate

1. Obtain written license/distribution and external-support decisions.
2. Choose one candidate for a disposable branch.
3. Define its supported Electron boundary and transactional state adapter using
   the candidate’s own storage contract.
4. Run the complete matrix on Windows x64; add ARM64 only if Orrbit commits to
   that target and upstream support is adequate.
5. Delete the experiment if packaging, state recovery, upgrade, or support is
   unreliable.

Until then, a negative spike result is the correct result and Orrbit must not
claim protocol viability.
