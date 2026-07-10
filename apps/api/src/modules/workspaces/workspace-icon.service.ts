import { createWriteStream, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import type { MultipartFile } from "@fastify/multipart";
import type { WorkspaceDTO } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { toWorkspaceDTO } from "../../lib/mappers.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";

export const WORKSPACE_ICON_MAX_BYTES = 2 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/webp", ".webp"],
]);

const iconDir = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../", env.STORAGE_LOCAL_DIR),
  "workspace-icons",
);

function ensureIconDir(): void {
  if (!existsSync(iconDir)) {
    mkdirSync(iconDir, { recursive: true });
  }
}

function iconFilename(workspaceId: string, extension: string): string {
  return `${workspaceId}${extension}`;
}

function buildIconUrl(filename: string): string {
  return `${publicBaseUrl}/uploads/workspace-icons/${filename}`;
}

function deleteExistingIcons(workspaceId: string): void {
  if (!existsSync(iconDir)) return;
  for (const name of readdirSync(iconDir)) {
    if (name.startsWith(workspaceId)) {
      unlinkSync(join(iconDir, name));
    }
  }
}

export async function uploadWorkspaceIcon(
  userId: string,
  workspaceId: string,
  file: MultipartFile,
): Promise<WorkspaceDTO> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE,
  );

  const mimeType = file.mimetype;
  const extension = ALLOWED_MIME_TYPES.get(mimeType);
  if (!extension) {
    throw new BadRequestError("Unsupported image type");
  }

  ensureIconDir();
  deleteExistingIcons(workspaceId);

  const filename = iconFilename(workspaceId, extension);
  const destination = join(iconDir, filename);
  await pipeline(file.file, createWriteStream(destination));

  const iconUrl = buildIconUrl(filename);
  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  const workspace = await prisma.workspace.update({
    where: { id: workspaceId },
    data: { iconUrl },
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.icon_changed",
    targetType: "workspace",
    targetId: workspaceId,
  });

  return toWorkspaceDTO(workspace, membership.role);
}

export async function removeWorkspaceIcon(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceDTO> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE,
  );

  deleteExistingIcons(workspaceId);
  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  const workspace = await prisma.workspace.update({
    where: { id: workspaceId },
    data: { iconUrl: null },
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.icon_removed",
    targetType: "workspace",
    targetId: workspaceId,
  });

  return toWorkspaceDTO(workspace, membership.role);
}
