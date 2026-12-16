import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activePublicHostname,
  activePublicPort,
  choosePinnedAddress,
  hostResolverRule,
  rendererDevUrl,
} from "./network-address.js";

const remote = {
  activeInstanceId: "https://vmi3475237.contaboserver.net",
  instances: [
    {
      id: "https://vmi3475237.contaboserver.net",
      baseUrl: "https://vmi3475237.contaboserver.net",
    },
  ],
};

describe("renderer dev origin", () => {
  it("loads the IPv4 dev server under localhost so the API accepts the page", () => {
    assert.equal(rendererDevUrl("http://127.0.0.1:5173/"), "http://localhost:5173/");
    assert.equal(rendererDevUrl("http://[::1]:5173/"), "http://localhost:5173/");
    assert.equal(rendererDevUrl("http://localhost:5173/"), "http://localhost:5173/");
  });
});

describe("public instance pin", () => {
  it("pins only a public hostname to an IPv4 address", () => {
    assert.equal(activePublicHostname(remote), "vmi3475237.contaboserver.net");
    assert.equal(activePublicPort(remote), 443);
    assert.equal(
      hostResolverRule("vmi3475237.contaboserver.net", "169.58.98.11"),
      "MAP vmi3475237.contaboserver.net 169.58.98.11",
    );
    assert.equal(
      activePublicHostname({
        activeInstanceId: "local",
        instances: [{ id: "local", baseUrl: "http://127.0.0.1:4000" }],
      }),
      null,
    );
    assert.equal(hostResolverRule("evil.com, MAP other.com", "169.58.98.11"), null);
    assert.equal(hostResolverRule("chat.example.com", "not-an-ip"), null);
  });
});

describe("address choice", () => {
  const host = "chat.example.com";
  const known = { hostname: host, address: "203.0.113.7" };

  it("uses the address that answers, else the one that worked last time", () => {
    const up = { resolved: "203.0.113.9", connected: true };
    assert.equal(choosePinnedAddress(host, up, known), "203.0.113.9");
    const noNetwork = { resolved: null, connected: false };
    assert.equal(choosePinnedAddress(host, noNetwork, known), "203.0.113.7");
    assert.equal(choosePinnedAddress(host, noNetwork, null), null);
  });

  it("does not stick to an old address once the server has moved", () => {
    const moved = { resolved: "203.0.113.9", connected: false };
    assert.equal(choosePinnedAddress(host, moved, known), null);
    const slow = { resolved: "203.0.113.7", connected: false };
    assert.equal(choosePinnedAddress(host, slow, known), "203.0.113.7");
  });

  it("ignores an address kept for another server or damaged on disk", () => {
    const noNetwork = { resolved: null, connected: false };
    assert.equal(choosePinnedAddress("other.example.com", noNetwork, known), null);
    assert.equal(
      choosePinnedAddress(host, noNetwork, { hostname: host, address: "x, MAP * 1.2.3.4" }),
      null,
    );
  });
});
