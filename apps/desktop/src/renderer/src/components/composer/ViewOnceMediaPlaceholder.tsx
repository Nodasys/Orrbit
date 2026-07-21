import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TemporaryPolicyDTO } from "@orrbit/shared";
import { api } from "../../lib/api.js";

export function ViewOnceMediaPlaceholder({
  policy,
  onOpened,
}: {
  policy: TemporaryPolicyDTO;
  onOpened: (accessToken: string) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (policy.state === "expired" || policy.state === "deleted") {
    return (
      <div className="rounded-md border border-border bg-bg-panel px-3 py-4 text-center text-[12px] text-content-faint">
        {t("composer.temporaryExpired", { defaultValue: "Temporary media expired" })}
      </div>
    );
  }

  if (!policy.canOpen && policy.viewerHasOpened) {
    return (
      <div className="rounded-md border border-border bg-bg-panel px-3 py-4 text-center text-[12px] text-content-faint">
        {t("composer.viewOnceConsumed", { defaultValue: "View-once media already opened" })}
      </div>
    );
  }

  return (
    <div className="rounded-md border border-dashed border-border bg-bg-panel px-3 py-4 text-center">
      <p className="text-sm text-content">
        {policy.kind === "view_once"
          ? t("composer.viewOnceLocked", { defaultValue: "View-once media" })
          : t("composer.temporaryLocked", { defaultValue: "Temporary media" })}
      </p>
      <p className="mt-1 text-[10px] text-content-faint">
        {t("composer.temporaryDisclaimer", {
          defaultValue: "Orrbit cannot prevent screenshots or screen recording.",
        })}
      </p>
      {policy.canOpen && (
        <button
          type="button"
          disabled={busy}
          className="mt-3 rounded-md bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-fg disabled:opacity-50"
          onClick={() => {
            setBusy(true);
            setError(null);
            void api
              .openTemporaryMedia(policy.id)
              .then((result) => onOpened(result.accessToken))
              .catch((err: unknown) => {
                setError(err instanceof Error ? err.message : "Failed to open");
              })
              .finally(() => setBusy(false));
          }}
        >
          {t("composer.openTemporary", { defaultValue: "Open" })}
        </button>
      )}
      {error && <p className="mt-2 text-[11px] text-danger">{error}</p>}
    </div>
  );
}
