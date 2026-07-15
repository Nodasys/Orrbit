import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { Input } from "../../components/ui/Input.js";
import { useStartupStore } from "../../store/startup.js";
import { config } from "../../lib/config.js";
import { StartupLayout } from "./StartupLayout.js";

export function ConnectView() {
  const { t } = useTranslation();
  const {
    connectToAddress,
    discoverLocalInstances,
    discoveredInstances,
    probing,
    errorMessage,
    selectDiscoveredInstance,
    openWelcome,
  } = useStartupStore();
  const [address, setAddress] = useState(config.defaultApiUrl.replace(/^https?:\/\//, ""));

  useEffect(() => {
    void discoverLocalInstances();
  }, [discoverLocalInstances]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void connectToAddress(address);
  };

  return (
    <StartupLayout
      title={t("startup.connect.title")}
      description={t("startup.connect.description")}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label={t("startup.connect.addressLabel")}
          placeholder={t("startup.connect.addressPlaceholder")}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          autoFocus
          required
        />
        {errorMessage && <p className="text-sm text-danger">{errorMessage}</p>}
        <Button type="submit" className="w-full" loading={probing}>
          {t("startup.actions.connect")}
        </Button>
      </form>

      {discoveredInstances.length > 0 && (
        <div className="mt-6 space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-content-muted">
            {t("startup.connect.discovered")}
          </p>
          {discoveredInstances.map((instance) => (
            <button
              key={instance.apiBaseUrl}
              type="button"
              onClick={() => void selectDiscoveredInstance(instance.apiBaseUrl)}
              className="flex w-full flex-col rounded-lg border border-border px-3 py-2 text-left hover:border-brand"
            >
              <span className="text-sm font-medium text-content">{instance.label}</span>
              <span className="text-xs text-content-muted">{instance.baseUrl}</span>
              <span className="text-xs text-content-muted">
                {instance.bootstrap.configured
                  ? t("startup.connect.configured")
                  : t("startup.connect.notConfigured")}
              </span>
            </button>
          ))}
        </div>
      )}

      <Button className="mt-4 w-full" variant="ghost" onClick={() => openWelcome()}>
        {t("startup.actions.back")}
      </Button>
    </StartupLayout>
  );
}
