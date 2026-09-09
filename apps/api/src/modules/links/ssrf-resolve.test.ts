import assert from "node:assert/strict";
import test from "node:test";
import { isPrivateIp, resolvePublicAddresses } from "./ssrf-guard.js";

test("resolvePublicAddresses rejects private literal hosts", async () => {
  for (const host of [
    "127.0.0.1",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
  ]) {
    await assert.rejects(() => resolvePublicAddresses(host), /not allowed/i);
    assert.equal(isPrivateIp(host), true);
  }
});

test("resolvePublicAddresses rejects localhost hostname", async () => {
  await assert.rejects(() => resolvePublicAddresses("localhost"), /not allowed/i);
});

test("multiple DNS results are rejected when any address is private", async () => {
  // Literal IPv4-mapped private forms must fail closed without a network round-trip.
  await assert.rejects(() => resolvePublicAddresses("::ffff:127.0.0.1"), /not allowed/i);
  await assert.rejects(() => resolvePublicAddresses("::ffff:10.0.0.1"), /not allowed/i);
  await assert.rejects(() => resolvePublicAddresses("::ffff:192.168.1.10"), /not allowed/i);
});
