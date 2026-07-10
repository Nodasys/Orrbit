import type { WorkspaceMemberDTO } from "../types/dto.js";

const UNKNOWN_USER = "Unknown user";

export function isValidWorkspaceMember(member: unknown): member is WorkspaceMemberDTO {
  if (!member || typeof member !== "object") return false;
  const record = member as WorkspaceMemberDTO;
  return Boolean(record.id && record.user?.id);
}

export function resolveWorkspaceMemberName(member?: WorkspaceMemberDTO | null): string {
  if (!member) return UNKNOWN_USER;

  return (
    member.workspaceDisplayName?.trim() ||
    member.user?.displayName?.trim() ||
    member.user?.username?.trim() ||
    member.user?.email ||
    UNKNOWN_USER
  );
}
