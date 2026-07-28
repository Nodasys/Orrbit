import { createHash, randomBytes } from "node:crypto";
import type { DataExportJobDTO, ExportSectionsInput } from "@orrbit/shared";
import type { LifecycleJob } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { NotFoundError } from "../../lib/errors.js";
import { decryptBuffer, encryptBuffer } from "../../lib/encryption.js";
import { getStorageAdapter } from "../media/storage/index.js";
import {
  completeLifecycleJob,
  enqueueLifecycleJob,
} from "../lifecycle/job.service.js";
import { recordAuditEvent } from "./audit.service.js";

const EXPORT_EXPIRY_MS = 24 * 60 * 60 * 1_000;
const DOWNLOAD_TOKEN_TTL_MS = 10 * 60 * 1_000;
const RECORD_LIMIT = 500;

function toDTO(job: {
  id: string;
  status: "pending" | "processing" | "ready" | "failed" | "expired";
  requestedSections: Prisma.JsonValue;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  storageKey: string | null;
}): DataExportJobDTO {
  return {
    id: job.id,
    status: job.status,
    sections: Array.isArray(job.requestedSections)
      ? job.requestedSections.filter(
          (section): section is string => typeof section === "string",
        )
      : [],
    expiresAt: job.expiresAt.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    downloadAvailable:
      job.status === "ready" && job.expiresAt > new Date() && job.storageKey !== null,
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function buildPayload(userId: string, sections: string[]) {
  const payload: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    limits: { recordsPerSection: RECORD_LIMIT },
  };

  if (sections.includes("account") || sections.includes("profile")) {
    const [user, preferences, notificationPreferences, sessions] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          phone: true,
          jobTitle: true,
          company: true,
          location: true,
          biography: true,
          customStatus: true,
          timeZone: true,
          websiteUrl: true,
          socialLinks: true,
          recoveryEmail: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.userPreference.findUnique({
        where: { userId },
        select: { version: true, preferences: true, updatedAt: true },
      }),
      prisma.notificationPreference.findUnique({
        where: { userId },
      }),
      prisma.userSession.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          platform: true,
          trusted: true,
          lastActiveAt: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    payload.account = user;
    payload.settings = { preferences, notificationPreferences };
    payload.sessions = sessions;
  }

  if (sections.includes("messages")) {
    const [channelRows, conversationRows, dmRows] = await Promise.all([
      prisma.message.findMany({
        where: { authorId: userId, deletedAt: null },
        select: {
          id: true,
          channelId: true,
          encryptedContent: true,
          contentIv: true,
          contentAuthTag: true,
          encryptionKeyVersion: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: RECORD_LIMIT,
      }),
      prisma.conversationMessage.findMany({
        where: { authorId: userId, deletedAt: null },
        select: {
          id: true,
          conversationId: true,
          type: true,
          encryptedContent: true,
          contentIv: true,
          contentAuthTag: true,
          encryptionKeyVersion: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: RECORD_LIMIT,
      }),
      prisma.dmMessage.findMany({
        where: { senderId: userId, deletedAt: null, deletedForEveryone: false },
        select: {
          id: true,
          conversationId: true,
          type: true,
          encryptedContent: true,
          contentIv: true,
          contentAuthTag: true,
          encryptionKeyVersion: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: RECORD_LIMIT,
      }),
    ]);
    payload.messages = {
      channelMessages: channelRows.map((row) => ({
        id: row.id,
        channelId: row.channelId,
        content: decryptMessageContent(row),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      conversationMessages: conversationRows.map((row) => ({
        id: row.id,
        conversationId: row.conversationId,
        type: row.type,
        content: decryptMessageContent(row),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      directMessages: dmRows.map((row) => ({
        id: row.id,
        conversationId: row.conversationId,
        type: row.type,
        content: decryptMessageContent(row),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      savedItems: {
        channel: await prisma.channelSavedMessage.findMany({
          where: { userId },
          select: { messageId: true, note: true, createdAt: true },
          take: RECORD_LIMIT,
        }),
        direct: await prisma.dmSavedMessage.findMany({
          where: { userId },
          select: { messageId: true, note: true, createdAt: true },
          take: RECORD_LIMIT,
        }),
      },
    };
  }

  if (sections.includes("files")) {
    const [legacy, media] = await Promise.all([
      prisma.attachment.findMany({
        where: { uploaderId: userId },
        select: {
          id: true,
          messageId: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: RECORD_LIMIT,
      }),
      prisma.mediaAttachment.findMany({
        where: { uploaderId: userId },
        select: {
          id: true,
          workspaceId: true,
          originalFilename: true,
          detectedMimeType: true,
          originalSizeBytes: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: RECORD_LIMIT,
      }),
    ]);
    payload.files = {
      legacy,
      media: media.map(({ originalSizeBytes, ...item }) => ({
        ...item,
        sizeBytes: originalSizeBytes.toString(),
      })),
    };
  }

  if (sections.includes("workspaces")) {
    payload.workspaces = await prisma.workspaceMember.findMany({
      where: { userId, workspace: { deletedAt: null } },
      select: {
        role: true,
        customRoleId: true,
        createdAt: true,
        workspace: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            createdAt: true,
          },
        },
      },
      take: 50,
    });
  }

  if (sections.includes("loginHistory")) {
    payload.loginHistory = await prisma.auditEvent.findMany({
      where: { actorId: userId, action: { startsWith: "auth." } },
      select: { id: true, action: true, metadata: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: RECORD_LIMIT,
    });
  }

  return JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonObject;
}

export async function requestExport(
  userId: string,
  input: ExportSectionsInput,
): Promise<DataExportJobDTO> {
  const job = await prisma.$transaction(async (tx) => {
    const created = await tx.dataExportJob.create({
      data: {
        userId,
        requestedSections: input.sections,
        expiresAt: new Date(Date.now() + EXPORT_EXPIRY_MS),
      },
    });
    await enqueueLifecycleJob(
      {
        type: "data_export",
        targetType: "data_export",
        targetId: created.id,
        requestedById: userId,
        idempotencyKey: `data-export:${created.id}`,
        phase: "build",
      },
      tx,
    );
    return created;
  });
  return toDTO(job);
}

export async function processDataExportJob(job: LifecycleJob): Promise<void> {
  const exportJob = await prisma.dataExportJob.findUnique({
    where: { id: job.targetId },
  });
  if (!exportJob || exportJob.status === "expired") {
    await completeLifecycleJob(job.id, { result: "cancelled", reason: "export expired" });
    return;
  }
  if (exportJob.status === "ready" && exportJob.storageKey) {
    await completeLifecycleJob(job.id, { result: "completed", reused: true });
    return;
  }

  await prisma.dataExportJob.update({
    where: { id: exportJob.id },
    data: { status: "processing", error: null },
  });
  const sections = Array.isArray(exportJob.requestedSections)
    ? exportJob.requestedSections.filter(
        (section): section is string => typeof section === "string",
      )
    : [];
  try {
    const payload = await buildPayload(exportJob.userId, sections);
    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const encrypted = encryptBuffer(plaintext);
    const storageKey = `exports/${exportJob.userId}/${exportJob.id}.json.enc`;
    await getStorageAdapter().putObject({
      key: storageKey,
      body: encrypted.ciphertext,
      contentType: "application/octet-stream",
      contentLength: encrypted.ciphertext.length,
    });
    await prisma.dataExportJob.update({
      where: { id: exportJob.id },
      data: {
        status: "ready",
        payload: Prisma.JsonNull,
        storageKey,
        encryptionIv: encrypted.iv,
        encryptionAuthTag: encrypted.authTag,
        encryptionKeyVersion: encrypted.keyVersion,
        sizeBytes: encrypted.ciphertext.length,
        completedAt: new Date(),
      },
    });
    await recordAuditEvent({
      actorId: exportJob.userId,
      action: "data.export_created",
      targetType: "data_export",
      targetId: exportJob.id,
      metadata: { sections, encryptedAtRest: true },
    });
    await completeLifecycleJob(job.id, {
      result: "completed",
      sizeBytes: encrypted.ciphertext.length,
      encryptedAtRest: true,
    });
  } catch (error) {
    await prisma.dataExportJob.update({
      where: { id: exportJob.id },
      data: {
        status: "failed",
        error: error instanceof Error ? error.message.slice(0, 500) : "Export failed",
      },
    });
    throw error;
  }
}

export async function listExports(userId: string): Promise<DataExportJobDTO[]> {
  const jobs = await prisma.dataExportJob.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  return jobs.map(toDTO);
}

async function requireExport(userId: string, exportId: string) {
  const job = await prisma.dataExportJob.findFirst({
    where: { id: exportId, userId },
  });
  if (!job) throw new NotFoundError("Export not found");
  if (job.expiresAt <= new Date() && job.status === "ready") {
    if (job.storageKey) {
      await getStorageAdapter().deleteObject(job.storageKey).catch(() => undefined);
    }
    return prisma.dataExportJob.update({
      where: { id: job.id },
      data: {
        status: "expired",
        payload: Prisma.JsonNull,
        storageKey: null,
        encryptionIv: null,
        encryptionAuthTag: null,
        encryptionKeyVersion: null,
        downloadTokenHash: null,
        downloadTokenExpiresAt: null,
      },
    });
  }
  return job;
}

export async function getExport(
  userId: string,
  exportId: string,
): Promise<DataExportJobDTO> {
  return toDTO(await requireExport(userId, exportId));
}

export async function issueExportDownloadToken(userId: string, exportId: string) {
  const job = await requireExport(userId, exportId);
  if (job.status !== "ready" || !job.storageKey) {
    throw new NotFoundError("Export download is not available");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DOWNLOAD_TOKEN_TTL_MS);
  await prisma.dataExportJob.update({
    where: { id: job.id },
    data: {
      downloadTokenHash: hashToken(token),
      downloadTokenExpiresAt: expiresAt,
    },
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function downloadExport(
  userId: string,
  exportId: string,
  token: string,
): Promise<Buffer> {
  const job = await requireExport(userId, exportId);
  if (
    job.status !== "ready" ||
    !job.storageKey ||
    !job.encryptionIv ||
    !job.encryptionAuthTag ||
    job.encryptionKeyVersion === null ||
    job.downloadTokenHash !== hashToken(token) ||
    !job.downloadTokenExpiresAt ||
    job.downloadTokenExpiresAt <= new Date()
  ) {
    throw new NotFoundError("Export download is not available");
  }
  const ciphertext = await getStorageAdapter().getObjectBuffer(job.storageKey);
  const plaintext = decryptBuffer({
    ciphertext,
    iv: job.encryptionIv,
    authTag: job.encryptionAuthTag,
    keyVersion: job.encryptionKeyVersion,
  });
  await prisma.$transaction([
    prisma.dataExportJob.update({
      where: { id: job.id },
      data: { downloadTokenHash: null, downloadTokenExpiresAt: null },
    }),
    prisma.auditEvent.create({
      data: {
        actorId: userId,
        action: "data.export_downloaded",
        targetType: "data_export",
        targetId: job.id,
        metadata: { oneTimeToken: true },
      },
    }),
  ]);
  return plaintext;
}
