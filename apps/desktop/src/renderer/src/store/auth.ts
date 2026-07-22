import { create } from "zustand";
import type {
  AuthResultDTO,
  AuthTokensDTO,
  Login2faInput,
  LoginInput,
  RegisterInput,
  UserDTO,
} from "@orrbit/shared";
import { api, ApiError } from "../lib/api.js";
import { connectionManager } from "../lib/connection-manager.js";
import type { OrrbitSession } from "../types.js";
import i18n from "../i18n/index.js";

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
  tryRestoreSession: () => Promise<"authenticated" | "unauthenticated" | "unreachable">;
  login: (input: LoginInput) => Promise<boolean>;
  login2fa: (input: Omit<Login2faInput, "challengeToken">) => Promise<boolean>;
  register: (input: RegisterInput) => Promise<boolean>;
  establishSession: (tokens: AuthTokensDTO) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: UserDTO) => Promise<void>;
  clearError: () => void;
  clearEmailVerificationPending: () => void;
  clearLogin2faChallenge: () => void;
}

async function persistSession(
  user: UserDTO,
  tokens: AuthTokensDTO,
): Promise<void> {
  await window.orrbit.session.set({
    user,
    tokens,
    sessionId: tokens.sessionId,
  });
}

/** Apply an authenticated session: wire API tokens and connect the socket. */
function activateSession(session: OrrbitSession): void {
  api.setTokens(session.tokens);
  void connectionManager.handleAuthenticated(session.tokens.accessToken);
}

function applyAuthResult(result: AuthResultDTO): AuthTokensDTO | null {
  if (result.requires2fa && result.challengeToken) return null;
  if (result.emailVerificationRequired || !result.tokens) return null;
  return result.tokens;
}

export const useAuthStore = create<AuthState>((set, get) => {
  api.onTokensChanged((tokens) => {
    const user = get().user;
    if (tokens && user) {
      void connectionManager.handleAuthenticated(tokens.accessToken);
      set({ sessionId: tokens.sessionId });
      void persistSession(user, tokens);
    } else if (!tokens) {
      void window.orrbit.session.clear();
      connectionManager.handleLoggedOut();
      set({
        status: "unauthenticated",
        user: null,
        sessionId: null,
        emailVerificationPending: null,
        login2faChallenge: null,
      });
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

    async tryRestoreSession() {
      const session = await window.orrbit.session.get();
      if (!session) {
        set({ status: "unauthenticated" });
        return "unauthenticated";
      }
      activateSession(session);
      set({ sessionId: session.sessionId ?? session.tokens.sessionId ?? null, status: "loading" });

      if (!session.tokens.sessionId && !session.sessionId && session.tokens.refreshToken) {
        try {
          const refreshed = await api.refreshSession();
          if (!refreshed) {
            await window.orrbit.session.clear();
            connectionManager.handleLoggedOut();
            set({ status: "unauthenticated", user: null, sessionId: null });
            return "unauthenticated";
          }
        } catch (err) {
          if (isNetworkError(err)) return "unreachable";
          await window.orrbit.session.clear();
          connectionManager.handleLoggedOut();
          set({ status: "unauthenticated", user: null, sessionId: null });
          return "unauthenticated";
        }
      }

      try {
        const user = await api.me();
        set({ status: "authenticated", user });
        const tokens = api.getTokens() ?? session.tokens;
        if (tokens.sessionId) {
          await persistSession(user, tokens);
          set({ sessionId: tokens.sessionId });
        }
        return "authenticated";
      } catch (err) {
        if (isNetworkError(err)) {
          set({ status: "loading", user: session.user });
          return "unreachable";
        }
        await window.orrbit.session.clear();
        connectionManager.handleLoggedOut();
        set({ status: "unauthenticated", user: null, sessionId: null });
        return "unauthenticated";
      }
    },

    async bootstrap() {
      const session = await window.orrbit.session.get();
      if (!session) {
        set({ status: "unauthenticated" });
        return;
      }
      activateSession(session);
      set({ sessionId: session.sessionId ?? session.tokens.sessionId ?? null });

      if (!session.tokens.sessionId && !session.sessionId && session.tokens.refreshToken) {
        const refreshed = await api.refreshSession();
        if (!refreshed) {
          await window.orrbit.session.clear();
          connectionManager.handleLoggedOut();
          set({ status: "unauthenticated", user: null, sessionId: null });
          return;
        }
      }

      try {
        const user = await api.me();
        set({ status: "authenticated", user });
        const tokens = api.getTokens() ?? session.tokens;
        if (tokens.sessionId) {
          await persistSession(user, tokens);
          set({ sessionId: tokens.sessionId });
        }
      } catch {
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
        const result = await api.login(input);
        if (result.requires2fa && result.challengeToken) {
          set({
            submitting: false,
            login2faChallenge: { challengeToken: result.challengeToken },
          });
          return false;
        }
        const tokens = applyAuthResult(result);
        if (!tokens) {
          set({ submitting: false, error: "Unexpected login response" });
          return false;
        }
        api.setTokens(tokens);
        void connectionManager.handleAuthenticated(tokens.accessToken);
        await persistSession(result.user, tokens);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: tokens.sessionId,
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
        const result = await api.login2fa({
          challengeToken: challenge.challengeToken,
          code: input.code,
        });
        const tokens = applyAuthResult(result);
        if (!tokens) {
          set({ submitting: false, error: "Unexpected login response" });
          return false;
        }
        api.setTokens(tokens);
        void connectionManager.handleAuthenticated(tokens.accessToken);
        await persistSession(result.user, tokens);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: tokens.sessionId,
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
        const result = await api.register(input);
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
        const tokens = applyAuthResult(result);
        if (!tokens) {
          set({ submitting: false, error: "Unexpected registration response" });
          return false;
        }
        api.setTokens(tokens);
        void connectionManager.handleAuthenticated(tokens.accessToken);
        await persistSession(result.user, tokens);
        set({
          status: "authenticated",
          user: result.user,
          sessionId: tokens.sessionId,
          submitting: false,
        });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async establishSession(tokens) {
      api.setTokens(tokens);
      await connectionManager.handleAuthenticated(tokens.accessToken);
      const user = await api.me();
      await persistSession(user, tokens);
      set({
        status: "authenticated",
        user,
        sessionId: tokens.sessionId,
        error: null,
      });
    },

    async logout() {
      await api.logout();
      api.setTokens(null);
      connectionManager.handleLoggedOut();
      await window.orrbit.session.clear();
      void import("./dm.js").then(({ useDmStore }) => useDmStore.getState().reset());
      set({
        status: "unauthenticated",
        user: null,
        sessionId: null,
        emailVerificationPending: null,
        approvalPending: null,
        login2faChallenge: null,
      });
    },

    async updateUser(user) {
      set({ user });
      const tokens = api.getTokens();
      if (tokens) await persistSession(user, tokens);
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
