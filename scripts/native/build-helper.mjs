#!/usr/bin/env node
/**
 * Builds the Rust helper (native/orrbit-helper) and puts it where the desktop
 * package picks it up: apps/desktop/resources/bin.
 *
 * Without Rust installed the app still works (it falls back to slower helpers),
 * so a missing toolchain is only an error when ORRBIT_REQUIRE_NATIVE=1, which
 * releases set.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const crate = join(repoRoot, "native", "orrbit-helper");
const outDir = join(repoRoot, "apps", "desktop", "resources", "bin");
const required = process.env.ORRBIT_REQUIRE_NATIVE === "1";

mkdirSync(outDir, { recursive: true });

if (process.platform !== "win32") {
  console.log("[native] orrbit-helper is only built for Windows for now: skipped.");
  process.exit(0);
}

const cargo = spawnSync("cargo", ["--version"], { encoding: "utf8", shell: false });
if (cargo.status !== 0) {
  const message = "[native] Rust (cargo) is not installed: orrbit-helper not built.";
  if (required) {
    console.error(`${message} Install it from https://rustup.rs and try again.`);
    process.exit(1);
  }
  console.warn(`${message} The app will use its slower fallback.`);
  process.exit(0);
}

const build = spawnSync(
  "cargo",
  ["build", "--release", "--locked", "--manifest-path", join(crate, "Cargo.toml")],
  { stdio: "inherit", shell: false },
);
if (build.status !== 0) {
  console.error("[native] orrbit-helper failed to build.");
  process.exit(build.status ?? 1);
}

const built = join(crate, "target", "release", "orrbit-helper.exe");
if (!existsSync(built)) {
  console.error(`[native] Expected ${built} after the build.`);
  process.exit(1);
}
copyFileSync(built, join(outDir, "orrbit-helper.exe"));
console.log("[native] orrbit-helper.exe ready in apps/desktop/resources/bin");
