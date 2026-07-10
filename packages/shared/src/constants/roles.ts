/**
 * Workspace-level roles. Ordered from least to most privileged so we can do
 * simple hierarchy comparisons (see roleAtLeast).
 */
export const WORKSPACE_ROLES = ["member", "admin", "owner"] as const;

export type WorkspaceRoleName = (typeof WORKSPACE_ROLES)[number];

const ROLE_RANK: Record<WorkspaceRoleName, number> = {
  member: 0,
  admin: 1,
  owner: 2,
};

/** Returns true when `role` is at least as privileged as `minimum`. */
export function roleAtLeast(
  role: WorkspaceRoleName,
  minimum: WorkspaceRoleName,
): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
