import {
  buildWorkspaceInviteUrl,
  type ChannelDTO,
  type CreateChannelInput,
  type CreateWorkspaceInviteInput,
  IMAGE_SOURCE_MAX_BYTES,
  ROLE_PERMISSION_LIST,
  roleAtLeast,
  type UpdateWorkspaceFeaturesInput,
  type UpdateWorkspaceInput,
  WORKSPACE_ICON_IMAGE_PRESET,
  WORKSPACE_PERMISSIONS,
  type WorkspaceInviteDTO,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { config } from "../../lib/config.js";
import { fieldClass, selectFieldClass, textareaClass } from "../../lib/fieldStyles.js";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import {
  useWorkspaceSettingsStore,
  type WorkspaceSettingsSection,
} from "../../store/workspaceSettings.js";
import { ImageUploadField } from "../image-editor/ImageUploadField.js";
import { ConfirmDialog } from "../modals/ContextModals.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { ChannelIcon } from "../ui/ChannelIcon.js";
import { Input } from "../ui/Input.js";
import { Spinner } from "../ui/Spinner.js";
import { AuditLogSection } from "./AuditLogSection.js";
import { GifsSettingsSection } from "./GifsSettingsSection.js";

const SECTIONS: Array<{ id: WorkspaceSettingsSection; labelKey: string }> = [
  { id: "overview", labelKey: "workspaceSettings.overview" },
  { id: "features", labelKey: "workspaceSettings.features" },
  { id: "gifs", labelKey: "gif.settings.title" },
  { id: "members", labelKey: "workspaceSettings.members" },
  { id: "invitations", labelKey: "workspaceSettings.invitations" },
  { id: "roles", labelKey: "workspaceSettings.rolesPermissions" },
  { id: "channels", labelKey: "workspaceSettings.channels" },
  { id: "audit", labelKey: "workspaceSettings.auditLog" },
  { id: "danger", labelKey: "workspaceSettings.dangerZone" },
];

function SectionNav({
  active,
  onSelect,
}: {
  active: WorkspaceSettingsSection;
  onSelect: (section: WorkspaceSettingsSection) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="flex w-48 shrink-0 flex-col border-r border-border bg-bg-raised p-2 sm:w-52">
      {SECTIONS.map((section) => (
        <button
          key={section.id}
          type="button"
          onClick={() => onSelect(section.id)}
          className={cn(
            "rounded-md px-3 py-2 text-left text-sm",
            active === section.id
              ? "bg-bg-hover font-medium text-content"
              : "text-content-muted hover:bg-bg-hover hover:text-content",
          )}
        >
          {t(section.labelKey)}
        </button>
      ))}
    </nav>
  );
}

function FeaturesSection() {
  const { t } = useTranslation();
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const updateWorkspaceFeatures = useChatStore((s) => s.updateWorkspaceFeatures);
  const [conversationsEnabled, setConversationsEnabled] = useState(
    workspace?.conversationsEnabled ?? true,
  );
  const [foldersEnabled, setFoldersEnabled] = useState(workspace?.foldersEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConversationsEnabled(workspace?.conversationsEnabled ?? true);
    setFoldersEnabled(workspace?.foldersEnabled ?? true);
  }, [workspace]);

  if (!workspace || !roleAtLeast(workspace.role, "admin")) {
    return <p className="text-sm text-content-muted">{t("workspaceSettings.adminOnly")}</p>;
  }

  const save = async (patch: UpdateWorkspaceFeaturesInput) => {
    setSaving(true);
    setError(null);
    const ok = await updateWorkspaceFeatures(workspace.id, patch);
    setSaving(false);
    if (!ok) setError(t("common.error"));
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("workspaceSettings.features")}</h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.featuresDescription")}
        </p>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}

      <FeatureToggleRow
        title={t("workspaceSettings.featureChannels")}
        description={t("workspaceSettings.featureChannelsRequired")}
        enabled
        disabled
      />

      <FeatureToggleRow
        title={t("workspaceSettings.featureConversations")}
        description={t("workspaceSettings.featureConversationsDescription")}
        enabled={conversationsEnabled}
        saving={saving}
        onChange={(enabled) => {
          setConversationsEnabled(enabled);
          void save({ conversationsEnabled: enabled });
        }}
      />

      <FeatureToggleRow
        title={t("workspaceSettings.featureFolders")}
        description={t("workspaceSettings.featureFoldersDescription")}
        enabled={foldersEnabled}
        saving={saving}
        onChange={(enabled) => {
          setFoldersEnabled(enabled);
          void save({ foldersEnabled: enabled });
        }}
      />
    </div>
  );
}

function FeatureToggleRow({
  title,
  description,
  enabled,
  disabled,
  saving,
  onChange,
}: {
  title: string;
  description: string;
  enabled: boolean;
  disabled?: boolean;
  saving?: boolean;
  onChange?: (enabled: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-bg-panel p-4">
      <div className="min-w-0 flex-1 pr-2">
        <p className="text-sm font-medium text-content">{title}</p>
        <p className="mt-1 break-words text-xs text-content-muted">{description}</p>
      </div>
      <div className="flex shrink-0 items-center pl-1">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={disabled || saving}
          onClick={() => onChange?.(!enabled)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
            enabled ? "bg-brand" : "bg-border",
            disabled
              ? "cursor-not-allowed border border-border/80 bg-bg-hover"
              : saving && "cursor-wait opacity-70",
          )}
        >
          <span
            className={cn(
              "pointer-events-none block h-5 w-5 rounded-full bg-white shadow-sm transition-transform",
              enabled ? "translate-x-[1.375rem]" : "translate-x-0.5",
              disabled && "opacity-80",
            )}
          />
        </button>
      </div>
    </div>
  );
}

function OverviewSection() {
  const { t } = useTranslation();
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const updateWorkspaceDetails = useChatStore((s) => s.updateWorkspaceDetails);
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const [name, setName] = useState(workspace?.name ?? "");
  const [description, setDescription] = useState(workspace?.description ?? "");
  const [visibility, setVisibility] = useState<"private" | "internal">(
    workspace?.visibility ?? "private",
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(workspace?.name ?? "");
    setDescription(workspace?.description ?? "");
    setVisibility(workspace?.visibility ?? "private");
  }, [workspace]);

  if (!workspace || !roleAtLeast(workspace.role, "admin")) {
    return <p className="text-sm text-content-muted">{t("workspaceSettings.adminOnly")}</p>;
  }

  const save = async () => {
    setSaving(true);
    setError(null);
    const input: UpdateWorkspaceInput = {
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
      visibility,
    };
    const ok = await updateWorkspaceDetails(workspace.id, input);
    setSaving(false);
    if (!ok) setError(t("common.error"));
  };

  const uploadIcon = async (file: File): Promise<boolean> => {
    setUploading(true);
    setError(null);
    try {
      await api.uploadWorkspaceIcon(workspace.id, file);
      await loadWorkspaces();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
      return false;
    } finally {
      setUploading(false);
    }
  };

  const removeIcon = async (): Promise<boolean> => {
    setUploading(true);
    setError(null);
    try {
      await api.removeWorkspaceIcon(workspace.id);
      await loadWorkspaces();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
      return false;
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("workspaceSettings.overview")}</h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.overviewDescription")}
        </p>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="rounded-lg border border-border bg-bg-panel p-4">
        <ImageUploadField
          preset={WORKSPACE_ICON_IMAGE_PRESET}
          previewLabel={workspace.name}
          currentImageUrl={workspace.iconUrl}
          uploading={uploading}
          error={error}
          onUpload={uploadIcon}
          onRemove={removeIcon}
          changeLabel={t("workspaceSettings.changeIcon")}
          removeLabel={t("workspaceSettings.removeIcon")}
          hint={t("imageEditor.workspaceIconHint", {
            maxMb: Math.round(IMAGE_SOURCE_MAX_BYTES / (1024 * 1024)),
          })}
          preview={<Avatar name={workspace.name} avatarUrl={workspace.iconUrl} size={56} />}
        />
      </div>
      <Input
        id="ws-name"
        label={t("contextMenus.workspaceName")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ws-description" className="text-xs font-medium text-content-muted">
          {t("contextMenus.workspaceDescription")}
        </label>
        <textarea
          id="ws-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className={textareaClass}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ws-visibility" className="text-xs font-medium text-content-muted">
          {t("workspaceSettings.workspaceVisibility")}
        </label>
        <select
          id="ws-visibility"
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as "private" | "internal")}
          className={cn(selectFieldClass, "h-10 w-full")}
        >
          <option value="private">{t("workspaceSettings.privateWorkspace")}</option>
          <option value="internal">{t("workspaceSettings.internalWorkspace")}</option>
        </select>
      </div>
      <Button loading={saving} onClick={() => void save()}>
        {t("common.save")}
      </Button>
    </div>
  );
}

const PERMISSION_GROUPS = [
  {
    titleKey: "workspaceSettings.categoryWorkspace",
    items: [
      {
        key: "manage.workspace",
        name: "Manage Workspace",
        desc: "Allows changing workspace name, icon, and visibility settings.",
      },
      {
        key: "manage.roles",
        name: "Manage Roles & Permissions",
        desc: "Allows creating, editing, and deleting custom roles and permissions.",
      },
      {
        key: "view.audit",
        name: "View Audit Log",
        desc: "Allows viewing administrative security logs and audit history.",
      },
      {
        key: "manage.gif.provider",
        name: "Manage Integrations",
        desc: "Configure GIF providers, bots, and workspace integrations.",
      },
    ],
  },
  {
    titleKey: "workspaceSettings.categoryMembers",
    items: [
      {
        key: "manage.members",
        name: "Manage Members",
        desc: "Allows kicking members or updating member roles.",
      },
      {
        key: "create.invites",
        name: "Create Invites",
        desc: "Allows creating invite links to invite new members.",
      },
      {
        key: "manage.invites",
        name: "Manage & Revoke Invites",
        desc: "Allows viewing active invites and revoking existing invitation links.",
      },
    ],
  },
  {
    titleKey: "workspaceSettings.categoryMessages",
    items: [
      {
        key: "manage.channels",
        name: "Manage Channels",
        desc: "Allows creating, editing, and deleting public or private channels.",
      },
      {
        key: "send.messages",
        name: "Send Messages",
        desc: "Allows sending text, emojis, and attachments in channels.",
      },
      {
        key: "view.channels",
        name: "View Channels",
        desc: "Allows viewing channel lists and reading public channels.",
      },
      {
        key: "read.message_history",
        name: "Read Message History",
        desc: "Allows reading past message history in channels.",
      },
      {
        key: "delete.messages",
        name: "Delete Messages",
        desc: "Allows deleting messages sent by any member.",
      },
      {
        key: "manage.messages",
        name: "Manage Messages",
        desc: "Allows pinning messages and managing message threads.",
      },
      {
        key: "upload.files",
        name: "Upload Files & Media",
        desc: "Allows uploading attachments, images, and files in chat.",
      },
      {
        key: "download.files",
        name: "Download Files",
        desc: "Allows downloading attachments shared by members.",
      },
      {
        key: "use.mentions",
        name: "Use Mentions (@everyone / @role)",
        desc: "Allows notifying all channel members or specific roles.",
      },
      {
        key: "create.threads",
        name: "Create Threads",
        desc: "Allows creating discussion threads on existing messages.",
      },
    ],
  },
  {
    titleKey: "workspaceSettings.categoryMedia",
    items: [
      {
        key: "use.gifs",
        name: "Use GIFs & Emojis",
        desc: "Allows using built-in GIF search and custom workspace emojis.",
      },
      {
        key: "upload.gifs",
        name: "Upload Custom Emojis/GIFs",
        desc: "Allows uploading new custom emojis to the workspace.",
      },
      {
        key: "manage.gifs",
        name: "Manage Emojis/GIFs",
        desc: "Allows deleting or moderating custom emojis and GIFs.",
      },
    ],
  },
];

const PRESET_ROLE_COLORS = [
  "#8B5CF6", // Purple
  "#EC4899", // Pink
  "#EF4444", // Red
  "#F59E0B", // Amber
  "#10B981", // Emerald
  "#06B6D4", // Cyan
  "#3B82F6", // Blue
  "#6366F1", // Indigo
];

function MembersSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((s) => s.activeWorkspaceId);
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const removeWorkspaceMember = useChatStore((s) => s.removeWorkspaceMember);
  const [members, setMembers] = useState<WorkspaceMemberDTO[]>([]);
  const [_customRoles, setCustomRoles] = useState<
    import("@orrbit/shared").WorkspaceRoleDefinitionDTO[]
  >([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  // Member overrides modal state
  const [overrideMember, setOverrideMember] = useState<WorkspaceMemberDTO | null>(null);
  const [customPerms, setCustomPerms] = useState<Record<string, boolean>>({});
  const [savingOverrides, setSavingOverrides] = useState(false);

  const loadData = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [page, rolesList] = await Promise.all([
        api.listWorkspaceMembers(workspaceId, { search: search || undefined, limit: 100 }),
        api.listWorkspaceRoles(workspaceId).catch(() => []),
      ]);
      setMembers(page.members);
      setCustomRoles(rolesList);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [workspaceId, search, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const canManage = workspace ? roleAtLeast(workspace.role, "admin") : false;

  const openOverrides = (member: WorkspaceMemberDTO) => {
    setOverrideMember(member);
    const existing = (member.customPermissions as Record<string, boolean>) || {};
    setCustomPerms({ ...existing });
  };

  const setPermOverrideState = (permKey: string, state: "allow" | "deny" | "inherit") => {
    setCustomPerms((prev) => {
      const next = { ...prev };
      if (state === "allow") next[permKey] = true;
      else if (state === "deny") next[permKey] = false;
      else delete next[permKey];
      return next;
    });
  };

  const saveMemberOverrides = async () => {
    if (!workspaceId || !overrideMember) return;
    setSavingOverrides(true);
    try {
      const updated = await api.updateWorkspaceMember(workspaceId, overrideMember.id, {
        customPermissions: customPerms,
      });
      setMembers((list) => list.map((m) => (m.id === updated.id ? updated : m)));
      setOverrideMember(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setSavingOverrides(false);
    }
  };

  const updateMemberRole = async (
    member: WorkspaceMemberDTO,
    newRole: "admin" | "member",
  ) => {
    if (!workspaceId) return;
    try {
      const updated = await api.updateWorkspaceMember(workspaceId, member.id, { role: newRole });
      setMembers((list) => list.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const updateMemberCustomRole = async (
    member: WorkspaceMemberDTO,
    customRoleId: string | null,
  ) => {
    if (!workspaceId) return;
    try {
      const updated = await api.updateWorkspaceMember(workspaceId, member.id, { customRoleId });
      setMembers((list) => list.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("workspaceSettings.members")}</h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.membersDescription")}
        </p>
      </div>
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("workspaceSettings.typeToSearch")}
        className={cn(fieldClass, "h-10")}
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      {loading ? (
        <Spinner />
      ) : members.length === 0 ? (
        <p className="text-sm text-content-muted">{t("workspaceSettings.noResults")}</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-bg-panel divide-y divide-border">
          {members.map((member) => {
            const hasOverrides =
              member.customPermissions && Object.keys(member.customPermissions).length > 0;
            const assignedCustomRole = _customRoles.find((r) => r.id === member.customRoleId);

            return (
              <div
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    name={member.user.displayName}
                    avatarUrl={member.user.avatarUrl}
                    size={38}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-content">
                        {member.workspaceDisplayName ?? member.user.displayName}
                      </p>
                      <span className="rounded bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand border border-brand/20">
                        {member.role}
                      </span>
                      {assignedCustomRole && (
                        <span
                          className="rounded px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                          style={{ backgroundColor: assignedCustomRole.color }}
                        >
                          {assignedCustomRole.name}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-content-faint">
                      {member.user.username ? `@${member.user.username}` : member.user.email}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canManage && member.role !== "owner" && (
                    <>
                      <select
                        value={member.role}
                        onChange={(e) =>
                          void updateMemberRole(member, e.target.value as "admin" | "member")
                        }
                        className={cn(selectFieldClass, "h-8 text-xs font-semibold px-2 w-28")}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>

                      <select
                        value={member.customRoleId ?? ""}
                        onChange={(e) =>
                          void updateMemberCustomRole(member, e.target.value || null)
                        }
                        className={cn(selectFieldClass, "h-8 text-xs font-semibold px-2 w-36")}
                      >
                        <option value="">No Custom Role</option>
                        {_customRoles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </>
                  )}

                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openOverrides(member)}
                      className={cn(
                        "text-xs border border-border/60",
                        hasOverrides && "border-brand/40 bg-brand/10 text-brand font-medium",
                      )}
                    >
                      {t("workspaceSettings.overridePermissions")}
                      {hasOverrides && ` (${Object.keys(member.customPermissions ?? {}).length})`}
                    </Button>
                  )}

                  {canManage && member.role !== "owner" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPendingRemoveId(member.id)}
                      className="text-danger hover:bg-danger/10"
                    >
                      {t("workspaceSettings.removeMember")}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Member Custom Permissions Override Modal */}
      {overrideMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-bg-raised shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-bg-panel">
              <div className="flex items-center gap-3">
                <Avatar
                  name={overrideMember.user.displayName}
                  avatarUrl={overrideMember.user.avatarUrl}
                  size={36}
                />
                <div>
                  <h4 className="text-sm font-bold text-content">
                    {t("workspaceSettings.memberOverrides")} — {overrideMember.user.displayName}
                  </h4>
                  <p className="text-xs text-content-muted">
                    Set specific permission overrides for this member regardless of their role.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOverrideMember(null)}
                className="rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
              >
                ✕
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
              {PERMISSION_GROUPS.map((group) => (
                <div key={group.titleKey} className="space-y-2">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-brand">
                    {t(group.titleKey)}
                  </h5>
                  <div className="divide-y divide-border/60 rounded-lg border border-border bg-bg-panel">
                    {group.items.map((perm) => {
                      const val = customPerms[perm.key];
                      const currentState =
                        val === true ? "allow" : val === false ? "deny" : "inherit";
                      return (
                        <div
                          key={perm.key}
                          className="flex items-center justify-between gap-4 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-content">{perm.name}</p>
                            <p className="text-[11px] text-content-muted">{perm.desc}</p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 bg-bg-raised p-1 rounded-md border border-border/60">
                            <button
                              type="button"
                              onClick={() => setPermOverrideState(perm.key, "allow")}
                              className={cn(
                                "px-2.5 py-1 text-[10px] font-bold uppercase rounded transition-colors",
                                currentState === "allow"
                                  ? "bg-emerald-500 text-white shadow-sm"
                                  : "text-content-faint hover:text-content",
                              )}
                            >
                              {t("workspaceSettings.allow")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPermOverrideState(perm.key, "inherit")}
                              className={cn(
                                "px-2.5 py-1 text-[10px] font-bold uppercase rounded transition-colors",
                                currentState === "inherit"
                                  ? "bg-bg-hover text-content shadow-sm font-bold"
                                  : "text-content-faint hover:text-content",
                              )}
                            >
                              {t("workspaceSettings.inherit")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPermOverrideState(perm.key, "deny")}
                              className={cn(
                                "px-2.5 py-1 text-[10px] font-bold uppercase rounded transition-colors",
                                currentState === "deny"
                                  ? "bg-rose-500 text-white shadow-sm"
                                  : "text-content-faint hover:text-content",
                              )}
                            >
                              {t("workspaceSettings.deny")}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-border px-5 py-3 bg-bg-panel">
              <span className="text-xs text-content-faint">
                {Object.keys(customPerms).length} custom override(s) active
              </span>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setOverrideMember(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  loading={savingOverrides}
                  onClick={() => void saveMemberOverrides()}
                >
                  {t("common.save")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingRemoveId !== null}
        title={t("workspaceSettings.removeMember")}
        description={t("workspaceSettings.removeMemberConfirm")}
        confirmLabel={t("workspaceSettings.removeMember")}
        destructive
        loading={removing}
        onClose={() => setPendingRemoveId(null)}
        onConfirm={async () => {
          if (!pendingRemoveId) return;
          setRemoving(true);
          const ok = await removeWorkspaceMember(pendingRemoveId);
          setRemoving(false);
          if (ok) {
            setMembers((current) => current.filter((item) => item.id !== pendingRemoveId));
            setPendingRemoveId(null);
          }
        }}
      />
    </div>
  );
}

function InvitationsSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((s) => s.activeWorkspaceId);
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const [invites, setInvites] = useState<WorkspaceInviteDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [expiresIn, setExpiresIn] = useState<CreateWorkspaceInviteInput["expiresIn"]>("24h");
  const [maxUses, setMaxUses] = useState<CreateWorkspaceInviteInput["maxUses"]>("unlimited");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      setInvites(await api.listWorkspaceInvites(workspaceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!workspaceId || !workspace || !roleAtLeast(workspace.role, "admin")) return;
    void load();
  }, [workspaceId, workspace?.role, workspace, load]);

  if (!workspace || !roleAtLeast(workspace.role, "admin")) {
    return <p className="text-sm text-content-muted">{t("workspaceSettings.adminOnly")}</p>;
  }

  const createInvite = async () => {
    if (!workspaceId) return;
    setCreating(true);
    setError(null);
    try {
      const invite = await api.createWorkspaceInvite(workspaceId, { expiresIn, maxUses });
      setInvites((current) => [invite, ...current]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setCreating(false);
    }
  };

  const inviteUrl = (code: string) => buildWorkspaceInviteUrl(config.apiUrl, code);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">
          {t("workspaceSettings.invitations")}
        </h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.invitationsDescription")}
        </p>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="grid gap-3 rounded-lg border border-border bg-bg-panel p-4 sm:grid-cols-2">
        <div>
          <label className="text-xs text-content-muted">
            {t("workspaceSettings.inviteExpires")}
          </label>
          <select
            value={expiresIn}
            onChange={(e) =>
              setExpiresIn(e.target.value as CreateWorkspaceInviteInput["expiresIn"])
            }
            className={cn(selectFieldClass, "mt-1 h-10 w-full")}
          >
            <option value="1h">1 hour</option>
            <option value="24h">24 hours</option>
            <option value="7d">7 days</option>
            <option value="never">Never</option>
          </select>
        </div>
        <div>
          <label className="text-xs text-content-muted">{t("workspaceSettings.maxUses")}</label>
          <select
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value as CreateWorkspaceInviteInput["maxUses"])}
            className={cn(selectFieldClass, "mt-1 h-10 w-full")}
          >
            <option value="unlimited">Unlimited</option>
            <option value="1">1 use</option>
            <option value="5">5 uses</option>
            <option value="10">10 uses</option>
          </select>
        </div>
        <Button loading={creating} onClick={() => void createInvite()} className="sm:col-span-2">
          {t("workspaceSettings.createInvite")}
        </Button>
      </div>
      <h4 className="text-sm font-medium text-content">
        {t("workspaceSettings.activeInvitations")}
      </h4>
      {loading ? (
        <Spinner />
      ) : invites.length === 0 ? (
        <p className="text-sm text-content-muted">{t("workspaceSettings.noResults")}</p>
      ) : (
        <div className="space-y-2">
          {invites.map((invite) => (
            <div key={invite.id} className="rounded-lg border border-border px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm text-content">{invite.createdBy.displayName}</p>
                  <p className="text-xs text-content-faint">
                    {invite.usesCount}
                    {invite.maxUses ? ` / ${invite.maxUses}` : ""} uses
                    {invite.expiresAt
                      ? ` · expires ${new Date(invite.expiresAt).toLocaleString()}`
                      : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => void navigator.clipboard.writeText(inviteUrl(invite.code))}
                  >
                    {t("workspaceSettings.copyInviteLink")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      workspaceId &&
                      void api.revokeWorkspaceInvite(workspaceId, invite.id).then(() => {
                        setInvites((current) => current.filter((item) => item.id !== invite.id));
                      })
                    }
                  >
                    {t("workspaceSettings.revokeInvite")}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RolesSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((s) => s.activeWorkspaceId);
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const canManage = workspace ? roleAtLeast(workspace.role, "admin") : false;

  const [customRoles, setCustomRoles] = useState<
    import("@orrbit/shared").WorkspaceRoleDefinitionDTO[]
  >([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>("custom_mod");
  const [activeTab, setActiveTab] = useState<"display" | "permissions" | "members">("display");
  const [permSearch, setPermSearch] = useState("");
  const [_loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active Role Form State
  const [roleName, setRoleName] = useState("");
  const [roleColor, setRoleColor] = useState("#8b5cf6");
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [deletePendingId, setDeletePendingId] = useState<string | null>(null);

  // Workspace members for Role Members Tab
  const [allMembers, setAllMembers] = useState<WorkspaceMemberDTO[]>([]);
  const [assignMemberId, setAssignMemberId] = useState<string>("");

  const fetchRoles = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const [list, membersPage] = await Promise.all([
        api.listWorkspaceRoles(workspaceId),
        api.listWorkspaceMembers(workspaceId, { limit: 100 }).catch(() => ({ members: [] })),
      ]);
      setCustomRoles(list);
      setAllMembers(membersPage.members);
      if (list.length > 0 && !selectedRoleId && list[0]?.id) {
        setSelectedRoleId(list[0].id);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [workspaceId, selectedRoleId]);

  useEffect(() => {
    void fetchRoles();
  }, [fetchRoles]);

  const allRolesList = useMemo(() => {
    const defaultRoles: Array<{
      id: string;
      name: string;
      color: string;
      isBuiltIn: boolean;
      memberCount?: number;
      permissions: Record<string, boolean>;
    }> = [
      {
        id: "role_owner",
        name: "Owner",
        color: "#f59e0b",
        isBuiltIn: true,
        permissions: WORKSPACE_PERMISSIONS
          ? Object.values(WORKSPACE_PERMISSIONS).reduce((acc, p) => ({ ...acc, [p]: true }), {})
          : {},
      },
      {
        id: "role_admin",
        name: "Admin",
        color: "#ec4899",
        isBuiltIn: true,
        permissions: ROLE_PERMISSION_LIST.admin.reduce((acc, p) => ({ ...acc, [p]: true }), {}),
      },
      {
        id: "role_member",
        name: "Member",
        color: "#6b7280",
        isBuiltIn: true,
        permissions: ROLE_PERMISSION_LIST.member.reduce((acc, p) => ({ ...acc, [p]: true }), {}),
      },
    ];

    const custom = customRoles.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      isBuiltIn: false,
      memberCount: r.memberCount,
      permissions: r.permissions || {},
    }));

    return [...defaultRoles, ...custom];
  }, [customRoles]);

  const activeRole = useMemo(() => {
    return allRolesList.find((r) => r.id === selectedRoleId) ?? allRolesList[0];
  }, [allRolesList, selectedRoleId]);

  useEffect(() => {
    if (activeRole) {
      setRoleName(activeRole.name);
      setRoleColor(activeRole.color);
      setPermissions({ ...activeRole.permissions });
    }
  }, [activeRole]);

  const roleMembers = useMemo(() => {
    if (!activeRole) return [];
    if (activeRole.isBuiltIn) {
      const roleKey = activeRole.id.replace("role_", "");
      return allMembers.filter((m) => m.role === roleKey);
    }
    return allMembers.filter((m) => m.customRoleId === activeRole.id);
  }, [activeRole, allMembers]);

  const unassignedMembers = useMemo(() => {
    if (!activeRole || activeRole.isBuiltIn) return [];
    return allMembers.filter((m) => m.customRoleId !== activeRole.id);
  }, [activeRole, allMembers]);

  const handleAssignMemberToRole = async (memberId: string) => {
    if (!workspaceId || !activeRole || activeRole.isBuiltIn) return;
    try {
      const updated = await api.updateWorkspaceMember(workspaceId, memberId, {
        customRoleId: activeRole.id,
      });
      setAllMembers((list) => list.map((m) => (m.id === updated.id ? updated : m)));
      setAssignMemberId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleRemoveMemberFromRole = async (memberId: string) => {
    if (!workspaceId || !activeRole || activeRole.isBuiltIn) return;
    try {
      const updated = await api.updateWorkspaceMember(workspaceId, memberId, {
        customRoleId: null,
      });
      setAllMembers((list) => list.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleCreateRole = async () => {
    if (!workspaceId) return;
    setCreating(true);
    try {
      const created = await api.createWorkspaceRole(workspaceId, {
        name: "New Role",
        color: "#8b5cf6",
        sortOrder: customRoles.length + 1,
        permissions: { "send.messages": true, "view.channels": true },
      });
      setCustomRoles((prev) => [...prev, created]);
      setSelectedRoleId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setCreating(false);
    }
  };

  const handleSaveRole = async () => {
    if (!workspaceId || !activeRole || activeRole.isBuiltIn) return;
    setSaving(true);
    try {
      const updated = await api.updateWorkspaceRole(workspaceId, activeRole.id, {
        name: roleName.trim(),
        color: roleColor,
        permissions,
      });
      setCustomRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!workspaceId) return;
    try {
      await api.deleteWorkspaceRole(workspaceId, roleId);
      setCustomRoles((prev) => prev.filter((r) => r.id !== roleId));
      setSelectedRoleId("role_member");
      setDeletePendingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const togglePermission = (key: string) => {
    if (activeRole?.isBuiltIn) return;
    setPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-content">
            {t("workspaceSettings.rolesPermissions")}
          </h3>
          <p className="mt-0.5 text-xs text-content-muted">
            {t("workspaceSettings.rolesDescription")}
          </p>
        </div>
        {canManage && (
          <Button
            size="sm"
            loading={creating}
            onClick={() => void handleCreateRole()}
            className="bg-brand text-brand-fg"
          >
            + {t("workspaceSettings.createRole")}
          </Button>
        )}
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}

      {/* Main Discord-style 2-Column Roles Inspector */}
      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 rounded-xl border border-border bg-bg-panel overflow-hidden shadow-sm">
        {/* Left Roles List Sidebar */}
        <div className="border-r border-border bg-bg-raised p-2 space-y-1">
          <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-content-faint">
            Roles ({allRolesList.length})
          </p>
          {allRolesList.map((role) => (
            <button
              type="button"
              key={role.id}
              onClick={() => setSelectedRoleId(role.id)}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-all",
                selectedRoleId === role.id
                  ? "bg-bg-hover text-content font-bold shadow-sm"
                  : "text-content-muted hover:bg-bg-hover/60 hover:text-content",
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-black/20"
                  style={{ backgroundColor: role.color }}
                />
                <span className="truncate">{role.name}</span>
              </div>

              {role.isBuiltIn ? (
                <span className="text-[9px] font-semibold text-content-faint uppercase bg-bg-panel px-1.5 py-0.5 rounded">
                  System
                </span>
              ) : (
                <span className="text-[10px] font-semibold text-content-faint">
                  {role.memberCount ?? 0}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Right Role Settings Inspector */}
        <div className="flex flex-col min-w-0 p-4 md:p-6 space-y-5 bg-bg-panel">
          {activeRole ? (
            <>
              {/* Header & Tabs */}
              <div className="flex flex-wrap items-center justify-between border-b border-border pb-4 gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="h-5 w-5 rounded-full border border-black/20"
                    style={{ backgroundColor: roleColor }}
                  />
                  <div>
                    <h4 className="text-base font-bold text-content flex items-center gap-2">
                      <span>{activeRole.name}</span>
                      {activeRole.isBuiltIn && (
                        <span className="text-[10px] font-semibold bg-bg-raised text-content-muted px-2 py-0.5 rounded border border-border">
                          Built-in Role
                        </span>
                      )}
                    </h4>
                  </div>
                </div>

                {!activeRole.isBuiltIn && canManage && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeletePendingId(activeRole.id)}
                      className="text-danger hover:bg-danger/10 text-xs"
                    >
                      {t("workspaceSettings.deleteRole")}
                    </Button>
                    <Button
                      size="sm"
                      loading={saving}
                      onClick={() => void handleSaveRole()}
                      className="bg-brand text-brand-fg text-xs"
                    >
                      {t("common.save")}
                    </Button>
                  </div>
                )}
              </div>

              {/* Inspector Sub-Tabs */}
              <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("display")}
                  className={cn(
                    "px-3 py-1 text-xs font-semibold rounded-md transition-colors",
                    activeTab === "display"
                      ? "bg-brand/15 text-brand"
                      : "text-content-faint hover:text-content hover:bg-bg-hover",
                  )}
                >
                  {t("workspaceSettings.displayTab")}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("permissions")}
                  className={cn(
                    "px-3 py-1 text-xs font-semibold rounded-md transition-colors",
                    activeTab === "permissions"
                      ? "bg-brand/15 text-brand"
                      : "text-content-faint hover:text-content hover:bg-bg-hover",
                  )}
                >
                  {t("workspaceSettings.permissionsTab")}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("members")}
                  className={cn(
                    "px-3 py-1 text-xs font-semibold rounded-md transition-colors",
                    activeTab === "members"
                      ? "bg-brand/15 text-brand"
                      : "text-content-faint hover:text-content hover:bg-bg-hover",
                  )}
                >
                  Role Members ({roleMembers.length})
                </button>
              </div>

              {/* Tab 1: Display & Style */}
              {activeTab === "display" && (
                <div className="space-y-4 max-w-lg">
                  <div>
                    <label className="text-xs font-medium text-content-muted mb-1.5 block">
                      {t("workspaceSettings.roleName")}
                    </label>
                    <input
                      type="text"
                      disabled={activeRole.isBuiltIn}
                      value={roleName}
                      onChange={(e) => setRoleName(e.target.value)}
                      className={cn(fieldClass, "h-9 text-sm")}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-content-muted mb-1.5 block">
                      {t("workspaceSettings.roleColor")}
                    </label>
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      {PRESET_ROLE_COLORS.map((color) => (
                        <button
                          type="button"
                          key={color}
                          disabled={activeRole.isBuiltIn}
                          onClick={() => setRoleColor(color)}
                          className={cn(
                            "h-7 w-7 rounded-full border transition-transform hover:scale-110",
                            roleColor === color
                              ? "ring-2 ring-brand ring-offset-2 ring-offset-bg-panel scale-110"
                              : "border-black/20",
                          )}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={activeRole.isBuiltIn}
                        value={roleColor}
                        onChange={(e) => setRoleColor(e.target.value)}
                        className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0"
                      />
                      <input
                        type="text"
                        disabled={activeRole.isBuiltIn}
                        value={roleColor}
                        onChange={(e) => setRoleColor(e.target.value)}
                        className={cn(fieldClass, "h-8 text-xs font-mono uppercase w-28")}
                      />
                    </div>
                  </div>

                  {/* Live Badge Preview Card */}
                  <div className="rounded-lg border border-border/80 bg-bg-raised p-3 space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-content-faint">
                      Live Chat Badge Preview
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold" style={{ color: roleColor }}>
                        Alex (@alex)
                      </span>
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold text-white shadow-sm"
                        style={{ backgroundColor: roleColor }}
                      >
                        {roleName || "Role"}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Permissions Editor */}
              {activeTab === "permissions" && (
                <div className="space-y-4">
                  <div className="relative">
                    <input
                      type="text"
                      value={permSearch}
                      onChange={(e) => setPermSearch(e.target.value)}
                      placeholder={t("workspaceSettings.searchPermissions")}
                      className={cn(fieldClass, "h-9 pl-3 text-xs")}
                    />
                  </div>

                  <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
                    {PERMISSION_GROUPS.map((group) => {
                      const items = group.items.filter(
                        (item) =>
                          !permSearch ||
                          item.name.toLowerCase().includes(permSearch.toLowerCase()) ||
                          item.desc.toLowerCase().includes(permSearch.toLowerCase()),
                      );
                      if (items.length === 0) return null;
                      return (
                        <div key={group.titleKey} className="space-y-2">
                          <h5 className="text-[11px] font-bold uppercase tracking-wider text-brand">
                            {t(group.titleKey)}
                          </h5>
                          <div className="divide-y divide-border/60 rounded-lg border border-border bg-bg-raised">
                            {items.map((item) => {
                              const enabled = Boolean(permissions[item.key]);
                              return (
                                <div
                                  key={item.key}
                                  className="flex items-center justify-between gap-4 p-3"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-content">
                                      {item.name}
                                    </p>
                                    <p className="text-[11px] text-content-muted">{item.desc}</p>
                                  </div>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    disabled={activeRole.isBuiltIn || !canManage}
                                    onClick={() => togglePermission(item.key)}
                                    className={cn(
                                      "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                                      enabled ? "bg-emerald-500" : "bg-border",
                                      (activeRole.isBuiltIn || !canManage) &&
                                        "opacity-60 cursor-not-allowed",
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                                        enabled ? "translate-x-4" : "translate-x-0.5",
                                      )}
                                    />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 3: Role Members Management */}
              {activeTab === "members" && (
                <div className="space-y-4">
                  {!activeRole.isBuiltIn && canManage && (
                    <div className="flex items-center gap-2 bg-bg-raised p-3 rounded-lg border border-border">
                      <select
                        value={assignMemberId}
                        onChange={(e) => setAssignMemberId(e.target.value)}
                        className={cn(selectFieldClass, "h-9 text-xs flex-1")}
                      >
                        <option value="">Select a member to add to this role...</option>
                        {unassignedMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.workspaceDisplayName ?? m.user.displayName} (@
                            {m.user.username || m.user.email})
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={!assignMemberId}
                        onClick={() => void handleAssignMemberToRole(assignMemberId)}
                        className="bg-brand text-brand-fg text-xs shrink-0"
                      >
                        Add Member
                      </Button>
                    </div>
                  )}

                  {roleMembers.length === 0 ? (
                    <p className="text-xs text-content-muted italic">
                      No members are currently assigned to this role.
                    </p>
                  ) : (
                    <div className="divide-y divide-border/60 rounded-lg border border-border bg-bg-raised overflow-hidden">
                      {roleMembers.map((member) => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              name={member.user.displayName}
                              avatarUrl={member.user.avatarUrl}
                              size={32}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-content">
                                {member.workspaceDisplayName ?? member.user.displayName}
                              </p>
                              <p className="truncate text-[10px] text-content-faint">
                                @{member.user.username || member.user.email}
                              </p>
                            </div>
                          </div>

                          {!activeRole.isBuiltIn && canManage && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleRemoveMemberFromRole(member.id)}
                              className="text-danger hover:bg-danger/10 text-xs h-7 px-2"
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-content-faint">Select a role to inspect settings.</p>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deletePendingId !== null}
        title={t("workspaceSettings.deleteRole")}
        description={t("workspaceSettings.deleteRoleConfirm")}
        confirmLabel={t("workspaceSettings.deleteRole")}
        destructive
        onClose={() => {
          setDeletePendingId(null);
        }}
        onConfirm={() => {
          if (deletePendingId) void handleDeleteRole(deletePendingId);
        }}
      />
    </div>
  );
}

function ChannelsSection() {
  const { t } = useTranslation();
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const channels = useChatStore((s) => s.channels);
  const createChannel = useChatStore((s) => s.createChannel);
  const deleteChannelById = useChatStore((s) => s.deleteChannelById);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = workspace ? roleAtLeast(workspace.role, "admin") : false;

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    const input: CreateChannelInput = {
      name: trimmed,
      type: "public",
      kind: "TEXT",
      position: 0,
      voiceBitrate: 64_000,
      videoEnabled: true,
      screenShareEnabled: true,
    };
    await createChannel(input);
    setName("");
    setCreating(false);
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("workspaceSettings.channels")}</h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.channelsDescription")}
        </p>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("workspaceSettings.newChannelName")}
            className={cn(fieldClass, "h-10 min-w-0 flex-1")}
          />
          <Button className="shrink-0" loading={creating} onClick={() => void submit()}>
            {t("workspaceSettings.createChannel")}
          </Button>
        </div>
      )}
      <div className="overflow-hidden rounded-lg border border-border">
        {channels.map((channel: ChannelDTO) => (
          <div
            key={channel.id}
            className="flex min-w-0 items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0"
          >
            <div className="flex items-center gap-2">
              <ChannelIcon kind={channel.kind} type={channel.type} size={16} />
              <div>
                <p className="text-sm font-medium text-content">{channel.name}</p>
                <p className="text-xs text-content-faint">{channel.topic ?? channel.type}</p>
              </div>
            </div>
            {canManage && channel.name !== "general" && (
              <Button size="sm" variant="ghost" onClick={() => setPendingDeleteId(channel.id)}>
                {t("workspaceSettings.deleteChannel")}
              </Button>
            )}
          </div>
        ))}
      </div>
      <ConfirmDialog
        open={pendingDeleteId !== null}
        title={t("workspaceSettings.deleteChannel")}
        description={t("workspaceSettings.deleteChannelConfirm")}
        confirmLabel={t("workspaceSettings.deleteChannel")}
        destructive
        loading={deleting}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={async () => {
          if (!pendingDeleteId) return;
          setDeleting(true);
          const ok = await deleteChannelById(pendingDeleteId);
          setDeleting(false);
          if (ok) setPendingDeleteId(null);
        }}
      />
    </div>
  );
}

function AuditSection() {
  return <AuditLogSection />;
}

function DangerSection() {
  const { t } = useTranslation();
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const deleteWorkspaceById = useChatStore((s) => s.deleteWorkspaceById);
  const cancelWorkspaceDeletion = useChatStore((s) => s.cancelWorkspaceDeletion);
  const workspaceMembers = useChatStore((s) => s.workspaceMembers);
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const closeWorkspaceSettings = useWorkspaceSettingsStore((s) => s.closeWorkspaceSettings);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [loading, setLoading] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");

  const leave = async () => {
    if (!workspace) return;
    setLoading(true);
    try {
      await api.leaveWorkspace(workspace.id);
      setConfirmLeave(false);
      closeWorkspaceSettings();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-danger">{t("workspaceSettings.dangerZone")}</h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.dangerDescription")}
        </p>
      </div>
      {workspace?.role !== "owner" && (
        <Button variant="ghost" loading={loading} onClick={() => setConfirmLeave(true)}>
          {t("workspaceSettings.leaveWorkspace")}
        </Button>
      )}
      {workspace?.role === "owner" && workspace.lifecycleState === "active" && (
        <div className="space-y-3 rounded-lg border border-danger/30 p-3">
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Account password"
          />
          <Input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={`Type DELETE ${workspace.name}`}
          />
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            {t("workspaceSettings.deleteWorkspace")}
          </Button>
        </div>
      )}
      {workspace?.role === "owner" && workspace.lifecycleState === "deletion_pending" && (
        <div className="space-y-3 rounded-lg border border-warning/30 p-3">
          <p className="text-sm text-content-muted">
            Deletion is scheduled for{" "}
            {workspace.deletionScheduledAt
              ? new Date(workspace.deletionScheduledAt).toLocaleString()
              : "the cooling-off deadline"}
            .
          </p>
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Account password"
          />
          <Button
            variant="ghost"
            loading={loading}
            onClick={async () => {
              if (!workspace) return;
              setLoading(true);
              await cancelWorkspaceDeletion(workspace.id, password);
              setLoading(false);
            }}
          >
            Cancel workspace deletion
          </Button>
        </div>
      )}
      {workspace?.role === "owner" && workspace.lifecycleState === "active" && (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <p className="text-sm font-medium">Transfer ownership</p>
          <select
            className={selectFieldClass}
            value={transferTargetId}
            onChange={(event) => setTransferTargetId(event.target.value)}
          >
            <option value="">Select an active member</option>
            {workspaceMembers
              .filter((member) => member.user.id !== currentUserId)
              .map((member) => (
                <option key={member.user.id} value={member.user.id}>
                  {member.workspaceDisplayName ?? member.user.displayName ?? member.user.username}
                </option>
              ))}
          </select>
          <Button
            variant="ghost"
            loading={loading}
            disabled={!transferTargetId || !password}
            onClick={async () => {
              if (!workspace) return;
              const exact = window.prompt(`Type TRANSFER ${workspace.name}`);
              if (!exact) return;
              setLoading(true);
              try {
                await api.transferWorkspaceOwnership(workspace.id, {
                  targetUserId: transferTargetId,
                  password,
                  confirmation: exact,
                });
                await loadWorkspaces();
              } finally {
                setLoading(false);
              }
            }}
          >
            Transfer ownership
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmLeave}
        title={t("workspaceSettings.leaveWorkspace")}
        description={t("workspaceSettings.leaveWorkspaceConfirm")}
        confirmLabel={t("workspaceSettings.leaveWorkspace")}
        destructive
        loading={loading}
        onClose={() => setConfirmLeave(false)}
        onConfirm={() => void leave()}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={t("workspaceSettings.deleteWorkspace")}
        description={t("workspaceSettings.deleteWorkspaceConfirm")}
        confirmLabel={t("workspaceSettings.deleteWorkspace")}
        destructive
        loading={loading}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!workspace) return;
          setLoading(true);
          const ok = await deleteWorkspaceById(workspace.id, {
            password,
            confirmation,
          });
          setLoading(false);
          if (ok) {
            setConfirmDelete(false);
            closeWorkspaceSettings();
          }
        }}
      />
    </div>
  );
}

function SectionContent({ section }: { section: WorkspaceSettingsSection }) {
  switch (section) {
    case "overview":
      return <OverviewSection />;
    case "features":
      return <FeaturesSection />;
    case "gifs":
      return <GifsSettingsSection />;
    case "members":
      return <MembersSection />;
    case "invitations":
      return <InvitationsSection />;
    case "roles":
      return <RolesSection />;
    case "channels":
      return <ChannelsSection />;
    case "audit":
      return <AuditSection />;
    case "danger":
      return <DangerSection />;
    default:
      return null;
  }
}

export function WorkspaceSettingsPanel() {
  const { t } = useTranslation();
  const open = useWorkspaceSettingsStore((s) => s.open);
  const section = useWorkspaceSettingsStore((s) => s.section);
  const closeWorkspaceSettings = useWorkspaceSettingsStore((s) => s.closeWorkspaceSettings);
  const setWorkspaceSettingsSection = useWorkspaceSettingsStore(
    (s) => s.setWorkspaceSettingsSection,
  );
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeWorkspaceSettings();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeWorkspaceSettings]);

  if (!open || !workspace) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay/60 p-4"
      onMouseDown={closeWorkspaceSettings}
    >
      <div
        className="flex h-[min(720px,90vh)] w-full max-w-5xl min-w-0 overflow-hidden rounded-lg border border-border bg-bg shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <SectionNav active={section} onSelect={setWorkspaceSettingsSection} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-5">
            <div>
              <p className="text-sm font-semibold text-content">{workspace.name}</p>
              <p className="text-xs text-content-faint">{t("workspaceSettings.title")}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={closeWorkspaceSettings}>
              {t("common.close")}
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            <SectionContent section={section} />
          </div>
        </div>
      </div>
    </div>
  );
}
