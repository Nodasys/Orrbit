# Windows desktop releases

This pipeline updates the installed Electron application. It is separate from
the self-hosted instance updater described in [architecture.md](./architecture.md).

## 0.1.0 audit baseline

The migration audit started from `main` commit
`c3917195cf8cb9ebd32bf6636adbf08ccff2f106`. Root and desktop versions were
both 0.1.0. The legacy feed was
`https://vmi3475237.contaboserver.net/desktop-updates/manifest.json`; Stable,
Beta and Development were selectable in source, but packaged Development was
disabled. The embedded public-key DER SHA-256 fingerprint was
`0cf776100ca4e443057895dedd217cea430cbbf35544ca5b3582528d9d38a8be`.

All four package-verification paths (download, pre-install, startup health and
rollback) used `requireAuthenticode: app.isPackaged && process.platform ===
"win32"`. Consequently the installed unsigned 0.1.0 could not accept any
unsigned update on any channel. The VPS update directory was empty and both
legacy and Development manifests returned 404. GitHub contained only the
prerelease `v0.1.0-test.1`.

## Trust policies

The Electron main process reads `resources/update-config.json`; the renderer and
the downloaded manifest cannot change its policy.

| Channel | Use | Authenticode | Always required |
|---|---|---|---|
| Stable | Default updates | `Valid` or `NotSigned` | HTTPS, signed manifest, signed package hash, SHA-256, exact size, trusted origin, version and compatibility checks |
| Beta | Pre-release testing | `Valid` or `NotSigned` | Same as Stable |
| Internal / Development | Private testing | `Valid` or `NotSigned` | Same as Stable |

The packaged policy currently lists all three channels in
`allowUnsignedAuthenticodeChannels`; Development additionally requires
`allowDevelopmentChannel`. This is a release-wide policy, not a user permission.
Invalid or unknown values fail closed.
The private RSA key is never packaged; only its public key is embedded.

The manifest has two RSA/SHA-256 signatures:

- `manifestSignature` covers every manifest field except itself using canonical JSON;
- `signature` covers the installer SHA-256 digest.

The downloaded installer is checked again before execution, after restart and
when used for rollback. The accepted channel and exact size are stored with the
cached package so changing the selected channel cannot weaken later checks.

## Commands

Run from Windows with a clean branch synchronized with its remote:

```powershell
npm run release:internal -- 0.1.2 "Validate secure internal in-app updates"
npm run release:all -- 0.1.2 "Certificate-free release notes"
```

The version is optional and defaults to the next patch. Notes are optional.
`release` and `release:desktop` remain aliases for `release:stable`.

Both commands require:

- `%USERPROFILE%\.orrbit\desktop-update-private.pem`, backed up offline;
- SSH access through `ssh contabo`;
- an authenticated GitHub CLI with access to `Nodasys/Orrbit`;
- Windows Sandbox enabled for the real install/launch/uninstall lifecycle test.

Certificate-free releases deliberately disable certificate auto-discovery and
accept only `NotSigned` or `Valid`; other Authenticode failures remain blocking.
`release:all` publishes channel-bound signed manifests to Stable, Beta and
Development so every installation can use its selected channel.

## Release guarantees

The command enforces a greater semantic version, synchronizes all version
sources, runs the mandatory repository checks, builds the NSIS x64 installer,
and validates its complete lifecycle in Windows Sandbox. It then calculates the
exact size and SHA-256, validates truthful channel-specific evidence, signs the
package digest and complete manifest, and publishes into the channel directory.

The installer and validation report are uploaded first. `manifest.json` is
moved into place last, so a failed publication leaves the previous feed active.
The command verifies the public manifest, cache headers, evidence, installer
Content-Length and every downloaded byte before creating the Git tag and GitHub
Release. Certificate-free releases are marked as prereleases and clearly state
that publisher identity is not publicly verified.

The command does not claim that an old installed version completed an in-app
update. That remains a separate acceptance test from Settings → Updates.

## VPS layout

```text
/opt/orrbit/data/desktop-updates/
├── manifest.json                 # legacy Stable compatibility
├── stable/
│   └── manifest.json
├── beta/
└── development/
    ├── manifest.json
    ├── Orrbit-X.Y.Z-win-x64.exe
    └── windows-installer-validation.json
```

Canonical feeds:

- `https://vmi3475237.contaboserver.net/desktop-updates/stable/manifest.json`
- `https://vmi3475237.contaboserver.net/desktop-updates/development/manifest.json`

Manifests use `Cache-Control: no-store`; versioned installers use immutable
caching. Directory browsing is disabled and unknown paths return 404.

## One-time 0.1.0 migration

Orrbit 0.1.0 hard-coded Authenticode for every packaged Windows update. Source
changes cannot alter that installed code, so it cannot accept an unsigned
installer remotely. Install the unsigned 0.1.1 bootstrap over 0.1.0 without
uninstalling it. Beginning with 0.1.1, Development can bootstrap the first
certificate-free update. Beginning with 0.1.2, Stable, Beta and Development all
accept the same signed-manifest update policy without user-specific permissions.
