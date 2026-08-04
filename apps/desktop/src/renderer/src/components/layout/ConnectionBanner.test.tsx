import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import React from "react";

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: "https://orrbit.test/",
});
Object.defineProperties(globalThis, {
  window: { value: dom.window, configurable: true },
  document: { value: dom.window.document, configurable: true },
  navigator: { value: dom.window.navigator, configurable: true },
  HTMLElement: { value: dom.window.HTMLElement, configurable: true },
  Node: { value: dom.window.Node, configurable: true },
  React: { value: React, configurable: true },
  IS_REACT_ACT_ENVIRONMENT: { value: true, configurable: true, writable: true },
});

const [{ act, render }, { ConnectionBanner }, { useConnectionStore }, i18n] = await Promise.all([
  import("@testing-library/react"),
  import("./ConnectionBanner.js"),
  import("../../store/connection.js"),
  import("../../lib/i18n.js").then((module) => module.default),
]);

test("a connection error remains visible and actionable while retrying", async () => {
  await act(() => i18n.changeLanguage("en"));
  await act(() =>
    useConnectionStore.setState({
      phase: "failed",
      lastError: "API unreachable",
      manualRecoveryInFlight: false,
    }),
  );
  const view = render(<ConnectionBanner />, {
    container: document.getElementById("root")!,
  });
  assert.match(view.getByRole("alert").textContent ?? "", /API unreachable/);
  assert.ok(view.getByRole("button", { name: "Retry now" }));

  await act(() => useConnectionStore.setState({ phase: "reconnecting" }));
  assert.match(view.getByRole("status").textContent ?? "", /API unreachable/);
  assert.ok(view.getByRole("button", { name: "Retry now" }));
  view.unmount();
});
