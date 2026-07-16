import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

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
});
