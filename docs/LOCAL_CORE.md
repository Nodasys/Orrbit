# The local core

The local core is the part of Orrbit desktop that keeps, on this computer, what
the app has shown: to search it at once and to show it again at once, even
without a connection. It is written in Rust (`native/orrbit-helper`, the `core`
subcommand) and runs as a child process of the app.

## What it keeps

Two SQLite databases, both in memory while the app runs, each saved to its own
encrypted file in `%APPDATA%/Orrbit/local-core/`:

| File | Content | Limit |
| --- | --- | --- |
| `index-<id>.bin` | Search index: messages the app has shown (body, author name, date, conversation), FTS5 with accents and case ignored | 250,000 messages, oldest out first |
| `index-<id>.cache.bin` | Kept conversations: the latest 100 messages of each conversation opened, and the workspace, channel, member and DM lists | 48 MB, least recently opened out first; 4 MB per page |

`<id>` is derived from the instance and the account (SHA-256), so one computer
can hold several accounts on several instances without their files meeting, and
the name says nothing about either.

Each file is rewritten only when its own content changed, at most every 20
seconds while things change, and when the app quits: opening a conversation never
rewrites the search index, and a page that did not change is not written again.

## Encryption

AES-256-GCM, with a random nonce per save. The 32-byte key is random, created
on first use and stored with Windows' own protection (Electron `safeStorage`,
DPAPI) in `local-core/key.bin`. The app hands it to the helper on its standard
input, never on the command line. Nothing in plain text touches the disk, the
index included.

A file that cannot be decrypted or read (another Windows account, a damaged
disk) is renamed `*.unreadable` and a fresh one starts. Both files are caches:
the server still has everything in them.

## Who may ask what

- Every cache request names its account. The main process refuses a request
  for an account other than the one open, so a window switching accounts can
  never be answered with the previous account's conversations.
- The main process checks every request (keys, identifiers, sizes) before the
  helper sees it, and the helper checks again.
- Messages still being sent and disappearing messages are never kept; deleted
  messages leave the index.

## How the app uses it

- **Search** (`lib/local-index.ts`): every message that reaches the screen is
  indexed; results show in a few milliseconds next to the server's.
- **Kept conversations** (`lib/local-cache.ts`, `lib/local-snapshots.ts`):
  when the app starts, it shows the kept workspaces, channels, members and
  messages before the server answers, then catches up. The snapshots follow the
  message stores, so messages that arrive, change or go while the app is open are
  kept as they are now.
- Without the helper (an install without its native module), the kept
  conversations live in the older offline store, as before.
- The first time the core runs for an account, the older offline store's copy
  moves to the core (never over a newer copy) and is emptied there: in that store
  it shared 5 MB with drafts and unsent messages.

## People's controls

Settings → Local search:

- turning search off deletes the search index at once; kept conversations stay;
- each part can be cleared on its own.

Signing out with "erase this computer's data" deletes both files for that
account. Writes still on their way from the window afterwards are refused until
the account signs in again.

## Tests

- `cargo test core` in `native/orrbit-helper`: search, encryption, cache
  eviction, separate saves, unreadable files.
- `npm run test:local-core`: request checks, the cache's account and fallback
  rules, the migration, what is kept.
- `npm run test:e2e:desktop`: the last scenario quits the app, checks the kept
  file on disk is encrypted, stops the server, starts the app again and reads the
  conversation.
