import { existsSync } from "node:fs";
import { join } from "node:path";
// A namespace import keeps this loadable outside Electron (tests use ORRBIT_NATIVE_HELPER).
import * as electron from "electron";

/** The Rust helper (native/orrbit-helper), shipped in resources/bin. Null when absent. */
export function nativeHelperPath(): string | null {
  if (process.platform !== "win32") return null;
  // Tests and support builds can point at another helper.
  const override = process.env.ORRBIT_NATIVE_HELPER?.trim();
  if (override) return existsSync(override) ? override : null;
  const { app } = electron;
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, "bin", "orrbit-helper.exe")]
    : // Unpackaged: the fresh cargo build first. Packaging copies it to resources/bin, and
      // that copy would otherwise hide every later build.
      [
        join(
          app.getAppPath(),
          "..",
          "..",
          "native",
          "orrbit-helper",
          "target",
          "release",
          "orrbit-helper.exe",
        ),
        join(app.getAppPath(), "resources", "bin", "orrbit-helper.exe"),
      ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}
