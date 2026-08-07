import type { CompactProfileDTO, FullProfileDTO } from "@orrbit/shared";

export function profileDisplayName(profile: {
  personalNickname: string | null;
  workspaceDisplayName: string | null;
  displayName: string;
}): string {
  return profile.personalNickname || profile.workspaceDisplayName || profile.displayName;
}

export function profileHasMessaging(profile: CompactProfileDTO): boolean {
  return (
    profile.availableActions.includes("SEND_MESSAGE") ||
    profile.availableActions.includes("OPEN_CONVERSATION")
  );
}

export function profileAboutLines(profile: FullProfileDTO): Array<{ key: string; value: string }> {
  const lines: Array<{ key: string; value: string }> = [];
  if (profile.jobTitle?.trim()) lines.push({ key: "jobTitle", value: profile.jobTitle.trim() });
  if (profile.company?.trim()) lines.push({ key: "company", value: profile.company.trim() });
  if (profile.location?.trim()) lines.push({ key: "location", value: profile.location.trim() });
  if (profile.timeZone?.trim()) lines.push({ key: "timeZone", value: profile.timeZone.trim() });
  return lines;
}
