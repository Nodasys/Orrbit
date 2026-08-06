import assert from "node:assert/strict";
import test from "node:test";
import { isConversationListDto, parseGroupMemberEventPayload } from "../lib/dm-group-helpers.js";
import { CONVERSATION_SECURITY_MODES } from "@orrbit/shared";

function shouldRefreshAfterMemberEvent(payload: unknown): string | null {
  if (isConversationListDto(payload)) return null;
  return parseGroupMemberEventPayload(payload)?.conversationId ?? null;
}

function shouldRemoveSelfAfterMemberRemoved(
  payload: unknown,
  currentUserId: string,
): { remove: boolean; conversationId: string | null } {
  if (isConversationListDto(payload)) return { remove: false, conversationId: null };
  const event = parseGroupMemberEventPayload(payload);
  if (!event?.conversationId) return { remove: false, conversationId: null };
  return {
    remove: event.userId === currentUserId,
    conversationId: event.conversationId,
  };
}

test("member removed for current user removes conversation locally", () => {
  const payload = { conversationId: "conv-1", userId: "me" };
  const result = shouldRemoveSelfAfterMemberRemoved(payload, "me");
  assert.equal(result.remove, true);
  assert.equal(result.conversationId, "conv-1");
});

test("member removed for someone else refreshes conversation detail", () => {
  const payload = { conversationId: "conv-1", userId: "other" };
  assert.equal(shouldRefreshAfterMemberEvent(payload), "conv-1");
  assert.equal(shouldRemoveSelfAfterMemberRemoved(payload, "me").remove, false);
});

test("full conversation dto upserts without refresh", () => {
  const dto = {
    id: "conv-1",
    type: "GROUP",
    name: "Team",
    iconUrl: null,
    peer: null,
    memberPreviews: [],
    memberCount: 2,
    lastMessage: null,
    lastMessageAt: null,
    draftPreview: null,
    unreadCount: 0,
    importantUnreadCount: 0,
    pinnedAt: null,
    mutedUntil: null,
    archivedAt: null,
    updatedAt: "2026-08-06T00:00:00.000Z",
    securityMode: CONVERSATION_SECURITY_MODES.SERVER_ENCRYPTED,
    notificationMode: "default",
    isRequest: false,
    requestStatus: null,
  };
  assert.equal(shouldRefreshAfterMemberEvent(dto), null);
  assert.equal(shouldRemoveSelfAfterMemberRemoved(dto, "me").remove, false);
});
