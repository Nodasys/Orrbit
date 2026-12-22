import type { LinkedAccountDTO, ListeningDTO } from "../schemas/connections.js";

/** Derived profile badges — not self-assignable. Official grantable badges can extend this later. */

export const PROFILE_BADGE_IDS = [
  "instance_owner",
  "workspace_owner",
  "workspace_admin",
  "bot",
  "official",
] as const;

export type ProfileBadgeId = (typeof PROFILE_BADGE_IDS)[number];

export interface ProfileBadgeDefinition {
  id: ProfileBadgeId;
  labelKey: string;
  descriptionKey: string;
  /** Whether ordinary viewers may see this badge when earned. */
  publicVisible: boolean;
}

export const PROFILE_BADGES: Record<ProfileBadgeId, ProfileBadgeDefinition> = {
  instance_owner: {
    id: "instance_owner",
    labelKey: "profile.badges.instanceOwner",
    descriptionKey: "profile.badges.instanceOwnerDesc",
    publicVisible: true,
  },
  workspace_owner: {
    id: "workspace_owner",
    labelKey: "profile.badges.workspaceOwner",
    descriptionKey: "profile.badges.workspaceOwnerDesc",
    publicVisible: true,
  },
  workspace_admin: {
    id: "workspace_admin",
    labelKey: "profile.badges.workspaceAdmin",
    descriptionKey: "profile.badges.workspaceAdminDesc",
    publicVisible: true,
  },
  bot: {
    id: "bot",
    labelKey: "profile.badges.bot",
    descriptionKey: "profile.badges.botDesc",
    publicVisible: true,
  },
  official: {
    id: "official",
    labelKey: "profile.badges.official",
    descriptionKey: "profile.badges.officialDesc",
    publicVisible: true,
  },
};

export type ProfileRelationshipState =
  | "self"
  | "none"
  | "contact"
  | "incoming_request"
  | "outgoing_request"
  | "blocked_by_me"
  | "blocked_me"
  | "messaging_restricted";

export type ProfileAvailableAction =
  | "SEND_MESSAGE"
  | "OPEN_CONVERSATION"
  | "ADD_CONTACT"
  | "ACCEPT_CONTACT"
  | "DECLINE_CONTACT"
  | "CANCEL_CONTACT"
  | "REMOVE_CONTACT"
  | "BLOCK"
  | "UNBLOCK"
  | "REPORT"
  | "EDIT_PROFILE"
  | "SET_NICKNAME"
  | "SET_NOTE"
  | "VIEW_FULL_PROFILE"
  | "COPY_USERNAME"
  | "COPY_USER_ID";

export type ProfileBannerKind = "none" | "image" | "color" | "gradient";

export interface ProfileBannerDTO {
  kind: ProfileBannerKind;
  /** Image URL, CSS color, or gradient id. */
  value: string | null;
}

export interface ProfileCustomStatusDTO {
  emoji: string | null;
  text: string;
  expiresAt: string | null;
}

export interface ProfileRoleChipDTO {
  id: string;
  name: string;
  color: string | null;
  description: string | null;
  kind: "builtin" | "custom";
}

export interface ProfileBadgeDTO {
  id: ProfileBadgeId;
  labelKey: string;
}

export interface ProfileMutualWorkspaceDTO {
  id: string;
  name: string;
  iconUrl: string | null;
  roleSummary: string | null;
}

export interface CompactProfileDTO {
  id: string;
  username: string | null;
  displayName: string;
  /** Workspace nickname when viewing in a workspace context. */
  workspaceDisplayName: string | null;
  /** Private nickname assigned by the viewer (only for that viewer). */
  personalNickname: string | null;
  avatarUrl: string | null;
  banner: ProfileBannerDTO;
  presence: string | null;
  customStatus: ProfileCustomStatusDTO | null;
  biographyPreview: string | null;
  badges: ProfileBadgeDTO[];
  roles: ProfileRoleChipDTO[];
  mutualWorkspaceCount: number;
  relationship: ProfileRelationshipState;
  availableActions: ProfileAvailableAction[];
  /** Only present for self or when privacy allows — never for strangers by default. */
  email: string | null;
  joinedWorkspaceAt: string | null;
  accountType: "user" | "bot" | "system";
  isSelf: boolean;
  messagingUnavailableReason: string | null;
  /** Accounts on other services the person chose to show. */
  linkedAccounts: LinkedAccountDTO[];
  /** What is playing on their computer, when they share it and may be seen by the viewer. */
  listening: ListeningDTO | null;
}

export interface FullProfileDTO extends CompactProfileDTO {
  biography: string | null;
  websiteUrl: string | null;
  socialLinks: string[];
  location: string | null;
  timeZone: string | null;
  mutualWorkspaces: ProfileMutualWorkspaceDTO[];
  /** Private note authored by the viewer — never returned for other owners. */
  privateNote: string | null;
  jobTitle: string | null;
  company: string | null;
  memberSinceOrrbit: string | null;
  lastActiveAt: string | null;
}

/** Encode / decode banner stored in `profileBannerUrl`. */
export function encodeProfileBanner(banner: ProfileBannerDTO): string | null {
  if (banner.kind === "none" || !banner.value) return null;
  if (banner.kind === "image") return banner.value;
  if (banner.kind === "color") return `orrbit:color:${banner.value}`;
  if (banner.kind === "gradient") return `orrbit:gradient:${banner.value}`;
  return null;
}

export function decodeProfileBanner(raw: string | null | undefined): ProfileBannerDTO {
  if (!raw) return { kind: "none", value: null };
  if (raw.startsWith("orrbit:color:")) {
    return { kind: "color", value: raw.slice("orrbit:color:".length) };
  }
  if (raw.startsWith("orrbit:gradient:")) {
    return { kind: "gradient", value: raw.slice("orrbit:gradient:".length) };
  }
  return { kind: "image", value: raw };
}

export const PROFILE_GRADIENTS = [
  { id: "midnight", labelKey: "profile.gradients.midnight" },
  { id: "ocean", labelKey: "profile.gradients.ocean" },
  { id: "forest", labelKey: "profile.gradients.forest" },
  { id: "ember", labelKey: "profile.gradients.ember" },
  { id: "slate", labelKey: "profile.gradients.slate" },
] as const;
