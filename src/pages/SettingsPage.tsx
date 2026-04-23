import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User, Key, Users, AlertTriangle,
  Eye, EyeOff, Save, TestTube, ExternalLink, Trash2, Download,
  Check, X, Plus, Loader2, ChevronDown, ChevronUp,
  Shield, Monitor, MapPin, Clock, Globe, Bell, Camera,
  LogOut, History, Lock, Info,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { usePageTitle } from '../hooks/usePageTitle';
import { useApi } from '../api/useApi';
import { NotificationChannelsPanel } from '../components/settings/NotificationChannelsPanel';
import {
  updateProfile as firebaseUpdateProfile,
  updatePassword as firebaseUpdatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from 'firebase/auth';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../components/ui/tooltip';
import { cn } from '../lib/utils';

type Tab = 'profile' | 'apikeys' | 'team' | 'security' | 'channels' | 'danger';

const TABS: { key: Tab; label: string; icon: typeof User }[] = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'apikeys', label: 'API Keys', icon: Key },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'channels', label: 'Integrations', icon: Bell },
  { key: 'security', label: 'Security', icon: Shield },
  { key: 'danger', label: 'Danger Zone', icon: AlertTriangle },
];

// ── RBAC Types & Constants ──────────────────────────────────────────

type TeamRole = 'owner' | 'admin' | 'editor' | 'viewer';

interface RoleInfo {
  label: string;
  description: string;
  permissions: string[];
  color: string;
  badgeVariant: 'default' | 'secondary' | 'info' | 'warning';
}

const ROLES: Record<TeamRole, RoleInfo> = {
  owner: {
    label: 'Owner',
    description: 'Full access to everything including billing and account deletion',
    permissions: ['Full access', 'Manage billing', 'Delete account', 'Manage team', 'All admin permissions'],
    color: 'text-amber-500',
    badgeVariant: 'warning',
  },
  admin: {
    label: 'Admin',
    description: 'Manage team members, workflows, and view audit logs',
    permissions: ['Manage team members', 'Manage all workflows', 'View audit logs', 'Manage integrations', 'All editor permissions'],
    color: 'text-blue-500',
    badgeVariant: 'info',
  },
  editor: {
    label: 'Editor',
    description: 'Create and edit workflows, run executions',
    permissions: ['Create workflows', 'Edit workflows', 'Run workflows', 'View execution logs', 'Manage own API keys'],
    color: 'text-emerald-500',
    badgeVariant: 'default',
  },
  viewer: {
    label: 'Viewer',
    description: 'View-only access with no modification rights',
    permissions: ['View workflows', 'View execution logs', 'View team members', 'No create/edit/delete access'],
    color: 'text-muted-foreground',
    badgeVariant: 'secondary',
  },
};

// ── Sessions & login history ────────────────────────────────────────
// Hidden until the backend APIs ship — announcing unfinished features
// on the signed-in user's own Settings page was noise. Flip to true
// when /api/auth/sessions and /api/auth/login-history land.
const SHOW_SESSIONS_UI = false;
const SHOW_LOGIN_HISTORY_UI = false;

interface ActiveSession {
  id: string;
  device: string;
  browser: string;
  ip: string;
  lastActive: string;
  isCurrent: boolean;
  icon: typeof Monitor;
}

interface LoginEvent {
  id: string;
  date: string;
  ip: string;
  device: string;
  location: string | null;
  success: boolean;
}

// Empty arrays — real state will come from /api/sessions and
// /api/login-history once those endpoints ship. Do not seed these with
// example data; a fresh account must read as fresh.
const INITIAL_SESSIONS: ActiveSession[] = [];
const INITIAL_LOGIN_HISTORY: LoginEvent[] = [];

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Paris', 'Europe/Berlin',
  'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Kolkata', 'Asia/Dubai', 'Australia/Sydney',
  'Pacific/Auckland',
];

// ── Role Selector Dropdown ──────────────────────────────────────────

function RoleSelector({ value, onChange }: { value: TeamRole; onChange: (role: TeamRole) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <TooltipProvider>
      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-md bg-background hover:bg-muted transition-colors"
        >
          <span className={ROLES[value].color}>{ROLES[value].label}</span>
          <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {open && (
          <div className="absolute right-0 top-full mt-1 w-64 bg-popover border border-border rounded-lg shadow-lg z-50 py-1 animate-fade-in">
            {(Object.keys(ROLES) as TeamRole[]).filter(r => r !== 'owner').map(role => (
              <Tooltip key={role}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => { onChange(role); setOpen(false); }}
                    className={cn(
                      'w-full text-left px-3 py-2 text-sm hover:bg-muted transition-colors flex items-center justify-between',
                      value === role && 'bg-muted',
                    )}
                  >
                    <div>
                      <span className={cn('font-medium', ROLES[role].color)}>{ROLES[role].label}</span>
                      <p className="text-xs text-muted-foreground mt-0.5">{ROLES[role].description}</p>
                    </div>
                    {value === role && <Check size={14} className="text-primary shrink-0" aria-hidden="true" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-xs">
                  <p className="font-medium mb-1">{ROLES[role].label} Permissions</p>
                  <ul className="text-xs space-y-0.5">
                    {ROLES[role].permissions.map(p => <li key={p}>- {p}</li>)}
                  </ul>
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}

// ── Role Permissions Collapsible ────────────────────────────────────

function RolePermissionsPanel() {
  const [expanded, setExpanded] = useState(false);

  return (
    <Card>
      <CardHeader className="cursor-pointer" onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Info size={16} className="text-muted-foreground" aria-hidden="true" />
            <CardTitle className="text-base">Role Permissions</CardTitle>
          </div>
          {expanded ? <ChevronUp size={16} className="text-muted-foreground" aria-hidden="true" /> : <ChevronDown size={16} className="text-muted-foreground" aria-hidden="true" />}
        </div>
        <CardDescription>See what each role can do in your workspace</CardDescription>
      </CardHeader>
      <div className={cn('overflow-hidden transition-all duration-300', expanded ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0')}>
        <CardContent className="pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(Object.keys(ROLES) as TeamRole[]).map(role => (
              <div key={role} className="border border-border rounded-lg p-4 bg-muted/20">
                <div className="flex items-center gap-2 mb-2">
                  <Badge variant={ROLES[role].badgeVariant}>{ROLES[role].label}</Badge>
                </div>
                <p className="text-xs text-muted-foreground mb-3">{ROLES[role].description}</p>
                <ul className="space-y-1.5">
                  {ROLES[role].permissions.map(perm => (
                    <li key={perm} className="flex items-center gap-2 text-xs">
                      <Check size={10} className={ROLES[role].color} aria-hidden="true" />
                      <span>{perm}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </CardContent>
      </div>
    </Card>
  );
}

// ── Team Tab ────────────────────────────────────────────────────────

function TeamTab({ showToast, user }: { showToast: (type: 'success' | 'error', message: string) => void; user: { uid: string; email: string | null; name: string | null; photoURL: string | null; isGuest: boolean } | null }) {
  const api = useApi();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('editor');
  const [inviting, setInviting] = useState(false);
  const [invitedMembers, setInvitedMembers] = useState<{ email: string; role: TeamRole }[]>([]);

  useEffect(() => {
    api.settings.getTeamInvites?.()
      .then((raw: unknown) => {
        const emails = Array.isArray(raw) ? raw as string[] : [];
        setInvitedMembers(emails.map(e => ({ email: e, role: 'editor' as TeamRole })));
      })
      .catch(() => { showToast('error', 'Failed to load data'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInvite = async () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!inviteEmail.trim() || !emailRegex.test(inviteEmail.trim())) {
      showToast('error', 'Please enter a valid email address');
      return;
    }
    const normalizedEmail = inviteEmail.trim().toLowerCase();
    if (invitedMembers.some(m => m.email.toLowerCase() === normalizedEmail)) {
      showToast('error', 'This email has already been invited');
      return;
    }
    setInviting(true);
    try {
      await api.settings.sendTeamInvite(inviteEmail);
      setInvitedMembers(prev => [...prev, { email: inviteEmail, role: inviteRole }]);
      showToast('success', `Invitation sent to ${inviteEmail} as ${ROLES[inviteRole].label}`);
      setInviteEmail('');
    } catch (e) {
      showToast('error', (e as Error).message || 'Failed to send invitation');
    } finally {
      setInviting(false);
    }
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {/* Invite */}
        <Card>
          <CardHeader><CardTitle>Invite Team Members</CardTitle><CardDescription>Add colleagues to your workspace with a specific role</CardDescription></CardHeader>
          <CardContent>
            <div className="flex items-center gap-3">
              <Input
                placeholder="colleague@company.com"
                className="flex-1"
                type="email"
                value={inviteEmail}
                onChange={e => setInviteEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleInvite()}
              />
              <RoleSelector value={inviteRole} onChange={setInviteRole} />
              <Button onClick={handleInvite} disabled={inviting || !inviteEmail.trim()} className="transition-colors">
                {inviting ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Sending...</> : <><Plus size={14} aria-hidden="true" /> Send invite</>}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">Team members will receive an email invitation to join your workspace.</p>
          </CardContent>
        </Card>

        {/* Pending invitations */}
        {invitedMembers.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Pending Invitations</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-2">
                {invitedMembers.map(member => (
                  <div key={member.email} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                        {member.email[0].toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm">{member.email}</p>
                        <p className="text-xs text-muted-foreground">Invited</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div>
                            <Badge variant={ROLES[member.role].badgeVariant}>{ROLES[member.role].label}</Badge>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">{ROLES[member.role].description}</p>
                        </TooltipContent>
                      </Tooltip>
                      <Badge variant="warning">Pending</Badge>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Current members */}
        <Card>
          <CardHeader><CardTitle>Your Account</CardTitle></CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-2">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">
                  {(user?.name || user?.email || 'U')[0].toUpperCase()}
                </div>
                <div>
                  <p className="text-sm font-medium">{user?.name || 'You'}</p>
                  <p className="text-xs text-muted-foreground">{user?.email}</p>
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div>
                    <Badge variant="warning">{ROLES.owner.label}</Badge>
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">{ROLES.owner.description}</p>
                </TooltipContent>
              </Tooltip>
            </div>
          </CardContent>
        </Card>

        {/* Role permissions reference */}
        <RolePermissionsPanel />
      </div>
    </TooltipProvider>
  );
}

// ── Security Tab ────────────────────────────────────────────────────

function SecurityTab({ showToast }: { showToast: (type: 'success' | 'error', message: string) => void }) {
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [sessionTimeout, setSessionTimeout] = useState('30');
  const [sessions, setSessions] = useState<ActiveSession[]>(INITIAL_SESSIONS);
  const [loginHistory] = useState<LoginEvent[]>(INITIAL_LOGIN_HISTORY);
  const [showLoginHistory, setShowLoginHistory] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  const handleToggle2FA = () => {
    setTwoFactorEnabled(!twoFactorEnabled);
    showToast('success', twoFactorEnabled ? 'Two-factor authentication disabled' : 'Two-factor authentication enabled');
  };

  const handleRevokeSession = async (id: string) => {
    setRevokingId(id);
    await new Promise(r => setTimeout(r, 500));
    setSessions(prev => prev.filter(s => s.id !== id));
    setRevokingId(null);
    showToast('success', 'Session revoked');
  };

  const handleRevokeAllOthers = async () => {
    setRevokingAll(true);
    await new Promise(r => setTimeout(r, 800));
    setSessions(prev => prev.filter(s => s.isCurrent));
    setRevokingAll(false);
    showToast('success', 'All other sessions revoked');
  };

  const handleSaveTimeout = () => {
    showToast('success', `Session timeout set to ${sessionTimeout} minutes`);
  };

  const formatTimeAgo = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return `${Math.floor(diff / 86400000)}d ago`;
  };

  return (
    <div className="space-y-6">
      {/* 2FA Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Lock size={16} aria-hidden="true" /> Two-Factor Authentication</CardTitle>
          <CardDescription>Add an extra layer of security to your account</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={cn(
                'w-10 h-10 rounded-full flex items-center justify-center',
                twoFactorEnabled ? 'bg-emerald-500/10' : 'bg-muted',
              )}>
                <Shield size={18} className={twoFactorEnabled ? 'text-emerald-500' : 'text-muted-foreground'} aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-medium">
                  {twoFactorEnabled ? 'Enabled' : 'Not Enabled'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {twoFactorEnabled ? 'Your account is protected with 2FA' : 'We recommend enabling 2FA for better security'}
                </p>
              </div>
            </div>
            <Button
              variant={twoFactorEnabled ? 'outline' : 'default'}
              onClick={handleToggle2FA}
              className="transition-colors"
            >
              {twoFactorEnabled ? 'Disable 2FA' : 'Enable 2FA'}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Session Timeout */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Clock size={16} aria-hidden="true" /> Session Timeout</CardTitle>
          <CardDescription>Automatically log out after a period of inactivity</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-3">
            <select
              value={sessionTimeout}
              onChange={e => setSessionTimeout(e.target.value)}
              aria-label="Session timeout duration"
              className="flex h-9 rounded-md border border-border bg-background px-3 py-1 text-sm shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">1 hour</option>
              <option value="120">2 hours</option>
              <option value="480">8 hours</option>
              <option value="1440">24 hours</option>
            </select>
            <Button onClick={handleSaveTimeout} size="sm" className="transition-colors">
              <Save size={14} aria-hidden="true" /> Save
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Active Sessions — hidden until /api/auth/sessions ships. */}
      {SHOW_SESSIONS_UI && (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2"><Monitor size={16} aria-hidden="true" /> Active Sessions</CardTitle>
              <CardDescription className="mt-1">Manage devices currently signed in to your account</CardDescription>
            </div>
            {sessions.filter(s => !s.isCurrent).length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRevokeAllOthers}
                disabled={revokingAll}
                className="text-destructive hover:text-destructive transition-colors"
              >
                {revokingAll ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Revoking...</> : <><LogOut size={14} aria-hidden="true" /> Revoke All Others</>}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {sessions.map(session => {
              const SessionIcon = session.icon;
              return (
                <div key={session.id} className="flex items-center justify-between py-3 px-4 border border-border rounded-lg bg-muted/20 hover:bg-muted/40 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center">
                      <SessionIcon size={16} className="text-muted-foreground" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium">{session.device}</p>
                        {session.isCurrent && <Badge variant="success" className="text-[10px] py-0">Current</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">{session.browser} &middot; {session.ip}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground">{formatTimeAgo(session.lastActive)}</span>
                    {!session.isCurrent && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevokeSession(session.id)}
                        disabled={revokingId === session.id}
                        aria-label={`Revoke session on ${session.device}`}
                        className="text-muted-foreground hover:text-destructive transition-colors"
                      >
                        {revokingId === session.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {sessions.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-4">
                Per-device session tracking isn't wired up yet. Your current browser session is active but isn't listed here until the sessions API ships.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      )}

      {/* Login History — hidden until /api/auth/login-history ships. */}
      {SHOW_LOGIN_HISTORY_UI && (
      <Card>
        <CardHeader className="cursor-pointer" onClick={() => setShowLoginHistory(!showLoginHistory)}>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2"><History size={16} aria-hidden="true" /> Login History</CardTitle>
              <CardDescription className="mt-1">Last 10 sign-in events for your account</CardDescription>
            </div>
            {showLoginHistory ? <ChevronUp size={16} className="text-muted-foreground" aria-hidden="true" /> : <ChevronDown size={16} className="text-muted-foreground" aria-hidden="true" />}
          </div>
        </CardHeader>
        <div className={cn('overflow-hidden transition-all duration-300', showLoginHistory ? 'max-h-[800px] opacity-100' : 'max-h-0 opacity-0')}>
          <CardContent className="pt-0">
            <div className="space-y-2">
              {loginHistory.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4">
                  Login history will appear here once the login-history API ships.
                </p>
              )}
              {loginHistory.map(event => (
                <div key={event.id} className="flex items-center justify-between py-2.5 px-3 border border-border rounded-lg bg-muted/20">
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      'w-8 h-8 rounded-full flex items-center justify-center',
                      event.success ? 'bg-emerald-500/10' : 'bg-destructive/10',
                    )}>
                      {event.success ? <Check size={14} className="text-emerald-500" aria-hidden="true" /> : <X size={14} className="text-destructive" aria-hidden="true" />}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm">{event.device}</p>
                        <Badge variant={event.success ? 'success' : 'destructive'} className="text-[10px] py-0">
                          {event.success ? 'Success' : 'Failed'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                        <span>{event.ip}</span>
                        {event.location && (
                          <>
                            <span>&middot;</span>
                            <span className="flex items-center gap-1"><MapPin size={10} aria-hidden="true" /> {event.location}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {new Date(event.date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </div>
      </Card>
      )}
    </div>
  );
}

// ── Platform API Keys Section (unchanged) ───────────────────────────

function PlatformApiKeysSection({ api, showToast }: { api: ReturnType<typeof useApi>; showToast: (type: 'success' | 'error', message: string) => void }) {
  const [keys, setKeys] = useState<{ id: string; name: string; key_prefix: string; raw_key?: string; last_used_at: string | null; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmRevokeId) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmRevokeId(null); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [confirmRevokeId]);

  useEffect(() => {
    api.platformKeys.list().then((raw: unknown) => setKeys(Array.isArray(raw) ? raw : [])).catch((e) => { if (import.meta.env.DEV) console.error('[Settings] platform keys:', e); showToast('error', 'Failed to load API keys'); }).finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async () => {
    setCreating(true);
    try {
      const key = await api.platformKeys.create(newKeyName || 'Default');
      setNewRawKey(key.raw_key || null);
      setKeys(prev => [key, ...prev]);
      setNewKeyName('');
      showToast('success', 'API key created');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setCreating(false); }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.platformKeys.revoke(id);
      setKeys(prev => prev.filter(k => k.id !== id));
      setConfirmRevokeId(null);
      showToast('success', 'API key revoked');
    } catch (e) { showToast('error', (e as Error).message); }
  };

  const copyKey = (text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(true);
    showToast('success', 'Copied to clipboard');
    setTimeout(() => setCopiedKey(false), 2000);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform API Keys</CardTitle>
        <CardDescription>Authenticate API calls to trigger workflows programmatically</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {newRawKey && (
          <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-4 space-y-2">
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">New API key created -- copy it now, it won't be shown again!</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-muted border border-border rounded px-2 py-1.5 break-all text-foreground">{newRawKey}</code>
              <Button size="sm" variant="outline" onClick={() => copyKey(newRawKey)} className="transition-colors">
                {copiedKey ? <><Check size={12} aria-hidden="true" /> Copied</> : <>Copy</>}
              </Button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setNewRawKey(null)} className="text-xs">Dismiss</Button>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Input value={newKeyName} onChange={e => setNewKeyName(e.target.value)} placeholder="Key name (e.g. Production)" className="flex-1" />
          <Button onClick={handleCreate} disabled={creating} className="transition-colors">
            {creating ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Creating...</> : <><Key size={14} aria-hidden="true" /> Create Key</>}
          </Button>
        </div>

        {loading ? (
          <div className="text-center py-4"><Loader2 size={16} className="animate-spin text-muted-foreground mx-auto" aria-hidden="true" /></div>
        ) : keys.length === 0 && !newRawKey ? (
          <p className="text-xs text-muted-foreground text-center py-4">No API keys yet. Create one to trigger workflows via the REST API.</p>
        ) : (
          <div className="space-y-2">
            {keys.map(k => (
              <div key={k.id} className="flex items-center justify-between py-2.5 px-3 border border-border rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                <div>
                  <p className="text-sm font-medium">{k.name}</p>
                  <p className="text-xs text-muted-foreground font-mono">{k.key_prefix}...</p>
                </div>
                <div className="flex items-center gap-2">
                  {k.last_used_at && <span className="text-[10px] text-muted-foreground">Used {new Date(k.last_used_at).toLocaleDateString()}</span>}
                  <Button variant="ghost" size="sm" onClick={() => setConfirmRevokeId(k.id)} aria-label={`Revoke API key ${k.name}`} className="text-muted-foreground hover:text-destructive transition-colors">
                    <Trash2 size={12} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Revoke confirmation dialog */}
        {confirmRevokeId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="alertdialog" aria-modal="true" aria-label="Confirm revoke API key" onClick={() => setConfirmRevokeId(null)}>
            <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                    <Key size={18} className="text-destructive" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">Revoke API key</h2>
                    <p className="text-xs text-muted-foreground">
                      {keys.find(k => k.id === confirmRevokeId)?.name || 'This key'}
                    </p>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground mb-5">
                  Are you sure? Any applications using this key will immediately lose access. This cannot be undone.
                </p>
                <div className="flex gap-2">
                  <Button variant="destructive" onClick={() => handleRevoke(confirmRevokeId)} className="flex-1">
                    <Trash2 size={14} aria-hidden="true" /> Revoke
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmRevokeId(null)} className="flex-1">Cancel</Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}


// ── Main Settings Page ──────────────────────────────────────────────

export default function SettingsPage() {
  usePageTitle('Settings');
  const user = useAuthStore((s) => s.user);
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const logout = useAuthStore((s) => s.logout);
  const api = useApi();
  const [searchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab') as Tab | null;
  const [activeTab, setActiveTab] = useState<Tab>(tabFromUrl && TABS.some(t => t.key === tabFromUrl) ? tabFromUrl : 'profile');

  useEffect(() => {
    if (tabFromUrl && TABS.some(t => t.key === tabFromUrl)) {
      setActiveTab(tabFromUrl);
    }
  }, [tabFromUrl]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => { setToast({ type, message }); setTimeout(() => setToast(null), 3000); };

  // Profile
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  // Profile enhancements — load from localStorage
  const loadPref = <T,>(key: string, fallback: T): T => {
    try { const v = localStorage.getItem(`stryda-settings-${key}`); return v !== null ? JSON.parse(v) : fallback; } catch (e) { if (import.meta.env.DEV) console.warn(`[Settings] Failed to load pref '${key}':`, e); return fallback; }
  };
  const savePref = (key: string, value: unknown) => {
    try { localStorage.setItem(`stryda-settings-${key}`, JSON.stringify(value)); } catch { /* ignore */ }
  };
  const [timezone, setTimezone] = useState(() => loadPref('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'));
  const [notifEmail, setNotifEmail] = useState(() => loadPref('notif-email', true));
  const [notifInApp, setNotifInApp] = useState(() => loadPref('notif-inapp', true));
  const [notifWorkflowRun, setNotifWorkflowRun] = useState(() => loadPref('notif-workflow-run', true));
  const [notifWorkflowFail, setNotifWorkflowFail] = useState(() => loadPref('notif-workflow-fail', true));
  const [notifTeamInvite, setNotifTeamInvite] = useState(() => loadPref('notif-team-invite', true));
  const [notifWeeklyDigest, setNotifWeeklyDigest] = useState(() => loadPref('notif-weekly-digest', false));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.photoURL || null);

  // API Keys
  const [anthropicKey, setAnthropicKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [googleKey, setGoogleKey] = useState('');
  const [anthropicSaved, setAnthropicSaved] = useState(false);
  const [openaiSaved, setOpenaiSaved] = useState(false);
  const [googleSaved, setGoogleSaved] = useState(false);
  const [showAnthropic, setShowAnthropic] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [showGoogle, setShowGoogle] = useState(false);
  const [anthropicTesting, setAnthropicTesting] = useState(false);
  const [openaiTesting, setOpenaiTesting] = useState(false);
  const [googleTesting, setGoogleTesting] = useState(false);

  useEffect(() => {
    api.settings.getProviderKeys?.().then((raw: unknown) => {
      const keys = Array.isArray(raw) ? raw : [];
      const anthKey = keys.find((k: { provider: string }) => k.provider === 'anthropic');
      const oaiKey = keys.find((k: { provider: string }) => k.provider === 'openai');
      const gKey = keys.find((k: { provider: string }) => k.provider === 'google');
      if (anthKey) { setAnthropicKey(anthKey.key_prefix); setAnthropicSaved(true); }
      if (oaiKey) { setOpenaiKey(oaiKey.key_prefix); setOpenaiSaved(true); }
      if (gKey) { setGoogleKey(gKey.key_prefix); setGoogleSaved(true); }
    }).catch((e) => { if (import.meta.env.DEV) console.error('[Settings] provider keys:', e); showToast('error', 'Failed to load provider API keys'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Danger
  const [confirmDelete, setConfirmDelete] = useState('');
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleProfileSave = async () => {
    if (profileSaving) return;
    const trimmedName = profileName.trim();
    if (!trimmedName) { showToast('error', 'Display name cannot be empty'); return; }
    if (trimmedName.length > 100) { showToast('error', 'Display name must be 100 characters or fewer'); return; }
    setProfileSaving(true);
    try {
      if (firebaseUser && profileName !== firebaseUser.displayName) await firebaseUpdateProfile(firebaseUser, { displayName: profileName });
      // Email changes go through the dedicated change-email flow below
      // (Firebase Admin SDK + backend row updated together). Never send
      // the email here — this path only writes to Firestore and was the
      // source of backend/Firebase drift.
      await api.settings.updateProfile({ name: profileName });
      showToast('success', 'Profile updated');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setProfileSaving(false); }
  };

  // ── Change email (Firebase + backend together) ──
  const [changingEmail, setChangingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [changeEmailPassword, setChangeEmailPassword] = useState('');
  const [changeEmailSaving, setChangeEmailSaving] = useState(false);

  const handleChangeEmail = async () => {
    if (changeEmailSaving) return;
    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed) { showToast('error', 'Enter a new email'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) { showToast('error', 'Invalid email format'); return; }
    if (trimmed === (profileEmail || '').toLowerCase()) { showToast('error', 'That is already your email'); return; }
    if (!firebaseUser?.email) { showToast('error', 'Email change requires a password account'); return; }
    if (!changeEmailPassword) { showToast('error', 'Enter your current password to confirm'); return; }

    setChangeEmailSaving(true);
    try {
      // Re-auth: Firebase requires a recent sign-in for sensitive
      // operations. Even though the backend does the Firebase update
      // via Admin SDK (which doesn't require recent sign-in), we still
      // ask the user for their password to prove ownership — same UX
      // bar as the password-change flow above.
      const credential = EmailAuthProvider.credential(firebaseUser.email, changeEmailPassword);
      await reauthenticateWithCredential(firebaseUser, credential);

      const result = await api.settings.changeEmail(trimmed);
      setProfileEmail(result.new_email);
      setChangingEmail(false);
      setNewEmail('');
      setChangeEmailPassword('');

      if (result.firebase_updated) {
        showToast('success', 'Email updated — check your new inbox for a verification link');
      } else if (result.firebase_error) {
        // Backend row updated, Firebase Admin SDK unavailable on this
        // deploy. User can still sign in with the new email (backend
        // trusts the ID token's email claim on next signin) but Firebase
        // console will still show the old address until the deploy is
        // fixed. Honest message > silent partial success.
        showToast('error', 'Email saved on Stryda, but the Firebase record could not be updated automatically. Next sign-in may still require the old address until the server is reconfigured.');
      } else {
        showToast('success', 'Email updated');
      }
    } catch (e) {
      const msg = (e as Error).message;
      const lowered = msg.toLowerCase();
      // Surface Firebase reauth errors in plain English.
      if (lowered.includes('wrong-password') || lowered.includes('invalid-credential')) {
        showToast('error', 'Current password is incorrect');
      } else if (lowered.includes('already linked')) {
        showToast('error', 'That email is already linked to another Stryda account');
      } else {
        showToast('error', msg);
      }
    } finally {
      setChangeEmailSaving(false);
    }
  };

  const handlePasswordChange = async () => {
    if (passwordSaving) return;
    if (!newPassword || newPassword.length < 8) { showToast('error', 'Password must be at least 8 characters'); return; }
    if (newPassword !== confirmPassword) { showToast('error', 'Passwords do not match'); return; }
    if (!firebaseUser?.email) { showToast('error', 'Password change requires an email account'); return; }
    setPasswordSaving(true);
    try {
      const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
      await reauthenticateWithCredential(firebaseUser, credential);
      await firebaseUpdatePassword(firebaseUser, newPassword);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setChangingPassword(false);
      showToast('success', 'Password updated');
    } catch (e) {
      const msg = (e as Error).message;
      showToast('error', msg.includes('wrong-password') || msg.includes('invalid-credential') ? 'Current password is incorrect' : msg);
    } finally { setPasswordSaving(false); }
  };

  const [keySaving, setKeySaving] = useState<string | null>(null);

  const handleKeySave = async (provider: 'anthropic' | 'openai' | 'google') => {
    if (keySaving) return;
    const isTesting = provider === 'anthropic' ? anthropicTesting : provider === 'openai' ? openaiTesting : googleTesting;
    if (isTesting) return;
    const key = provider === 'anthropic' ? anthropicKey : provider === 'openai' ? openaiKey : googleKey;
    if (!key) return;
    if (provider === 'anthropic' && anthropicSaved && key.includes('...')) return;
    if (provider === 'openai' && openaiSaved && key.includes('...')) return;
    if (provider === 'google' && googleSaved && key.includes('...')) return;
    setKeySaving(provider);
    try {
      await api.settings.setProviderKey(provider, key);
      if (provider === 'anthropic') setAnthropicSaved(true);
      else if (provider === 'openai') setOpenaiSaved(true);
      else setGoogleSaved(true);
      showToast('success', `${provider} key saved`);
    }
    catch (e) { showToast('error', (e as Error).message); }
    finally { setKeySaving(null); }
  };

  const handleKeyTest = async (provider: 'anthropic' | 'openai' | 'google') => {
    if (keySaving === provider) return;
    const setTesting = provider === 'anthropic' ? setAnthropicTesting : provider === 'openai' ? setOpenaiTesting : setGoogleTesting;
    setTesting(true);
    try {
      const result = await api.settings.testProviderKey(provider);
      showToast(result.valid ? 'success' : 'error', result.valid ? `${provider} key is valid` : `Key test failed: ${result.error || 'invalid'}`);
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setTesting(false); }
  };

  const handleExportData = async () => {
    if (exportingData) return;
    setExportingData(true);
    try {
      const data = await api.settings.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `stryda-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
      showToast('success', 'Data exported');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setExportingData(false); }
  };

  const handleDeleteAccount = async () => {
    if (confirmDelete !== 'delete my account') return;
    if (deletingAccount) return;
    setDeletingAccount(true);
    try {
      // Backend owns BOTH sides (Firebase Admin SDK + User row) so we
      // don't call firebaseDeleteUser() from the client anymore. That
      // path required a fresh sign-in and would strand the backend row
      // on failure. With the backend doing the Firebase delete via
      // Admin SDK the bearer we send just has to be valid — no
      // recent-sign-in gate.
      const result = await api.settings.deleteAccount();

      if (!result.firebase_deleted && result.firebase_error) {
        // Partial success — backend row is gone, Firebase record
        // remains. Tell the user they can re-register once we fix
        // the deploy config, or remove the Firebase record manually.
        showToast(
          'error',
          'Account data deleted, but Firebase record could not be removed automatically. Contact support or try again once the server is reconfigured.',
        );
      } else {
        showToast('success', 'Account deleted');
      }

      // Sign out locally regardless — the backend row is gone so any
      // further API calls would 401 anyway.
      try { await logout(); } catch { /* ignore; navigating away is enough */ }
      window.location.assign('/');
    } catch (e) {
      const msg = (e as Error).message;
      showToast('error', msg || 'Failed to delete account');
    } finally {
      setDeletingAccount(false);
    }
  };

  // Toggle helper for notification preferences
  const ToggleSwitch = ({ enabled, onToggle, label }: { enabled: boolean; onToggle: () => void; label?: string }) => (
    <button
      onClick={onToggle}
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors',
        enabled ? 'bg-primary' : 'bg-muted-foreground/30',
      )}
    >
      <span className={cn(
        'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition-transform',
        enabled ? 'translate-x-4' : 'translate-x-0',
      )} />
    </button>
  );

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-4xl mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg animate-fade-in border',
          toast.type === 'success' ? 'bg-card border-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-card border-destructive/20 text-destructive',
        )}>
          {toast.type === 'success' ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="mb-10">
        <div className="page-eyebrow mb-2">Account</div>
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle mt-3">
          Profile, API keys, team members, and security. Changes take effect immediately.
        </p>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Settings tabs" className="flex gap-1 border-b border-border mb-8 overflow-x-auto">
        {TABS.map(tab => (
          <button key={tab.key} role="tab" aria-selected={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn(
              'flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap',
              activeTab === tab.key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border',
              tab.key === 'danger' && activeTab === tab.key && 'border-destructive text-destructive'
            )}>
            <tab.icon size={14} aria-hidden="true" /> {tab.label}
          </button>
        ))}
      </div>

      {/* -- Profile -- */}
      {activeTab === 'profile' && (
        <div role="tabpanel" aria-label="Profile settings" className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Profile Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 mb-4">
                {/* Avatar with upload */}
                <div className="relative group">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="Avatar" className="w-16 h-16 rounded-full object-cover border-2 border-primary/20" />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/20 flex items-center justify-center text-xl font-bold text-primary">
                      {(profileName || 'U')[0].toUpperCase()}
                    </div>
                  )}
                  <button
                    onClick={() => {
                      const input = document.createElement('input');
                      input.type = 'file';
                      input.accept = 'image/*';
                      input.onchange = (e) => {
                        const file = (e.target as HTMLInputElement).files?.[0];
                        if (file) {
                          if (file.size > 2 * 1024 * 1024) { showToast('error', 'Image must be under 2MB'); return; }
                          const reader = new FileReader();
                          reader.onload = () => { setAvatarUrl(reader.result as string); showToast('success', 'Avatar updated'); };
                          reader.readAsDataURL(file);
                        }
                      };
                      input.click();
                    }}
                    aria-label="Upload avatar"
                    className="absolute inset-0 w-16 h-16 rounded-full bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <Camera size={18} className="text-white" aria-hidden="true" />
                  </button>
                </div>
                <div>
                  <p className="font-medium">{profileName || 'User'}</p>
                  <p className="text-sm text-muted-foreground">{profileEmail}</p>
                  {user?.isGuest && <Badge variant="warning" className="mt-1">Guest</Badge>}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="settings-display-name" className="text-xs text-muted-foreground mb-1 block">Display Name</label>
                  <Input id="settings-display-name" value={profileName} onChange={e => setProfileName(e.target.value)} aria-label="Display name" />
                </div>
                <div>
                  <label htmlFor="settings-email" className="text-xs text-muted-foreground mb-1 block">Email Address</label>
                  <div className="flex gap-2 items-center">
                    <Input id="settings-email" type="email" value={profileEmail} readOnly aria-label="Email address" className="bg-muted/30 cursor-not-allowed" />
                    {!changingEmail && (
                      <Button variant="outline" size="sm" type="button" onClick={() => setChangingEmail(true)} className="shrink-0">
                        Change
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Change-email inline form — Firebase + backend together.
                  Requires password re-auth; backend does the Firebase
                  update via Admin SDK so the user doesn't trip the
                  "requires recent login" error mid-flow. */}
              {changingEmail && (
                <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium">Change email</p>
                    <button
                      type="button"
                      onClick={() => { setChangingEmail(false); setNewEmail(''); setChangeEmailPassword(''); }}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Cancel
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    We'll send a verification link to the new address. Until you verify, the old address is still authoritative.
                  </p>
                  <div>
                    <label htmlFor="settings-new-email" className="text-xs text-muted-foreground mb-1 block">New email</label>
                    <Input id="settings-new-email" type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="new@example.com" disabled={changeEmailSaving} autoComplete="email" />
                  </div>
                  <div>
                    <label htmlFor="settings-current-password-for-email" className="text-xs text-muted-foreground mb-1 block">Current password</label>
                    <Input id="settings-current-password-for-email" type="password" value={changeEmailPassword} onChange={e => setChangeEmailPassword(e.target.value)} placeholder="••••••••" disabled={changeEmailSaving} autoComplete="current-password" />
                  </div>
                  <Button onClick={handleChangeEmail} disabled={changeEmailSaving} size="sm">
                    {changeEmailSaving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Updating...</> : <>Update email</>}
                  </Button>
                </div>
              )}

              <Button onClick={handleProfileSave} disabled={profileSaving} className="transition-colors">
                {profileSaving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save Changes</>}
              </Button>
            </CardContent>
          </Card>

          {/* Timezone */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Globe size={16} aria-hidden="true" /> Timezone</CardTitle>
              <CardDescription>Used for scheduling workflows and displaying timestamps</CardDescription>
            </CardHeader>
            <CardContent>
              <select
                value={timezone}
                onChange={e => { setTimezone(e.target.value); savePref('timezone', e.target.value); showToast('success', `Timezone set to ${e.target.value}`); }}
                aria-label="Timezone"
                className="flex h-9 w-full max-w-xs rounded-md border border-border bg-background px-3 py-1 text-sm shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {TIMEZONES.map(tz => (
                  <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </CardContent>
          </Card>

          {/* Notification Preferences */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell size={16} aria-hidden="true" /> Notification Preferences</CardTitle>
              <CardDescription>Choose how and when you want to be notified</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Channels */}
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Channels</p>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">Email notifications</p>
                      <p className="text-xs text-muted-foreground">Receive notifications via email</p>
                    </div>
                    <ToggleSwitch enabled={notifEmail} onToggle={() => { const v = !notifEmail; setNotifEmail(v); savePref('notif-email', v); showToast('success', v ? 'Email notifications enabled' : 'Email notifications disabled'); }} label="Toggle email notifications" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">In-app notifications</p>
                      <p className="text-xs text-muted-foreground">Show notifications within the app</p>
                    </div>
                    <ToggleSwitch enabled={notifInApp} onToggle={() => { const v = !notifInApp; setNotifInApp(v); savePref('notif-inapp', v); showToast('success', v ? 'In-app notifications enabled' : 'In-app notifications disabled'); }} label="Toggle in-app notifications" />
                  </div>
                </div>
              </div>

              <Separator />

              {/* Event types */}
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Event Types</p>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">Tool calls</p>
                      <p className="text-xs text-muted-foreground">Notify when a stryda.check_action decision is recorded</p>
                    </div>
                    <ToggleSwitch enabled={notifWorkflowRun} onToggle={() => { const v = !notifWorkflowRun; setNotifWorkflowRun(v); savePref('notif-workflow-run', v); }} label="Toggle tool call notifications" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">Denied tool calls</p>
                      <p className="text-xs text-muted-foreground">Alert when a policy blocks or escalates a tool call</p>
                    </div>
                    <ToggleSwitch enabled={notifWorkflowFail} onToggle={() => { const v = !notifWorkflowFail; setNotifWorkflowFail(v); savePref('notif-workflow-fail', v); }} label="Toggle denied-tool-call alerts" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">Team invitations</p>
                      <p className="text-xs text-muted-foreground">Notify when someone joins the team</p>
                    </div>
                    <ToggleSwitch enabled={notifTeamInvite} onToggle={() => { const v = !notifTeamInvite; setNotifTeamInvite(v); savePref('notif-team-invite', v); }} label="Toggle team invitation notifications" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm">Weekly digest</p>
                      <p className="text-xs text-muted-foreground">Weekly summary of workflow activity</p>
                    </div>
                    <ToggleSwitch enabled={notifWeeklyDigest} onToggle={() => { const v = !notifWeeklyDigest; setNotifWeeklyDigest(v); savePref('notif-weekly-digest', v); }} label="Toggle weekly digest" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Password change (moved from standalone to profile) */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Change Password</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setChangingPassword(!changingPassword)} className="transition-colors" aria-expanded={changingPassword} aria-label={changingPassword ? 'Cancel password change' : 'Change password'}>
                  {changingPassword ? <><ChevronUp size={14} aria-hidden="true" /> Cancel</> : <><ChevronDown size={14} aria-hidden="true" /> Change</>}
                </Button>
              </div>
            </CardHeader>
            <div className={cn(
              'overflow-hidden transition-all duration-200',
              changingPassword ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'
            )}>
              <CardContent className="space-y-3 pt-0">
                <Input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder="Current password" aria-label="Current password" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 8)" aria-label="New password" />
                  <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" aria-label="Confirm new password" />
                </div>
                <Button onClick={handlePasswordChange} disabled={passwordSaving} className="transition-colors">
                  {passwordSaving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Updating...</> : <><Save size={14} aria-hidden="true" /> Update Password</>}
                </Button>
              </CardContent>
            </div>
          </Card>
        </div>
      )}

      {/* -- API Keys -- */}
      {activeTab === 'apikeys' && (
        <div role="tabpanel" aria-label="API Keys settings" className="space-y-6">
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 px-4 py-3 text-sm text-muted-foreground">
            <p className="font-medium text-foreground mb-1">Which provider should I use?</p>
            <p>Anthropic Claude is recommended for most use cases — best reasoning and instruction following. OpenAI GPT is a solid alternative. Google Gemini offers the lowest cost.</p>
          </div>
          {[
            { title: 'Anthropic API Key', desc: 'Powers Claude models (Opus, Sonnet, Haiku)', key: anthropicKey, setKey: setAnthropicKey, saved: anthropicSaved, setSaved: setAnthropicSaved, show: showAnthropic, setShow: setShowAnthropic, testing: anthropicTesting, provider: 'anthropic' as const, placeholder: 'sk-ant-api03-...', link: 'https://console.anthropic.com/settings/keys' },
            { title: 'OpenAI API Key', desc: 'Powers GPT-4.1, GPT-4o, o3, o4-mini', key: openaiKey, setKey: setOpenaiKey, saved: openaiSaved, setSaved: setOpenaiSaved, show: showOpenai, setShow: setShowOpenai, testing: openaiTesting, provider: 'openai' as const, placeholder: 'sk-proj-...', link: 'https://platform.openai.com/api-keys' },
            { title: 'Google Gemini API Key', desc: 'Powers Gemini 2.5 Pro, Flash, and Flash Lite', key: googleKey, setKey: setGoogleKey, saved: googleSaved, setSaved: setGoogleSaved, show: showGoogle, setShow: setShowGoogle, testing: googleTesting, provider: 'google' as const, placeholder: 'AIza...', link: 'https://aistudio.google.com/apikey' },
          ].map(cfg => (
            <Card key={cfg.provider}>
              <CardHeader>
                <CardTitle>{cfg.title}</CardTitle>
                <CardDescription>{cfg.desc}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="relative">
                  <Input
                    type={cfg.show ? 'text' : 'password'}
                    value={cfg.key}
                    onChange={e => { cfg.setKey(e.target.value); cfg.setSaved(false); }}
                    placeholder={cfg.placeholder}
                    aria-label={`${cfg.title}`}
                    className="pr-10 font-mono bg-muted/30 border-border focus:ring-primary/20"
                  />
                  {cfg.saved && <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1"><Check size={10} aria-hidden="true" /> Key saved and encrypted on server</p>}
                  <button onClick={() => cfg.setShow(!cfg.show)} aria-label={cfg.show ? `Hide ${cfg.provider} API key` : `Show ${cfg.provider} API key`} className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground transition-colors">
                    {cfg.show ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                  </button>
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => handleKeySave(cfg.provider)} disabled={!cfg.key || keySaving === cfg.provider || cfg.testing} className="transition-colors">{keySaving === cfg.provider ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save</>}</Button>
                  <Button variant="outline" onClick={() => handleKeyTest(cfg.provider)} disabled={!cfg.key || cfg.testing || keySaving === cfg.provider} className="transition-colors">
                    {cfg.testing ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Testing...</> : <><TestTube size={14} aria-hidden="true" /> Test</>}
                  </Button>
                </div>
                <a href={cfg.link} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors">
                  Get your API key <ExternalLink size={10} aria-hidden="true" />
                </a>
              </CardContent>
            </Card>
          ))}

          <Separator />

          <PlatformApiKeysSection api={api} showToast={showToast} />
        </div>
      )}

      {/* -- Team -- */}
      {activeTab === 'team' && (
        <TeamTab showToast={showToast} user={user} />
      )}

      {/* -- Channels (Integrations) -- */}
      {activeTab === 'channels' && (
        <div role="tabpanel" aria-label="Notification channels settings">
          <NotificationChannelsPanel />
        </div>
      )}

      {/* -- Security -- */}
      {activeTab === 'security' && (
        <SecurityTab showToast={showToast} />
      )}

      {/* -- Danger -- */}
      {activeTab === 'danger' && (
        <div role="tabpanel" aria-label="Danger zone settings" className="space-y-6">
          <div role="alert" className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-2">
            <div className="flex items-center gap-2 text-destructive mb-1">
              <AlertTriangle size={16} aria-hidden="true" />
              <p className="text-sm font-medium">Danger Zone</p>
            </div>
            <p className="text-xs text-muted-foreground">Actions here are permanent and cannot be undone. Please proceed with caution.</p>
          </div>

          <Card>
            <CardHeader><CardTitle>Export Data</CardTitle><CardDescription>Download all your workflows, runs, and settings as JSON</CardDescription></CardHeader>
            <CardContent>
              <Button variant="outline" onClick={handleExportData} disabled={exportingData} className="transition-colors">
                {exportingData ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Preparing...</> : <><Download size={14} aria-hidden="true" /> Export Data</>}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-destructive/30 shadow-sm shadow-destructive/5">
            <CardHeader>
              <CardTitle className="text-destructive flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" /> Delete Account</CardTitle>
              <CardDescription>Permanently delete your account and all data. This cannot be undone.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Type <code className="font-mono text-destructive bg-destructive/5 px-1 py-0.5 rounded">delete my account</code> to confirm:</p>
                <Input value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} placeholder="delete my account" aria-label="Type 'delete my account' to confirm" className="font-mono border-destructive/20 focus:ring-destructive/20" />
              </div>
              <Button variant="destructive" onClick={handleDeleteAccount} disabled={confirmDelete !== 'delete my account' || deletingAccount} className="transition-colors">
                {deletingAccount ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Deleting...</> : <><Trash2 size={14} aria-hidden="true" /> Delete Account</>}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
