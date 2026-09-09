import assert from "node:assert/strict";
import test from "node:test";
import { isTrustedRendererContext } from "./trusted-renderer.js";

test("trusted renderer accepts matching http origin and main frame", () => {
  assert.equal(
    isTrustedRendererContext({
      senderWindowId: 1,
      expectedWindowId: 1,
      senderUrl: "http://localhost:5173/app",
      expectedUrl: "http://localhost:5173/",
      isMainFrame: true,
    }),
    true,
  );
});

test("trusted renderer rejects mismatched window, frame, or origin", () => {
  assert.equal(
    isTrustedRendererContext({
      senderWindowId: 2,
      expectedWindowId: 1,
      senderUrl: "http://localhost:5173/",
      expectedUrl: "http://localhost:5173/",
      isMainFrame: true,
    }),
    false,
  );
  assert.equal(
    isTrustedRendererContext({
      senderWindowId: 1,
      expectedWindowId: 1,
      senderUrl: "http://localhost:5173/",
      expectedUrl: "http://localhost:5173/",
      isMainFrame: false,
    }),
    false,
  );
  assert.equal(
    isTrustedRendererContext({
      senderWindowId: 1,
      expectedWindowId: 1,
      senderUrl: "https://evil.example/",
      expectedUrl: "http://localhost:5173/",
      isMainFrame: true,
    }),
    false,
  );
});
