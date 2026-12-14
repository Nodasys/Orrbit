import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { app, shell } from "electron";
import { resolveUserDataDirectoryName } from "./user-data-path.js";
import {
  appUserModelId,
  ORRBIT_APP_USER_MODEL_ID,
  shouldRemoveDevElectronShortcut,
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

/** Drop a dev Electron shortcut that stole the packaged toast name, and point Orrbit's shortcut at the real icon. */
export function repairWindowsNotificationIdentity(iconPath?: string): void {
  if (process.platform !== "win32" || !app.isPackaged) return;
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
  const orrbitLink = join(programs, "Orrbit.lnk");
  if (!existsSync(orrbitLink)) return;
  try {
    const current = shell.readShortcutLink(orrbitLink);
    const ico = iconPath?.toLowerCase().endsWith(".png")
      ? iconPath.replace(/\.png$/i, ".ico")
      : iconPath;
    shell.writeShortcutLink(orrbitLink, {
      target: current.target,
      cwd: current.cwd,
      args: current.args,
      description: ORRBIT_PRODUCT_NAME,
      icon: ico && existsSync(ico) ? ico : current.icon || current.target,
      iconIndex: 0,
      appUserModelId: ORRBIT_APP_USER_MODEL_ID,
    });
  } catch {
    /* shortcut refresh is best-effort */
  }
}
