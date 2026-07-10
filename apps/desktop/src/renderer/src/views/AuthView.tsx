import { useState, type FormEvent } from "react";
import { LIMITS } from "@orrbit/shared";
import { useAuthStore } from "../store/auth.js";
import { OrrbitLogo } from "../components/ui/OrrbitLogo.js";
import { Button } from "../components/ui/Button.js";
import { Input } from "../components/ui/Input.js";
import { UsernameField } from "../components/settings/UsernameField.js";
import { PasswordStrengthField } from "../components/settings/PasswordStrengthField.js";
import { useTranslation } from "react-i18next";

type Mode = "login" | "register";

export function AuthView() {
  const [mode, setMode] = useState<Mode>("login");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [usernameAvailable, setUsernameAvailable] = useState(false);
  const { t } = useTranslation();

  const {
    login,
    login2fa,
    register,
    submitting,
    error,
    clearError,
    emailVerificationPending,
    login2faChallenge,
    clearEmailVerificationPending,
    clearLogin2faChallenge,
  } = useAuthStore();

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await login({ identifier, password });
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!usernameAvailable) return;
    await register({ username, email, password });
  };

  const handle2faSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await login2fa({ code: totpCode });
  };

  const switchMode = (next: Mode) => {
    clearError();
    clearLogin2faChallenge();
    clearEmailVerificationPending();
    setMode(next);
  };

  if (emailVerificationPending) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg">
        <div className="absolute inset-x-0 top-0 h-10 app-drag" />
        <div className="w-full max-w-sm px-6 text-center">
          <div className="mb-6 flex flex-col items-center gap-3">
            <OrrbitLogo size={48} className="rounded-xl" />
            <h1 className="text-xl font-semibold text-content">
              {t("security.emailVerification.title")}
            </h1>
            <p className="text-sm text-content-muted">
              {t("security.emailVerification.description", {
                email: emailVerificationPending.email,
              })}
            </p>
          </div>
          <Button
            variant="subtle"
            className="w-full"
            onClick={() => {
              clearEmailVerificationPending();
              setMode("login");
            }}
          >
            {t("security.emailVerification.backToSignIn")}
          </Button>
        </div>
      </div>
    );
  }

  if (login2faChallenge) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg">
        <div className="absolute inset-x-0 top-0 h-10 app-drag" />
        <div className="w-full max-w-sm px-6">
          <div className="mb-8 flex flex-col items-center gap-3">
            <OrrbitLogo size={48} className="rounded-xl" />
            <div className="text-center">
              <h1 className="text-xl font-semibold text-content">
                {t("security.twoFactor.loginTitle")}
              </h1>
              <p className="mt-1 text-sm text-content-muted">
                {t("security.twoFactor.loginDescription")}
              </p>
            </div>
          </div>

          <form onSubmit={handle2faSubmit} className="flex flex-col gap-4">
            <Input
              id="totpCode"
              label={t("security.twoFactor.codeLabel")}
              placeholder={t("security.twoFactor.codePlaceholder")}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
              autoFocus
              required
            />

            {error && (
              <div className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                {error}
              </div>
            )}

            <Button type="submit" loading={submitting} className="mt-1 w-full">
              {t("security.twoFactor.verify")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                clearLogin2faChallenge();
                setTotpCode("");
              }}
            >
              {t("security.twoFactor.backToSignIn")}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-bg">
      <div className="absolute inset-x-0 top-0 h-10 app-drag" />
      <div className="w-full max-w-sm px-6">
        <div className="mb-8 flex flex-col items-center gap-3">
          <OrrbitLogo size={48} className="rounded-xl" />
          <div className="text-center">
            <h1 className="text-xl font-semibold text-content">
              {mode === "login" ? t("auth.welcome") : t("auth.createTitle")}
            </h1>
            <p className="mt-1 text-sm text-content-muted">{t("auth.tagline")}</p>
          </div>
        </div>

        <form
          onSubmit={mode === "login" ? handleLoginSubmit : handleRegisterSubmit}
          className="flex flex-col gap-4"
        >
          {mode === "register" && (
            <>
              <UsernameField
                label={t("security.username.label")}
                placeholder={t("security.username.placeholder")}
                value={username}
                onChange={setUsername}
                onAvailabilityChange={setUsernameAvailable}
                autoFocus
                required
              />
              <Input
                id="email"
                label={t("auth.email")}
                type="email"
                placeholder={t("auth.emailPlaceholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </>
          )}
          {mode === "login" && (
            <Input
              id="identifier"
              label={t("security.login.identifierLabel")}
              placeholder={t("security.login.identifierPlaceholder")}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete="username"
              autoFocus
              required
            />
          )}
          <div className="flex flex-col gap-2">
            <Input
              id="password"
              label={t("auth.password")}
              type="password"
              placeholder={t("auth.passwordPlaceholder")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={mode === "register" ? LIMITS.PASSWORD_MIN : undefined}
              required
            />
            {mode === "register" && password.length > 0 && (
              <PasswordStrengthField password={password} />
            )}
          </div>

          {error && (
            <div className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}

          <Button
            type="submit"
            loading={submitting}
            disabled={mode === "register" && !usernameAvailable}
            className="mt-1 w-full"
          >
            {mode === "login" ? t("auth.signIn") : t("auth.create")}
          </Button>
        </form>

        <div className="mt-6 text-center text-sm text-content-muted">
          {mode === "login" ? (
            <>
              {t("auth.noAccount")}{" "}
              <button
                onClick={() => switchMode("register")}
                className="font-medium text-brand hover:text-brand-hover"
              >
                {t("auth.signUp")}
              </button>
            </>
          ) : (
            <>
              {t("auth.hasAccount")}{" "}
              <button
                onClick={() => switchMode("login")}
                className="font-medium text-brand hover:text-brand-hover"
              >
                {t("auth.signIn")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
