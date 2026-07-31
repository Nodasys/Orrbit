# Windows installer validation

Status: real development installer lifecycle passed; broader manual release
validation remains incomplete.

## Automated command

```text
npm run dist:win --workspace @orrbit/desktop
npm run desktop:validate-installer
```

The validator installs into a unique temporary directory and uses an isolated
user-data directory. It preserves and restores any existing development
`orrbit://` and startup registration. It refuses to run when Orrbit is already
installed in the current Windows profile because NSIS product registration is
not isolated by a custom install directory; use Windows Sandbox or a clean
Windows profile for that case.

## Evidence from 2026-07-29

| Field | Result |
|---|---|
| Installer | `Orrbit-0.1.0-win-x64.exe` |
| SHA-256 | `84fff13014f99484f4912f243f35ff26bae5b7a7bc2150443e51bfa0e49aad46` |
| Version | `0.1.0` |
| Architecture | PE x64 (`0x8664`) |
| Product identity | Orrbit |
| Install | Passed, silent assisted NSIS |
| Launch | Passed |
| Single instance | Second process yielded to the primary |
| Start with Windows | Registration created with `--hidden`, then removed |
| `orrbit://` | Installer registration created and uninstaller removed it |
| Uninstall | Passed silently; executable removed |
| User data | Preserved through uninstall, then test data cleaned explicitly |
| Authenticode | `NotSigned` |
| Public-release status | Blocked |

The generated JSON evidence is
`apps/desktop/release/windows-installer-validation.json`. CI publishes it with
the installer artifact.

The NSIS include owns the Windows protocol keys so uninstall does not leave a
dead application association. Application startup registration remains owned
by Electron `setLoginItemSettings`.

## Data policy

Normal uninstall removes application files, shortcuts, startup registration,
and the installer-owned protocol registration. It preserves account/session,
cache, draft, and settings data. A future UI that offers data deletion must
make that a separate explicit choice.

## Manual release checklist

These boxes must be completed against the exact signed release artifact. They
are intentionally unchecked.

- [ ] Fresh Windows user profile and standard-user install.
- [ ] Application and tray icons are correct at multiple DPI values.
- [ ] Close-to-tray, tray restore, full quit, Explorer restart, logout, and
      shutdown.
- [ ] Notification activation while visible, hidden, minimized, locked, and
      offline.
- [ ] Secure credential storage and cache/settings persistence across
      install/restart.
- [ ] Reinstall and upgrade from the previous distributed installer.
- [ ] Update staging, restart, and recovery state in an installed build.
- [ ] Uninstall and reinstall while preserved account data exists.
- [ ] Valid Authenticode chain, RFC 3161 timestamp, and SmartScreen observation.

No SmartScreen reputation or production trust is claimed.

## 0.1.1 pre-release validation — 2026-07-31

The packaged renderer and unpacked Windows application passed build-time asset
validation. In the unpacked application, the workspace-rail logo rendered from
the packaged `file://` renderer, opened the application-level Home view, and a
recent Home conversation opened the redesigned DM view. The automated
repository validation passed after a clean `npm ci`.

The local executable remains `NotSigned` because no trusted Authenticode
certificate is configured in the required private environment variables.
Consequently the secure release command correctly blocks NSIS publication, and
the signed installer lifecycle, Windows Sandbox install/uninstall matrix,
published `0.1.1` feed, and installed `0.1.0 → 0.1.1` update proof remain
pending. Do not publish the unsigned preflight artifact.

The exact installed 0.1.0 package was also inspected without modification. It
uses the canonical production feed, its RSA public-key fingerprint is
`0cf776100ca4e443057895dedd217cea430cbbf35544ca5b3582528d9d38a8be`, and
its API/data compatibility versions are both `1`. It requires the package
signature, exact size and checksum, and valid Authenticode before execution.
The current HTTP 404 is caused by an empty mounted VPS publication directory,
not by a feed, key, Caddy, or updater incompatibility. No bootstrap installation
is currently indicated.
