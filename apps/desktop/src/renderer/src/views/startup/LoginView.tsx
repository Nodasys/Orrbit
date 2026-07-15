import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../store/auth.js";
import { useStartupStore } from "../../store/startup.js";
import { Button } from "../../components/ui/Button.js";
import { Input } from "../../components/ui/Input.js";
import { StartupLayout } from "./StartupLayout.js";

export function LoginView() {
  const { t } = useTranslation();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { login, login2fa, submitting, error, clearError, login2faChallenge, clearLogin2faChallenge } =
    useAuthStore();
  const { activeConnection, bootstrap, useAnotherInstance } = useStartupStore();
  const [totpCode, setTotpCode] = useState("");

  const instanceName = bootstrap?.instanceName ?? activeConnection?.instanceName ?? activeConnection?.baseUrl;

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await login({ identifier, password });
    if (ok) {
      useStartupStore.setState({ phase: "authenticated", route: "app", explicitRoute: null });
    }
  };

  const handle2fa = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await login2fa({ code: totpCode });
    if (ok) {
      useStartupStore.setState({ phase: "authenticated", route: "app", explicitRoute: null });
    }
  };

  if (login2faChallenge) {
    return (
      <StartupLayout
        title={t("security.twoFactor.loginTitle")}
        description={t("security.twoFactor.loginDescription")}
        instanceLabel={instanceName}
      >
        <form onSubmit={handle2fa} className="flex flex-col gap-4">
          <Input
            label={t("security.twoFactor.codeLabel")}
            placeholder={t("security.twoFactor.codePlaceholder")}
            value={totpCode}
            onChange={(event) => setTotpCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
            autoFocus
            required
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" className="w-full" loading={submitting}>
            {t("security.twoFactor.verify")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              clearLogin2faChallenge();
              clearError();
            }}
          >
            {t("security.twoFactor.backToSignIn")}
          </Button>
        </form>
      </StartupLayout>
    );
  }

  return (
    <StartupLayout
      title={t("startup.login.title")}
      description={t("startup.login.description", { instance: instanceName ?? "Orrbit" })}
      instanceLabel={instanceName}
    >
      <form onSubmit={handleLogin} className="flex flex-col gap-4">
        <Input
          label={t("startup.login.identifierLabel")}
          placeholder={t("startup.login.identifierPlaceholder")}
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          autoComplete="username"
          autoFocus
          required
        />
        <div className="flex flex-col gap-2">
          <Input
            label={t("startup.login.passwordLabel")}
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
          <label className="flex items-center gap-2 text-xs text-content-muted">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
            />
            {t("startup.login.showPassword")}
          </label>
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" loading={submitting}>
          {t("startup.actions.signIn")}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void useAnotherInstance()}>
          {t("startup.actions.useAnotherInstance")}
        </Button>
      </form>
    </StartupLayout>
  );
}
