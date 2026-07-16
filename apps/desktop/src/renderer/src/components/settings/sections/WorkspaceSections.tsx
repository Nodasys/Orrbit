import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api.js";
import { useAuthStore } from "../../../store/auth.js";
import { useChatStore } from "../../../store/chat.js";
import { useSettingsStore } from "../../../store/settings.js";
import type {
  WorkspaceMemberDTO,
  WorkspaceRoleDefinitionDTO,
} from "../../../store/settings.js";
import { Avatar } from "../../ui/Avatar.js";
import { Button } from "../../ui/Button.js";
import { Spinner } from "../../ui/Spinner.js";
import {
  ConfirmDialog,
  IntegrationCard,
  SettingsRow,
  SettingsSection,
  UnavailableBanner,
} from "../SettingsControls.js";

const INTEGRATION_KEYS = [
  { id: "webhooks", name: "Webhooks", description: "Send workspace events to external URLs." },
  { id: "oauth", name: "OAuth apps", description: "Authorize third-party applications." },
  { id: "apiKeys", name: "API keys", description: "Programmatic access to workspace data." },
  { id: "slack", name: "Slack bridge", description: "Mirror channels with a Slack workspace." },
  { id: "github", name: "GitHub", description: "Link repositories and pull requests." },
];

export function WorkspacesSection() {
  const { t } = useTranslation();
  const workspaces = useChatStore((s) => s.workspaces);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  const leave = async (workspaceId: string) => {
    setLeavingId(workspaceId);
    setError(null);
    try {
      await api.leaveWorkspace(workspaceId);
      await loadWorkspaces();
      setConfirmLeave(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave workspace.");
    } finally {
      setLeavingId(null);
    }
  };

  return (
    <SettingsSection
      title={t("settings.nav.workspaces", { defaultValue: "Workspaces" })}
      description="Switch between workspaces or leave ones you no longer need."
    >
      {error && (
        <p className="border-b border-border px-4 py-3 text-xs text-danger">{error}</p>
      )}
      {workspaces.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">You are not in any workspace.</p>
      ) : (
        workspaces.map((workspace) => (
          <SettingsRow
            key={workspace.id}
            label={workspace.name}
            description={
              workspace.id === activeWorkspaceId ? "Currently active" : workspace.slug
            }
          >
            <div className="flex flex-wrap gap-2">
              {workspace.id !== activeWorkspaceId && (
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => void selectWorkspace(workspace.id)}
                >
                  Switch
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirmLeave(workspace.id)}
              >
                Leave
              </Button>
            </div>
          </SettingsRow>
        ))
      )}

      <ConfirmDialog
        open={confirmLeave !== null}
        title="Leave workspace"
        description="You will lose access to channels and conversations in this workspace."
        confirmLabel="Leave workspace"
        destructive
        loading={leavingId !== null}
        onCancel={() => setConfirmLeave(null)}
        onConfirm={() => {
          if (confirmLeave) void leave(confirmLeave);
        }}
      />
    </SettingsSection>
  );
}

export function MembersSection() {
  const { t } = useTranslation();
  const authStatus = useAuthStore((s) => s.status);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const [members, setMembers] = useState<WorkspaceMemberDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId || authStatus !== "authenticated") return;
    setLoading(true);
    setError(null);
    void api
      .listWorkspaceMembers(activeWorkspaceId, { search: search || undefined, limit: 50 })
      .then((page) => setMembers(page.members))
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load members."),
      )
      .finally(() => setLoading(false));
  }, [activeWorkspaceId, authStatus, search]);

  if (!activeWorkspaceId) {
    return (
      <UnavailableBanner
        title="No workspace selected"
        reason="Select a workspace from the Workspaces section first."
      />
    );
  }

  return (
    <SettingsSection
      title={t("settings.nav.members", { defaultValue: "Members" })}
      description="People in your active workspace."
    >
      <div className="border-b border-border px-4 py-3">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search members"
          className="h-9 w-full rounded-md border border-border bg-bg px-3 text-sm text-content placeholder:text-content-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      </div>
      {loading ? (
        <div className="flex justify-center px-4 py-6">
          <Spinner />
        </div>
      ) : error ? (
        <p className="px-4 py-4 text-sm text-danger">{error}</p>
      ) : members.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">No members found.</p>
      ) : (
        members.map((member) => (
          <div
            key={member.id}
            className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
          >
            <Avatar
              name={member.user.displayName}
              avatarUrl={member.user.avatarUrl}
              size={36}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-content">
                {member.user.displayName}
              </p>
              <p className="truncate text-xs text-content-muted">
                {member.user.email ||
                  t("members.emailHidden", { defaultValue: "Email hidden" })}
              </p>
            </div>
            <span className="rounded bg-bg-hover px-2 py-0.5 text-[10px] uppercase tracking-wide text-content-muted">
              {member.role}
            </span>
          </div>
        ))
      )}
    </SettingsSection>
  );
}

export function RolesSection() {
  const { t } = useTranslation();
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const [roles, setRoles] = useState<WorkspaceRoleDefinitionDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    void api
      .listWorkspaceRoles(activeWorkspaceId)
      .then(setRoles)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load roles."),
      )
      .finally(() => setLoading(false));
  }, [activeWorkspaceId]);

  if (!activeWorkspaceId) {
    return (
      <UnavailableBanner
        title="No workspace selected"
        reason="Select a workspace from the Workspaces section first."
      />
    );
  }

  return (
    <SettingsSection
      title={t("settings.nav.rolesPermissions", { defaultValue: "Roles and permissions" })}
      description="Custom roles defined in your active workspace."
    >
      {loading ? (
        <div className="flex justify-center px-4 py-6">
          <Spinner />
        </div>
      ) : error ? (
        <p className="px-4 py-4 text-sm text-danger">{error}</p>
      ) : roles.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">
          No custom roles. Default workspace roles apply.
        </p>
      ) : (
        roles.map((role) => (
          <SettingsRow
            key={role.id}
            label={role.name}
            description={`${role.memberCount} member${role.memberCount === 1 ? "" : "s"}`}
          >
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: role.color }}
              aria-hidden
            />
          </SettingsRow>
        ))
      )}
    </SettingsSection>
  );
}

function IntegrationRow({
  id,
  name,
  description,
}: {
  id: string;
  name: string;
  description: string;
}) {
  const capabilities = useSettingsStore((s) => s.capabilities);
  const entry = capabilities?.unavailable[id];
  const available = !entry;

  return (
    <IntegrationCard
      name={name}
      description={description}
      available={available}
      reason={entry?.reason}
      action={
        available ? (
          <Button size="sm" variant="subtle" disabled>
            Configure
          </Button>
        ) : undefined
      }
    />
  );
}

export function IntegrationsSection() {
  const { t } = useTranslation();
  const capabilities = useSettingsStore((s) => s.capabilities);

  return (
    <SettingsSection
      title={t("settings.nav.integrations", { defaultValue: "Integrations" })}
      description="Connect Orrbit with external services."
    >
      {!capabilities && (
        <p className="px-4 py-4 text-sm text-content-muted">Loading capabilities…</p>
      )}
      {INTEGRATION_KEYS.map((integration) => (
        <IntegrationRow key={integration.id} {...integration} />
      ))}
    </SettingsSection>
  );
}

export function ConnectedAppsSection() {
  const { t } = useTranslation();
  const capabilities = useSettingsStore((s) => s.capabilities);
  const connectedApps = capabilities?.unavailable.connectedApps;

  const apps = [
    { id: "google", name: "Google", description: "Sign in and calendar sync." },
    { id: "microsoft", name: "Microsoft", description: "Office 365 and Teams bridge." },
    { id: "notion", name: "Notion", description: "Embed pages and sync docs." },
  ];

  return (
    <SettingsSection
      title={t("settings.nav.connectedApps", { defaultValue: "Connected apps" })}
      description="Third-party apps authorized for your account."
    >
      {connectedApps && (
        <div className="border-b border-border px-4 py-3">
          <UnavailableBanner
            title="Connected apps unavailable"
            reason={connectedApps.reason}
          />
        </div>
      )}
      {apps.map((app) => {
        const unavailable = capabilities?.unavailable[app.id];
        return (
          <IntegrationCard
            key={app.id}
            name={app.name}
            description={app.description}
            available={!unavailable}
            reason={unavailable?.reason}
            connected={false}
            action={
              !unavailable ? (
                <Button size="sm" variant="subtle" disabled>
                  Connect
                </Button>
              ) : undefined
            }
          />
        );
      })}
    </SettingsSection>
  );
}
