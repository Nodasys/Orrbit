import {
  BUILTIN_INSTANCE_ROLE_KEYS,
  INSTANCE_ROLE_POSITIONS,
  ADMINISTRATOR_DEFAULT_PERMISSIONS,
  MEMBER_DEFAULT_PERMISSIONS,
  ALL_INSTANCE_PERMISSIONS,
  permissionRecord,
  type InstancePermission,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

const BUILTIN_ROLE_DEFINITIONS = [
  {
    builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.OWNER,
    name: "Owner",
    description: "Full control of this Orrbit instance.",
    color: "#f97316",
    position: INSTANCE_ROLE_POSITIONS.owner,
    permissions: permissionRecord(ALL_INSTANCE_PERMISSIONS),
    isBuiltIn: true,
    isManaged: true,
  },
  {
    builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR,
    name: "Administrator",
    description: "Manage members, settings, backups, and updates.",
    color: "#6366f1",
    position: INSTANCE_ROLE_POSITIONS.administrator,
    permissions: permissionRecord(ADMINISTRATOR_DEFAULT_PERMISSIONS),
    isBuiltIn: true,
    isManaged: true,
  },
  {
    builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.MEMBER,
    name: "Member",
    description: "Use Orrbit with standard permissions.",
    color: "#64748b",
    position: INSTANCE_ROLE_POSITIONS.member,
    permissions: permissionRecord(MEMBER_DEFAULT_PERMISSIONS),
    isBuiltIn: true,
    isManaged: true,
  },
] as const;

export async function ensureBuiltinInstanceRoles(): Promise<void> {
  for (const role of BUILTIN_ROLE_DEFINITIONS) {
    await prisma.instanceRole.upsert({
      where: { builtInKey: role.builtInKey },
      create: {
        builtInKey: role.builtInKey,
        name: role.name,
        description: role.description,
        color: role.color,
        position: role.position,
        permissions: role.permissions,
        isBuiltIn: role.isBuiltIn,
        isManaged: role.isManaged,
      },
      update: {
        name: role.name,
        description: role.description,
        color: role.color,
        position: role.position,
        permissions: role.permissions,
        isBuiltIn: role.isBuiltIn,
        isManaged: role.isManaged,
      },
    });
  }
}

export async function getBuiltinRoleId(builtInKey: string): Promise<string> {
  const role = await prisma.instanceRole.findUnique({ where: { builtInKey } });
  if (!role) throw new Error(`Built-in role ${builtInKey} is missing`);
  return role.id;
}

export async function assignBuiltinRole(userId: string, builtInKey: string): Promise<void> {
  const roleId = await getBuiltinRoleId(builtInKey);
  await prisma.instanceRoleAssignment.upsert({
    where: { userId_roleId: { userId, roleId } },
    create: { userId, roleId },
    update: {},
  });
}

export async function migrateExistingOwnersToRoles(): Promise<void> {
  const owners = await prisma.user.findMany({
    where: { isInstanceOwner: true },
    select: { id: true },
  });
  for (const owner of owners) {
    await assignBuiltinRole(owner.id, BUILTIN_INSTANCE_ROLE_KEYS.OWNER);
  }

  const members = await prisma.user.findMany({
    where: {
      isInstanceOwner: false,
      deletedAt: null,
      instanceRoleAssignments: { none: {} },
    },
    select: { id: true },
  });
  for (const member of members) {
    await assignBuiltinRole(member.id, BUILTIN_INSTANCE_ROLE_KEYS.MEMBER);
  }
}

export async function bootstrapInstanceAuthorization(): Promise<void> {
  await ensureBuiltinInstanceRoles();
  await migrateExistingOwnersToRoles();
}

export function permissionsFromJson(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
    ),
  );
}

export function enabledPermissions(permissions: Record<string, boolean>): InstancePermission[] {
  return Object.entries(permissions)
    .filter(([, enabled]) => enabled)
    .map(([permission]) => permission as InstancePermission);
}
