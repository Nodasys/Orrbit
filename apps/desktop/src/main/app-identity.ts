import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

/** Stable Windows App User Model ID — groups taskbar / Task Manager / toasts. */
export const ORRBIT_APP_USER_MODEL_ID = "com.nodasys.orrbit";

export const ORRBIT_PRODUCT_NAME = "Orrbit";

/**
 * Apply product identity before app.ready().
 * Preserves existing userData by migrating from the legacy Electron folder
 * when the Orrbit directory does not exist yet.
 */
export function applyAppIdentity(): void {
  if (process.platform === "win32") {
    app.setAppUserModelId(ORRBIT_APP_USER_MODEL_ID);
  }

  // Capture the pre-rename userData (often …/Electron during `electron-vite dev`).
  const previousUserData = app.getPath("userData");
  app.setName(ORRBIT_PRODUCT_NAME);

  const hasUserDataOverride = process.argv.some(
    (arg) => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="),
  );
  const nextUserData = hasUserDataOverride
    ? previousUserData
    : join(app.getPath("appData"), ORRBIT_PRODUCT_NAME);
  if (previousUserData !== nextUserData) {
    migrateUserDataIfNeeded(previousUserData, nextUserData);
    app.setPath("userData", nextUserData);
  }
}

function migrateUserDataIfNeeded(from: string, to: string): void {
  try {
    if (!existsSync(from) || existsSync(to)) return;
    // Only migrate known Orrbit files so we don't scoop unrelated Electron apps.
    const markers = [
      "orrbit-session.bin",
      "machine-settings.json",
      "instance-connection.json",
    ];
    const hasOrrbitData = markers.some((name) => existsSync(join(from, name)));
    if (!hasOrrbitData) return;

    mkdirSync(to, { recursive: true });
    for (const name of markers) {
      const src = join(from, name);
      if (existsSync(src)) {
        cpSync(src, join(to, name), { recursive: true });
      }
    }
  } catch {
    // Migration is best-effort; app can recreate settings if copy fails.
  }
}
