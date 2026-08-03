import type { WorkspaceRoleName } from "./roles.js";

export const WORKSPACE_PERMISSIONS = {
  MANAGE_WORKSPACE: "manage.workspace",
  MANAGE_CHANNELS: "manage.channels",
  MANAGE_MEMBERS: "manage.members",
  MANAGE_ROLES: "manage.roles",
  CREATE_INVITES: "create.invites",
  MANAGE_INVITES: "manage.invites",
  SEND_MESSAGES: "send.messages",
  VIEW_CHANNELS: "view.channels",
  DELETE_MESSAGES: "delete.messages",
  READ_MESSAGE_HISTORY: "read.message_history",
  MANAGE_MESSAGES: "manage.messages",
  UPLOAD_FILES: "upload.files",
  DOWNLOAD_FILES: "download.files",
  USE_MENTIONS: "use.mentions",
  CREATE_THREADS: "create.threads",
  VIEW_AUDIT: "view.audit",
  USE_GIFS: "use.gifs",
  UPLOAD_GIFS: "upload.gifs",
  MANAGE_GIFS: "manage.gifs",
  MANAGE_GIF_PROVIDER: "manage.gif.provider",
  VIEW_VOICE_CHANNEL: "view.voice_channel",
  CONNECT_VOICE: "connect.voice",
  SPEAK: "speak.voice",
  USE_VOICE_ACTIVITY: "use.voice_activity",
  USE_VIDEO: "use.video",
  SHARE_SCREEN: "share.screen",
  STREAM_AUDIO: "stream.audio",
  PRIORITY_SPEAKER: "priority.speaker",
  MUTE_MEMBERS: "mute.voice_members",
  DEAFEN_MEMBERS: "deafen.voice_members",
  MOVE_MEMBERS: "move.voice_members",
  DISCONNECT_MEMBERS: "disconnect.voice_members",
  MANAGE_VOICE_CHANNEL: "manage.voice_channel",
} as const;

export type WorkspacePermission =
  (typeof WORKSPACE_PERMISSIONS)[keyof typeof WORKSPACE_PERMISSIONS];

const LEGACY_PERMISSION_ALIASES: Record<string, WorkspacePermission> = {
  "members.manage": WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
  "roles.manage": WORKSPACE_PERMISSIONS.MANAGE_ROLES,
  "audit.view": WORKSPACE_PERMISSIONS.VIEW_AUDIT,
};

const ROLE_PERMISSIONS: Record<WorkspaceRoleName, ReadonlySet<WorkspacePermission>> = {
  member: new Set([
    WORKSPACE_PERMISSIONS.SEND_MESSAGES,
    WORKSPACE_PERMISSIONS.VIEW_CHANNELS,
    WORKSPACE_PERMISSIONS.USE_GIFS,
    WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
    WORKSPACE_PERMISSIONS.UPLOAD_FILES,
    WORKSPACE_PERMISSIONS.DOWNLOAD_FILES,
    WORKSPACE_PERMISSIONS.USE_MENTIONS,
    WORKSPACE_PERMISSIONS.CREATE_THREADS,
    WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL,
    WORKSPACE_PERMISSIONS.CONNECT_VOICE,
    WORKSPACE_PERMISSIONS.SPEAK,
    WORKSPACE_PERMISSIONS.USE_VOICE_ACTIVITY,
    WORKSPACE_PERMISSIONS.USE_VIDEO,
    WORKSPACE_PERMISSIONS.SHARE_SCREEN,
    WORKSPACE_PERMISSIONS.STREAM_AUDIO,
  ]),
  admin: new Set([
    WORKSPACE_PERMISSIONS.MANAGE_CHANNELS,
    WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
    WORKSPACE_PERMISSIONS.CREATE_INVITES,
    WORKSPACE_PERMISSIONS.MANAGE_INVITES,
    WORKSPACE_PERMISSIONS.SEND_MESSAGES,
    WORKSPACE_PERMISSIONS.VIEW_CHANNELS,
    WORKSPACE_PERMISSIONS.DELETE_MESSAGES,
    WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
    WORKSPACE_PERMISSIONS.MANAGE_MESSAGES,
    WORKSPACE_PERMISSIONS.UPLOAD_FILES,
    WORKSPACE_PERMISSIONS.DOWNLOAD_FILES,
    WORKSPACE_PERMISSIONS.USE_MENTIONS,
    WORKSPACE_PERMISSIONS.CREATE_THREADS,
    WORKSPACE_PERMISSIONS.VIEW_AUDIT,
    WORKSPACE_PERMISSIONS.USE_GIFS,
    WORKSPACE_PERMISSIONS.UPLOAD_GIFS,
    WORKSPACE_PERMISSIONS.MANAGE_GIFS,
    WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL,
    WORKSPACE_PERMISSIONS.CONNECT_VOICE,
    WORKSPACE_PERMISSIONS.SPEAK,
    WORKSPACE_PERMISSIONS.USE_VOICE_ACTIVITY,
    WORKSPACE_PERMISSIONS.USE_VIDEO,
    WORKSPACE_PERMISSIONS.SHARE_SCREEN,
    WORKSPACE_PERMISSIONS.STREAM_AUDIO,
    WORKSPACE_PERMISSIONS.PRIORITY_SPEAKER,
    WORKSPACE_PERMISSIONS.MUTE_MEMBERS,
    WORKSPACE_PERMISSIONS.DEAFEN_MEMBERS,
    WORKSPACE_PERMISSIONS.MOVE_MEMBERS,
    WORKSPACE_PERMISSIONS.DISCONNECT_MEMBERS,
    WORKSPACE_PERMISSIONS.MANAGE_VOICE_CHANNEL,
  ]),
  owner: new Set(Object.values(WORKSPACE_PERMISSIONS)),
};

export const ROLE_PERMISSION_LIST: Record<WorkspaceRoleName, WorkspacePermission[]> = {
  owner: [...ROLE_PERMISSIONS.owner],
  admin: [...ROLE_PERMISSIONS.admin],
  member: [...ROLE_PERMISSIONS.member],
};

function normalizePermission(permission: string): WorkspacePermission | string {
  return LEGACY_PERMISSION_ALIASES[permission] ?? permission;
}

export function roleHasPermission(role: WorkspaceRoleName, permission: string): boolean {
  const normalized = normalizePermission(permission);
  return ROLE_PERMISSIONS[role].has(normalized as WorkspacePermission);
}

export function hasWorkspacePermission(
  role: WorkspaceRoleName,
  customPermissions: unknown,
  permission: string,
): boolean {
  const normalized = normalizePermission(permission);
  if (roleHasPermission(role, normalized)) return true;
  if (
    customPermissions &&
    typeof customPermissions === "object" &&
    !Array.isArray(customPermissions) &&
    (customPermissions as Record<string, boolean>)[permission] === true
  ) {
    return true;
  }
  if (
    customPermissions &&
    typeof customPermissions === "object" &&
    !Array.isArray(customPermissions) &&
    (customPermissions as Record<string, boolean>)[normalized] === true
  ) {
    return true;
  }
  return false;
}

export function hasEffectiveWorkspacePermission(
  workspace: { role: WorkspaceRoleName; effectivePermissions?: string[] },
  permission: string,
): boolean {
  return workspace.effectivePermissions
    ? workspace.effectivePermissions.includes(normalizePermission(permission))
    : roleHasPermission(workspace.role, permission);
}
