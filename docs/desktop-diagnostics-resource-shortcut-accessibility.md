# Orrbit desktop diagnostics, adaptive resources, quick access, and accessibility

## Architecture

Orrbit extends its existing desktop systems instead of creating parallel state:

- `app-recovery.ts`, `desktop-updates.ts`, machine settings, Electron metadata, and the existing offline store supply main-process diagnostic state.
- `connection-manager.ts` remains authoritative for API/WebSocket recovery. `outbox.ts` remains authoritative for queued delivery and reconciliation.
- `app-activity.ts` remains the single native window/power event bridge. It now publishes a derived resource policy using window activity, battery, energy throttling, screen lock, safe mode, browser network hints, and real connection degradation.
- The existing media components and data-saver hook consume that policy. The transfer scheduler only coordinates the existing authenticated upload/media-fetch entry points; it does not replace the durable outbox.
- Electron `globalShortcut` reveals the existing main window and signals the existing authenticated `CommandPalette`. It never creates a second window, renderer, socket, command registry, or history store.
- Shared modal, confirmation, palette, context-menu, message, composer, appearance, and live-announcement paths provide accessibility behavior to their existing callers.

All native IPC methods are narrow and validated. The renderer cannot register arbitrary shortcuts, read or delete arbitrary paths, call arbitrary diagnostic URLs, retrieve raw credentials, or execute arbitrary repair actions.

## Diagnostics

The diagnostics page is event-driven and refreshes expensive storage measurements only on request, with a 30-second cache. It shows:

- Application version/channel, Electron and OS versions, uptime, foreground/background state, packaging, safe mode, hardware acceleration, and recovery timestamps.
- Existing connection-manager phase, API/WebSocket/session state, reconnect count, last connection/sync, offline policy, and requested API latency.
- Draft, queued, sending, failed, pending-attachment, interrupted-transfer, processor, oldest-queue, and acknowledgement aggregates. Message and draft text are not read into the report.
- Runtime-cache, encrypted offline-state, updater-package, log, and free-disk sizes.
- Existing updater lifecycle, progress, restart/validation, rollback availability, background/tray/privacy settings, adaptive policy, and global-shortcut registration.
- Sanitized E2EE-foundation truth: the canonical unavailable claim, protected
  storage status/counts, local-search unavailable, production readiness false,
  and protocol-spike packaged false. It never serializes the protected state
  file, identifiers, protocol material, or opaque envelopes.

The controlled connection test requests only the configured Orrbit `/health` endpoint. It starts only after user action, has a five-second timeout, supports cancellation and stale-result cancellation, performs no speed test, and sends no authentication header.

The local core (Rust, see [LOCAL_CORE.md](LOCAL_CORE.md)) repairs itself: a file it cannot read is set aside and started again. Its index and kept conversations can be cleared from Settings → Local search. Media, thumbnail, and link-preview caches are not presented as separate stores because Orrbit does not currently have separate cache owners for them.

## Repair actions and safety

Allowlisted main-process actions:

- `runtime-caches`: clears Chromium HTTP, service-worker, CacheStorage, shader, and GPU caches. It preserves credentials, encrypted offline state, drafts, queued messages, staged attachments, updater rollback packages, and account data.
- `old-logs`: deletes rotated Orrbit log files only. The active log remains.

Renderer actions reuse authoritative systems:

- Reconnect uses `connectionManager.recoverNow()`.
- Retry failures uses `outbox.retryAllFailed()` and preserves client message identifiers/idempotency.
- Restart and one-launch safe mode use the existing recovery IPC.

No account, credential, draft, queue, attachment, rollback, or message deletion action was added to diagnostics. Existing destructive account actions retain their existing explicit confirmation flows.

## Diagnostic reports and redaction

Reports are previewed locally and saved only after the user chooses a destination. Orrbit never uploads them.

Included data is aggregate application, storage, connection, queue, updater, resource-policy, recovery, and sanitized recent lifecycle state. Every report gets a random report identifier and UTC timestamp.

Redaction is applied centrally through `@orrbit/shared` and the diagnostic-specific boundary. It removes:

- credential-like keys, bearer tokens, JWTs, cookies, authorization headers, passwords, API keys, URL token/code/secret/key/signature values;
- message, draft, body, email, username, display-name, workspace-name, contact-name, invite-code, attachment-name, filename, and signed-URL fields;
- email addresses and Windows/POSIX user-home paths in free text;
- recursive/cyclic or excessively deep objects.

The automated redaction test injects credentials, message content, draft content, an email address, and a Windows user path and verifies none appears in serialized output.

## Logs

The main process writes sanitized JSON-lines lifecycle logs:

- levels: debug, info, warning, error;
- 1 MiB per file, five rotated files;
- rotated files older than seven days are removed at startup;
- identical entries are suppressed for 30 seconds;
- production debug entries are disabled unless temporary verbose diagnostics is active;
- verbose diagnostics automatically expires after 30 minutes and uses the same redaction boundary.

Startup operation entries include monotonic attempt and operation IDs, a bounded
call-site label, HTTP/Socket.IO/IPC/local-storage transport, sanitized hostname,
endpoint category, outcome, duration, and cancellation reason. They never include
query strings, request bodies, cookies, or credentials. Stage changes no longer
infer that the preceding operation succeeded; each operation records its own
actual completion.

Heartbeat, presence payloads, message payloads, notification text, credentials, and attachment names are not logged.

## Runtime resource policies

The shared policy overlaps the following conditions:

- Active: normal optional visuals, media preloading, automatic downloads, and updater eligibility.
- Background/screen locked: essential messaging stays active; animated/audible media is paused, optional preloading and preview work stop, and transfer concurrency drops.
- Battery/energy saver: optional animation, preload, background preview, automatic download, and update download are reduced according to machine settings.
- Limited network: detected from Chromium save-data/effective connection hints, cellular/Bluetooth hints, or repeated/degraded authoritative connection state. Optional automatic media and update downloads pause.
- Offline: automatic optional work stops while drafts, cached reading, outbox persistence, and controlled reconnect remain active.
- Safe mode: optional media, animation, background preview, automatic downloads, and updates are suppressed while essential delivery remains enabled.

Limited-network changes use a five-second delay; offline changes apply immediately. This prevents rapid mode oscillation without delaying an actual offline transition.

Calls are not implemented in the current Orrbit desktop client, so no active-call signal or call-priority claim is made. Existing updater policy already accepts `inCall` for when the call subsystem exists.

## Transfer priority

The shared scheduler wraps Orrbit’s authenticated media upload and media-fetch entry points:

1. message attachments;
2. user-requested downloads;
3. visible media;
4. background media.

Normal concurrency is three. Background, battery, or limited-network policy reduces it to one. Waiting work gains priority every 30 seconds so background work cannot starve permanently. Abort signals cancel queued work and active fetch/XHR work. Durable message/outbox state remains owned by the existing offline store and idempotent delivery flow.

Application updates remain owned by the updater rather than being copied into the renderer queue. The resource policy feeds the updater’s existing metered/unsafe-operation controls.

## Media behavior

- Images use cached object URLs without network work. Automatic image fetch respects the machine preference, resource policy, and maximum automatic size. A user can explicitly load an image despite automatic deferral.
- Video network loading requires explicit playback by default. Optional automatic video loading respects visibility, resource policy, preference, and size limit. Hidden videos pause and their preload mode becomes `none`.
- GIF and animated media retain Orrbit’s existing viewport, background, data-saver, and reduced-motion behavior.
- User-requested downloads override automatic limited-network deferral and receive higher scheduler priority.

## Global shortcut and command palette

- Default: `Ctrl+Alt+O`.
- Registered only after Electron readiness.
- Disabled by default in development unless `ORRBIT_ENABLE_GLOBAL_SHORTCUT=true`.
- Invalid and reserved combinations are rejected. OS/application conflicts are reported as unavailable.
- Settings changes unregister the prior accelerator before registering the new value.
- Full quit unregisters the shortcut and removes the machine-settings listener.
- The shortcut restores/shows/focuses the existing Orrbit window, moves it to the pointer’s display only when it is entirely off that display, and opens the existing palette.
- Local `Ctrl+K` remains separate and customizable through Orrbit’s existing shortcut editor.

The palette retains the existing allowlisted command registry, permissions/availability checks, cached channels/workspaces, per-device command-ID-only history, and one mounted instance. It now adds cached DM peers and a debounced, cancellable privacy-filtered remote user search. Remote results are not stored in palette history. Offline search uses cached commands, channels, workspaces, and DM peers.

Orrbit does not currently implement application locking; therefore no claim is made that locked-state palette filtering is active.

## Keyboard and accessibility behavior

- Common modals and confirmation dialogs trap Tab/Shift+Tab, receive initial focus, support Escape, have unique accessible titles/descriptions, and restore prior focus.
- The command palette traps focus, exposes the active option through `aria-activedescendant`, supports arrows, Home, End, Enter, and Escape, and restores focus.
- Context menus focus the first enabled item, support arrows, Home, End, and Escape, announce disabled items, and restore trigger focus after dismissal.
- Channel and DM messages are individual focusable articles with sender/time/edited/delivery context. Arrow keys, Home, and End move between messages without making decorative containers focusable.
- Composer text areas have accessible names. Mention/channel suggestions expose combobox/listbox/option state, keep focus in the composer, and support arrows, Enter/Tab, and Escape.
- Important connection, send-failure, queued-send success, safe-mode, and update-ready changes use small polite/assertive live regions rather than the message history.
- OS and user reduced motion, resource-saving motion, forced-color focus, high contrast, strong focus indicators, text scaling, and 85–200% application zoom are supported.
- Accessibility preferences include motion, animated-media background behavior, text size, zoom, contrast, focus, color-vision filter, connection announcements, message announcements, and shortcut navigation.

The current message actions remain available through their existing buttons and context menus. Shift+F10/application-key opening of message context menus and automated Narrator verification remain manual-validation items.

## Adding commands or repairs safely

Commands must be registered in Orrbit’s existing command registry with a stable identifier, translation keys, availability/permission checks, and an explicit execution function. Do not add an IPC method that accepts arbitrary command identifiers from an untrusted renderer.

Repairs must:

1. have a narrow `DiagnosticRepairAction` union value;
2. be added to `DIAGNOSTIC_REPAIR_ACTIONS`;
3. validate the action at IPC entry;
4. resolve every path from a fixed Orrbit-owned directory;
5. state exactly what is removed and preserved;
6. avoid credentials, offline state, drafts, outbox, staged attachments, and updater rollback data;
7. include a state/result test.

## Automated checks

Run:

```powershell
npm run test:desktop-systems
npm run typecheck --workspace @orrbit/desktop
npm run test:commands
npm run test:desktop-media
npm run test:desktop-integration
npm run test:desktop-reliability
npm run build --workspace @orrbit/desktop
npm run pack:win --workspace @orrbit/desktop
```

Focused tests cover report redaction, repair allowlisting, log rate limiting/rotation threshold, resource-policy outcomes, global-accelerator validation, focus-list navigation, transfer concurrency, and transfer aging.

## Manual Windows validation checklist

Diagnostics:

- [ ] Healthy connected state shows API, WebSocket, session, sync, and latency without private data.
- [ ] Offline startup uses cached state and shows queued counts without repeated tests.
- [ ] Server unavailable, expired authentication, and WebSocket-only failure are distinguished.
- [ ] Queued, sending, failed, acknowledged, draft, pending attachment, and missing staged attachment counters update.
- [ ] Large caches and low disk space remain understandable and do not freeze the UI.
- [ ] SQL database/search index show unavailable, not failed.
- [ ] Safe mode and pending/validating/rollback update states display correctly.
- [ ] Report preview/export contains no token, cookie, email, name, message/draft content, username path, signed URL, attachment name, or notification text.
- [ ] E2EE diagnostics say production-ready false and contain no private key,
  protocol state, KeyPackage, recovery secret, verification code, device
  fingerprint, or opaque envelope.
- [ ] Opening/rotating/clearing old logs leaves the active log and user data intact.
- [ ] Runtime-cache repair preserves drafts, queued messages, credentials, attachments, and rollback packages.
- [ ] Reconnect and retry do not duplicate messages.
- [ ] Layout reset, search-index rebuild, database repair, and account deletion are not incorrectly offered by diagnostics.

Network and power:

- [ ] Fast, slow, unstable, offline, save-data, and metered/manual data-saver cases select the expected policy.
- [ ] Battery, AC, energy saver, suspend/resume, screen lock/unlock, hidden tray, and minimized states preserve messaging/notifications.
- [ ] Suspend flushes drafts; resume performs the existing targeted connection recovery and outbox reconciliation.
- [ ] Active upload/download concurrency changes without losing durable queue state.
- [ ] User-requested downloads override automatic deferral.
- [ ] GIFs and videos pause while hidden; explicitly started audio behavior remains unchanged.
- [ ] Update download is deferred on restricted policy according to updater preferences.
- [ ] Active call/update-during-call: not applicable until Orrbit ships calls; validate the updater `inCall` input when it does.

Global shortcut and palette:

- [ ] Default, custom, invalid, conflicting, and disabled shortcut states.
- [ ] Visible, minimized, hidden-to-tray, offline, multiple-monitor, and high-DPI behavior.
- [ ] Full quit removes the registration; relaunch registers exactly once.
- [ ] Development registration requires the explicit environment opt-in.
- [ ] Cached commands/channels/workspaces/DM peers work offline.
- [ ] Remote people search is debounced, cancellable, permission filtered, and leaves no raw-query history.
- [ ] Escape closes one palette, focus returns, and no second Orrbit process/window/socket appears.
- [ ] Locked state: not applicable until application locking is implemented.

Accessibility:

- [ ] Complete keyboard-only pass through navigation, settings, diagnostics, palette, messages, composer suggestions, threads, reactions, attachments, and error dialogs.
- [ ] Tab/Shift+Tab focus order and dialog traps; arrows/Home/End in menus, palette, and messages; Escape closes only the active layer.
- [ ] Page Up/Page Down in long histories and focus stability when new messages arrive.
- [ ] Windows Narrator reads message structure, delivery failures, connection changes, safe mode, and update-ready once without reading the full history as live content.
- [ ] Windows High Contrast/forced colors, OS reduced motion, 125/150/175/200% scaling, and 200% Orrbit zoom.
- [ ] Minimum window size, multiple monitors, long English/French labels, offline, safe mode, and error states remain usable.
- [ ] Every icon-only critical action has an accessible name and statuses include text, not color alone.
- [ ] Shift+F10/application-key message menus and focus restoration are verified manually.
