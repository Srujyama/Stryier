import { create } from 'zustand';
import { auth, type UserOut } from '../api/client';

interface AuthState {
  user: UserOut | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  guestLogin: () => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: localStorage.getItem('agentflow_token'),
  loading: false,
  error: null,

  login: async (email, password) => {
    set({ loading: true, error: null });
    try {
      const res = await auth.login(email, password);
      localStorage.setItem('agentflow_token', res.token);
      set({ user: res.user, token: res.token, loading: false });
    } catch (e: unknown) {
      set({ error: (e as Error).message, loading: false });
      throw e;
    }
  },

  register: async (email, password, name) => {
    set({ loading: true, error: null });
    try {
      const res = await auth.register(email, password, name);
      localStorage.setItem('agentflow_token', res.token);
      set({ user: res.user, token: res.token, loading: false });
    } catch (e: unknown) {
      set({ error: (e as Error).message, loading: false });
      throw e;
    }
  },

  guestLogin: async () => {
    set({ loading: true, error: null });
    try {
      const res = await auth.guest();
      localStorage.setItem('agentflow_token', res.token);
      set({ user: res.user, token: res.token, loading: false });
    } catch (e: unknown) {
      set({ error: (e as Error).message, loading: false });
      throw e;
    }
  },

  logout: () => {
    localStorage.removeItem('agentflow_token');
    set({ user: null, token: null });
  },

  checkAuth: async () => {
    const token = localStorage.getItem('agentflow_token');
    if (!token) {
      set({ user: null, token: null });
      return;
    }
    try {
      const user = await auth.me();
      set({ user, token });
    } catch {
      localStorage.removeItem('agentflow_token');
      set({ user: null, token: null });
    }
  },
}));
