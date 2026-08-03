export const INSTANCE_PERMISSIONS = {
  VIEW_INSTANCE: "view.instance",
  MANAGE_INSTANCE: "manage.instance",
  MANAGE_GENERAL_SETTINGS: "manage.general_settings",
  MANAGE_ADVANCED_SETTINGS: "manage.advanced_settings",
  MANAGE_NETWORK_SETTINGS: "manage.network_settings",
  MANAGE_STORAGE_SETTINGS: "manage.storage_settings",
  MANAGE_BACKUPS: "manage.backups",
  MANAGE_UPDATES: "manage.updates",
  VIEW_DIAGNOSTICS: "view.diagnostics",
  GENERATE_DIAGNOSTICS: "generate.diagnostics",
  VIEW_STATUS_MANAGEMENT: "view.status_management",
  MANAGE_STATUS_INCIDENTS: "manage.status_incidents",
  MANAGE_STATUS_MAINTENANCE: "manage.status_maintenance",
  VIEW_USERS: "view.users",
  INVITE_USERS: "invite.users",
  CREATE_USERS: "create.users",
  MANAGE_USERS: "manage.users",
  DISABLE_USERS: "disable.users",
  DELETE_USERS: "delete.users",
  MANAGE_USER_ROLES: "manage.user_roles",
  VIEW_ROLES: "view.roles",
  CREATE_ROLES: "create.roles",
  MANAGE_ROLES: "manage.roles",
  DELETE_ROLES: "delete.roles",
  ASSIGN_ROLES: "assign.roles",
  VIEW_CONTENT: "view.content",
  CREATE_CONTENT: "create.content",
  EDIT_OWN_CONTENT: "edit.own_content",
  EDIT_ALL_CONTENT: "edit.all_content",
  DELETE_OWN_CONTENT: "delete.own_content",
  DELETE_ALL_CONTENT: "delete.all_content",
  VIEW_AUDIT_LOG: "view.audit_log",
  TRANSFER_OWNERSHIP: "transfer.ownership",
} as const;

export type InstancePermission = (typeof INSTANCE_PERMISSIONS)[keyof typeof INSTANCE_PERMISSIONS];

export const ALL_INSTANCE_PERMISSIONS = Object.values(INSTANCE_PERMISSIONS);

export const INSTANCE_PERMISSION_GROUPS = [
  {
    id: "general",
    labelKey: "instancePermissions.groups.general",
    permissions: [
      INSTANCE_PERMISSIONS.VIEW_INSTANCE,
      INSTANCE_PERMISSIONS.MANAGE_INSTANCE,
      INSTANCE_PERMISSIONS.MANAGE_GENERAL_SETTINGS,
      INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS,
    ],
  },
  {
    id: "members",
    labelKey: "instancePermissions.groups.members",
    permissions: [
      INSTANCE_PERMISSIONS.VIEW_USERS,
      INSTANCE_PERMISSIONS.INVITE_USERS,
      INSTANCE_PERMISSIONS.CREATE_USERS,
      INSTANCE_PERMISSIONS.MANAGE_USERS,
      INSTANCE_PERMISSIONS.DISABLE_USERS,
      INSTANCE_PERMISSIONS.DELETE_USERS,
      INSTANCE_PERMISSIONS.MANAGE_USER_ROLES,
    ],
  },
  {
    id: "roles",
    labelKey: "instancePermissions.groups.roles",
    permissions: [
      INSTANCE_PERMISSIONS.VIEW_ROLES,
      INSTANCE_PERMISSIONS.CREATE_ROLES,
      INSTANCE_PERMISSIONS.MANAGE_ROLES,
      INSTANCE_PERMISSIONS.DELETE_ROLES,
      INSTANCE_PERMISSIONS.ASSIGN_ROLES,
    ],
  },
  {
    id: "infrastructure",
    labelKey: "instancePermissions.groups.infrastructure",
    permissions: [
      INSTANCE_PERMISSIONS.MANAGE_NETWORK_SETTINGS,
      INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS,
      INSTANCE_PERMISSIONS.MANAGE_BACKUPS,
      INSTANCE_PERMISSIONS.MANAGE_UPDATES,
      INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS,
      INSTANCE_PERMISSIONS.GENERATE_DIAGNOSTICS,
      INSTANCE_PERMISSIONS.VIEW_STATUS_MANAGEMENT,
      INSTANCE_PERMISSIONS.MANAGE_STATUS_INCIDENTS,
      INSTANCE_PERMISSIONS.MANAGE_STATUS_MAINTENANCE,
    ],
  },
  {
    id: "content",
    labelKey: "instancePermissions.groups.content",
    permissions: [
      INSTANCE_PERMISSIONS.VIEW_CONTENT,
      INSTANCE_PERMISSIONS.CREATE_CONTENT,
      INSTANCE_PERMISSIONS.EDIT_OWN_CONTENT,
      INSTANCE_PERMISSIONS.EDIT_ALL_CONTENT,
      INSTANCE_PERMISSIONS.DELETE_OWN_CONTENT,
      INSTANCE_PERMISSIONS.DELETE_ALL_CONTENT,
    ],
  },
  {
    id: "audit",
    labelKey: "instancePermissions.groups.audit",
    permissions: [INSTANCE_PERMISSIONS.VIEW_AUDIT_LOG],
  },
  {
    id: "ownership",
    labelKey: "instancePermissions.groups.ownership",
    permissions: [INSTANCE_PERMISSIONS.TRANSFER_OWNERSHIP],
  },
] as const;

export const MEMBER_DEFAULT_PERMISSIONS: InstancePermission[] = [
  INSTANCE_PERMISSIONS.VIEW_INSTANCE,
  INSTANCE_PERMISSIONS.VIEW_CONTENT,
  INSTANCE_PERMISSIONS.CREATE_CONTENT,
  INSTANCE_PERMISSIONS.EDIT_OWN_CONTENT,
  INSTANCE_PERMISSIONS.DELETE_OWN_CONTENT,
];

export const ADMINISTRATOR_DEFAULT_PERMISSIONS: InstancePermission[] =
  ALL_INSTANCE_PERMISSIONS.filter(
    (permission) => permission !== INSTANCE_PERMISSIONS.TRANSFER_OWNERSHIP,
  );

export function permissionRecord(
  permissions: readonly InstancePermission[],
): Record<string, boolean> {
  return Object.fromEntries(permissions.map((permission) => [permission, true]));
}

export const INSTANCE_PERMISSION_LABEL_KEYS: Record<InstancePermission, string> = {
  [INSTANCE_PERMISSIONS.VIEW_INSTANCE]: "instancePermissions.items.viewInstance",
  [INSTANCE_PERMISSIONS.MANAGE_INSTANCE]: "instancePermissions.items.manageInstance",
  [INSTANCE_PERMISSIONS.MANAGE_GENERAL_SETTINGS]: "instancePermissions.items.manageGeneralSettings",
  [INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS]:
    "instancePermissions.items.manageAdvancedSettings",
  [INSTANCE_PERMISSIONS.MANAGE_NETWORK_SETTINGS]: "instancePermissions.items.manageNetworkSettings",
  [INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS]: "instancePermissions.items.manageStorageSettings",
  [INSTANCE_PERMISSIONS.MANAGE_BACKUPS]: "instancePermissions.items.manageBackups",
  [INSTANCE_PERMISSIONS.MANAGE_UPDATES]: "instancePermissions.items.manageUpdates",
  [INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS]: "instancePermissions.items.viewDiagnostics",
  [INSTANCE_PERMISSIONS.GENERATE_DIAGNOSTICS]: "instancePermissions.items.generateDiagnostics",
  [INSTANCE_PERMISSIONS.VIEW_STATUS_MANAGEMENT]: "instancePermissions.items.viewStatusManagement",
  [INSTANCE_PERMISSIONS.MANAGE_STATUS_INCIDENTS]: "instancePermissions.items.manageStatusIncidents",
  [INSTANCE_PERMISSIONS.MANAGE_STATUS_MAINTENANCE]:
    "instancePermissions.items.manageStatusMaintenance",
  [INSTANCE_PERMISSIONS.VIEW_USERS]: "instancePermissions.items.viewUsers",
  [INSTANCE_PERMISSIONS.INVITE_USERS]: "instancePermissions.items.inviteUsers",
  [INSTANCE_PERMISSIONS.CREATE_USERS]: "instancePermissions.items.createUsers",
  [INSTANCE_PERMISSIONS.MANAGE_USERS]: "instancePermissions.items.manageUsers",
  [INSTANCE_PERMISSIONS.DISABLE_USERS]: "instancePermissions.items.disableUsers",
  [INSTANCE_PERMISSIONS.DELETE_USERS]: "instancePermissions.items.deleteUsers",
  [INSTANCE_PERMISSIONS.MANAGE_USER_ROLES]: "instancePermissions.items.manageUserRoles",
  [INSTANCE_PERMISSIONS.VIEW_ROLES]: "instancePermissions.items.viewRoles",
  [INSTANCE_PERMISSIONS.CREATE_ROLES]: "instancePermissions.items.createRoles",
  [INSTANCE_PERMISSIONS.MANAGE_ROLES]: "instancePermissions.items.manageRoles",
  [INSTANCE_PERMISSIONS.DELETE_ROLES]: "instancePermissions.items.deleteRoles",
  [INSTANCE_PERMISSIONS.ASSIGN_ROLES]: "instancePermissions.items.assignRoles",
  [INSTANCE_PERMISSIONS.VIEW_CONTENT]: "instancePermissions.items.viewContent",
  [INSTANCE_PERMISSIONS.CREATE_CONTENT]: "instancePermissions.items.createContent",
  [INSTANCE_PERMISSIONS.EDIT_OWN_CONTENT]: "instancePermissions.items.editOwnContent",
  [INSTANCE_PERMISSIONS.EDIT_ALL_CONTENT]: "instancePermissions.items.editAllContent",
  [INSTANCE_PERMISSIONS.DELETE_OWN_CONTENT]: "instancePermissions.items.deleteOwnContent",
  [INSTANCE_PERMISSIONS.DELETE_ALL_CONTENT]: "instancePermissions.items.deleteAllContent",
  [INSTANCE_PERMISSIONS.VIEW_AUDIT_LOG]: "instancePermissions.items.viewAuditLog",
  [INSTANCE_PERMISSIONS.TRANSFER_OWNERSHIP]: "instancePermissions.items.transferOwnership",
};
