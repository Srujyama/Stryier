import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield, Search, ChevronDown, ChevronRight, Clock, Activity, Calendar,
  Layers, Hash, AlertTriangle, Download, FileText, Eye, TrendingUp,
  Users, Trash2, Lock, RefreshCw, Filter, X, User, Globe,
  Monitor, ArrowRight, Database, Zap, ArrowUpDown,
} from 'lucide-react';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { auth } from '../lib/firebase';
import { waitForAuth } from '../lib/authedFetch';
import { cn } from '../lib/utils';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';

/* ── Types ── */

interface AuditEntry {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  resource_name: string;
  details: Record<string, unknown>;
  created_at: string;
  user_email?: string;
  user_id?: string;
  ip_address?: string;
  user_agent?: string;
  before_values?: Record<string, unknown>;
  after_values?: Record<string, unknown>;
  severity?: 'info' | 'warning' | 'critical';
}

interface AuditStats {
  total: number;
  today: number;
  this_week: number;
  by_resource_type: Record<string, number>;
  by_action: Record<string, number>;
  by_user?: Record<string, number>;
  retention_days: number;
}

interface Anomaly {
  type: 'high_volume' | 'off_hours' | 'bulk_delete' | 'new_ip';
  severity: 'low' | 'medium' | 'high';
  description: string;
  timestamp: string;
  details: Record<string, unknown>;
}

interface AnomalyData {
  anomalies: Anomaly[];
  risk_score: number;
  last_checked: string;
}

interface ComplianceReport {
  period: string;
  total_events: number;
  events_by_action: Record<string, number>;
  events_by_resource: Record<string, number>;
  unique_users: number;
  data_modifications: number;
  approval_stats: { total: number; approved: number; rejected: number; avg_response_time_minutes: number };
  security_events: { new_ips: number; off_hours_access: number; bulk_operations: number };
}

// [SESSION-2] Hash-chain verification result shape from GET /api/ledger/verify.
interface ChainVerifyResult {
  ok: boolean;
  user_id: string;
  checked: number;
  first_bad_row_id: string | null;
  reason: string | null;
}

/* ── Constants ── */

const ACTION_LABELS: Record<string, string> = {
  run: 'Executed', created: 'Created', updated: 'Updated', deleted: 'Deleted',
  approved: 'Approved', rejected: 'Rejected', published: 'Published',
};

const ACTION_COLORS: Record<string, string> = {
  run: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
  created: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  updated: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20',
  deleted: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
  approved: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  rejected: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
  published: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
};

const TIMELINE_DOT_COLORS: Record<string, string> = {
  run: 'bg-violet-500',
  created: 'bg-emerald-500',
  updated: 'bg-blue-500',
  deleted: 'bg-red-500',
  approved: 'bg-emerald-500',
  rejected: 'bg-red-500',
  published: 'bg-violet-500',
};

const SEVERITY_STYLES: Record<string, string> = {
  low: 'text-yellow-700 dark:text-yellow-400 bg-yellow-500/10 border-yellow-500/30',
  medium: 'text-orange-700 dark:text-orange-400 bg-orange-500/10 border-orange-500/30',
  high: 'text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30',
};

const EVENT_SEVERITY_STYLES: Record<string, string> = {
  info: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20',
  warning: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  critical: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
};

const ANOMALY_ICONS: Record<string, typeof AlertTriangle> = {
  high_volume: TrendingUp,
  off_hours: Clock,
  bulk_delete: Trash2,
  new_ip: Eye,
};

const DATE_RANGES = [
  { label: '7 days', value: 7 },
  { label: '30 days', value: 30 },
  { label: '90 days', value: 90 },
  { label: '365 days', value: 365 },
];

/* ── Helpers ── */

/** Parse user-agent into a short summary like "Chrome on macOS" */
function summarizeUserAgent(ua: string | undefined): string {
  if (!ua) return 'Unknown';
  let browser = 'Unknown Browser';
  let os = 'Unknown OS';

  if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Safari/')) browser = 'Safari';
  else if (ua.includes('curl')) browser = 'curl';
  else if (ua.includes('python')) browser = 'Python';

  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS') || ua.includes('Macintosh')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';

  return `${browser} on ${os}`;
}

/** Format a date to a short relative or absolute string */
function formatRelativeTime(dateStr: string | undefined): string {
  if (!dateStr) return 'Unknown';
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  if (Number.isNaN(then)) return 'Invalid date';
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

/** Format a date as YYYY-MM-DD for input[type=date] */
function toDateInputValue(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Produce a one-line human summary of an audit entry by pulling the most
 * relevant details out of the details JSON. Surfaced inline in the row so
 * users don't have to expand every entry to understand what happened.
 *
 * Intentionally returns empty string when there's nothing useful to add —
 * the caller skips rendering in that case.
 */
function formatAuditSummary(entry: AuditEntry): string {
  const d = entry.details || {};
  const action = entry.action;
  const rtype = entry.resource_type;
  const parts: string[] = [];

  const str = (k: string): string | undefined => {
    const v = d[k];
    return typeof v === 'string' && v ? v : undefined;
  };
  const num = (k: string): number | undefined => {
    const v = d[k];
    return typeof v === 'number' ? v : undefined;
  };

  // Agent lifecycle
  if (rtype === 'agent' && action === 'created') {
    const src = str('source_platform');
    const model = str('model');
    const cap = num('max_cost_per_run');
    const trig = str('trigger_type');
    if (src) parts.push(`host: ${src}`);
    if (model) parts.push(model);
    if (cap !== undefined) parts.push(`$${cap.toFixed(2)}/run`);
    if (trig && trig !== 'manual') parts.push(`${trig} trigger`);
  } else if (rtype === 'agent' && action === 'run') {
    const runId = str('run_id');
    const steps = num('total_steps');
    const cost = num('total_cost');
    const durMs = num('duration_ms');
    if (steps !== undefined) parts.push(`${steps} step${steps === 1 ? '' : 's'}`);
    if (cost !== undefined) parts.push(`$${cost.toFixed(4)}`);
    if (durMs !== undefined) parts.push(`${(durMs / 1000).toFixed(1)}s`);
    if (runId && parts.length === 0) parts.push(`run ${runId.slice(0, 8)}`);
  }

  // MCP client + platform connections
  else if (rtype === 'platform_connection' && action === 'mcp_client_created') {
    const kind = str('kind');
    const name = str('name');
    if (kind) parts.push(kind.replace('_', ' '));
    if (name && name !== entry.resource_name) parts.push(`"${name}"`);
  } else if (rtype === 'platform_connection' && action === 'mcp_client_rotated') {
    parts.push('new token minted');
  } else if (rtype === 'platform_connection' && action === 'mcp_client_revoked') {
    const revoked = d.revoked_tokens;
    if (Array.isArray(revoked)) parts.push(`${revoked.length} token${revoked.length === 1 ? '' : 's'} revoked`);
  } else if (rtype === 'platform_connection' && action === 'platform_connected') {
    const platform = str('platform');
    const reachable = d.provider_reachable;
    if (platform) parts.push(platform);
    if (reachable === false) parts.push('provider unreachable');
  }

  // Approvals
  else if (rtype === 'agent_approval') {
    const tool = str('tool_name') || entry.resource_name;
    if (tool) parts.push(tool);
  }

  // Tool grants
  else if (rtype === 'user_tool_grant') {
    const tool = str('tool_name');
    const mode = str('mode');
    if (tool) parts.push(tool);
    if (mode) parts.push(mode);
  }

  // Fallback: surface the first short string/number in details so even
  // unknown actions get something inline instead of an empty label.
  if (parts.length === 0) {
    for (const [k, v] of Object.entries(d)) {
      if (k.endsWith('_id') || k === 'id') continue;
      if (typeof v === 'string' && v.length < 80) {
        parts.push(`${k.replace(/_/g, ' ')}: ${v}`);
        break;
      }
      if (typeof v === 'number') {
        parts.push(`${k.replace(/_/g, ' ')}: ${v}`);
        break;
      }
    }
  }

  return parts.join(' · ');
}

/** Build PDF content from logs and export via print dialog */
function exportToPdf(logs: AuditEntry[], stats: AuditStats | null) {
  const rows = logs.map(l => {
    const time = new Date(l.created_at).toLocaleString();
    const action = ACTION_LABELS[l.action] || l.action;
    return `<tr>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${time}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${action}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${l.resource_type}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${l.resource_name || l.resource_id}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${l.user_email || '-'}</td>
      <td style="padding:6px 10px;border-bottom:1px solid #e5e5e5;font-size:12px">${l.ip_address || '-'}</td>
    </tr>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html><head><title>Audit Trail Report</title>
<style>
  body { font-family: 'DM Sans', -apple-system, sans-serif; color: #141413; padding: 40px; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .meta { font-size: 12px; color: #666; margin-bottom: 24px; }
  .stats { display: flex; gap: 32px; margin-bottom: 24px; }
  .stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #888; }
  .stat-value { font-size: 20px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; padding: 8px 10px; background: #f5f5f4; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #666; border-bottom: 2px solid #e5e5e5; }
</style></head><body>
  <h1>Audit Trail Report</h1>
  <div class="meta">Generated ${new Date().toLocaleString()} | ${logs.length} events</div>
  ${stats ? `<div class="stats">
    <div><div class="stat-label">Total Events</div><div class="stat-value">${stats.total}</div></div>
    <div><div class="stat-label">Today</div><div class="stat-value">${stats.today}</div></div>
    <div><div class="stat-label">This Week</div><div class="stat-value">${stats.this_week}</div></div>
    <div><div class="stat-label">Retention</div><div class="stat-value">Forever</div></div>
  </div>` : ''}
  <table>
    <thead><tr><th>Time</th><th>Action</th><th>Resource</th><th>Name</th><th>User</th><th>IP</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body></html>`;

  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (printWindow) {
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 300);
  }
}

/* ── Component ── */

export default function AuditPage() {
  usePageTitle('Audit Ledger');
  const navigate = useNavigate();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Premium state
  const [hasAddon, setHasAddon] = useState(false);
  const [anomalyData, setAnomalyData] = useState<AnomalyData | null>(null);
  const [complianceReport, setComplianceReport] = useState<ComplianceReport | null>(null);
  const [dismissedAnomalies, setDismissedAnomalies] = useState<Set<string>>(new Set());
  const [exportLoading, setExportLoading] = useState<string | null>(null);
  const [reportPeriod, setReportPeriod] = useState<'week' | 'month' | 'quarter' | 'year'>('month');
  const [dateRange, setDateRange] = useState(30);
  const [resourceFilter, setResourceFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [anomalyLoading, setAnomalyLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Enhanced filter state
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  // Pagination & Sort
  const PAGE_SIZE = 50;
  const [currentPage, setCurrentPage] = useState(1);
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'action' | 'resource' | 'severity'>('newest');

  // Real-time state
  const [isLive, setIsLive] = useState(true);
  const [newEventCount, setNewEventCount] = useState(0);
  const lastLogCountRef = useRef(0);

  // [SESSION-2] Hash-chain verify state.
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<ChainVerifyResult | null>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

  const getHeaders = useCallback(async (): Promise<Record<string, string>> => {
    await waitForAuth();
    const token = await auth.currentUser?.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  // Fetch core data
  const fetchData = useCallback(async (isPolling = false) => {
    try {
      const headers = await getHeaders();
      const [logsRes, statsRes] = await Promise.all([
        fetch(`${backendUrl}/api/audit?limit=100`, { headers }),
        fetch(`${backendUrl}/api/audit/stats`, { headers }),
      ]);
      if (logsRes.ok) {
        const data = await logsRes.json();
        const newLogs: AuditEntry[] = Array.isArray(data.logs) ? data.logs : [];
        if (isPolling && lastLogCountRef.current > 0 && newLogs.length > lastLogCountRef.current) {
          setNewEventCount(prev => prev + (newLogs.length - lastLogCountRef.current));
        }
        lastLogCountRef.current = newLogs.length;
        setLogs(newLogs);
      }
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats({
          total: statsData.total ?? 0,
          today: statsData.today ?? 0,
          this_week: statsData.this_week ?? 0,
          by_resource_type: statsData.by_resource_type ?? {},
          by_action: statsData.by_action ?? {},
          by_user: statsData.by_user,
          retention_days: statsData.retention_days ?? 30,
        });
      }

      if (!isPolling) {
        // All audit features are now available to every user — no addon check needed
        setHasAddon(true);
        try {
          const anomalyRes = await fetch(`${backendUrl}/api/audit/anomalies`, { headers });
          if (anomalyRes.ok) setAnomalyData(await anomalyRes.json());

          const reportRes = await fetch(`${backendUrl}/api/audit/compliance-report?period=month`, { headers });
          if (reportRes.ok) setComplianceReport(await reportRes.json());
        } catch { /* non-critical */ }
      }
    } catch (e) {
      if (!isPolling) {
        setLoadError((e as Error).message || 'Failed to load audit data');
        if (import.meta.env.DEV) console.error('[AuditPage] Fetch error:', e);
      }
    }
    if (!isPolling) setLoading(false);
  }, [backendUrl, getHeaders]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Real-time polling
  useEffect(() => {
    if (isLive) {
      pollingRef.current = setInterval(() => fetchData(true), 15000);
    }
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, [isLive, fetchData]);

  // [SESSION-2] Walk the current user's ledger hash chain and surface the result.
  const verifyChain = async () => {
    setVerifyLoading(true);
    setVerifyResult(null);
    setActionError(null);
    try {
      const headers = await getHeaders();
      const res = await fetch(`${backendUrl}/api/ledger/verify`, { headers });
      if (res.ok) {
        const data = (await res.json()) as ChainVerifyResult;
        setVerifyResult(data);
        toast({
          title: data.ok ? 'Chain verified' : 'Chain tampered',
          description: data.ok
            ? `${data.checked} ledger row${data.checked === 1 ? '' : 's'} verified clean.`
            : `Break at row ${data.first_bad_row_id ?? '?'}: ${data.reason ?? 'unknown reason'}`,
          variant: data.ok ? 'success' : 'destructive',
        });
      } else {
        setActionError(`Chain verify failed (${res.status})`);
      }
    } catch (e) {
      setActionError((e as Error).message || 'Chain verify failed');
    }
    setVerifyLoading(false);
  };

  const refreshAnomalies = async () => {
    setAnomalyLoading(true);
    setActionError(null);
    try {
      const headers = await getHeaders();
      const res = await fetch(`${backendUrl}/api/audit/anomalies`, { headers });
      if (res.ok) setAnomalyData(await res.json());
      else setActionError(`Failed to refresh anomalies (${res.status})`);
    } catch (e) {
      setActionError((e as Error).message || 'Failed to refresh anomalies');
    }
    setAnomalyLoading(false);
  };

  const fetchReport = async (period: 'week' | 'month' | 'quarter' | 'year') => {
    setReportPeriod(period);
    setReportLoading(true);
    setActionError(null);
    try {
      const headers = await getHeaders();
      const res = await fetch(`${backendUrl}/api/audit/compliance-report?period=${period}`, { headers });
      if (res.ok) setComplianceReport(await res.json());
      else setActionError(`Failed to load compliance report (${res.status})`);
    } catch (e) {
      setActionError((e as Error).message || 'Failed to load compliance report');
    }
    setReportLoading(false);
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExportLoading(format);
    setActionError(null);
    try {
      const headers = await getHeaders();
      const params = new URLSearchParams({ format, days: String(dateRange) });
      if (resourceFilter) params.set('resource_type', resourceFilter);
      if (actionFilter) params.set('action', actionFilter);

      const res = await fetch(`${backendUrl}/api/audit/export?${params}`, { headers });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `audit_export.${format}`;
        a.click();
        URL.revokeObjectURL(url);
        toast({ title: `Exported as ${format.toUpperCase()}`, variant: 'success' });
      } else {
        setActionError(`Export failed (${res.status})`);
        toast({ title: 'Export failed', variant: 'destructive' });
      }
    } catch (e) {
      setActionError((e as Error).message || 'Export failed');
      toast({ title: 'Export failed', description: (e as Error).message, variant: 'destructive' });
    }
    setExportLoading(null);
  };

  const handlePdfExport = () => {
    setExportLoading('pdf');
    exportToPdf(filteredLogs, stats);
    setTimeout(() => setExportLoading(null), 500);
  };

  // Build filtered logs with enhanced filters
  const filteredLogs = logs.filter(l => {
    // Text search
    if (filter) {
      const q = filter.toLowerCase();
      const matchesText =
        (l.resource_name || '').toLowerCase().includes(q) ||
        (l.action || '').toLowerCase().includes(q) ||
        (l.resource_type || '').toLowerCase().includes(q) ||
        (l.user_email?.toLowerCase().includes(q) ?? false);
      if (!matchesText) return false;
    }

    // Date range filter
    if (dateFrom) {
      const fromDate = new Date(dateFrom);
      fromDate.setHours(0, 0, 0, 0);
      if (new Date(l.created_at) < fromDate) return false;
    }
    if (dateTo) {
      const toDate = new Date(dateTo);
      toDate.setHours(23, 59, 59, 999);
      if (new Date(l.created_at) > toDate) return false;
    }

    // User filter
    if (userFilter && l.user_email !== userFilter) return false;

    // Severity filter
    if (severityFilter && l.severity !== severityFilter) return false;

    return true;
  });

  // Sort
  const SEVERITY_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const sortedLogs = [...filteredLogs].sort((a, b) => {
    switch (sortBy) {
      case 'oldest': return (a.created_at || '').localeCompare(b.created_at || '');
      case 'action': return a.action.localeCompare(b.action);
      case 'resource': return a.resource_type.localeCompare(b.resource_type);
      case 'severity': return (SEVERITY_ORDER[a.severity || 'info'] ?? 2) - (SEVERITY_ORDER[b.severity || 'info'] ?? 2);
      default: return (b.created_at || '').localeCompare(a.created_at || '');
    }
  });

  // Pagination derived state
  const totalPages = Math.max(1, Math.ceil(sortedLogs.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLogs = sortedLogs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Reset page when filters/sort change
   
  useEffect(() => { setCurrentPage(1); }, [filter, dateFrom, dateTo, userFilter, severityFilter, sortBy]);

  const visibleAnomalies = (anomalyData?.anomalies || []).filter(
    a => !dismissedAnomalies.has(`${a.type}-${a.timestamp}`)
  );

  const dataModifications = stats
    ? (stats.by_action['created'] || 0) + (stats.by_action['updated'] || 0) + (stats.by_action['deleted'] || 0)
    : 0;

  const uniqueResourceTypes = stats ? Object.keys(stats.by_resource_type) : [];
  const uniqueActions = stats ? Object.keys(stats.by_action) : [];

  // Derive unique users from logs for the user filter dropdown
  const uniqueUsers = Array.from(new Set(logs.map(l => l.user_email).filter(Boolean))) as string[];

  // Summary stats computations
  const mostActiveUser = stats?.by_user
    ? Object.entries(stats.by_user).sort((a, b) => b[1] - a[1])[0]
    : uniqueUsers.length > 0
      ? [uniqueUsers[0], logs.filter(l => l.user_email === uniqueUsers[0]).length] as [string, number]
      : null;

  const topResourceType = stats
    ? Object.entries(stats.by_resource_type).sort((a, b) => b[1] - a[1])[0]
    : null;

  const activeFilterCount = [dateFrom, dateTo, userFilter, severityFilter].filter(Boolean).length;

  /* ── Risk score color ── */
  const riskColor = (score: number) => {
    if (score <= 25) return 'text-emerald-600 dark:text-emerald-400';
    if (score <= 60) return 'text-amber-600 dark:text-amber-400';
    return 'text-red-600 dark:text-red-400';
  };

  const riskBg = (score: number) => {
    if (score <= 25) return 'from-emerald-500/20 to-emerald-500/5';
    if (score <= 60) return 'from-amber-500/20 to-amber-500/5';
    return 'from-red-500/20 to-red-500/5';
  };

  const riskLabel = (score: number) => {
    if (score <= 25) return 'Low Risk';
    if (score <= 60) return 'Moderate Risk';
    return 'High Risk';
  };

  /* ── Bar chart helper ── */
  const BarChart = ({ data, colorClass }: { data: Record<string, number>; colorClass?: string }) => {
    const max = Math.max(...Object.values(data), 1);
    return (
      <div className="space-y-2">
        {Object.entries(data).sort((a, b) => b[1] - a[1]).map(([key, value]) => (
          <div key={key} className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground w-20 truncate capitalize">{key}</span>
            <div className="flex-1 bg-muted rounded-full h-2.5 overflow-hidden">
              <div
                className={cn('h-full rounded-full transition-all duration-500', colorClass || 'bg-primary')}
                style={{ width: `${(value / max) * 100}%` }}
              />
            </div>
            <span className="text-xs font-medium text-foreground w-10 text-right">{value}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto animate-fade-in">
      {/* Action error banner */}
      {actionError && (
        <div className="flex items-center gap-2 px-4 py-3 mb-4 rounded-lg border border-destructive/20 bg-destructive/5 text-sm text-destructive animate-fade-in">
          <Shield size={14} className="shrink-0" aria-hidden="true" />
          <span className="flex-1" role="alert">{actionError}</span>
          <button onClick={() => setActionError(null)} aria-label="Dismiss error" className="text-destructive/60 hover:text-destructive shrink-0">✕</button>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <Shield size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Audit Trail</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Complete activity log for compliance and transparency</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Real-time live indicator */}
          <button
            onClick={() => {
              setIsLive(prev => !prev);
              if (!isLive) setNewEventCount(0);
            }}
            aria-label={isLive ? 'Pause live updates' : 'Resume live updates'}
            aria-pressed={isLive}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all border',
              isLive
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                : 'bg-muted text-muted-foreground border-border'
            )}
          >
            <span className="relative flex h-2 w-2">
              {isLive && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
              )}
              <span className={cn(
                'relative inline-flex rounded-full h-2 w-2',
                isLive ? 'bg-emerald-500' : 'bg-muted-foreground'
              )} />
            </span>
            {isLive ? 'Live' : 'Paused'}
            {newEventCount > 0 && (
              <Badge className="ml-1 h-4 px-1.5 text-[9px] bg-emerald-500 text-white border-0">
                +{newEventCount}
              </Badge>
            )}
          </button>

          {hasAddon && (
            <Badge variant="secondary" className="text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20 rounded-full">
              <Shield size={10} className="mr-1" aria-hidden="true" /> Compliance Active
            </Badge>
          )}
          <Badge variant="secondary" className="rounded-full">{stats?.total || 0} total events</Badge>

          {/* [SESSION-2] Walk the accountability ledger hash chain and surface tamper breaks. */}
          <Button
            variant="outline"
            size="sm"
            onClick={verifyChain}
            disabled={verifyLoading}
            className="transition-colors"
            title="Walk the accountability ledger hash chain for your account"
          >
            <Shield size={14} className={cn('mr-1.5', verifyLoading && 'animate-pulse')} aria-hidden="true" />
            {verifyLoading ? 'Verifying…' : 'Verify chain'}
          </Button>
        </div>
      </div>

      {/* [SESSION-2] Chain verify result banner. */}
      {verifyResult && (
        <div
          className={cn(
            'flex items-start gap-2 px-4 py-3 mb-4 rounded-lg border text-sm animate-fade-in',
            verifyResult.ok
              ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/20 bg-destructive/5 text-destructive'
          )}
          role="status"
        >
          <Shield size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-medium">
              {verifyResult.ok
                ? `Chain verified — ${verifyResult.checked} row${verifyResult.checked === 1 ? '' : 's'} clean`
                : 'Chain tampered'}
            </p>
            {!verifyResult.ok && (
              <p className="text-xs mt-1 break-all">
                First bad row: {verifyResult.first_bad_row_id ?? 'unknown'}
                {verifyResult.reason ? ` — ${verifyResult.reason}` : ''}
              </p>
            )}
          </div>
          <button
            onClick={() => setVerifyResult(null)}
            aria-label="Dismiss chain verify result"
            className="opacity-60 hover:opacity-100 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Summary Stats Bar ── */}
      {stats && (
        <Card className="mb-6 shadow-sm border-border/50">
          <CardContent className="p-0">
            <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-border">
              <div className="p-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                  <Database size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Total Events</p>
                  <p className="text-lg font-bold tracking-tight">{stats.total.toLocaleString()}</p>
                </div>
              </div>
              <div className="p-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/10 flex items-center justify-center shrink-0">
                  <Zap size={16} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Today</p>
                  <p className="text-lg font-bold tracking-tight">{stats.today.toLocaleString()}</p>
                </div>
              </div>
              <div className="p-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-violet-500/10 flex items-center justify-center shrink-0">
                  <User size={16} className="text-violet-600 dark:text-violet-400" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Most Active</p>
                  <p className="text-sm font-bold tracking-tight truncate max-w-[140px]" title={mostActiveUser?.[0] ? String(mostActiveUser[0]) : undefined}>
                    {mostActiveUser ? String(mostActiveUser[0]).split('@')[0] : '-'}
                  </p>
                </div>
              </div>
              <div className="p-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
                  <Layers size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">Top Resource</p>
                  <p className="text-sm font-bold tracking-tight capitalize">
                    {topResourceType ? topResourceType[0] : '-'}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Retention Policy Display ── */}
      <Card className="mb-6 shadow-sm border-border/50 overflow-hidden">
        <CardContent className="p-0">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Clock size={14} className="text-muted-foreground" aria-hidden="true" />
              <span className="text-xs text-muted-foreground">Log Retention:</span>
              <Badge variant="secondary" className="rounded-full text-[10px]">
                {hasAddon ? '365 days' : '30 days'} {hasAddon ? '(Premium)' : '(Free)'}
              </Badge>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1">
                <div className="h-1.5 rounded-full bg-emerald-500 w-16" />
                <span className="text-[10px] text-muted-foreground">30d free</span>
              </div>
              {hasAddon ? (
                <div className="flex items-center gap-1">
                  <div className="h-1.5 rounded-full bg-violet-500 w-24" />
                  <span className="text-[10px] text-muted-foreground">Forever retention</span>
                </div>
              ) : (
                <button
                  onClick={() => navigate('/billing')}
                  className="text-[10px] text-primary hover:underline font-medium"
                >
                  Upgrade for 365 days
                </button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Security Score Card  ── */}
      {hasAddon && anomalyData && (
        <Card className={cn('mb-6 overflow-hidden border-0 shadow-lg')}>
          <div className={cn('bg-gradient-to-r p-6', riskBg(anomalyData.risk_score))}>
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-5">
                <div className="relative">
                  <div className={cn(
                    'w-20 h-20 rounded-full border-4 flex items-center justify-center',
                    anomalyData.risk_score <= 25 ? 'border-emerald-500/50' :
                    anomalyData.risk_score <= 60 ? 'border-amber-500/50' : 'border-red-500/50'
                  )}>
                    <span className={cn('text-2xl font-bold', riskColor(anomalyData.risk_score))}>
                      {anomalyData.risk_score}
                    </span>
                  </div>
                </div>
                <div>
                  <h2 className={cn('text-xl font-semibold', riskColor(anomalyData.risk_score))}>
                    {riskLabel(anomalyData.risk_score)}
                  </h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {visibleAnomalies.length === 0
                      ? 'No anomalies detected -- all activity looks normal'
                      : `${visibleAnomalies.length} anomal${visibleAnomalies.length === 1 ? 'y' : 'ies'} found`}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Last checked: {new Date(anomalyData.last_checked).toLocaleString()}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={refreshAnomalies}
                disabled={anomalyLoading}
                className="transition-colors"
              >
                <RefreshCw size={14} className={cn('mr-1.5', anomalyLoading && 'animate-spin')} aria-hidden="true" />
                Re-scan
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ── Anomaly Alerts Panel  ── */}
      {hasAddon && visibleAnomalies.length > 0 && (
        <div className="space-y-3 mb-6">
          <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <AlertTriangle size={14} aria-hidden="true" /> Active Anomalies
          </h3>
          {visibleAnomalies.map((anomaly) => {
            const Icon = ANOMALY_ICONS[anomaly.type] || AlertTriangle;
            const key = `${anomaly.type}-${anomaly.timestamp}`;
            return (
              <Card key={key} className={cn('border', SEVERITY_STYLES[anomaly.severity])}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <Badge className={cn('text-[10px] border', SEVERITY_STYLES[anomaly.severity])}>
                            {anomaly.severity.toUpperCase()}
                          </Badge>
                          <span className="text-xs text-muted-foreground capitalize">
                            {anomaly.type.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-sm text-foreground">{anomaly.description}</p>
                        <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
                          <Clock size={10} aria-hidden="true" />
                          {new Date(anomaly.timestamp).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDismissedAnomalies(prev => new Set([...prev, key]))}
                      className="shrink-0 transition-colors"
                      aria-label="Dismiss anomaly"
                    >
                      <X size={14} aria-hidden="true" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Stats Grid (6 cards) ── */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
          {[
            { label: 'Total Events', value: stats.total, icon: Hash },
            { label: 'Today', value: stats.today, icon: Calendar },
            { label: 'This Week', value: stats.this_week, icon: Activity },
            { label: 'Resource Types', value: Object.keys(stats.by_resource_type).length, icon: Layers },
            { label: 'Data Modifications', value: dataModifications, icon: FileText },
            { label: 'Unique Actions', value: Object.keys(stats.by_action).length, icon: Users },
          ].map((s) => (
            <Card key={s.label} className="shadow-sm hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <s.icon size={12} className="text-muted-foreground" aria-hidden="true" />
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{s.label}</p>
                </div>
                <p className="text-2xl font-bold tracking-tight">{s.value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ── Export & Compliance Panel  ── */}
      <div className="relative mb-8">
        {!hasAddon && (
          <div className="absolute inset-0 z-10 backdrop-blur-sm bg-background/60 rounded-xl flex flex-col items-center justify-center gap-4 p-6">
            <Lock size={32} className="text-muted-foreground" aria-hidden="true" />
            <div className="text-center max-w-md">
              <h3 className="text-lg font-semibold mb-1">Unlock Audit Trail & Compliance</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Export logs, detect anomalies, and generate compliance reports with 365-day retention.
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mb-5">
                <div className="flex items-center gap-1.5"><Download size={12} aria-hidden="true" /> CSV / JSON / PDF Export</div>
                <div className="flex items-center gap-1.5"><AlertTriangle size={12} aria-hidden="true" /> Anomaly Detection</div>
                <div className="flex items-center gap-1.5"><FileText size={12} aria-hidden="true" /> Compliance Reports</div>
                <div className="flex items-center gap-1.5"><Clock size={12} aria-hidden="true" /> 365-Day Retention</div>
              </div>
              <Button onClick={() => navigate('/billing')} className="transition-colors">
                <Shield size={14} className="mr-1.5" aria-hidden="true" /> Upgrade for $29/mo
              </Button>
            </div>
          </div>
        )}

        <Card className={cn(!hasAddon && 'pointer-events-none select-none')}>
          <CardContent className="p-5">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-4">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                <Download size={14} aria-hidden="true" /> Export & Filters
              </h3>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date range filter">
                {DATE_RANGES.map((r) => (
                  <Button
                    key={r.value}
                    variant={dateRange === r.value ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setDateRange(r.value)}
                    aria-pressed={dateRange === r.value}
                    className="text-xs transition-colors"
                  >
                    {r.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {/* Resource type filter */}
              <div className="relative flex-1">
                <Filter size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <select
                  value={resourceFilter}
                  onChange={e => setResourceFilter(e.target.value)}
                  aria-label="Filter by resource type"
                  className="w-full pl-8 pr-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="">All resource types</option>
                  {uniqueResourceTypes.map(rt => (
                    <option key={rt} value={rt}>{rt}</option>
                  ))}
                </select>
              </div>

              {/* Action filter */}
              <div className="relative flex-1">
                <Filter size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <select
                  value={actionFilter}
                  onChange={e => setActionFilter(e.target.value)}
                  aria-label="Filter by action"
                  className="w-full pl-8 pr-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="">All actions</option>
                  {uniqueActions.map(a => (
                    <option key={a} value={a}>{ACTION_LABELS[a] || a}</option>
                  ))}
                </select>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('csv')}
                disabled={exportLoading === 'csv'}
                className="transition-colors"
              >
                <Download size={14} className="mr-1.5" aria-hidden="true" />
                {exportLoading === 'csv' ? 'Exporting...' : 'CSV'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('json')}
                disabled={exportLoading === 'json'}
                className="transition-colors"
              >
                <FileText size={14} className="mr-1.5" aria-hidden="true" />
                {exportLoading === 'json' ? 'Exporting...' : 'JSON'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handlePdfExport}
                disabled={exportLoading === 'pdf'}
                className="transition-colors"
              >
                <FileText size={14} className="mr-1.5" aria-hidden="true" />
                {exportLoading === 'pdf' ? 'Exporting...' : 'PDF'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── Compliance Summary  ── */}
      <div className="relative mb-8">
        {!hasAddon && (
          <div className="absolute inset-0 z-10 backdrop-blur-sm bg-background/60 rounded-xl flex items-center justify-center">
            <p className="text-sm text-muted-foreground">Upgrade to view compliance reports</p>
          </div>
        )}

        <Card className={cn(!hasAddon && 'pointer-events-none select-none')}>
          <CardContent className="p-5">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-5">
              <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                <FileText size={14} aria-hidden="true" /> Compliance Summary
              </h3>
              <div className="flex items-center gap-2">
                {(['week', 'month', 'quarter', 'year'] as const).map(p => (
                  <Button
                    key={p}
                    variant={reportPeriod === p ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => fetchReport(p)}
                    disabled={reportLoading}
                    className="text-xs capitalize transition-colors"
                  >
                    {p}
                  </Button>
                ))}
              </div>
            </div>

            {complianceReport ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Events by Action */}
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3">Events by Action</p>
                  <BarChart data={complianceReport.events_by_action} colorClass="bg-primary" />
                </div>

                {/* Events by Resource */}
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3">Events by Resource</p>
                  <BarChart data={complianceReport.events_by_resource} colorClass="bg-violet-500" />
                </div>

                {/* Summary stats */}
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3">Key Metrics</p>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Total Events</span>
                      <span className="font-medium">{complianceReport.total_events}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Data Modifications</span>
                      <span className="font-medium">{complianceReport.data_modifications}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Unique Users/IPs</span>
                      <span className="font-medium">{complianceReport.unique_users}</span>
                    </div>
                    {complianceReport.approval_stats.total > 0 && (
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">Approval Rate</span>
                        <span className="font-medium">
                          {Math.round((complianceReport.approval_stats.approved / complianceReport.approval_stats.total) * 100)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Security events */}
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3">Security Events</p>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Eye size={12} aria-hidden="true" /> New IP Addresses
                      </span>
                      <Badge variant="secondary">{complianceReport.security_events.new_ips}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Clock size={12} aria-hidden="true" /> Off-Hours Access
                      </span>
                      <Badge variant="secondary">{complianceReport.security_events.off_hours_access}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Trash2 size={12} aria-hidden="true" /> Bulk Operations
                      </span>
                      <Badge variant="secondary">{complianceReport.security_events.bulk_operations}</Badge>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-8">
                <Activity size={20} className="text-muted-foreground mx-auto mb-2 animate-pulse" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">Loading compliance report...</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Search + Enhanced Filters ── */}
      <div className="mb-6 space-y-3">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={filter}
              onChange={e => setFilter(e.target.value)}
              placeholder="Filter by action, resource type, name, or user..."
              aria-label="Search audit logs"
              className="pl-9 rounded-lg"
            />
          </div>
          <div className="relative shrink-0">
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort audit logs"
              className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="action">Action A–Z</option>
              <option value="resource">Resource A–Z</option>
              <option value="severity">Severity</option>
            </select>
            <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
          </div>
          <Button
            variant={showFilters ? 'default' : 'outline'}
            size="sm"
            onClick={() => setShowFilters(prev => !prev)}
            aria-expanded={showFilters}
            aria-label="Toggle advanced filters"
            className="transition-colors shrink-0"
          >
            <Filter size={14} className="mr-1.5" aria-hidden="true" />
            Filters
            {activeFilterCount > 0 && (
              <Badge className="ml-1.5 h-4 px-1.5 text-[9px] bg-primary text-primary-foreground border-0">
                {activeFilterCount}
              </Badge>
            )}
          </Button>
        </div>

        {/* Enhanced filter row */}
        {showFilters && (
          <Card className="shadow-sm border-border/50">
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* Date from */}
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1.5 block">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    max={dateTo || toDateInputValue(new Date())}
                    onChange={e => setDateFrom(e.target.value)}
                    aria-label="Filter from date"
                    className="w-full px-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                {/* Date to */}
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1.5 block">
                    To Date
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom}
                    max={toDateInputValue(new Date())}
                    onChange={e => setDateTo(e.target.value)}
                    aria-label="Filter to date"
                    className="w-full px-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                {/* User filter */}
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1.5 block">
                    User
                  </label>
                  <div className="relative">
                    <User size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <select
                      value={userFilter}
                      onChange={e => setUserFilter(e.target.value)}
                      aria-label="Filter by user"
                      className="w-full pl-8 pr-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="">All users</option>
                      {uniqueUsers.map(u => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Severity filter */}
                <div>
                  <label className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1.5 block">
                    Severity
                  </label>
                  <div className="relative">
                    <AlertTriangle size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <select
                      value={severityFilter}
                      onChange={e => setSeverityFilter(e.target.value)}
                      aria-label="Filter by severity"
                      className="w-full pl-8 pr-3 py-2 text-sm bg-background border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="">All severities</option>
                      <option value="info">Info</option>
                      <option value="warning">Warning</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Clear filters */}
              {activeFilterCount > 0 && (
                <div className="mt-3 pt-3 border-t border-border/50 flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">
                    {activeFilterCount} filter{activeFilterCount > 1 ? 's' : ''} active
                    {' '}&middot;{' '}
                    {filteredLogs.length} of {logs.length} events shown
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDateFrom('');
                      setDateTo('');
                      setUserFilter('');
                      setSeverityFilter('');
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X size={12} className="mr-1" aria-hidden="true" />
                    Clear all
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* ── Activity Timeline + Log entries ── */}
      <div className="space-y-0">
        {loading && (
          <div className="space-y-0">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-start gap-4 p-4 border-b border-border/50">
                <div className="w-9 h-9 rounded-lg bg-muted animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-24 bg-muted animate-pulse rounded" />
                    <div className="h-4 w-16 bg-muted animate-pulse rounded-full" />
                  </div>
                  <div className="h-3 w-3/4 bg-muted animate-pulse rounded" />
                  <div className="flex gap-3">
                    <div className="h-3 w-20 bg-muted animate-pulse rounded" />
                    <div className="h-3 w-28 bg-muted animate-pulse rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && loadError && (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-16 h-16 rounded-2xl bg-destructive/10 flex items-center justify-center mb-4">
              <Shield size={28} className="text-destructive" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-foreground mb-1">Failed to load audit data</p>
            <p className="text-xs text-muted-foreground mb-4" role="alert">{loadError}</p>
            <Button size="sm" variant="outline" onClick={() => { setLoadError(null); setLoading(true); fetchData(); }}>
              Try again
            </Button>
          </div>
        )}

        {!loading && !loadError && filteredLogs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
              <Shield size={28} className="opacity-40 text-muted-foreground" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">No audit events found</p>
            <p className="text-xs text-muted-foreground mt-1">
              {activeFilterCount > 0 ? 'Try adjusting your filters' : 'Activity will appear here as you use the platform'}
            </p>
          </div>
        )}

        {!loading && filteredLogs.length > 0 && (
          <div className="relative">
            {/* Timeline vertical line */}
            <div className="absolute left-[19px] top-3 bottom-3 w-px bg-border" />

            <div className="space-y-1">
              {paginatedLogs.map((log) => {
                const expanded = expandedId === log.id;
                const dotColor = TIMELINE_DOT_COLORS[log.action] || 'bg-muted-foreground';
                const hasBeforeAfter = log.before_values && log.after_values &&
                  (Object.keys(log.before_values).length > 0 || Object.keys(log.after_values).length > 0);
                const hasContextInfo = log.ip_address || log.user_agent || log.user_email;

                return (
                  <button
                    key={log.id}
                    onClick={() => setExpandedId(expanded ? null : log.id)}
                    aria-expanded={expanded}
                    aria-label={`${ACTION_LABELS[log.action] || log.action} ${log.resource_type} ${log.resource_name || log.resource_id} — ${formatRelativeTime(log.created_at)}`}
                    className={cn(
                      'w-full text-left rounded-lg p-3 pl-12 relative transition-colors',
                      expanded ? 'bg-accent/20' : 'hover:bg-accent/10'
                    )}
                  >
                    {/* Timeline dot with pulse on recent events */}
                    <div className="absolute left-3.5 top-[18px] z-10">
                      <div className={cn('w-2.5 h-2.5 rounded-full ring-2 ring-background', dotColor)} />
                      {/* Subtle glow for events less than 5 minutes old */}
                      {(Date.now() - new Date(log.created_at).getTime()) < 300000 && (
                        <div className={cn('absolute inset-0 w-2.5 h-2.5 rounded-full animate-ping opacity-50', dotColor)} />
                      )}
                    </div>

                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="text-muted-foreground shrink-0">
                        {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                      </span>

                      <Badge className={cn(
                        'text-[10px] border font-semibold',
                        ACTION_COLORS[log.action] || 'text-muted-foreground bg-muted border-border'
                      )}>
                        {ACTION_LABELS[log.action] || log.action}
                      </Badge>

                      {log.severity && log.severity !== 'info' && (
                        <Badge className={cn('text-[9px] border', EVENT_SEVERITY_STYLES[log.severity])}>
                          {log.severity.toUpperCase()}
                        </Badge>
                      )}

                      <span className="text-xs text-muted-foreground capitalize">{log.resource_type}</span>

                      <span className="text-sm text-foreground font-medium truncate min-w-0 shrink-0 max-w-[40%]">
                        {log.resource_name || log.resource_id}
                      </span>

                      {(() => {
                        const summary = formatAuditSummary(log);
                        return summary ? (
                          <span className="text-xs text-muted-foreground truncate flex-1 min-w-0 hidden md:inline">
                            — {summary}
                          </span>
                        ) : null;
                      })()}

                      {log.user_email && (
                        <span className="text-[10px] text-muted-foreground hidden lg:flex items-center gap-1 shrink-0">
                          <User size={9} aria-hidden="true" />
                          {log.user_email.split('@')[0]}
                        </span>
                      )}

                      <span className="text-[11px] text-muted-foreground flex items-center gap-1 shrink-0" title={new Date(log.created_at).toLocaleString()}>
                        <Clock size={10} aria-hidden="true" />
                        {formatRelativeTime(log.created_at)}
                      </span>
                    </div>

                    {/* Expanded details panel */}
                    {expanded && (
                      <div className="mt-3 ml-7 space-y-3">
                        {/* Context info: user, IP, user-agent */}
                        {hasContextInfo && (
                          <div className="p-3 bg-muted/30 rounded-xl border border-border/50">
                            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2 font-medium">Context</p>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              {log.user_email && (
                                <div className="flex items-center gap-2">
                                  <User size={11} className="text-muted-foreground shrink-0" aria-hidden="true" />
                                  <div>
                                    <span className="text-[10px] text-muted-foreground block">User</span>
                                    <span className="text-xs text-foreground font-mono">{log.user_email}</span>
                                  </div>
                                </div>
                              )}
                              {log.ip_address && (
                                <div className="flex items-center gap-2">
                                  <Globe size={11} className="text-muted-foreground shrink-0" aria-hidden="true" />
                                  <div>
                                    <span className="text-[10px] text-muted-foreground block">IP Address</span>
                                    <span className="text-xs text-foreground font-mono">{log.ip_address}</span>
                                  </div>
                                </div>
                              )}
                              {log.user_agent && (
                                <div className="flex items-center gap-2">
                                  <Monitor size={11} className="text-muted-foreground shrink-0" aria-hidden="true" />
                                  <div>
                                    <span className="text-[10px] text-muted-foreground block">Client</span>
                                    <span className="text-xs text-foreground font-mono">{summarizeUserAgent(log.user_agent)}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Before / After diff for changes */}
                        {hasBeforeAfter && (
                          <div className="p-3 bg-muted/30 rounded-xl border border-border/50">
                            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2 font-medium">Changes</p>
                            <div className="space-y-2">
                              {Object.keys({ ...(log.before_values || {}), ...(log.after_values || {}) }).map(field => {
                                const before = log.before_values?.[field];
                                const after = log.after_values?.[field];
                                const changed = JSON.stringify(before) !== JSON.stringify(after);
                                return (
                                  <div key={field} className={cn(
                                    'flex items-center gap-2 text-xs rounded-md px-2 py-1.5',
                                    changed ? 'bg-amber-500/5' : 'bg-transparent'
                                  )}>
                                    <span className="text-muted-foreground w-24 shrink-0 truncate">{field.replace(/_/g, ' ')}</span>
                                    {changed ? (
                                      <>
                                        <span className="font-mono text-red-500 dark:text-red-400 line-through truncate max-w-[200px]">
                                          {before !== undefined ? String(before) : '(empty)'}
                                        </span>
                                        <ArrowRight size={12} className="text-muted-foreground shrink-0" aria-hidden="true" />
                                        <span className="font-mono text-emerald-600 dark:text-emerald-400 truncate max-w-[200px]">
                                          {after !== undefined ? String(after) : '(empty)'}
                                        </span>
                                      </>
                                    ) : (
                                      <span className="font-mono text-foreground truncate">
                                        {String(after ?? before ?? '-')}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Raw details (original functionality) */}
                        {log.details && Object.keys(log.details).length > 0 && (
                          <div className="p-4 bg-muted/30 rounded-xl border border-border/50">
                            <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2 font-medium">Details</p>
                            <div className="grid grid-cols-2 gap-2">
                              {Object.entries(log.details).map(([k, v]) => (
                                <div key={k}>
                                  <span className="text-[10px] text-muted-foreground">{k.replace(/_/g, ' ')}</span>
                                  <span className="text-xs text-foreground ml-2 font-mono">
                                    {typeof v === 'number' && k.includes('cost') ? `$${(v as number).toFixed(4)}` : String(v)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Full timestamp */}
                        <p className="text-[10px] text-muted-foreground flex items-center gap-1 pl-1">
                          <Clock size={9} aria-hidden="true" />
                          {new Date(log.created_at).toLocaleString(undefined, {
                            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
                            hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
                          })}
                        </p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Pagination controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                <span className="text-xs text-muted-foreground">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredLogs.length)} of {filteredLogs.length}
                </span>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setCurrentPage(1)} aria-label="First page" className="h-7 px-2 text-xs">First</Button>
                  <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} aria-label="Previous page" className="h-7 px-2 text-xs">Prev</Button>
                  <span className="text-xs text-muted-foreground px-2">{safePage} / {totalPages}</span>
                  <Button variant="outline" size="sm" disabled={safePage >= totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} aria-label="Next page" className="h-7 px-2 text-xs">Next</Button>
                  <Button variant="outline" size="sm" disabled={safePage >= totalPages} onClick={() => setCurrentPage(totalPages)} aria-label="Last page" className="h-7 px-2 text-xs">Last</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
