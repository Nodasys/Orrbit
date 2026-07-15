export const BUILTIN_INSTANCE_ROLE_KEYS = {
  OWNER: "owner",
  ADMINISTRATOR: "administrator",
  MEMBER: "member",
} as const;

export type BuiltinInstanceRoleKey =
  (typeof BUILTIN_INSTANCE_ROLE_KEYS)[keyof typeof BUILTIN_INSTANCE_ROLE_KEYS];

/** Highest position wins for hierarchy comparisons. */
export const INSTANCE_ROLE_POSITIONS = {
  [BUILTIN_INSTANCE_ROLE_KEYS.OWNER]: 1_000_000,
  [BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR]: 900_000,
  [BUILTIN_INSTANCE_ROLE_KEYS.MEMBER]: 100,
} as const;
