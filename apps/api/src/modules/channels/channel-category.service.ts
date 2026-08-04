import {
  type ChannelCategoryDTO,
  type ChannelCategoryInput,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { requireWorkspaceMembership, requireWorkspacePermission } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";

export async function listChannelCategories(
  userId: string,
  workspaceId: string,
): Promise<ChannelCategoryDTO[]> {
  await requireWorkspaceMembership(userId, workspaceId);
  const rows = await prisma.channelCategory.findMany({
    where: { workspaceId },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toDTO);
}

export async function createChannelCategory(
  userId: string,
  workspaceId: string,
  input: ChannelCategoryInput,
): Promise<ChannelCategoryDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  return toDTO(await prisma.channelCategory.create({ data: { workspaceId, ...input } }));
}

export async function updateChannelCategory(
  userId: string,
  categoryId: string,
  input: ChannelCategoryInput,
): Promise<ChannelCategoryDTO> {
  const row = await prisma.channelCategory.findUniqueOrThrow({ where: { id: categoryId } });
  await requireWorkspacePermission(userId, row.workspaceId, WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  return toDTO(await prisma.channelCategory.update({ where: { id: categoryId }, data: input }));
}

export async function deleteChannelCategory(userId: string, categoryId: string): Promise<void> {
  const row = await prisma.channelCategory.findUniqueOrThrow({ where: { id: categoryId } });
  await requireWorkspacePermission(userId, row.workspaceId, WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  await prisma.channelCategory.delete({ where: { id: categoryId } });
}

function toDTO(row: {
  id: string;
  workspaceId: string;
  name: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}): ChannelCategoryDTO {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
