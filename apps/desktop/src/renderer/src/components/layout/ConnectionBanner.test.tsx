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

test("a connection error remains visible and actionable without raw lastError text", async () => {
  await act(() => i18n.changeLanguage("en"));
  await act(() =>
    useConnectionStore.setState({
      phase: "failed",
      lastError: "Failed to fetch",
      manualRecoveryInFlight: false,
      syncInFlight: false,
    }),
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const view = render(<ConnectionBanner />, { container });
  const alert = view.getByRole("alert");
  assert.match(alert.textContent ?? "", /Still trying to reach Orrbit/i);
  assert.doesNotMatch(alert.textContent ?? "", /Failed to fetch/i);
  assert.ok(view.getByRole("button", { name: /Try again/i }));

  await act(async () => {
    useConnectionStore.setState({ phase: "reconnecting" });
    await new Promise((resolve) => setTimeout(resolve, 750));
  });
  assert.match(view.getByRole("status").textContent ?? "", /Connection interrupted/i);
  assert.doesNotMatch(view.getByRole("status").textContent ?? "", /Failed to fetch/i);
  view.unmount();
  container.remove();
});

test("healthy connected phase does not show a connection notice", async () => {
  await act(() =>
    useConnectionStore.setState({
      phase: "connected",
      syncInFlight: true,
      lastError: null,
    }),
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  const view = render(<ConnectionBanner />, { container });
  assert.equal(view.container.querySelector("[role='alert']"), null);
  assert.equal(view.container.querySelector("[role='status']"), null);
  view.unmount();
  container.remove();
});

test("closing settings with zero workspaces returns home, not a workspace gate", async () => {
  const { useUiStore } = await import("../../store/ui.js");
  const { useChatStore } = await import("../../store/chat.js");
  useChatStore.setState({ workspaces: [] });
  useUiStore.setState({ activeView: "settings" });
  await useUiStore.getState().closeSettings();
  assert.equal(useUiStore.getState().activeView, "home");
});
