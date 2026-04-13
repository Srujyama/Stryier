import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Check, X, Key, Shield, DollarSign, Code, Terminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

/* ─── intersection reveal ─── */
function useReveal(threshold = 0.08) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setV(true); obs.disconnect(); } },
      { threshold },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, v };
}

function R({ children, delay = 0, className = '' }: { children: React.ReactNode; delay?: number; className?: string }) {
  const { ref, v } = useReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: v ? 1 : 0,
      transform: v ? 'translateY(0)' : 'translateY(20px)',
      transition: `opacity 0.7s cubic-bezier(0.25,1,0.5,1) ${delay}ms, transform 0.7s cubic-bezier(0.25,1,0.5,1) ${delay}ms`,
    }}>{children}</div>
  );
}

/* ══════════════════════════════════════════════
   CODE SHOWCASE — animated workflow definition
══════════════════════════════════════════════ */
function CodeShowcase() {
  const [step, setStep] = useState(0);
  const MAX = 6;

  useEffect(() => {
    const iv = setInterval(() => setStep(s => (s + 1) % (MAX + 2)), 1200);
    return () => clearInterval(iv);
  }, []);

  const lines = [
    { code: 'workflow "lead-qualifier" {', indent: 0, comment: '' },
    { code: '  trigger  = webhook("/inbound-leads")', indent: 0, comment: '// any HTTP POST' },
    { code: '', indent: 0, comment: '' },
    { code: '  step "score" {', indent: 0, comment: '' },
    { code: '    model  = "claude-sonnet-4"', indent: 0, comment: '// BYOK — your key' },
    { code: '    prompt = "Score this lead 1-10: {{lead}}"', indent: 0, comment: '' },
    { code: '    budget = "$0.02"', indent: 0, comment: '// hard cap per run' },
    { code: '  }', indent: 0, comment: '' },
    { code: '', indent: 0, comment: '' },
    { code: '  step "approve" {', indent: 0, comment: '' },
    { code: '    type    = "human-in-the-loop"', indent: 0, comment: '// blocks until approved' },
    { code: '    notify  = ["slack:#sales", "email"]', indent: 0, comment: '' },
    { code: '    timeout = "4h"', indent: 0, comment: '// auto-reject if no response' },
    { code: '  }', indent: 0, comment: '' },
    { code: '', indent: 0, comment: '' },
    { code: '  step "route" {', indent: 0, comment: '' },
    { code: '    action = crm.create_contact({{lead}})', indent: 0, comment: '' },
    { code: '    if     = "approved"', indent: 0, comment: '' },
    { code: '  }', indent: 0, comment: '' },
    { code: '}', indent: 0, comment: '' },
  ];

  // Highlight ranges for each step
  const highlights: Record<number, number[]> = {
    0: [0, 1],        // trigger
    1: [3, 4, 5, 6, 7], // score step (AI)
    2: [9, 10, 11, 12, 13], // approve step (HITL)
    3: [15, 16, 17, 18], // route step
  };

  const activeLines = highlights[step % 4] ?? [];

  const annotations: Record<number, { label: string; color: string }> = {
    0: { label: 'Webhook trigger', color: '#22c55e' },
    1: { label: 'AI with budget cap', color: '#8b5cf6' },
    2: { label: 'Human approval gate', color: '#f59e0b' },
    3: { label: 'Conditional action', color: '#3b82f6' },
  };

  const ann = annotations[step % 4];

  return (
    <div className="cs-shell">
      <div className="cs-bar">
        <span className="cs-dots"><i className="csd" /><i className="csd" /><i className="csd" /></span>
        <span className="cs-title">workflow.stryda</span>
        {ann && (
          <span className="cs-badge" style={{ color: ann.color, borderColor: `${ann.color}33`, background: `${ann.color}08` }}>
            {ann.label}
          </span>
        )}
      </div>
      <div className="cs-body">
        {lines.map((line, i) => (
          <div
            key={i}
            className={`cs-line ${activeLines.includes(i) ? 'cs-active' : ''}`}
            style={{ opacity: activeLines.includes(i) ? 1 : 0.4, transition: 'opacity 0.4s' }}
          >
            <span className="cs-num">{i + 1}</span>
            <span className="cs-code">{line.code}</span>
            {line.comment && <span className="cs-comment">{line.comment}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   MAIN PAGE
══════════════════════════════════════════════ */
export default function LandingPage() {
  const { guestLogin, loading, error, user } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.isGuest) navigate('/dashboard');
  }, [user, navigate]);

  const pillars = [
    {
      Icon: Key,
      title: 'You control the AI',
      desc: 'Bring your own Anthropic, OpenAI, or Google keys. No markup. Pick your model per node. Your keys are encrypted at rest with Fernet.',
    },
    {
      Icon: Shield,
      title: 'Humans stay in the loop',
      desc: 'Drop an approval gate on any workflow step. Get notified on Slack or email. Set timeout policies. AI proposes, you decide.',
    },
    {
      Icon: DollarSign,
      title: 'Know what you\'re spending',
      desc: 'Per-run cost tracking with daily and monthly budgets. See token counts, model costs, and accumulated spend in real-time. Kill switch if spend spikes.',
    },
  ];

  const comparisonRows = [
    { feature: 'AI-native workflow engine', zapier: false },
    { feature: 'Human-in-the-loop approval gates', zapier: false },
    { feature: 'Per-run cost tracking & budgets', zapier: false },
    { feature: 'Bring your own API keys (BYOK)', zapier: false },
    { feature: 'Self-hostable (Docker)', zapier: false },
    { feature: 'Built-in CRM & agent memory', zapier: false },
  ];

  return (
    <div className="lp landing-root" role="main">
      <style>{GLOBAL_CSS}</style>
      <LandingNav />

      {/* ══════ HERO ══════ */}
      <section className="lp-hero" aria-label="Hero">
        <div className="lp-hero-aurora" />
        <div className="lp-hero-inner">
          <R>
            <div className="lp-hero-badge">
              <Terminal size={13} />
              <span>Open-source AI workflow engine</span>
            </div>
          </R>
          <R delay={60}>
            <h1 className="lp-hero-h1">
              AI workflows with<br />
              <span className="lp-hero-italic">human guardrails.</span>
            </h1>
          </R>
          <R delay={140}>
            <p className="lp-hero-sub">
              Build AI-powered automations with approval gates, cost caps, and BYOK.
              Ship workflows your team can actually trust.
            </p>
          </R>
          <R delay={200}>
            <div className="lp-hero-ctas">
              <button onClick={() => guestLogin()} disabled={loading} className="lp-btn-fill" aria-label="Start building">
                {loading ? 'Loading...' : 'Start Building'} <ArrowRight size={15} aria-hidden="true" />
              </button>
              <Link to="/docs" className="lp-btn-outline" aria-label="Read documentation">
                <Code size={14} aria-hidden="true" /> Read Docs
              </Link>
            </div>
          </R>
          {error && <div className="lp-error" role="alert">{error}</div>}
        </div>
      </section>

      {/* ══════ CODE SHOWCASE ══════ */}
      <section className="lp-code-section" aria-label="Workflow definition example">
        <R>
          <div className="lp-code-wrap">
            <CodeShowcase />
          </div>
        </R>
      </section>

      {/* ══════ THREE PILLARS ══════ */}
      <section className="lp-pillars-section" aria-label="Core capabilities">
        <R>
          <p className="lp-section-label">Why Stryda</p>
          <h2 className="lp-section-h2">Built for teams shipping AI to production</h2>
        </R>
        <div className="lp-pillars-grid">
          {pillars.map((p, i) => (
            <R key={p.title} delay={i * 80}>
              <div className="lp-pillar-card">
                <div className="lp-pillar-icon">
                  <p.Icon size={20} aria-hidden="true" />
                </div>
                <h3 className="lp-pillar-title">{p.title}</h3>
                <p className="lp-pillar-desc">{p.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* ══════ COMPARISON TABLE ══════ */}
      <section className="lp-compare-section" aria-label="Feature comparison">
        <R>
          <p className="lp-section-label">Compare</p>
          <h2 className="lp-section-h2">What Zapier can't do</h2>
        </R>
        <R delay={100}>
          <div className="lp-compare-table-wrap">
            <table className="lp-compare-table">
              <thead>
                <tr>
                  <th className="lp-compare-th lp-compare-th-feature">Feature</th>
                  <th className="lp-compare-th lp-compare-th-other">Zapier</th>
                  <th className="lp-compare-th lp-compare-th-stryda">Stryda</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map(row => (
                  <tr key={row.feature} className="lp-compare-row">
                    <td className="lp-compare-td lp-compare-td-feature">{row.feature}</td>
                    <td className="lp-compare-td lp-compare-td-other">
                      <X size={16} className="lp-x-mark" aria-hidden="true" />
                    </td>
                    <td className="lp-compare-td lp-compare-td-stryda">
                      <Check size={16} className="lp-check-stryda" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* ══════ BOTTOM CTA ══════ */}
      <section className="lp-cta-section" aria-label="Get started">
        <div className="lp-cta-glow" />
        <R>
          <h2 className="lp-cta-h2">Start free. Deploy today.</h2>
          <p className="lp-cta-sub">No credit card required. Bring your own API keys.</p>
          <div className="lp-hero-ctas" style={{ justifyContent: 'center' }}>
            <button onClick={() => guestLogin()} disabled={loading} className="lp-btn-fill lp-btn-fill-glow" aria-label="Get started for free">
              {loading ? 'Loading...' : 'Get Started'} <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

/* ══════════════════════════════════════════════
   CSS
══════════════════════════════════════════════ */
const GLOBAL_CSS = `
/* ─ root ─ */
.lp {
  background: var(--lp-bg);
  color: var(--lp-text);
  font-family: 'DM Sans', system-ui, sans-serif;
  overflow-x: hidden;
}

/* ─ animations ─ */
@keyframes auroraShift {
  0% { filter:blur(80px) hue-rotate(0deg); opacity:0.7; }
  50% { filter:blur(100px) hue-rotate(12deg); opacity:0.5; }
  100% { filter:blur(80px) hue-rotate(-8deg); opacity:0.7; }
}

/* ═══════════════════════
   HERO
═══════════════════════ */
.lp-hero {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 10rem 1.5rem 4rem;
  overflow: hidden;
}
.lp-hero-aurora {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 55% 45% at 25% 50%, rgba(139,92,246, var(--lp-aurora-opacity)) 0%, transparent 70%),
    radial-gradient(ellipse 45% 40% at 65% 35%, rgba(6,182,212, var(--lp-aurora-opacity)) 0%, transparent 70%),
    radial-gradient(ellipse 35% 45% at 75% 70%, rgba(245,158,11, var(--lp-aurora-opacity)) 0%, transparent 70%);
  animation: auroraShift 14s ease-in-out infinite alternate;
}
.lp-hero-inner {
  position: relative;
  z-index: 1;
  max-width: 700px;
  margin: 0 auto;
}
.lp-hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  border-radius: 999px;
  border: 1px solid var(--lp-border);
  background: var(--lp-card-bg);
  font-size: 12px;
  font-weight: 500;
  color: var(--lp-text);
  margin-bottom: 2rem;
}
.lp-hero-h1 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(2.4rem, 5.5vw, 4rem);
  font-weight: 400;
  line-height: 1.1;
  letter-spacing: -0.025em;
  color: var(--lp-heading);
  margin-bottom: 1.25rem;
}
.lp-hero-italic {
  font-style: italic;
  background: linear-gradient(135deg, #a78bfa 0%, #38bdf8 50%, #fbbf24 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.lp-hero-sub {
  font-size: 1rem;
  line-height: 1.7;
  color: var(--lp-text);
  max-width: 500px;
  margin: 0 auto 2rem;
}
.lp-hero-ctas {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  flex-wrap: wrap;
}
.lp-error {
  background: rgba(239,68,68,0.08);
  border: 1px solid rgba(239,68,68,0.15);
  color: #f87171;
  padding: 10px 18px;
  border-radius: 8px;
  font-size: 13px;
  margin-top: 1.5rem;
  display: inline-block;
}

/* Buttons */
.lp-btn-fill {
  display: inline-flex; align-items: center; gap: 8px;
  background: var(--lp-btn-primary-bg);
  color: var(--lp-btn-primary-text);
  font-weight: 500; font-size: 14px;
  padding: 12px 26px; border-radius: 10px;
  border: none; cursor: pointer;
  font-family: 'DM Sans', system-ui, sans-serif;
  transition: all 0.2s ease;
  box-shadow: 0 1px 3px rgba(0,0,0,0.1);
}
.lp-btn-fill:hover {
  opacity: 0.92;
  transform: translateY(-1px);
  box-shadow: 0 6px 20px rgba(0,0,0,0.15);
}
.lp-btn-fill:active { transform: translateY(0); }
.lp-btn-fill:disabled { opacity: 0.5; cursor: not-allowed; }
.lp-btn-fill-glow { box-shadow: 0 2px 8px rgba(0,0,0,0.1), 0 0 40px rgba(139,92,246,0.12); }

.lp-btn-outline {
  display: inline-flex; align-items: center; gap: 8px;
  color: var(--lp-btn-ghost-text);
  font-weight: 400; font-size: 14px;
  padding: 12px 26px; border-radius: 10px;
  cursor: pointer; background: none;
  border: 1px solid var(--lp-btn-ghost-border);
  font-family: 'DM Sans', system-ui, sans-serif;
  transition: all 0.2s ease;
  text-decoration: none;
}
.lp-btn-outline:hover {
  border-color: var(--lp-heading);
  color: var(--lp-heading);
  background: var(--lp-card-bg);
}

/* ═══════════════════════
   SECTION SHARED
═══════════════════════ */
.lp-section-label {
  font-size: 11px;
  color: var(--lp-text);
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-weight: 500;
  margin-bottom: 0.75rem;
  text-align: center;
}
.lp-section-h2 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(1.6rem, 3vw, 2.2rem);
  font-weight: 400;
  line-height: 1.25;
  letter-spacing: -0.015em;
  color: var(--lp-heading);
  margin-bottom: 1rem;
  text-align: center;
}

/* ═══════════════════════
   CODE SHOWCASE
═══════════════════════ */
.lp-code-section {
  padding: 0 1.5rem 5rem;
  max-width: 720px;
  margin: 0 auto;
}
.lp-code-wrap {
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 8px 40px rgba(0,0,0,0.08), 0 0 80px rgba(139,92,246,0.06);
}
.cs-shell {
  background: #1a1a2e;
  border: 1px solid rgba(255,255,255,0.06);
  border-radius: 12px;
  overflow: hidden;
  font-family: 'JetBrains Mono','Fira Code','SF Mono', monospace;
  font-size: 13px;
}
.cs-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid rgba(255,255,255,0.06);
  background: #151525;
}
.cs-dots { display: flex; gap: 5px; }
.csd { display: block; width: 10px; height: 10px; border-radius: 50%; background: #333; }
.cs-title { font-size: 11px; color: #666; flex: 1; }
.cs-badge {
  font-size: 10px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid;
  font-weight: 500;
  transition: all 0.4s;
}
.cs-body { padding: 16px 0; }
.cs-line {
  display: flex;
  align-items: baseline;
  padding: 1px 16px;
  line-height: 1.7;
  transition: opacity 0.4s, background 0.3s;
}
.cs-line.cs-active { background: rgba(139,92,246,0.06); }
.cs-num {
  width: 28px;
  flex-shrink: 0;
  color: #444;
  font-size: 11px;
  text-align: right;
  margin-right: 16px;
  user-select: none;
}
.cs-code { color: #e2e2e8; white-space: pre; }
.cs-comment { color: #555; margin-left: 16px; font-size: 11px; }

@media(max-width:640px) {
  .cs-shell { font-size: 11px; }
  .cs-line { padding: 1px 8px; }
  .cs-num { width: 20px; margin-right: 8px; }
}

/* ═══════════════════════
   THREE PILLARS
═══════════════════════ */
.lp-pillars-section {
  padding: 5rem 1.5rem 6rem;
  max-width: 1080px;
  margin: 0 auto;
}
.lp-pillars-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1px;
  background: var(--lp-border);
  border-radius: 12px;
  overflow: hidden;
  margin-top: 2.5rem;
}
.lp-pillar-card {
  background: var(--lp-card-bg);
  padding: 2rem 1.75rem;
  transition: all 0.3s cubic-bezier(0.25,1,0.5,1);
  position: relative;
}
.lp-pillar-card:hover {
  background: var(--lp-shell-bg, var(--lp-card-bg));
  transform: translateY(-2px);
  box-shadow: 0 12px 32px rgba(0,0,0,0.06);
  z-index: 1;
}
.lp-pillar-icon {
  width: 40px; height: 40px;
  border-radius: 10px;
  display: flex; align-items: center; justify-content: center;
  background: rgba(139,92,246,0.08);
  color: var(--lp-heading);
  margin-bottom: 16px;
}
.lp-pillar-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--lp-heading);
  margin-bottom: 8px;
}
.lp-pillar-desc {
  font-size: 13px;
  color: var(--lp-text);
  line-height: 1.65;
}
@media(max-width:768px) { .lp-pillars-grid { grid-template-columns: 1fr; } }

/* ═══════════════════════
   COMPARISON TABLE
═══════════════════════ */
.lp-compare-section {
  padding: 5rem 1.5rem 6rem;
  max-width: 640px;
  margin: 0 auto;
}
.lp-compare-table-wrap {
  margin-top: 2rem;
  border: 1px solid var(--lp-border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--lp-card-bg);
}
.lp-compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.lp-compare-th {
  padding: 14px 20px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--lp-subtle);
  border-bottom: 1px solid var(--lp-border);
}
.lp-compare-th-feature { width: 60%; }
.lp-compare-th-other { width: 20%; text-align: center; }
.lp-compare-th-stryda {
  width: 20%;
  text-align: center;
  color: var(--lp-heading);
  background: rgba(139,92,246,0.04);
}
.lp-compare-row { transition: background 0.15s; }
.lp-compare-row:hover { background: rgba(139,92,246,0.02); }
.lp-compare-td {
  padding: 13px 20px;
  border-bottom: 1px solid var(--lp-border);
}
.lp-compare-td-feature {
  color: var(--lp-heading);
  font-weight: 400;
}
.lp-compare-td-other { text-align: center; }
.lp-compare-td-stryda {
  text-align: center;
  background: rgba(139,92,246,0.03);
}
.lp-compare-row:last-child .lp-compare-td { border-bottom: none; }
.lp-x-mark { color: #9c998f; opacity: 0.35; display: inline-block; }
.lp-check-stryda { color: #8b5cf6; display: inline-block; }

/* ═══════════════════════
   BOTTOM CTA
═══════════════════════ */
.lp-cta-section {
  position: relative;
  padding: 6rem 1.5rem;
  text-align: center;
  overflow: hidden;
  border-top: 1px solid var(--lp-border);
}
.lp-cta-glow {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 70% 50% at 50% 80%, rgba(139,92,246,0.06) 0%, transparent 60%);
}
.lp-cta-h2 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(1.8rem, 4vw, 2.8rem);
  font-weight: 400;
  line-height: 1.15;
  letter-spacing: -0.02em;
  color: var(--lp-heading);
  margin-bottom: 0.75rem;
  position: relative;
  z-index: 1;
}
.lp-cta-sub {
  font-size: 14px;
  color: var(--lp-text);
  margin-bottom: 2rem;
  position: relative;
  z-index: 1;
}
`;
