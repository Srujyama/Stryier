import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  Shield, DollarSign, ArrowRight,
  Check, Pause, ScrollText, ShieldCheck, Eye, AlertTriangle,
  Layers, FileSearch, Scale, Lock, Activity, Users,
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

// React fallback. Authoritative version lives at marketing/src/pages/features.astro.
// Every claim here is grounded in a file under backend/. No auto-kill switches,
// no "auto-pause mid-run" for budgets (that's escalation, not a budget feature),
// no visual policy builder (the UI is API-driven today).
const FEATURES = [
  {
    icon: Pause, title: 'Mid-execution approval gates',
    desc: 'Pause any tool call mid-pipeline for human review. The engine snapshots the full call spec (tool, args, idempotency key) onto the escalation row and resumes the same pipeline run on approve.',
    bullets: [
      'Execution state (tool_name, args, ctx, idempotency_key) written before the pause.',
      'Approve re-enters pipeline.run with a server-only marker; policy recognises it and auto-approves once per escalation.',
      'Approving the same escalation twice resolves to a single execution — guarded by BEGIN IMMEDIATE around pending_approval → running.',
      'Best-effort Slack / email fan-out when notification settings are configured.',
    ],
  },
  {
    icon: DollarSign, title: 'Cost governance',
    desc: 'Reserve-then-settle accounting on every adapter call. Three budget scopes — per-run, per-workflow, per-account — evaluated most-specific-first. Concurrent calls cannot over-spend a cap.',
    bullets: [
      'BudgetReservation rows hold estimated cost before the adapter runs and settle the actual cost after.',
      'SELECT + INSERT serialised under BEGIN IMMEDIATE and a per-user asyncio.Lock; 10 concurrent $1.20 refunds against a $10 cap yield exactly 8 successes.',
      'Per-tenant rate buckets on (client_id, user_id); Redis-backed when available, in-process fallback documented.',
      'Replays of an already-settled idempotent execution skip reservation — no double-counting on retry.',
    ],
  },
  {
    icon: ScrollText, title: 'Policy engine',
    desc: 'Rules evaluated on every tool call inside one pipeline. Denials and escalations are recorded, not raised — so the ledger always shows the authorisation decision that was made.',
    bullets: [
      'Policy evaluated between schema validation and budget reservation — never in front of or behind the pipeline.',
      'Enforcement actions: allow, log, pause (escalate), block — set per policy.',
      'Server-side tool grants (allow / require_approval / deny) provide a second, per-user gate in front of policy.',
      'Policies are API-driven today — a visual builder is not shipped.',
    ],
  },
  {
    icon: ShieldCheck, title: 'Runtime-enforcement policy packs',
    desc: 'Pre-built policy templates aligned to the language of EU AI Act, NIST AI RMF, ISO 42001, SOC 2, and GDPR. Deploying a pack creates policies the runtime engine actually enforces — it does not file attestations for you.',
    bullets: [
      'POST /api/governance/policy-packs/{key}/deploy materialises templates into GovernancePolicy rows; undeploy removes them.',
      'Runtime-only, Stryda-specific packs (cost governance, agent safety) use the same mechanism.',
      'Not an evidence-collection engine and not an attestation generator — see "What we don\'t claim".',
    ],
  },
];

const CAPS = [
  { icon: Layers, t: 'AI System Registry', d: 'Catalog every AI system with owner, department, and risk level.' },
  { icon: AlertTriangle, t: 'Risk Assessment', d: 'Score systems on bias, privacy, operational, and regulatory risk.' },
  { icon: FileSearch, t: 'Hash-chained audit trail', d: 'Per-user SHA-256 chain over every authorisation decision. Verify endpoint returns the first bad row.' },
  { icon: Scale, t: 'Ledger export with integrity hash', d: 'Export the ledger as JSON or CSV with its integrity hash. Attestation templates are not shipped.' },
  { icon: Eye, t: 'Audit-boundary redaction', d: 'Schema-driven redaction at the ledger write. x-sensitive fields + regex pack (PAN, SSN, email, phone, JWT, api-keys).' },
  { icon: Lock, t: 'Per-user tool grants', d: 'allow / require_approval / deny per tool per user. tools/list hides denied tools; tools/call re-checks server-side.' },
  { icon: Activity, t: 'Idempotent execution', d: 'Write tools require an idempotency key. Same key + same args + succeeded replays the stored result.' },
  { icon: Users, t: 'HMAC-signed callbacks', d: 'HTTPS-only, registered allowlist, DNS re-resolved at send time, HMAC-SHA256 per body.' },
  { icon: Shield, t: 'BYOK with encrypted storage', d: 'Provider API keys Fernet-encrypted at rest in UserProviderKey. Decrypted only at proxy-call time.' },
];

export default function FeaturesPage() {
  useEffect(() => {
    document.title = 'Features — Stryda AI Agent Governance';
    // Scroll to hash after content loads
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (window.location.hash) {
      timer = setTimeout(() => {
        const el = document.querySelector(window.location.hash);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    }
    return () => {
      if (timer) clearTimeout(timer);
      document.title = 'Stryda — AI Agent Accountability Platform';
    };
  }, []);
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="fp-hero">
        <R><p className="h-tag">Features</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Governance that runs at tool-call time</h1></R>
        <R d={80}><p className="fp-sub">Runtime enforcement for AI agents on MCP. Every feature below names the file that backs it — if it is not in the codebase, it is not on this page.</p></R>
      </section>

      {/* Feature rows */}
      <section className="fp-rows">
        {FEATURES.map((f, i) => (
          <R key={f.title} d={i * 40}>
            <div className="fp-row" id={f.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>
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
      <section className="fp-caps" id="platform-capabilities">
        <R><h2 className="sec-h">Platform capabilities</h2></R>
        <div className="fp-caps-grid">
          {CAPS.map((c, i) => (
            <R key={c.t} d={i * 25}>
              <div className="fp-cap" id={c.t.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>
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
          <h2 className="sec-h">Put Stryda between your agents and the tools they call.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/signup" className="btn-p" aria-label="Start onboarding">Start onboarding <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{
  --lp-bg:#FAFAF8;--lp-card-bg:#FFFFFF;--lp-heading:#0C0B09;--lp-text:#3A3832;--lp-subtle:#6B6960;--lp-border:#DDDBD2;--lp-btn-primary-bg:#0C0B09;--lp-btn-primary-text:#FAFAF8;
  background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

/* Buttons */
.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.fp-hero{max-width:680px;margin:0 auto;padding:9rem 2rem 2.5rem;text-align:center}
.fp-sub{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:520px;margin:0 auto}

/* Feature rows */
.fp-rows{max-width:1080px;margin:0 auto;padding:2rem 2rem 3rem;display:flex;flex-direction:column;gap:12px}
.fp-row{display:flex;gap:14px;padding:20px;border:1px solid var(--lp-border);border-radius:10px;background:var(--lp-card-bg);transition:background 0.15s}
.fp-row:hover{background:var(--lp-bg)}
.fp-row-icon{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(59,130,246,0.07);color:var(--lp-heading);flex-shrink:0;margin-top:2px}
.fp-row-body{flex:1;min-width:0}
.fp-row-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:3px}
.fp-row-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin-bottom:8px}
.fp-bullets{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.fp-bullets li{display:flex;align-items:flex-start;gap:7px;font-size:11px;color:var(--lp-text);line-height:1.45}
.fp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Platform caps */
.fp-caps{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.fp-caps-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;background:none}
.fp-caps-grid>div{display:flex}
@media(max-width:600px){.fp-caps-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.fp-caps-grid{grid-template-columns:1fr}}
.fp-cap{background:var(--lp-card-bg);padding:16px 14px;transition:all 0.15s;border-radius:10px;border:1px solid var(--lp-border);width:100%;display:flex;flex-direction:column}
.fp-cap:hover{border-color:var(--lp-subtle);box-shadow:0 2px 8px rgba(0,0,0,0.04)}
.fp-cap-icon{color:var(--lp-subtle);margin-bottom:6px}
.fp-cap-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.fp-cap-d{font-size:11px;color:var(--lp-text);line-height:1.45}
`;
