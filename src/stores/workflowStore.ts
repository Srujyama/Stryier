import { create } from 'zustand';
import { workflows, type WorkflowOut } from '../api/client';

interface WorkflowState {
  items: WorkflowOut[];
  current: WorkflowOut | null;
  loading: boolean;
  error: string | null;
  fetchAll: () => Promise<void>;
  fetchOne: (id: string) => Promise<void>;
  createWorkflow: (data: Partial<WorkflowOut>) => Promise<WorkflowOut>;
  updateWorkflow: (id: string, data: Partial<WorkflowOut>) => Promise<void>;
  deleteWorkflow: (id: string) => Promise<void>;
  setCurrent: (wf: WorkflowOut | null) => void;
}

export const useWorkflowStore = create<WorkflowState>((set, get) => ({
  items: [],
  current: null,
  loading: false,
  error: null,

  fetchAll: async () => {
    set({ loading: true });
    try {
      const items = await workflows.list();
      set({ items, loading: false });
    } catch (e: unknown) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  fetchOne: async (id) => {
    set({ loading: true });
    try {
      const wf = await workflows.get(id);
      set({ current: wf, loading: false });
    } catch (e: unknown) {
      set({ error: (e as Error).message, loading: false });
    }
  },

  createWorkflow: async (data) => {
    const wf = await workflows.create(data);
    set({ items: [wf, ...get().items] });
    return wf;
  },

  updateWorkflow: async (id, data) => {
    const wf = await workflows.update(id, data);
    set({
      current: wf,
      items: get().items.map((w) => (w.id === id ? wf : w)),
    });
  },

  deleteWorkflow: async (id) => {
    await workflows.delete(id);
    set({ items: get().items.filter((w) => w.id !== id), current: null });
  },

  setCurrent: (wf) => set({ current: wf }),
}));
