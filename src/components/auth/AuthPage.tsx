import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { ArrowLeft, Play, Mail, ArrowRight, GitBranch, Shield, DollarSign, Database } from 'lucide-react';
import { LogoIcon } from '../common/Logo';

export default function AuthPage() {
  // Default to register if coming from landing CTA
  const [mode, setMode] = useState<'choice' | 'login' | 'register'>('choice');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const { loginWithGoogle, loginWithEmail, registerWithEmail, guestLogin, loading, error, clearError } = useAuthStore();

  const handleGoogle = async () => { await loginWithGoogle(); };
  const handleGuest = async () => { await guestLogin(); };
  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'login') await loginWithEmail(email, password);
    else await registerWithEmail(email, password, name);
  };

  const features = [
    { icon: GitBranch, label: 'Visual workflow builder', color: '#a1a1aa' },
    { icon: Shield, label: 'Human-in-the-loop gates', color: '#a1a1aa' },
    { icon: DollarSign, label: 'Real-time cost control', color: '#a1a1aa' },
    { icon: Database, label: 'Persistent agent memory', color: '#a1a1aa' },
  ];

  return (
    <div className="auth-root min-h-screen flex relative overflow-hidden">
      <style>{`
        .auth-root {
          background: #060609;
          color: #e4e4e7;
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
        }
        .auth-root ::selection { background: rgba(255,255,255,0.4); color: white; }

        .auth-aurora {
          position: absolute; inset: 0; pointer-events: none;
          background:
            radial-gradient(ellipse 70% 80% at 15% 50%, rgba(255,255,255,0.2) 0%, transparent 60%),
            radial-gradient(ellipse 50% 60% at 85% 20%, rgba(6,182,212,0.1) 0%, transparent 60%),
            radial-gradient(ellipse 40% 50% at 50% 90%, rgba(168,85,247,0.08) 0%, transparent 60%);
        }

        .auth-grain {
          position: absolute; inset: 0; pointer-events: none; z-index: 0;
          opacity: 0.03;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }

        .auth-input {
          width: 100%;
          padding: 12px 16px;
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 12px;
          color: white;
          font-size: 14px;
          outline: none;
          transition: border-color 0.2s, box-shadow 0.2s;
          font-family: inherit;
        }
        .auth-input::placeholder { color: rgba(255,255,255,0.2); }
        .auth-input:focus {
          border-color: rgba(255,255,255,0.5);
          box-shadow: 0 0 0 3px rgba(255,255,255,0.1);
        }

        .left-panel-grid {
          position: absolute; inset: 0; pointer-events: none;
          background-image:
            linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px);
          background-size: 40px 40px;
          mask-image: radial-gradient(ellipse 80% 70% at 50% 50%, black, transparent);
        }

        @keyframes authFadeUp {
          from { opacity: 0; transform: translateY(24px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .auth-panel { animation: authFadeUp 0.6s cubic-bezier(0.16,1,0.3,1) both; }

        .feature-row {
          display: flex; align-items: center; gap: 12px;
          padding: 10px 0;
          border-bottom: 1px solid rgba(255,255,255,0.04);
          animation: authFadeUp 0.6s cubic-bezier(0.16,1,0.3,1) both;
        }
        .feature-row:last-child { border-bottom: none; }
      `}</style>

      <div className="auth-aurora" />
      <div className="auth-grain" />

      {/* ── Left panel — shown on desktop ── */}
      <div className="hidden lg:flex flex-col justify-between w-1/2 p-14 relative z-10">
        <div className="left-panel-grid" />

        {/* Logo */}
        <Link to="/" className="flex items-center gap-3">
          <LogoIcon size={30} />
          <span className="text-lg font-semibold text-white tracking-tight">Stryda</span>
        </Link>

        {/* Center content */}
        <div>
          <p className="text-[11px] text-zinc-400 uppercase tracking-[0.2em] font-medium mb-6">AI Workflow Platform</p>
          <h2 className="font-bold text-white leading-[1.1] mb-8" style={{ fontSize: 'clamp(2rem, 3vw, 3.2rem)', fontFamily: 'Georgia, serif', fontStyle: 'italic' }}>
            Build AI workflows<br />your team actually<br />trusts.
          </h2>
          <div>
            {features.map((f, i) => (
              <div key={f.label} className="feature-row" style={{ animationDelay: `${i * 80}ms` }}>
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: `${f.color}15`, border: `1px solid ${f.color}25` }}
                >
                  <f.icon size={14} style={{ color: f.color }} />
                </div>
                <span className="text-sm text-zinc-400" style={{ fontWeight: 300 }}>{f.label}</span>
                <div className="ml-auto w-4 h-4 rounded-full flex items-center justify-center" style={{ background: '#a1a1aa15' }}>
                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom tag */}
        <div>
          <p className="text-[11px] text-zinc-700 mb-1">From $29/month</p>
          <p className="text-[11px] text-zinc-700">No credit card required to start</p>
        </div>
      </div>

      {/* ── Right panel — auth card ── */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 relative z-10">
        <div className="w-full max-w-md auth-panel">
          {/* Mobile logo */}
          <div className="lg:hidden mb-8 flex items-center gap-3">
            <LogoIcon size={28} />
            <span className="text-lg font-semibold text-white tracking-tight">Stryda</span>
          </div>

          <Link to="/" className="inline-flex items-center gap-2 text-xs text-zinc-600 hover:text-zinc-300 transition-colors mb-8">
            <ArrowLeft size={12} /> Back to home
          </Link>

          <div
            className="rounded-2xl p-8"
            style={{
              background: 'rgba(255,255,255,0.025)',
              border: '1px solid rgba(255,255,255,0.07)',
              backdropFilter: 'blur(24px)',
            }}
          >
            {mode === 'choice' ? (
              <>
                <h1 className="text-2xl font-bold text-white mb-1">Get started</h1>
                <p className="text-sm text-zinc-600 mb-8">Choose how you want to sign in</p>

                {error && (
                  <div className="bg-zinc-500/10 border border-zinc-500/20 text-zinc-400 px-4 py-3 rounded-xl mb-5 text-sm flex items-start justify-between gap-3">
                    <span>{error}</span>
                    <button onClick={clearError} className="text-xs text-zinc-500/60 hover:text-zinc-400 underline shrink-0">dismiss</button>
                  </div>
                )}

                {/* Demo — most prominent */}
                <button
                  onClick={handleGuest}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl font-semibold text-white mb-3 transition-all duration-300 disabled:opacity-50"
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    boxShadow: '0 0 0 1px rgba(255,255,255,0.3), 0 8px 32px rgba(255,255,255,0.2)',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.boxShadow = '0 0 0 1px rgba(255,255,255,0.5), 0 12px 40px rgba(255,255,255,0.35)')}
                  onMouseLeave={e => (e.currentTarget.style.boxShadow = '0 0 0 1px rgba(255,255,255,0.3), 0 8px 32px rgba(255,255,255,0.2)')}
                >
                  <Play size={14} fill="white" />
                  {loading ? 'Setting up demo…' : 'Try Demo — no signup needed'}
                </button>

                {/* Google */}
                <button
                  onClick={handleGoogle}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-3 bg-white text-black py-3.5 rounded-xl font-semibold hover:bg-zinc-100 transition-all duration-300 disabled:opacity-50 mb-5"
                >
                  <svg width="16" height="16" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                  </svg>
                  Continue with Google
                </button>

                {/* Divider */}
                <div className="flex items-center gap-3 mb-5">
                  <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.07)' }} />
                  <span className="text-xs text-zinc-700">or use email</span>
                  <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.07)' }} />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => { clearError(); setMode('login'); }}
                    className="flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium text-zinc-400 hover:text-white transition-all duration-200"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
                  >
                    <Mail size={13} /> Sign in
                  </button>
                  <button
                    onClick={() => { clearError(); setMode('register'); }}
                    className="flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium text-zinc-400 hover:text-white transition-all duration-200"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
                  >
                    <ArrowRight size={13} /> Sign up
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  onClick={() => { clearError(); setMode('choice'); }}
                  className="flex items-center gap-1.5 text-xs text-zinc-600 hover:text-zinc-300 transition-colors mb-6"
                >
                  <ArrowLeft size={11} /> Back
                </button>

                <h1 className="text-2xl font-bold text-white mb-1">
                  {mode === 'login' ? 'Welcome back' : 'Create account'}
                </h1>
                <p className="text-sm text-zinc-600 mb-7">
                  {mode === 'login' ? 'Sign in to your workspace' : 'Start building AI workflows'}
                </p>

                {error && (
                  <div className="bg-zinc-500/10 border border-zinc-500/20 text-zinc-400 px-4 py-3 rounded-xl mb-5 text-sm">{error}</div>
                )}

                <form onSubmit={handleEmailSubmit} className="space-y-3">
                  {mode === 'register' && (
                    <input
                      type="text" value={name} onChange={(e) => setName(e.target.value)}
                      className="auth-input" placeholder="Your name"
                    />
                  )}
                  <input
                    type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    className="auth-input" placeholder="you@company.com" required
                  />
                  <input
                    type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                    className="auth-input" placeholder="Password (min 6 chars)" required minLength={6}
                  />
                  <button
                    type="submit" disabled={loading}
                    className="w-full py-3.5 rounded-xl font-semibold text-white transition-all duration-300 disabled:opacity-50 mt-1"
                    style={{
                      background: 'rgba(255,255,255,0.06)',
                      boxShadow: '0 0 0 1px rgba(255,255,255,0.3), 0 8px 32px rgba(255,255,255,0.2)',
                    }}
                  >
                    {loading ? 'Loading…' : mode === 'login' ? 'Sign In' : 'Create Account'}
                  </button>
                </form>

                <p className="text-center text-xs text-zinc-700 mt-5">
                  {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                  <button
                    onClick={() => { clearError(); setMode(mode === 'login' ? 'register' : 'login'); }}
                    className="text-zinc-400 hover:text-zinc-300 transition-colors"
                  >
                    {mode === 'login' ? 'Sign up' : 'Sign in'}
                  </button>
                </p>
              </>
            )}
          </div>

          <p className="text-center text-[11px] text-zinc-800 mt-6">
            By continuing you agree to our{' '}
            <Link to="/" className="text-zinc-600 hover:text-zinc-400 transition-colors">Terms</Link>
            {' '}and{' '}
            <Link to="/" className="text-zinc-600 hover:text-zinc-400 transition-colors">Privacy Policy</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
