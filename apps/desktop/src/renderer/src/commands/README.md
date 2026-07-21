# Command system

Centralized keyboard shortcuts and command palette for the Orrbit desktop app.

## Architecture

| Piece | Role |
| --- | --- |
| `commands/registry.ts` | Single registry of `CommandDefinition`s (stable IDs) |
| `commands/listener.ts` | One capture-phase `keydown` listener |
| `commands/context.ts` | Editable/composer detection + active contexts |
| `commands/bindings.ts` + `bindings-store.ts` | Effective chords, conflicts, persistence |
| `commands/dismiss.ts` | Escape dismiss stack (modals, menus, overlays) |
| `commands/register-app-commands.ts` | Built-in command set |
| `commands/CommandHost.tsx` | Mounts listener + palette once |
| `commands/CommandPalette.tsx` | Ctrl/Cmd+K palette UI |

Do **not** add new document-level shortcut managers. Register a command instead.

## Command IDs

Stable IDs only (never labels): `app.openSettings`, `navigation.goBack`, `message.reply`, …

## Contexts and priority

Contexts: `modal` > `overlay` > `composer` > `textInput` > `messageSelected` > `messageList` > `call` > `developer` > `directMessages` > `settings` > `global`.

A binding runs only when one of its `contexts` is active. Letter shortcuts without modifiers are ignored in editable fields unless `allowInInput` is set.

## Key normalization

Stored shape:

```json
{ "code": "KeyK", "ctrlOrMeta": true, "shift": false, "alt": false }
```

- Use `KeyboardEvent.code` for physical shortcuts (layout-independent).
- Display strings are derived via `formatChord` (Ctrl vs ⌘) and never stored.
- `deferToTarget`: composer owns Enter / Shift+Enter (mention menus).
- `handledByElectron`: DevTools / reload stay in main `before-input-event` (no double-fire).

## Persistence

- Device-local: `localStorage` key `orrbit.commandBindings.v1`
- Versioned document: `{ version: 1, overrides: [{ commandId, chord | null }] }`
- Unknown IDs dropped on load; renames via `ID_MIGRATIONS` in `bindings.ts`
- Changes apply immediately (no restart)

## Conflict rules

Before save, `findConflicts` checks overlapping contexts.

- Same / overlapping context → prompt Replace / Cancel (and Keep both only when contexts are exclusive)
- Never silently overwrite

## Command palette

- Opens with `app.openCommandPalette` (default Ctrl/Cmd+K)
- Fuzzy search over commands, channels, workspaces, settings commands
- Permission / feature / developer-mode filtering
- Recent commands boosted
- Executes by **command ID**, not translated labels

## Electron

- Most shortcuts are renderer-only while focused
- DevTools / reload gated by Developer Mode in main process
- No OS-global shortcuts unless a future feature (e.g. push-to-talk) opts in explicitly

## Accessibility

- Every command has a UI path (settings, menus, buttons)
- Palette restores focus on close
- Recorder announces state via `aria-live`
- Conflict dialog is an `alertdialog`

## Adding a command (checklist)

1. Choose a stable ID (`feature.action`)
2. Add `labelKey` / optional `descriptionKey` + keywords in `en.json` / `fr.json`
3. Set `category`, `contexts`, `defaultBindings`, `customizable`, `paletteVisible`
4. Set `isAvailable` / `featureFlag` / `requiresDeveloperMode` as needed
5. Implement `execute` (no throws for unavailable paths)
6. Register in `register-app-commands.ts` (or a feature module that calls `registerCommand`)
7. Add / update tests in `commands.test.ts`
8. Surface hints with `useShortcutLabel(commandId)` — never hardcode shortcut strings

## Future call shortcuts

Register under `call.*` with `featureFlag: "voiceCalls"` (or `videoCalls`) and `isAvailable: () => false` until the feature exists. Keep them visible as unavailable in settings/palette when useful.
