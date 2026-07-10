import type { WorkspaceMemberDTO } from "../types/dto.js";

export function resolveWorkspaceMemberName(member: WorkspaceMemberDTO): string {
  return (
    member.workspaceDisplayName?.trim() ||
    member.user.displayName?.trim() ||
    member.user.username?.trim() ||
    member.user.email
  );
}
