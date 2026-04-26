import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { ArrowLeft, ArrowRight, Mail, GitBranch, Shield, DollarSign, Database, Sparkles } from 'lucide-react';
import { LogoIcon } from '../common/Logo';

interface AuthPageProps {
  // 'signin' = /login (Google sign-in only); 'signup' = /signup (Google sign-up only).
  // When unset, preserves the legacy combined page used by older links.
  variant?: 'signin' | 'signup';
}

export default function AuthPage({ variant }: AuthPageProps = {}) {
  const isGoogleOnly = variant === 'signin' || variant === 'signup';
  const isSignup = variant === 'signup';
  useEffect(() => {
    const title = isSignup ? 'Sign Up - Stryda' : 'Sign In - Stryda';
    document.title = title;
    return () => { document.title = 'Stryda'; };
  }, [isSignup]);
  const initialMode: 'choice' | 'login' | 'register' | 'forgot' =
    variant === 'signin' ? 'login' : variant === 'signup' ? 'register' : 'choice';
  const [mode, setMode] = useState<'choice' | 'login' | 'register' | 'forgot'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const { loginWithGoogle, loginWithEmail, registerWithEmail, resetPassword, loading, error, clearError, resetSent } = useAuthStore();

  const switchMode = (newMode: typeof mode) => {
    clearError();
    // Preserve email across login ↔ forgot ↔ register so users don't retype.
    // Only clear password/name, which shouldn't carry between modes.
    setPassword('');
    setName('');
    setMode(newMode);
  };

  const handleGoogle = async () => { await loginWithGoogle(); };
  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (mode === 'login') await loginWithEmail(trimmedEmail, password);
    else await registerWithEmail(trimmedEmail, password, name.trim());
  };

  const features = [
    { icon: Shield, label: 'Runtime policy enforcement', color: '#8b5cf6' },
    { icon: GitBranch, label: 'Mid-execution approval gates', color: '#6366f1' },
    { icon: DollarSign, label: 'AI cost governance', color: '#a78bfa' },
    { icon: Database, label: 'Compliance automation', color: '#8b5cf6' },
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

        /* Enhanced aurora with animation */
        .auth-aurora {
          position: absolute; inset: 0; pointer-events: none;
          opacity: var(--lp-aurora-opacity);
          background:
            radial-gradient(ellipse 60% 70% at 10% 40%, rgba(139,92,246,0.4) 0%, transparent 60%),
            radial-gradient(ellipse 50% 60% at 85% 20%, rgba(99,102,241,0.25) 0%, transparent 60%),
            radial-gradient(ellipse 40% 50% at 60% 90%, rgba(167,139,250,0.2) 0%, transparent 60%),
            radial-gradient(ellipse 30% 40% at 40% 10%, rgba(139,92,246,0.15) 0%, transparent 50%);
          animation: auth-aurora-drift 14s ease-in-out infinite alternate;
        }
        @keyframes auth-aurora-drift {
          0% { transform: scale(1) translate(0,0); }
          50% { transform: scale(1.04) translate(-1%,1%); }
          100% { transform: scale(1) translate(1%,-1%); }
        }

        /* Decorative node pattern */
        .auth-nodes {
          position: absolute; inset: 0; pointer-events: none; z-index: 0;
          opacity: 0.04;
          background-image:
            radial-gradient(circle 2px at 20% 30%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 40% 60%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 60% 20%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 80% 50%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 30% 80%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 70% 75%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 50% 45%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 15% 65%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 85% 35%, var(--lp-heading) 1px, transparent 1px),
            radial-gradient(circle 2px at 45% 15%, var(--lp-heading) 1px, transparent 1px);
        }

        .auth-grain {
          position: absolute; inset: 0; pointer-events: none; z-index: 0;
          opacity: 0.03;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }

        /* Frosted glass auth card */
        .auth-card {
          border-radius: 20px;
          padding: 2.5rem;
          background: color-mix(in srgb, var(--lp-card-bg) 85%, transparent);
          border: 1px solid var(--lp-card-border);
          backdrop-filter: blur(24px);
          -webkit-backdrop-filter: blur(24px);
          box-shadow:
            0 24px 48px rgba(0,0,0,0.06),
            0 0 0 1px rgba(255,255,255,0.05) inset;
          transition: box-shadow 0.4s;
        }
        .auth-card:hover {
          box-shadow:
            0 28px 56px rgba(0,0,0,0.08),
            0 0 0 1px rgba(255,255,255,0.05) inset;
        }

        /* Form labels */
        .auth-label {
          display: block;
          font-size: 12px;
          font-weight: 500;
          color: var(--lp-text);
          margin-bottom: 6px;
          letter-spacing: 0.02em;
        }

        /* Enhanced input styling */
        .auth-input {
          width: 100%;
          padding: 12px 16px;
          background: var(--lp-input-bg);
          border: 1px solid var(--lp-input-border);
          border-radius: 12px;
          color: var(--lp-heading);
          font-size: 14px;
          outline: none;
          transition: border-color 0.3s, box-shadow 0.3s, background 0.3s;
          font-family: inherit;
        }
        .auth-input::placeholder { color: var(--lp-input-placeholder); }
        .auth-input:focus {
          border-color: #8b5cf6;
          box-shadow: 0 0 0 3px rgba(139,92,246,0.12), 0 2px 8px rgba(139,92,246,0.08);
          background: var(--lp-card-bg);
        }
        .auth-input:hover:not(:focus) {
          border-color: color-mix(in srgb, var(--lp-input-border) 60%, var(--lp-heading));
        }

        /* Primary button — gradient with glow */
        .auth-btn-primary {
          width: 100%;
          display: flex; align-items: center; justify-content: center; gap: 10px;
          padding: 13px 24px;
          background: linear-gradient(135deg, #8b5cf6, #6366f1);
          color: #fff;
          font-weight: 600; font-size: 14px;
          border-radius: 12px;
          border: none; cursor: pointer;
          transition: all 0.3s;
          box-shadow: 0 4px 16px rgba(139,92,246,0.25);
          font-family: inherit;
        }
        .auth-btn-primary:hover {
          box-shadow: 0 8px 24px rgba(139,92,246,0.4);
          transform: translateY(-1px);
        }
        .auth-btn-primary:active { transform: translateY(0); }
        .auth-btn-primary:disabled {
          opacity: 0.5; cursor: not-allowed;
          box-shadow: none; transform: none;
        }

        /* Google button — polished */
        .auth-btn-google {
          width: 100%;
          display: flex; align-items: center; justify-content: center; gap: 12px;
          padding: 13px 24px;
          background: var(--lp-card-bg);
          border: 1px solid var(--lp-border);
          color: var(--lp-heading);
          font-weight: 600; font-size: 14px;
          border-radius: 12px;
          cursor: pointer;
          transition: all 0.3s;
          font-family: inherit;
        }
        .auth-btn-google:hover {
          border-color: color-mix(in srgb, var(--lp-border) 40%, var(--lp-heading));
          box-shadow: 0 4px 12px rgba(0,0,0,0.06);
          transform: translateY(-1px);
        }
        .auth-btn-google:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

        /* Secondary buttons */
        .auth-btn-secondary {
          display: flex; align-items: center; justify-content: center; gap: 8px;
          padding: 12px 16px;
          background: var(--lp-input-bg);
          border: 1px solid var(--lp-card-border);
          color: var(--lp-text);
          font-weight: 500; font-size: 13px;
          border-radius: 12px;
          cursor: pointer;
          transition: all 0.3s;
          font-family: inherit;
        }
        .auth-btn-secondary:hover {
          border-color: var(--lp-text);
          background: color-mix(in srgb, var(--lp-input-bg) 80%, var(--lp-heading));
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
          padding: 12px 0;
          border-bottom: 1px solid var(--lp-border);
          animation: authFadeUp 0.6s cubic-bezier(0.16,1,0.3,1) both;
          transition: padding-left 0.3s;
        }
        .feature-row:last-child { border-bottom: none; }
        .feature-row:hover { padding-left: 4px; }

        .feature-icon-wrap {
          width: 36px; height: 36px; border-radius: 12px;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
          transition: box-shadow 0.3s;
        }
        .feature-row:hover .feature-icon-wrap {
          box-shadow: 0 4px 12px rgba(139,92,246,0.15);
        }

        /* Tagline above card */
        .auth-tagline {
          text-align: center; margin-bottom: 2rem;
        }
        .auth-tagline-icon {
          display: inline-flex; align-items: center; justify-content: center;
          width: 48px; height: 48px; border-radius: 16px;
          background: linear-gradient(135deg, rgba(139,92,246,0.12), rgba(99,102,241,0.08));
          border: 1px solid rgba(139,92,246,0.15);
          margin-bottom: 12px;
        }
      `}</style>

      <div className="auth-aurora" />
      <div className="auth-nodes" />
      <div className="auth-grain" />

      {/* Left panel -- desktop */}
      <div className="hidden lg:flex flex-col justify-between w-1/2 p-14 relative z-10">
        <div className="left-panel-grid" />

        {/* Logo — hard nav to marketing home (see "Back to home" comment above). */}
        <a href="/" className="flex items-center gap-3">
          <LogoIcon size={30} />
          <span className="text-lg font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
        </a>

        {/* Center content */}
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] font-medium mb-6" style={{ color: '#8b5cf6' }}>AI Governance Platform</p>
          <h2 className="font-bold leading-[1.1] mb-8" style={{ fontSize: 'clamp(2rem, 3vw, 3.2rem)', fontFamily: 'Georgia, serif', fontStyle: 'italic', color: 'var(--lp-heading)' }}>
            Govern your AI<br />before it<br />governs you.
          </h2>
          <div>
            {features.map((f, i) => (
              <div key={f.label} className="feature-row" style={{ animationDelay: `${i * 80}ms` }}>
                <div
                  className="feature-icon-wrap"
                  style={{ background: `${f.color}12`, border: `1px solid ${f.color}22` }}
                >
                  <f.icon size={15} style={{ color: f.color }} />
                </div>
                <span className="text-sm" style={{ fontWeight: 400, color: 'var(--lp-text)' }}>{f.label}</span>
                <div className="ml-auto w-4 h-4 rounded-full flex items-center justify-center" style={{ background: `${f.color}15` }}>
                  <div className="w-1.5 h-1.5 rounded-full" style={{ background: f.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom tag */}
        <div>
          <p className="text-[11px] mb-1" style={{ color: 'var(--lp-subtle)' }}>14-day free trial · No credit card required</p>
          <p className="text-[11px]" style={{ color: 'var(--lp-subtle)' }}>Plans start at $39/mo</p>
        </div>
      </div>

      {/* Right panel -- auth card */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 relative z-10">
        <div className="w-full max-w-md auth-panel">
          {/* Mobile logo */}
          <div className="lg:hidden mb-8 flex items-center gap-3">
            <LogoIcon size={28} />
            <span className="text-lg font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
          </div>

          {/*
            Hard nav, not React Router <Link>. The SPA does not register
            "/" — that path belongs to the marketing site (Astro) and is
            served by the FastAPI fallback. A SPA <Link> would in-app
            navigate to a path the router doesn't know, hit the "*" catch
            in App.tsx, and render NotFoundPage. Browsers loading <a> do
            a full request, hit the marketing index.html, render correctly.
          */}
          <a href="/" className="inline-flex items-center gap-2 text-xs transition-colors mb-6" style={{ color: 'var(--lp-subtle)' }}>
            <ArrowLeft size={12} /> Back to home
          </a>

          {/* Tagline with icon */}
          <div className="auth-tagline">
            <div className="auth-tagline-icon">
              <Sparkles size={22} style={{ color: '#8b5cf6' }}/>
            </div>
            <p className="text-[11px] uppercase tracking-[0.15em] font-medium" style={{ color: 'var(--lp-subtle)' }}>
              {isGoogleOnly
                ? (isSignup ? 'Join Stryda' : 'Welcome back')
                : mode === 'choice' ? 'Welcome to Stryda' : mode === 'login' ? 'Welcome back' : mode === 'forgot' ? 'Reset your password' : 'Join Stryda'}
            </p>
          </div>

          <div className="auth-card">
            {isGoogleOnly && mode !== 'forgot' ? (
              <>
                <h1 className="text-2xl font-bold mb-1 text-center" style={{ color: 'var(--lp-heading)' }}>
                  {isSignup ? 'Create your account' : 'Sign in'}
                </h1>
                <p className="text-sm mb-6 text-center" style={{ color: 'var(--lp-subtle)' }}>
                  {isSignup ? 'Start governing your AI in seconds' : 'Welcome back to your workspace'}
                </p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm flex items-start justify-between gap-3" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>
                    <span>{error}</span>
                    <button onClick={clearError} className="text-xs underline shrink-0" style={{ color: 'var(--lp-subtle)' }}>dismiss</button>
                  </div>
                )}

                <button onClick={handleGoogle} disabled={loading} className="auth-btn-google mb-5">
                  <svg width="16" height="16" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                  </svg>
                  {isSignup ? 'Sign up with Google' : 'Sign in with Google'}
                </button>

                <div className="flex items-center gap-3 mb-5">
                  <div className="flex-1 h-px" style={{ background: 'var(--lp-border)' }} />
                  <span className="text-xs" style={{ color: 'var(--lp-subtle)' }}>or</span>
                  <div className="flex-1 h-px" style={{ background: 'var(--lp-border)' }} />
                </div>

                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  {isSignup && (
                    <div>
                      <label htmlFor="auth-name" className="auth-label">Full name</label>
                      <input
                        id="auth-name" type="text" value={name} onChange={(e) => setName(e.target.value)}
                        className="auth-input" placeholder="Your name" autoComplete="name"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="auth-email" className="auth-label">Email address</label>
                    <input
                      id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      className="auth-input" placeholder="you@company.com" required autoComplete="email"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-password" className="auth-label">Password</label>
                    <input
                      id="auth-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                      className="auth-input" placeholder="Min 6 characters" required minLength={6} autoComplete={isSignup ? 'new-password' : 'current-password'}
                    />
                    {isSignup && password.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4].map(level => {
                            const strength = (password.length >= 6 ? 1 : 0) + (password.length >= 8 ? 1 : 0) + (/[A-Z]/.test(password) && /[a-z]/.test(password) ? 1 : 0) + (/[0-9!@#$%^&*]/.test(password) ? 1 : 0);
                            const colors = ['bg-red-500', 'bg-amber-500', 'bg-emerald-400', 'bg-emerald-500'];
                            return (
                              <div
                                key={level}
                                className={`h-1 flex-1 rounded-full transition-colors duration-300 ${level <= strength ? colors[strength - 1] : ''}`}
                                style={{ background: level <= strength ? undefined : 'var(--lp-border)' }}
                              />
                            );
                          })}
                        </div>
                        <p className="text-[10px]" style={{ color: 'var(--lp-subtle)' }}>
                          {password.length < 6 ? 'Too short' : password.length < 8 ? 'Weak' : /[A-Z]/.test(password) && /[0-9!@#$%^&*]/.test(password) ? 'Strong' : 'Moderate'}
                        </p>
                      </div>
                    )}
                  </div>
                  {!isSignup && (
                    <div className="flex items-center justify-end -mt-1">
                      <button
                        type="button"
                        onClick={() => setMode('forgot')}
                        className="text-xs transition-colors hover:underline"
                        style={{ color: '#8b5cf6' }}
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                  <button type="submit" disabled={loading} className="auth-btn-primary mt-2">
                    {loading ? 'Loading...' : isSignup ? 'Sign up with email' : 'Sign in with email'}
                  </button>
                </form>

                <p className="text-center text-xs mt-5" style={{ color: 'var(--lp-subtle)' }}>
                  {isSignup ? 'Already have an account? ' : "Don't have an account? "}
                  <Link
                    to={isSignup ? '/login' : '/signup'}
                    className="transition-colors font-medium"
                    style={{ color: '#8b5cf6' }}
                  >
                    {isSignup ? 'Sign in' : 'Sign up'}
                  </Link>
                </p>
              </>
            ) : mode === 'forgot' ? (
              <>
                <button
                  onClick={() => switchMode('login')}
                  className="flex items-center gap-1.5 text-xs transition-colors mb-6"
                  style={{ color: 'var(--lp-subtle)' }}
                >
                  <ArrowLeft size={11} /> Back to sign in
                </button>

                <h1 className="text-2xl font-bold mb-1" style={{ color: 'var(--lp-heading)' }}>
                  Reset password
                </h1>
                <p className="text-sm mb-7" style={{ color: 'var(--lp-subtle)' }}>
                  Enter your email and we'll send you a reset link
                </p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>{error}</div>
                )}

                {resetSent ? (
                  <div className="text-center py-6">
                    <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.2)' }}>
                      <Mail size={20} style={{ color: '#22c55e' }} />
                    </div>
                    <h2 className="text-lg font-semibold mb-2" style={{ color: 'var(--lp-heading)' }}>Check your email</h2>
                    <p className="text-sm mb-2" style={{ color: 'var(--lp-subtle)' }}>
                      If an account exists for <strong style={{ color: 'var(--lp-text)' }}>{email}</strong>, a password reset link is on its way.
                    </p>
                    <p className="text-xs mb-6" style={{ color: 'var(--lp-subtle)' }}>
                      Don't see it? Check your spam folder, or make sure you signed up with this email.
                    </p>
                    <button
                      onClick={() => switchMode('login')}
                      className="auth-btn-secondary"
                    >
                      <ArrowLeft size={13} /> Back to sign in
                    </button>
                  </div>
                ) : (
                  <form onSubmit={async (e) => { e.preventDefault(); await resetPassword(email.trim()); }} className="space-y-4">
                    <div>
                      <label htmlFor="auth-reset-email" className="auth-label">Email address</label>
                      <input
                        id="auth-reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                        className="auth-input" placeholder="you@company.com" required autoComplete="email" autoFocus
                      />
                    </div>
                    <button type="submit" disabled={loading || !email.trim()} className="auth-btn-primary">
                      {loading ? 'Sending...' : 'Send Reset Link'}
                    </button>
                  </form>
                )}
              </>
            ) : mode === 'choice' ? (
              <>
                <h1 className="text-2xl font-bold mb-1 text-center" style={{ color: 'var(--lp-heading)' }}>Get started</h1>
                <p className="text-sm mb-8 text-center" style={{ color: 'var(--lp-subtle)' }}>Create an account or sign in</p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm flex items-start justify-between gap-3" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>
                    <span>{error}</span>
                    <button onClick={clearError} className="text-xs underline shrink-0" style={{ color: 'var(--lp-subtle)' }}>dismiss</button>
                  </div>
                )}

                {/* Sign up -- most prominent */}
                <button onClick={() => switchMode('register')} className="auth-btn-primary mb-3">
                  <ArrowRight size={14} />
                  Sign up free
                </button>

                {/* Google */}
                <button onClick={handleGoogle} disabled={loading} className="auth-btn-google mb-5">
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
                  <span className="text-xs" style={{ color: 'var(--lp-subtle)' }}>already have an account?</span>
                  <div className="flex-1 h-px" style={{ background: 'var(--lp-border)' }} />
                </div>

                <button onClick={() => switchMode('login')} className="auth-btn-secondary" style={{ width: '100%' }}>
                  <Mail size={13} /> Sign in with email
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => switchMode('choice')}
                  className="flex items-center gap-1.5 text-xs transition-colors mb-6"
                  style={{ color: 'var(--lp-subtle)' }}
                >
                  <ArrowLeft size={11} /> Back
                </button>

                <h1 className="text-2xl font-bold mb-1" style={{ color: 'var(--lp-heading)' }}>
                  {mode === 'login' ? 'Welcome back' : 'Create account'}
                </h1>
                <p className="text-sm mb-7" style={{ color: 'var(--lp-subtle)' }}>
                  {mode === 'login' ? 'Sign in to your workspace' : 'Start governing your AI'}
                </p>

                {error && (
                  <div className="px-4 py-3 rounded-xl mb-5 text-sm" style={{ background: 'var(--lp-border)', border: '1px solid var(--lp-card-border)', color: 'var(--lp-text)' }}>{error}</div>
                )}

                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  {mode === 'register' && (
                    <div>
                      <label htmlFor="auth-name" className="auth-label">Full name</label>
                      <input
                        id="auth-name" type="text" value={name} onChange={(e) => setName(e.target.value)}
                        className="auth-input" placeholder="Your name" autoComplete="name"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="auth-email" className="auth-label">Email address</label>
                    <input
                      id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      className="auth-input" placeholder="you@company.com" required autoComplete="email"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-password" className="auth-label">Password</label>
                    <input
                      id="auth-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                      className="auth-input" placeholder="Min 6 characters" required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    />
                    {mode === 'register' && password.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4].map(level => {
                            const strength = (password.length >= 6 ? 1 : 0) + (password.length >= 8 ? 1 : 0) + (/[A-Z]/.test(password) && /[a-z]/.test(password) ? 1 : 0) + (/[0-9!@#$%^&*]/.test(password) ? 1 : 0);
                            const colors = ['bg-red-500', 'bg-amber-500', 'bg-emerald-400', 'bg-emerald-500'];
                            return (
                              <div
                                key={level}
                                className={`h-1 flex-1 rounded-full transition-colors duration-300 ${level <= strength ? colors[strength - 1] : ''}`}
                                style={{ background: level <= strength ? undefined : 'var(--lp-border)' }}
                              />
                            );
                          })}
                        </div>
                        <p className="text-[10px]" style={{ color: 'var(--lp-subtle)' }}>
                          {password.length < 6 ? 'Too short' : password.length < 8 ? 'Weak' : /[A-Z]/.test(password) && /[0-9!@#$%^&*]/.test(password) ? 'Strong' : 'Moderate'}
                        </p>
                      </div>
                    )}
                  </div>
                  {mode === 'login' && (
                    <div className="flex items-center justify-end -mt-1">
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs transition-colors hover:underline"
                        style={{ color: '#8b5cf6' }}
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                  <button type="submit" disabled={loading} className="auth-btn-primary mt-2">
                    {loading ? 'Loading...' : mode === 'login' ? 'Sign In' : 'Create Account'}
                  </button>
                </form>

                <p className="text-center text-xs mt-5" style={{ color: 'var(--lp-subtle)' }}>
                  {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                  <button
                    onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                    className="transition-colors font-medium"
                    style={{ color: '#8b5cf6' }}
                  >
                    {mode === 'login' ? 'Sign up' : 'Sign in'}
                  </button>
                </p>
              </>
            )}
          </div>

          <p className="text-center text-[11px] mt-6" style={{ color: 'var(--lp-subtle)' }}>
            By continuing you agree to our{' '}
            {/* Hard nav: /terms and /privacy live on the marketing site, not in the SPA router. */}
            <a href="/terms" className="transition-colors" style={{ color: 'var(--lp-text)' }}>Terms</a>
            {' '}and{' '}
            <a href="/privacy" className="transition-colors" style={{ color: 'var(--lp-text)' }}>Privacy Policy</a>
          </p>
        </div>
      </div>
    </div>
  );
}
