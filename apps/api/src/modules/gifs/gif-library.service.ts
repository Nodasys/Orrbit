import { createHash } from "node:crypto";
import type { MultipartFile } from "@fastify/multipart";
import type { UpdateWorkspaceGifInput, WorkspaceGifDTO, WorkspaceGifPageDTO } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS, hasWorkspacePermission } from "@orrbit/shared";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireWorkspaceMembership, requireWorkspacePermission } from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import {
  localGifStorage,
  validateGifSignature,
} from "./gif-media-storage.js";
import { libraryFileUrl } from "./providers/internal.provider.js";
import { resolveGifContext } from "./providers/resolve.js";

const MAX_GIF_BYTES = 8 * 1024 * 1024;
const MAX_UPLOADS_PER_USER_PER_DAY = 20;
const ALLOWED_MIME = new Set(["image/gif", "image/webp"]);

async function readUploadBuffer(file: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.file) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

function toWorkspaceGifDTO(
  workspaceId: string,
  item: {
    id: string;
    title: string | null;
    tags: string[];
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    useCount: number;
    isApproved: boolean;
    createdAt: Date;
    uploadedById: string;
  },
): WorkspaceGifDTO {
  const fileUrl = libraryFileUrl(workspaceId, item.id);
  return {
    id: item.id,
    title: item.title,
    tags: item.tags,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    width: item.width,
    height: item.height,
    useCount: item.useCount,
    isApproved: item.isApproved,
    createdAt: item.createdAt.toISOString(),
    uploadedById: item.uploadedById,
    previewUrl: fileUrl,
    originalUrl: fileUrl,
  };
}

async function getStorageUsedBytes(workspaceId: string): Promise<number> {
  const aggregate = await prisma.workspaceGif.aggregate({
    where: { workspaceId, deletedAt: null },
    _sum: { sizeBytes: true },
  });
  return aggregate._sum.sizeBytes ?? 0;
}

export async function listWorkspaceGifs(
  userId: string,
  workspaceId: string,
  query: { q?: string; cursor?: string; limit?: number },
): Promise<WorkspaceGifPageDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const limit = query.limit ?? 24;
  const where = {
    workspaceId,
    deletedAt: null,
    isApproved: true,
    ...(query.q?.trim()
      ? {
          OR: [
            { title: { contains: query.q.trim(), mode: "insensitive" as const } },
            { tags: { has: query.q.trim().toLowerCase() } },
          ],
        }
      : {}),
  };

  const rows = await prisma.workspaceGif.findMany({
    where,
    orderBy: [{ useCount: "desc" }, { createdAt: "desc" }],
    take: limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    select: {
      id: true,
      title: true,
      tags: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      useCount: true,
      isApproved: true,
      createdAt: true,
      uploadedById: true,
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    items: page.map((item) => toWorkspaceGifDTO(workspaceId, item)),
    nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
  };
}

export async function uploadWorkspaceGif(
  userId: string,
  workspaceId: string,
  file: MultipartFile,
  title?: string | null,
): Promise<WorkspaceGifDTO> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  const context = await resolveGifContext(workspaceId);
  if (!context.gifsEnabled || context.configuredMode === "disabled") {
    throw new ForbiddenError("GIF uploads are disabled in this workspace");
  }
  if (!context.uploadsEnabled) {
    throw new ForbiddenError("Custom GIF uploads are disabled in this workspace");
  }
  if (
    !hasWorkspacePermission(membership.role, null, WORKSPACE_PERMISSIONS.UPLOAD_GIFS) &&
    !hasWorkspacePermission(membership.role, null, WORKSPACE_PERMISSIONS.MANAGE_GIFS)
  ) {
    throw new ForbiddenError("You do not have permission to upload GIFs");
  }
  if (!ALLOWED_MIME.has(file.mimetype)) {
    throw new BadRequestError("Only GIF and WebP files are supported");
  }

  const buffer = await readUploadBuffer(file);
  if (buffer.length > MAX_GIF_BYTES) {
    throw new BadRequestError("GIF file is too large (max 8 MB)");
  }
  if (!validateGifSignature(buffer, file.mimetype)) {
    throw new BadRequestError("Invalid GIF file content");
  }

  const since = new Date(Date.now() - 86_400_000);
  const uploadsToday = await prisma.workspaceGif.count({
    where: { workspaceId, uploadedById: userId, createdAt: { gte: since }, deletedAt: null },
  });
  if (uploadsToday >= MAX_UPLOADS_PER_USER_PER_DAY) {
    throw new BadRequestError("Daily upload limit reached");
  }

  const usedBytes = await getStorageUsedBytes(workspaceId);
  const limitBytes = Number(context.settings.internalStorageLimitBytes);
  if (usedBytes + buffer.length > limitBytes) {
    throw new BadRequestError("Workspace GIF storage limit reached");
  }

  const checksum = createHash("sha256").update(buffer).digest("hex");
  const duplicate = await prisma.workspaceGif.findFirst({
    where: { workspaceId, checksum, deletedAt: null },
    select: { id: true },
  });
  if (duplicate) {
    throw new BadRequestError("This GIF already exists in the workspace library");
  }

  const ext = file.mimetype === "image/webp" ? "webp" : "gif";
  const stored = localGifStorage.save(workspaceId, buffer, ext);
  const isApproved = !context.settings.requireApproval;

  const item = await prisma.workspaceGif.create({
    data: {
      workspaceId,
      title: title?.trim().slice(0, 200) ?? null,
      storagePath: stored.storagePath,
      mimeType: file.mimetype,
      sizeBytes: stored.sizeBytes,
      checksum: stored.checksum,
      isApproved,
      uploadedById: userId,
    },
    select: {
      id: true,
      title: true,
      tags: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      useCount: true,
      isApproved: true,
      createdAt: true,
      uploadedById: true,
    },
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.gif.uploaded",
    targetType: "workspace_gif",
    targetId: item.id,
    metadata: { sizeBytes: item.sizeBytes, isApproved: item.isApproved },
  });

  return toWorkspaceGifDTO(workspaceId, item);
}

export async function updateWorkspaceGif(
  userId: string,
  workspaceId: string,
  gifId: string,
  input: UpdateWorkspaceGifInput,
): Promise<WorkspaceGifDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_GIFS);
  const item = await prisma.workspaceGif.findFirst({
    where: { id: gifId, workspaceId, deletedAt: null },
    select: { id: true },
  });
  if (!item) throw new NotFoundError("GIF not found");

  const updated = await prisma.workspaceGif.update({
    where: { id: gifId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
    },
    select: {
      id: true,
      title: true,
      tags: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      useCount: true,
      isApproved: true,
      createdAt: true,
      uploadedById: true,
    },
  });
  return toWorkspaceGifDTO(workspaceId, updated);
}

export async function approveWorkspaceGif(
  userId: string,
  workspaceId: string,
  gifId: string,
): Promise<WorkspaceGifDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_GIFS);
  const updated = await prisma.workspaceGif.update({
    where: { id: gifId },
    data: { isApproved: true },
    select: {
      id: true,
      title: true,
      tags: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      useCount: true,
      isApproved: true,
      createdAt: true,
      uploadedById: true,
    },
  });
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.gif.approved",
    targetType: "workspace_gif",
    targetId: gifId,
  });
  return toWorkspaceGifDTO(workspaceId, updated);
}

export async function getWorkspaceGifFile(
  userId: string,
  workspaceId: string,
  gifId: string,
): Promise<{ stream: ReturnType<typeof localGifStorage.createReadStream>; mimeType: string; title: string | null }> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const item = await prisma.workspaceGif.findFirst({
    where: { id: gifId, workspaceId, deletedAt: null, isApproved: true },
    select: { storagePath: true, mimeType: true, title: true },
  });
  if (!item) throw new NotFoundError("GIF not found");

  return {
    stream: localGifStorage.createReadStream(workspaceId, item.storagePath),
    mimeType: item.mimeType,
    title: item.title,
  };
}

export async function deleteWorkspaceGif(
  userId: string,
  workspaceId: string,
  gifId: string,
): Promise<void> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_GIFS);
  const item = await prisma.workspaceGif.findFirst({
    where: { id: gifId, workspaceId, deletedAt: null },
    select: { id: true, storagePath: true },
  });
  if (!item) throw new NotFoundError("GIF not found");

  await prisma.workspaceGif.update({
    where: { id: item.id },
    data: { deletedAt: new Date() },
  });
  localGifStorage.remove(workspaceId, item.storagePath);
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.gif.deleted",
    targetType: "workspace_gif",
    targetId: gifId,
  });
}

export async function recordInternalGifUse(workspaceId: string, gifId: string): Promise<void> {
  await prisma.workspaceGif.updateMany({
    where: { id: gifId, workspaceId, deletedAt: null },
    data: { useCount: { increment: 1 } },
  });
}

export async function assertInternalGifExists(
  workspaceId: string,
  gifId: string,
): Promise<void> {
  const item = await prisma.workspaceGif.findFirst({
    where: { id: gifId, workspaceId, deletedAt: null, isApproved: true },
    select: { id: true },
  });
  if (!item) throw new NotFoundError("GIF not found in workspace library");
}

export { getStorageUsedBytes };
