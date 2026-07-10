import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GifProviderMode, GifSafeSearchLevel, WorkspaceGifSettingsDTO } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS, hasWorkspacePermission, roleAtLeast } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { formatApiErrorMessage } from "../../lib/formatApiError.js";
import { fieldClass, selectFieldClass } from "../../lib/fieldStyles.js";
import { useChatStore } from "../../store/chat.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

export function GifsSettingsSection() {
  const { t } = useTranslation();
  const workspace = useChatStore((s) =>
    s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const [settings, setSettings] = useState<WorkspaceGifSettingsDTO | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  const canManage =
    workspace &&
    (roleAtLeast(workspace.role, "owner") ||
      hasWorkspacePermission(workspace.role, null, WORKSPACE_PERMISSIONS.MANAGE_GIFS));
  const canManageProvider =
    workspace &&
    (roleAtLeast(workspace.role, "owner") ||
      hasWorkspacePermission(workspace.role, null, WORKSPACE_PERMISSIONS.MANAGE_GIF_PROVIDER));

  useEffect(() => {
    if (!workspace) return;
    setLoading(true);
    setError(null);
    void api
      .getWorkspaceGifSettings(workspace.id)
      .then((result) => setSettings(result.settings))
      .catch((err) => setError(formatApiErrorMessage(err, t("common.error"))))
      .finally(() => setLoading(false));
  }, [workspace, t]);

  if (!workspace || !canManage) {
    return <p className="text-sm text-content-muted">{t("workspaceSettings.adminOnly")}</p>;
  }

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  if (!settings) {
    return <p className="text-sm text-danger">{error ?? t("common.error")}</p>;
  }

  const save = async (patch: Parameters<typeof api.updateWorkspaceGifSettings>[1]) => {
    setSaving(true);
    setError(null);
    try {
      const result = await api.updateWorkspaceGifSettings(workspace.id, patch);
      setSettings(result.settings);
      if (patch.clearApiKey) setApiKey("");
    } catch (err) {
      setError(formatApiErrorMessage(err, t("common.error")));
    } finally {
      setSaving(false);
    }
  };

  const storagePct = Math.min(
    100,
    Math.round((settings.storageUsedBytes / settings.internalStorageLimitBytes) * 100),
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("gif.settings.title")}</h3>
        <p className="mt-1 text-sm text-content-muted">{t("gif.settings.description")}</p>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <label className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
        <span className="text-sm text-content">{t("gif.settings.enable")}</span>
        <input
          type="checkbox"
          checked={settings.gifsEnabled}
          disabled={saving}
          onChange={(event) => void save({ gifsEnabled: event.target.checked })}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm text-content">{t("gif.settings.source")}</span>
        <select
          className={selectFieldClass}
          value={settings.provider}
          disabled={saving || !canManageProvider}
          onChange={(event) =>
            void save({ provider: event.target.value as GifProviderMode })
          }
        >
          <option value="internal">{t("gif.settings.internal")}</option>
          <option value="giphy">{t("gif.settings.giphy")}</option>
          <option value="custom">{t("gif.settings.custom")}</option>
          <option value="disabled">{t("gif.settings.disabled")}</option>
        </select>
      </label>

      {settings.provider === "giphy" && canManageProvider && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <label className="block space-y-1">
            <span className="text-sm text-content">{t("gif.settings.giphyKey")}</span>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={
                settings.externalApiKeyConfigured
                  ? settings.externalApiKeyHint ?? t("gif.settings.keyConfigured")
                  : t("gif.settings.giphyKeyPlaceholder")
              }
              className={fieldClass}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={saving || !apiKey.trim()}
              onClick={() => void save({ provider: "giphy", apiKey: apiKey.trim() })}
            >
              {t("gif.settings.saveKey")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={testing}
              onClick={() => {
                setTesting(true);
                setTestMessage(null);
                void api
                  .testWorkspaceGifProvider(workspace.id)
                  .then((result) => setTestMessage(result.message))
                  .finally(() => setTesting(false));
              }}
            >
              {t("gif.settings.testConnection")}
            </Button>
            {settings.externalApiKeyConfigured && (
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => void save({ clearApiKey: true, provider: "internal" })}
              >
                {t("gif.settings.removeKey")}
              </Button>
            )}
          </div>
          {testMessage && <p className="text-xs text-content-muted">{testMessage}</p>}
          <p className="text-xs text-content-faint">{t("gif.settings.giphyPrivacy")}</p>
          <p className="text-xs text-content-faint">{t("gif.settings.giphyWarning")}</p>
        </div>
      )}

      <label className="block space-y-1">
        <span className="text-sm text-content">{t("gif.settings.safeSearch")}</span>
        <select
          className={selectFieldClass}
          value={settings.safeSearchLevel}
          disabled={saving}
          onChange={(event) =>
            void save({ safeSearchLevel: event.target.value as GifSafeSearchLevel })
          }
        >
          <option value="strict">{t("gif.settings.safeStrict")}</option>
          <option value="workplace">{t("gif.settings.safeWorkplace")}</option>
          <option value="moderate">{t("gif.settings.safeModerate")}</option>
        </select>
      </label>

      <label className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
        <span className="text-sm text-content">{t("gif.settings.allowUploads")}</span>
        <input
          type="checkbox"
          checked={settings.uploadsEnabled}
          disabled={saving}
          onChange={(event) => void save({ uploadsEnabled: event.target.checked })}
        />
      </label>

      <label className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
        <span className="text-sm text-content">{t("gif.settings.requireApproval")}</span>
        <input
          type="checkbox"
          checked={settings.requireApproval}
          disabled={saving}
          onChange={(event) => void save({ requireApproval: event.target.checked })}
        />
      </label>

      <p className="text-sm text-content-muted">
        {t("gif.settings.storageUsed", {
          used: Math.round(settings.storageUsedBytes / 1_048_576),
          limit: Math.round(settings.internalStorageLimitBytes / 1_048_576),
          pct: storagePct,
        })}
      </p>

      <p className="text-xs text-content-faint">{t("gif.settings.internalNoKey")}</p>
    </div>
  );
}
