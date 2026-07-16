/** Pure DevTools policy helpers (no Electron imports — unit-testable). */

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

/** Main-process gate: never open unless Developer Mode is enabled. */
export function canOpenDevTools(developerMode: boolean): boolean {
  return developerMode === true;
}
