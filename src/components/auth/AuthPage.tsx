import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { Zap, ArrowLeft, Play, Mail } from 'lucide-react';

export default function AuthPage() {
  const [mode, setMode] = useState<'choice' | 'login' | 'register'>('choice');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const { loginWithGoogle, loginWithEmail, registerWithEmail, guestLogin, loading, error, clearError } = useAuthStore();

  const handleGoogle = async () => {
    await loginWithGoogle();
    // PublicRoute redirect handles navigation
  };

  const handleGuest = async () => {
    await guestLogin();
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'login') {
      await loginWithEmail(email, password);
    } else {
      await registerWithEmail(email, password, name);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute top-1/4 left-1/3 w-[500px] h-[500px] bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/3 w-[400px] h-[400px] bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-md animate-fade-in">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-zinc-500 hover:text-white transition-colors mb-8">
          <ArrowLeft size={14} /> Back to home
        </Link>

        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-xl flex items-center justify-center">
            <Zap size={20} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Stryda</h1>
            <p className="text-xs text-zinc-500">AI Workflow Platform</p>
          </div>
        </div>

        <div className="bg-zinc-900/50 border border-white/10 rounded-2xl p-8 backdrop-blur-sm">
          {mode === 'choice' ? (
            <>
              <h2 className="text-xl font-bold text-white mb-1">Get started</h2>
              <p className="text-sm text-zinc-500 mb-6">Choose how you want to sign in</p>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl mb-4 text-sm">
                  {error}
                  <button onClick={clearError} className="ml-2 underline text-xs">dismiss</button>
                </div>
              )}

              {/* Guest demo — most prominent */}
              <button
                onClick={handleGuest}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-3 rounded-xl font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50 mb-3"
              >
                <Play size={16} />
                {loading ? 'Setting up...' : 'Try Demo — no signup needed'}
              </button>

              {/* Google */}
              <button
                onClick={handleGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 bg-white text-black py-3 rounded-xl font-semibold hover:bg-zinc-100 transition-all disabled:opacity-50 mb-3"
              >
                <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                Continue with Google
              </button>

              {/* Email options */}
              <div className="flex items-center gap-3 my-4">
                <div className="flex-1 h-px bg-white/10" />
                <span className="text-xs text-zinc-600">or</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => { clearError(); setMode('login'); }}
                  className="flex-1 flex items-center justify-center gap-2 bg-zinc-800 text-zinc-300 py-2.5 rounded-xl text-sm font-medium hover:bg-zinc-700 border border-white/5 transition-colors"
                >
                  <Mail size={14} /> Sign in
                </button>
                <button
                  onClick={() => { clearError(); setMode('register'); }}
                  className="flex-1 flex items-center justify-center gap-2 bg-zinc-800 text-zinc-300 py-2.5 rounded-xl text-sm font-medium hover:bg-zinc-700 border border-white/5 transition-colors"
                >
                  <Mail size={14} /> Sign up
                </button>
              </div>
            </>
          ) : (
            <>
              <button onClick={() => setMode('choice')} className="text-xs text-zinc-500 hover:text-white transition-colors mb-4 flex items-center gap-1">
                <ArrowLeft size={12} /> Back
              </button>
              <h2 className="text-xl font-bold text-white mb-1">
                {mode === 'login' ? 'Sign in with email' : 'Create account'}
              </h2>
              <p className="text-sm text-zinc-500 mb-6">
                {mode === 'login' ? 'Welcome back' : 'Start building AI workflows'}
              </p>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl mb-4 text-sm">{error}</div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {mode === 'register' && (
                  <input
                    type="text" value={name} onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none"
                    placeholder="Your name"
                  />
                )}
                <input
                  type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none"
                  placeholder="you@company.com" required
                />
                <input
                  type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none"
                  placeholder="Password (min 6 chars)" required minLength={6}
                />
                <button type="submit" disabled={loading}
                  className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl font-semibold hover:shadow-lg hover:shadow-violet-600/25 disabled:opacity-50 transition-all">
                  {loading ? 'Loading...' : mode === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
