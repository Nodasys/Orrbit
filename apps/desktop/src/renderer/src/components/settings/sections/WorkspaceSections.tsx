import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api.js";
import { useChatStore } from "../../../store/chat.js";
import { useWorkspaceSettingsStore } from "../../../store/workspaceSettings.js";
import { Button } from "../../ui/Button.js";
import {
  ConfirmDialog,
  SettingsRow,
  SettingsSection,
} from "../SettingsControls.js";

export function WorkspacesSection() {
  const { t } = useTranslation();
  const workspaces = useChatStore((s) => s.workspaces);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const openWorkspaceSettings = useWorkspaceSettingsStore((s) => s.openWorkspaceSettings);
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
      description="Switch workspaces or open workspace administration for the active one."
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
              {workspace.id === activeWorkspaceId && (
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => openWorkspaceSettings()}
                >
                  Manage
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
