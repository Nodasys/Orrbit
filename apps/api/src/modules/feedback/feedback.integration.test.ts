import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import {
  createFeedback,
  deleteFeedback,
  listIdeas,
  listInbox,
  listMine,
  setVote,
  updateFeedback,
} from "./feedback.service.js";

assertDestructiveTestDatabase();

async function makeUser(label: string, suffix: string, owner = false) {
  return prisma.user.create({
    data: {
      email: `feedback-${label}-${suffix}@example.invalid`,
      username: `fb_${label}_${suffix}`,
      usernameNormalized: `fb_${label}_${suffix}`,
      displayName: label,
      passwordHash: "integration-test-only",
      isInstanceOwner: owner,
    },
  });
}

const is = (type: new (...args: never[]) => Error) => (error: unknown) => error instanceof type;

test("ideas, votes, private problem reports and triage", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const [admin, alice, bob] = await Promise.all([
    makeUser("admin", suffix, true),
    makeUser("alice", suffix),
    makeUser("bob", suffix),
  ]);
  const ids = [admin.id, alice.id, bob.id];

  try {
    const idea = await createFeedback(alice.id, {
      kind: "idea",
      title: "Dark mode schedule",
      details: "Switch themes at sunset",
    });
    assert.equal(idea.voteCount, 1);
    assert.equal(idea.hasVoted, true);
    assert.equal(idea.mine, true);

    const voted = await setVote(bob.id, idea.id, true);
    assert.equal(voted.voteCount, 2);
    assert.equal((await setVote(bob.id, idea.id, true)).voteCount, 2, "voting twice counts once");
    assert.equal((await setVote(bob.id, idea.id, false)).voteCount, 1);
    assert.equal((await setVote(bob.id, idea.id, false)).voteCount, 1);

    const board = await listIdeas(bob.id, { filter: "open", sort: "top" });
    const seen = board.find((item) => item.id === idea.id);
    assert.ok(seen);
    assert.equal(seen.hasVoted, false);
    assert.equal(seen.diagnostics, null);

    const problem = await createFeedback(alice.id, {
      kind: "problem",
      title: "Crash on start",
      details: "It closes right away",
      diagnostics: { appVersion: "0.4.1", platform: "win32" },
    });
    await assert.rejects(() => setVote(bob.id, problem.id, true), is(NotFoundError));
    await assert.rejects(() => setVote(alice.id, problem.id, true), is(ConflictError));
    assert.ok(
      !(await listIdeas(bob.id, { filter: "all", sort: "new" })).some((i) => i.id === problem.id),
    );
    assert.equal((await listMine(alice.id)).length, 2);

    await assert.rejects(() => listInbox(bob.id, {}), is(ForbiddenError));
    await assert.rejects(
      () => updateFeedback(bob.id, problem.id, { status: "done" }),
      is(ForbiddenError),
    );
    const inbox = await listInbox(admin.id, { kind: "problem" });
    const report = inbox.find((item) => item.id === problem.id);
    assert.deepEqual(report?.diagnostics, { appVersion: "0.4.1", platform: "win32" });

    const updated = await updateFeedback(admin.id, problem.id, {
      status: "in_progress",
      adminNote: "Looking into it",
    });
    assert.equal(updated.status, "in_progress");
    const notifications = await prisma.notification.findMany({
      where: { userId: alice.id, type: "FEEDBACK_UPDATED" },
    });
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0]?.preview, "Crash on start");

    await assert.rejects(() => deleteFeedback(alice.id, problem.id), is(ForbiddenError));
    await assert.rejects(() => deleteFeedback(bob.id, idea.id), is(ForbiddenError));
    await deleteFeedback(alice.id, idea.id);
    await deleteFeedback(admin.id, problem.id);
    assert.equal((await listMine(alice.id)).length, 0);
  } finally {
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.feedback.deleteMany({ where: { authorId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
});
