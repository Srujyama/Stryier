import { create } from 'zustand';

interface LoadingState {
  count: number;
  begin: () => void;
  end: () => void;
  reset: () => void;
  isLoading: () => boolean;
}

export const useLoadingStore = create<LoadingState>((set, get) => ({
  count: 0,

  begin: () => set((s) => ({ count: s.count + 1 })),

  // Clamp at 0 so a stray end() cannot make the counter negative and hide
  // a later legitimate loading state.
  end: () => set((s) => ({ count: Math.max(0, s.count - 1) })),

  reset: () => set({ count: 0 }),

  isLoading: () => get().count > 0,
}));
