import { join } from "node:path";
import { app } from "electron";
import { resolveUserDataDirectoryName } from "./user-data-path.js";

/** Stable Windows App User Model ID — groups taskbar / Task Manager / toasts. */
export const ORRBIT_APP_USER_MODEL_ID = "com.nodasys.orrbit";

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
    app.setAppUserModelId(ORRBIT_APP_USER_MODEL_ID);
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
