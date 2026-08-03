import type { InstallationWizardStep } from "@orrbit/shared";
import { LIMITS, validateUsernameFormat } from "@orrbit/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSelect } from "../components/settings/LanguageSelect.js";
import { PasswordStrengthField } from "../components/settings/PasswordStrengthField.js";
import { UsernameField } from "../components/settings/UsernameField.js";
import { Button } from "../components/ui/Button.js";
import { Input } from "../components/ui/Input.js";
import { OrrbitLogo } from "../components/ui/OrrbitLogo.js";
import { CenteredSpinner, Spinner } from "../components/ui/Spinner.js";
import i18n from "../i18n/index.js";
import { ApiError, api } from "../lib/api.js";
import { useSettingsStore } from "../store/settings.js";
import { useSetupStore } from "../store/setup.js";

const STEP_ORDER: InstallationWizardStep[] = [
  "welcome",
  "language",
  "administrator",
  "instance",
  "storage",
  "network",
  "startup",
  "backup",
  "review",
  "applying",
  "success",
];

const WELCOME_STEPS = ["account", "instance", "preferences"] as const;

const BACK_STEP: Partial<Record<InstallationWizardStep, InstallationWizardStep>> = {
  language: "welcome",
  administrator: "language",
  instance: "administrator",
  storage: "instance",
  network: "storage",
  startup: "network",
  backup: "startup",
  review: "backup",
};

interface SetupWizardViewProps {
  onComplete: () => Promise<void>;
}

export function SetupWizardView({ onComplete }: SetupWizardViewProps) {
  const { t } = useTranslation();
  const {
    loading,
    status,
    progress,
    review,
    summary,
    storageOptions,
    networkOptions,
    error,
    hydrate,
    start,
    saveLanguage,
    goBack,
    createAdministrator,
    saveInstance,
    loadStorageOptions,
    saveStorage,
    loadNetworkOptions,
    saveNetwork,
    saveStartup,
    saveBackup,
    loadReview,
    apply,
    pollProgress,
    loadSummary,
    installationSessionToken,
  } = useSetupStore();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);

  const currentStep = status?.currentStep ?? "welcome";
  const stepIndex = STEP_ORDER.indexOf(currentStep);
  const displayStep = Math.min(Math.max(stepIndex, 0), 8);

  const [language, setLanguage] = useState<"en" | "fr">("en");
  const [username, setUsername] = useState("");
  const [usernameCheckState, setUsernameCheckState] = useState<
    "idle" | "invalid" | "waiting" | "checking" | "available" | "unavailable" | "error"
  >("idle");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [instanceName, setInstanceName] = useState("My Orrbit");
  const [description, setDescription] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [timeZone, setTimeZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [dateFormat, setDateFormat] = useState<"MDY" | "DMY" | "YMD">("DMY");
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">("24h");
  const [storageMode, setStorageMode] = useState("recommended");
  const [localNetworkAccess, setLocalNetworkAccess] = useState(false);
  const [hostname, setHostname] = useState("");
  const [port, setPort] = useState<number | "">("");
  const [startAutomatically, setStartAutomatically] = useState(true);
  const [openAutomatically, setOpenAutomatically] = useState(true);
  const [launchFullscreen, setLaunchFullscreen] = useState(false);
  const [keepRunning, setKeepRunning] = useState(true);
  const [automaticBackups, setAutomaticBackups] = useState(true);
  const [backupFrequency, setBackupFrequency] = useState<"daily" | "weekly" | "manual">("daily");
  const [backupTime, setBackupTime] = useState("03:00");
  const [retentionCount, setRetentionCount] = useState(7);
  const [runTestBackup, setRunTestBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const usernameAvailable = usernameCheckState === "available";
  const usernamePending = usernameCheckState === "checking" || usernameCheckState === "waiting";

  const adminContinueEnabled = useMemo(() => {
    const usernameValidation = validateUsernameFormat(username);
    return (
      usernameValidation.valid &&
      usernameAvailable &&
      !usernamePending &&
      displayName.trim().length > 0 &&
      email.trim().length > 0 &&
      password.length >= LIMITS.PASSWORD_MIN &&
      password === passwordConfirm &&
      !busy
    );
  }, [
    username,
    usernameAvailable,
    usernamePending,
    displayName,
    email,
    password,
    passwordConfirm,
    busy,
  ]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [storageTestMessage, setStorageTestMessage] = useState<string | null>(null);
  const [networkPreview, setNetworkPreview] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (status?.state === "completed") {
      void loadSummary();
    }
  }, [status?.state, loadSummary]);

  useEffect(() => {
    if (currentStep === "storage") void loadStorageOptions();
    if (currentStep === "network") void loadNetworkOptions();
    if (currentStep === "review") void loadReview();
    if (currentStep === "success") void loadSummary();
  }, [currentStep, loadStorageOptions, loadNetworkOptions, loadReview, loadSummary]);

  useEffect(() => {
    if (currentStep !== "applying" && status?.state !== "installation_validation") return;
    const timer = window.setInterval(() => {
      void pollProgress().then(() => {
        const next = useSetupStore.getState().status;
        if (next?.state === "completed") void loadSummary();
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [currentStep, status?.state, pollProgress, loadSummary]);

  useEffect(() => {
    if (review?.accessUrl) setNetworkPreview(review.accessUrl);
  }, [review?.accessUrl]);

  const combinedError = localError ?? error;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setLocalError(null);
    setUsernameError(null);
    setEmailError(null);
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.field === "username") {
          setUsernameError(err.message);
        } else if (err.field === "email") {
          setEmailError(err.message);
        } else {
          setLocalError(err.message);
        }
      } else {
        setLocalError(err instanceof Error ? err.message : t("setup.errors.generic"));
      }
    } finally {
      setBusy(false);
    }
  };

  const applyLanguage = async (nextLanguage: "en" | "fr") => {
    void i18n.changeLanguage(nextLanguage);
    if (machine) {
      await updateMachine({ language: nextLanguage });
    }
  };

  const handleLanguageContinue = () =>
    run(async () => {
      await saveLanguage(language);
      await applyLanguage(language);
    });

  const handleAdminContinue = (e: FormEvent) => {
    e.preventDefault();
    if (!adminContinueEnabled) return;
    if (password !== passwordConfirm) {
      setLocalError(t("setup.admin.passwordMismatch"));
      return;
    }
    void run(async () => {
      await createAdministrator({ username, displayName, email, password, passwordConfirm });
      setPassword("");
      setPasswordConfirm("");
    });
  };

  const handleTestStorage = () =>
    run(async () => {
      const result = await api.testInstallationStorage(
        { mode: storageMode as "recommended" | "custom" | "external", customPath: undefined },
        installationSessionToken,
      );
      setStorageTestMessage(result.ok ? t("setup.storage.ready") : result.message);
    });

  const handleTestNetwork = () =>
    run(async () => {
      const result = await api.testInstallationNetwork(
        {
          localNetworkAccess,
          hostname: hostname || undefined,
          port: port === "" ? undefined : port,
        },
        installationSessionToken,
      );
      if (result.ok && result.accessUrl) {
        setNetworkPreview(result.accessUrl);
        setQrCode(result.qrCodeDataUrl ?? null);
      }
      setLocalError(result.ok ? null : result.message);
    });

  const handleOpenOrrbit = async () => {
    await onComplete();
  };

  const selectedStorage = useMemo(
    () => storageOptions.find((option) => option.mode === storageMode || option.id === storageMode),
    [storageOptions, storageMode],
  );

  const showBack = BACK_STEP[currentStep] !== undefined && currentStep !== "applying";

  if (loading && !status) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg">
        <CenteredSpinner label={t("setup.loading")} />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-bg">
      <div className="absolute inset-x-0 top-0 h-10 app-drag" />
      <div className="app-no-drag min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto flex w-full max-w-xl flex-col px-6 py-6 sm:py-10">
          <header className="mb-6 shrink-0 flex flex-col items-center text-center sm:mb-8">
            <OrrbitLogo size={56} className="rounded-2xl" />
            {currentStep === "welcome" ? (
              <>
                <h1 className="mt-4 text-2xl font-semibold text-content">
                  {t("setup.welcome.heading")}
                </h1>
                <p className="mt-2 max-w-md text-sm text-content-muted">
                  {t("setup.welcome.description")}
                </p>
              </>
            ) : (
              <>
                <h1 className="mt-4 text-2xl font-semibold text-content">{t("setup.title")}</h1>
                {currentStep !== "success" && currentStep !== "applying" && (
                  <p className="mt-2 text-sm text-content-muted">
                    {t("setup.stepCounter", { current: displayStep, total: 8 })}
                  </p>
                )}
              </>
            )}
          </header>

          <div className="rounded-xl border border-border bg-bg-panel p-6 shadow-sm">
            {currentStep === "welcome" && (
              <div className="flex flex-col gap-4">
                <ul className="grid gap-3">
                  {WELCOME_STEPS.map((step, index) => (
                    <li
                      key={step}
                      className="flex items-start gap-3 rounded-lg border border-border bg-bg-raised/60 px-4 py-3"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-semibold text-brand">
                        {index + 1}
                      </span>
                      <div className="min-w-0 text-left">
                        <p className="text-sm font-medium text-content">
                          {t(`setup.welcome.steps.${step}.title`)}
                        </p>
                        <p className="mt-0.5 text-xs text-content-muted">
                          {t(`setup.welcome.steps.${step}.description`)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="text-center text-xs text-content-muted">
                  {t("setup.welcome.footnote")}
                </p>
              </div>
            )}

            {currentStep === "language" && (
              <>
                <h2 className="text-lg font-medium text-content">{t("setup.language.heading")}</h2>
                <p className="mt-2 text-sm text-content-muted">{t("setup.language.description")}</p>
                <div className="mt-6">
                  <LanguageSelect
                    value={language}
                    onChange={(value) => {
                      setLanguage(value);
                      void applyLanguage(value);
                    }}
                  />
                </div>
              </>
            )}

            {currentStep === "administrator" && (
              <form onSubmit={handleAdminContinue} className="space-y-4">
                <h2 className="text-lg font-medium text-content">{t("setup.admin.heading")}</h2>
                <p className="text-sm text-content-muted">{t("setup.admin.description")}</p>
                <UsernameField
                  label={t("setup.admin.username")}
                  placeholder={t("setup.admin.username")}
                  value={username}
                  onChange={(value) => {
                    setUsername(value);
                    setUsernameError(null);
                  }}
                  onStateChange={setUsernameCheckState}
                  serverError={usernameError}
                  required
                />
                <Input
                  label={t("setup.admin.displayName")}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
                <p className="text-xs text-content-muted">{t("setup.admin.displayNameHint")}</p>
                <Input
                  label={t("setup.admin.email")}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                {emailError && <p className="text-xs text-danger">{emailError}</p>}
                <div className="flex flex-col gap-2">
                  <Input
                    label={t("setup.admin.password")}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={LIMITS.PASSWORD_MIN}
                    required
                  />
                  {password.length > 0 && <PasswordStrengthField password={password} />}
                </div>
                <Input
                  label={t("setup.admin.passwordConfirm")}
                  type="password"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  required
                />
              </form>
            )}

            {currentStep === "instance" && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-content">{t("setup.instance.heading")}</h2>
                <Input
                  label={t("setup.instance.name")}
                  value={instanceName}
                  onChange={(e) => setInstanceName(e.target.value)}
                />
                <Input
                  label={t("setup.instance.description")}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <Input
                  label={t("setup.instance.organization")}
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                />
                <Input
                  label={t("setup.instance.timeZone")}
                  value={timeZone}
                  onChange={(e) => setTimeZone(e.target.value)}
                />
                <label className="block text-sm text-content-muted">
                  {t("setup.instance.dateFormat")}
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value as typeof dateFormat)}
                  >
                    <option value="DMY">{t("settings.region.dateDmy")}</option>
                    <option value="MDY">{t("settings.region.dateMdy")}</option>
                    <option value="YMD">{t("settings.region.dateYmd")}</option>
                  </select>
                </label>
                <label className="block text-sm text-content-muted">
                  {t("setup.instance.timeFormat")}
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
                    value={timeFormat}
                    onChange={(e) => setTimeFormat(e.target.value as typeof timeFormat)}
                  >
                    <option value="24h">{t("settings.region.time24h")}</option>
                    <option value="12h">{t("settings.region.time12h")}</option>
                  </select>
                </label>
              </div>
            )}

            {currentStep === "storage" && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-content">{t("setup.storage.heading")}</h2>
                <p className="text-sm text-content-muted">{t("setup.storage.description")}</p>
                {storageOptions.map((option) => (
                  <label
                    key={option.id}
                    className="flex cursor-pointer gap-3 rounded-lg border border-border p-3"
                  >
                    <input
                      type="radio"
                      name="storage"
                      checked={storageMode === option.mode || storageMode === option.id}
                      onChange={() =>
                        setStorageMode(option.recommended ? "recommended" : option.id)
                      }
                    />
                    <span>
                      <span className="block text-sm font-medium text-content">{option.label}</span>
                      <span className="block text-xs text-content-muted">
                        {option.availableBytes
                          ? t("setup.storage.spaceAvailable", {
                              amount: `${Math.round(option.availableBytes / (1024 * 1024 * 1024))} GB`,
                            })
                          : t("setup.storage.checkingSpace")}
                      </span>
                    </span>
                  </label>
                ))}
                {selectedStorage && !selectedStorage.writable && (
                  <p className="text-sm text-danger">{t("setup.storage.notWritable")}</p>
                )}
                {storageTestMessage && <p className="text-sm text-content">{storageTestMessage}</p>}
                <Button
                  type="button"
                  variant="subtle"
                  loading={busy}
                  onClick={() => void handleTestStorage()}
                >
                  {t("setup.storage.test")}
                </Button>
              </div>
            )}

            {currentStep === "network" && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-content">{t("setup.network.heading")}</h2>
                <label className="flex gap-3 rounded-lg border border-border p-3">
                  <input
                    type="radio"
                    checked={!localNetworkAccess}
                    onChange={() => setLocalNetworkAccess(false)}
                  />
                  <span>
                    <span className="block text-sm font-medium text-content">
                      {t("setup.network.localOnly")}
                    </span>
                    <span className="block text-xs text-content-muted">
                      {t("setup.network.localOnlyHint")}
                    </span>
                  </span>
                </label>
                <label className="flex gap-3 rounded-lg border border-border p-3">
                  <input
                    type="radio"
                    checked={localNetworkAccess}
                    onChange={() => setLocalNetworkAccess(true)}
                  />
                  <span>
                    <span className="block text-sm font-medium text-content">
                      {t("setup.network.lanAccess")}
                    </span>
                    <span className="block text-xs text-content-muted">
                      {t("setup.network.lanAccessHint")}
                    </span>
                  </span>
                </label>
                <details className="rounded-lg border border-border p-3 text-sm">
                  <summary className="cursor-pointer font-medium text-content">
                    {t("setup.network.advanced")}
                  </summary>
                  <div className="mt-3 space-y-3">
                    <Input
                      label={t("setup.network.hostname")}
                      value={hostname}
                      onChange={(e) => setHostname(e.target.value)}
                      placeholder={networkOptions?.suggestedHostname}
                    />
                    <Input
                      label={t("setup.network.port")}
                      type="number"
                      value={port === "" ? "" : String(port)}
                      onChange={(e) => setPort(e.target.value ? Number(e.target.value) : "")}
                      placeholder={String(networkOptions?.suggestedPort ?? 4000)}
                    />
                  </div>
                </details>
                {networkPreview && (
                  <p className="text-sm text-content">
                    {t("setup.network.accessAddress", { url: networkPreview })}
                  </p>
                )}
                {qrCode && localNetworkAccess && (
                  <img
                    src={qrCode}
                    alt=""
                    className="mx-auto h-40 w-40 rounded-md border border-border"
                  />
                )}
                <Button
                  type="button"
                  variant="subtle"
                  loading={busy}
                  onClick={() => void handleTestNetwork()}
                >
                  {t("setup.network.test")}
                </Button>
              </div>
            )}

            {currentStep === "startup" && (
              <div className="space-y-3">
                <h2 className="text-lg font-medium text-content">{t("setup.startup.heading")}</h2>
                {[
                  [startAutomatically, setStartAutomatically, "setup.startup.autoStart"],
                  [openAutomatically, setOpenAutomatically, "setup.startup.autoOpen"],
                  [launchFullscreen, setLaunchFullscreen, "setup.startup.fullscreen"],
                  [keepRunning, setKeepRunning, "setup.startup.keepRunning"],
                ].map(([value, setter, labelKey]) => (
                  <label
                    key={labelKey as string}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <span className="text-sm text-content">{t(labelKey as string)}</span>
                    <input
                      type="checkbox"
                      checked={value as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                    />
                  </label>
                ))}
              </div>
            )}

            {currentStep === "backup" && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-content">{t("setup.backup.heading")}</h2>
                <p className="text-sm text-content-muted">{t("setup.backup.description")}</p>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-sm text-content">{t("setup.backup.automatic")}</span>
                  <input
                    type="checkbox"
                    checked={automaticBackups}
                    onChange={(e) => setAutomaticBackups(e.target.checked)}
                  />
                </label>
                <label className="block text-sm text-content-muted">
                  {t("setup.backup.frequency")}
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
                    value={backupFrequency}
                    onChange={(e) => setBackupFrequency(e.target.value as typeof backupFrequency)}
                    disabled={!automaticBackups}
                  >
                    <option value="daily">{t("setup.backup.daily")}</option>
                    <option value="weekly">{t("setup.backup.weekly")}</option>
                    <option value="manual">{t("setup.backup.manual")}</option>
                  </select>
                </label>
                <Input
                  label={t("setup.backup.time")}
                  type="time"
                  value={backupTime}
                  onChange={(e) => setBackupTime(e.target.value)}
                  disabled={!automaticBackups || backupFrequency === "manual"}
                />
                <label className="block text-sm text-content-muted">
                  {t("setup.backup.retention")}
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm"
                    value={retentionCount}
                    onChange={(e) => setRetentionCount(Number(e.target.value))}
                  >
                    <option value={7}>{t("setup.backup.retention7")}</option>
                    <option value={14}>{t("setup.backup.retention14")}</option>
                    <option value={30}>{t("setup.backup.retention30")}</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-content-muted">
                  <input
                    type="checkbox"
                    checked={runTestBackup}
                    onChange={(e) => setRunTestBackup(e.target.checked)}
                  />
                  {t("setup.backup.test")}
                </label>
              </div>
            )}

            {currentStep === "review" && review && (
              <div className="space-y-3 text-sm">
                <h2 className="text-lg font-medium text-content">{t("setup.review.heading")}</h2>
                <ul className="space-y-2 text-content-muted">
                  <li>{t("setup.review.language", { value: review.language })}</li>
                  <li>
                    {t("setup.review.account", {
                      value: `${review.administratorUsername} — ${review.administratorEmail}`,
                    })}
                  </li>
                  <li>{t("setup.review.instance", { value: review.instanceName })}</li>
                  <li>{t("setup.review.storage", { value: review.storageLabel })}</li>
                  <li>
                    {t("setup.review.network", {
                      value: review.localNetworkAccess
                        ? t("setup.network.lanAccess")
                        : t("setup.network.localOnly"),
                    })}
                  </li>
                  <li>
                    {t("setup.review.backups", {
                      value: review.automaticBackups
                        ? review.backupFrequency
                        : t("setup.backup.manual"),
                    })}
                  </li>
                </ul>
              </div>
            )}

            {(currentStep === "applying" || status?.state === "installation_validation") &&
              status?.state !== "completed" && (
                <div className="space-y-4 text-center">
                  <h2 className="text-lg font-medium text-content">
                    {t("setup.applying.heading")}
                  </h2>
                  <Spinner className="mx-auto h-8 w-8" />
                  <p className="text-sm text-content-muted">
                    {progress?.validationMessage ?? t("setup.applying.working")}
                  </p>
                </div>
              )}

            {status?.state === "failed" && (
              <div className="mt-4 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
                {progress?.failureStage ?? t("setup.errors.validationFailed")}
              </div>
            )}

            {(currentStep === "success" || status?.state === "completed") && summary && (
              <div className="space-y-4 text-center">
                <h2 className="text-lg font-medium text-content">{t("setup.success.heading")}</h2>
                <p className="text-sm text-content-muted">
                  {t("setup.success.description", { name: summary.instanceName })}
                </p>
                {summary.accessUrl && <p className="text-sm text-content">{summary.accessUrl}</p>}
                {summary.nextBackupAt && (
                  <p className="text-xs text-content-muted">
                    {t("setup.success.nextBackup", {
                      date: new Date(summary.nextBackupAt).toLocaleString(),
                    })}
                  </p>
                )}
                <ul className="mt-4 space-y-1 text-left text-xs text-content-muted">
                  <li>{t("setup.success.checklistAdmin")}</li>
                  <li>{t("setup.success.checklistStorage")}</li>
                  <li>{t("setup.success.checklistNetwork")}</li>
                  <li>{t("setup.success.checklistStartup")}</li>
                  <li>{t("setup.success.checklistBackup")}</li>
                  <li>{t("setup.success.checklistHealth")}</li>
                </ul>
              </div>
            )}

            {combinedError && <p className="mt-4 text-sm text-danger">{combinedError}</p>}
          </div>

          <footer className="mt-6 shrink-0 flex justify-between gap-3 pb-2">
            {showBack && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => void run(goBack)}
              >
                {t("setup.actions.back")}
              </Button>
            )}
            {currentStep === "welcome" && (
              <Button className="ml-auto" onClick={() => void run(start)} loading={busy}>
                {t("setup.actions.start")}
              </Button>
            )}
            {currentStep === "language" && (
              <Button
                className="ml-auto"
                onClick={() => void handleLanguageContinue()}
                loading={busy}
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "administrator" && (
              <Button
                className="ml-auto"
                type="submit"
                loading={busy}
                disabled={!adminContinueEnabled}
                onClick={(e) => void handleAdminContinue(e)}
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "instance" && (
              <Button
                className="ml-auto"
                loading={busy}
                onClick={() =>
                  void run(async () =>
                    saveInstance({
                      instanceName,
                      description,
                      organizationName,
                      timeZone,
                      dateFormat,
                      timeFormat,
                    }),
                  )
                }
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "storage" && (
              <Button
                className="ml-auto"
                loading={busy}
                onClick={() =>
                  void run(async () =>
                    saveStorage(
                      storageMode,
                      storageMode === "recommended" ? undefined : storageMode,
                    ),
                  )
                }
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "network" && (
              <Button
                className="ml-auto"
                loading={busy}
                onClick={() =>
                  void run(async () =>
                    saveNetwork({
                      localNetworkAccess,
                      hostname: hostname || undefined,
                      port: port === "" ? undefined : port,
                    }),
                  )
                }
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "startup" && (
              <Button
                className="ml-auto"
                loading={busy}
                onClick={() =>
                  void run(async () =>
                    saveStartup({
                      startAutomatically,
                      openAutomatically,
                      launchFullscreen,
                      keepRunning,
                    }),
                  )
                }
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "backup" && (
              <Button
                className="ml-auto"
                loading={busy}
                onClick={() =>
                  void run(async () =>
                    saveBackup({
                      automaticBackups,
                      frequency: backupFrequency,
                      backupTime,
                      location: "orrbit_storage",
                      retentionCount,
                      runTestBackup,
                    }),
                  )
                }
              >
                {t("setup.actions.continue")}
              </Button>
            )}
            {currentStep === "review" && (
              <Button className="ml-auto" loading={busy} onClick={() => void run(apply)}>
                {t("setup.actions.apply")}
              </Button>
            )}
            {status?.state === "failed" && (
              <Button className="ml-auto" loading={busy} onClick={() => void run(apply)}>
                {t("setup.actions.retry")}
              </Button>
            )}
            {(currentStep === "success" || status?.state === "completed") && (
              <Button className="ml-auto" variant="primary" onClick={() => void handleOpenOrrbit()}>
                {t("setup.actions.openOrrbit")}
              </Button>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
}
