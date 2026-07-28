import i18n from "../i18n/index.js";
import type { ChannelDTO, WorkspaceDTO, WorkspaceMemberDTO } from "@orrbit/shared";
import {
  hasEffectiveWorkspacePermission,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import type { ContextMenuEntry } from "../store/contextMenu.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useDmStore } from "../store/dm.js";
import { useUiStore } from "../store/ui.js";
import { useWorkspaceSettingsStore } from "../store/workspaceSettings.js";

type ModalRequest =
  | { type: "channel-settings"; channelId: string }
  | { type: "workspace-profile" }
  | { type: "confirm-delete-workspace" }
  | { type: "confirm-delete-channel"; channelId: string }
  | { type: "confirm-remove-member"; memberId: string }
  | { type: "confirm-delete-channel-message"; messageId: string }
  | { type: "confirm-delete-dm-message"; messageId: string; forEveryone: boolean };

export type { ModalRequest };

let requestModal: ((request: ModalRequest) => void) | null = null;

export function registerModalRequestHandler(handler: (request: ModalRequest) => void): void {
  requestModal = handler;
}

export function openModal(request: ModalRequest): void {
  requestModal?.(request);
}

function t(key: string): string {
  return i18n.t(key);
}

function currentWorkspace(): WorkspaceDTO | null {
  const { workspaces, activeWorkspaceId } = useChatStore.getState();
  return workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
}

function canManageWorkspace(permission: string): boolean {
  const workspace = currentWorkspace();
  return workspace
    ? hasEffectiveWorkspacePermission(workspace, permission)
    : false;
}

function isOwner(): boolean {
  const workspace = currentWorkspace();
  return workspace?.role === "owner";
}

export function buildWorkspaceContextMenu(): ContextMenuEntry[] {
  const openWorkspaceSettings = useWorkspaceSettingsStore.getState().openWorkspaceSettings;
  const canInvite = canManageWorkspace(WORKSPACE_PERMISSIONS.CREATE_INVITES);
  const canManageMembers = canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_MEMBERS);
  const canManageRoles = canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_ROLES);
  const owner = isOwner();

  const entries: ContextMenuEntry[] = [
    {
      type: "action",
      label: t("workspaceSettings.openWorkspaceSettings"),
      onClick: () => openWorkspaceSettings("overview"),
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
      disabled: !canInvite,
      onClick: () => openWorkspaceSettings("invitations"),
    },
    {
      type: "action",
      label: t("contextMenus.manageMembers"),
      disabled: !canManageMembers,
      onClick: () => openWorkspaceSettings("members"),
    },
    {
      type: "action",
      label: t("contextMenus.rolesPermissions"),
      disabled: !canManageRoles,
      onClick: () => openWorkspaceSettings("roles"),
    },
  ];

  if (!owner) {
    entries.push(
      { type: "separator" },
      {
        type: "action",
        label: t("contextMenus.leaveWorkspace"),
        onClick: () => openWorkspaceSettings("danger"),
      },
    );
  }

  if (owner) {
    entries.push(
      { type: "separator" },
      {
        type: "action",
        label: t("contextMenus.deleteWorkspace"),
        danger: true,
        onClick: () => openModal({ type: "confirm-delete-workspace" }),
      },
    );
  }

  return entries;
}

export function buildChannelContextMenu(channel: ChannelDTO): ContextMenuEntry[] {
  const canManage = canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  const openWorkspaceSettings = useWorkspaceSettingsStore.getState().openWorkspaceSettings;

  return [
    {
      type: "action",
      label: t("contextMenus.editChannel"),
      disabled: !canManage,
      onClick: () => openModal({ type: "channel-settings", channelId: channel.id }),
    },
    {
      type: "action",
      label: t("workspaceSettings.copyChannelReference"),
      onClick: () => void navigator.clipboard.writeText(`#${channel.name}`),
    },
    {
      type: "action",
      label: t("contextMenus.copyChannelId"),
      onClick: () => void navigator.clipboard.writeText(channel.id),
    },
    ...(canManage
      ? ([
          { type: "separator" as const },
          {
            type: "action" as const,
            label: t("contextMenus.manageChannels"),
            onClick: () => openWorkspaceSettings("channels"),
          },
        ] satisfies ContextMenuEntry[])
      : []),
    ...(canManage && channel.name !== "general"
      ? ([
          { type: "separator" as const },
          {
            type: "action" as const,
            label: t("contextMenus.deleteChannel"),
            danger: true,
            onClick: () => openModal({ type: "confirm-delete-channel", channelId: channel.id }),
          },
        ] satisfies ContextMenuEntry[])
      : []),
  ];
}

/** Right-click on the Channels section header / empty area. */
export function buildChannelsSectionContextMenu(): ContextMenuEntry[] {
  const canManage = canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  const canInvite = canManageWorkspace(WORKSPACE_PERMISSIONS.CREATE_INVITES);
  const openWorkspaceSettings = useWorkspaceSettingsStore.getState().openWorkspaceSettings;

  return [
    {
      type: "action",
      label: t("contextMenus.createChannel"),
      disabled: !canManage,
      onClick: () => useUiStore.getState().setCreateChannelOpen(true),
    },
    {
      type: "action",
      label: t("contextMenus.manageChannels"),
      disabled: !canInvite,
      onClick: () => openWorkspaceSettings("channels"),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("contextMenus.inviteMembers"),
      disabled: !canManage,
      onClick: () => openWorkspaceSettings("invitations"),
    },
  ];
}

/** Right-click on the Folders section (create-folder API not shipped yet). */
export function buildFoldersSectionContextMenu(): ContextMenuEntry[] {
  const canManage = canManageWorkspace(WORKSPACE_PERMISSIONS.CREATE_INVITES);
  const openWorkspaceSettings = useWorkspaceSettingsStore.getState().openWorkspaceSettings;

  return [
    {
      type: "action",
      label: t("contextMenus.createChannel"),
      onClick: () => useUiStore.getState().setCreateChannelOpen(true),
    },
    {
      type: "action",
      label: t("contextMenus.inviteMembers"),
      disabled: !canManage,
      onClick: () => openWorkspaceSettings("invitations"),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("workspaceSettings.openWorkspaceSettings"),
      onClick: () => openWorkspaceSettings("features"),
    },
  ];
}

/** Right-click on the Conversations filters section. */
export function buildConversationsSectionContextMenu(): ContextMenuEntry[] {
  const canManage = canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_MEMBERS);
  const openWorkspaceSettings = useWorkspaceSettingsStore.getState().openWorkspaceSettings;

  return [
    {
      type: "action",
      label: t("contextMenus.inviteMembers"),
      disabled: !canManage,
      onClick: () => openWorkspaceSettings("invitations"),
    },
    {
      type: "action",
      label: t("contextMenus.manageMembers"),
      disabled: !canManage,
      onClick: () => openWorkspaceSettings("members"),
    },
    { type: "separator" },
    {
      type: "action",
      label: t("workspaceSettings.openWorkspaceSettings"),
      onClick: () => openWorkspaceSettings("overview"),
    },
  ];
}

export function buildMemberContextMenu(member: WorkspaceMemberDTO): ContextMenuEntry[] {
  const currentUserId = useAuthStore.getState().user?.id;
  const isSelf = member.user.id === currentUserId;
  const canManage =
    canManageWorkspace(WORKSPACE_PERMISSIONS.MANAGE_MEMBERS) &&
    !isSelf &&
    member.role !== "owner";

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
      onClick: () => {
        void useDmStore.getState().resolveOrCreateDirect(member.user.id);
      },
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
