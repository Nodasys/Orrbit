import type {
  CryptographicDeviceDirectoryDTO,
  CryptographicDeviceDTO,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { ConflictError, NotFoundError } from "../../lib/errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";

const deviceSelect = {
  id: true,
  displayName: true,
  platform: true,
  state: true,
  protocolSuite: true,
  protocolPublicBlob: true,
  directoryVersion: true,
  approvedAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type DeviceRow = Prisma.CryptographicDeviceGetPayload<{
  select: typeof deviceSelect;
}>;

async function serializableTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        attempt < 2 &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        continue;
      }
      throw error;
    }
  }
}

function toDeviceDTO(device: DeviceRow): CryptographicDeviceDTO {
  return {
    id: device.id,
    displayName: device.displayName,
    platform: device.platform,
    state: device.state,
    protocolSuite: device.protocolSuite,
    hasProtocolPublicMaterial: device.protocolPublicBlob != null,
    directoryVersion: device.directoryVersion.toString(),
    approvedAt: device.approvedAt?.toISOString() ?? null,
    revokedAt: device.revokedAt?.toISOString() ?? null,
    createdAt: device.createdAt.toISOString(),
    updatedAt: device.updatedAt.toISOString(),
  };
}

export async function listCryptographicDevices(
  userId: string,
): Promise<CryptographicDeviceDirectoryDTO> {
  const [user, devices] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { cryptographicDeviceDirectoryVersion: true },
    }),
    prisma.cryptographicDevice.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: deviceSelect,
    }),
  ]);
  return {
    version: user.cryptographicDeviceDirectoryVersion.toString(),
    devices: devices.map(toDeviceDTO),
    eligibleDeviceIds: devices
      .filter(
        (device) =>
          device.state === "APPROVED" &&
          device.revokedAt == null &&
          device.protocolPublicBlob != null,
      )
      .map((device) => device.id),
    limitation: "foundation_only_no_protocol_material",
  };
}

export async function registerFoundationDevice(
  userId: string,
  input: { displayName: string; platform: string },
  createdFromSessionId?: string,
): Promise<CryptographicDeviceDirectoryDTO> {
  const device = await serializableTransaction(
    async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { cryptographicDeviceDirectoryVersion: { increment: 1 } },
        select: { cryptographicDeviceDirectoryVersion: true },
      });
      const created = await tx.cryptographicDevice.create({
        data: {
          userId,
          createdFromSessionId,
          displayName: input.displayName,
          platform: input.platform,
          state: "INCOMPLETE",
          directoryVersion: user.cryptographicDeviceDirectoryVersion,
        },
        select: deviceSelect,
      });
      await tx.cryptographicDeviceDirectoryEvent.create({
        data: {
          userId,
          deviceId: created.id,
          version: user.cryptographicDeviceDirectoryVersion,
          action: "cryptographic_device.registered",
          metadata: {
            state: "INCOMPLETE",
            platform: input.platform,
          },
        },
      });
      return created;
    },
  );
  await recordSecurityAudit({
    userId,
    action: "cryptographic_device.registered",
    metadata: {
      deviceId: device.id,
      state: device.state,
      directoryVersion: device.directoryVersion.toString(),
    },
  });
  return listCryptographicDevices(userId);
}

export async function revokeCryptographicDevice(
  userId: string,
  deviceId: string,
): Promise<CryptographicDeviceDirectoryDTO> {
  const changed = await serializableTransaction(
    async (tx) => {
      const device = await tx.cryptographicDevice.findFirst({
        where: { id: deviceId, userId },
        select: { state: true },
      });
      if (!device) throw new NotFoundError("Cryptographic device not found");
      if (device.state === "REVOKED") {
        throw new ConflictError("Cryptographic device is already revoked");
      }
      const user = await tx.user.update({
        where: { id: userId },
        data: { cryptographicDeviceDirectoryVersion: { increment: 1 } },
        select: { cryptographicDeviceDirectoryVersion: true },
      });
      const updated = await tx.cryptographicDevice.update({
        where: { id: deviceId },
        data: {
          state: "REVOKED",
          revokedAt: new Date(),
          directoryVersion: user.cryptographicDeviceDirectoryVersion,
        },
        select: deviceSelect,
      });
      await tx.cryptographicDeviceDirectoryEvent.create({
        data: {
          userId,
          deviceId,
          version: user.cryptographicDeviceDirectoryVersion,
          action: "cryptographic_device.revoked",
          metadata: { previousState: device.state },
        },
      });
      return updated;
    },
  );
  await recordSecurityAudit({
    userId,
    action: "cryptographic_device.revoked",
    metadata: {
      deviceId,
      directoryVersion: changed.directoryVersion.toString(),
    },
  });
  return listCryptographicDevices(userId);
}
