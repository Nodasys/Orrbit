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
  HTMLInputElement: { value: dom.window.HTMLInputElement, configurable: true },
  Node: { value: dom.window.Node, configurable: true },
  React: { value: React, configurable: true },
  IS_REACT_ACT_ENVIRONMENT: { value: true, configurable: true, writable: true },
});

const [{ act, render, waitFor }, userEvent, { CreateWorkspaceModal }, { useChatStore }, i18n] =
  await Promise.all([
    import("@testing-library/react"),
    import("@testing-library/user-event").then((module) => module.default),
    import("./CreateWorkspaceModal.js"),
    import("../../store/chat.js"),
    import("../../lib/i18n.js").then((module) => module.default),
  ]);

test("workspace name keeps the same focused input while the controlled modal rerenders", async () => {
  await act(() => i18n.changeLanguage("en"));
  const originalCreateWorkspace = useChatStore.getState().createWorkspace;
  let createCalls = 0;
  let finishCreation!: (value: null) => void;
  await act(() =>
    useChatStore.setState({
      createWorkspace: async () => {
        createCalls += 1;
        return new Promise((resolve) => {
          finishCreation = resolve;
        });
      },
    }),
  );
  const user = userEvent.setup({ document: dom.window.document });
  const view = render(<CreateWorkspaceModal open onClose={() => undefined} />, {
    container: document.getElementById("root")!,
  });
  const input = view.getByLabelText("Workspace name") as HTMLInputElement;

  await user.click(input);
  await user.type(input, "My workspace");
  assert.equal(document.activeElement, input);
  assert.equal(view.getByLabelText("Workspace name"), input);
  assert.equal(input.value, "My workspace");

  await user.paste(" team");
  await user.keyboard("{Backspace}");
  assert.equal(document.activeElement, input);
  assert.equal(view.getByLabelText("Workspace name"), input);
  assert.equal(input.value, "My workspace tea");

  view.rerender(<CreateWorkspaceModal open onClose={() => undefined} />);
  assert.equal(document.activeElement, input);
  assert.equal(view.getByLabelText("Workspace name"), input);
  assert.equal(input.value, "My workspace tea");

  await user.click(view.getByRole("button", { name: "Create workspace" }));
  await user.click(view.getByRole("button", { name: "Create workspace" }));
  assert.equal(createCalls, 1);
  await act(async () => {
    finishCreation(null);
    await Promise.resolve();
  });
  await waitFor(() => assert.match(view.getByRole("alert").textContent ?? "", /could not/i));
  assert.equal(view.getByLabelText("Workspace name"), input);
  assert.equal(input.value, "My workspace tea");

  await user.click(view.getByRole("button", { name: "Cancel" }));
  assert.equal(input.value, "");
  await user.click(view.getByRole("button", { name: "Create workspace" }));
  assert.equal(view.getByLabelText("Workspace name"), input);
  assert.match(view.getByRole("alert").textContent ?? "", /required/i);
  view.unmount();
  await act(() => useChatStore.setState({ createWorkspace: originalCreateWorkspace }));
});
