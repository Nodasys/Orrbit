import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activePublicHostname,
  activePublicPort,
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
