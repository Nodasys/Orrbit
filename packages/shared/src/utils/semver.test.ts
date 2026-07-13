import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareSemVerStrings,
  isNewerVersion,
  parseSemVer,
  satisfiesMinimum,
} from "./semver.js";

test("parseSemVer accepts optional v prefix", () => {
  assert.deepEqual(parseSemVer("v1.2.3"), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: [],
    build: [],
  });
});

test("isNewerVersion rejects equal and older versions", () => {
  assert.equal(isNewerVersion("0.1.0", "0.1.0"), false);
  assert.equal(isNewerVersion("0.0.9", "0.1.0"), false);
  assert.equal(isNewerVersion("0.1.1", "0.1.0"), true);
});

test("compareSemVerStrings handles prereleases", () => {
  assert.equal(compareSemVerStrings("1.0.0", "1.0.0-rc.1"), 1);
  assert.equal(compareSemVerStrings("1.0.0-rc.2", "1.0.0-rc.1"), 1);
});

test("satisfiesMinimum enforces minimum supported version", () => {
  assert.equal(satisfiesMinimum("0.2.0", "0.1.0"), true);
  assert.equal(satisfiesMinimum("0.0.9", "0.1.0"), false);
});

test("compareSemVerStrings returns null for invalid versions", () => {
  assert.equal(compareSemVerStrings("not-a-version", "0.1.0"), null);
});
