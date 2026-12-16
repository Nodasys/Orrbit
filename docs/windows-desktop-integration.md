# Windows taskbar and system tray integration

## Architecture

`DesktopIntegration` is the single owner of Orrbit's native tray, window-close
policy, Windows login startup, jump list, taskbar overlay, attention flashing,
notification-pause timer, and taskbar progress. It is created once after
`app.whenReady()` and disposed during `will-quit`.

The renderer sends one bounded state snapshot when its existing Zustand stores
change. That snapshot contains authentication/connection state, unread counts,
the current manual presence, and at most five lightweight conversation labels.
It never contains message text. The main process validates the complete
snapshot before using it.

Machine settings remain the source of truth for Windows/background preferences.
Writes from either the settings screen or tray are sanitized, persisted
atomically, broadcast to renderer windows, and observed by `DesktopIntegration`.
No polling or parallel native-state store is used.

## Packaged branding

`apps/desktop/public/images/logo.png` is the canonical square transparent
Orrbit source (normalized to 1024×1024 by the icon generator). The renderer
uses a relative URL and `electron-vite` builds with `base: "./"`, so the logo
resolves beside the packaged `index.html` instead of against the root of a
`file://` URL.

`logo-mark.png` (white) and `logo-mark-navy.png` hold the planet without its
tile for dark and light themes. The icon generator draws the white one larger
in the tile for icons up to 32 px.

Every desktop build runs `scripts/desktop/generate-icons.mjs` before bundling.
The generator validates the canonical square/alpha channel, writes PNG sizes
(`16`–`512`), `icon.png`, `tray.png` (32×32), and a multi-resolution ICO, and
verifies that the ICO contains 16×16 and 256×256 entries.
`validate-packaged-assets.mjs` then rejects root-relative renderer assets and
missing packaged branding. Main-process window/notification icons resolve from
`icon.ico`/`icon.png`; the system tray prefers `tray.png`. None of these
depend on `process.cwd()`.

Windows may retain icons for an old executable or pinned shortcut. Release
validation therefore uses a clean Windows profile and checks the installed
executable, installer, uninstaller, shortcuts, taskbar, tray, notifications,
and Task Manager without clearing the icon cache.

## Tray lifecycle

- The tray is created at most once when `showTray` is enabled.
- The packaged multi-resolution Orrbit ICO is preferred; development fallbacks
  use the same Orrbit resources.
- Renderer reloads do not recreate the tray.
- Settings changes rebuild the native menu only when state changes.
- `will-quit` clears timers, progress state, listeners, and destroys the tray.
- A missing/invalid icon is logged and leaves the app usable without a tray.

Explorer restart recovery is delegated to Electron's Windows tray
implementation. No background Explorer polling is used.

## Close, hide, and quit

- **Hide** keeps the BrowserWindow, socket, synchronization, and notification
  listeners alive.
- **Minimize** keeps Orrbit on the taskbar.
- **Quit** sets explicit quitting state and calls `app.quit()`, allowing the
  updater and operating-system shutdown lifecycle to proceed.

The first close-to-tray operation displays one native explanation. Its persisted
flag can be reset in settings. If a saved window is outside all current display
work areas, Orrbit is centered within the primary display before it is shown.

## Badges, attention, and progress

The taskbar overlay uses the existing global unread summary. It shows `1`–`9`,
then `9+`, falls back to a dot when only boolean unread state is available, and
is removed at zero or when the user's badge setting is off.

Important notification attention is rejected when Orrbit is focused, the alert
is muted/paused, Do Not Disturb is selected, flashing is disabled, or a flash is
already active. Focusing Orrbit stops the active flash.

Desktop update downloads and uploads of at least 10 MiB publish byte counts.
Concurrent operations are combined as total transferred bytes divided by total
bytes, not an average of percentages. Completion removes the progress bar;
unknown totals, failures, and paused work use their native taskbar modes.

## Native menu synchronization

The renderer reuses:

- the authentication store for action availability;
- the connection store for Connected/Reconnecting/Offline state;
- the notification store for unread counts;
- the server-backed presence API for manual status;
- the current channel and DM lists for recent conversations;
- the existing global user search modal for **New message**;
- the existing updater for **Check for updates**.

To add a tray action, add a closed `DesktopNativeAction` variant, emit it from
the native menu, handle it in `useDesktopIntegration`, and add a payload
validation test if the action accepts data.

## Privacy and locking

Tooltips, overlays, jump-list tasks, and native labels never contain message
content. Recent conversation labels disappear when the recent-system-menu
setting is off, the user is logged out, or locked state is supplied.

Orrbit currently has no application PIN/biometric lock to reuse. Therefore the
Lock command is deliberately disabled; no weak independent password system was
introduced. The native state already carries `locked`, and the menu/privacy
paths honor it, so a future authenticated lock service only needs to supply that
state and implement the action.

“Sender only” currently removes message content but may show a generic
notification because notification DTOs do not contain a safe sender display
name. The packaged Electron 43 integration has no reliable screen-sharing
detection wired into Orrbit, so Orrbit does not claim to detect it.

## Platform behavior

Tray, close policy, and notification pause are portable Electron behavior.
Overlay icons, login startup arguments, flashing, and user tasks are guarded or
meaningful primarily on Windows. Unsupported calls are caught or skipped so
macOS and Linux do not crash.

## Automated tests

Run:

```powershell
npm run test:desktop-integration
npm run typecheck --workspace @orrbit/desktop
```

The tests cover IPC-state validation, bounded native data, tooltip/menu state,
pause restoration and expiry, overlay clearing, byte-weighted progress,
privacy/lock filtering, attention suppression, and jump-list action parsing.

## Manual validation checklist

Use both `npm run dev:local` and a packaged `npm run desktop:pack:win` build.

- [ ] Normal launch shows one sharp Orrbit tray icon at 100%, 125%, 150%, and 200% DPI.
- [ ] Windows login launch can start visible or hidden without flashing a window.
- [ ] Closing obeys each of tray, taskbar, quit, and ask policies.
- [ ] The first close to tray explains background operation only once.
- [ ] Tray left click toggles; double click always restores and focuses; right click opens the native menu.
- [ ] Moving Orrbit to a second monitor preserves bounds; removing that monitor restores on the primary display.
- [ ] Restarting Explorer restores a usable tray icon without duplicating it.
- [ ] Offline and reconnecting states update the tooltip/menu without polling.
- [ ] A new DM/mention updates and clearing it removes the overlay immediately.
- [ ] Muted conversations and Do Not Disturb do not flash the taskbar.
- [ ] Online, Away, Do Not Disturb, and Invisible stay synchronized between UI and tray; automatic AFK does not overwrite the manual selection.
- [ ] Each pause duration survives restart and resumes once at expiry.
- [ ] A large upload and update download show byte-weighted taskbar progress; cancellation/completion clears it and failure shows error state.
- [ ] Notification privacy modes never place message content in tray, taskbar, or jump list.
- [ ] Disabling recent system conversations removes native conversation labels.
- [ ] **New message** opens the existing user search when authenticated and the login screen when the session has expired.
- [ ] **Check for updates**, **Settings**, startup toggle, and **Quit Orrbit** perform their real actions.
- [ ] Windows shutdown/logoff and updater restart are not blocked by close-to-tray interception.
- [ ] A second launch focuses the existing instance and does not add a tray, socket, or notification listener.
- [ ] Jump-list Open, New message, Unread, Settings, and Quit actions target the existing instance.
