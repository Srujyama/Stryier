/**
 * Drop-in replacement for api/client calls when in demo mode.
 * Returns mock data instantly — no backend needed.
 */

import {
  DEMO_DASHBOARD, DEMO_WORKFLOWS, DEMO_RUNS, DEMO_APPROVALS,
  DEMO_SPEND, DEMO_BUDGET, DEMO_TEMPLATES, DEMO_MEMORIES,
} from '../stores/demoData';
import type {
  DashboardStats, WorkflowOut, RunOut, ApprovalOut,
  SpendSummary, BudgetConfigOut, TemplateOut, MemoryOut,
  MemoryCreate, MemoryStats,
} from './client';

const delay = (ms = 300) => new Promise(r => setTimeout(r, ms));

export const demoDashboard = {
  get: async (): Promise<DashboardStats> => { await delay(200); return { ...DEMO_DASHBOARD }; },
};

export const demoWorkflows = {
  list: async (): Promise<WorkflowOut[]> => { await delay(200); return [...DEMO_WORKFLOWS]; },
  get: async (id: string): Promise<WorkflowOut> => {
    await delay(100);
    const w = DEMO_WORKFLOWS.find(w => w.id === id);
    if (!w) throw new Error('Not found');
    return { ...w };
  },
  create: async (data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    await delay(200);
    const wf: WorkflowOut = {
      id: `wf-${Date.now()}`, name: data.name || 'New Workflow', description: data.description || '',
      canvas_data: data.canvas_data || { nodes: [], edges: [] },
      budget_limit_per_run: 1.0, monthly_budget: 50.0,
      is_active: false, is_template: false, template_category: '',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    DEMO_WORKFLOWS.push(wf);
    return wf;
  },
  update: async (id: string, data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    await delay(200);
    const idx = DEMO_WORKFLOWS.findIndex(w => w.id === id);
    if (idx === -1) throw new Error('Not found');
    Object.assign(DEMO_WORKFLOWS[idx], data, { updated_at: new Date().toISOString() });
    return { ...DEMO_WORKFLOWS[idx] };
  },
  delete: async (id: string) => {
    await delay(100);
    const idx = DEMO_WORKFLOWS.findIndex(w => w.id === id);
    if (idx !== -1) DEMO_WORKFLOWS.splice(idx, 1);
    return { message: 'Deleted' };
  },
  run: async (id: string): Promise<RunOut> => {
    await delay(300);
    const run: RunOut = {
      id: `run-${Date.now()}`, workflow_id: id, workflow_name: DEMO_WORKFLOWS.find(w => w.id === id)?.name || 'Workflow', status: 'completed',
      current_node_id: '', input_data: { demo: true }, output_data: { result: 'Demo run completed' },
      node_results: {}, total_cost: 0.032, total_input_tokens: 800, total_output_tokens: 320,
      started_at: new Date().toISOString(), completed_at: new Date().toISOString(),
    };
    DEMO_RUNS.unshift(run);
    return run;
  },
  listRuns: async (id: string): Promise<RunOut[]> => {
    await delay(150);
    return DEMO_RUNS.filter(r => r.workflow_id === id);
  },
  getRun: async (wfId: string, runId: string): Promise<RunOut> => {
    await delay(100);
    const run = DEMO_RUNS.find(r => r.id === runId && r.workflow_id === wfId);
    if (!run) throw new Error('Run not found');
    return { ...run };
  },
};

export const demoApprovals = {
  listPending: async (): Promise<ApprovalOut[]> => {
    await delay(150);
    return DEMO_APPROVALS.filter(a => a.status === 'pending');
  },
  listAll: async (): Promise<ApprovalOut[]> => {
    await delay(150);
    return [...DEMO_APPROVALS];
  },
  decide: async (id: string, action: 'approve' | 'reject'): Promise<ApprovalOut> => {
    await delay(300);
    const a = DEMO_APPROVALS.find(a => a.id === id);
    if (!a) throw new Error('Not found');
    a.status = action === 'approve' ? 'approved' : 'rejected';
    a.decided_by = 'you';
    a.decided_at = new Date().toISOString();
    // Also update the run
    const run = DEMO_RUNS.find(r => r.id === a.run_id);
    if (run) {
      run.status = action === 'approve' ? 'completed' : 'cancelled';
      run.completed_at = new Date().toISOString();
    }
    return { ...a };
  },
};

export const demoBudget = {
  get: async (): Promise<BudgetConfigOut> => { await delay(100); return { ...DEMO_BUDGET }; },
  update: async (data: Partial<BudgetConfigOut>): Promise<BudgetConfigOut> => {
    await delay(200);
    Object.assign(DEMO_BUDGET, data);
    return { ...DEMO_BUDGET };
  },
  spend: async (): Promise<SpendSummary> => { await delay(200); return { ...DEMO_SPEND }; },
};

export const demoTemplates = {
  list: async (): Promise<TemplateOut[]> => { await delay(200); return [...DEMO_TEMPLATES]; },
  clone: async (id: string): Promise<WorkflowOut> => {
    await delay(300);
    const t = DEMO_TEMPLATES.find(t => t.id === id);
    if (!t) throw new Error('Not found');
    const wf: WorkflowOut = {
      id: `wf-${Date.now()}`, name: `${t.name} (copy)`, description: t.description,
      canvas_data: t.canvas_data, budget_limit_per_run: 1.0, monthly_budget: 50.0,
      is_active: false, is_template: false, template_category: '',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    DEMO_WORKFLOWS.push(wf);
    return wf;
  },
  categories: async (): Promise<string[]> => { await delay(50); return ['customer-support', 'content-moderation', 'sales']; },
};

export const demoMemory = {
  list: async (params?: { type?: string; search?: string }): Promise<MemoryOut[]> => {
    await delay(200);
    let items = [...DEMO_MEMORIES];
    if (params?.type && params.type !== 'all') {
      items = items.filter(m => m.type === params.type);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(m =>
        m.content.toLowerCase().includes(q) || m.tags.some(t => t.includes(q)),
      );
    }
    return items;
  },
  create: async (data: MemoryCreate): Promise<MemoryOut> => {
    await delay(200);
    const entry: MemoryOut = {
      id: `m-${Date.now()}`, type: (data.type as MemoryOut['type']) || 'user',
      content: data.content, tags: data.tags || [],
      workflow_id: data.workflow_id || null, workflow_name: data.workflow_name || 'Manual',
      relevance: 1.0, created_at: new Date().toISOString(),
    };
    DEMO_MEMORIES.unshift(entry);
    return entry;
  },
  delete: async (id: string): Promise<{ message: string }> => {
    await delay(100);
    const idx = DEMO_MEMORIES.findIndex(m => m.id === id);
    if (idx !== -1) DEMO_MEMORIES.splice(idx, 1);
    return { message: 'Deleted' };
  },
  stats: async (): Promise<MemoryStats> => {
    await delay(100);
    return {
      total: DEMO_MEMORIES.length,
      user: DEMO_MEMORIES.filter(m => m.type === 'user').length,
      agent: DEMO_MEMORIES.filter(m => m.type === 'agent').length,
      system: DEMO_MEMORIES.filter(m => m.type === 'system').length,
    };
  },
};
