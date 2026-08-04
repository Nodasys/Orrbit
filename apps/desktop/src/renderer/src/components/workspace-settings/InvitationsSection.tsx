import {
  buildWorkspaceInviteUrl,
  type CreateWorkspaceInviteInput,
  hasEffectiveWorkspacePermission,
  WORKSPACE_PERMISSIONS,
  type WorkspaceInviteDTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import { cn } from "../../lib/cn.js";
import { config } from "../../lib/config.js";
import { selectFieldClass } from "../../lib/fieldStyles.js";
import { useChatStore } from "../../store/chat.js";
import { useToastStore } from "../../store/toast.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

export function InvitationsSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((state) => state.activeWorkspaceId);
  const workspace = useChatStore(
    (state) => state.workspaces.find((item) => item.id === state.activeWorkspaceId) ?? null,
  );
  const [invites, setInvites] = useState<WorkspaceInviteDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<CreateWorkspaceInviteInput["expiresIn"]>("24h");
  const [maxUses, setMaxUses] = useState<CreateWorkspaceInviteInput["maxUses"]>("unlimited");
  const [error, setError] = useState<string | null>(null);
  const requestGeneration = useRef(0);
  const canManageInvites = workspace
    ? hasEffectiveWorkspacePermission(workspace, WORKSPACE_PERMISSIONS.MANAGE_INVITES)
    : false;
  const canCreateInvites = workspace
    ? hasEffectiveWorkspacePermission(workspace, WORKSPACE_PERMISSIONS.CREATE_INVITES)
    : false;

  const load = useCallback(async () => {
    if (!workspaceId || !canManageInvites) return;
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const next = await api.listWorkspaceInvites(workspaceId);
      if (generation === requestGeneration.current) setInvites(next);
    } catch (err) {
      if (generation === requestGeneration.current) {
        setError(err instanceof Error ? err.message : t("common.error"));
      }
    } finally {
      if (generation === requestGeneration.current) setLoading(false);
    }
  }, [canManageInvites, t, workspaceId]);

  useEffect(() => {
    if (!canManageInvites) return;
    void load();
    return () => {
      requestGeneration.current += 1;
    };
  }, [canManageInvites, load]);

  useEffect(() => {
    if (!canManageInvites) return;
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const nextExpiry = Math.min(
      ...invites
        .map((invite) => (invite.expiresAt ? new Date(invite.expiresAt).getTime() : Number.NaN))
        .filter((expiresAt) => Number.isFinite(expiresAt) && expiresAt > Date.now()),
    );
    const timer = Number.isFinite(nextExpiry)
      ? window.setTimeout(refresh, Math.max(0, nextExpiry - Date.now() + 50))
      : null;
    return () => {
      window.removeEventListener("focus", refresh);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [canManageInvites, invites, load]);

  if (!workspace || (!canManageInvites && !canCreateInvites)) {
    return <p className="text-sm text-content-muted">{t("workspaceSettings.adminOnly")}</p>;
  }

  const createInvite = async () => {
    if (!workspaceId) return;
    setCreating(true);
    setError(null);
    try {
      const invite = await api.createWorkspaceInvite(workspaceId, { expiresIn, maxUses });
      setInvites((current) => [invite, ...current.filter((item) => item.id !== invite.id)]);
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
      {error && (
        <div className="flex items-center justify-between gap-3 text-sm text-danger" role="alert">
          <span>{error}</span>
          {canManageInvites && (
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              {t("common.retry")}
            </Button>
          )}
        </div>
      )}
      {canCreateInvites && (
        <div className="grid gap-3 rounded-lg border border-border bg-bg-panel p-4 sm:grid-cols-2">
          <div>
            <label className="text-xs text-content-muted">
              {t("workspaceSettings.inviteExpires")}
            </label>
            <select
              value={expiresIn}
              onChange={(event) =>
                setExpiresIn(event.target.value as CreateWorkspaceInviteInput["expiresIn"])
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
              onChange={(event) =>
                setMaxUses(event.target.value as CreateWorkspaceInviteInput["maxUses"])
              }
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
      )}
      {canManageInvites && (
        <h4 className="text-sm font-medium text-content">
          {t("workspaceSettings.activeInvitations")}
        </h4>
      )}
      {!canManageInvites ? null : loading ? (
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
                    onClick={async () => {
                      const ok = await copyToClipboard(inviteUrl(invite.code));
                      if (ok) {
                        useToastStore.getState().push(t("common.copied"), "success");
                      } else {
                        setError(t("common.copyFailed"));
                      }
                    }}
                  >
                    {t("workspaceSettings.copyInviteLink")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={revokingId === invite.id}
                    onClick={async () => {
                      if (!workspaceId) return;
                      setRevokingId(invite.id);
                      setError(null);
                      try {
                        await api.revokeWorkspaceInvite(workspaceId, invite.id);
                        setInvites((current) => current.filter((item) => item.id !== invite.id));
                      } catch (err) {
                        setError(err instanceof Error ? err.message : t("common.error"));
                      } finally {
                        setRevokingId(null);
                      }
                    }}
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
