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
    <div className="auth-root landing-root min-h-screen flex relative overflow-hidden">
      <style>{`
        .auth-root {
          background: var(--lp-bg);
          color: var(--lp-heading);
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
        }
        .auth-root ::selection { background: var(--lp-selection-bg); color: var(--lp-selection-color); }

        .auth-aurora {
          position: absolute; inset: 0; pointer-events: none;
          opacity: var(--lp-aurora-opacity);
          background:
            radial-gradient(ellipse 70% 80% at 15% 50%, rgba(128,128,128,0.5) 0%, transparent 60%),
            radial-gradient(ellipse 50% 60% at 85% 20%, rgba(6,182,212,0.25) 0%, transparent 60%),
            radial-gradient(ellipse 40% 50% at 50% 90%, rgba(168,85,247,0.2) 0%, transparent 60%);
        }

        .auth-grain {
          position: absolute; inset: 0; pointer-events: none; z-index: 0;
          opacity: 0.03;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }

        .auth-input {
          width: 100%;
          padding: 12px 16px;
          background: var(--lp-input-bg);
          border: 1px solid var(--lp-input-border);
          border-radius: 12px;
          color: var(--lp-heading);
          font-size: 14px;
          outline: none;
          transition: border-color 0.2s, box-shadow 0.2s;
          font-family: inherit;
        }
        .auth-input::placeholder { color: var(--lp-input-placeholder); }
        .auth-input:focus {
          border-color: var(--lp-input-focus-border);
          box-shadow: 0 0 0 3px var(--lp-input-focus-ring);
        }

        .left-panel-grid {
          position: absolute; inset: 0; pointer-events: none;
          background-image:
            linear-gradient(var(--lp-border) 1px, transparent 1px),
            linear-gradient(90deg, var(--lp-border) 1px, transparent 1px);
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
          border-bottom: 1px solid var(--lp-border);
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
          <span className="text-lg font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
        </Link>

        {/* Center content */}
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] font-medium mb-6" style={{ color: 'var(--lp-text)' }}>AI Workflow Platform</p>
          <h2 className="font-bold leading-[1.1] mb-8" style={{ fontSize: 'clamp(2rem, 3vw, 3.2rem)', fontFamily: 'Georgia, serif', fontStyle: 'italic', color: 'var(--lp-heading)' }}>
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
                <span className="text-sm" style={{ fontWeight: 300, color: 'var(--lp-text)' }}>{f.label}</span>
                <div className="ml-auto w-4 h-4 rounded-full flex items-center justify-center" style={{ background: 'var(--lp-border)' }}>
                  <div className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--lp-text)' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom tag */}
        <div>
          <p className="text-[11px] mb-1" style={{ color: 'var(--lp-subtle)' }}>From $29/month</p>
          <p className="text-[11px]" style={{ color: 'var(--lp-subtle)' }}>No credit card required to start</p>
        </div>
      </div>

      {/* ── Right panel — auth card ── */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 relative z-10">
        <div className="w-full max-w-md auth-panel">
          {/* Mobile logo */}
          <div className="lg:hidden mb-8 flex items-center gap-3">
            <LogoIcon size={28} />
            <span className="text-lg font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
          </div>

          <Link to="/" className="inline-flex items-center gap-2 text-xs transition-colors mb-8" style={{ color: 'var(--lp-subtle)' }}>
            <ArrowLeft size={12} /> Back to home
          </Link>

          <div
            className="rounded-2xl p-8"
            style={{
              background: 'var(--lp-card-bg)',
              border: '1px solid var(--lp-card-border)',
              backdropFilter: 'blur(24px)',
            }}
          >
            {mode === 'choice' ? (
              <>
                <h1 className="text-2xl font-bold mb-1" style={{ color: 'var(--lp-heading)' }}>Get started</h1>
                <p className="text-sm mb-8" style={{ color: 'var(--lp-subtle)' }}>Choose how you want to sign in</p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm flex items-start justify-between gap-3" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>
                    <span>{error}</span>
                    <button onClick={clearError} className="text-xs underline shrink-0" style={{ color: 'var(--lp-subtle)' }}>dismiss</button>
                  </div>
                )}

                {/* Demo — most prominent */}
                <button
                  onClick={handleGuest}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl font-semibold mb-3 transition-all duration-300 disabled:opacity-50"
                  style={{
                    background: 'var(--lp-btn-primary-bg)',
                    color: 'var(--lp-btn-primary-text)',
                  }}
                >
                  <Play size={14} fill="currentColor" />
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
                  <div className="flex-1 h-px" style={{ background: 'var(--lp-border)' }} />
                  <span className="text-xs" style={{ color: 'var(--lp-subtle)' }}>or use email</span>
                  <div className="flex-1 h-px" style={{ background: 'var(--lp-border)' }} />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => { clearError(); setMode('login'); }}
                    className="flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium transition-all duration-200"
                    style={{ background: 'var(--lp-input-bg)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}
                  >
                    <Mail size={13} /> Sign in
                  </button>
                  <button
                    onClick={() => { clearError(); setMode('register'); }}
                    className="flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium transition-all duration-200"
                    style={{ background: 'var(--lp-input-bg)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}
                  >
                    <ArrowRight size={13} /> Sign up
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  onClick={() => { clearError(); setMode('choice'); }}
                  className="flex items-center gap-1.5 text-xs transition-colors mb-6"
                  style={{ color: 'var(--lp-subtle)' }}
                >
                  <ArrowLeft size={11} /> Back
                </button>

                <h1 className="text-2xl font-bold mb-1" style={{ color: 'var(--lp-heading)' }}>
                  {mode === 'login' ? 'Welcome back' : 'Create account'}
                </h1>
                <p className="text-sm mb-7" style={{ color: 'var(--lp-subtle)' }}>
                  {mode === 'login' ? 'Sign in to your workspace' : 'Start building AI workflows'}
                </p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>{error}</div>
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
                    className="w-full py-3.5 rounded-xl font-semibold transition-all duration-300 disabled:opacity-50 mt-1"
                    style={{
                      background: 'var(--lp-btn-primary-bg)',
                      color: 'var(--lp-btn-primary-text)',
                    }}
                  >
                    {loading ? 'Loading…' : mode === 'login' ? 'Sign In' : 'Create Account'}
                  </button>
                </form>

                <p className="text-center text-xs mt-5" style={{ color: 'var(--lp-subtle)' }}>
                  {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                  <button
                    onClick={() => { clearError(); setMode(mode === 'login' ? 'register' : 'login'); }}
                    className="transition-colors"
                    style={{ color: 'var(--lp-text)' }}
                  >
                    {mode === 'login' ? 'Sign up' : 'Sign in'}
                  </button>
                </p>
              </>
            )}
          </div>

          <p className="text-center text-[11px] mt-6" style={{ color: 'var(--lp-subtle)' }}>
            By continuing you agree to our{' '}
            <Link to="/" className="transition-colors" style={{ color: 'var(--lp-text)' }}>Terms</Link>
            {' '}and{' '}
            <Link to="/" className="transition-colors" style={{ color: 'var(--lp-text)' }}>Privacy Policy</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
