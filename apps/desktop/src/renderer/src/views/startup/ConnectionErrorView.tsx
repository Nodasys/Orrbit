import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { useStartupStore } from "../../store/startup.js";
import { StartupLayout } from "./StartupLayout.js";

export function ConnectionErrorView() {
  const { t } = useTranslation();
  const {
    errorMessage,
    activeConnection,
    retryDetection,
    useAnotherInstance: switchInstance,
    phase,
  } = useStartupStore();

  const title =
    phase === "incompatible"
      ? t("startup.errors.incompatibleTitle")
      : phase === "invalid_instance"
        ? t("startup.errors.invalidTitle")
        : t("startup.errors.unreachableTitle");

  const description = errorMessage ?? t("startup.errors.unreachableDescription");

  return (
    <StartupLayout
      title={title}
      description={description}
      instanceLabel={activeConnection?.instanceName ?? "Orrbit"}
    >
      <div className="flex flex-col gap-3">
        <Button className="w-full" onClick={() => void retryDetection()}>
          {t("startup.actions.retryConnection")}
        </Button>
        <Button className="w-full" variant="subtle" onClick={() => void switchInstance()}>
          {t("startup.actions.useAnotherInstance")}
        </Button>
      </div>
    </StartupLayout>
  );
}
