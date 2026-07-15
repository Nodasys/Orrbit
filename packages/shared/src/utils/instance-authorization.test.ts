import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ALL_INSTANCE_PERMISSIONS,
  BUILTIN_INSTANCE_ROLE_KEYS,
  INSTANCE_PERMISSIONS,
  canAssignRole,
  canManageRole,
  canManageUser,
  hasPermission,
  resolveEffectivePermissions,
} from "@orrbit/shared";

function role(
  builtInKey: string | null,
  position: number,
  permissions: Record<string, boolean> = {},
) {
  return {
    id: builtInKey ?? `role-${position}`,
    builtInKey,
    name: builtInKey ?? "Custom",
    position,
    permissions,
    isBuiltIn: builtInKey !== null,
    isManaged: builtInKey !== null,
  };
}

describe("instance authorization resolver", () => {
  test("owner receives every permission including newly introduced ones", () => {
    const owner = { id: "owner", isInstanceOwner: true, roles: [] };
    const effective = resolveEffectivePermissions(owner);
    assert.equal(effective.size, ALL_INSTANCE_PERMISSIONS.length);
    assert.ok(hasPermission(owner, INSTANCE_PERMISSIONS.TRANSFER_OWNERSHIP));
  });

  test("administrator cannot manage owner", () => {
    const admin = {
      id: "admin",
      isInstanceOwner: false,
      roles: [
        role(BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR, 900, {
          [INSTANCE_PERMISSIONS.MANAGE_USERS]: true,
        }),
      ],
    };
    const owner = {
      id: "owner",
      isInstanceOwner: true,
      roles: [role(BUILTIN_INSTANCE_ROLE_KEYS.OWNER, 1000, {})],
    };
    assert.equal(canManageUser(admin, owner), false);
  });

  test("role manager cannot manage a higher role", () => {
    const manager = {
      id: "manager",
      isInstanceOwner: false,
      roles: [
        role(null, 300, {
          [INSTANCE_PERMISSIONS.MANAGE_ROLES]: true,
        }),
      ],
    };
    const higherRole = role(BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR, 900, {});
    assert.equal(canManageRole(manager, higherRole), false);
  });

  test("user cannot assign owner role", () => {
    const admin = {
      id: "admin",
      isInstanceOwner: false,
      roles: [
        role(BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR, 900, {
          [INSTANCE_PERMISSIONS.ASSIGN_ROLES]: true,
        }),
      ],
    };
    const ownerRole = role(BUILTIN_INSTANCE_ROLE_KEYS.OWNER, 1000, {});
    assert.equal(canAssignRole(admin, ownerRole), false);
  });
});
