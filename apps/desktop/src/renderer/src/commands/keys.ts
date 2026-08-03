import type { KeyChord } from "./types.js";

export type HostPlatform = "win" | "mac" | "linux";

export function detectPlatform(): HostPlatform {
  const p = navigator.platform?.toLowerCase() ?? "";
  if (p.includes("mac")) return "mac";
  if (p.includes("linux")) return "linux";
  return "win";
}

export function chord(
  code: string,
  mods: Partial<Pick<KeyChord, "ctrlOrMeta" | "shift" | "alt">> = {},
): KeyChord {
  return {
    code,
    ctrlOrMeta: Boolean(mods.ctrlOrMeta),
    shift: Boolean(mods.shift),
    alt: Boolean(mods.alt),
  };
}

export function normalizeChord(input: KeyChord): KeyChord {
  return {
    code: input.code,
    ctrlOrMeta: Boolean(input.ctrlOrMeta),
    shift: Boolean(input.shift),
    alt: Boolean(input.alt),
  };
}

export function chordsEqual(
  a: KeyChord | null | undefined,
  b: KeyChord | null | undefined,
): boolean {
  if (!a || !b) return a === b;
  return (
    a.code === b.code && a.ctrlOrMeta === b.ctrlOrMeta && a.shift === b.shift && a.alt === b.alt
  );
}

export function chordFromEvent(event: KeyboardEvent): KeyChord | null {
  if (
    event.key === "Control" ||
    event.key === "Meta" ||
    event.key === "Shift" ||
    event.key === "Alt"
  ) {
    return null;
  }
  const code = event.code || `Key${(event.key || "").toUpperCase()}`;
  return normalizeChord({
    code,
    ctrlOrMeta: event.ctrlKey || event.metaKey,
    shift: event.shiftKey,
    alt: event.altKey,
  });
}

export function eventMatchesChord(event: KeyboardEvent, binding: KeyChord): boolean {
  const fromEvent = chordFromEvent(event);
  if (!fromEvent) return false;
  return chordsEqual(fromEvent, binding);
}

const CODE_LABELS: Record<string, string> = {
  Escape: "Esc",
  Enter: "Enter",
  Space: "Space",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Backspace: "Backspace",
  Delete: "Delete",
  Tab: "Tab",
  Minus: "-",
  Equal: "=",
  Digit0: "0",
  Digit1: "1",
  Digit2: "2",
  Digit3: "3",
  Digit4: "4",
  Digit5: "5",
  Digit6: "6",
  Digit7: "7",
  Digit8: "8",
  Digit9: "9",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
};

function codeLabel(code: string): string {
  if (CODE_LABELS[code]) return CODE_LABELS[code]!;
  if (code.startsWith("Key") && code.length === 4) return code.slice(3);
  if (code.startsWith("Digit") && code.length === 6) return code.slice(5);
  if (code.startsWith("F") && /^F\d+$/.test(code)) return code;
  return code;
}

/** Platform-aware display string for UI (not stored). */
export function formatChord(
  binding: KeyChord | null | undefined,
  platform = detectPlatform(),
): string {
  if (!binding) return "";
  const parts: string[] = [];
  if (binding.ctrlOrMeta) parts.push(platform === "mac" ? "⌘" : "Ctrl");
  if (binding.alt) parts.push(platform === "mac" ? "⌥" : "Alt");
  if (binding.shift) parts.push(platform === "mac" ? "⇧" : "Shift");
  parts.push(codeLabel(binding.code));
  return parts.join(platform === "mac" ? "" : "+");
}

/** OS-reserved chords we warn about (not always blocked). */
export function isDangerousOsChord(binding: KeyChord, platform: HostPlatform): boolean {
  if (platform === "mac" && binding.ctrlOrMeta && binding.code === "KeyQ") return true;
  if (binding.ctrlOrMeta && binding.alt && binding.code === "Delete") return true;
  if (binding.alt && binding.code === "F4" && platform === "win") return true;
  return false;
}

export function isModifierOnlyEvent(event: KeyboardEvent): boolean {
  return ["Control", "Meta", "Shift", "Alt"].includes(event.key);
}
