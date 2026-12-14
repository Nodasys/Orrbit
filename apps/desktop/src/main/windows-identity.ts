/** Stable Windows App User Model ID — groups taskbar, Task Manager, and toasts. */
export const ORRBIT_APP_USER_MODEL_ID = "com.nodasys.orrbit";

export function appUserModelId(packaged: boolean): string {
  return packaged ? ORRBIT_APP_USER_MODEL_ID : `${ORRBIT_APP_USER_MODEL_ID}.dev`;
}

/** A dev `electron.exe` shortcut that reused the packaged id makes toasts say "Electron". */
export function shouldRemoveDevElectronShortcut(shortcut: {
  target?: string;
  appUserModelId?: string;
}): boolean {
  const target = (shortcut.target ?? "").replaceAll("/", "\\").toLowerCase();
  return shortcut.appUserModelId === ORRBIT_APP_USER_MODEL_ID && target.endsWith("\\electron.exe");
}
