import assert from "node:assert/strict";
import { test } from "node:test";
import { trustedPackageUrl } from "./desktop-updates-trust.js";

test("packaged Windows updates require HTTPS, trusted origin, and an exe", () => {
  const base = {
    feed: "https://updates.orrbit.test/feed.json",
    packaged: true,
    platform: "win32" as const,
  };
  assert.equal(
    trustedPackageUrl({ ...base, raw: "https://updates.orrbit.test/Orrbit.exe" }),
    "https://updates.orrbit.test/Orrbit.exe",
  );
  assert.equal(trustedPackageUrl({ ...base, raw: "http://updates.orrbit.test/Orrbit.exe" }), null);
  assert.equal(trustedPackageUrl({ ...base, raw: "https://evil.test/Orrbit.exe" }), null);
  assert.equal(trustedPackageUrl({ ...base, raw: "https://updates.orrbit.test/Orrbit.zip" }), null);
});
