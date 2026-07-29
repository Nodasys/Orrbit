import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../lib/prisma.js";
import {
  listCryptographicDevices,
  registerFoundationDevice,
  revokeCryptographicDevice,
} from "./device-directory.service.js";

test(
  "concurrent device changes produce monotonic versions and one revocation",
  { skip: !process.env.DATABASE_URL },
  async () => {
    const suffix = randomUUID();
    const user = await prisma.user.create({
      data: {
        email: `e2ee-${suffix}@example.invalid`,
        username: `e2ee_${suffix.replaceAll("-", "")}`,
        usernameNormalized: `e2ee_${suffix.replaceAll("-", "")}`,
        passwordHash: "integration-test-only",
      },
    });
    try {
      await Promise.all([
        registerFoundationDevice(user.id, {
          displayName: "Test A",
          platform: "test",
        }),
        registerFoundationDevice(user.id, {
          displayName: "Test B",
          platform: "test",
        }),
      ]);
      let directory = await listCryptographicDevices(user.id);
      assert.equal(directory.version, "2");
      assert.equal(directory.devices.length, 2);
      assert.deepEqual(directory.eligibleDeviceIds, []);

      const outcomes = await Promise.allSettled([
        revokeCryptographicDevice(user.id, directory.devices[0]!.id),
        revokeCryptographicDevice(user.id, directory.devices[0]!.id),
      ]);
      assert.equal(
        outcomes.filter((result) => result.status === "fulfilled").length,
        1,
      );
      assert.equal(
        outcomes.filter((result) => result.status === "rejected").length,
        1,
      );

      directory = await listCryptographicDevices(user.id);
      assert.equal(directory.version, "3");
      assert.equal(directory.devices[0]!.state, "REVOKED");
      assert.equal(
        await prisma.cryptographicDeviceDirectoryEvent.count({
          where: { userId: user.id },
        }),
        3,
      );
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
    }
  },
);
