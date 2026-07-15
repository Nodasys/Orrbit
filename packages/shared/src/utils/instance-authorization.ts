import {
  ADMINISTRATOR_DEFAULT_PERMISSIONS,
  ALL_INSTANCE_PERMISSIONS,
  INSTANCE_PERMISSIONS,
  MEMBER_DEFAULT_PERMISSIONS,
  type InstancePermission,
} from "../constants/instance-permissions.js";
import { BUILTIN_INSTANCE_ROLE_KEYS } from "../constants/instance-roles.js";

export interface InstanceRoleSnapshot {
  id: string;
  builtInKey: string | null;
  name: string;
  position: number;
  permissions: Record<string, boolean>;
  isBuiltIn: boolean;
  isManaged: boolean;
}

export interface InstanceAuthSubject {
  id: string;
  isInstanceOwner: boolean;
  disabledAt?: Date | string | null;
  deletedAt?: Date | string | null;
  instancePermissionOverrides?: Record<string, boolean> | null;
  roles: InstanceRoleSnapshot[];
}

function rolePermissions(role: InstanceRoleSnapshot): Set<string> {
  const keys = Object.entries(role.permissions)
    .filter(([, enabled]) => enabled === true)
    .map(([key]) => key);
  return new Set(keys);
}

export function getHighestRole(subject: InstanceAuthSubject): InstanceRoleSnapshot | null {
  if (subject.roles.length === 0) return null;
  return [...subject.roles].sort((a, b) => b.position - a.position)[0] ?? null;
}

export function resolveEffectivePermissions(subject: InstanceAuthSubject): Set<string> {
  if (subject.isInstanceOwner) {
    return new Set(ALL_INSTANCE_PERMISSIONS);
  }

  const effective = new Set<string>();
  for (const role of subject.roles) {
    for (const permission of rolePermissions(role)) {
      effective.add(permission);
    }
  }

  if (subject.instancePermissionOverrides) {
    for (const [permission, enabled] of Object.entries(subject.instancePermissionOverrides)) {
      if (enabled) effective.add(permission);
      else effective.delete(permission);
    }
  }

  return effective;
}

export function hasPermission(
  subject: InstanceAuthSubject,
  permission: InstancePermission | string,
): boolean {
  return resolveEffectivePermissions(subject).has(permission);
}

export function hasAnyPermission(
  subject: InstanceAuthSubject,
  permissions: readonly string[],
): boolean {
  const effective = resolveEffectivePermissions(subject);
  return permissions.some((permission) => effective.has(permission));
}

export function hasAllPermissions(
  subject: InstanceAuthSubject,
  permissions: readonly string[],
): boolean {
  const effective = resolveEffectivePermissions(subject);
  return permissions.every((permission) => effective.has(permission));
}

export function canManageRole(actor: InstanceAuthSubject, role: InstanceRoleSnapshot): boolean {
  if (role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER) return false;
  if (role.isManaged && role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR) {
    return actor.isInstanceOwner;
  }
  const actorHighest = getHighestRole(actor)?.position ?? 0;
  return actorHighest > role.position && hasPermission(actor, INSTANCE_PERMISSIONS.MANAGE_ROLES);
}

export function canAssignRole(actor: InstanceAuthSubject, role: InstanceRoleSnapshot): boolean {
  if (role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER) return false;
  const actorHighest = getHighestRole(actor)?.position ?? 0;
  return actorHighest > role.position && hasPermission(actor, INSTANCE_PERMISSIONS.ASSIGN_ROLES);
}

export function canManageUser(actor: InstanceAuthSubject, target: InstanceAuthSubject): boolean {
  if (target.isInstanceOwner) return false;
  if (actor.id === target.id) return false;
  const actorHighest = getHighestRole(actor)?.position ?? 0;
  const targetHighest = getHighestRole(target)?.position ?? 0;
  return actorHighest > targetHighest && hasPermission(actor, INSTANCE_PERMISSIONS.MANAGE_USERS);
}

export function builtInRoleDefaultPermissions(
  builtInKey: string,
): InstancePermission[] {
  switch (builtInKey) {
    case BUILTIN_INSTANCE_ROLE_KEYS.OWNER:
      return [...ALL_INSTANCE_PERMISSIONS];
    case BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR:
      return [...ADMINISTRATOR_DEFAULT_PERMISSIONS];
    case BUILTIN_INSTANCE_ROLE_KEYS.MEMBER:
    default:
      return [...MEMBER_DEFAULT_PERMISSIONS];
  }
}
