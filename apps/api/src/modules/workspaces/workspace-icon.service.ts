import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MultipartFile } from "@fastify/multipart";
import type { WorkspaceDTO } from "@orrbit/shared";
import { IMAGE_PROCESSED_MAX_BYTES, WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError } from "../../lib/errors.js";
import {
  readMultipartBuffer,
  validateUploadedImageBuffer,
} from "../../lib/image-upload.js";
import { prisma } from "../../lib/prisma.js";
import { toWorkspaceDTO } from "../../lib/mappers.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";

export const WORKSPACE_ICON_MAX_BYTES = IMAGE_PROCESSED_MAX_BYTES;

const ICON_RULES = {
  maxBytes: WORKSPACE_ICON_MAX_BYTES,
  minWidth: 128,
  minHeight: 128,
  maxWidth: 2048,
  maxHeight: 2048,
};

const iconDir = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../", env.STORAGE_LOCAL_DIR),
  "workspace-icons",
);

function ensureIconDir(): void {
  if (!existsSync(iconDir)) {
    mkdirSync(iconDir, { recursive: true });
  }
}

function buildIconUrl(filename: string, version: string): string {
  return `${publicBaseUrl}/uploads/workspace-icons/${filename}?v=${version}`;
}

function deleteIconsExcept(workspaceId: string, keepFilename: string): void {
  if (!existsSync(iconDir)) return;
  for (const name of readdirSync(iconDir)) {
    if (name.startsWith(workspaceId) && name !== keepFilename) {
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

  if (file.file.truncated) {
    throw new BadRequestError(
      `Icon must be at most ${WORKSPACE_ICON_MAX_BYTES / (1024 * 1024)} MB`,
    );
  }

  const buffer = await readMultipartBuffer(file);
  const validated = validateUploadedImageBuffer(buffer, file.mimetype, ICON_RULES);

  ensureIconDir();
  const version = Date.now().toString();
  const filename = `${workspaceId}-${randomUUID()}${validated.extension}`;
  const destination = join(iconDir, filename);
  writeFileSync(destination, buffer);

  const iconUrl = buildIconUrl(filename, version);
  let workspace;
  try {
    workspace = await prisma.workspace.update({
      where: { id: workspaceId },
      data: { iconUrl },
    });
  } catch (error) {
    if (existsSync(destination)) unlinkSync(destination);
    throw error;
  }

  deleteIconsExcept(workspaceId, filename);

  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.icon_changed",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: {
      width: validated.width,
      height: validated.height,
      format: validated.extension.replace(".", ""),
      sizeBytes: validated.sizeBytes,
    },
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

  deleteIconsExcept(workspaceId, "");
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
