import type { InstancePermission } from "../constants/instance-permissions.js";

export interface InstanceRoleDTO {
  id: string;
  builtInKey: string | null;
  name: string;
  description: string | null;
  color: string;
  position: number;
  permissions: Record<string, boolean>;
  isBuiltIn: boolean;
  isManaged: boolean;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface InstanceMemberDTO {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  avatarUrl: string | null;
  isInstanceOwner: boolean;
  disabledAt: string | null;
  accountState: import("./dto.js").UserDTO["accountState"];
  lastSeenAt: string | null;
  lastLoginAt: string | null;
  roles: InstanceRoleDTO[];
  highestRole: InstanceRoleDTO | null;
  createdAt: string;
}

export interface InstancePermissionsDTO {
  isInstanceOwner: boolean;
  permissions: InstancePermission[];
  highestRole: InstanceRoleDTO | null;
}

export interface TransferOwnershipInputDTO {
  targetUserId: string;
  password: string;
  confirmation: string;
}
