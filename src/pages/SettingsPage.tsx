import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User, Key, Users, AlertTriangle,
  Eye, EyeOff, Save, TestTube, ExternalLink, Trash2, Download,
  Check, X, Plus, Loader2, ChevronDown, ChevronUp,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useAuthStore } from '../stores/authStore';
import { useApi } from '../api/useApi';
import {
  updateProfile as firebaseUpdateProfile,
  updatePassword as firebaseUpdatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  deleteUser as firebaseDeleteUser,
} from 'firebase/auth';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

type Tab = 'profile' | 'apikeys' | 'team' | 'danger';

const TABS: { key: Tab; label: string; icon: typeof User }[] = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'apikeys', label: 'API Keys', icon: Key },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'danger', label: 'Danger Zone', icon: AlertTriangle },
];

function TeamTab({ showToast, user }: { showToast: (type: 'success' | 'error', message: string) => void; user: { uid: string; email: string | null; name: string | null; photoURL: string | null; isGuest: boolean } | null }) {
  const api = useApi();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);

  // Load persisted invitations on mount
  useEffect(() => {
    api.settings.getTeamInvites?.()
      .then(setInvitedEmails)
      .catch(() => { showToast('error', 'Failed to load data'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInvite = async () => {
    if (!guardDemo('send team invites')) return;
    if (!inviteEmail.trim() || !inviteEmail.includes('@')) {
      showToast('error', 'Please enter a valid email address');
      return;
    }
    if (invitedEmails.includes(inviteEmail)) {
      showToast('error', 'This email has already been invited');
      return;
    }
    setInviting(true);
    try {
      await api.settings.sendTeamInvite(inviteEmail);
      setInvitedEmails(prev => [...prev, inviteEmail]);
      showToast('success', `Invitation sent to ${inviteEmail}`);
      setInviteEmail('');
    } catch (e) {
      showToast('error', (e as Error).message || 'Failed to send invitation');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Invite Team Members</CardTitle><CardDescription>Add colleagues to your workspace</CardDescription></CardHeader>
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
            <Button onClick={handleInvite} disabled={inviting || !inviteEmail.trim()} className="transition-colors">
              {inviting ? <><Loader2 size={14} className="animate-spin" /> Sending...</> : <><Plus size={14} /> Send invite</>}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Team members will receive an email invitation to join your workspace.</p>
        </CardContent>
      </Card>

      {/* Pending invitations */}
      {invitedEmails.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Pending Invitations</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {invitedEmails.map(email => (
                <div key={email} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                      {email[0].toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm">{email}</p>
                      <p className="text-xs text-muted-foreground">Invited</p>
                    </div>
                  </div>
                  <Badge variant="warning">Pending</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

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
            <Badge variant="secondary">Owner</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PlatformApiKeysSection({ api, showToast }: { api: ReturnType<typeof useApi>; showToast: (type: 'success' | 'error', message: string) => void }) {
  const [keys, setKeys] = useState<{ id: string; name: string; key_prefix: string; raw_key?: string; last_used_at: string | null; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    api.platformKeys.list().then(setKeys).catch(() => { /* Keys not configured */ }).finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async () => {
    if (!guardDemo('create platform API keys')) return;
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
    if (!guardDemo('revoke platform API keys')) return;
    try {
      await api.platformKeys.revoke(id);
      setKeys(prev => prev.filter(k => k.id !== id));
      showToast('success', 'API key revoked');
    } catch (e) { showToast('error', (e as Error).message); }
  };

  const copyKey = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform API Keys</CardTitle>
        <CardDescription>Authenticate API calls to trigger workflows programmatically</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* New raw key display (only shown once after creation) */}
        {newRawKey && (
          <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-4 space-y-2">
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">New API key created -- copy it now, it won't be shown again!</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-muted border border-border rounded px-2 py-1.5 break-all text-foreground">{newRawKey}</code>
              <Button size="sm" variant="outline" onClick={() => copyKey(newRawKey)} className="transition-colors">
                {copiedKey ? <><Check size={12} /> Copied</> : <>Copy</>}
              </Button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setNewRawKey(null)} className="text-xs">Dismiss</Button>
          </div>
        )}

        {/* Create new key */}
        <div className="flex items-center gap-3">
          <Input value={newKeyName} onChange={e => setNewKeyName(e.target.value)} placeholder="Key name (e.g. Production)" className="flex-1" />
          <Button onClick={handleCreate} disabled={creating} className="transition-colors">
            {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : <><Key size={14} /> Create Key</>}
          </Button>
        </div>

        {/* List existing keys */}
        {loading ? (
          <div className="text-center py-4"><Loader2 size={16} className="animate-spin text-muted-foreground mx-auto" /></div>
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
                  <Button variant="ghost" size="sm" onClick={() => handleRevoke(k.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}


export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const api = useApi();
  const [searchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab') as Tab | null;
  const [activeTab, setActiveTab] = useState<Tab>(tabFromUrl && TABS.some(t => t.key === tabFromUrl) ? tabFromUrl : 'profile');

  // Sync tab from URL changes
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

  // Load saved provider keys on mount
  useEffect(() => {
    api.settings.getProviderKeys?.().then(keys => {
      const anthKey = keys?.find((k: { provider: string }) => k.provider === 'anthropic');
      const oaiKey = keys?.find((k: { provider: string }) => k.provider === 'openai');
      const gKey = keys?.find((k: { provider: string }) => k.provider === 'google');
      if (anthKey) { setAnthropicKey(anthKey.key_prefix); setAnthropicSaved(true); }
      if (oaiKey) { setOpenaiKey(oaiKey.key_prefix); setOpenaiSaved(true); }
      if (gKey) { setGoogleKey(gKey.key_prefix); setGoogleSaved(true); }
    }).catch(() => { /* Keys not configured */ });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Danger
  const [confirmDelete, setConfirmDelete] = useState('');
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleProfileSave = async () => {
    if (!guardDemo('update settings')) return;
    setProfileSaving(true);
    try {
      if (firebaseUser && profileName !== firebaseUser.displayName) await firebaseUpdateProfile(firebaseUser, { displayName: profileName });
      await api.settings.updateProfile({ name: profileName, email: profileEmail });
      showToast('success', 'Profile updated');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setProfileSaving(false); }
  };

  const handlePasswordChange = async () => {
    if (!guardDemo('update settings')) return;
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

  const handleKeySave = async (provider: 'anthropic' | 'openai' | 'google') => {
    if (!guardDemo('save API keys')) return;
    const key = provider === 'anthropic' ? anthropicKey : provider === 'openai' ? openaiKey : googleKey;
    if (!key) return;
    if (provider === 'anthropic' && anthropicSaved && key.includes('...')) return;
    if (provider === 'openai' && openaiSaved && key.includes('...')) return;
    if (provider === 'google' && googleSaved && key.includes('...')) return;
    try {
      await api.settings.setProviderKey(provider, key);
      if (provider === 'anthropic') setAnthropicSaved(true);
      else if (provider === 'openai') setOpenaiSaved(true);
      else setGoogleSaved(true);
      showToast('success', `${provider} key saved`);
    }
    catch (e) { showToast('error', (e as Error).message); }
  };

  const handleKeyTest = async (provider: 'anthropic' | 'openai' | 'google') => {
    const setTesting = provider === 'anthropic' ? setAnthropicTesting : provider === 'openai' ? setOpenaiTesting : setGoogleTesting;
    setTesting(true);
    try {
      const result = await api.settings.testProviderKey(provider);
      showToast(result.valid ? 'success' : 'error', result.valid ? `${provider} key is valid` : `Key test failed: ${result.error || 'invalid'}`);
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setTesting(false); }
  };

  const handleExportData = async () => {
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
    if (!guardDemo('delete account')) return;
    if (confirmDelete !== 'delete my account') return;
    setDeletingAccount(true);
    try {
      await api.settings.deleteAccount();
      if (firebaseUser) await firebaseDeleteUser(firebaseUser);
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setDeletingAccount(false); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-4xl mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg animate-fade-in border',
          toast.type === 'success' ? 'bg-card border-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-card border-destructive/20 text-destructive',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <X size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account, API keys, and team</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border mb-8">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn(
              'flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
              activeTab === tab.key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border',
              tab.key === 'danger' && activeTab === tab.key && 'border-destructive text-destructive'
            )}>
            <tab.icon size={14} /> {tab.label}
          </button>
        ))}
      </div>

      {/* -- Profile -- */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Profile Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 mb-4">
                <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/20 flex items-center justify-center text-xl font-bold text-primary">
                  {(profileName || 'U')[0].toUpperCase()}
                </div>
                <div>
                  <p className="font-medium">{profileName || 'User'}</p>
                  <p className="text-sm text-muted-foreground">{profileEmail}</p>
                  {user?.isGuest && <Badge variant="warning" className="mt-1">Guest</Badge>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Display Name</label>
                  <Input value={profileName} onChange={e => setProfileName(e.target.value)} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Email Address</label>
                  <Input type="email" value={profileEmail} onChange={e => setProfileEmail(e.target.value)} />
                </div>
              </div>
              <Button onClick={handleProfileSave} disabled={profileSaving} className="transition-colors">
                {profileSaving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save Changes</>}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Change Password</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setChangingPassword(!changingPassword)} className="transition-colors">
                  {changingPassword ? <><ChevronUp size={14} /> Cancel</> : <><ChevronDown size={14} /> Change</>}
                </Button>
              </div>
            </CardHeader>
            <div className={cn(
              'overflow-hidden transition-all duration-200',
              changingPassword ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'
            )}>
              <CardContent className="space-y-3 pt-0">
                <Input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder="Current password" />
                <div className="grid grid-cols-2 gap-3">
                  <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 8)" />
                  <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" />
                </div>
                <Button onClick={handlePasswordChange} disabled={passwordSaving} className="transition-colors">
                  {passwordSaving ? <><Loader2 size={14} className="animate-spin" /> Updating...</> : <><Save size={14} /> Update Password</>}
                </Button>
              </CardContent>
            </div>
          </Card>
        </div>
      )}

      {/* -- API Keys -- */}
      {activeTab === 'apikeys' && (
        <div className="space-y-6">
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
                    className="pr-10 font-mono bg-muted/30 border-border focus:ring-primary/20"
                  />
                  {cfg.saved && <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1"><Check size={10} /> Key saved and encrypted on server</p>}
                  <button onClick={() => cfg.setShow(!cfg.show)} className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground transition-colors">
                    {cfg.show ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => handleKeySave(cfg.provider)} disabled={!cfg.key} className="transition-colors"><Save size={14} /> Save</Button>
                  <Button variant="outline" onClick={() => handleKeyTest(cfg.provider)} disabled={!cfg.key || cfg.testing} className="transition-colors">
                    {cfg.testing ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                  </Button>
                </div>
                <a href={cfg.link} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors">
                  Get your API key <ExternalLink size={10} />
                </a>
              </CardContent>
            </Card>
          ))}

          <Separator />

          {/* Platform API Keys for workflow triggering */}
          <PlatformApiKeysSection api={api} showToast={showToast} />
        </div>
      )}

      {/* -- Team -- */}
      {activeTab === 'team' && (
        <TeamTab showToast={showToast} user={user} />
      )}

      {/* -- Danger -- */}
      {activeTab === 'danger' && (
        <div className="space-y-6">
          <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-2">
            <div className="flex items-center gap-2 text-destructive mb-1">
              <AlertTriangle size={16} />
              <p className="text-sm font-medium">Danger Zone</p>
            </div>
            <p className="text-xs text-muted-foreground">Actions here are permanent and cannot be undone. Please proceed with caution.</p>
          </div>

          <Card>
            <CardHeader><CardTitle>Export Data</CardTitle><CardDescription>Download all your workflows, runs, and settings as JSON</CardDescription></CardHeader>
            <CardContent>
              <Button variant="outline" onClick={handleExportData} disabled={exportingData} className="transition-colors">
                {exportingData ? <><Loader2 size={14} className="animate-spin" /> Preparing...</> : <><Download size={14} /> Export Data</>}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-destructive/30 shadow-sm shadow-destructive/5">
            <CardHeader>
              <CardTitle className="text-destructive flex items-center gap-2"><AlertTriangle size={16} /> Delete Account</CardTitle>
              <CardDescription>Permanently delete your account and all data. This cannot be undone.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Type <code className="font-mono text-destructive bg-destructive/5 px-1 py-0.5 rounded">delete my account</code> to confirm:</p>
                <Input value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} placeholder="delete my account" className="font-mono border-destructive/20 focus:ring-destructive/20" />
              </div>
              <Button variant="destructive" onClick={handleDeleteAccount} disabled={confirmDelete !== 'delete my account' || deletingAccount} className="transition-colors">
                {deletingAccount ? <><Loader2 size={14} className="animate-spin" /> Deleting...</> : <><Trash2 size={14} /> Delete Account</>}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
