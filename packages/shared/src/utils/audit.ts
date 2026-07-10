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
    descriptionParams: { actor: actorName, action: input.action },
  };
}

export function auditDateGroup(date: Date, now = new Date()): "today" | "yesterday" | "earlier" {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  if (date >= startOfToday) return "today";
  if (date >= startOfYesterday) return "yesterday";
  return "earlier";
}
