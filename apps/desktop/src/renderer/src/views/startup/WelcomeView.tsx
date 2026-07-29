import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { useStartupStore } from "../../store/startup.js";
import { StartupLayout } from "./StartupLayout.js";

export function WelcomeView() {
  const { t } = useTranslation();
  const {
    bootstrap,
    activeConnection,
    openConnect,
    openLogin,
    openSetup,
    retryDetection,
    useAnotherInstance: switchInstance,
  } = useStartupStore();

  const configured = bootstrap?.configured === true;
  const unconfigured = bootstrap && !bootstrap.configured;

  return (
    <StartupLayout
      title={t("startup.welcome.title")}
      description={t("startup.welcome.description")}
      instanceLabel={activeConnection?.instanceName ?? activeConnection?.baseUrl ?? null}
    >
      <div className="flex flex-col gap-3">
        {configured && (
          <Button className="w-full" onClick={() => openLogin()}>
            {t("startup.actions.signIn")}
          </Button>
        )}
        {unconfigured && (
          <>
            <Button className="w-full" onClick={() => openSetup()}>
              {t("startup.actions.startSetup")}
            </Button>
            <Button className="w-full" variant="subtle" onClick={() => void switchInstance()}>
              {t("startup.actions.useAnotherInstance")}
            </Button>
          </>
        )}
        {!activeConnection && (
          <>
            <Button className="w-full" onClick={() => openConnect()}>
              {t("startup.actions.findInstance")}
            </Button>
            <Button className="w-full" variant="subtle" onClick={() => openConnect()}>
              {t("startup.actions.enterAddress")}
            </Button>
          </>
        )}
        {activeConnection && !bootstrap && (
          <Button className="w-full" onClick={() => void retryDetection()}>
            {t("startup.actions.retryConnection")}
          </Button>
        )}
      </div>
    </StartupLayout>
  );
}
