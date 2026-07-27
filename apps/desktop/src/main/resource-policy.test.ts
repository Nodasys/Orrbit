import assert from "node:assert/strict";
import test from "node:test";
import { deriveResourcePolicy, type ResourcePolicyInput } from "./resource-policy.js";

const active: ResourcePolicyInput = {
  activity: "active",
  onBattery: false,
  energySaver: false,
  screenLocked: false,
  limitedNetwork: false,
  offline: false,
  safeMode: false,
  adaptive: true,
  reduceData: true,
  pauseBackgroundAnimation: true,
  reduceAnimationOnBattery: true,
};

test("background and limited policies preserve messaging while reducing optional work", () => {
  const background = deriveResourcePolicy({ ...active, activity: "hidden" });
  assert.equal(background.allowAnimations, false);
  assert.equal(background.allowMediaPreload, false);
  assert.equal(background.essentialMessaging, true);

  const limited = deriveResourcePolicy({ ...active, limitedNetwork: true });
  assert.equal(limited.allowAutomaticDownloads, false);
  assert.equal(limited.allowUpdateDownload, false);
  assert.equal(limited.essentialMessaging, true);
});

test("battery, offline, and safe mode restrict optional work", () => {
  for (const input of [
    { onBattery: true, energySaver: true },
    { offline: true },
    { safeMode: true },
  ]) {
    const policy = deriveResourcePolicy({ ...active, ...input });
    assert.equal(policy.allowMediaPreload, false);
    assert.equal(policy.essentialMessaging, true);
  }
});
