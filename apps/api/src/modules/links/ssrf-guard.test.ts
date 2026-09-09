import assert from "node:assert/strict";
import test from "node:test";
import { isPrivateIp, isPrivateIPv4, isPrivateIPv6 } from "./ssrf-guard.js";

test("blocks loopback and private IPv4 ranges", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "10.255.255.255",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "192.168.255.255",
    "169.254.169.254",
    "0.0.0.0",
    "100.64.0.1",
  ]) {
    assert.equal(isPrivateIPv4(ip), true, ip);
    assert.equal(isPrivateIp(ip), true, ip);
  }
});

test("allows public IPv4", () => {
  assert.equal(isPrivateIPv4("8.8.8.8"), false);
  assert.equal(isPrivateIp("1.1.1.1"), false);
});

test("blocks private and special IPv6", () => {
  for (const ip of ["::1", "::", "fc00::1", "fd12::1", "fe80::1", "ff02::1"]) {
    assert.equal(isPrivateIPv6(ip), true, ip);
    assert.equal(isPrivateIp(ip), true, ip);
  }
});

test("blocks IPv4-mapped private addresses", () => {
  assert.equal(isPrivateIp("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateIp("::ffff:10.0.0.1"), true);
  assert.equal(isPrivateIp("::ffff:192.168.1.1"), true);
});
