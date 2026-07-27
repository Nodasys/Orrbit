import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { prisma } from "../lib/prisma.js";
import { getInstanceBootstrap } from "../modules/instance/instance-bootstrap.service.js";
import { ORRBIT_PRODUCT_ID } from "@orrbit/shared";
import { assertDestructiveTestDatabase } from "./destructive-test-database.js";

assertDestructiveTestDatabase();

describe("instance bootstrap", { concurrency: 1 }, () => {
  before(async () => {
    await prisma.installation.updateMany({
      data: { state: "not_started", completedSteps: [], completedAt: null },
    });
  });

  after(async () => {
    await prisma.$disconnect();
  });

  test("returns safe public bootstrap payload for unconfigured instance", async () => {
    const bootstrap = await getInstanceBootstrap();
    assert.equal(bootstrap.product, ORRBIT_PRODUCT_ID);
    assert.equal(bootstrap.configured, false);
    assert.equal(bootstrap.setupAllowed, true);
    assert.equal(bootstrap.instanceName, null);
    assert.equal(typeof bootstrap.version, "string");
  });

  test("returns configured state after installation completes", async () => {
    await prisma.installation.updateMany({
      data: {
        state: "completed",
        completedAt: new Date(),
        instanceConfig: { instanceName: "Configured Orrbit" },
      },
    });
    const bootstrap = await getInstanceBootstrap();
    assert.equal(bootstrap.configured, true);
    assert.equal(bootstrap.setupAllowed, false);
    assert.equal(bootstrap.instanceName, "Configured Orrbit");
  });
});
