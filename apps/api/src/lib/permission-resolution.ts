import {
  hasWorkspacePermission,
  type WorkspaceRoleName,
} from "@orrbit/shared";

export function permissionValue(
  document: unknown,
  permission: string,
): boolean | undefined {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    return undefined;
  }
  const value = (document as Record<string, unknown>)[permission];
  return typeof value === "boolean" ? value : undefined;
}

export function resolvePermissionDocuments(
  role: WorkspaceRoleName,
  customRolePermissions: unknown,
  memberOverrides: unknown,
  permission: string,
): boolean {
  if (role === "owner") return true;
  const member = permissionValue(memberOverrides, permission);
  if (member !== undefined) return member;
  const custom = permissionValue(customRolePermissions, permission);
  if (custom !== undefined) return custom;
  return hasWorkspacePermission(role, null, permission);
}
