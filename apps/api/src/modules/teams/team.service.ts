import type { CreateTeamInput, TeamDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toTeamDTO } from "../../lib/mappers.js";
import {
  requireWorkspaceMembership,
  requireWorkspaceUsers,
} from "../../lib/permissions.js";

const teamUserSelect = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  company: true,
  location: true,
} as const;

const teamInclude = {
  members: {
    orderBy: { createdAt: "asc" as const },
    include: { user: { select: teamUserSelect } },
  },
} as const;

export async function listTeams(
  userId: string,
  workspaceId: string,
): Promise<TeamDTO[]> {
  await requireWorkspaceMembership(userId, workspaceId);
  const teams = await prisma.team.findMany({
    where: { workspaceId, deletedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    include: teamInclude,
  });
  return teams.map(toTeamDTO);
}

export async function createTeam(
  userId: string,
  workspaceId: string,
  input: CreateTeamInput,
): Promise<TeamDTO> {
  await requireWorkspaceMembership(userId, workspaceId);
  await requireWorkspaceUsers(workspaceId, input.memberIds);

  const memberIds = [...new Set(input.memberIds)];
  const team = await prisma.team.create({
    data: {
      workspaceId,
      name: input.name,
      description: input.description ?? null,
      colorKey: input.colorKey,
      members: { create: memberIds.map((memberId) => ({ userId: memberId })) },
    },
    include: teamInclude,
  });
  return toTeamDTO(team);
}
