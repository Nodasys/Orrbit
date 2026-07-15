# Orrbit authorization architecture

## Previous model (before this change)

| Layer | Mechanism |
|-------|-----------|
| Instance | `User.isInstanceOwner` boolean only |
| Setup | “Administrator account” with auto-generated username from email |
| Updates | `isUpdateAdministrator()` — env allowlist OR any workspace owner |
| Workspace | `WorkspaceMember.role` enum + optional custom role JSON |

There was no instance-level role or permission registry. Admin checks were scattered.

## New Discord-like model

| Concept | Implementation |
|---------|----------------|
| User accounts | Single `User` model for everyone |
| Ownership | `User.isInstanceOwner` (max one active owner via partial unique index) |
| Roles | `InstanceRole` with hierarchy (`position`) |
| Assignments | `InstanceRoleAssignment` (many roles per user) |
| Permissions | Registry in `packages/shared/src/constants/instance-permissions.ts` |
| Resolution | `packages/shared/src/utils/instance-authorization.ts` + API loader |

Built-in roles: **Owner**, **Administrator**, **Member** (plus custom roles).

The owner automatically receives **all** permissions, including newly added ones.

## Username bug — root cause

**Symptom:** “A record with these values already exists” during account creation.

**Root cause:**

1. Uncaught Prisma `P2002` unique constraint errors mapped to a generic message in the global error handler.
2. Setup auto-generated usernames from email without `validateUsernameFormat()` (collisions, reserved names).
3. Setup update path could change email without a uniqueness pre-check.
4. Race between username availability pre-check and `user.create()`.

**Fix:**

- Field-specific P2002 mapping in `apps/api/src/lib/prisma-errors.ts`
- Setup requires explicit **username** with shared validation
- Transactional first-account creation with Owner role assignment
- Idempotent resume when `administratorUserId` already exists

## Database structure

### User (extended)

- `username`, `usernameNormalized` (case-insensitive unique)
- `displayName` (not unique)
- `email` (unique, lowercase)
- `isInstanceOwner`
- `instancePermissionOverrides` (JSON, optional per-user overrides)
- `lastLoginAt`

### InstanceRole

- `id`, `builtInKey`, `name`, `description`, `color`, `position`
- `permissions` (JSON map)
- `isBuiltIn`, `isManaged`

### InstanceRoleAssignment

- `userId` + `roleId` (unique pair)

## Permission registry

See `INSTANCE_PERMISSIONS` in `packages/shared/src/constants/instance-permissions.ts`.

Groups: General, Members, Roles, Infrastructure, Content, Audit, Ownership.

## Role hierarchy rules

- Higher `position` = higher in hierarchy
- Owner is always highest (position 1000)
- Users may only manage roles/users below their highest manageable role
- Owner role cannot be assigned, edited, deleted, or reordered below others
- Owner role grants all permissions dynamically

## Account creation transaction (first-run)

Within a single Prisma transaction:

1. Create `User` with normalized username and email
2. Set `isInstanceOwner = true`
3. Assign Owner built-in role
4. Link `Installation.administratorUserId`
5. Advance installation state

If `administratorUserId` already exists, resume instead of creating a duplicate.

## Username normalization

Shared function `validateUsernameFormat()`:

1. Trim leading/trailing whitespace
2. Normalize Unicode safely
3. Lowercase for comparison (`usernameNormalized`)
4. Validate length, charset, reserved names
5. Database unique index on `usernameNormalized` is authoritative

## Field-specific API errors

```json
{
  "error": {
    "code": "USERNAME_ALREADY_USED",
    "field": "username",
    "message": "This username is already in use."
  }
}
```

## Migration procedure

Migration: `20260715120000_instance_authorization`

1. Create `InstanceRole` and `InstanceRoleAssignment` tables
2. Seed Owner, Administrator, Member roles
3. Assign Owner role to users with `isInstanceOwner = true`
4. Assign Member role to users without role assignments
5. Add partial unique index: one active owner (`isInstanceOwner = true`)

**Deterministic owner rule:** existing `isInstanceOwner = true` users become Owner. If multiple exist (should not), migration uses database order; only one owner index prevents duplicates going forward.

## Commands

```powershell
npm run build:shared
cd apps/api
npm run prisma:generate
npm run prisma:migrate
npm run test:instance-auth
npm run test:installation
npm run test:shared
```

## Confirmations

- Display names are **not** unique (no unique constraint)
- First account is a normal user with Owner role and `isInstanceOwner = true`
- Backend enforces permissions on all `/api/instance/*` operations
- Frontend permission checks are UX-only (settings nav, button visibility)
