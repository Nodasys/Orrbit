import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { prisma, disconnectPrisma } from "../../lib/prisma.js";
import { disconnectRedis } from "../../lib/redis.js";
import { appendSyncEvent } from "./sync.service.js";

after(async () => {
  await disconnectPrisma();
  await disconnectRedis();
});

test("sync event rolls back with its business transaction and sequences are monotonic", async () => {
  const scopeId = randomUUID();
  const rolledBackEntityId = randomUUID();

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId,
        workspaceId: scopeId,
        type: "test.rollback",
        entityType: "message",
        entityId: rolledBackEntityId,
      });
      throw new Error("rollback");
    }),
  );
  assert.equal(
    await prisma.syncEvent.count({ where: { entityId: rolledBackEntityId } }),
    0,
  );

  const first = await prisma.$transaction((tx) =>
    appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId,
      workspaceId: scopeId,
      type: "test.first",
      entityType: "message",
      entityId: randomUUID(),
    }),
  );
  const second = await prisma.$transaction((tx) =>
    appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId,
      workspaceId: scopeId,
      type: "test.second",
      entityType: "message",
      entityId: randomUUID(),
    }),
  );

  assert.equal(first.sequence, 1n);
  assert.equal(second.sequence, 2n);
  await prisma.syncScope.delete({
    where: { kind_scopeId: { kind: "workspace", scopeId } },
  });
});
