# Desktop background, offline, deep-link, and notification validation

Use a packaged Windows build and a real Orrbit account. Apply
`20260727160000_channel_message_idempotency` before message tests.

Record the tester, Windows edition/build, Orrbit version, installer SHA-256,
Authenticode status, test date, and evidence location before checking an item.

## Background lifecycle

- Close with X: the existing window hides, the tray remains, and a message still arrives.
- Restore by tray click and **Open Orrbit**: the same window, monitor, size, maximized state, conversation, and scroll position return.
- Repeat close/restore ten times: one tray icon, one window, one socket, no duplicate notifications.
- Select **Minimize to taskbar**, **Fully quit**, and **Ask every time** in the close setting.
- Select **Quit Orrbit** in the tray: process exits and the tray icon disappears.
- Start an update restart, sign out of Windows, and shut Windows down while hidden: Orrbit does not block termination.
- Launch Orrbit twice: the second launch focuses the existing instance.
- Restart Windows Explorer: confirm Electron restores the tray icon without creating a duplicate.

## Offline drafts, cache, and outbox

- Load several workspaces, channels, DMs, and messages; disconnect the network; restart Orrbit.
- Confirm cached navigation/messages open and the banner says content is offline.
- Create different text/reply/thread drafts, switch contexts, hide, restart, and confirm each draft restores separately.
- Type and immediately quit from the tray; restart and confirm the last draft is present.
- Send several offline messages in one conversation and others in another; confirm they appear immediately as pending.
- Restart while queued, reconnect, and confirm per-conversation ordering with unrelated conversations progressing independently.
- Disconnect after server acceptance but before acknowledgement; reconnect and confirm one server message per `clientMessageId`.
- Edit and cancel queued messages; retry a permanent/temporary failure and verify only temporary failures auto-retry.
- Attach a file offline, restart, reconnect, and confirm upload completes before message creation.
- Move/delete an offline attachment source before reconnecting; confirm a permanent missing-source error and no text-only send.
- Cancel a deferred attachment and confirm it is not uploaded.
- Logout/login to another account and confirm drafts/cache/outbox never cross accounts.
- Sign out with "erase this computer's data" and confirm `local-core/index-*.bin` and `index-*.cache.bin` for that account are gone.
- Turn local search off: the search index goes, kept conversations stay and still open offline.
- Corrupt a copy of `offline-state.bin`; confirm Orrbit starts with recoverable accounts/records and does not expose tokens in cache records.

## Deep links

Test while running, hidden, fully closed, logged out, offline with a cached target, and after an update:

- `orrbit://open`
- `orrbit://workspace/{workspaceId}`
- `orrbit://workspace/{workspaceId}/channel/{channelId}`
- `orrbit://workspace/{workspaceId}/channel/{channelId}/message/{messageId}`
- `orrbit://conversation/{conversationId}`
- `orrbit://user/{userId}`
- `orrbit://invite/{inviteCode}`
- `orrbit://settings`
- `orrbit://settings/notifications`
- `orrbit://unread`

Confirm one existing instance/window/socket is reused. While logged out, log in within ten
minutes and confirm navigation resumes; after ten minutes confirm the intent expires.
Try invalid UUIDs, unknown routes, duplicate/unexpected query parameters, `https:`,
`javascript:`, file paths, credentials, and fragments; all must be rejected. Delete or
revoke access to a target and confirm a visible error plus safe fallback.

Development registration uses Electron's executable plus the app entry argument; packaged
registration uses the installed executable. Browser launches may continue targeting an old
development executable until the protocol association is re-registered.

## Windows notifications

- Trigger channel, mention, DM, and generic notifications; click each and verify the exact target/message opens.
- For a DM, confirm activation focuses the normal composer; send offline and verify the normal outbox handles it.
- Re-deliver the same server notification through reconnect/sync/renderer reload; confirm one native toast.
- Test focused active channel/DM suppression, muted scopes, mentions-only, DND, temporary pause, and sound settings.
- Test preview, sender-only, and generic privacy; confirm activation data, logs, tray tooltips, and overlays contain no message text.
- Lock Windows and confirm the Electron main process forces generic title/body
  even if the renderer submitted a legacy preview.
- Unlock Windows and confirm previews remain generic until current trusted
  state has been re-established.
- Suspend/resume and user logout: confirm no stale preview is emitted and
  Orrbit does not block the Windows session transition.
- With a test-only future E2EE event, confirm the server preview is null and
  the native body is exactly `New encrypted message`; activation contains only
  validated opaque identifiers.
- Click while offline; confirm read state updates locally and syncs after recovery.
- Click after deletion, permission loss, and session expiry; confirm a safe error/login flow.

Orrbit currently packages Electron 43 and deliberately implements only validated
toast-click activation: clicking opens the exact target, and DM activation
focuses the normal composer. Inline **Reply**, **Mark read**, **Mute**,
**Accept**, and **Decline** actions have not been implemented; their absence is
not an encryption or notification-privacy claim.

None of the packaged OS-session items in this checklist were manually checked
by the 2026-07-29 automated foundation run. Pure main-process policy tests pass,
but they are not a substitute for workstation evidence.
