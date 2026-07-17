/** Pure DevTools / reload policy helpers (no Electron imports — unit-testable). */

export type ReloadShortcutKind = "reload" | "force-reload";

export function shouldOpenDevToolsOnStart(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.ORRBIT_OPEN_DEVTOOLS_ON_START === "true";
}

export function isDevToolsShortcut(input: {
  type: string;
  key: string;
  control?: boolean;
  meta?: boolean;
  shift?: boolean;
}): boolean {
  if (input.type !== "keyDown") return false;
  const key = input.key.toLowerCase();
  if (key === "f12") return true;
  const mod = Boolean(input.control || input.meta);
  if (!mod || !input.shift) return false;
  return key === "i" || key === "j" || key === "c" || key === "u";
}

/**
 * Classify Chromium/Electron reload shortcuts.
 * Returns null when the key combo is unrelated (including plain typing).
 */
export function classifyReloadShortcut(input: {
  type: string;
  key: string;
  control?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
}): ReloadShortcutKind | null {
  if (input.type !== "keyDown") return null;
  if (input.alt) return null;
  const key = input.key.toLowerCase();
  const mod = Boolean(input.control || input.meta);

  if (key === "f5") {
    // F5 = reload; Ctrl/Cmd+F5 or Shift+F5 = force reload
    return mod || input.shift ? "force-reload" : "reload";
  }

  // Ctrl/Cmd+R / Ctrl/Cmd+Shift+R (menu accelerators removed when app menu is null)
  if (mod && key === "r") {
    return input.shift ? "force-reload" : "reload";
  }

  return null;
}

/** Main-process gate: never open unless Developer Mode is enabled. */
export function canOpenDevTools(developerMode: boolean): boolean {
  return developerMode === true;
}

/** Same gate for reload / force-reload shortcuts and IPC. */
export function canUseDeveloperReload(developerMode: boolean): boolean {
  return developerMode === true;
}
