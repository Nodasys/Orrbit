/** Custom events for composer-owned actions triggered from the command system. */

export const COMPOSER_COMMAND_EVENT = "orrbit:composer-command";

export type ComposerCommandName =
  | "send"
  | "newline"
  | "cancel"
  | "editLastOwn"
  | "formatBold"
  | "formatItalic"
  | "formatUnderline"
  | "formatStrike"
  | "formatCode"
  | "formatCodeBlock"
  | "formatOrderedList"
  | "formatBulletList"
  | "formatQuote"
  | "undo"
  | "redo";

export function dispatchComposerCommand(name: ComposerCommandName): void {
  window.dispatchEvent(
    new CustomEvent(COMPOSER_COMMAND_EVENT, { detail: { name } }),
  );
}

export function wrapMarkdown(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string = before,
): { value: string; selectionStart: number; selectionEnd: number } {
  const selected = value.slice(start, end);
  const next = value.slice(0, start) + before + selected + after + value.slice(end);
  return {
    value: next,
    selectionStart: start + before.length,
    selectionEnd: start + before.length + selected.length,
  };
}
