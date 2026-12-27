import type { Login2faInput, LoginInput, RegisterInput, UserDTO } from "@orrbit/shared";
import { create } from "zustand";
import { useCommandBindingsStore } from "../commands/bindings-store.js";
import i18n from "../i18n/index.js";
import { ApiError, api } from "../lib/api.js";
import { connectionManager } from "../lib/connection-manager.js";
import { eraseFeatureFlagCache, resetFeatureFlags } from "../lib/feature-flags.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { outbox } from "../lib/outbox.js";
import { withStartupTimeout } from "../lib/startup-control.js";
import { syncManager } from "../lib/sync-manager.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import type { OrrbitSession } from "../types.js";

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
  restoreSessionVault: (
    signal?: AbortSignal,
  ) => Promise<"account_required" | "unauthenticated" | "unreachable">;
  loadRestoredAccount: (signal?: AbortSignal) => Promise<"authenticated" | "unauthenticated">;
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

/** Apply API credentials. The authenticated runtime owns the single Socket.IO connection. */
function activateSession(session: OrrbitSession): void {
  if (!session.accessToken) return;
  api.setTokens({ accessToken: session.accessToken, sessionId: session.sessionId });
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

    async restoreSessionVault(signal) {
      const session = await window.orrbit.session.restore();
      signal?.throwIfAborted();
      if (!session) {
        set({ status: "unauthenticated", user: null, sessionId: null });
        return "unauthenticated";
      }
      activateSession(session);
      set({ sessionId: session.sessionId, status: "loading", user: session.user });
      if (!session.accessToken) {
        set({ status: "authenticated", user: session.user });
        return "unreachable";
      }
      return "account_required";
    },

    async loadRestoredAccount(signal) {
      try {
        const user = await api.me(signal);
        signal?.throwIfAborted();
        set({ status: "authenticated", user });
        await window.orrbit.session.updateUser(user);
        signal?.throwIfAborted();
        return "authenticated";
      } catch (err) {
        signal?.throwIfAborted();
        if (!isSessionRefused(err)) {
          // Offline, rate limited, server restarting: the stored session is still good.
          set({ status: "authenticated" });
          return "authenticated";
        }
        await window.orrbit.session.clear();
        connectionManager.handleLoggedOut();
        set({ status: "unauthenticated", user: null, sessionId: null });
        return "unauthenticated";
      }
    },

    async tryRestoreSession(onLoadingAccount) {
      const restored = await withStartupTimeout(
        get().restoreSessionVault(),
        25_000,
        "restoring_session",
      );
      if (restored !== "account_required") return restored;
      onLoadingAccount?.();
      return get().loadRestoredAccount(AbortSignal.timeout(20_000));
    },

    async bootstrap() {
      await get().tryRestoreSession();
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
      await import("../lib/voice-session-manager.js").then(({ voiceSessionManager }) =>
        voiceSessionManager.disconnect(),
      );
      const userId = get().user?.id ?? null;
      if (options?.eraseLocalData && userId) {
        await window.orrbit.offline.clearAccount(offlineAccountId(userId));
        // The local core too: its search index and the conversations it kept.
        await import("../lib/local-cache.js").then(({ forgetLocalAccount }) =>
          forgetLocalAccount(userId),
        );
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
      void import("./presence.js").then(({ usePresenceStore }) =>
        usePresenceStore.getState().reset(),
      );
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

function isSessionRefused(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

function toMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 && err.message.toLowerCase().includes("installation")) {
      return "This instance has not been set up yet. Start the setup wizard first.";
    }
    const key = `entry.authErrors.${err.code}`;
    if (i18n.exists(key)) return i18n.t(key);
  }
  return getUserFacingErrorMessage(err, "generic");
}
