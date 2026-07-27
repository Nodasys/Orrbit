const MODIFIERS = new Map([
  ["CTRL", "Ctrl"],
  ["CONTROL", "Ctrl"],
  ["ALT", "Alt"],
  ["SHIFT", "Shift"],
  ["SUPER", "Super"],
  ["WIN", "Super"],
  ["WINDOWS", "Super"],
]);
const NAMED_KEYS = new Map([
  ["SPACE", "Space"],
  ["TAB", "Tab"],
  ["ENTER", "Enter"],
  ["ESCAPE", "Escape"],
  ["UP", "Up"],
  ["DOWN", "Down"],
  ["LEFT", "Left"],
  ["RIGHT", "Right"],
  ["HOME", "Home"],
  ["END", "End"],
  ["PAGEUP", "PageUp"],
  ["PAGEDOWN", "PageDown"],
]);

export function normalizeGlobalAccelerator(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const tokens = value
    .split("+")
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length < 2) return null;
  const modifiers = new Set<string>();
  let key: string | null = null;
  for (const token of tokens) {
    const upper = token.toUpperCase();
    const modifier = MODIFIERS.get(upper);
    if (modifier) {
      modifiers.add(modifier);
      continue;
    }
    if (key) return null;
    if (/^[A-Z0-9]$/.test(upper)) key = upper;
    else if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(upper)) key = upper;
    else key = NAMED_KEYS.get(upper) ?? null;
    if (!key) return null;
  }
  if (!key || modifiers.size === 0) return null;
  const normalized = ["Ctrl", "Alt", "Shift", "Super"]
    .filter((modifier) => modifiers.has(modifier))
    .concat(key)
    .join("+");
  if (
    normalized === "Alt+F4" ||
    normalized === "Ctrl+Alt+Delete" ||
    normalized === "Super+L"
  ) {
    return null;
  }
  return normalized;
}
