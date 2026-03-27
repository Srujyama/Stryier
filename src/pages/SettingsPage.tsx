import { useState } from 'react';
import {
  Settings, User, Key, Users, CreditCard, AlertTriangle,
  Eye, EyeOff, Save, TestTube, ExternalLink, Trash2, Download,
  Mail, Shield, Crown, Pencil, Camera, Check, X, Plus,
  AlertCircle,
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
import clsx from 'clsx';

type Tab = 'profile' | 'apikeys' | 'team' | 'billing' | 'danger';

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  avatar?: string;
  joinedAt: string;
}

const DEMO_TEAM: TeamMember[] = [
  { id: '1', name: 'You', email: '', role: 'owner', joinedAt: '2025-01-15' },
  { id: '2', name: 'Sarah Chen', email: 'sarah@example.com', role: 'editor', joinedAt: '2025-02-20' },
  { id: '3', name: 'Marcus Rivera', email: 'marcus@example.com', role: 'editor', joinedAt: '2025-03-01' },
  { id: '4', name: 'Aisha Patel', email: 'aisha@example.com', role: 'viewer', joinedAt: '2025-03-10' },
];

const TABS: { key: Tab; label: string; icon: typeof Settings }[] = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'apikeys', label: 'API Keys', icon: Key },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'billing', label: 'Billing', icon: CreditCard },
  { key: 'danger', label: 'Danger Zone', icon: AlertTriangle },
];

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return key.slice(0, 7) + '••••' + key.slice(-4);
}

const roleBadge: Record<string, string> = {
  owner: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  editor: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  viewer: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20',
};

const roleIcon: Record<string, typeof Crown> = {
  owner: Crown,
  editor: Pencil,
  viewer: Eye,
};

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const api = useApi();
  const [activeTab, setActiveTab] = useState<Tab>('profile');

  // Toast / error state
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  // Profile state
  const [profileName, setProfileName] = useState(user?.name || 'Demo User');
  const [profileEmail, setProfileEmail] = useState(user?.email || 'user@example.com');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  // API Keys state
  const [anthropicKey, setAnthropicKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [showAnthropic, setShowAnthropic] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [anthropicSaved, setAnthropicSaved] = useState(false);
  const [openaiSaved, setOpenaiSaved] = useState(false);
  const [anthropicTesting, setAnthropicTesting] = useState(false);
  const [openaiTesting, setOpenaiTesting] = useState(false);

  // Team state
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(
    DEMO_TEAM.map((m) => (m.id === '1' ? { ...m, email: user?.email || 'you@example.com' } : m)),
  );
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [inviteSent, setInviteSent] = useState(false);

  // Danger state
  const [confirmDelete, setConfirmDelete] = useState('');
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleProfileSave = async () => {
    setProfileSaving(true);
    try {
      // Update Firebase display name
      if (firebaseUser && profileName !== firebaseUser.displayName) {
        await firebaseUpdateProfile(firebaseUser, { displayName: profileName });
      }
      // Update backend
      await api.settings.updateProfile({ name: profileName, email: profileEmail });
      setProfileSaved(true);
      showToast('success', 'Profile updated');
      setTimeout(() => setProfileSaved(false), 2000);
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordChange = async () => {
    if (!newPassword || newPassword.length < 8) {
      showToast('error', 'Password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('error', 'Passwords do not match');
      return;
    }
    if (!firebaseUser || !firebaseUser.email) {
      showToast('error', 'Password change requires an email account');
      return;
    }
    setPasswordSaving(true);
    try {
      // Re-authenticate first
      const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
      await reauthenticateWithCredential(firebaseUser, credential);
      await firebaseUpdatePassword(firebaseUser, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setChangingPassword(false);
      showToast('success', 'Password updated');
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('wrong-password') || msg.includes('invalid-credential')) {
        showToast('error', 'Current password is incorrect');
      } else {
        showToast('error', msg);
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleKeySave = async (provider: 'anthropic' | 'openai') => {
    const key = provider === 'anthropic' ? anthropicKey : openaiKey;
    if (!key) return;
    const setSaved = provider === 'anthropic' ? setAnthropicSaved : setOpenaiSaved;
    try {
      await api.settings.setProviderKey(provider, key);
      setSaved(true);
      showToast('success', `${provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} key saved`);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      showToast('error', (e as Error).message);
    }
  };

  const handleKeyTest = async (provider: 'anthropic' | 'openai') => {
    const setTesting = provider === 'anthropic' ? setAnthropicTesting : setOpenaiTesting;
    setTesting(true);
    try {
      const result = await api.settings.testProviderKey(provider);
      if (result.valid) {
        showToast('success', `${provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} key is valid`);
      } else {
        showToast('error', `Key test failed: ${result.error || 'invalid key'}`);
      }
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  const handleInvite = () => {
    if (!inviteEmail) return;
    const newMember: TeamMember = {
      id: Date.now().toString(),
      name: inviteEmail.split('@')[0],
      email: inviteEmail,
      role: inviteRole,
      joinedAt: new Date().toISOString().slice(0, 10),
    };
    setTeamMembers([...teamMembers, newMember]);
    setInviteEmail('');
    setInviteSent(true);
    showToast('success', `Invitation sent to ${inviteEmail}`);
    setTimeout(() => setInviteSent(false), 2000);
  };

  const handleRemoveMember = (id: string) => {
    setTeamMembers(teamMembers.filter((m) => m.id !== id));
  };

  const handleExportData = async () => {
    setExportingData(true);
    try {
      const data = await api.settings.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stryda-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('success', 'Data exported');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setExportingData(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (confirmDelete !== 'delete my account') return;
    setDeletingAccount(true);
    try {
      // Delete from backend first
      await api.settings.deleteAccount();
      // Delete from Firebase
      if (firebaseUser) {
        await firebaseDeleteUser(firebaseUser);
      }
      showToast('success', 'Account deleted');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Toast */}
      {toast && (
        <div className={clsx(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3 mb-8 animate-fade-in">
        <div className="w-9 h-9 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-violet-600/20">
          <Settings size={16} className="text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-sm text-zinc-500">Manage your account, API keys, team, and billing</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-8 bg-zinc-900/50 border border-white/5 rounded-xl p-1 animate-fade-in-up">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={clsx(
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all',
              activeTab === tab.key
                ? 'bg-violet-500/10 text-violet-400 border border-violet-500/20'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.03] border border-transparent',
            )}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* -- PROFILE -- */}
      {activeTab === 'profile' && (
        <div className="space-y-6 animate-fade-in-up">
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <h2 className="text-lg font-semibold text-white mb-6">Profile Information</h2>

            {/* Avatar */}
            <div className="flex items-center gap-5 mb-8">
              <div className="relative group">
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="Avatar" className="w-20 h-20 rounded-2xl object-cover border-2 border-white/10" />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-2xl font-bold text-white border-2 border-white/10">
                    {(profileName || 'U')[0].toUpperCase()}
                  </div>
                )}
                <button className="absolute inset-0 bg-black/50 rounded-2xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <Camera size={20} className="text-white" />
                </button>
              </div>
              <div>
                <p className="text-white font-medium">{profileName}</p>
                <p className="text-sm text-zinc-500">{profileEmail}</p>
                {user?.isGuest && (
                  <span className="inline-flex items-center gap-1 mt-1 text-xs bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full">
                    <Shield size={10} /> Guest Account
                  </span>
                )}
              </div>
            </div>

            {/* Fields */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Display Name</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Email Address</label>
                <input
                  type="email"
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none transition-all"
                />
              </div>
            </div>

            <button
              onClick={handleProfileSave}
              disabled={profileSaving}
              className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
            >
              {profileSaved ? <><Check size={14} /> Saved</> : profileSaving ? <><div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> Saving...</> : <><Save size={14} /> Save Changes</>}
            </button>
          </div>

          {/* Change Password */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">Change Password</h2>
              <button
                onClick={() => setChangingPassword(!changingPassword)}
                className="text-sm text-violet-400 hover:text-violet-300 transition-colors"
              >
                {changingPassword ? 'Cancel' : 'Change Password'}
              </button>
            </div>
            {changingPassword && (
              <div className="space-y-4 animate-fade-in">
                {user?.isGuest && (
                  <div className="flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-2 rounded-lg">
                    <AlertCircle size={12} /> Guest accounts cannot change passwords. Sign up for a full account first.
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-zinc-400 mb-1.5">Current Password</label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none"
                    placeholder="Enter current password"
                    disabled={user?.isGuest}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-zinc-400 mb-1.5">New Password</label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none"
                      placeholder="Min 8 characters"
                      disabled={user?.isGuest}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-zinc-400 mb-1.5">Confirm Password</label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none"
                      placeholder="Re-enter password"
                      disabled={user?.isGuest}
                    />
                  </div>
                </div>
                <button
                  onClick={handlePasswordChange}
                  disabled={passwordSaving || user?.isGuest || !currentPassword || !newPassword}
                  className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {passwordSaving ? <><div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> Updating...</> : <><Save size={14} /> Update Password</>}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* -- API KEYS -- */}
      {activeTab === 'apikeys' && (
        <div className="space-y-6 animate-fade-in-up">
          {/* Info */}
          <div className="bg-violet-500/5 border border-violet-500/10 rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-violet-300 mb-1.5">About API Keys</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Stryda uses your own API keys to run AI agent workflows. Your keys are encrypted at rest and never shared.
              Each key is used only when a workflow node calls the respective provider.
            </p>
          </div>

          {/* Anthropic */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-orange-500/10 border border-orange-500/20 rounded-xl flex items-center justify-center">
                <span className="text-lg font-bold text-orange-400">A</span>
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Anthropic API Key</h2>
                <p className="text-xs text-zinc-500">Powers Claude models (Opus, Sonnet, Haiku)</p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="relative">
                <input
                  type={showAnthropic ? 'text' : 'password'}
                  value={anthropicKey}
                  onChange={(e) => setAnthropicKey(e.target.value)}
                  placeholder="sk-ant-api03-..."
                  className="w-full px-4 py-3 bg-zinc-800/50 border border-white/10 rounded-xl text-white font-mono text-sm focus:ring-2 focus:ring-violet-500 outline-none pr-12 transition-all"
                />
                <button
                  onClick={() => setShowAnthropic(!showAnthropic)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  {showAnthropic ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {anthropicKey && !showAnthropic && (
                <p className="text-xs text-zinc-500 font-mono">{maskKey(anthropicKey)}</p>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleKeySave('anthropic')}
                  disabled={!anthropicKey}
                  className={clsx(
                    'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all',
                    anthropicKey
                      ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:shadow-lg hover:shadow-violet-600/25'
                      : 'bg-zinc-800 text-zinc-600 cursor-not-allowed',
                  )}
                >
                  {anthropicSaved ? <><Check size={14} /> Saved</> : <><Save size={14} /> Save Key</>}
                </button>
                <button
                  onClick={() => handleKeyTest('anthropic')}
                  disabled={!anthropicKey || anthropicTesting}
                  className={clsx(
                    'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition-all',
                    anthropicKey
                      ? 'bg-zinc-800/50 text-zinc-300 border-white/10 hover:bg-zinc-700/50'
                      : 'bg-zinc-800/30 text-zinc-600 border-zinc-800 cursor-not-allowed',
                  )}
                >
                  {anthropicTesting ? (
                    <><div className="w-3 h-3 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" /> Testing...</>
                  ) : (
                    <><TestTube size={14} /> Test Connection</>
                  )}
                </button>
              </div>
              <a
                href="https://console.anthropic.com/settings/keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300 transition-colors"
              >
                Get your Anthropic API key <ExternalLink size={10} />
              </a>
            </div>
          </div>

          {/* OpenAI */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-center">
                <span className="text-lg font-bold text-emerald-400">O</span>
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">OpenAI API Key</h2>
                <p className="text-xs text-zinc-500">Powers GPT-4o, GPT-4, GPT-3.5 models</p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="relative">
                <input
                  type={showOpenai ? 'text' : 'password'}
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  placeholder="sk-proj-..."
                  className="w-full px-4 py-3 bg-zinc-800/50 border border-white/10 rounded-xl text-white font-mono text-sm focus:ring-2 focus:ring-violet-500 outline-none pr-12 transition-all"
                />
                <button
                  onClick={() => setShowOpenai(!showOpenai)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  {showOpenai ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {openaiKey && !showOpenai && (
                <p className="text-xs text-zinc-500 font-mono">{maskKey(openaiKey)}</p>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleKeySave('openai')}
                  disabled={!openaiKey}
                  className={clsx(
                    'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all',
                    openaiKey
                      ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:shadow-lg hover:shadow-violet-600/25'
                      : 'bg-zinc-800 text-zinc-600 cursor-not-allowed',
                  )}
                >
                  {openaiSaved ? <><Check size={14} /> Saved</> : <><Save size={14} /> Save Key</>}
                </button>
                <button
                  onClick={() => handleKeyTest('openai')}
                  disabled={!openaiKey || openaiTesting}
                  className={clsx(
                    'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition-all',
                    openaiKey
                      ? 'bg-zinc-800/50 text-zinc-300 border-white/10 hover:bg-zinc-700/50'
                      : 'bg-zinc-800/30 text-zinc-600 border-zinc-800 cursor-not-allowed',
                  )}
                >
                  {openaiTesting ? (
                    <><div className="w-3 h-3 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" /> Testing...</>
                  ) : (
                    <><TestTube size={14} /> Test Connection</>
                  )}
                </button>
              </div>
              <a
                href="https://platform.openai.com/api-keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300 transition-colors"
              >
                Get your OpenAI API key <ExternalLink size={10} />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* -- TEAM -- */}
      {activeTab === 'team' && (
        <div className="space-y-6 animate-fade-in-up">
          {/* Invite */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Invite Team Member</h2>
            <div className="flex gap-3">
              <div className="flex-1 relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="w-full pl-10 pr-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none text-sm transition-all"
                />
              </div>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                className="px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white text-sm focus:ring-2 focus:ring-violet-500 outline-none appearance-none cursor-pointer"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
              <button
                onClick={handleInvite}
                disabled={!inviteEmail}
                className={clsx(
                  'flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all',
                  inviteEmail
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:shadow-lg hover:shadow-violet-600/25'
                    : 'bg-zinc-800 text-zinc-600 cursor-not-allowed',
                )}
              >
                {inviteSent ? <><Check size={14} /> Sent</> : <><Plus size={14} /> Invite</>}
              </button>
            </div>
          </div>

          {/* Members list */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h2 className="font-semibold text-white text-sm">Team Members ({teamMembers.length})</h2>
            </div>
            <div className="divide-y divide-white/5">
              {teamMembers.map((member) => {
                const RoleIcon = roleIcon[member.role];
                return (
                  <div key={member.id} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600/30 to-indigo-600/30 border border-white/5 flex items-center justify-center text-sm font-bold text-violet-300">
                        {member.name[0].toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-zinc-200">{member.name}</p>
                        <p className="text-xs text-zinc-600">{member.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={clsx('inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full border', roleBadge[member.role])}>
                        <RoleIcon size={10} />
                        {member.role.charAt(0).toUpperCase() + member.role.slice(1)}
                      </span>
                      <span className="text-[10px] text-zinc-600">Joined {member.joinedAt}</span>
                      {member.role !== 'owner' && (
                        <button
                          onClick={() => handleRemoveMember(member.id)}
                          className="p-1.5 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* -- BILLING -- */}
      {activeTab === 'billing' && (
        <div className="space-y-6 animate-fade-in-up">
          {/* Current Plan */}
          <div className="bg-zinc-900/50 border border-violet-500/20 rounded-2xl p-6 relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-violet-500/5 to-indigo-500/5" />
            <div className="relative">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-xs text-zinc-500 uppercase tracking-wider font-medium mb-1">Current Plan</p>
                  <h2 className="text-2xl font-bold text-white">Pro</h2>
                </div>
                <span className="text-3xl font-bold text-white">
                  $49<span className="text-sm text-zinc-500 font-normal">/mo</span>
                </span>
              </div>
              <div className="flex items-center gap-4 text-xs text-zinc-400">
                <span>5 team members</span>
                <span className="text-zinc-700">|</span>
                <span>Unlimited workflows</span>
                <span className="text-zinc-700">|</span>
                <span>$100 budget cap</span>
                <span className="text-zinc-700">|</span>
                <span>Priority support</span>
              </div>
            </div>
          </div>

          {/* Usage */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <h2 className="text-lg font-semibold text-white mb-5">Current Usage</h2>
            <div className="space-y-5">
              {[
                { label: 'Workflows', used: 12, limit: 'Unlimited', pct: 0 },
                { label: 'Team Members', used: teamMembers.length, limit: 5, pct: (teamMembers.length / 5) * 100 },
                { label: 'API Calls (this month)', used: 2847, limit: 10000, pct: 28.47 },
                { label: 'Storage', used: 1.2, limit: 5, pct: 24, unit: 'GB' },
              ].map((item) => (
                <div key={item.label}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm text-zinc-400">{item.label}</span>
                    <span className="text-sm font-mono text-zinc-300">
                      {item.used}{item.unit ? ` ${item.unit}` : ''} / {typeof item.limit === 'number' ? `${item.limit}${item.unit ? ` ${item.unit}` : ''}` : item.limit}
                    </span>
                  </div>
                  {item.pct > 0 && (
                    <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-700',
                          item.pct > 80 ? 'bg-gradient-to-r from-amber-500 to-orange-500' : 'bg-gradient-to-r from-violet-500 to-indigo-500',
                        )}
                        style={{ width: `${Math.min(item.pct, 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Upgrade CTA */}
          <div className="bg-gradient-to-r from-violet-600/10 via-indigo-600/10 to-purple-600/10 border border-violet-500/20 rounded-2xl p-6">
            <h3 className="text-lg font-semibold text-white mb-2">Need more?</h3>
            <p className="text-sm text-zinc-400 mb-4">
              Upgrade to the Enterprise plan for unlimited team members, higher budget caps, SSO, audit logs, and dedicated support.
            </p>
            <a
              href="mailto:sales@stryda.ai?subject=Enterprise%20Plan%20Inquiry"
              className="inline-flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-6 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all"
            >
              <Mail size={14} /> Contact Sales
            </a>
          </div>
        </div>
      )}

      {/* -- DANGER ZONE -- */}
      {activeTab === 'danger' && (
        <div className="space-y-6 animate-fade-in-up">
          {/* Export Data */}
          <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">Export Your Data</h2>
                <p className="text-sm text-zinc-500 mt-1">Download all your workflows, run history, and settings as a JSON file.</p>
              </div>
              <button
                onClick={handleExportData}
                disabled={exportingData}
                className="flex items-center gap-2 px-5 py-2.5 bg-zinc-800/50 text-zinc-300 border border-white/10 rounded-xl text-sm font-medium hover:bg-zinc-700/50 transition-all disabled:opacity-50"
              >
                {exportingData ? (
                  <><div className="w-3 h-3 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" /> Preparing...</>
                ) : (
                  <><Download size={14} /> Export Data</>
                )}
              </button>
            </div>
          </div>

          {/* Delete Account */}
          <div className="bg-red-500/5 border border-red-500/20 rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-500/10 rounded-xl flex items-center justify-center">
                <Trash2 size={18} className="text-red-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-red-400">Delete Account</h2>
                <p className="text-sm text-zinc-500">Permanently delete your account and all associated data. This action cannot be undone.</p>
              </div>
            </div>
            <div className="bg-black/20 rounded-xl p-4 mb-4">
              <p className="text-xs text-zinc-400 mb-2">
                Type <span className="font-mono text-red-400 font-semibold">delete my account</span> to confirm:
              </p>
              <input
                type="text"
                value={confirmDelete}
                onChange={(e) => setConfirmDelete(e.target.value)}
                placeholder="delete my account"
                className="w-full px-4 py-2.5 bg-zinc-900/50 border border-red-500/20 rounded-xl text-white font-mono text-sm focus:ring-2 focus:ring-red-500 outline-none"
              />
            </div>
            <button
              onClick={handleDeleteAccount}
              disabled={confirmDelete !== 'delete my account' || deletingAccount}
              className={clsx(
                'flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all',
                confirmDelete === 'delete my account'
                  ? 'bg-red-600 text-white hover:bg-red-500'
                  : 'bg-zinc-800 text-zinc-600 cursor-not-allowed',
              )}
            >
              {deletingAccount ? (
                <><div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> Deleting...</>
              ) : (
                <><Trash2 size={14} /> Permanently Delete Account</>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
