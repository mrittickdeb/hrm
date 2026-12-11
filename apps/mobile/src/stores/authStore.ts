import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { Role } from '@sukhochaya/shared';

export interface SessionUser {
  id: string;
  employeeId: string | null;
  role: Role;
  mustChangePassword: boolean;
  hasMpin: boolean;
  name?: string;
  employeeCode?: string;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: SessionUser | null;
  viewingAsRole: Role | null;
  isHydrated: boolean;
  setSession: (params: {
    accessToken: string;
    refreshToken: string;
    user: SessionUser;
  }) => Promise<void>;
  setViewingAsRole: (role: Role) => void;
  clearSession: () => Promise<void>;
  hydrate: () => Promise<void>;
}

const TOKEN_KEY = 'skc_hrms_session_v1';

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  viewingAsRole: null,
  isHydrated: false,

  setSession: async ({ accessToken, refreshToken, user }) => {
    const payload = JSON.stringify({ accessToken, refreshToken, user });
    try {
      await SecureStore.setItemAsync(TOKEN_KEY, payload);
    } catch {
      // Fallback safely in web/test environments
    }
    set({
      accessToken,
      refreshToken,
      user,
      viewingAsRole: get().viewingAsRole ?? user.role,
    });
  },

  setViewingAsRole: (role) => set({ viewingAsRole: role }),

  clearSession: async () => {
    try {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    } catch {
      // Ignore in non-native environments
    }
    set({ accessToken: null, refreshToken: null, user: null, viewingAsRole: null });
  },

  hydrate: async () => {
    try {
      const raw = await Promise.race([
        SecureStore.getItemAsync(TOKEN_KEY),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          accessToken: string;
          refreshToken: string;
          user: SessionUser;
        };
        set({
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          user: parsed.user,
          viewingAsRole: parsed.user.role,
          isHydrated: true,
        });
        return;
      }
    } catch {
      // Ignore corrupt/unavailable secure store
    }
    set({ isHydrated: true });
  },
}));
