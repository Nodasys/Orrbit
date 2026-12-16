/** Stable Windows App User Model ID — groups taskbar, Task Manager, and toasts. */
export const ORRBIT_APP_USER_MODEL_ID = "com.nodasys.orrbit";

export function appUserModelId(packaged: boolean): string {
  return packaged ? ORRBIT_APP_USER_MODEL_ID : `${ORRBIT_APP_USER_MODEL_ID}.dev`;
}

/**
 * Fixed COM id for toast clicks. Left unset, Electron makes up a new one at every launch, finds
 * that the Start Menu shortcut does not match, and rewrites it without its icon.
 */
export function toastActivatorClsid(packaged: boolean): string {
  return packaged
    ? "{7C1B4C52-3D0E-4E0B-8B55-2F6B0B9E6A41}"
    : "{7C1B4C52-3D0E-4E0B-8B55-2F6B0B9E6A42}";
}

/** `Electron.lnk`, left by a dev run, gives toasts and the taskbar the Electron name and logo. */
export function shouldRemoveDevElectronShortcut(shortcut: {
  target?: string;
  appUserModelId?: string;
}): boolean {
  const target = (shortcut.target ?? "").replaceAll("/", "\\").toLowerCase();
  return (
    [appUserModelId(true), appUserModelId(false)].includes(shortcut.appUserModelId ?? "") &&
    target.endsWith("\\electron.exe")
  );
}
