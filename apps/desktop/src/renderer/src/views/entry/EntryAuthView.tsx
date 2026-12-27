import type { InvitePreviewDTO } from "@orrbit/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button.js";
import { Input } from "../../components/ui/Input.js";
import { ApiError, api } from "../../lib/api.js";
import { isWebClient } from "../../lib/config.js";
import { getUserFacingErrorMessage } from "../../lib/user-facing-error.js";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import { useStartupStore } from "../../store/startup.js";
import { useToastStore } from "../../store/toast.js";
import { useUiStore } from "../../store/ui.js";
import { EntryShell } from "./EntryShell.js";
import { FormAlert } from "./FormAlert.js";

type EntryMode = "login" | "register" | "recovery" | "verify" | "invitation";

export function EntryAuthView({ mode }: { mode: EntryMode }) {
  const startup = useStartupStore();
  const instanceName =
    startup.bootstrap?.instanceName ?? startup.activeConnection?.instanceName ?? "Orrbit";
  if (mode === "register") return <RegisterForm instanceName={instanceName} />;
  if (mode === "recovery") return <RecoveryForm instanceName={instanceName} />;
  if (mode === "verify") return <VerificationView instanceName={instanceName} />;
  if (mode === "invitation") return <InvitationView instanceName={instanceName} />;
  return <LoginForm instanceName={instanceName} />;
}

function LoginForm({ instanceName }: { instanceName?: string | null }) {
  const { t } = useTranslation();
  const auth = useAuthStore();
  const startup = useStartupStore();
  const switchInstance = startup.useAnotherInstance;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [code, setCode] = useState("");
  const [cancellationMessage, setCancellationMessage] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await auth.login({ identifier: email, password });
  };
  const submit2fa = async (event: FormEvent) => {
    event.preventDefault();
    await auth.login2fa({ code });
  };

  return (
    <EntryShell
      title={auth.login2faChallenge ? t("entry.login.twoFactorTitle") : t("entry.login.title")}
      description={
        auth.login2faChallenge
          ? t("entry.login.twoFactorDescription")
          : t("entry.login.description")
      }
      instanceName={instanceName}
    >
      {auth.login2faChallenge ? (
        <form className="flex flex-col gap-4" onSubmit={submit2fa}>
          <Input
            id="totp-code"
            label={t("entry.login.code")}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
            autoFocus
            required
          />
          {auth.error && <FormAlert message={auth.error} />}
          <Button type="submit" loading={auth.submitting} className="w-full">
            {t("entry.actions.continue")}
          </Button>
          <Button type="button" variant="ghost" onClick={auth.clearLogin2faChallenge}>
            {t("entry.actions.back")}
          </Button>
        </form>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <Input
            id="login-email"
            label={t("entry.login.email")}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            autoFocus
            required
          />
          <Input
            id="login-password"
            label={t("entry.login.password")}
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
            autoComplete="current-password"
            required
          />
          <div className="flex items-center justify-between gap-4 text-xs">
            <label className="flex items-center gap-2 text-content-muted">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              {t("entry.login.showPassword")}
            </label>
            {startup.bootstrap?.passwordRecoveryAvailable && (
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={startup.openRecovery}
              >
                {t("entry.login.forgot")}
              </button>
            )}
          </div>
          {capsLock && <FormAlert tone="info" message={t("entry.login.capsLock")} />}
          {auth.error && <FormAlert message={auth.error} />}
          {cancellationMessage && <FormAlert tone="info" message={cancellationMessage} />}
          <Button type="submit" loading={auth.submitting} className="w-full">
            {t("entry.actions.signIn")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            disabled={!email || !password}
            onClick={async () => {
              try {
                await api.cancelAccountDeletion(email, password);
                setCancellationMessage("Account deletion cancelled. You can sign in again.");
                auth.clearError();
              } catch (error) {
                setCancellationMessage(getUserFacingErrorMessage(error, "generic"));
              }
            }}
          >
            Cancel pending account deletion
          </Button>
          {(startup.bootstrap?.registrationPolicy === "open" ||
            startup.bootstrap?.registrationPolicy === "approval_required") && (
            <Button
              type="button"
              variant="subtle"
              className="w-full"
              onClick={startup.openRegister}
            >
              {t("entry.actions.createAccount")}
            </Button>
          )}
          {/* The web client belongs to the server that serves it. */}
          {!isWebClient && (
            <Button type="button" variant="ghost" onClick={() => void switchInstance()}>
              {t("entry.actions.otherInstance")}
            </Button>
          )}
        </form>
      )}
    </EntryShell>
  );
}

function RegisterForm({ instanceName }: { instanceName?: string | null }) {
  const { t } = useTranslation();
  const auth = useAuthStore();
  const startup = useStartupStore();
  const invitationToken =
    startup.pendingDeepLink?.action === "invitation" ? startup.pendingDeepLink.token : undefined;
  const operationKey = useMemo(() => crypto.randomUUID(), []);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [usernameError, setUsernameError] = useState<string | undefined>();

  const checkUsername = async () => {
    if (!username) return;
    try {
      const result = await api.usernameCheck(username);
      setUsernameError(result.available ? undefined : t("entry.register.usernameUnavailable"));
    } catch {
      setUsernameError(undefined);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await auth.register({
      username,
      displayName,
      email,
      password,
      passwordConfirm: password,
      operationKey,
      invitationToken,
      acceptedTerms: true,
    });
  };

  if (auth.emailVerificationPending) {
    return (
      <EntryShell
        title={t("entry.verify.checkInbox")}
        description={t("entry.verify.sent", { email: auth.emailVerificationPending.email })}
        instanceName={instanceName}
      >
        <FormAlert tone="info" message={t("entry.verify.keepOpen")} />
        <Button
          className="mt-4 w-full"
          variant="subtle"
          onClick={() => void api.resendVerificationEmail(auth.emailVerificationPending!.email)}
        >
          {t("entry.verify.resend")}
        </Button>
        <Button className="mt-2 w-full" variant="ghost" onClick={startup.openLogin}>
          {t("entry.actions.backToSignIn")}
        </Button>
      </EntryShell>
    );
  }
  if (auth.approvalPending) {
    return (
      <EntryShell
        title={t("entry.register.pendingTitle")}
        description={t("entry.register.pendingDescription")}
        instanceName={instanceName}
      >
        <FormAlert tone="info" message={t("entry.register.pendingMessage")} />
        <Button className="mt-4 w-full" variant="ghost" onClick={startup.openLogin}>
          {t("entry.actions.backToSignIn")}
        </Button>
      </EntryShell>
    );
  }

  return (
    <EntryShell
      title={t("entry.register.title")}
      description={
        invitationToken ? t("entry.register.invitedDescription") : t("entry.register.description")
      }
      instanceName={instanceName}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input
          id="register-display-name"
          label={t("entry.register.displayName")}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          autoComplete="name"
          required
        />
        <Input
          id="register-username"
          label={t("entry.register.username")}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          onBlur={() => void checkUsername()}
          error={usernameError}
          autoComplete="username"
          required
        />
        <Input
          id="register-email"
          label={t("entry.register.email")}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          required
        />
        <Input
          id="register-password"
          label={t("entry.register.password")}
          type={showPassword ? "text" : "password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          minLength={12}
          required
        />
        <div className="-mt-2 flex items-center justify-between gap-4 text-xs text-content-muted">
          <span>{t("entry.register.passwordHint")}</span>
          <label className="flex shrink-0 items-center gap-2">
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(event) => setShowPassword(event.target.checked)}
            />
            {t("entry.login.showPassword")}
          </label>
        </div>
        <label className="flex items-start gap-2 text-xs leading-5 text-content-muted">
          <input
            className="mt-1"
            type="checkbox"
            checked={acceptedTerms}
            onChange={(event) => setAcceptedTerms(event.target.checked)}
            required
          />
          {t("entry.register.terms")}
        </label>
        {auth.error && <FormAlert message={auth.error} />}
        <Button
          type="submit"
          loading={auth.submitting}
          disabled={!acceptedTerms || Boolean(usernameError)}
          className="w-full"
        >
          {t("entry.actions.createAccount")}
        </Button>
        <Button type="button" variant="ghost" onClick={startup.openLogin}>
          {t("entry.actions.backToSignIn")}
        </Button>
      </form>
    </EntryShell>
  );
}

function RecoveryForm({ instanceName }: { instanceName?: string | null }) {
  const { t } = useTranslation();
  const startup = useStartupStore();
  const token =
    startup.pendingDeepLink?.action === "reset-password" ? startup.pendingDeepLink.token : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (token) {
        await api.confirmPasswordReset({ token, password, passwordConfirm });
        startup.clearDeepLink();
        setMessage(t("entry.recovery.resetComplete"));
      } else {
        const result = await api.requestPasswordReset(email);
        setMessage(
          result.deliveryAvailable
            ? t("entry.recovery.requestComplete")
            : t("entry.recovery.unavailable"),
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("entry.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <EntryShell
      title={token ? t("entry.recovery.resetTitle") : t("entry.recovery.title")}
      description={token ? t("entry.recovery.resetDescription") : t("entry.recovery.description")}
      instanceName={instanceName}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {token ? (
          <>
            <Input
              label={t("entry.register.password")}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              minLength={12}
              required
            />
            <Input
              label={t("entry.register.passwordConfirm")}
              type="password"
              value={passwordConfirm}
              onChange={(event) => setPasswordConfirm(event.target.value)}
              autoComplete="new-password"
              required
            />
          </>
        ) : (
          <Input
            label={t("entry.register.email")}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            autoFocus
            required
          />
        )}
        {message && <FormAlert tone="success" message={message} />}
        {error && <FormAlert message={error} />}
        <Button type="submit" className="w-full" loading={busy}>
          {token ? t("entry.recovery.resetAction") : t("entry.recovery.sendAction")}
        </Button>
        <Button type="button" variant="ghost" onClick={startup.openLogin}>
          {t("entry.actions.backToSignIn")}
        </Button>
      </form>
    </EntryShell>
  );
}

function VerificationView({ instanceName }: { instanceName?: string | null }) {
  const { t } = useTranslation();
  const startup = useStartupStore();
  const verificationLink = startup.pendingDeepLink;
  const token =
    verificationLink?.action === "verify-email" ||
    verificationLink?.action === "confirm-email-change"
      ? verificationLink.token
      : null;
  const [state, setState] = useState<"loading" | "success" | "error">(token ? "loading" : "error");
  useEffect(() => {
    if (!token) return;
    const request =
      verificationLink?.action === "confirm-email-change"
        ? api.confirmEmailChange(token)
        : api.verifyEmail(token);
    void request
      .then(() => {
        startup.clearDeepLink();
        setState("success");
      })
      .catch(() => setState("error"));
  }, [token, verificationLink?.action, startup]);

  return (
    <EntryShell
      title={t("entry.verify.title")}
      description={t("entry.verify.description")}
      instanceName={instanceName}
    >
      <FormAlert
        tone={state === "success" ? "success" : state === "loading" ? "info" : "danger"}
        message={t(`entry.verify.${state}`)}
      />
      <Button className="mt-4 w-full" onClick={startup.openLogin} disabled={state === "loading"}>
        {t("entry.actions.backToSignIn")}
      </Button>
    </EntryShell>
  );
}

function InvitationView({ instanceName }: { instanceName?: string | null }) {
  const { t } = useTranslation();
  const startup = useStartupStore();
  const auth = useAuthStore();
  const token =
    startup.pendingDeepLink?.action === "invitation" ? startup.pendingDeepLink.token : null;
  const intendedInstance =
    startup.pendingDeepLink?.action === "invitation"
      ? startup.pendingDeepLink.instanceBaseUrl
      : undefined;
  const activeInstance = startup.activeConnection?.baseUrl.replace(/\/+$/, "");
  const wrongInstance = Boolean(intendedInstance) && intendedInstance !== activeInstance;
  const [preview, setPreview] = useState<InvitePreviewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!token || wrongInstance) return;
    void api
      .getInvitationPreview(token)
      .then((next) => {
        if (next.expired || next.revoked || next.maxUsesReached) {
          setError(t("entry.invitation.invalid"));
          return;
        }
        setPreview(next);
      })
      .catch(() => setError(t("entry.invitation.invalid")));
  }, [token, wrongInstance, t]);

  const accept = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const result = await api.acceptInvitation(token);
      await useChatStore.getState().loadWorkspaces();
      await useChatStore.getState().selectWorkspace(result.workspaceId);
      const channelId = useChatStore.getState().activeChannelId;
      if (channelId) useUiStore.getState().selectChannel(channelId);
      useToastStore.getState().push(t("entry.invitation.joined"), "success");
      startup.clearDeepLink();
      useStartupStore.setState({
        route: (auth.user?.onboardingVersion ?? 0) < 1 ? "onboarding" : "app",
        phase: "authenticated",
        explicitRoute: null,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("entry.errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    startup.clearDeepLink();
    useStartupStore.setState({
      route: auth.status === "authenticated" ? "app" : "login",
      phase: auth.status === "authenticated" ? "authenticated" : "unauthenticated",
      explicitRoute: null,
    });
  };

  return (
    <EntryShell
      title={t("entry.invitation.title")}
      description={
        preview
          ? t("entry.invitation.description", { workspace: preview.workspaceName })
          : t("entry.invitation.loading")
      }
      instanceName={instanceName}
    >
      {wrongInstance && intendedInstance ? (
        <div className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-content">
          <p className="font-medium">{t("entry.invitation.wrongInstance")}</p>
          <p className="mt-1 text-content-muted">
            {t("entry.invitation.switchExplanation", {
              host: new URL(intendedInstance).host,
            })}
          </p>
          <Button
            className="mt-4 w-full"
            loading={startup.probing}
            onClick={() => void startup.connectToAddress(intendedInstance)}
          >
            {t("entry.invitation.connectInstance")}
          </Button>
        </div>
      ) : null}
      {error && <FormAlert message={error} />}
      {preview && !error && (
        <div className="mb-4 rounded-xl border border-border bg-bg p-4 text-sm text-content">
          <p className="font-medium">{preview.workspaceName}</p>
          <p className="mt-1 text-content-muted">
            {t("entry.invitation.members", { count: preview.memberCount })}
          </p>
        </div>
      )}
      {!wrongInstance && auth.status === "authenticated" ? (
        <Button
          className="w-full"
          loading={busy}
          disabled={!preview || Boolean(error)}
          onClick={() => void accept()}
        >
          {t("entry.invitation.accept")}
        </Button>
      ) : !wrongInstance ? (
        <div className="flex flex-col gap-2">
          <Button
            className="w-full"
            onClick={startup.openRegister}
            disabled={!preview || Boolean(error)}
          >
            {t("entry.actions.createAccount")}
          </Button>
          <Button variant="subtle" className="w-full" onClick={startup.openLogin}>
            {t("entry.actions.signIn")}
          </Button>
        </div>
      ) : null}
      <Button variant="ghost" className="mt-2 w-full" onClick={cancel}>
        {t("common.cancel")}
      </Button>
    </EntryShell>
  );
}
