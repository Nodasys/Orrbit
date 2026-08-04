import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_PERMISSIONS, type WorkspaceDTO, type WorkspaceInviteDTO } from "@orrbit/shared";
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

const [
  { act, render, waitFor },
  userEvent,
  { InvitationsSection },
  { api },
  { useChatStore },
  { useToastStore },
  i18n,
] = await Promise.all([
  import("@testing-library/react"),
  import("@testing-library/user-event").then((module) => module.default),
  import("./InvitationsSection.js"),
  import("../../lib/api.js"),
  import("../../store/chat.js"),
  import("../../store/toast.js"),
  import("../../lib/i18n.js").then((module) => module.default),
]);

const workspace: WorkspaceDTO = {
  id: "workspace-a",
  name: "Workspace A",
  slug: "workspace-a",
  description: null,
  iconUrl: null,
  visibility: "private",
  conversationsEnabled: true,
  foldersEnabled: true,
  ownerId: "owner",
  lifecycleState: "active",
  role: "admin",
  effectivePermissions: [
    WORKSPACE_PERMISSIONS.CREATE_INVITES,
    WORKSPACE_PERMISSIONS.MANAGE_INVITES,
  ],
  createdAt: "2026-08-04T00:00:00.000Z",
  updatedAt: "2026-08-04T00:00:00.000Z",
};

function invite(
  id: string,
  displayName: string,
  expiresAt: string | null = null,
): WorkspaceInviteDTO {
  return {
    id,
    workspaceId: workspace.id,
    code: `code-${id}`,
    createdBy: { id: `user-${id}`, displayName },
    expiresAt,
    maxUses: null,
    usesCount: 0,
    revokedAt: null,
    createdAt: "2026-08-04T00:00:00.000Z",
  };
}

function renderInvitations() {
  const container = document.createElement("div");
  document.body.append(container);
  const view = render(<InvitationsSection />, { container });
  return {
    view,
    dispose() {
      view.unmount();
      container.remove();
    },
  };
}

test("invitation loading settles after one request and exposes a working retry", async () => {
  await act(() => i18n.changeLanguage("en"));
  await act(() => {
    useChatStore.setState({ activeWorkspaceId: workspace.id, workspaces: [workspace] });
  });
  const originalList = api.listWorkspaceInvites;
  let calls = 0;
  api.listWorkspaceInvites = async () => {
    calls += 1;
    if (calls === 1) throw new Error("Invite load failed");
    return [];
  };

  const user = userEvent.setup({ document: dom.window.document });
  const { view, dispose } = renderInvitations();
  try {
    await waitFor(() => assert.match(view.getByRole("alert").textContent ?? "", /failed/i));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(calls, 1);

    await user.click(view.getByRole("button", { name: "Retry" }));
    await waitFor(() => assert.match(view.getByText("No results").textContent ?? "", /results/i));
    assert.equal(calls, 2);
  } finally {
    api.listWorkspaceInvites = originalList;
    dispose();
  }
});

test("a stale invitation response cannot replace newer workspace data", async () => {
  await act(() => {
    useChatStore.setState({ activeWorkspaceId: workspace.id, workspaces: [workspace] });
  });
  const originalList = api.listWorkspaceInvites;
  let calls = 0;
  let resolveFirst!: (value: WorkspaceInviteDTO[]) => void;
  let resolveSecond!: (value: WorkspaceInviteDTO[]) => void;
  api.listWorkspaceInvites = () => {
    calls += 1;
    return new Promise((resolve) => {
      if (calls === 1) resolveFirst = resolve;
      else resolveSecond = resolve;
    });
  };

  const { view, dispose } = renderInvitations();
  try {
    await waitFor(() => assert.equal(calls, 1));
    await act(() => window.dispatchEvent(new dom.window.Event("focus")));
    await waitFor(() => assert.equal(calls, 2));
    await act(async () => {
      resolveSecond([invite("new", "New response")]);
      await Promise.resolve();
    });
    await waitFor(() => assert.ok(view.getByText("New response")));
    await act(async () => {
      resolveFirst([invite("old", "Stale response")]);
      await Promise.resolve();
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(view.queryByText("Stale response"), null);
    assert.ok(view.getByText("New response"));
  } finally {
    api.listWorkspaceInvites = originalList;
    dispose();
  }
});

test("the invitation list refreshes when its next item expires", async () => {
  await act(() => {
    useChatStore.setState({ activeWorkspaceId: workspace.id, workspaces: [workspace] });
  });
  const originalList = api.listWorkspaceInvites;
  let calls = 0;
  api.listWorkspaceInvites = async () => {
    calls += 1;
    return calls === 1
      ? [invite("soon", "Expiring invite", new Date(Date.now() + 1_000).toISOString())]
      : [];
  };

  const { view, dispose } = renderInvitations();
  try {
    await waitFor(() => assert.ok(view.getByText("Expiring invite")));
    await waitFor(() => assert.ok(view.getByText("No results")), { timeout: 3_000 });
    assert.equal(calls, 2);
  } finally {
    api.listWorkspaceInvites = originalList;
    dispose();
  }
});

test("invitation creation settles, blocks duplicate submission, copies, and revokes", async () => {
  await act(() => {
    useChatStore.setState({ activeWorkspaceId: workspace.id, workspaces: [workspace] });
    useToastStore.setState({ toasts: [] });
  });
  const originalList = api.listWorkspaceInvites;
  const originalCreate = api.createWorkspaceInvite;
  const originalRevoke = api.revokeWorkspaceInvite;
  let createCalls = 0;
  let finishCreate!: (value: WorkspaceInviteDTO) => void;
  api.listWorkspaceInvites = async () => [];
  api.createWorkspaceInvite = async () => {
    createCalls += 1;
    return new Promise((resolve) => {
      finishCreate = resolve;
    });
  };
  api.revokeWorkspaceInvite = async () => undefined;

  const user = userEvent.setup({ document: dom.window.document });
  const { view, dispose } = renderInvitations();
  try {
    await waitFor(() => assert.ok(view.getByText("No results")));
    const createButton = view.getByRole("button", { name: "Create invite" });
    await user.click(createButton);
    await user.click(createButton);
    assert.equal(createCalls, 1);
    await act(async () => {
      finishCreate(invite("created", "Invite creator"));
      await Promise.resolve();
    });
    await waitFor(() => assert.ok(view.getByText("Invite creator")));
    assert.equal(createButton.hasAttribute("disabled"), false);

    await user.click(view.getByRole("button", { name: "Copy invite link" }));
    assert.equal(useToastStore.getState().toasts.at(-1)?.tone, "success");
    await user.click(view.getByRole("button", { name: "Revoke invite" }));
    await waitFor(() => assert.equal(view.queryByText("Invite creator"), null));

    api.createWorkspaceInvite = async () => {
      throw new Error("Create failed");
    };
    await user.click(createButton);
    await waitFor(() => assert.match(view.getByRole("alert").textContent ?? "", /Create failed/));
    assert.equal(createButton.hasAttribute("disabled"), false);
  } finally {
    api.listWorkspaceInvites = originalList;
    api.createWorkspaceInvite = originalCreate;
    api.revokeWorkspaceInvite = originalRevoke;
    dispose();
  }
});
