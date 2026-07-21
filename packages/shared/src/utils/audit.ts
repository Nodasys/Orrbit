export interface AuditFormatInput {
  action: string;
  actorName: string;
  metadata?: Record<string, unknown>;
  targetType?: string | null;
}

export interface FormattedAuditEvent {
  titleKey: string;
  descriptionKey: string;
  descriptionParams: Record<string, string>;
  category: "workspace" | "channel" | "member" | "invite" | "role" | "other";
}

const ACTION_MAP: Record<
  string,
  Pick<FormattedAuditEvent, "titleKey" | "descriptionKey" | "category">
> = {
  "workspace.created": {
    titleKey: "audit.workspaceCreated",
    descriptionKey: "audit.workspaceCreatedDesc",
    category: "workspace",
  },
  "workspace.updated": {
    titleKey: "audit.workspaceUpdated",
    descriptionKey: "audit.workspaceUpdatedDesc",
    category: "workspace",
  },
  "workspace.deleted": {
    titleKey: "audit.workspaceDeleted",
    descriptionKey: "audit.workspaceDeletedDesc",
    category: "workspace",
  },
  "workspace.features_updated": {
    titleKey: "audit.workspaceFeaturesUpdated",
    descriptionKey: "audit.workspaceFeaturesUpdatedDesc",
    category: "workspace",
  },
  "workspace.icon_changed": {
    titleKey: "audit.workspaceIconChanged",
    descriptionKey: "audit.workspaceIconChangedDesc",
    category: "workspace",
  },
  "workspace.icon_removed": {
    titleKey: "audit.workspaceIconRemoved",
    descriptionKey: "audit.workspaceIconRemovedDesc",
    category: "workspace",
  },
  "invite.created": {
    titleKey: "audit.inviteCreated",
    descriptionKey: "audit.inviteCreatedDesc",
    category: "invite",
  },
  "invite.revoked": {
    titleKey: "audit.inviteRevoked",
    descriptionKey: "audit.inviteRevokedDesc",
    category: "invite",
  },
  "workspace.member_added": {
    titleKey: "audit.memberJoined",
    descriptionKey: "audit.memberJoinedDesc",
    category: "member",
  },
  "workspace.member_removed": {
    titleKey: "audit.memberRemoved",
    descriptionKey: "audit.memberRemovedDesc",
    category: "member",
  },
  "workspace.member_left": {
    titleKey: "audit.memberLeft",
    descriptionKey: "audit.memberLeftDesc",
    category: "member",
  },
  "workspace.member_updated": {
    titleKey: "audit.memberUpdated",
    descriptionKey: "audit.memberUpdatedDesc",
    category: "member",
  },
  "workspace.role_created": {
    titleKey: "audit.roleCreated",
    descriptionKey: "audit.roleCreatedDesc",
    category: "role",
  },
  "workspace.role_updated": {
    titleKey: "audit.roleUpdated",
    descriptionKey: "audit.roleUpdatedDesc",
    category: "role",
  },
  "workspace.role_deleted": {
    titleKey: "audit.roleDeleted",
    descriptionKey: "audit.roleDeletedDesc",
    category: "role",
  },
  "account.created": {
    titleKey: "audit.accountCreated",
    descriptionKey: "audit.accountCreatedDesc",
    category: "other",
  },
  "account.profile_updated": {
    titleKey: "audit.profileUpdated",
    descriptionKey: "audit.profileUpdatedDesc",
    category: "other",
  },
  "account.avatar_updated": {
    titleKey: "audit.avatarUpdated",
    descriptionKey: "audit.avatarUpdatedDesc",
    category: "other",
  },
  "account.avatar_removed": {
    titleKey: "audit.avatarRemoved",
    descriptionKey: "audit.avatarRemovedDesc",
    category: "other",
  },
  "account.username_changed": {
    titleKey: "audit.usernameChanged",
    descriptionKey: "audit.usernameChangedDesc",
    category: "other",
  },
  "account.email_verified": {
    titleKey: "audit.emailVerified",
    descriptionKey: "audit.emailVerifiedDesc",
    category: "other",
  },
  "account.email_changed": {
    titleKey: "audit.emailChanged",
    descriptionKey: "audit.emailChangedDesc",
    category: "other",
  },
  "account.email_change_requested": {
    titleKey: "audit.emailChangeRequested",
    descriptionKey: "audit.emailChangeRequestedDesc",
    category: "other",
  },
  "account.disabled": {
    titleKey: "audit.accountDisabled",
    descriptionKey: "audit.accountDisabledDesc",
    category: "other",
  },
  "account.deleted": {
    titleKey: "audit.accountDeleted",
    descriptionKey: "audit.accountDeletedDesc",
    category: "other",
  },
  "security.password_changed": {
    titleKey: "audit.passwordChanged",
    descriptionKey: "audit.passwordChangedDesc",
    category: "other",
  },
  "security.session_updated": {
    titleKey: "audit.sessionUpdated",
    descriptionKey: "audit.sessionUpdatedDesc",
    category: "other",
  },
  "security.session_revoked": {
    titleKey: "audit.sessionRevoked",
    descriptionKey: "audit.sessionRevokedDesc",
    category: "other",
  },
  "security.other_sessions_revoked": {
    titleKey: "audit.otherSessionsRevoked",
    descriptionKey: "audit.otherSessionsRevokedDesc",
    category: "other",
  },
  "security.2fa_enabled": {
    titleKey: "audit.twoFactorEnabled",
    descriptionKey: "audit.twoFactorEnabledDesc",
    category: "other",
  },
  "security.2fa_disabled": {
    titleKey: "audit.twoFactorDisabled",
    descriptionKey: "audit.twoFactorDisabledDesc",
    category: "other",
  },
  "security.2fa_setup_started": {
    titleKey: "audit.twoFactorSetupStarted",
    descriptionKey: "audit.twoFactorSetupStartedDesc",
    category: "other",
  },
  "security.2fa_recovery_codes_regenerated": {
    titleKey: "audit.twoFactorRecoveryCodesRegenerated",
    descriptionKey: "audit.twoFactorRecoveryCodesRegeneratedDesc",
    category: "other",
  },
};

function safeName(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function formatAuditEvent(input: AuditFormatInput): FormattedAuditEvent {
  const mapped = ACTION_MAP[input.action];
  const actorName = input.actorName || "Someone";
  const metadata = input.metadata ?? {};
  const channelName = safeName(metadata.channelName) ?? safeName(metadata.name);
  const roleName = safeName(metadata.roleName) ?? safeName(metadata.role);
  const memberName = safeName(metadata.memberName) ?? safeName(metadata.displayName);

  const descriptionParams: Record<string, string> = { actor: actorName };
  if (channelName) {
    descriptionParams.channel = channelName.startsWith("#")
      ? channelName
      : `#${channelName}`;
  }
  if (roleName) descriptionParams.role = roleName;
  if (memberName) descriptionParams.member = memberName;

  const changedFields = Array.isArray(metadata.fields)
    ? metadata.fields.filter((field): field is string => typeof field === "string")
    : [];

  if (input.action === "workspace.updated" && changedFields.includes("visibility")) {
    return {
      titleKey: "audit.workspaceVisibilityChanged",
      descriptionKey: "audit.workspaceVisibilityChangedDesc",
      category: "workspace",
      descriptionParams,
    };
  }

  if (input.action === "workspace.member_updated" && roleName) {
    return {
      titleKey: "audit.memberRoleChanged",
      descriptionKey: "audit.memberRoleChangedDesc",
      category: "member",
      descriptionParams,
    };
  }

  if (input.action === "workspace.role_updated") {
    return {
      titleKey: "audit.permissionsUpdated",
      descriptionKey: "audit.permissionsUpdatedDesc",
      category: "role",
      descriptionParams,
    };
  }

  if (mapped) {
    return { ...mapped, descriptionParams };
  }

  if (input.action.startsWith("channel.")) {
    const suffix = input.action.replace("channel.", "");
    if (suffix === "created") {
      return {
        titleKey: "audit.channelCreated",
        descriptionKey: "audit.channelCreatedDesc",
        category: "channel",
        descriptionParams,
      };
    }
    if (suffix === "updated") {
      return {
        titleKey: "audit.channelUpdated",
        descriptionKey: "audit.channelUpdatedDesc",
        category: "channel",
        descriptionParams,
      };
    }
    if (suffix === "deleted") {
      return {
        titleKey: "audit.channelDeleted",
        descriptionKey: "audit.channelDeletedDesc",
        category: "channel",
        descriptionParams,
      };
    }
  }

  return {
    titleKey: "audit.generic",
    descriptionKey: "audit.genericDesc",
    category: "other",
    descriptionParams: {
      actor: actorName,
      action: humanizeAction(input.action),
    },
  };
}

/** Turns `account.profile_updated` into `Profile updated` for unknown events. */
export function humanizeAction(action: string): string {
  const leaf = action.includes(".") ? (action.split(".").pop() ?? action) : action;
  const words = leaf.replace(/_/g, " ").trim();
  if (!words) return action;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function auditDateGroup(date: Date, now = new Date()): "today" | "yesterday" | "earlier" {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  if (date >= startOfToday) return "today";
  if (date >= startOfYesterday) return "yesterday";
  return "earlier";
}
