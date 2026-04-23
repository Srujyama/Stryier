import { useEffect, useState } from 'react';
import { Bell, Trash2, Send, Plus, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Badge } from '../ui/badge';
import { waitForAuth } from '../../lib/authedFetch';

// The SPA doesn't ship a shared getBackendUrl / authHeaders / getAuthToken
// helper yet (BillingPage.tsx defines its own copy). Duplicating them
// here avoids a cross-cutting refactor; both callers must stay in sync
// until a shared helper lands.
function getBackendUrl(): string {
  return import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
}

async function getAuthToken(): Promise<string | undefined> {
  const { auth } = await import('../../lib/firebase');
  await waitForAuth();
  return auth.currentUser?.getIdToken();
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Kind metadata for the SPA — the backend is authoritative for which
// kinds are allowed on the user's plan; this is just for rendering
// forms.
const KINDS = [
  { key: 'email',   label: 'Email',   desc: 'Signed magic-link Approve / Deny.' },
  { key: 'slack',   label: 'Slack',   desc: 'Incoming webhook + interactive buttons.' },
  { key: 'telegram',label: 'Telegram',desc: 'Bring-your-own bot; inline-keyboard approvals.' },
  { key: 'whatsapp',label: 'WhatsApp',desc: 'Twilio WhatsApp Business; template or session.' },
  { key: 'sms',     label: 'SMS',     desc: 'Twilio SMS; APPROVE / DENY reply text.' },
  { key: 'discord', label: 'Discord', desc: 'Webhook + optional app buttons.' },
  { key: 'webhook', label: 'Webhook', desc: 'Generic HMAC-signed outbound.' },
] as const;

type ChannelKind = (typeof KINDS)[number]['key'];

interface ChannelRow {
  id: string;
  kind: ChannelKind;
  name: string;
  active: boolean;
  approver_user_ids: string[];
  severity_filters: string[];
  config_redacted: Record<string, unknown>;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

interface Limits {
  plan: string;
  max_channels: number | null;
  allowed_kinds: string[];
}

export function NotificationChannelsPanel() {
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addKind, setAddKind] = useState<ChannelKind | ''>('');
  const [addConfig, setAddConfig] = useState<string>('{}');
  const [addSeverities, setAddSeverities] = useState<string[]>([]);
  const [addApprovers, setAddApprovers] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const res = await fetch(`${getBackendUrl()}/api/governance/channels`, {
        headers: { ...authHeaders(token) },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `list channels failed: ${res.status}`);
      }
      const data = await res.json();
      setChannels(data.channels || []);
      setLimits(data.limits || null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  const handleAdd = async () => {
    if (!addKind) return;
    setSaving(true);
    setError(null);
    let config: Record<string, unknown> = {};
    try {
      config = addConfig ? JSON.parse(addConfig) : {};
    } catch (e) {
      setError('Config JSON is invalid — check for quotes / commas.');
      setSaving(false);
      return;
    }
    try {
      const token = await getAuthToken();
      const res = await fetch(`${getBackendUrl()}/api/governance/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({
          kind: addKind,
          name: addKind,
          config,
          approver_user_ids: addApprovers
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          severity_filters: addSeverities,
          active: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `create failed: ${res.status}`);
      }
      setAddKind('');
      setAddConfig('{}');
      setAddSeverities([]);
      setAddApprovers('');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this channel? Escalations will stop routing here immediately.')) return;
    try {
      const token = await getAuthToken();
      const res = await fetch(`${getBackendUrl()}/api/governance/channels/${id}`, {
        method: 'DELETE',
        headers: { ...authHeaders(token) },
      });
      if (!res.ok) throw new Error(`delete failed: ${res.status}`);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleTest = async (id: string) => {
    setError(null);
    try {
      const token = await getAuthToken();
      const res = await fetch(`${getBackendUrl()}/api/governance/channels/${id}/test`, {
        method: 'POST',
        headers: { ...authHeaders(token) },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `test failed: ${res.status}`);
      }
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const capLabel = limits?.max_channels === null ? 'unlimited' : String(limits?.max_channels ?? '—');
  const overLimit = limits?.max_channels != null && channels.filter((c) => c.active).length >= limits.max_channels;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Bell size={18} /> Notification Channels
          </h2>
          <p className="text-sm text-muted-foreground">
            Route escalations to Slack, Telegram, WhatsApp, SMS, Discord, email, or a generic webhook. Interactive
            approvals resume the pipeline through the same idempotent path as the REST approve endpoint.
          </p>
        </div>
        {limits && (
          <Badge variant="secondary">
            {limits.plan} plan · {capLabel} channels
          </Badge>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-muted-foreground">Loading channels…</div>
      ) : channels.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No channels yet</CardTitle>
            <CardDescription>
              Add one to start receiving escalations outside the Stryda dashboard.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-3">
          {channels.map((c) => (
            <Card key={c.id}>
              <CardContent className="pt-6 flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium capitalize">{c.kind}</span>
                    {c.name && c.name !== c.kind && (
                      <span className="text-sm text-muted-foreground">({c.name})</span>
                    )}
                    {!c.active && <Badge variant="outline">paused</Badge>}
                    {c.verified_at && (
                      <Badge variant="secondary" className="flex items-center gap-1">
                        <CheckCircle2 size={10} /> verified
                      </Badge>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {c.severity_filters.length === 0
                      ? 'All severities'
                      : `Severities: ${c.severity_filters.join(', ')}`}
                    {c.approver_user_ids.length > 0 && (
                      <> · Approvers: {c.approver_user_ids.join(', ')}</>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => handleTest(c.id)}>
                    <Send size={12} /> Test
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleDelete(c.id)}>
                    <Trash2 size={12} />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!overLimit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus size={16} /> Add a channel
            </CardTitle>
            <CardDescription>
              Kinds allowed on your plan: {limits?.allowed_kinds.join(', ') || '—'}. Bring your own credentials; Stryda
              never stores provider API keys for your customers.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="text-xs font-medium">Kind</label>
              <select
                value={addKind}
                onChange={(e) => setAddKind(e.target.value as ChannelKind)}
                className="mt-1 w-full rounded-md border bg-background px-2 py-1 text-sm"
              >
                <option value="">Choose a kind…</option>
                {KINDS.filter((k) => (limits?.allowed_kinds || []).includes(k.key)).map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label} — {k.desc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium">Config (JSON)</label>
              <textarea
                value={addConfig}
                onChange={(e) => setAddConfig(e.target.value)}
                rows={6}
                className="mt-1 w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
                placeholder={kindHint(addKind)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Secrets (bot tokens, webhook URLs, Twilio auth tokens) are Fernet-encrypted at rest and never echoed back.
              </p>
            </div>
            <div>
              <label className="text-xs font-medium">Severities (comma-separated, blank = all)</label>
              <input
                type="text"
                value={addSeverities.join(',')}
                onChange={(e) => setAddSeverities(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
                className="mt-1 w-full rounded-md border bg-background px-2 py-1 text-sm"
                placeholder="low, medium, high, critical"
              />
            </div>
            <div>
              <label className="text-xs font-medium">Approver identities (comma-separated; blank = any teammate)</label>
              <input
                type="text"
                value={addApprovers}
                onChange={(e) => setAddApprovers(e.target.value)}
                className="mt-1 w-full rounded-md border bg-background px-2 py-1 text-sm"
                placeholder="slack:alice, telegram:12345, email:ops@example.com"
              />
            </div>
            <div>
              <Button onClick={handleAdd} disabled={!addKind || saving}>
                {saving ? 'Saving…' : 'Add channel'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {overLimit && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            You've reached your plan's channel cap ({capLabel}). Upgrade to add more — Governance gets 5, Compliance
            unlimited.
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function kindHint(kind: ChannelKind | ''): string {
  switch (kind) {
    case 'email':
      return '{"to": "ops@example.com"}';
    case 'slack':
      return '{"webhook_url": "https://hooks.slack.com/services/T.../B.../xxxx", "channel": "#ai-ops"}';
    case 'telegram':
      return '{"bot_token": "123:ABC", "chat_id": "-100...", "webhook_secret": "random-string"}';
    case 'whatsapp':
      return '{"twilio_account_sid": "AC...", "twilio_auth_token": "...", "from_number": "whatsapp:+1...", "to_number": "whatsapp:+1..."}';
    case 'sms':
      return '{"twilio_account_sid": "AC...", "twilio_auth_token": "...", "from_number": "+1...", "to_number": "+1..."}';
    case 'discord':
      return '{"webhook_url": "https://discord.com/api/webhooks/...", "app_public_key": "..."}';
    case 'webhook':
      return '{"url": "https://internal-ops.example.com/webhook", "secret": "shared-secret"}';
    default:
      return '{}';
  }
}
