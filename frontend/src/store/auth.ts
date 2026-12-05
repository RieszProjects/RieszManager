import { create } from "zustand";
import { ApiError, api } from "@/api/client";
import type { AuthState } from "@/api/types";

type Status = "loading" | "anonymous" | "totp" | "authenticated";

interface AuthStore {
  status: Status;
  /** Why the sign-in went back to the password step (shown there once). */
  notice: string | null;
  setNotice: (notice: string | null) => void;
  username: string | null;
  totpEnabled: boolean;
  totpSetupRequired: boolean;
  refresh: () => Promise<void>;
  apply: (state: AuthState) => void;
  login: (username: string, password: string, remember: boolean) => Promise<void>;
  verify: (code: string, recovery: boolean) => Promise<void>;
  logout: () => Promise<void>;
  markLoggedOut: () => void;
}

let retryTimer: number | undefined;

export const useAuth = create<AuthStore>((set, get) => ({
  status: "loading",
  notice: null,
  setNotice: (notice) => set({ notice }),
  username: null,
  totpEnabled: false,
  totpSetupRequired: false,

  apply: (state) =>
    set({
      status: state.authenticated ? "authenticated" : state.pendingTotp ? "totp" : "anonymous",
      username: state.username,
      totpEnabled: Boolean(state.totpEnabled),
      totpSetupRequired: state.totpSetupRequired,
    }),

  refresh: async () => {
    window.clearTimeout(retryTimer);
    try {
      get().apply(await api<AuthState>("auth/state"));
    } catch (err) {
      // Only the server saying so means signed out. Unreachable (offline, restarting, a proxy error): try again,
      // keeping whatever is shown now.
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401 || status === 403) set({ status: "anonymous" });
      else retryTimer = window.setTimeout(() => void get().refresh(), 3000);
    }
  },

  login: async (username, password, remember) => {
    get().apply(await api<AuthState>("auth/login", { body: { username, password, remember } }));
  },

  verify: async (code, recovery) => {
    get().apply(await api<AuthState>("auth/totp", { body: { code, recovery } }));
  },

  logout: async () => {
    try {
      await api("auth/logout", { method: "POST" });
    } finally {
      set({ status: "anonymous", username: null });
      await get().refresh();
    }
  },

  markLoggedOut: () => {
    if (get().status === "authenticated") set({ status: "anonymous", username: null });
  },
}));
