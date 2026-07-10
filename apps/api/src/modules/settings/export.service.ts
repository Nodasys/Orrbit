import type { DataExportJobDTO, ExportSectionsInput } from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { NotFoundError } from "../../lib/errors.js";
import { recordAuditEvent } from "./audit.service.js";

const EXPORT_EXPIRY_MS = 24 * 60 * 60 * 1_000;
const RECORD_LIMIT = 500;

function toDTO(job: {
  id: string;
  status: "pending" | "ready" | "failed" | "expired";
  requestedSections: Prisma.JsonValue;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  payload: Prisma.JsonValue | null;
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
      job.status === "ready" && job.expiresAt > new Date() && job.payload !== null,
  };
}

async function buildPayload(userId: string, sections: string[]) {
  const payload: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    limits: { recordsPerSection: RECORD_LIMIT },
  };

  if (sections.includes("account") || sections.includes("profile")) {
    const user = await prisma.user.findUniqueOrThrow({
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
    });
    payload.account = user;
  }

  if (sections.includes("messages")) {
    const [channelRows, conversationRows] = await Promise.all([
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
    };
  }

  if (sections.includes("files")) {
    payload.files = await prisma.attachment.findMany({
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
    });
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
  const job = await prisma.dataExportJob.create({
    data: {
      userId,
      requestedSections: input.sections,
      expiresAt: new Date(Date.now() + EXPORT_EXPIRY_MS),
    },
  });
  try {
    const payload = await buildPayload(userId, input.sections);
    const ready = await prisma.dataExportJob.update({
      where: { id: job.id },
      data: { status: "ready", payload },
    });
    await recordAuditEvent({
      actorId: userId,
      action: "data.export_created",
      targetType: "data_export",
      targetId: job.id,
      metadata: { sections: input.sections },
    });
    return toDTO(ready);
  } catch (error) {
    const failed = await prisma.dataExportJob.update({
      where: { id: job.id },
      data: {
        status: "failed",
        error: error instanceof Error ? error.message.slice(0, 500) : "Export failed",
      },
    });
    return toDTO(failed);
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
    return prisma.dataExportJob.update({
      where: { id: job.id },
      data: { status: "expired", payload: Prisma.JsonNull },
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

export async function downloadExport(userId: string, exportId: string) {
  const job = await requireExport(userId, exportId);
  if (job.status !== "ready" || !job.payload) {
    throw new NotFoundError("Export download is not available");
  }
  return job.payload;
}
