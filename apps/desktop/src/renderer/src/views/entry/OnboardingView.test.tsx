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
dom.window.HTMLElement.prototype.scrollTo = () => undefined;

const [
  { act, render, waitFor },
  userEvent,
  { OnboardingView },
  { useAuthStore },
  { useStartupStore },
  { api },
  i18n,
] = await Promise.all([
  import("@testing-library/react"),
  import("@testing-library/user-event").then((module) => module.default),
  import("./OnboardingView.js"),
  import("../../store/auth.js"),
  import("../../store/startup.js"),
  import("../../lib/api.js"),
  import("../../lib/i18n.js").then((module) => module.default),
]);

test("workspace name keeps the same focused input through typing, validation, and language rerender", async () => {
  await act(() => i18n.changeLanguage("en"));
  useAuthStore.setState({
    status: "authenticated",
    user: {
      id: "user",
      email: "user@example.invalid",
      displayName: "Orrbit User",
      username: "orrbit_user",
      avatarUrl: null,
      jobTitle: null,
      phone: null,
      company: null,
      location: null,
      emailVerified: true,
      twoFactorEnabled: false,
      usernameChangeAvailableAt: null,
      accountState: "active",
      onboardingVersion: 0,
      onboardingCompletedAt: null,
      createdAt: "2026-07-31T00:00:00.000Z",
    },
  });

  const user = userEvent.setup({ document: dom.window.document });
  const view = render(<OnboardingView />, {
    container: document.getElementById("root")!,
  });
  await user.click(view.getByRole("button", { name: "Continue" }));
  await user.click(view.getByRole("button", { name: "Not now" }));

  const input = view.getByLabelText("Workspace name (optional)") as HTMLInputElement;
  await user.click(input);
  await user.type(input, "My Orrbit Workspace");
  assert.equal(document.activeElement, input);
  assert.equal(input.value, "My Orrbit Workspace");

  await user.paste(" Café");
  assert.equal(input.value, "My Orrbit Workspace Café");
  await user.keyboard("{Backspace}");
  assert.equal(input.value, "My Orrbit Workspace Caf");
  input.setSelectionRange(0, 3);
  await user.keyboard("{Delete}");
  assert.equal(input.value, "Orrbit Workspace Caf");

  await user.clear(input);
  await user.type(input, "   ");
  assert.equal(document.activeElement, input);
  assert.match(view.getByRole("alert").textContent ?? "", /leave this field empty/i);

  await user.clear(input);
  await user.type(input, "My Orrbit Workspace");
  await act(() => i18n.changeLanguage("fr"));
  await waitFor(() => assert.equal(view.getByLabelText("Nom de l’espace (facultatif)"), input));
  assert.equal(document.activeElement, input);
  assert.equal(input.value, "My Orrbit Workspace");

  const originalCreateWorkspace = api.createWorkspace;
  const originalCompleteOnboarding = api.completeOnboarding;
  const originalUpdateUser = useAuthStore.getState().updateUser;
  let workspaceCreations = 0;
  api.createWorkspace = async () => {
    workspaceCreations += 1;
    throw new Error("Skip must not create a workspace");
  };
  api.completeOnboarding = async () => ({
    ...useAuthStore.getState().user!,
    onboardingVersion: 1,
    onboardingCompletedAt: new Date().toISOString(),
  });
  await act(() =>
    useAuthStore.setState({ updateUser: async (next) => useAuthStore.setState({ user: next }) }),
  );
  try {
    await user.click(view.getByRole("button", { name: "Ignorer" }));
    await waitFor(() => assert.equal(useStartupStore.getState().route, "app"));
    assert.equal(workspaceCreations, 0);
  } finally {
    api.createWorkspace = originalCreateWorkspace;
    api.completeOnboarding = originalCompleteOnboarding;
    await act(() => useAuthStore.setState({ updateUser: originalUpdateUser }));
  }
});
