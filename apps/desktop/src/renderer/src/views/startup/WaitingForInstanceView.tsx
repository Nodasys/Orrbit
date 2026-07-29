import { useTranslation } from "react-i18next";
import { CenteredSpinner } from "../../components/ui/Spinner.js";
import { Button } from "../../components/ui/Button.js";
import { useStartupStore } from "../../store/startup.js";
import { StartupLayout } from "./StartupLayout.js";

export function WaitingForInstanceView() {
  const { t } = useTranslation();
  const { useAnotherInstance: switchInstance } = useStartupStore();

  return (
    <StartupLayout
      title={t("startup.waiting.title")}
      description={t("startup.waiting.description")}
    >
      <div className="flex flex-col items-center gap-4">
        <CenteredSpinner label={t("startup.waiting.working")} />
        <Button variant="ghost" onClick={() => void switchInstance()}>
          {t("startup.actions.useAnotherInstance")}
        </Button>
      </div>
    </StartupLayout>
  );
}
