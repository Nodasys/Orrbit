import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { resolveUserDataDirectoryName } from "./user-data-path.js";
import { appUserModelId, shouldRemoveDevElectronShortcut } from "./windows-identity.js";

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("userData isolation", () => {
  it("gives development builds their own userData directory", () => {
    // Regression: dev sessions sharing %APPDATA%/Orrbit persisted a localhost
    // instance into the packaged app's configuration (0.1.4 startup loop).
    assert.equal(resolveUserDataDirectoryName(true), "Orrbit");
    assert.equal(resolveUserDataDirectoryName(false), "Orrbit-Dev");
    assert.notEqual(resolveUserDataDirectoryName(false), resolveUserDataDirectoryName(true));
  });
});

describe("app identity packaging", () => {
  it("declares Orrbit product metadata for Windows packaging", () => {
    const pkg = JSON.parse(readFileSync(join(desktopRoot, "package.json"), "utf8")) as {
      productName?: string;
      description?: string;
    };
    const yml = readFileSync(join(desktopRoot, "electron-builder.yml"), "utf8");

    assert.equal(pkg.productName, "Orrbit");
    // Windows Task Manager "Name" uses FileDescription from this field.
    assert.equal(pkg.description, "Orrbit");
    assert.doesNotMatch(pkg.productName ?? "", /electron/i);
    assert.match(yml, /appId:\s*com\.nodasys\.orrbit/);
    assert.match(yml, /productName:\s*Orrbit/);
    assert.match(yml, /executableName:\s*Orrbit/);
    assert.doesNotMatch(yml, /productName:\s*Electron/i);
  });

  it("keeps development toasts off the packaged Windows app id", () => {
    assert.equal(appUserModelId(true), "com.nodasys.orrbit");
    assert.equal(appUserModelId(false), "com.nodasys.orrbit.dev");
    assert.equal(
      shouldRemoveDevElectronShortcut({
        target: "C:\\dev\\node_modules\\electron\\dist\\electron.exe",
        appUserModelId: "com.nodasys.orrbit",
      }),
      true,
    );
    assert.equal(
      shouldRemoveDevElectronShortcut({
        target: "C:\\Users\\me\\AppData\\Local\\Programs\\Orrbit\\Orrbit.exe",
        appUserModelId: "com.nodasys.orrbit",
      }),
      false,
    );
  });
});
