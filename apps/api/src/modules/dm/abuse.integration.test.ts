import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
assertDestructiveTestDatabase(testDatabaseUrl);
process.env.DATABASE_URL = testDatabaseUrl;

let prisma: typeof import("../../lib/prisma.js").prisma;
let blockService: typeof import("./block.service.js");
let conversationService: typeof import("./conversation.service.js");
let messageService: typeof import("./message.service.js");
let profileExtras: typeof import("./profile-extras.service.js");
let requireDmMessageAccess: typeof import("./dm-access.js").requireDmMessageAccess;
let userIds: string[] = [];
let conversationId = "";
let messageId = "";
let workspaceId = "";

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  blockService = await import("./block.service.js");
  conversationService = await import("./conversation.service.js");
  messageService = await import("./message.service.js");
  profileExtras = await import("./profile-extras.service.js");
  ({ requireDmMessageAccess } = await import("./dm-access.js"));

  const suffix = randomUUID().replaceAll("-", "");
  const users = await Promise.all(
    ["reporter", "target", "other"].map((name) =>
      prisma.user.create({
        data: {
          email: `${name}-${suffix}@test.orrbit.local`,
          username: `${name}_${suffix.slice(0, 12)}`,
          usernameNormalized: `${name}_${suffix.slice(0, 12)}`,
          passwordHash: "not-used",
        },
      }),
    ),
  );
  userIds = users.map((user) => user.id);
  const conversation = await prisma.dmConversation.create({
    data: {
      type: "DIRECT",
      participantKey: [userIds[0]!, userIds[1]!].sort().join(":"),
      members: {
        create: userIds.slice(0, 2).map((userId) => ({
          userId,
          acceptedAt: new Date(),
        })),
      },
    },
  });
  conversationId = conversation.id;
  const message = await prisma.dmMessage.create({
    data: {
      conversationId,
      senderId: userIds[1]!,
      encryptedContent: "ciphertext",
      contentIv: "iv",
      contentAuthTag: "tag",
      clientMessageId: randomUUID(),
      sequence: 1n,
    },
  });
  messageId = message.id;
});

after(async () => {
  if (workspaceId) await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  await prisma.dmConversation.deleteMany({ where: { id: conversationId } });
  await prisma.securityAuditLog.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

describe("blocking and local report processing", () => {
  it("blocks new sends while preserving authorized history", async () => {
    await requireDmMessageAccess(userIds[0]!, messageId);
    await blockService.blockUser(userIds[0]!, userIds[1]!);
    await assert.rejects(() =>
      conversationService.resolveOrCreateDirect(userIds[1]!, { userId: userIds[0]! }),
    );
    await assert.rejects(() =>
      messageService.createDmMessage(userIds[1]!, conversationId, {
        clientMessageId: randomUUID(),
        content: "blocked",
      }),
    );
    const historical = await requireDmMessageAccess(userIds[0]!, messageId);
    assert.equal(historical.message.id, messageId);
  });

  it("validates DM/channel context and returns no reporter identity", async () => {
    const report = await profileExtras.createReport(userIds[0]!, {
      reason: "harassment",
      destination: "local_instance",
      messageId,
      contextMessageIds: [messageId],
    });
    assert.equal("reporterId" in report, false);
    const stored = await prisma.dmReport.findUniqueOrThrow({ where: { id: report.id } });
    assert.equal(stored.targetUserId, userIds[1]);
    assert.equal(stored.status, "pending");
    await assert.rejects(() =>
      profileExtras.createReport(userIds[0]!, {
        reason: "spam",
        destination: "local_instance",
        messageId,
        targetUserId: userIds[2],
      }),
    );

    const workspace = await prisma.workspace.create({
      data: {
        name: "Report integration",
        slug: `report-${randomUUID()}`,
        ownerId: userIds[0]!,
        members: {
          create: [
            { userId: userIds[0]!, role: "owner" },
            { userId: userIds[1]!, role: "member" },
          ],
        },
      },
    });
    workspaceId = workspace.id;
    const channel = await prisma.channel.create({
      data: {
        workspaceId,
        name: "general",
        createdById: userIds[0]!,
      },
    });
    const channelMessage = await prisma.message.create({
      data: {
        channelId: channel.id,
        authorId: userIds[1]!,
        encryptedContent: "ciphertext",
        contentIv: "iv",
        contentAuthTag: "tag",
      },
    });
    const channelReport = await profileExtras.createReport(userIds[0]!, {
      reason: "scam",
      destination: "local_instance",
      channelMessageId: channelMessage.id,
    });
    const storedChannel = await prisma.dmReport.findUniqueOrThrow({
      where: { id: channelReport.id },
    });
    assert.equal(storedChannel.workspaceId, workspaceId);
    assert.equal(storedChannel.targetUserId, userIds[1]);
  });
});
