import type { CreateLabelInput, LabelDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toLabelDTO } from "../../lib/mappers.js";
import { requireWorkspaceMembership } from "../../lib/permissions.js";

export async function listLabels(
  userId: string,
  workspaceId: string,
): Promise<LabelDTO[]> {
  await requireWorkspaceMembership(userId, workspaceId);
  const labels = await prisma.label.findMany({
    where: { workspaceId, deletedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return labels.map(toLabelDTO);
}

export async function createLabel(
  userId: string,
  workspaceId: string,
  input: CreateLabelInput,
): Promise<LabelDTO> {
  await requireWorkspaceMembership(userId, workspaceId);
  const label = await prisma.label.create({
    data: { workspaceId, name: input.name, colorKey: input.colorKey },
  });
  return toLabelDTO(label);
}
