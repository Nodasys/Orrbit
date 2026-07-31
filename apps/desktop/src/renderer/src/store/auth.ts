import { create } from "zustand";
import type { Login2faInput, LoginInput, RegisterInput, UserDTO } from "@orrbit/shared";
import { api, ApiError } from "../lib/api.js";
import { connectionManager } from "../lib/connection-manager.js";
import type { OrrbitSession } from "../types.js";
import i18n from "../i18n/index.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { outbox } from "../lib/outbox.js";
import { syncManager } from "../lib/sync-manager.js";
import { eraseFeatureFlagCache, resetFeatureFlags } from "../lib/feature-flags.js";
import { useCommandBindingsStore } from "../commands/bindings-store.js";
import { withStartupTimeout } from "../lib/startup-control.js";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface EmailVerificationPending {
  email: string;
  user: UserDTO;
}

interface Login2faChallenge {
  challengeToken: string;
}

interface AuthState {
  status: AuthStatus;
  user: UserDTO | null;
  sessionId: string | null;
  error: string | null;
  submitting: boolean;
  emailVerificationPending: EmailVerificationPending | null;
  approvalPending: UserDTO | null;
  login2faChallenge: Login2faChallenge | null;
  bootstrap: () => Promise<void>;
  tryRestoreSession: (
    onLoadingAccount?: () => void,
  ) => Promise<"authenticated" | "unauthenticated" | "unreachable">;
  login: (input: LoginInput) => Promise<boolean>;
  login2fa: (input: Omit<Login2faInput, "challengeToken">) => Promise<boolean>;
  register: (input: RegisterInput) => Promise<boolean>;
  establishSession: (session: OrrbitSession) => Promise<void>;
  logout: (options?: { eraseLocalData?: boolean }) => Promise<void>;
  updateUser: (user: UserDTO) => Promise<void>;
  clearError: () => void;
  clearEmailVerificationPending: () => void;
  clearLogin2faChallenge: () => void;
}

/** Apply an authenticated session: wire API tokens and connect the socket. */
function activateSession(session: OrrbitSession): void {
  if (!session.accessToken) return;
  api.setTokens({ accessToken: session.accessToken, sessionId: session.sessionId });
  void connectionManager.handleAuthenticated(session.accessToken);
}

function applyAuthResult(result: {
  user: UserDTO;
  accessToken?: string;
  sessionId?: string;
  requires2fa?: boolean;
  challengeToken?: string;
  emailVerificationRequired?: boolean;
  pendingApproval?: boolean;
}): OrrbitSession | null {
  if (result.requires2fa && result.challengeToken) return null;
  if (result.emailVerificationRequired || !result.accessToken || !result.sessionId) return null;
  return { user: result.user, accessToken: result.accessToken, sessionId: result.sessionId };
}

export const useAuthStore = create<AuthState>((set, get) => {
  api.onTokensChanged((tokens) => {
    const user = get().user;
    if (tokens && user) {
      void connectionManager.handleAuthenticated(tokens.accessToken);
      set({ sessionId: tokens.sessionId });
    } else if (!tokens) {
      connectionManager.handleLoggedOut();
      set({
        status: "unauthenticated",
        user: null,
        sessionId: null,
        emailVerificationPending: null,
        login2faChallenge: null,
      });
      window.setTimeout(() => window.location.reload(), 0);
    }
  });

  return {
    status: "loading",
    user: null,
    sessionId: null,
    error: null,
    submitting: false,
    emailVerificationPending: null,
    approvalPending: null,
    login2faChallenge: null,

    async tryRestoreSession(onLoadingAccount) {
      const session = await withStartupTimeout(
        window.orrbit.session.restore(),
        25_000,
        "restoring_session",
      );
      if (!session) {
        set({ status: "unauthenticated" });
        return "unauthenticated";
      }
      activateSession(session);
      set({ sessionId: session.sessionId, status: "loading" });
      if (!session.accessToken) {
        set({ status: "authenticated", user: session.user });
        return "unreachable";
      }

      try {
        onLoadingAccount?.();
        const user = await api.me(AbortSignal.timeout(20_000));
        set({ status: "authenticated", user });
        await window.orrbit.session.updateUser(user);
        return "authenticated";
      } catch (err) {
        if (isNetworkError(err)) {
          set({ status: "authenticated", user: session.user });
          return "authenticated";
        }
        await window.orrbit.session.clear();
        connectionManager.handleLoggedOut();
        set({ status: "unauthenticated", user: null, sessionId: null });
        return "unauthenticated";
      }
    },

    async bootstrap() {
      const session = await window.orrbit.session.restore();
      if (!session) {
        set({ status: "unauthenticated" });
        return;
      }
      activateSession(session);
      set({ sessionId: session.sessionId });
      if (!session.accessToken) {
        set({ status: "authenticated", user: session.user });
        return;
      }

      try {
        const user = await api.me();
        set({ status: "authenticated", user });
        await window.orrbit.session.updateUser(user);
      } catch (err) {
        if (isNetworkError(err)) {
          set({ status: "authenticated", user: session.user });
          return;
        }
        await window.orrbit.session.clear();
        connectionManager.handleLoggedOut();
        set({
          status: "unauthenticated",
          user: null,
          sessionId: null,
        });
      }
    },

    async login(input) {
      set({ submitting: true, error: null, login2faChallenge: null });
      try {
        const result = await window.orrbit.session.login(input);
        if (result.requires2fa && result.challengeToken) {
          set({
            submitting: false,
            login2faChallenge: { challengeToken: result.challengeToken },
          });
          return false;
        }
        const session = applyAuthResult(result);
        if (!session) {
          set({ submitting: false, error: "Unexpected login response" });
          return false;
        }
        activateSession(session);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: session.sessionId,
          submitting: false,
        });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async login2fa(input) {
      const challenge = get().login2faChallenge;
      if (!challenge) {
        set({ error: "Two-factor challenge expired. Sign in again." });
        return false;
      }
      set({ submitting: true, error: null });
      try {
        const result = await window.orrbit.session.login2fa({
          challengeToken: challenge.challengeToken,
          code: input.code,
        });
        const session = applyAuthResult(result);
        if (!session) {
          set({ submitting: false, error: "Unexpected login response" });
          return false;
        }
        activateSession(session);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: session.sessionId,
          submitting: false,
          login2faChallenge: null,
        });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async register(input) {
      set({
        submitting: true,
        error: null,
        emailVerificationPending: null,
        approvalPending: null,
      });
      try {
        const result = await window.orrbit.session.register(input);
        if (result.emailVerificationRequired) {
          set({
            submitting: false,
            emailVerificationPending: { email: input.email, user: result.user },
          });
          return true;
        }
        if (result.pendingApproval) {
          set({ submitting: false, approvalPending: result.user });
          return true;
        }
        const session = applyAuthResult(result);
        if (!session) {
          set({ submitting: false, error: "Unexpected registration response" });
          return false;
        }
        activateSession(session);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: session.sessionId,
          submitting: false,
        });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async establishSession(session) {
      activateSession(session);
      const user = await api.me();
      await window.orrbit.session.updateUser(user);
      set({
        status: "authenticated",
        user,
        sessionId: session.sessionId,
        error: null,
      });
    },

    async logout(options) {
      const userId = get().user?.id ?? null;
      if (options?.eraseLocalData && userId) {
        await window.orrbit.offline.clearAccount(offlineAccountId(userId));
        syncManager.eraseAccount(userId);
        eraseFeatureFlagCache(userId);
      } else {
        resetFeatureFlags();
      }
      await api.logout();
      api.setTokens(null);
      connectionManager.handleLoggedOut();
      outbox.reset();
      useCommandBindingsStore.getState().clearRecent();
      void import("./dm.js").then(({ useDmStore }) => useDmStore.getState().reset());
      void import("./notifications.js").then(({ useNotificationStore }) =>
        useNotificationStore.getState().reset(),
      );
      set({
        status: "unauthenticated",
        user: null,
        sessionId: null,
        emailVerificationPending: null,
        approvalPending: null,
        login2faChallenge: null,
      });
      window.setTimeout(() => window.location.reload(), 0);
    },

    async updateUser(user) {
      set({ user });
      await window.orrbit.session.updateUser(user);
    },

    clearError() {
      set({ error: null });
    },

    clearEmailVerificationPending() {
      set({ emailVerificationPending: null });
    },

    clearLogin2faChallenge() {
      set({ login2faChallenge: null, error: null });
    },
  };
});

function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  if (err instanceof DOMException && ["AbortError", "TimeoutError"].includes(err.name)) return true;
  if (err instanceof ApiError && (err.status >= 500 || err.status === 0)) return true;
  return false;
}

function toMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 && err.message.toLowerCase().includes("installation")) {
      return "This instance has not been set up yet. Start the setup wizard first.";
    }
    return i18n.t(`entry.authErrors.${err.code}`, { defaultValue: err.message });
  }
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
