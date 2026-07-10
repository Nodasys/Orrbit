import { create } from "zustand";
import type { AuthTokensDTO, LoginInput, RegisterInput, UserDTO } from "@orrbit/shared";
import { api, ApiError } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";
import type { OrrbitSession } from "../types.js";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthState {
  status: AuthStatus;
  user: UserDTO | null;
  error: string | null;
  submitting: boolean;
  bootstrap: () => Promise<void>;
  login: (input: LoginInput) => Promise<boolean>;
  register: (input: RegisterInput) => Promise<boolean>;
  logout: () => Promise<void>;
  updateUser: (user: UserDTO) => Promise<void>;
  clearError: () => void;
}

async function persistSession(user: UserDTO, tokens: AuthTokensDTO): Promise<void> {
  await window.orrbit.session.set({ user, tokens });
}

/** Apply an authenticated session: wire API tokens and connect the socket. */
function activateSession(session: OrrbitSession): void {
  api.setTokens(session.tokens);
  socketManager.connect(session.tokens.accessToken);
}

export const useAuthStore = create<AuthState>((set, get) => {
  // Keep persisted tokens in sync whenever the API rotates them.
  api.onTokensChanged((tokens) => {
    const user = get().user;
    if (tokens && user) {
      socketManager.connect(tokens.accessToken);
      void persistSession(user, tokens);
    } else if (!tokens) {
      void window.orrbit.session.clear();
      socketManager.disconnect();
      set({ status: "unauthenticated", user: null });
    }
  });

  return {
    status: "loading",
    user: null,
    error: null,
    submitting: false,

    async bootstrap() {
      const session = await window.orrbit.session.get();
      if (!session) {
        set({ status: "unauthenticated" });
        return;
      }
      activateSession(session);
      try {
        // Validate/refresh the session against the API.
        const user = await api.me();
        set({ status: "authenticated", user });
        // Persist the API client's current tokens: a refresh during me() may
        // have rotated them, so session.tokens could already be stale.
        await persistSession(user, api.getTokens() ?? session.tokens);
      } catch {
        await window.orrbit.session.clear();
        socketManager.disconnect();
        set({ status: "unauthenticated", user: null });
      }
    },

    async login(input) {
      set({ submitting: true, error: null });
      try {
        const result = await api.login(input);
        api.setTokens(result.tokens);
        socketManager.connect(result.tokens.accessToken);
        await persistSession(result.user, result.tokens);
        set({ status: "authenticated", user: result.user, submitting: false });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async register(input) {
      set({ submitting: true, error: null });
      try {
        const result = await api.register(input);
        api.setTokens(result.tokens);
        socketManager.connect(result.tokens.accessToken);
        await persistSession(result.user, result.tokens);
        set({ status: "authenticated", user: result.user, submitting: false });
        return true;
      } catch (err) {
        set({ submitting: false, error: toMessage(err) });
        return false;
      }
    },

    async logout() {
      await api.logout();
      api.setTokens(null);
      socketManager.disconnect();
      await window.orrbit.session.clear();
      set({ status: "unauthenticated", user: null });
    },

    async updateUser(user) {
      set({ user });
      const tokens = api.getTokens();
      if (tokens) await persistSession(user, tokens);
    },

    clearError() {
      set({ error: null });
    },
  };
});

function toMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
