import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { app, type BrowserWindow, shell } from "electron";
import { resolveUserDataDirectoryName } from "./user-data-path.js";
import {
  appUserModelId,
  shouldRemoveDevElectronShortcut,
  toastActivatorClsid,
} from "./windows-identity.js";

export { ORRBIT_APP_USER_MODEL_ID } from "./windows-identity.js";

export const ORRBIT_PRODUCT_NAME = "Orrbit";

/**
 * Apply product identity before app.ready().
 *
 * Packaged builds own %APPDATA%/Orrbit. Development runs are isolated in
 * %APPDATA%/Orrbit-Dev so a dev session pointed at a local API can never
 * poison the packaged application's instance configuration or session vault.
 */
export function applyAppIdentity(): void {
  if (process.platform === "win32") {
    // Dev must not register the packaged id on electron.exe, or Windows toasts stay labeled "Electron".
    app.setAppUserModelId(appUserModelId(app.isPackaged));
    app.setToastActivatorCLSID(toastActivatorClsid(app.isPackaged));
  }

  app.setName(ORRBIT_PRODUCT_NAME);

  const hasUserDataOverride = process.argv.some(
    (arg) => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="),
  );
  if (hasUserDataOverride) return;

  const nextUserData = join(app.getPath("appData"), resolveUserDataDirectoryName(app.isPackaged));
  if (app.getPath("userData") !== nextUserData) {
    app.setPath("userData", nextUserData);
  }
}

const APP_LABEL = app.isPackaged ? ORRBIT_PRODUCT_NAME : `${ORRBIT_PRODUCT_NAME} Dev`;

/**
 * Keeps the Start Menu shortcut Windows reads the app's name and icon from. Electron writes its
 * own at the first toast, without an icon, unless one with the same ids is already there.
 * Development gets a separate "Orrbit Dev" so it never touches the installed app's shortcut.
 */
export function repairWindowsNotificationIdentity(iconPath?: string): void {
  if (process.platform !== "win32") return;
  const programs = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs");
  const electronLink = join(programs, "Electron.lnk");
  try {
    if (existsSync(electronLink)) {
      const shortcut = shell.readShortcutLink(electronLink);
      if (shouldRemoveDevElectronShortcut(shortcut)) unlinkSync(electronLink);
    }
  } catch {
    /* leave an unrelated shortcut alone */
  }

  const link = join(programs, `${APP_LABEL}.lnk`);
  const exists = existsSync(link);
  // The installer owns the packaged shortcut: if the user deleted it, leave it deleted.
  if (!exists && app.isPackaged) return;
  const wanted = {
    target: process.execPath,
    args: app.isPackaged ? "" : `"${app.getAppPath()}"`,
    description: APP_LABEL,
    icon: iconPath ?? process.execPath,
    iconIndex: 0,
    appUserModelId: appUserModelId(app.isPackaged),
    toastActivatorClsid: toastActivatorClsid(app.isPackaged),
  };
  try {
    if (exists) {
      const current = shell.readShortcutLink(link);
      const sameTarget = current.target.toLowerCase() === wanted.target.toLowerCase();
      // An unpacked build run from another folder must not take over the installed app's shortcut.
      if (!sameTarget && existsSync(current.target)) return;
      if (
        sameTarget &&
        current.appUserModelId === wanted.appUserModelId &&
        current.toastActivatorClsid?.toUpperCase() === wanted.toastActivatorClsid &&
        current.icon?.toLowerCase() === wanted.icon.toLowerCase()
      ) {
        return;
      }
    }
    shell.writeShortcutLink(link, exists ? "update" : "create", wanted);
  } catch {
    /* shortcut refresh is best-effort */
  }
}

/**
 * Tells the taskbar which icon to draw for this window, so it never has to guess from a shortcut
 * or from the executable (the Electron logo in development).
 */
export function applyTaskbarIdentity(win: BrowserWindow, iconPath: string | undefined): void {
  if (process.platform !== "win32" || !iconPath || win.isDestroyed()) return;
  win.setAppDetails({
    appId: appUserModelId(app.isPackaged),
    appIconPath: iconPath,
    appIconIndex: 0,
    relaunchCommand: app.isPackaged
      ? `"${process.execPath}"`
      : `"${process.execPath}" "${app.getAppPath()}"`,
    relaunchDisplayName: APP_LABEL,
  });
}
