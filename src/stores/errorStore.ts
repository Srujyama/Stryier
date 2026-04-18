import { create } from 'zustand';

export type ErrorSeverity = 'error' | 'warning' | 'info';

export interface ErrorToast {
  id: string;
  message: string;
  severity: ErrorSeverity;
  detail?: string;
  createdAt: number;
}

interface ErrorState {
  toasts: ErrorToast[];
  pushError: (message: string, opts?: { severity?: ErrorSeverity; detail?: string }) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let _counter = 0;
const nextId = () => `err-${Date.now()}-${++_counter}`;

export const useErrorStore = create<ErrorState>((set) => ({
  toasts: [],

  pushError: (message, opts = {}) => {
    const toast: ErrorToast = {
      id: nextId(),
      message,
      severity: opts.severity ?? 'error',
      detail: opts.detail,
      createdAt: Date.now(),
    };
    set((s) => ({ toasts: [...s.toasts, toast] }));
    return toast.id;
  },

  dismiss: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  clear: () => set({ toasts: [] }),
}));
