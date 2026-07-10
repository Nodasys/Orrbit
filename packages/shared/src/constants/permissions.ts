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
  VIEW_AUDIT: "view.audit",
  USE_GIFS: "use.gifs",
  UPLOAD_GIFS: "upload.gifs",
  MANAGE_GIFS: "manage.gifs",
  MANAGE_GIF_PROVIDER: "manage.gif.provider",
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
  ]),
  admin: new Set([
    WORKSPACE_PERMISSIONS.MANAGE_CHANNELS,
    WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
    WORKSPACE_PERMISSIONS.CREATE_INVITES,
    WORKSPACE_PERMISSIONS.MANAGE_INVITES,
    WORKSPACE_PERMISSIONS.SEND_MESSAGES,
    WORKSPACE_PERMISSIONS.VIEW_CHANNELS,
    WORKSPACE_PERMISSIONS.DELETE_MESSAGES,
    WORKSPACE_PERMISSIONS.VIEW_AUDIT,
    WORKSPACE_PERMISSIONS.USE_GIFS,
    WORKSPACE_PERMISSIONS.UPLOAD_GIFS,
    WORKSPACE_PERMISSIONS.MANAGE_GIFS,
  ]),
  owner: new Set(Object.values(WORKSPACE_PERMISSIONS)),
};

export const ROLE_PERMISSION_LIST: Record<
  WorkspaceRoleName,
  WorkspacePermission[]
> = {
  owner: [...ROLE_PERMISSIONS.owner],
  admin: [...ROLE_PERMISSIONS.admin],
  member: [...ROLE_PERMISSIONS.member],
};

function normalizePermission(permission: string): WorkspacePermission | string {
  return LEGACY_PERMISSION_ALIASES[permission] ?? permission;
}

export function roleHasPermission(
  role: WorkspaceRoleName,
  permission: string,
): boolean {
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
