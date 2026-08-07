import type {
  DmConversationDetailDTO,
  DmConversationListItemDTO,
  DmMessageDTO,
  DmSystemKind,
  DmUserSummaryDTO,
  GlobalUserSearchResultDTO,
} from "@orrbit/shared";

export function userDisplayName(user: DmUserSummaryDTO | null | undefined): string {
  if (!user) return "";
  return user.nickname || user.displayName || user.username || "";
}

export function searchUserToSummary(user: GlobalUserSearchResultDTO): DmUserSummaryDTO {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    customStatus: user.customStatus,
    presenceStatus: user.presence,
    nickname: null,
  };
}

export function memberPreviewsOf(
  conversation: Pick<DmConversationListItemDTO, "memberPreviews"> | null | undefined,
): DmUserSummaryDTO[] {
  return conversation?.memberPreviews ?? [];
}

export function orderMemberPreviewsForComposite(
  previews: DmUserSummaryDTO[] | null | undefined,
  excludeUserId?: string | null,
): DmUserSummaryDTO[] {
  const list = previews ?? [];
  const filtered = excludeUserId ? list.filter((user) => user.id !== excludeUserId) : list;
  if (filtered.length > 0) return filtered.slice(0, 4);
  return list.slice(0, 4);
}

export function dmConversationTitle(
  conversation: DmConversationListItemDTO | DmConversationDetailDTO | null,
): string {
  if (!conversation) return "Chat";
  if (conversation.name?.trim()) return conversation.name.trim();
  const previews = memberPreviewsOf(conversation);
  if (conversation.type === "GROUP" && previews.length > 0) {
    return previews
      .slice(0, 3)
      .map((member) => userDisplayName(member))
      .filter(Boolean)
      .join(", ");
  }
  const peer = conversation.peer;
  if (!peer) return conversation.type === "GROUP" ? "Group" : "Chat";
  return userDisplayName(peer) || "Chat";
}

export function isConversationListDto(payload: unknown): payload is DmConversationListItemDTO {
  if (!payload || typeof payload !== "object") return false;
  const record = payload as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.type === "string";
}

export interface GroupMemberEventPayload {
  conversationId: string;
  userId?: string;
}

export function parseGroupMemberEventPayload(payload: unknown): GroupMemberEventPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (typeof record.conversationId !== "string") return null;
  return {
    conversationId: record.conversationId,
    userId: typeof record.userId === "string" ? record.userId : undefined,
  };
}

export interface DmTypingLabelInput {
  displayName: string;
}

export function formatDmTypingLabel(
  users: DmTypingLabelInput[],
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const names = users.map((user) => user.displayName).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) return t("dm.group.typing.one", { name: names[0] });
  if (names.length === 2) {
    return t("dm.group.typing.two", { name1: names[0], name2: names[1] });
  }
  return t("dm.group.typing.many", {
    names: names.slice(0, -1).join(", "),
    last: names[names.length - 1],
  });
}

export function groupListMessagePreview(
  conversation: DmConversationListItemDTO,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (conversation.draftPreview?.trim()) {
    return t("dm.draftPreview", { preview: conversation.draftPreview });
  }
  const content = conversation.lastMessage?.content || t("dm.noMessages");
  if (conversation.type !== "GROUP" || !conversation.lastMessage?.senderId) return content;
  const sender = memberPreviewsOf(conversation).find(
    (member) => member.id === conversation.lastMessage?.senderId,
  );
  const name = userDisplayName(sender) || t("dm.unknownUser");
  return t("dm.group.messagePreview", { name, content });
}

export function localizeDmSystemMessage(
  message: DmMessageDTO,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const kind = message.systemKind as DmSystemKind | null;
  const actor = userDisplayName(message.sender) || t("dm.unknownUser");
  const content = message.content?.trim() || "";
  if (!kind) return content || message.content;

  // Icon changes reuse group_renamed until a dedicated enum value is migrated.
  if (kind === "group_renamed" && /group icon/i.test(content)) {
    return t("dm.group.system.iconChanged", { name: actor, defaultValue: content });
  }

  switch (kind) {
    case "user_joined":
      return t("dm.group.system.userJoined", { name: actor, defaultValue: content });
    case "user_left":
      return t("dm.group.system.userLeft", { name: actor, defaultValue: content });
    case "user_added":
      // Server body includes actor + target names; prefer it over generic copy.
      return content || t("dm.group.system.userAdded", { name: actor });
    case "user_removed":
      return content || t("dm.group.system.userRemoved", { name: actor });
    case "group_renamed":
      return content || t("dm.group.system.groupRenamed", { name: actor });
    case "ownership_transferred":
      return content || t("dm.group.system.ownershipTransferred", { name: actor });
    default:
      return content || message.content;
  }
}

export function groupInviteBlockedReason(
  user: GlobalUserSearchResultDTO,
  t: (key: string, options?: Record<string, unknown>) => string,
): string | null {
  if (user.relationship === "blocked_by_me") {
    return t("dm.group.create.blockedByYou");
  }
  if (user.relationship === "blocked_me") {
    return t("dm.group.create.cannotAdd");
  }
  if (user.relationship === "messaging_restricted") {
    return t("dm.group.create.restricted");
  }
  if (!user.canSendMessageRequest && !user.canOpenConversation && user.relationship !== "contact") {
    return t("dm.group.create.cannotAdd");
  }
  return null;
}
