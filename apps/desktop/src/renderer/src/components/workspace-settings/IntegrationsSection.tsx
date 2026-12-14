import { hasWorkspacePermission, roleAtLeast, WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, type OutgoingWebhookDTO } from "../../lib/api.js";
import { fieldClass, selectFieldClass } from "../../lib/fieldStyles.js";
import { formatApiErrorMessage } from "../../lib/formatApiError.js";
import { useChatStore } from "../../store/chat.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

type Provider = OutgoingWebhookDTO["provider"];
type EventName = OutgoingWebhookDTO["events"][number];

export function IntegrationsSection() {
  const { t } = useTranslation();
  const workspace = useChatStore(
    (s) => s.workspaces.find((item) => item.id === s.activeWorkspaceId) ?? null,
  );
  const [webhooks, setWebhooks] = useState<OutgoingWebhookDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider>("discord");
  const [name, setName] = useState("Discord");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<EventName[]>(["update.published", "member.joined"]);

  const canManage = Boolean(
    workspace &&
      (roleAtLeast(workspace.role, "owner") ||
        hasWorkspacePermission(workspace.role, null, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE)),
  );

  const workspaceId = workspace?.id;
  useEffect(() => {
    if (!workspaceId || !canManage) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .listOutgoingWebhooks(workspaceId)
      .then((result) => {
        if (!cancelled) setWebhooks(result.webhooks);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiErrorMessage(err, "Could not load webhooks."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, canManage]);

  const toggleEvent = (event: EventName) => {
    setEvents((current) =>
      current.includes(event) ? current.filter((item) => item !== event) : [...current, event],
    );
  };

  const add = async () => {
    if (!workspace) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.createOutgoingWebhook(workspace.id, {
        provider,
        name: name.trim(),
        url: url.trim(),
        events,
      });
      setWebhooks((current) => [...current, result.webhook]);
      setUrl("");
    } catch (err) {
      setError(formatApiErrorMessage(err, "Could not add the webhook."));
    } finally {
      setSaving(false);
    }
  };

  const run = async (webhookId: string, action: "test" | "announce" | "delete") => {
    if (!workspace) return;
    setError(null);
    setNotice(null);
    try {
      if (action === "delete") {
        await api.deleteOutgoingWebhook(workspace.id, webhookId);
        setWebhooks((current) => current.filter((item) => item.id !== webhookId));
        return;
      }
      const result =
        action === "test"
          ? await api.testOutgoingWebhook(workspace.id, webhookId)
          : await api.announceOutgoingWebhook(workspace.id, webhookId);
      setNotice(result.message);
    } catch (err) {
      setError(formatApiErrorMessage(err, "The webhook request failed."));
    }
  };

  if (!workspace) return null;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">
          {t("workspaceSettings.integrations")}
        </h3>
        <p className="mt-1 text-sm text-content-muted">
          {t("workspaceSettings.integrationsDescription")}
        </p>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {notice && <p className="text-sm text-content-muted">{notice}</p>}
      {!canManage ? (
        <p className="text-sm text-content-muted">
          {t("workspaceSettings.integrationsManageHint")}
        </p>
      ) : loading ? (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      ) : (
        <>
          <form
            className="space-y-3 rounded-md border border-border p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <label className="block space-y-1">
              <span className="text-sm text-content">
                {t("workspaceSettings.integrationsProvider")}
              </span>
              <select
                className={selectFieldClass}
                value={provider}
                onChange={(event) => {
                  const next = event.target.value as Provider;
                  setProvider(next);
                  setName(next === "slack" ? "Slack" : next === "generic" ? "Webhook" : "Discord");
                }}
              >
                <option value="discord">{t("workspaceSettings.integrationsDiscord")}</option>
                <option value="slack">{t("workspaceSettings.integrationsSlack")}</option>
                <option value="generic">{t("workspaceSettings.integrationsGeneric")}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-content">
                {t("workspaceSettings.integrationsName")}
              </span>
              <input
                className={fieldClass}
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-content">
                {t("workspaceSettings.integrationsAddress")}
              </span>
              <input
                className={fieldClass}
                type="password"
                autoComplete="off"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
              <span className="text-xs text-content-muted">
                {t("workspaceSettings.integrationsAddressHint")}
              </span>
            </label>
            <fieldset className="space-y-2">
              <legend className="text-sm text-content">
                {t("workspaceSettings.integrationsEvents")}
              </legend>
              <label className="flex items-center gap-2 text-sm text-content">
                <input
                  type="checkbox"
                  checked={events.includes("update.published")}
                  onChange={() => toggleEvent("update.published")}
                />
                {t("workspaceSettings.integrationsUpdate")}
              </label>
              <label className="flex items-center gap-2 text-sm text-content">
                <input
                  type="checkbox"
                  checked={events.includes("member.joined")}
                  onChange={() => toggleEvent("member.joined")}
                />
                {t("workspaceSettings.integrationsMember")}
              </label>
            </fieldset>
            <Button
              type="submit"
              size="sm"
              loading={saving}
              disabled={!name.trim() || !url.trim() || events.length === 0}
            >
              {t("workspaceSettings.integrationsAdd")}
            </Button>
          </form>
          {webhooks.length === 0 ? (
            <p className="text-sm text-content-muted">{t("workspaceSettings.integrationsEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {webhooks.map((webhook) => (
                <li key={webhook.id} className="rounded-md border border-border p-3">
                  <p className="text-sm font-medium text-content">
                    {webhook.name} · {webhook.provider}
                  </p>
                  <p className="mt-1 break-all text-xs text-content-muted">{webhook.urlPreview}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="subtle" onClick={() => void run(webhook.id, "test")}>
                      {t("workspaceSettings.integrationsTest")}
                    </Button>
                    {webhook.events.includes("update.published") && (
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => void run(webhook.id, "announce")}
                      >
                        {t("workspaceSettings.integrationsAnnounce")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void run(webhook.id, "delete")}
                    >
                      {t("workspaceSettings.integrationsRemove")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
