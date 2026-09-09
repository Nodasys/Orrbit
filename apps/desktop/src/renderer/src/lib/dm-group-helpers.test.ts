import assert from "node:assert/strict";
import test from "node:test";
import type { DmConversationListItemDTO, DmUserSummaryDTO } from "@orrbit/shared";
import { CONVERSATION_SECURITY_MODES } from "@orrbit/shared";
import {
  dmConversationTitle,
  formatDmTypingLabel,
  groupInviteBlockedReason,
  groupListMessagePreview,
  isConversationListDto,
  localizeDmSystemMessage,
  orderMemberPreviewsForComposite,
  parseGroupMemberEventPayload,
  userDisplayName,
} from "../lib/dm-group-helpers.js";

function user(id: string, name: string): DmUserSummaryDTO {
  return {
    id,
    username: name.toLowerCase(),
    displayName: name,
    avatarUrl: null,
    customStatus: null,
    presenceStatus: null,
    nickname: null,
  };
}

function conversation(
  overrides: Partial<DmConversationListItemDTO> = {},
): DmConversationListItemDTO {
  return {
    id: "conv-1",
    type: "GROUP",
    name: null,
    iconUrl: null,
    peer: null,
    memberPreviews: [user("a", "Alice"), user("b", "Bob"), user("c", "Carol")],
    memberCount: 3,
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
    ...overrides,
  };
}

test("dmConversationTitle prefers custom name then member previews", () => {
  assert.equal(dmConversationTitle(conversation({ name: "Ops" })), "Ops");
  assert.equal(dmConversationTitle(conversation()), "Alice, Bob, Carol");
  assert.equal(
    dmConversationTitle(conversation({ memberPreviews: [user("a", "Alice")] })),
    "Alice",
  );
});

test("orderMemberPreviewsForComposite excludes current user and caps at four", () => {
  const previews = [
    user("me", "Me"),
    user("a", "Alice"),
    user("b", "Bob"),
    user("c", "Carol"),
    user("d", "Dave"),
  ];
  const ordered = orderMemberPreviewsForComposite(previews, "me");
  assert.deepEqual(
    ordered.map((member) => member.id),
    ["a", "b", "c", "d"],
  );
});

test("formatDmTypingLabel handles one, two, and many typists", () => {
  const t = (key: string, options?: Record<string, unknown>) =>
    `${key}:${JSON.stringify(options ?? {})}`;
  assert.match(formatDmTypingLabel([{ displayName: "Alice" }], t), /one/);
  assert.match(formatDmTypingLabel([{ displayName: "Alice" }, { displayName: "Bob" }], t), /two/);
  assert.match(
    formatDmTypingLabel(
      [{ displayName: "Alice" }, { displayName: "Bob" }, { displayName: "Carol" }],
      t,
    ),
    /many/,
  );
});

test("group event payload helpers distinguish list dto from member events", () => {
  assert.equal(isConversationListDto(conversation()), true);
  assert.equal(isConversationListDto({ conversationId: "x" }), false);
  assert.deepEqual(parseGroupMemberEventPayload({ conversationId: "c1", userId: "u1" }), {
    conversationId: "c1",
    userId: "u1",
  });
});

test("groupListMessagePreview and title tolerate missing memberPreviews", () => {
  const t = (key: string, options?: Record<string, unknown>) => {
    if (key === "dm.group.messagePreview") return `${options?.name}: ${options?.content}`;
    if (key === "dm.unknownUser") return "Unknown";
    if (key === "dm.noMessages") return "No messages";
    return `${key}:${JSON.stringify(options ?? {})}`;
  };
  const legacy = conversation({
    memberPreviews: undefined as unknown as DmUserSummaryDTO[],
    lastMessage: {
      id: "m1",
      content: "hello",
      senderId: "a",
      createdAt: "2026-08-06T00:00:00.000Z",
      isDraft: false,
    },
  });
  assert.equal(groupListMessagePreview(legacy, t), "Unknown: hello");
  assert.equal(dmConversationTitle(legacy), "Group");
});

test("userDisplayName prefers nickname then display name", () => {
  assert.equal(userDisplayName(user("a", "Alice")), "Alice");
  assert.equal(
    userDisplayName({ ...user("a", "Alice"), nickname: "Al", displayName: "Alice" }),
    "Al",
  );
});

test("localizeDmSystemMessage prefers named server content and detects icon changes", () => {
  const t = (key: string, options?: Record<string, unknown>) =>
    `${key}:${JSON.stringify(options ?? {})}`;
  const base = {
    id: "m1",
    conversationId: "c1",
    senderId: "k",
    type: "system" as const,
    content: "Kevin added Alex",
    sender: user("k", "Kevin"),
    replyTo: null,
    parentId: null,
    quotations: [],
    thread: null,
    forward: null,
    reactions: [],
    attachments: [],
    temporary: null,
    editedAt: null,
    revisionCount: 0,
    version: 1,
    deletedAt: null,
    deletedForEveryone: false,
    hiddenForMe: false,
    clientMessageId: null,
    sequence: "1",
    createdAt: "2026-08-06T00:00:00.000Z",
  };
  assert.equal(
    localizeDmSystemMessage({ ...base, systemKind: "user_added", content: "Kevin added Alex" }, t),
    "Kevin added Alex",
  );
  assert.match(
    localizeDmSystemMessage(
      { ...base, systemKind: "group_renamed", content: "Kevin changed the group icon" },
      t,
    ),
    /iconChanged/,
  );
  assert.match(
    localizeDmSystemMessage(
      { ...base, systemKind: "user_left", content: "Kevin left the group" },
      t,
    ),
    /userLeft/,
  );
});

test("groupInviteBlockedReason explains blocked and restricted users", () => {
  const t = (key: string) => key;
  const base = {
    id: "u1",
    username: "alex",
    displayName: "Alex",
    avatarUrl: null,
    presence: null,
    customStatus: null,
    mutualWorkspaceCount: 0,
    canSendContactRequest: false,
    canSendMessageRequest: true,
    canOpenConversation: true,
  };
  assert.equal(
    groupInviteBlockedReason({ ...base, relationship: "blocked_by_me" }, t),
    "dm.group.create.blockedByYou",
  );
  assert.equal(
    groupInviteBlockedReason({ ...base, relationship: "messaging_restricted" }, t),
    "dm.group.create.restricted",
  );
  assert.equal(groupInviteBlockedReason({ ...base, relationship: "contact" }, t), null);
});
