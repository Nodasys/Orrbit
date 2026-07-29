import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { useStartupStore } from "../../store/startup.js";
import { StartupLayout } from "./StartupLayout.js";

export function UnconfiguredInstanceView() {
  const { t } = useTranslation();
  const { activeConnection, openSetup, useAnotherInstance: switchInstance } = useStartupStore();

  return (
    <StartupLayout
      title={t("startup.unconfigured.title")}
      description={t("startup.unconfigured.description")}
      instanceLabel={activeConnection?.instanceName ?? activeConnection?.baseUrl ?? null}
    >
      <div className="flex flex-col gap-3">
        <Button className="w-full" onClick={() => openSetup()}>
          {t("startup.actions.startSetup")}
        </Button>
        <Button className="w-full" variant="subtle" onClick={() => void switchInstance()}>
          {t("startup.actions.useAnotherInstance")}
        </Button>
      </div>
    </StartupLayout>
  );
}
