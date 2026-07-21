import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isNewerVersion } from "./desktop-updates-version.js";

describe("desktop update version compare", () => {
  test("detects newer versions", () => {
    assert.equal(isNewerVersion("0.2.0", "0.1.0"), true);
    assert.equal(isNewerVersion("1.0.0", "0.9.9"), true);
    assert.equal(isNewerVersion("v1.2.3", "1.2.2"), true);
  });

  test("rejects equal or older versions", () => {
    assert.equal(isNewerVersion("0.1.0", "0.1.0"), false);
    assert.equal(isNewerVersion("0.1.0", "0.2.0"), false);
  });
});
