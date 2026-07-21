import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DmMessageRevisionDTO } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { Spinner } from "../ui/Spinner.js";
import { Button } from "../ui/Button.js";

export function DmRevisionModal({
  messageId,
  onClose,
}: {
  messageId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [revisions, setRevisions] = useState<DmMessageRevisionDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api
      .listDmRevisions(messageId)
      .then((res) => {
        if (!cancelled) setRevisions(res.revisions);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/40 p-4">
      <div className="flex max-h-[80vh] w-full max-w-md flex-col rounded-lg border border-border bg-bg-panel shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-content">{t("dm.editHistory")}</h2>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t("common.close", { defaultValue: "Close" })}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {loading && (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
          {!loading && !error && revisions.length === 0 && (
            <p className="text-sm text-content-muted">{t("dm.noRevisions")}</p>
          )}
          <ul className="space-y-3">
            {revisions.map((rev) => (
              <li key={rev.id} className="rounded-md border border-border bg-bg-raised px-3 py-2">
                <p className="text-[10px] text-content-faint">
                  #{rev.revisionNumber} ·{" "}
                  {rev.editor?.displayName || rev.editor?.username || t("dm.unknownUser")} ·{" "}
                  {new Date(rev.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-content">{rev.content}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
