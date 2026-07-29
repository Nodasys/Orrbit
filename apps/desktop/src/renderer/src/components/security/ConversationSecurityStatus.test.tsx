import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConversationSecurityStatus } from "./ConversationSecurityStatus.js";

test("current and unknown conversations never render an E2EE badge", () => {
  Object.assign(globalThis, { React });
  const current = renderToStaticMarkup(<ConversationSecurityStatus mode="SERVER_ENCRYPTED" />);
  assert.match(current, /Encrypted at rest — readable by the Orrbit server/);
  assert.doesNotMatch(current, />End-to-end encrypted</);
  assert.doesNotMatch(current, /lock/i);

  const unknown = renderToStaticMarkup(<ConversationSecurityStatus mode="future-unknown" />);
  assert.match(unknown, /Unknown security mode/);
});
