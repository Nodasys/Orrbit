import {
  type ChannelNotifyMode,
  NOTIFICATION_TYPE_REGISTRY,
  type NotificationPreferencesInput,
  type NotificationType,
  type WorkspaceNotifyMode,
} from "@orrbit/shared";

export interface MuteState {
  workspaceMuted: boolean;
  channelMuted: boolean;
}

export interface NotificationPolicyInput {
  type: NotificationType;
  preferences: NotificationPreferencesInput;
  mute: MuteState;
  presenceStatus: "online" | "away" | "do_not_disturb" | "invisible";
  workspaceId?: string | null;
  channelId?: string | null;
  /** Client reports viewing this channel at the latest position. */
  recipientViewingTarget?: boolean;
}

export interface NotificationPolicyDecision {
  createPersistent: boolean;
  incrementUnread: boolean;
  incrementImportantBadge: boolean;
  showDesktop: boolean;
  playSound: boolean;
  reason: string;
}

function resolveWorkspaceMode(
  prefs: NotificationPreferencesInput,
  workspaceId?: string | null,
): WorkspaceNotifyMode {
  if (!workspaceId) return "inherit";
  const override = prefs.workspaceOverrides[workspaceId];
  if (override === undefined) return "inherit";
  if (typeof override === "boolean") return override ? "all" : "nothing";
  return override;
}

function resolveChannelMode(
  prefs: NotificationPreferencesInput,
  channelId?: string | null,
): ChannelNotifyMode {
  if (!channelId) return "inherit";
  const override = prefs.channelOverrides[channelId];
  if (override === undefined) return "inherit";
  if (typeof override === "boolean") return override ? "all" : "nothing";
  return override;
}

function effectiveMode(
  prefs: NotificationPreferencesInput,
  workspaceId?: string | null,
  channelId?: string | null,
): "all" | "mentions" | "nothing" {
  const channelMode = resolveChannelMode(prefs, channelId);
  if (channelMode !== "inherit") return channelMode;

  const workspaceMode = resolveWorkspaceMode(prefs, workspaceId);
  if (workspaceMode !== "inherit") return workspaceMode;

  if (prefs.mentionsOnly) return "mentions";
  if (!prefs.groupMessages) return "mentions";
  return "all";
}

function isMentionLike(type: NotificationType): boolean {
  return (
    type === "PERSONAL_MENTION" ||
    type === "ROLE_MENTION" ||
    type === "EVERYONE_MENTION" ||
    type === "HERE_MENTION" ||
    type === "CONVERSATION_MENTION" ||
    type === "MESSAGE_REPLY" ||
    type === "DIRECT_MESSAGE" ||
    type === "DM_MESSAGE_REQUEST" ||
    type === "VOICE_CALL_INCOMING" ||
    type === "VOICE_CALL_MISSED"
  );
}

function typeEnabled(type: NotificationType, prefs: NotificationPreferencesInput): boolean {
  const def = NOTIFICATION_TYPE_REGISTRY[type];
  if (!def?.implemented && type !== "CHANNEL_MESSAGE") return false;

  switch (type) {
    case "PERSONAL_MENTION":
    case "CONVERSATION_MENTION":
      return prefs.personalMentions;
    case "ROLE_MENTION":
      return prefs.roleMentions;
    case "EVERYONE_MENTION":
    case "HERE_MENTION":
      return prefs.everyoneMentions;
    case "MESSAGE_REPLY":
      return prefs.replies;
    case "THREAD_REPLY":
    case "FOLLOWED_CONVERSATION_REPLY":
    case "THREAD_CREATED":
      return prefs.followedConversations;
    case "DIRECT_MESSAGE":
    case "DM_MESSAGE_REQUEST":
    case "VOICE_CALL_INCOMING":
    case "VOICE_CALL_MISSED":
      return prefs.directMessages;
    case "DM_CONTACT_REQUEST":
    case "DM_CONTACT_ACCEPTED":
      return prefs.directMessages;
    case "CHANNEL_MESSAGE":
      return prefs.groupMessages;
    case "NEW_ACCOUNT_LOGIN":
    case "PASSWORD_CHANGED":
    case "SESSION_REVOKED":
      return prefs.security;
    case "UPDATE_AVAILABLE":
    case "BACKUP_FAILED":
      return prefs.administrative;
    case "FEEDBACK_UPDATED":
      return true;
    case "INSTANCE_INVITATION":
    case "ROLE_ASSIGNED":
    case "ROLE_REMOVED":
    case "PERMISSIONS_CHANGED":
    case "CHANNEL_ACCESS_GRANTED":
      return prefs.workspace;
    default:
      return true;
  }
}

function isScheduleDndActive(prefs: NotificationPreferencesInput, now = new Date()): boolean {
  const dnd = prefs.doNotDisturb;
  if (!dnd?.enabled) return false;
  const [startH, startM] = dnd.start.split(":").map(Number);
  const [endH, endM] = dnd.end.split(":").map(Number);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const start = (startH ?? 0) * 60 + (startM ?? 0);
  const end = (endH ?? 0) * 60 + (endM ?? 0);
  if (start === end) return true;
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

/**
 * Central policy resolver — one source of truth for persist / badge / desktop / sound.
 */
export function resolveNotificationPolicy(
  input: NotificationPolicyInput,
): NotificationPolicyDecision {
  const def = NOTIFICATION_TYPE_REGISTRY[input.type];
  if (!def) {
    return {
      createPersistent: false,
      incrementUnread: false,
      incrementImportantBadge: false,
      showDesktop: false,
      playSound: false,
      reason: "unknown-type",
    };
  }

  if (!typeEnabled(input.type, input.preferences)) {
    return {
      createPersistent: false,
      incrementUnread: false,
      incrementImportantBadge: false,
      showDesktop: false,
      playSound: false,
      reason: "type-disabled",
    };
  }

  if (input.recipientViewingTarget) {
    return {
      createPersistent: def.persistByDefault && isMentionLike(input.type),
      incrementUnread: false,
      incrementImportantBadge: false,
      showDesktop: false,
      playSound: false,
      reason: "active-conversation",
    };
  }

  const mode = effectiveMode(input.preferences, input.workspaceId, input.channelId);
  const mentionLike = isMentionLike(input.type);

  if (mode === "nothing" && !mentionLike) {
    return {
      createPersistent: false,
      incrementUnread: false,
      incrementImportantBadge: false,
      showDesktop: false,
      playSound: false,
      reason: "mode-nothing",
    };
  }

  if (mode === "mentions" && !mentionLike && input.type === "CHANNEL_MESSAGE") {
    return {
      createPersistent: false,
      incrementUnread: true,
      incrementImportantBadge: false,
      showDesktop: false,
      playSound: false,
      reason: "mentions-only-silent-unread",
    };
  }

  const muted = input.mute.channelMuted || input.mute.workspaceMuted;
  if (muted) {
    const suppressMentions = input.preferences.suppressMentionsWhileMuted;
    const keepMention = mentionLike && !suppressMentions;
    return {
      createPersistent: keepMention && def.persistByDefault,
      incrementUnread: keepMention || (input.type === "CHANNEL_MESSAGE" && !suppressMentions),
      incrementImportantBadge: keepMention && def.countsAsImportant,
      showDesktop: false,
      playSound: false,
      reason: "muted",
    };
  }

  const presenceDnd = input.presenceStatus === "do_not_disturb";
  const scheduleDnd = isScheduleDndActive(input.preferences);
  const dnd = presenceDnd || scheduleDnd;

  const createPersistent = def.persistByDefault || mentionLike;
  const incrementUnread = input.type === "CHANNEL_MESSAGE" || createPersistent;
  const incrementImportantBadge = def.countsAsImportant && createPersistent;

  const showDesktop =
    input.preferences.desktop &&
    !dnd &&
    (mentionLike || (mode === "all" && input.type !== "CHANNEL_MESSAGE"));

  const playSound = input.preferences.sounds && !dnd && showDesktop;

  return {
    createPersistent,
    incrementUnread,
    incrementImportantBadge,
    showDesktop,
    playSound,
    reason: dnd ? "dnd-stored" : "deliver",
  };
}
