import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { hashPassword } from "../../lib/password.js";
import {
  cancelAccountDeletion,
  getAccountDeletionStatus,
  processAccountDeletionPhase,
  requestAccountDeletion,
} from "./account-lifecycle.service.js";
import {
  cancelWorkspaceDeletion,
  processWorkspaceDeletionPhase,
  requestWorkspaceDeletion,
  transferWorkspaceOwnership,
} from "./workspace-lifecycle.service.js";
import { processRetentionPhase } from "./retention.service.js";
import {
  listFeatureFlagAudit,
  updateFeatureFlag,
} from "../feature-flags/feature-flag.service.js";

const suffix = Date.now().toString(36);
const password = "LifecycleTest123456!";
const userIds: string[] = [];
const workspaceIds: string[] = [];

async function createUser(label: string) {
  const username = `${label}_${suffix}`.slice(0, 20).toLowerCase();
  const user = await prisma.user.create({
    data: {
      email: `${label}-${suffix}@test.orrbit.local`,
      username,
      usernameNormalized: username,
      displayName: label,
      passwordHash: await hashPassword(password),
      accountState: "active",
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  });
  userIds.push(user.id);
  return user;
}

before(async () => {
  await prisma.$connect();
});

after(async () => {
  await prisma.lifecycleJob.deleteMany({ where: { targetId: { in: [...userIds, ...workspaceIds] } } });
  await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

test("ownership transfer is atomic and workspace deletion remains cancellable", async () => {
  const owner = await createUser("lifeowner");
  const successor = await createUser("lifesuccessor");
  const workspace = await prisma.workspace.create({
    data: {
      name: `Lifecycle ${suffix}`,
      slug: `lifecycle-${suffix}`,
      ownerId: owner.id,
      members: {
        create: [
          { userId: owner.id, role: "owner" },
          { userId: successor.id, role: "member" },
        ],
      },
    },
  });
  workspaceIds.push(workspace.id);

  await transferWorkspaceOwnership(owner.id, workspace.id, {
    targetUserId: successor.id,
    password,
    confirmation: `TRANSFER ${workspace.name}`,
  });
  const transferred = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspace.id },
    include: { members: true },
  });
  assert.equal(transferred.ownerId, successor.id);
  assert.equal(
    transferred.members.find(({ userId }) => userId === successor.id)?.role,
    "owner",
  );

  const deletion = await requestWorkspaceDeletion(successor.id, workspace.id, {
    password,
    confirmation: `DELETE ${workspace.name}`,
    coolingOffDays: 1,
  });
  assert.equal(deletion.status, "queued");
  await cancelWorkspaceDeletion(successor.id, workspace.id, password);
  assert.equal(
    (await prisma.workspace.findUniqueOrThrow({ where: { id: workspace.id } }))
      .lifecycleState,
    "active",
  );

  const resumed = await requestWorkspaceDeletion(successor.id, workspace.id, {
    password,
    confirmation: `DELETE ${workspace.name}`,
    coolingOffDays: 1,
  });
  for (let step = 0; step < 25; step += 1) {
    const job = await prisma.lifecycleJob.findUniqueOrThrow({
      where: { id: resumed.id },
    });
    if (job.status === "completed") break;
    await processWorkspaceDeletionPhase(job);
  }
  const deleted = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspace.id },
  });
  assert.equal(deleted.lifecycleState, "deleted");
  assert.equal(
    (
      await prisma.lifecycleJob.findUniqueOrThrow({
        where: { id: resumed.id },
      })
    ).status,
    "completed",
  );
});

test("account deletion has a public receipt, cancellation, and resumable anonymization", async () => {
  const cancellable = await createUser("lifecancel");
  await assert.rejects(
    () =>
      requestAccountDeletion(cancellable.id, {
        password: "incorrect",
        confirmation: `DELETE ${cancellable.username}`,
      }),
    /incorrect/i,
  );
  const session = await prisma.userSession.create({
    data: {
      userId: cancellable.id,
      name: "Lifecycle test device",
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  const refresh = await prisma.refreshToken.create({
    data: {
      userId: cancellable.id,
      sessionId: session.id,
      tokenHash: `lifecycle-${suffix}`,
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  const receipt = await requestAccountDeletion(cancellable.id, {
    password,
    confirmation: `DELETE ${cancellable.username}`,
    coolingOffDays: 1,
  });
  assert.ok(receipt.trackingToken);
  assert.equal(
    (
      await getAccountDeletionStatus(
        receipt.job.id,
        receipt.trackingToken as string,
      )
    ).status,
    "queued",
  );
  assert.ok(
    (await prisma.userSession.findUniqueOrThrow({ where: { id: session.id } }))
      .revokedAt,
  );
  assert.ok(
    (await prisma.refreshToken.findUniqueOrThrow({ where: { id: refresh.id } }))
      .revokedAt,
  );
  await cancelAccountDeletion(cancellable.email, password);
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: cancellable.id } }))
      .accountState,
    "active",
  );

  const doomed = await createUser("lifeerase");
  const requested = await requestAccountDeletion(doomed.id, {
    password,
    confirmation: `DELETE ${doomed.username}`,
    coolingOffDays: 1,
  });
  for (let step = 0; step < 40; step += 1) {
    const job = await prisma.lifecycleJob.findUniqueOrThrow({
      where: { id: requested.job.id },
    });
    if (job.status === "completed") break;
    await processAccountDeletionPhase(job);
  }
  const anonymized = await prisma.user.findUniqueOrThrow({
    where: { id: doomed.id },
  });
  assert.equal(anonymized.accountState, "anonymized");
  assert.equal(anonymized.displayName, "Deleted user");
  assert.match(anonymized.email, /@deleted\.invalid$/);
  assert.equal(
    (
      await prisma.lifecycleJob.findUniqueOrThrow({
        where: { id: requested.job.id },
      })
    ).status,
    "completed",
  );
  await processAccountDeletionPhase(
    await prisma.lifecycleJob.findUniqueOrThrow({
      where: { id: requested.job.id },
    }),
  );
  assert.equal(
    (
      await prisma.lifecycleJob.findUniqueOrThrow({
        where: { id: requested.job.id },
      })
    ).status,
    "completed",
  );
});

test("retention removes ordinary audit data but preserves protected lifecycle evidence", async () => {
  const actor = await createUser("liferetain");
  const old = new Date("2000-01-01T00:00:00.000Z");
  const [protectedEvent, ordinaryEvent] = await Promise.all([
    prisma.auditEvent.create({
      data: {
        actorId: actor.id,
        action: "workspace.ownership_transferred",
        createdAt: old,
      },
    }),
    prisma.auditEvent.create({
      data: { actorId: actor.id, action: "auth.login", createdAt: old },
    }),
  ]);
  const original = await prisma.retentionPolicy.findUniqueOrThrow({
    where: { id: "audit_logs" },
  });
  await prisma.retentionPolicy.update({
    where: { id: "audit_logs" },
    data: {
      enabled: true,
      retentionDays: 1,
      protectedActionPrefixes: ["workspace.ownership_"],
    },
  });
  const job = await prisma.lifecycleJob.create({
    data: {
      type: "retention",
      targetType: "instance",
      targetId: `test-${suffix}`,
      idempotencyKey: `retention-test:${suffix}`,
      phase: "audit_logs",
    },
  });
  try {
    await processRetentionPhase(job);
    assert.ok(
      await prisma.auditEvent.findUnique({ where: { id: protectedEvent.id } }),
    );
    assert.equal(
      await prisma.auditEvent.findUnique({ where: { id: ordinaryEvent.id } }),
      null,
    );
  } finally {
    await prisma.retentionPolicy.update({
      where: { id: "audit_logs" },
      data: {
        enabled: original.enabled,
        retentionDays: original.retentionDays,
        protectedActionPrefixes: JSON.parse(
          JSON.stringify(original.protectedActionPrefixes),
        ) as Prisma.InputJsonValue,
      },
    });
    await prisma.auditEvent.deleteMany({ where: { id: protectedEvent.id } });
    await prisma.lifecycleJob.delete({ where: { id: job.id } });
  }
});

test("feature flag mutations produce operator audit history", async () => {
  const actor = await createUser("lifeflag");
  const current = await prisma.featureFlag.findUniqueOrThrow({
    where: { id: "experimentalSearch" },
  });
  try {
    await updateFeatureFlag({
      id: current.id,
      actorId: actor.id,
      description: current.description,
      owner: current.owner,
      defaultValue: !current.defaultValue,
      safeFallback: current.safeFallback,
      scope: current.scope,
      rules: [],
      requiredCapabilities: [],
      expiresAt: current.expiresAt,
      reviewAt: current.reviewAt,
      reason: "integration test",
    });
    const history = await listFeatureFlagAudit(current.id);
    assert.ok(history.some((entry) => entry.actorId === actor.id));
  } finally {
    await prisma.featureFlag.update({
      where: { id: current.id },
      data: {
        description: current.description,
        owner: current.owner,
        defaultValue: current.defaultValue,
        safeFallback: current.safeFallback,
        scope: current.scope,
        rules: JSON.parse(JSON.stringify(current.rules)) as Prisma.InputJsonValue,
        requiredCapabilities: JSON.parse(
          JSON.stringify(current.requiredCapabilities),
        ) as Prisma.InputJsonValue,
        expiresAt: current.expiresAt,
        reviewAt: current.reviewAt,
        revision: current.revision,
      },
    });
    await prisma.featureFlagAudit.deleteMany({ where: { actorId: actor.id } });
  }
});
