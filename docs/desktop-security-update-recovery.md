# Desktop security, updates, and recovery

## Credential boundary

The Electron main process owns the refresh token. `orrbit-session.bin` is a
versioned `safeStorage` payload scoped to the active instance and Windows user.
There is no plaintext fallback. Login, registration, 2FA, installation
bootstrap, refresh, and logout use fixed IPC methods; the preload does not
expose a generic credential read/write or crypto API.

`safeStorage` protects against offline file inspection; it is not an
application lock or E2EE boundary. A process running with the same Windows user
authority may be able to ask the OS to decrypt the payload.

The renderer receives only the short-lived access token in memory because the
existing REST, upload, and Socket.IO clients run there. It never receives the
stored refresh token. A future main-process network proxy would be required to
remove access tokens from renderer memory as well.

Refresh rotation is serialized in the main process. A rotated refresh token is
atomically encrypted and committed before the matching access token is returned.
400/401/403 refresh failures clear the local vault; network and server failures
do not turn an offline launch into a logout.

Legacy encrypted or plaintext session blobs are migrated once. Orrbit first
rotates the legacy refresh token with the configured instance, then atomically
replaces the source with a version 2 encrypted vault. If Windows secure storage
is unavailable, Orrbit fails closed and leaves the source untouched.

Drafts, outbox records, and cached message state use the same fail-closed
`safeStorage` rule. Existing plaintext offline state is validated and rewritten
atomically before use. Logout and session revocation do not delete unsent local
work. The protected file can contain current server-readable message and draft
plaintext, and the renderer receives that plaintext for the UI.

The E2EE foundation uses a separate
`e2ee-foundation-state.bin` main-process file. It contains versioned
account/device identifiers, directory versions, revisions, and opaque
foundation outbox bytes only. No protocol, private key, ratchet/MLS state, or
plaintext message is implemented. Renderer IPC can query sanitized counts and
initialize an authorized account/device record; it cannot read the file or
invoke generic encryption, decryption, or key export.

## Update trust and state

The desktop updater uses these phases:

`idle → checking → downloading → verifying → ready → installing → awaiting health`

Packaged Windows builds require:

- an HTTPS feed;
- a package URL on the feed origin or in
  `ORRBIT_DESKTOP_UPDATE_TRUSTED_ORIGINS`;
- an `.exe` package with no credentials or fragment in its URL;
- an exact manifest size and SHA-256 checksum;
- an RSA/SHA-256 package signature verified with
  `ORRBIT_DESKTOP_UPDATE_PUBLIC_KEY`;
- a Windows Authenticode status of `Valid`;
- matching platform, architecture, API compatibility, and local data
  compatibility versions;
- enough free disk space for the declared minimum and two package copies.

Release packaging must place `update-config.json` beside the packaged resources;
start from `apps/desktop/resources/update-config.example.json`. The public key is
not secret. The private release-signing key and Authenticode certificate must
stay in CI/secure signing infrastructure. Environment variables remain a
development override.

The checks run after download and again immediately before execution. Persisted
`verified` flags are never trusted by themselves. State files are written with
temporary-file replacement, package paths are confined to
`desktop-update-packages`, and renderer IPC cannot provide a URL or executable.

Before installation Orrbit refuses to restart during composition, transfer,
calls, critical operations, or an instance update. It signals the renderer to
flush the outbox and waits briefly; drafts/outbox are already durably encrypted.

## Startup health and rollback

Every launch writes an unclean startup marker before creating a window. Orrbit
marks the version healthy only after renderer initialization reaches a usable
route or a declared recovery screen and remains alive for a five-second
stability window. That promotes the just-installed package to last-known-good.

Before a later update, that verified last-known-good installer becomes the only
eligible rollback package. Rollback is shown only when:

- the current version is still awaiting post-update health;
- the prior installer still exists in the updater directory;
- checksum, release signature, and Authenticode all verify again; and
- the local data compatibility version has not changed.

If any condition fails, Orrbit does not claim rollback support. Recovery/safe
mode remains available and diagnostics state the failure.

## Crash recovery and safe mode

Clean quit, user restart, update restart, and running/unclean exit are tracked
separately. Three consecutive unclean starts enter safe mode. Renderer crashes
receive at most two bounded reload attempts in a launch; the next failure
relaunches in safe mode.

Safe mode is applied before Electron is ready. It disables hardware
acceleration, GPU compositing, and extensions, and removes only GPU/Dawn caches.
It keeps authentication, encrypted cached history, text messaging, drafts,
outbox, settings, updates, logout, and quit available. A persistent banner
offers “Restart normally”.

Diagnostics supports both “safe mode once” and persistent safe mode. Automatic
safe mode after repeated failures stays active until “Restart normally” clears
it.

Orrbit restores an on-screen window rectangle and the last top-level view.
Diagnostics expose redacted recovery events, startup failure count, last healthy
time, safe-mode state, a normal/safe restart, and targeted cache repair.
Targeted repair clears Chromium cache, service-worker cache, Cache Storage,
shader cache, GPUCache, and DawnCache. It does not touch the credential vault,
drafts, outbox, or user attachments.

Orrbit desktop's durable local records are the versioned encrypted
offline-state file (drafts, outbox, staged files), the local core's two
encrypted SQLite files (search index and kept conversations, see
[LOCAL_CORE.md](LOCAL_CORE.md)), the separate non-cryptographic E2EE foundation
file, and small versioned JSON state stores. The local core's files are caches:
one that cannot be read with its key is set aside and started again, and the
server still has everything in it. The future local E2EE-search contract is main-process-only,
partitioned per account/device, and requires drop-and-rebuild on an unknown
schema version; no index engine exists. Consequently there is no SQL repair or
production index-rebuild action to claim. The update manifest carries a local data
compatibility version; a change blocks rollback until a real backup/migration
strategy is implemented.

## Manual Windows checklist

1. Sign in, quit, and inspect `userData`: no JSON token is readable; DevTools
   cannot call a generic session getter.
2. Make the API unreachable and relaunch: cached content opens without clearing
   the session. Restore the API and confirm one refresh reconnects REST,
   uploads, and Socket.IO.
3. Trigger concurrent 401 responses and confirm only one `/auth/refresh`
   request is sent and the rotated token survives restart.
4. Revoke this login session remotely and confirm the next refresh returns to
   login. Revoke other sessions and “Sign out all login sessions” from
   Security. This does not claim cryptographic-device revocation.
5. Put a legacy plaintext session fixture in a test profile. Confirm successful
   server rotation replaces it with encrypted v2 data; disable secure storage
   and confirm the file is not overwritten.
6. Feed an HTTP URL, cross-origin URL, wrong size, checksum, RSA signature, or
   Authenticode signature. Each must fail before execution.
7. Start composing and attempt install. Confirm installation is deferred and
   the draft remains after restart.
8. Install version N+1 and crash before the health milestone three times.
   Confirm safe mode starts. If a verified N installer exists, confirm rollback
   is offered; otherwise confirm it is explicitly unavailable.
9. Crash the renderer repeatedly in one launch. Confirm two reload attempts,
   then a safe-mode relaunch without a restart storm.
10. In safe mode, verify cached history, basic text messages, drafts, outbox,
    Security, Updates, Diagnostics, logout, and quit. Repair caches and verify
    drafts/outbox remain.
11. Move the window to a second display, quit, disconnect that display, and
    relaunch. Confirm the restored window remains visible.
12. Copy diagnostics and search for bearer tokens, JWTs, passwords, cookies,
    query tokens, protocol state, foundation envelope bytes, and the Windows
    user-data path.
13. Enable the internal E2EE foundation flag. Confirm the device section says
    E2EE is unavailable, registers only an `INCOMPLETE` no-key record, and
    cannot approve a device or enable encrypted messaging.

### Extended validation matrix

Sessions:

- fresh login, online restart, offline restart, expiration during active use,
  and expiration while hidden in the tray;
- refresh rotation under concurrent 401s and remote revocation while connected;
- logout with queued messages, another account on the same PC, and diagnostics
  while authenticated;
- application lock is not testable yet because Orrbit has no approved unlock
  method; lock was deliberately not simulated with logout.

Updates:

- no update, available update, background download, interrupted download,
  insufficient disk, invalid metadata/package, and already-downloaded package;
- restart now, install on close, hidden-to-tray close, open drafts, offline
  outbox, and Windows shutdown during preparation;
- compatible data version, incompatible data version, first validated startup,
  three failed startups, verified rollback, and recovery with no rollback;
- local SQL migration success/failure is not applicable until Orrbit gains an
  embedded database.

Crash and storage recovery:

- renderer crash, main startup failure, repeated failure, GPU failure, safe mode
  once, persistent safe mode, and restart normally;
- corrupted Chromium/media cache, invalid offline-state record, permissions
  failure, and full disk;
- draft/outbox restoration and acknowledged-message reconciliation;
- an unreadable local core file (index or kept conversations) is set aside as
  `*.unreadable` and a fresh one starts; search and offline reading fill up
  again as conversations are opened;
- diagnostic copy contains no message text, identity labels, full user paths,
  deep-link secrets, cookies, or credentials.

The locally generated installer is a development artifact unless CI supplies an
Authenticode certificate. `electron-builder` consumes its normal `CSC_LINK` /
certificate settings; release publication must reject `NotSigned`.
