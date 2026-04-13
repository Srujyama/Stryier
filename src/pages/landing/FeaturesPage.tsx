import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  GitBranch, Shield, DollarSign, Database, Brain, ArrowRight,
  Plug, Key, Bell, Activity, Eye, Lock, Webhook, BarChart3, Bot,
  Zap, Code, LayoutTemplate, Check,
} from 'lucide-react';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

function useReveal(t = 0.1) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setV(true); o.disconnect(); } }, { threshold: t });
    o.observe(el); return () => o.disconnect();
  }, [t]);
  return { ref, v };
}
function R({ children, d = 0, className = '' }: { children: React.ReactNode; d?: number; className?: string }) {
  const { ref, v } = useReveal();
  return <div ref={ref} className={className} style={{ opacity: v ? 1 : 0, transform: v ? 'none' : 'translateY(8px)', transition: `opacity 0.4s ease ${d}ms, transform 0.4s ease ${d}ms` }}>{children}</div>;
}

const FEATURES = [
  {
    icon: GitBranch, title: 'Visual Workflow Builder',
    desc: 'Drag nodes onto a canvas, connect with edges. Each node is a step: AI call, webhook, condition, approval gate.',
    bullets: ['10+ node types: trigger, AI, decision, transform, webhook, delay', 'Choose Claude or GPT per node with live cost estimates', 'Snap-to-grid, minimap, real-time save', 'Webhook triggers, cron schedules, API calls, or manual runs'],
  },
  {
    icon: Shield, title: 'Human-in-the-Loop',
    desc: 'Toggle approval on any node. The agent serializes state, sends context, and waits. Resume exactly where it left off.',
    bullets: ['Full execution context shown to reviewer', 'Notify via Slack, email, or in-app', 'Configurable timeout: auto-approve, auto-reject, or skip', 'Concurrent-safe: no double-fire on simultaneous approvals'],
  },
  {
    icon: DollarSign, title: 'Cost Control',
    desc: 'Three layers: per-run, daily, and monthly budget caps. Hit any limit and the workflow pauses for human review.',
    bullets: ['Live cost meter on the canvas as you build', 'Per-run budget caps that auto-pause mid-execution', 'Breakdown by workflow, model, and day', 'BYOK: your own Anthropic or OpenAI keys, encrypted at rest'],
  },
  {
    icon: Database, title: 'Agent Memory',
    desc: 'Persistent memory across runs. Customer preferences, learned patterns, past decisions -- stored, tagged, and recalled.',
    bullets: ['User, agent, and system memory types', 'Tag-based organization with full-text search', 'Relevance scoring for automatic context injection', 'Manual creation, editing, and deletion via Memory page'],
  },
  {
    icon: Brain, title: 'Company Brain',
    desc: 'RAG-powered retrieval from your docs, knowledge base, and policies. Agents check rules before acting.',
    bullets: ['Upload documents, PDFs, knowledge base articles', 'Automatic chunking and embedding', 'Per-workflow knowledge scope', 'Versioned knowledge base with update tracking'],
  },
];

const CAPS = [
  { icon: LayoutTemplate, t: 'Template Library', d: 'Pre-built workflow templates. Clone, customize, deploy.' },
  { icon: Plug, t: 'Integrations', d: 'Slack, Gmail, Sheets, Notion. OAuth with encrypted tokens.' },
  { icon: Key, t: 'BYOK', d: 'Your Anthropic or OpenAI keys. Encrypted at rest.' },
  { icon: Bell, t: 'Notifications', d: 'Slack, email, in-app for approvals and alerts.' },
  { icon: Activity, t: 'Run Monitoring', d: 'Full execution history. Per-node results, costs, duration.' },
  { icon: Eye, t: 'Approval Dashboard', d: 'Centralized view. Full context. One-click approve/reject.' },
  { icon: BarChart3, t: 'Cost Analytics', d: 'Daily spend charts. Per-workflow and per-model breakdown.' },
  { icon: Lock, t: 'Security', d: 'Firebase Auth, Google OAuth, JWT, encrypted key storage.' },
  { icon: Webhook, t: 'Webhooks & API', d: 'Trigger via HTTP. Full REST API. Platform API keys.' },
];

export default function FeaturesPage() {
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="fp-hero">
        <R><p className="h-tag">Features</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Everything your AI agents need</h1></R>
        <R d={80}><p className="fp-sub">Five core systems, dozens of capabilities, one canvas.</p></R>
      </section>

      {/* Feature rows */}
      <section className="fp-rows">
        {FEATURES.map((f, i) => (
          <R key={f.title} d={i * 40}>
            <div className="fp-row">
              <div className="fp-row-icon"><f.icon size={18} aria-hidden="true" /></div>
              <div className="fp-row-body">
                <h3 className="fp-row-t">{f.title}</h3>
                <p className="fp-row-d">{f.desc}</p>
                <ul className="fp-bullets">
                  {f.bullets.map(b => (
                    <li key={b}><Check size={10} className="fp-ck" aria-hidden="true" /><span>{b}</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </R>
        ))}
      </section>

      {/* Platform capabilities */}
      <section className="fp-caps">
        <R><h2 className="sec-h">Platform capabilities</h2></R>
        <div className="fp-caps-grid">
          {CAPS.map((c, i) => (
            <R key={c.t} d={i * 25}>
              <div className="fp-cap">
                <c.icon size={15} className="fp-cap-icon" aria-hidden="true" />
                <div className="fp-cap-t">{c.t}</div>
                <div className="fp-cap-d">{c.d}</div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Every feature included on every plan.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/login" className="btn-p" aria-label="Start building — sign up or sign in">Start Building <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

/* Buttons */
.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 1.5rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.fp-hero{max-width:620px;margin:0 auto;padding:9rem 1.5rem 2.5rem;text-align:center}
.fp-sub{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:420px;margin:0 auto}

/* Feature rows */
.fp-rows{max-width:680px;margin:0 auto;padding:2rem 1.5rem 3rem}
.fp-row{display:flex;gap:14px;padding:18px 0;border-bottom:1px solid var(--lp-border)}
.fp-row:last-child{border-bottom:none}
.fp-row-icon{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(139,92,246,0.07);color:var(--lp-heading);flex-shrink:0;margin-top:2px}
.fp-row-body{flex:1;min-width:0}
.fp-row-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:3px}
.fp-row-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin-bottom:8px}
.fp-bullets{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.fp-bullets li{display:flex;align-items:flex-start;gap:7px;font-size:11px;color:var(--lp-text);line-height:1.45}
.fp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Platform caps */
.fp-caps{max-width:680px;margin:0 auto;padding:3rem 1.5rem}
.fp-caps-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:600px){.fp-caps-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.fp-caps-grid{grid-template-columns:1fr}}
.fp-cap{background:var(--lp-card-bg);padding:14px 12px;transition:background 0.15s}
.fp-cap:hover{background:var(--lp-bg)}
.fp-cap-icon{color:var(--lp-subtle);margin-bottom:6px}
.fp-cap-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.fp-cap-d{font-size:11px;color:var(--lp-text);line-height:1.45}
`;
