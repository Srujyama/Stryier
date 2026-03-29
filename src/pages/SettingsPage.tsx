import { useState } from 'react';
import {
  User, Key, Users, CreditCard, AlertTriangle,
  Eye, EyeOff, Save, TestTube, ExternalLink, Trash2, Download,
  Mail, Shield, Crown, Pencil, Check, X, Plus, Loader2,
} from 'lucide-react';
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

type Tab = 'profile' | 'apikeys' | 'team' | 'billing' | 'danger';

const TABS: { key: Tab; label: string; icon: typeof User }[] = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'apikeys', label: 'API Keys', icon: Key },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'billing', label: 'Billing', icon: CreditCard },
  { key: 'danger', label: 'Danger Zone', icon: AlertTriangle },
];

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const api = useApi();
  const [activeTab, setActiveTab] = useState<Tab>('profile');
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
  const [showAnthropic, setShowAnthropic] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [anthropicTesting, setAnthropicTesting] = useState(false);
  const [openaiTesting, setOpenaiTesting] = useState(false);

  // Danger
  const [confirmDelete, setConfirmDelete] = useState('');
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleProfileSave = async () => {
    setProfileSaving(true);
    try {
      if (firebaseUser && profileName !== firebaseUser.displayName) await firebaseUpdateProfile(firebaseUser, { displayName: profileName });
      await api.settings.updateProfile({ name: profileName, email: profileEmail });
      showToast('success', 'Profile updated');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setProfileSaving(false); }
  };

  const handlePasswordChange = async () => {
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

  const handleKeySave = async (provider: 'anthropic' | 'openai') => {
    const key = provider === 'anthropic' ? anthropicKey : openaiKey;
    if (!key) return;
    try { await api.settings.setProviderKey(provider, key); showToast('success', `${provider} key saved`); }
    catch (e) { showToast('error', (e as Error).message); }
  };

  const handleKeyTest = async (provider: 'anthropic' | 'openai') => {
    const setTesting = provider === 'anthropic' ? setAnthropicTesting : setOpenaiTesting;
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
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-card border border-success/20 text-success' : 'bg-card border border-destructive/20 text-destructive',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <X size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account, API keys, team, and billing</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border mb-8">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
              activeTab === tab.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            <tab.icon size={14} /> {tab.label}
          </button>
        ))}
      </div>

      {/* ── Profile ── */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Profile Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 mb-4">
                <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center text-xl font-bold">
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
              <Button onClick={handleProfileSave} disabled={profileSaving}>
                {profileSaving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save Changes</>}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Change Password</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setChangingPassword(!changingPassword)}>
                  {changingPassword ? 'Cancel' : 'Change'}
                </Button>
              </div>
            </CardHeader>
            {changingPassword && (
              <CardContent className="space-y-3">
                <Input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder="Current password" />
                <div className="grid grid-cols-2 gap-3">
                  <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 8)" />
                  <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" />
                </div>
                <Button onClick={handlePasswordChange} disabled={passwordSaving}>
                  {passwordSaving ? <><Loader2 size={14} className="animate-spin" /> Updating...</> : <><Save size={14} /> Update Password</>}
                </Button>
              </CardContent>
            )}
          </Card>
        </div>
      )}

      {/* ── API Keys ── */}
      {activeTab === 'apikeys' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Anthropic API Key</CardTitle>
              <CardDescription>Powers Claude models (Opus, Sonnet, Haiku)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Input type={showAnthropic ? 'text' : 'password'} value={anthropicKey} onChange={e => setAnthropicKey(e.target.value)} placeholder="sk-ant-api03-..." className="pr-10 font-mono" />
                <button onClick={() => setShowAnthropic(!showAnthropic)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showAnthropic ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => handleKeySave('anthropic')} disabled={!anthropicKey}><Save size={14} /> Save</Button>
                <Button variant="outline" onClick={() => handleKeyTest('anthropic')} disabled={!anthropicKey || anthropicTesting}>
                  {anthropicTesting ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                </Button>
              </div>
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                Get your API key <ExternalLink size={10} />
              </a>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>OpenAI API Key</CardTitle>
              <CardDescription>Powers GPT-4o and GPT-4o Mini</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Input type={showOpenai ? 'text' : 'password'} value={openaiKey} onChange={e => setOpenaiKey(e.target.value)} placeholder="sk-proj-..." className="pr-10 font-mono" />
                <button onClick={() => setShowOpenai(!showOpenai)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showOpenai ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => handleKeySave('openai')} disabled={!openaiKey}><Save size={14} /> Save</Button>
                <Button variant="outline" onClick={() => handleKeyTest('openai')} disabled={!openaiKey || openaiTesting}>
                  {openaiTesting ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                </Button>
              </div>
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                Get your API key <ExternalLink size={10} />
              </a>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── Team ── */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Team Members</CardTitle><CardDescription>Manage who has access to your workspace</CardDescription></CardHeader>
            <CardContent>
              <div className="flex items-center gap-3 mb-6">
                <Input placeholder="colleague@company.com" className="flex-1" />
                <Button><Plus size={14} /> Invite</Button>
              </div>
              <Separator className="mb-4" />
              <div className="space-y-3">
                {[
                  { name: user?.name || 'You', email: user?.email || '', role: 'Owner' },
                ].map(m => (
                  <div key={m.email} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-xs font-bold">{m.name[0]}</div>
                      <div>
                        <p className="text-sm font-medium">{m.name}</p>
                        <p className="text-xs text-muted-foreground">{m.email}</p>
                      </div>
                    </div>
                    <Badge variant="secondary">{m.role}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── Billing ── */}
      {activeTab === 'billing' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Current Plan</CardTitle></CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between mb-4">
                <div>
                  <p className="text-2xl font-semibold">Pro</p>
                  <p className="text-sm text-muted-foreground">Unlimited workflows, 10k runs/mo</p>
                </div>
                <p className="text-2xl font-semibold">$49<span className="text-sm text-muted-foreground font-normal">/mo</span></p>
              </div>
              <Separator className="my-4" />
              <div className="space-y-3">
                {[
                  { label: 'Team Members', used: '1 / 5' },
                  { label: 'API Calls', used: '2,847 / 10,000' },
                  { label: 'Storage', used: '1.2 GB / 5 GB' },
                ].map(u => (
                  <div key={u.label} className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{u.label}</span>
                    <span>{u.used}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <p className="font-medium mb-1">Need more?</p>
              <p className="text-sm text-muted-foreground mb-3">Contact us for Enterprise pricing with SSO, audit logs, and dedicated support.</p>
              <a href="mailto:sales@stryda.ai?subject=Enterprise" className="inline-block">
                <Button variant="outline"><Mail size={14} /> Contact Sales</Button>
              </a>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── Danger ── */}
      {activeTab === 'danger' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Export Data</CardTitle><CardDescription>Download all your workflows, runs, and settings as JSON</CardDescription></CardHeader>
            <CardContent>
              <Button variant="outline" onClick={handleExportData} disabled={exportingData}>
                {exportingData ? <><Loader2 size={14} className="animate-spin" /> Preparing...</> : <><Download size={14} /> Export Data</>}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-destructive/20">
            <CardHeader>
              <CardTitle className="text-destructive">Delete Account</CardTitle>
              <CardDescription>Permanently delete your account and all data. This cannot be undone.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Type <code className="font-mono text-destructive">delete my account</code> to confirm:</p>
                <Input value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} placeholder="delete my account" className="font-mono" />
              </div>
              <Button variant="destructive" onClick={handleDeleteAccount} disabled={confirmDelete !== 'delete my account' || deletingAccount}>
                {deletingAccount ? <><Loader2 size={14} className="animate-spin" /> Deleting...</> : <><Trash2 size={14} /> Delete Account</>}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
