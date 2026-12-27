import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import { isWebClient } from "../../lib/config.js";
import { useAuthStore } from "../../store/auth.js";
import { useStartupStore } from "../../store/startup.js";
import { StartupLayout } from "./StartupLayout.js";

export function ConnectionErrorView() {
  const { t } = useTranslation();
  const authStatus = useAuthStore((state) => state.status);
  const logout = useAuthStore((state) => state.logout);
  const [copied, setCopied] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const {
    errorMessage,
    activeConnection,
    retryDetection,
    useAnotherInstance: switchInstance,
    phase,
    failedStage,
    errorCode,
    probing,
  } = useStartupStore();

  const title =
    phase === "incompatible"
      ? t("startup.errors.incompatibleTitle")
      : phase === "invalid_instance"
        ? t("startup.errors.invalidTitle")
        : t("startup.errors.unreachableTitle");

  const description = errorMessage ?? t("startup.errors.unreachableDescription");

  const copyDiagnostics = async () => {
    const report = await window.orrbit.diagnostics.previewReport({
      connection: { startupStage: failedStage, errorCode },
      messages: {},
      update: {},
      resourcePolicy: {},
    });
    const ok = await copyToClipboard(JSON.stringify(report, null, 2));
    if (ok) setCopied(true);
  };

  const repairCaches = async () => {
    if (!window.confirm(t("startup.recovery.repairConfirm"))) return;
    setRepairing(true);
    try {
      await window.orrbit.recovery.repairCaches();
      window.location.reload();
    } finally {
      setRepairing(false);
    }
  };

  return (
    <StartupLayout
      title={title}
      description={description}
      instanceLabel={activeConnection?.instanceName ?? "Orrbit"}
    >
      <div className="flex flex-col gap-3">
        {failedStage && (
          <p className="rounded-md border border-border bg-bg-panel px-3 py-2 text-xs text-content-muted">
            {t("startup.recovery.failedStage", {
              stage: t(`startup.progress.${failedStage}`),
            })}
          </p>
        )}
        <Button className="w-full" loading={probing} onClick={() => void retryDetection()}>
          {t("startup.actions.retryConnection")}
        </Button>
        {!isWebClient && (
          <Button className="w-full" variant="subtle" onClick={() => void switchInstance()}>
            {t("startup.actions.useAnotherInstance")}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => void window.orrbit.diagnostics.openLogs()}>
            {t("startup.recovery.openLogs")}
          </Button>
          <Button variant="ghost" onClick={() => void copyDiagnostics()}>
            {copied ? t("startup.recovery.copied") : t("startup.recovery.copyDiagnostics")}
          </Button>
          <Button variant="ghost" onClick={() => void window.orrbit.recovery.restartSafeOnce()}>
            {t("startup.recovery.safeMode")}
          </Button>
          <Button variant="ghost" loading={repairing} onClick={() => void repairCaches()}>
            {t("startup.recovery.repairCaches")}
          </Button>
          {authStatus === "authenticated" && (
            <Button variant="ghost" onClick={() => void logout()}>
              {t("startup.recovery.signOut")}
            </Button>
          )}
          <Button variant="ghost" onClick={() => void window.orrbit.recovery.quit()}>
            {t("startup.recovery.quit")}
          </Button>
        </div>
      </div>
    </StartupLayout>
  );
}
