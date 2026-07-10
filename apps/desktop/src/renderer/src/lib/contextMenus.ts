import i18n from "../i18n/index.js";
import type { ChannelDTO, WorkspaceDTO, WorkspaceMemberDTO } from "@orrbit/shared";
import { roleAtLeast } from "@orrbit/shared";
import type { ContextMenuEntry } from "../store/contextMenu.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useUiStore } from "../store/ui.js";

type ModalRequest =
  | { type: "workspace-settings" }
  | { type: "channel-settings"; channelId: string }
  | { type: "workspace-profile" }
  | { type: "confirm-delete-workspace" }
  | { type: "confirm-delete-channel"; channelId: string }
  | { type: "confirm-remove-member"; memberId: string };

let requestModal: ((request: ModalRequest) => void) | null = null;

export function registerModalRequestHandler(handler: (request: ModalRequest) => void): void {
  requestModal = handler;
}

function openModal(request: ModalRequest): void {
  requestModal?.(request);
}

function t(key: string): string {
  return i18n.t(key);
}

function currentWorkspace(): WorkspaceDTO | null {
  const { workspaces, activeWorkspaceId } = useChatStore.getState();
  return workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
}

function canManageWorkspace(): boolean {
  const workspace = currentWorkspace();
  return workspace ? roleAtLeast(workspace.role, "admin") : false;
}

function isOwner(): boolean {
  const workspace = currentWorkspace();
  return workspace?.role === "owner";
}

export function buildWorkspaceContextMenu(): ContextMenuEntry[] {
  return [
    {
      type: "action",
      label: t("contextMenus.editWorkspace"),
      disabled: !canManageWorkspace(),
      onClick: () => openModal({ type: "workspace-settings" }),
    },
    {
      type: "action",
      label: t("contextMenus.workspaceSettings"),
      onClick: () => useUiStore.getState().openSettings("workspace.general"),
    },
    {
      type: "action",
      label: t("contextMenus.createChannel"),
      onClick: () => useUiStore.getState().setCreateChannelOpen(true),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.inviteMembers"),
      disabled: true,
      onClick: () => undefined,
    },
    {
      type: "action",
      label: t("contextMenus.manageMembers"),
      disabled: !canManageWorkspace(),
      onClick: () => useUiStore.getState().openSettings("workspace.members"),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.leaveWorkspace"),
      disabled: isOwner(),
      onClick: () => undefined,
    },
    {
      type: "action",
      label: t("contextMenus.deleteWorkspace"),
      danger: true,
      disabled: !isOwner(),
      onClick: () => openModal({ type: "confirm-delete-workspace" }),
    },
  ];
}

export function buildChannelContextMenu(channel: ChannelDTO): ContextMenuEntry[] {
  const canManage = canManageWorkspace();

  return [
    {
      type: "action",
      label: t("contextMenus.editChannel"),
      disabled: !canManage,
      onClick: () => openModal({ type: "channel-settings", channelId: channel.id }),
    },
    {
      type: "action",
      label: t("contextMenus.copyChannelId"),
      onClick: () => void navigator.clipboard.writeText(channel.id),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.muteChannel"),
      disabled: true,
      onClick: () => undefined,
    },
    {
      type: "action",
      label: t("contextMenus.markAsRead"),
      disabled: true,
      onClick: () => undefined,
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.deleteChannel"),
      danger: true,
      disabled: !canManage || channel.name === "general",
      onClick: () => openModal({ type: "confirm-delete-channel", channelId: channel.id }),
    },
  ];
}

export function buildMemberContextMenu(member: WorkspaceMemberDTO): ContextMenuEntry[] {
  const currentUserId = useAuthStore.getState().user?.id;
  const isSelf = member.user.id === currentUserId;
  const canManage = canManageWorkspace() && !isSelf && member.role !== "owner";

  if (isSelf) {
    return buildPersonalContextMenu();
  }

  return [
    {
      type: "action",
      label: t("contextMenus.viewProfile"),
      onClick: () => useUiStore.getState().openSettings("account.myAccount"),
    },
    {
      type: "action",
      label: t("contextMenus.sendMessage"),
      disabled: true,
      onClick: () => undefined,
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.copyUsername"),
      disabled: !member.user.username,
      onClick: () => {
        if (member.user.username) void navigator.clipboard.writeText(member.user.username);
      },
    },
    {
      type: "action",
      label: t("contextMenus.copyUserId"),
      onClick: () => void navigator.clipboard.writeText(member.user.id),
    },
    ...(canManage
      ? ([
          { type: "separator" as const },
          {
            type: "action" as const,
            label: t("contextMenus.removeFromWorkspace"),
            danger: true,
            onClick: () => openModal({ type: "confirm-remove-member", memberId: member.id }),
          },
        ] satisfies ContextMenuEntry[])
      : []),
  ];
}

export function buildPersonalContextMenu(): ContextMenuEntry[] {
  return [
    {
      type: "action",
      label: t("presence.setStatus"),
      onClick: () => useUiStore.getState().setUserMenuOpen(true),
    },
    {
      type: "action",
      label: t("contextMenus.editWorkspaceProfile"),
      onClick: () => openModal({ type: "workspace-profile" }),
    },
    {
      type: "action",
      label: t("contextMenus.userSettings"),
      onClick: () => useUiStore.getState().openSettings(),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("userMenu.logout"),
      danger: true,
      onClick: () => void useAuthStore.getState().logout(),
    },
  ];
}

export type { ModalRequest };
