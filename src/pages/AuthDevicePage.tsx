/**
 * /auth/device — the human-side of the OAuth 2.0 Device Authorization
 * Grant flow (RFC 8628). The CLI tells the user to visit this URL and
 * type (or paste, or have pre-filled via ?user_code=...) the short
 * code. The user clicks Approve; the backend mints a stryda_live_*
 * key bound to their account, the CLI polls /api/v1/auth/device/poll
 * and reads it once.
 *
 * UX notes:
 *
 * - We pre-fill the user_code from the query string so the
 *   verification_uri_complete URL works ("just one click").
 * - We show the client_name + initiated_ip the CLI submitted so the
 *   user can recognize their own login attempt — not someone else's.
 * - Approve / Deny are explicit; this is a security action.
 * - On Approve the CLI sees the key on its next poll. We do NOT echo
 *   the key on this page (defense-in-depth: a screenshot doesn't leak
 *   the secret).
 */

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, ShieldCheck, X } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { usePageTitle } from '../hooks/usePageTitle';
import { toast } from '../hooks/useToast';

interface DeviceInfo {
  user_code: string;
  client_name: string;
  initiated_ip: string;
  expires_at: string;
  status: string;
}

function normalizeCode(raw: string): string {
  const upper = raw.trim().toUpperCase().replace(/\s/g, '');
  // Accept both "ABCD-EFGH" and "ABCDEFGH"; normalize to dashed shape.
  if (upper.length === 8 && !upper.includes('-')) {
    return `${upper.slice(0, 4)}-${upper.slice(4)}`;
  }
  return upper;
}

export default function AuthDevicePage() {
  usePageTitle('Authorize device');

  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get('user_code') || '';

  const [code, setCode] = useState(normalizeCode(initialCode));
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resolved, setResolved] = useState<'approved' | 'denied' | null>(null);

  // Auto-load info when the page mounts with a code in the URL.
  useEffect(() => {
    if (initialCode) void loadInfo(normalizeCode(initialCode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadInfo = async (c: string) => {
    setLookupError(null);
    setInfo(null);
    if (!c) return;
    try {
      const data = await authedFetch<DeviceInfo>(
        `/api/v1/auth/device/info/${encodeURIComponent(c)}`,
      );
      setInfo(data);
      if (data.status !== 'pending') {
        setLookupError(
          data.status === 'expired'
            ? 'This code has expired. Run `stryda login` again.'
            : `This code is already ${data.status}.`,
        );
      }
    } catch (e) {
      setLookupError((e as Error).message || 'Could not look up that code.');
    }
  };

  const approve = async () => {
    setBusy(true);
    try {
      await authedFetch(`/api/v1/auth/device/${encodeURIComponent(code)}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setResolved('approved');
      toast.success('Device authorized.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deny = async () => {
    setBusy(true);
    try {
      await authedFetch(`/api/v1/auth/device/${encodeURIComponent(code)}/deny`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setResolved('denied');
      toast.success('Device denied.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const expiresInMinutes = useMemo(() => {
    if (!info?.expires_at) return null;
    const ms = new Date(info.expires_at).getTime() - Date.now();
    return Math.max(0, Math.round(ms / 60000));
  }, [info]);

  return (
    <div className="max-w-lg mx-auto space-y-6 py-12">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Authorize device</h1>
        <p className="text-sm text-muted-foreground mt-1">
          A Stryda CLI is asking to log in as you. Confirm the code matches what your terminal shows
          before clicking Approve.
        </p>
      </div>

      {/* If the code wasn't pre-filled, show an input. */}
      {!resolved && (
        <Card>
          <CardHeader>
            <CardTitle>User code</CardTitle>
            <CardDescription>The 8-character code printed by your CLI.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <Input
                value={code}
                onChange={(e) => setCode(normalizeCode(e.target.value))}
                placeholder="ABCD-EFGH"
                className="font-mono text-lg tracking-widest text-center"
                maxLength={9}
              />
              <Button
                onClick={() => void loadInfo(code)}
                disabled={!code || code.length < 8}
                variant="outline"
              >
                Look up
              </Button>
            </div>
            {lookupError && (
              <p className="text-xs text-destructive">{lookupError}</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Approve panel — only shown when the row is pending and we got info. */}
      {info && info.status === 'pending' && !resolved && (
        <Card>
          <CardHeader>
            <CardTitle>Confirm this matches your terminal</CardTitle>
            <CardDescription>
              Stryda will mint a key tied to your account and hand it to the CLI on its next poll. You can
              revoke it any time on the Developers page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">Code</div>
                <div className="font-mono">{info.user_code}</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">Client</div>
                <div>{info.client_name}</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">Source IP</div>
                <div className="font-mono text-xs">{info.initiated_ip || '—'}</div>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">Expires</div>
                <div className="text-xs">
                  in {expiresInMinutes ?? '?'} min
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button onClick={approve} disabled={busy} className="flex-1">
                {busy ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Working…
                  </>
                ) : (
                  <>
                    <ShieldCheck size={14} /> Approve
                  </>
                )}
              </Button>
              <Button onClick={deny} disabled={busy} variant="outline" className="flex-1">
                <X size={14} /> Deny
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Resolution states. */}
      {resolved === 'approved' && (
        <Card>
          <CardContent className="py-8 text-center space-y-2">
            <ShieldCheck size={32} className="mx-auto text-emerald-500" aria-hidden="true" />
            <p className="text-sm">Device authorized.</p>
            <p className="text-xs text-muted-foreground">
              Your terminal will pick up the key on its next poll. You can close this tab.
            </p>
          </CardContent>
        </Card>
      )}
      {resolved === 'denied' && (
        <Card>
          <CardContent className="py-8 text-center space-y-2">
            <X size={32} className="mx-auto text-destructive" aria-hidden="true" />
            <p className="text-sm">Device denied.</p>
            <p className="text-xs text-muted-foreground">
              Your terminal will get an <code className="text-xs">access_denied</code> on its next poll.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
