# DM layout design QA

## Source and implementation

- Source: `%LOCALAPPDATA%\Orrbit\diagnostic-backups\20260731-183303\design-qa\source-installed-0.1.2-dm.png` (installed Orrbit 0.1.2, 1280x816 at 125% Windows scale).
- Normalized source: `%LOCALAPPDATA%\Orrbit\diagnostic-backups\20260731-183303\design-qa\source-installed-0.1.2-dm-normalized.png` (1600x1020).
- Implementation: `%LOCALAPPDATA%\Orrbit\diagnostic-backups\20260731-183303\design-qa\implementation-packaged-0.1.2-dm.png` (packaged `win-unpacked` build, 1600x1020).
- Viewport and state: maximized Windows desktop window, 1600x1020 physical pixels, same account, same direct conversation, same three consecutive messages.

The local captures contain profile imagery and message text, so they are deliberately excluded from Git and retained only with the existing local diagnostic backup.

## Comparisons

- Full-window comparison: `%LOCALAPPDATA%\Orrbit\diagnostic-backups\20260731-183303\design-qa\comparison-full.png`.
- Focused DM comparison: `%LOCALAPPDATA%\Orrbit\diagnostic-backups\20260731-183303\design-qa\comparison-dm-focus.png`.
- The source shows two compact-message rows reserving large invisible vertical blocks.
- The implementation keeps the first sender row, localized date separator, compact follow-up messages, conversation header, and composer without cropped or overlapping content.
- Existing Orrbit colors, typography, borders, column widths, radii, and navigation remain unchanged.

## Iteration history

1. Captured the installed 0.1.2 source state that reproduces the spacing bug.
2. Built and launched the packaged implementation against an isolated copy of the same profile.
3. Selected the same DM through the accessibility tree and recaptured at the matching viewport.
4. Inspected the full-window and focused side-by-side comparisons. No visual regressions remained.

final result: passed
