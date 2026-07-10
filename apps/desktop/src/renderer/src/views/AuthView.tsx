import { useState, type FormEvent } from "react";
import { useAuthStore } from "../store/auth.js";
import { OrrbitLogo } from "../components/ui/OrrbitLogo.js";
import { Button } from "../components/ui/Button.js";
import { Input } from "../components/ui/Input.js";
import { useTranslation } from "react-i18next";

type Mode = "login" | "register";

export function AuthView() {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const { t } = useTranslation();

  const { login, register, submitting, error, clearError } = useAuthStore();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === "login") {
      await login({ email, password });
    } else {
      await register({ email, password, displayName });
    }
  };

  const switchMode = (next: Mode) => {
    clearError();
    setMode(next);
  };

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
            <p className="mt-1 text-sm text-content-muted">
              {t("auth.tagline")}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === "register" && (
            <Input
              id="displayName"
              label={t("auth.displayName")}
              placeholder={t("auth.displayNamePlaceholder")}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoFocus
              required
            />
          )}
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
          <Input
            id="password"
            label={t("auth.password")}
            type="password"
            placeholder={t("auth.passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
          />

          {error && (
            <div className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}

          <Button type="submit" loading={submitting} className="mt-1 w-full">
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
