import {
  INCIDENT_LIFECYCLE,
  type IncidentLifecycle,
  type MaintenanceLifecycle,
  type PublicStatusDTO,
  STATUS_CAPABILITIES,
  STATUS_CAPABILITY_LABEL_KEYS,
  type StatusCapabilityId,
  type StatusManagementAccessDTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { Button } from "../ui/Button.js";

const inputClass =
  "h-9 w-full rounded-md border border-border bg-bg px-3 text-sm text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";
const textareaClass =
  "min-h-[72px] w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";

export function StatusManagementPanel({
  data,
  onChanged,
}: {
  data: PublicStatusDTO;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [access, setAccess] = useState<StatusManagementAccessDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [caps, setCaps] = useState<StatusCapabilityId[]>([]);

  const [updateLifecycle, setUpdateLifecycle] = useState<IncidentLifecycle>("identified");
  const [updateBody, setUpdateBody] = useState("");
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>("");

  const [maintTitle, setMaintTitle] = useState("");
  const [maintBody, setMaintBody] = useState("");
  const [maintStart, setMaintStart] = useState("");
  const [maintEnd, setMaintEnd] = useState("");
  const [maintCaps, setMaintCaps] = useState<StatusCapabilityId[]>([]);

  useEffect(() => {
    let cancelled = false;
    void api
      .getStatusManagementAccess()
      .then((next) => {
        if (!cancelled) setAccess(next);
      })
      .catch(() => {
        if (!cancelled) setAccess(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleCap = useCallback(
    (
      id: StatusCapabilityId,
      list: StatusCapabilityId[],
      set: (v: StatusCapabilityId[]) => void,
    ) => {
      set(list.includes(id) ? list.filter((c) => c !== id) : [...list, id]);
    },
    [],
  );

  if (!access?.canViewManagement) return null;

  const activeIncidents = data.activeIncidents.filter((i) => i.lifecycle !== "resolved");
  const openMaintenance = data.scheduledMaintenance;

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("status.manage.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg-panel px-4 py-4">
      <div>
        <h3 className="text-sm font-semibold text-content">{t("status.manage.title")}</h3>
        <p className="mt-1 text-xs text-content-muted">{t("status.manage.hint")}</p>
      </div>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      {access.canManageIncidents && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-content-faint">
            {t("status.manage.createIncident")}
          </h4>
          <input
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("status.manage.incidentTitle")}
            maxLength={160}
          />
          <textarea
            className={textareaClass}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("status.manage.incidentBody")}
            maxLength={1000}
          />
          <div className="flex flex-wrap gap-2">
            {STATUS_CAPABILITIES.map((id) => (
              <label
                key={id}
                className="inline-flex items-center gap-1.5 text-xs text-content-muted"
              >
                <input
                  type="checkbox"
                  checked={caps.includes(id)}
                  onChange={() => toggleCap(id, caps, setCaps)}
                />
                {t(STATUS_CAPABILITY_LABEL_KEYS[id])}
              </label>
            ))}
          </div>
          <Button
            size="sm"
            loading={busy}
            disabled={!title.trim() || !body.trim()}
            onClick={() =>
              void run(async () => {
                await api.createStatusIncident({
                  title: title.trim(),
                  body: body.trim(),
                  affectedCapabilities: caps,
                });
                setTitle("");
                setBody("");
                setCaps([]);
              })
            }
          >
            {t("status.manage.publishIncident")}
          </Button>

          {activeIncidents.length > 0 && (
            <div className="mt-2 flex flex-col gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-content-faint">
                {t("status.manage.updateIncident")}
              </h4>
              <select
                className={inputClass}
                value={selectedIncidentId}
                onChange={(e) => setSelectedIncidentId(e.target.value)}
              >
                <option value="">{t("status.manage.selectIncident")}</option>
                {activeIncidents.map((inc) => (
                  <option key={inc.id} value={inc.id}>
                    {inc.title}
                  </option>
                ))}
              </select>
              <select
                className={inputClass}
                value={updateLifecycle}
                onChange={(e) => setUpdateLifecycle(e.target.value as IncidentLifecycle)}
              >
                {INCIDENT_LIFECYCLE.map((life) => (
                  <option key={life} value={life}>
                    {t(`status.lifecycle.incident.${life}`)}
                  </option>
                ))}
              </select>
              <textarea
                className={textareaClass}
                value={updateBody}
                onChange={(e) => setUpdateBody(e.target.value)}
                placeholder={t("status.manage.updateBody")}
                maxLength={1000}
              />
              <Button
                size="sm"
                variant="subtle"
                loading={busy}
                disabled={!selectedIncidentId || !updateBody.trim()}
                onClick={() =>
                  void run(async () => {
                    await api.updateStatusIncident(selectedIncidentId, {
                      lifecycle: updateLifecycle,
                      body: updateBody.trim(),
                    });
                    setUpdateBody("");
                  })
                }
              >
                {t("status.manage.postUpdate")}
              </Button>
            </div>
          )}
        </div>
      )}

      {access.canManageMaintenance && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-content-faint">
            {t("status.manage.scheduleMaintenance")}
          </h4>
          <input
            className={inputClass}
            value={maintTitle}
            onChange={(e) => setMaintTitle(e.target.value)}
            placeholder={t("status.manage.maintenanceTitle")}
            maxLength={160}
          />
          <textarea
            className={textareaClass}
            value={maintBody}
            onChange={(e) => setMaintBody(e.target.value)}
            placeholder={t("status.manage.maintenanceBody")}
            maxLength={1000}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-content-muted">
              {t("status.manage.plannedStart")}
              <input
                type="datetime-local"
                className={inputClass}
                value={maintStart}
                onChange={(e) => setMaintStart(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-content-muted">
              {t("status.manage.plannedEnd")}
              <input
                type="datetime-local"
                className={inputClass}
                value={maintEnd}
                onChange={(e) => setMaintEnd(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {STATUS_CAPABILITIES.map((id) => (
              <label
                key={id}
                className="inline-flex items-center gap-1.5 text-xs text-content-muted"
              >
                <input
                  type="checkbox"
                  checked={maintCaps.includes(id)}
                  onChange={() => toggleCap(id, maintCaps, setMaintCaps)}
                />
                {t(STATUS_CAPABILITY_LABEL_KEYS[id])}
              </label>
            ))}
          </div>
          <Button
            size="sm"
            loading={busy}
            disabled={!maintTitle.trim() || !maintStart}
            onClick={() =>
              void run(async () => {
                await api.createStatusMaintenance({
                  title: maintTitle.trim(),
                  body: maintBody.trim() || null,
                  affectedCapabilities: maintCaps,
                  plannedStartAt: new Date(maintStart).toISOString(),
                  plannedEndAt: maintEnd ? new Date(maintEnd).toISOString() : null,
                });
                setMaintTitle("");
                setMaintBody("");
                setMaintStart("");
                setMaintEnd("");
                setMaintCaps([]);
              })
            }
          >
            {t("status.manage.publishMaintenance")}
          </Button>

          {openMaintenance.length > 0 && (
            <ul className="mt-1 flex flex-col gap-2">
              {openMaintenance.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-bg px-3 py-2"
                >
                  <span className="text-sm text-content">{item.title}</span>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ["in_progress", "status.manage.begin"],
                        ["completed", "status.manage.complete"],
                        ["cancelled", "status.manage.cancel"],
                      ] as Array<[MaintenanceLifecycle, string]>
                    ).map(([life, labelKey]) => (
                      <Button
                        key={life}
                        size="sm"
                        variant="ghost"
                        disabled={busy || item.lifecycle === life}
                        onClick={() =>
                          void run(async () => {
                            await api.updateStatusMaintenance(item.id, { lifecycle: life });
                          })
                        }
                      >
                        {t(labelKey)}
                      </Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
