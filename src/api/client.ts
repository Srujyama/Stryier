/**
 * Legacy REST API client — kept for backward compatibility.
 * All type definitions are re-exported from types.ts.
 * Active data operations now go through firestoreApi.ts.
 */

// Re-export all types so existing `import type { ... } from './client'` still works
export type {
  UserOut,
  WorkflowOut,
  CanvasData,
  CanvasNode,
  NodeData,
  CanvasEdge,
  RunOut,
  NotificationOut,
  ApprovalOut,
  BudgetConfigOut,
  Budget,
  BudgetScope,
  EnforcementAction,
  ResetCadence,
  PerWorkflowSpend,
  PerRunDefaults,
  SpendSummary,
  AnalyticsData,
  DashboardStats,
  TemplateOut,
  MemoryOut,
  MemoryCreate,
  MemoryStats,
  MemoryInsights,
  MemoryImportResult,
  MemorySimilarResult,
  ProviderKeyOut,
  CatalogApp,
  AppConnection,
  CategoryCount,
  WebhookEndpointOut,
  PlatformKeyOut,
} from './types';
