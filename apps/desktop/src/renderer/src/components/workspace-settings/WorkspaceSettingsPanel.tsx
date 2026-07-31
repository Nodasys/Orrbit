import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ROLE_PERMISSION_LIST,
  WORKSPACE_PERMISSIONS,
  WORKSPACE_ICON_IMAGE_PRESET,
  IMAGE_SOURCE_MAX_BYTES,
  buildWorkspaceInviteUrl,
  roleAtLeast,
  type ChannelDTO,
  type CreateChannelInput,
  type CreateWorkspaceInviteInput,
  type UpdateWorkspaceInput,
  type UpdateWorkspaceFeaturesInput,
  type WorkspaceInviteDTO,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { config } from "../../lib/config.js";
import { cn } from "../../lib/cn.js";
import { fieldClass, selectFieldClass, textareaClass } from "../../lib/fieldStyles.js";
import { AuditLogSection } from "./AuditLogSection.js";
import { GifsSettingsSection } from "./GifsSettingsSection.js";
import { useChatStore } from "../../store/chat.js";
import { useAuthStore } from "../../store/auth.js";
import {
  useWorkspaceSettingsStore,
  type WorkspaceSettingsSection,
} from "../../store/workspaceSettings.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Input } from "../ui/Input.js";
import { Spinner } from "../ui/Spinner.js";
import { ImageUploadField } from "../image-editor/ImageUploadField.js";
import { ConfirmDialog } from "../modals/ContextModals.js";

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

function MembersSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((s) => s.activeWorkspaceId);
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const removeWorkspaceMember = useChatStore((s) => s.removeWorkspaceMember);
  const [members, setMembers] = useState<WorkspaceMemberDTO[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!workspaceId) return;
    setLoading(true);
    void api
      .listWorkspaceMembers(workspaceId, { search: search || undefined, limit: 100 })
      .then((page) => setMembers(page.members))
      .catch((err) => setError(err instanceof Error ? err.message : t("common.error")))
      .finally(() => setLoading(false));
  }, [workspaceId, search, t]);

  const canManage = workspace ? roleAtLeast(workspace.role, "admin") : false;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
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
        <div className="overflow-hidden rounded-lg border border-border">
          {members.map((member) => (
            <div
              key={member.id}
              className="flex min-w-0 items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar
                  name={member.user.displayName}
                  avatarUrl={member.user.avatarUrl}
                  size={32}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-content">
                    {member.workspaceDisplayName ?? member.user.displayName}
                  </p>
                  <p className="truncate text-xs text-content-faint">
                    {member.user.username ? `@${member.user.username}` : member.user.email}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-bg-hover px-2 py-0.5 text-xs capitalize text-content-muted">
                  {member.role}
                </span>
                {canManage && member.role !== "owner" && (
                  <Button size="sm" variant="ghost" onClick={() => setPendingRemoveId(member.id)}>
                    {t("workspaceSettings.removeMember")}
                  </Button>
                )}
              </div>
            </div>
          ))}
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
  }, [workspaceId, workspace?.role]);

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
  const roles = useMemo(
    () =>
      (["owner", "admin", "member"] as const).map((role) => ({
        role,
        permissions: ROLE_PERMISSION_LIST[role],
      })),
    [],
  );

  const labelForPermission = (permission: string) => {
    const entry = Object.entries(WORKSPACE_PERMISSIONS).find(([, value]) => value === permission);
    return entry?.[0] ?? permission;
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">
          {t("workspaceSettings.rolesPermissions")}
        </h3>
        <p className="mt-1 text-sm text-content-muted">{t("workspaceSettings.rolesDescription")}</p>
      </div>
      <div className="space-y-3">
        {roles.map((item) => (
          <div key={item.role} className="rounded-lg border border-border p-4">
            <p className="text-sm font-semibold capitalize text-content">{item.role}</p>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {item.permissions.map((permission) => (
                <li key={permission} className="text-xs text-content-muted">
                  {labelForPermission(permission)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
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
    const input: CreateChannelInput = { name: trimmed, type: "public" };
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
            <div>
              <p className="text-sm font-medium text-content">#{channel.name}</p>
              <p className="text-xs text-content-faint">{channel.topic ?? channel.type}</p>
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
