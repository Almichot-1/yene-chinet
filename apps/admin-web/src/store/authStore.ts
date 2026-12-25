import { create } from 'zustand';
import type { AdminUser } from '../types/admin';

interface AuthState {
  isAuthenticated: boolean;
  user: AdminUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  setAuth: (user: AdminUser, accessToken: string, refreshToken: string) => void;
  logout: () => void;
  initialize: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: !!localStorage.getItem('admin_access_token'),
  user: (() => {
    try {
      const u = localStorage.getItem('admin_user');
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  })(),
  accessToken: localStorage.getItem('admin_access_token'),
  refreshToken: localStorage.getItem('admin_refresh_token'),

  setAuth: (user, accessToken, refreshToken) => {
    localStorage.setItem('admin_access_token', accessToken);
    localStorage.setItem('admin_refresh_token', refreshToken);
    localStorage.setItem('admin_user', JSON.stringify(user));

    set({
      isAuthenticated: true,
      user,
      accessToken,
      refreshToken,
    });
  },

  logout: () => {
    localStorage.removeItem('admin_access_token');
    localStorage.removeItem('admin_refresh_token');
    localStorage.removeItem('admin_user');

    set({
      isAuthenticated: false,
      user: null,
      accessToken: null,
      refreshToken: null,
    });
  },

  initialize: () => {
    const token = localStorage.getItem('admin_access_token');
    const userStr = localStorage.getItem('admin_user');

    if (token && userStr) {
      try {
        const user = JSON.parse(userStr);
        set({
          isAuthenticated: true,
          user,
          accessToken: token,
          refreshToken: localStorage.getItem('admin_refresh_token'),
        });
      } catch {
        localStorage.removeItem('admin_access_token');
        localStorage.removeItem('admin_refresh_token');
        localStorage.removeItem('admin_user');
        set({ isAuthenticated: false, user: null, accessToken: null, refreshToken: null });
      }
    } else {
      set({ isAuthenticated: false, user: null, accessToken: null, refreshToken: null });
    }
  },
}));
