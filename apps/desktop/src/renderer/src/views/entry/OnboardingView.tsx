import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LIMITS } from "@orrbit/shared";
import { Button } from "../../components/ui/Button.js";
import { Input } from "../../components/ui/Input.js";
import { api } from "../../lib/api.js";
import { useAuthStore } from "../../store/auth.js";
import { useStartupStore } from "../../store/startup.js";
import { EntryShell } from "./EntryShell.js";
import { FormAlert } from "./FormAlert.js";

const ONBOARDING_VERSION = 1;

export function OnboardingView() {
  const { t } = useTranslation();
  const auth = useAuthStore();
  const startup = useStartupStore();
  const [step, setStep] = useState(0);
  const [displayName, setDisplayName] = useState(auth.user?.displayName ?? "");
  const [workspaceName, setWorkspaceName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const instanceName = startup.bootstrap?.instanceName ?? startup.activeConnection?.instanceName;
  const workspaceError =
    workspaceName.length > 0 && !workspaceName.trim()
      ? t("entry.onboarding.workspaceNameWhitespace")
      : null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("entry.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const saveIdentity = () =>
    run(async () => {
      if (displayName.trim() && displayName.trim() !== auth.user?.displayName) {
        const profile = await api.updateProfile({ displayName: displayName.trim() });
        await auth.updateUser(profile);
      }
      setStep(1);
    });

  const requestNotifications = () =>
    run(async () => {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      setStep(2);
    });

  const finish = (skipWorkspace = false) =>
    run(async () => {
      if (!skipWorkspace && workspaceError) throw new Error(workspaceError);
      if (!skipWorkspace && workspaceName.trim()) {
        await api.createWorkspace({ name: workspaceName.trim() });
      }
      const user = await api.completeOnboarding(ONBOARDING_VERSION);
      await auth.updateUser(user);
      useStartupStore.setState({
        phase: "authenticated",
        route: "app",
        explicitRoute: null,
      });
    });

  return (
    <EntryShell
      title={t(`entry.onboarding.step${step}.title`)}
      description={t(`entry.onboarding.step${step}.description`)}
      instanceName={instanceName}
      focusKey={step}
    >
      <div className="mb-6 flex gap-2" aria-label={t("entry.onboarding.progress")}>
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-accent" : "bg-border"}`}
          />
        ))}
      </div>
      {step === 0 && (
        <div className="flex flex-col gap-4">
          <Input
            label={t("entry.register.displayName")}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            autoComplete="name"
          />
          <Button loading={busy} onClick={() => void saveIdentity()}>
            {t("entry.actions.continue")}
          </Button>
        </div>
      )}
      {step === 1 && (
        <div className="flex flex-col gap-4">
          <FormAlert tone="info" message={t("entry.onboarding.notificationsExplanation")} />
          <Button loading={busy} onClick={() => void requestNotifications()}>
            {t("entry.onboarding.enableNotifications")}
          </Button>
          <Button variant="ghost" onClick={() => setStep(2)}>
            {t("entry.actions.notNow")}
          </Button>
        </div>
      )}
      {step === 2 && (
        <div className="flex flex-col gap-4">
          <Input
            label={t("entry.onboarding.workspaceName")}
            value={workspaceName}
            onChange={(event) => setWorkspaceName(event.target.value)}
            maxLength={LIMITS.WORKSPACE_NAME_MAX}
            error={workspaceError ?? undefined}
          />
          <Button loading={busy} onClick={() => void finish()}>
            {workspaceName.trim()
              ? t("entry.onboarding.createWorkspace")
              : t("entry.actions.finish")}
          </Button>
          {workspaceName.trim() && (
            <Button
              variant="ghost"
              onClick={() => {
                setWorkspaceName("");
                void finish(true);
              }}
            >
              {t("entry.actions.skip")}
            </Button>
          )}
        </div>
      )}
      {error && (
        <div className="mt-4">
          <FormAlert message={error} />
        </div>
      )}
    </EntryShell>
  );
}
