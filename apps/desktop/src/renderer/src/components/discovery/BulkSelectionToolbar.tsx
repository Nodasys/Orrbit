import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BulkDownloadJobDTO, ConversationContentItemDTO } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { useToastStore } from "../../store/toast.js";
import {
  selectAllowsNonessentialPolling,
  useAppActivityStore,
} from "../../store/app-activity.js";
import { Button } from "../ui/Button.js";

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function BulkSelectionToolbar({
  conversationId,
  selectedIds,
  items,
  onClear,
}: {
  conversationId: string;
  selectedIds: string[];
  items: ConversationContentItemDTO[];
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const allowsPolling = useAppActivityStore(selectAllowsNonessentialPolling);
  const [job, setJob] = useState<BulkDownloadJobDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const jobIdRef = useRef<string | null>(null);

  const totalBytes = useMemo(() => {
    let sum = 0;
    for (const id of selectedIds) {
      const item = items.find((i) => i.attachmentId === id);
      sum += item?.sizeBytes ?? 0;
    }
    return sum;
  }, [items, selectedIds]);

  useEffect(() => {
    const jobId = jobIdRef.current;
    if (!jobId || !busy || !allowsPolling) return;

    let cancelled = false;
    const timer = window.setInterval(() => {
      void api.getBulkDownload(jobId).then(async (res) => {
        if (cancelled) return;
        setJob(res.job);
        if (res.job.status === "ready") {
          window.clearInterval(timer);
          jobIdRef.current = null;
          setBusy(false);
          try {
            const blob = await api.downloadBulkArchive(jobId);
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = res.job.archiveFilename ?? "orrbit-attachments.zip";
            a.click();
            URL.revokeObjectURL(url);
            pushToast(t("discovery.bulkReady", { defaultValue: "Archive downloaded" }), "success");
          } catch {
            pushToast(t("discovery.bulkFailed", { defaultValue: "Bulk download failed" }), "error");
          }
        } else if (
          res.job.status === "failed" ||
          res.job.status === "cancelled" ||
          res.job.status === "expired"
        ) {
          window.clearInterval(timer);
          jobIdRef.current = null;
          setBusy(false);
          pushToast(
            res.job.error ?? t("discovery.bulkFailed", { defaultValue: "Bulk download failed" }),
            "error",
          );
        }
      });
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [allowsPolling, busy, pushToast, t]);

  const start = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    try {
      const res = await api.createBulkDownload({
        attachmentIds: selectedIds,
        dmConversationId: conversationId,
      });
      setJob(res.job);
      jobIdRef.current = res.job.id;
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : t("discovery.bulkFailed", { defaultValue: "Bulk download failed" }),
        "error",
      );
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-panel px-3 py-2">
      <p className="text-[11px] text-content">
        {t("discovery.selectedCount", {
          defaultValue: "{{count}} selected · {{size}}",
          count: selectedIds.length,
          size: formatBytes(totalBytes),
        })}
      </p>
      {job && (job.status === "pending" || job.status === "preparing") && (
        <p className="text-[11px] text-content-faint">
          {t("discovery.preparingArchive", { defaultValue: "Preparing archive…" })} {job.progress}%
        </p>
      )}
      <Button size="sm" disabled={busy || selectedIds.length === 0} onClick={() => void start()}>
        {t("discovery.downloadSelected", { defaultValue: "Download selected" })}
      </Button>
      {job && (job.status === "pending" || job.status === "preparing") && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void api.cancelBulkDownload(job.id).then((r) => {
              setJob(r.job);
              jobIdRef.current = null;
              setBusy(false);
            })
          }
        >
          {t("common.cancel", { defaultValue: "Cancel" })}
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onClear}>
        {t("discovery.clearSelection", { defaultValue: "Clear" })}
      </Button>
    </div>
  );
}
