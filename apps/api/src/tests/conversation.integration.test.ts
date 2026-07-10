import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ConversationFilter } from "@orrbit/shared";
import { prisma } from "../lib/prisma.js";
import {
  addConversationLabel,
  assignConversation,
  createConversation,
  createConversationMessage,
  getConversation,
  listConversations,
} from "../modules/conversations/conversation.service.js";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

let ownerId = "";
let memberId = "";
let mentionedId = "";
let outsiderId = "";
let workspaceId = "";
let foreignWorkspaceId = "";
let conversationId = "";
let localLabelId = "";
let foreignLabelId = "";
let foreignTeamId = "";

const listQuery = (
  userWorkspaceId: string,
  filter: ConversationFilter = "all",
) => ({
  workspaceId: userWorkspaceId,
  filter,
  sort: "last_activity" as const,
  limit: 50,
});

before(async () => {
  const [owner, member, mentioned, outsider] = await Promise.all(
    [
      { displayName: "Owner", emailPrefix: "owner" },
      { displayName: "Workspace Member", emailPrefix: "member" },
      { displayName: "Mention Person", emailPrefix: "mentioned" },
      { displayName: "Outsider", emailPrefix: "outsider" },
    ].map(({ displayName, emailPrefix }) => {
      const username = `${emailPrefix}_${suffix}`.slice(0, 24).toLowerCase();
      return prisma.user.create({
        data: {
          email: `${emailPrefix}-${suffix}@test.orrbit.local`,
          displayName,
          username,
          usernameNormalized: username,
          emailVerified: true,
          emailVerifiedAt: new Date(),
          passwordHash: "integration-test-only",
        },
      });
    }),
  );
  ownerId = owner!.id;
  memberId = member!.id;
  mentionedId = mentioned!.id;
  outsiderId = outsider!.id;

  const workspace = await prisma.workspace.create({
    data: {
      name: `Conversation tests ${suffix}`,
      slug: `conversation-tests-${suffix}`,
      ownerId,
      members: {
        create: [
          { userId: ownerId, role: "owner" },
          { userId: memberId, role: "member" },
          { userId: mentionedId, role: "member" },
        ],
      },
    },
  });
  workspaceId = workspace.id;

  const foreignWorkspace = await prisma.workspace.create({
    data: {
      name: `Foreign tests ${suffix}`,
      slug: `foreign-tests-${suffix}`,
      ownerId: outsiderId,
      members: { create: { userId: outsiderId, role: "owner" } },
    },
  });
  foreignWorkspaceId = foreignWorkspace.id;

  const [localLabel, foreignLabel, foreignTeam] = await Promise.all([
    prisma.label.create({
      data: { workspaceId, name: `local-${suffix}`, colorKey: "blue" },
    }),
    prisma.label.create({
      data: {
        workspaceId: foreignWorkspaceId,
        name: `foreign-${suffix}`,
        colorKey: "red",
      },
    }),
    prisma.team.create({
      data: {
        workspaceId: foreignWorkspaceId,
        name: `Foreign team ${suffix}`,
        colorKey: "red",
      },
    }),
  ]);
  localLabelId = localLabel.id;
  foreignLabelId = foreignLabel.id;
  foreignTeamId = foreignTeam.id;

  const conversation = await createConversation(ownerId, {
    workspaceId,
    title: "Integration conversation",
    description: null,
    kind: "support",
    source: "internal",
    priority: "normal",
    assignedUserId: ownerId,
    assignedTeamId: null,
    folderId: null,
    channelId: null,
    participantIds: [memberId, mentionedId],
    labelIds: [localLabelId],
    dueAt: null,
    initialMessage: "Initial integration message",
  });
  conversationId = conversation.id;
});

after(async () => {
  if (foreignWorkspaceId) {
    await prisma.workspace.delete({ where: { id: foreignWorkspaceId } });
  }
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } });
  }
  const ids = [ownerId, memberId, mentionedId, outsiderId].filter(Boolean);
  if (ids.length) {
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
});

test("conversation access is restricted to workspace members", async () => {
  const result = await getConversation(ownerId, conversationId, { limit: 50 });
  assert.equal(result.conversation.id, conversationId);

  await assert.rejects(
    () => getConversation(outsiderId, conversationId, { limit: 50 }),
    /(Workspace|Conversation) not found/,
  );
});

test("cross-workspace assignments and labels are rejected", async () => {
  await assert.rejects(
    () =>
      assignConversation(ownerId, conversationId, {
        assignedTeamId: foreignTeamId,
      }),
    /teams?.*workspace/i,
  );
  await assert.rejects(
    () =>
      addConversationLabel(ownerId, conversationId, {
        labelId: foreignLabelId,
      }),
    /label/i,
  );
});

test("workspace members can read private notes and mentions are persisted", async () => {
  const note = await createConversationMessage(ownerId, conversationId, {
    content: "Internal context for the whole workspace",
    type: "private_note",
  });
  assert.equal(note.type, "private_note");

  const mentionedMessage = await createConversationMessage(
    ownerId,
    conversationId,
    {
      content: "@Mention Person please review this exact mention.",
      type: "reply",
    },
  );
  assert.deepEqual(
    mentionedMessage.mentions.map((mention) => mention.userId),
    [mentionedId],
  );

  const memberView = await getConversation(memberId, conversationId, {
    limit: 50,
  });
  assert.ok(
    memberView.messagePage.messages.some(
      (message) =>
        message.id === note.id &&
        message.type === "private_note" &&
        message.content.includes("whole workspace"),
    ),
  );

  const mentions = await listConversations(mentionedId, {
    ...listQuery(workspaceId, "mentions"),
  });
  assert.ok(
    mentions.conversations.some(
      (conversation) => conversation.id === conversationId,
    ),
  );
});

test("mine and unassigned filters return the correct conversations", async () => {
  const unassigned = await createConversation(ownerId, {
    workspaceId,
    title: "Unassigned integration conversation",
    description: null,
    kind: "request",
    source: "internal",
    priority: "low",
    assignedUserId: null,
    assignedTeamId: null,
    folderId: null,
    channelId: null,
    participantIds: [],
    labelIds: [],
    dueAt: null,
    initialMessage: "Awaiting assignment",
  });

  const mine = await listConversations(ownerId, {
    ...listQuery(workspaceId, "mine"),
  });
  assert.ok(
    mine.conversations.some(
      (conversation) => conversation.id === conversationId,
    ),
  );

  const unassignedPage = await listConversations(ownerId, {
    ...listQuery(workspaceId, "unassigned"),
  });
  assert.ok(
    unassignedPage.conversations.some(
      (conversation) => conversation.id === unassigned.id,
    ),
  );
});
