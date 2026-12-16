import assert from "node:assert/strict";
import { test } from "node:test";
import { clientAddress } from "./client-address.js";

test("uses the proxy's entry only when the proxy is trusted", () => {
  assert.equal(clientAddress("172.18.0.1", "203.0.113.7", true), "203.0.113.7");
  assert.equal(clientAddress("172.18.0.1", "203.0.113.7", false), "172.18.0.1");
});

test("ignores addresses a client put in the header itself", () => {
  assert.equal(clientAddress("172.18.0.1", "1.1.1.1, 203.0.113.7", true), "203.0.113.7");
  assert.equal(clientAddress("172.18.0.1", "not-an-address", true), "172.18.0.1");
  assert.equal(clientAddress("172.18.0.1", undefined, true), "172.18.0.1");
});
