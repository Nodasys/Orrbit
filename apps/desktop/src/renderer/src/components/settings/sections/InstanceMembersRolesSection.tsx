import {
  BUILTIN_INSTANCE_ROLE_KEYS,
  INSTANCE_PERMISSION_GROUPS,
  INSTANCE_PERMISSION_LABEL_KEYS,
  INSTANCE_PERMISSIONS,
  type InstanceMemberDTO,
  type InstancePermission,
  type InstanceRoleDTO,
  type RegistrationPolicyDTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api.js";
import { useAuthStore } from "../../../store/auth.js";
import { Avatar } from "../../ui/Avatar.js";
import { Button } from "../../ui/Button.js";
import { Input } from "../../ui/Input.js";
import { Spinner } from "../../ui/Spinner.js";
import { SettingsSection, UnavailableBanner } from "../SettingsControls.js";

type Tab = "members" | "roles";

export function InstanceMembersRolesSection() {
  const { t } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<Tab>("members");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [members, setMembers] = useState<InstanceMemberDTO[]>([]);
  const [roles, setRoles] = useState<InstanceRoleDTO[]>([]);
  const [myPermissions, setMyPermissions] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState<Record<string, boolean>>({});
  const [roleDirty, setRoleDirty] = useState(false);
  const [savingRole, setSavingRole] = useState(false);
  const [registrationPolicy, setRegistrationPolicy] = useState<RegistrationPolicyDTO>("open");

  const canViewUsers = myPermissions.has(INSTANCE_PERMISSIONS.VIEW_USERS);
  const canViewRoles = myPermissions.has(INSTANCE_PERMISSIONS.VIEW_ROLES);
  const canManageRoles = myPermissions.has(INSTANCE_PERMISSIONS.MANAGE_ROLES);
  const canAssignRoles = myPermissions.has(INSTANCE_PERMISSIONS.ASSIGN_ROLES);
  const canDisableUsers = myPermissions.has(INSTANCE_PERMISSIONS.DISABLE_USERS);
  const canManageUsers = myPermissions.has(INSTANCE_PERMISSIONS.MANAGE_USERS);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { permissions: mine } = await api.getInstancePermissions();
      const permissionSet = new Set(mine.permissions);
      setMyPermissions(permissionSet);

      const tasks: Promise<void>[] = [];
      if (permissionSet.has(INSTANCE_PERMISSIONS.VIEW_USERS)) {
        tasks.push(
          api.listInstanceMembers().then(({ members: nextMembers }) => {
            setMembers(nextMembers);
          }),
        );
      }
      if (permissionSet.has(INSTANCE_PERMISSIONS.VIEW_ROLES)) {
        tasks.push(
          api.listInstanceRoles().then(({ roles: nextRoles }) => {
            setRoles(nextRoles);
            if (!selectedRoleId && nextRoles.length > 0) {
              const firstEditable = nextRoles.find(
                (role) => role.builtInKey !== BUILTIN_INSTANCE_ROLE_KEYS.OWNER,
              );
              setSelectedRoleId(firstEditable?.id ?? nextRoles[0]?.id ?? null);
            }
          }),
        );
      }
      if (permissionSet.has(INSTANCE_PERMISSIONS.MANAGE_USERS)) {
        tasks.push(api.getRegistrationPolicy().then(setRegistrationPolicy));
      }
      await Promise.all(tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load members and roles.");
    } finally {
      setLoading(false);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (member) =>
        member.username.toLowerCase().includes(q) ||
        (member.displayName?.toLowerCase().includes(q) ?? false) ||
        member.email.toLowerCase().includes(q),
    );
  }, [members, search]);

  const selectedRole = roles.find((role) => role.id === selectedRoleId) ?? null;

  useEffect(() => {
    if (!selectedRole) {
      setRoleDraft({});
      setRoleDirty(false);
      return;
    }
    setRoleDraft({ ...selectedRole.permissions });
    setRoleDirty(false);
  }, [selectedRole?.id, selectedRole?.permissions, selectedRole]);

  const togglePermission = (permission: InstancePermission, enabled: boolean) => {
    if (!selectedRole || selectedRole.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER) return;
    if (enabled && !myPermissions.has(permission)) return;
    setRoleDraft((prev) => ({ ...prev, [permission]: enabled }));
    setRoleDirty(true);
  };

  const saveRolePermissions = async () => {
    if (!selectedRole || !canManageRoles) return;
    setSavingRole(true);
    setError(null);
    try {
      const { role } = await api.updateInstanceRole(selectedRole.id, { permissions: roleDraft });
      setRoles((prev) => prev.map((item) => (item.id === role.id ? role : item)));
      setRoleDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save role.");
    } finally {
      setSavingRole(false);
    }
  };

  const toggleMemberRole = async (member: InstanceMemberDTO, roleId: string) => {
    if (!canAssignRoles || member.isInstanceOwner) return;
    const hasRole = member.roles.some((role) => role.id === roleId);
    const nextRoleIds = hasRole
      ? member.roles.filter((role) => role.id !== roleId).map((role) => role.id)
      : [...member.roles.map((role) => role.id), roleId];
    try {
      const { member: updated } = await api.assignInstanceMemberRoles(member.id, nextRoleIds);
      setMembers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update member roles.");
    }
  };

  const disableMember = async (memberId: string) => {
    if (!canDisableUsers) return;
    if (!window.confirm(t("instancePermissions.disableConfirm"))) return;
    try {
      await api.disableInstanceMember(memberId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disable member.");
    }
  };

  const restoreMember = async (memberId: string) => {
    if (!canDisableUsers) return;
    try {
      await api.restoreInstanceMember(memberId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore member.");
    }
  };

  const approveMember = async (memberId: string) => {
    try {
      await api.approveInstanceMember(memberId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve member.");
    }
  };

  const changeRegistrationPolicy = async (policy: RegistrationPolicyDTO) => {
    const previous = registrationPolicy;
    setRegistrationPolicy(policy);
    try {
      await api.setRegistrationPolicy(policy);
    } catch (err) {
      setRegistrationPolicy(previous);
      setError(err instanceof Error ? err.message : "Could not update registration policy.");
    }
  };

  if (!canViewUsers && !canViewRoles) {
    return (
      <SettingsSection
        title={t("settings.nav.membersRoles", { defaultValue: "Members and roles" })}
        description={t("instancePermissions.noAccess", {
          defaultValue: "You do not have permission to manage instance members or roles.",
        })}
      >
        <UnavailableBanner
          title={t("instancePermissions.noAccess")}
          reason={t("instancePermissions.noAccess")}
        />
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      title={t("settings.nav.membersRoles", { defaultValue: "Members and roles" })}
      description={t("instancePermissions.sectionDescription", {
        defaultValue: "Manage who can access this Orrbit instance and what they can do.",
      })}
    >
      {error && <p className="border-b border-border px-4 py-3 text-xs text-danger">{error}</p>}

      <div className="flex gap-2 border-b border-border px-4 py-3">
        {canViewUsers && (
          <Button
            size="sm"
            variant={tab === "members" ? "primary" : "ghost"}
            onClick={() => setTab("members")}
          >
            {t("instancePermissions.tabs.members", { defaultValue: "Members" })}
          </Button>
        )}
        {canViewRoles && (
          <Button
            size="sm"
            variant={tab === "roles" ? "primary" : "ghost"}
            onClick={() => setTab("roles")}
          >
            {t("instancePermissions.tabs.roles", { defaultValue: "Roles" })}
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center px-4 py-8">
          <Spinner />
        </div>
      ) : tab === "members" && canViewUsers ? (
        <>
          {canManageUsers && (
            <div className="border-b border-border px-4 py-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-content-muted">
                {t("entry.registrationPolicy.label", {
                  defaultValue: "Who can create an account",
                })}
                <select
                  className="h-10 rounded-lg border border-border bg-bg px-3 text-sm text-content"
                  value={registrationPolicy}
                  onChange={(event) =>
                    void changeRegistrationPolicy(event.target.value as RegistrationPolicyDTO)
                  }
                >
                  <option value="open">
                    {t("entry.registrationPolicy.open", { defaultValue: "Open registration" })}
                  </option>
                  <option value="invitation_only">
                    {t("entry.registrationPolicy.invitationOnly", {
                      defaultValue: "Invitation only",
                    })}
                  </option>
                  <option value="approval_required">
                    {t("entry.registrationPolicy.approval", {
                      defaultValue: "Approval required",
                    })}
                  </option>
                  <option value="disabled">
                    {t("entry.registrationPolicy.disabled", {
                      defaultValue: "Registration disabled",
                    })}
                  </option>
                </select>
              </label>
            </div>
          )}
          <div className="border-b border-border px-4 py-3">
            <Input
              label={t("instancePermissions.searchMembers", { defaultValue: "Search members" })}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("instancePermissions.searchPlaceholder", {
                defaultValue: "Search by username, display name, or email",
              })}
            />
          </div>
          {filteredMembers.length === 0 ? (
            <p className="px-4 py-4 text-sm text-content-muted">
              {t("instancePermissions.noMembers", { defaultValue: "No members found." })}
            </p>
          ) : (
            filteredMembers.map((member) => (
              <div
                key={member.id}
                className="flex flex-col gap-3 border-b border-border-subtle px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    name={member.displayName ?? member.username}
                    avatarUrl={member.avatarUrl}
                    size={36}
                  />
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate text-sm font-medium text-content">
                      <span className="truncate">{member.displayName ?? member.username}</span>
                      {member.isInstanceOwner && (
                        <span className="shrink-0 rounded-full bg-brand/15 px-2 py-0.5 text-[10.5px] font-medium text-brand">
                          {t("instancePermissions.ownerBadge", { defaultValue: "Owner" })}
                        </span>
                      )}
                      {member.disabledAt && (
                        <span className="shrink-0 rounded-full bg-danger/15 px-2 py-0.5 text-[10.5px] font-medium text-danger">
                          {t("instancePermissions.disabled", { defaultValue: "Disabled" })}
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-content-faint">
                      @{member.username} ·{" "}
                      {member.highestRole?.name ??
                        t("instancePermissions.noRole", { defaultValue: "No role assigned" })}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {member.accountState === "pending_approval" && canManageUsers && (
                    <Button size="sm" onClick={() => void approveMember(member.id)}>
                      {t("entry.registrationPolicy.approveAccount", {
                        defaultValue: "Approve account",
                      })}
                    </Button>
                  )}
                  {canAssignRoles && !member.isInstanceOwner && member.id !== currentUser?.id && (
                    <div className="flex flex-wrap gap-1">
                      {roles
                        .filter((role) => role.builtInKey !== BUILTIN_INSTANCE_ROLE_KEYS.OWNER)
                        .map((role) => {
                          const active = member.roles.some((assigned) => assigned.id === role.id);
                          return (
                            <button
                              key={role.id}
                              type="button"
                              onClick={() => void toggleMemberRole(member, role.id)}
                              aria-pressed={active}
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                                active
                                  ? "border-brand/40 bg-brand/15 text-brand"
                                  : "border-border-subtle text-content-faint hover:bg-bg-hover hover:text-content"
                              }`}
                            >
                              {role.name}
                            </button>
                          );
                        })}
                    </div>
                  )}
                  {canDisableUsers && member.disabledAt && member.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => void restoreMember(member.id)}
                      className="ml-1 rounded-md px-2 py-1 text-xs font-medium text-brand transition-colors hover:bg-brand/10"
                    >
                      {t("instancePermissions.restoreMember")}
                    </button>
                  )}
                  {canDisableUsers &&
                    !member.isInstanceOwner &&
                    !member.disabledAt &&
                    member.id !== currentUser?.id && (
                      <button
                        type="button"
                        onClick={() => void disableMember(member.id)}
                        className="ml-1 rounded-md px-2 py-1 text-xs font-medium text-content-faint transition-colors hover:bg-danger/10 hover:text-danger"
                      >
                        {t("instancePermissions.disableMember", { defaultValue: "Disable" })}
                      </button>
                    )}
                </div>
              </div>
            ))
          )}
        </>
      ) : tab === "roles" && canViewRoles ? (
        <div className="grid gap-0 md:grid-cols-[240px_minmax(0,1fr)]">
          <div className="border-b border-border md:border-b-0 md:border-r">
            {roles.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => setSelectedRoleId(role.id)}
                className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-bg-hover ${
                  selectedRoleId === role.id ? "bg-bg-hover text-content" : "text-content-muted"
                }`}
              >
                <span>{role.name}</span>
                <span className="text-xs">{role.memberCount}</span>
              </button>
            ))}
          </div>
          <div className="px-4 py-4">
            {!selectedRole ? (
              <p className="text-sm text-content-muted">
                {t("instancePermissions.selectRole", {
                  defaultValue: "Select a role to edit permissions.",
                })}
              </p>
            ) : selectedRole.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER ? (
              <p className="text-sm text-content-muted">
                {t("instancePermissions.ownerRoleLocked", {
                  defaultValue: "The Owner role grants all permissions and cannot be edited.",
                })}
              </p>
            ) : (
              <>
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-content">{selectedRole.name}</h3>
                    {selectedRole.description && (
                      <p className="text-xs text-content-muted">{selectedRole.description}</p>
                    )}
                  </div>
                  {roleDirty && canManageRoles && (
                    <Button
                      size="sm"
                      loading={savingRole}
                      onClick={() => void saveRolePermissions()}
                    >
                      {t("common.save", { defaultValue: "Save" })}
                    </Button>
                  )}
                </div>
                {INSTANCE_PERMISSION_GROUPS.map((group) => (
                  <div key={group.id} className="mb-5">
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-content-muted">
                      {t(group.labelKey, { defaultValue: group.id })}
                    </h4>
                    <div className="space-y-2">
                      {group.permissions.map((permission) => {
                        const labelKey = INSTANCE_PERMISSION_LABEL_KEYS[permission];
                        const canToggle = canManageRoles && myPermissions.has(permission);
                        return (
                          <label
                            key={permission}
                            className="flex items-start gap-2 rounded-md border border-border px-3 py-2"
                          >
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={Boolean(roleDraft[permission])}
                              disabled={!canToggle}
                              onChange={(event) =>
                                togglePermission(permission, event.target.checked)
                              }
                            />
                            <span>
                              <span className="block text-sm text-content">
                                {t(labelKey, { defaultValue: permission })}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      ) : null}
    </SettingsSection>
  );
}
