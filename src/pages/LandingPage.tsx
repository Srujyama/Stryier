import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

// React landing fallback. The authoritative marketing site is Astro under
// /marketing (see .claude/ASTRO_MIGRATION_A2.md). Astro serves "/" first via
// backend/main.py's spa_fallback resolution; this React page only renders
// when the Astro build is missing. It intentionally mirrors the Astro
// homepage's message so a stale deploy doesn't embarrass us with an older
// pitch. Every claim here is grounded in a file under backend/.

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

const LIFECYCLE = [
  { n: '1', t: 'Authenticate', d: 'Argon2id bearer lookup, prefix-indexed. Plaintext tokens are never stored.', ref: 'mcp_auth.py' },
  { n: '2', t: 'Validate', d: 'Draft 2020-12 JSON Schema. additionalProperties: false enforced at boot.', ref: 'mcp/pipeline.py' },
  { n: '3', t: 'Idempotency', d: 'Write tools claim a slot keyed on (user, key). Duplicates replay.', ref: 'idempotency.py' },
  { n: '4', t: 'Policy', d: 'User grants then policy rules. Denials and escalations are recorded.', ref: 'mcp/policy.py' },
  { n: '5', t: 'Budget', d: 'Reserve the estimated cost under BEGIN IMMEDIATE. Over-cap rejects first.', ref: 'budget_service.py' },
  { n: '6', t: 'Execute', d: 'Adapter sees raw args. Failures release the hold; exceptions are audited.', ref: 'mcp/pipeline.py' },
  { n: '7', t: 'Audit', d: 'Redacted input + outcome written to a per-user hash chain.', ref: 'mcp/audit.py' },
];

const GUARANTEES = [
  {
    title: 'Hardened MCP control plane',
    summary: 'Every tool call lands on one pipeline. No adapter is reachable except through it.',
    bullets: [
      'Argon2id bearer hashing — a DB dump yields no usable credential.',
      'Prefix-indexed lookup with rotation + per-user tool grants (allow / require_approval / deny).',
      'Two tools, one contract: stryda.check_action (authorize) + stryda.record_outcome (attest).',
    ],
    code: 'backend/mcp_auth.py · backend/mcp_server.py · backend/mcp/pipeline.py',
  },
  {
    title: 'Tamper-evident governance ledger',
    summary: 'Every authorization decision lands on a per-user SHA-256 hash chain.',
    bullets: [
      'previous_hash links each row to the prior row in the same user chain.',
      'GET /api/ledger/verify walks the chain and returns the first bad row id.',
      'Audit writes open their own AsyncSession; commit failure spills to a JSONL retry queue.',
    ],
    code: 'backend/ledger_verify.py · backend/mcp/audit.py',
  },
  {
    title: 'Safe execution under concurrency',
    summary: 'Write tools require an idempotency key. Duplicates replay the stored outcome.',
    bullets: [
      'IdempotentExecution row claimed before the adapter runs; state machine enforced.',
      'Same key + different args → 409 idempotency_key_conflict.',
      'Approval resume re-enters the pipeline with a server-only marker; scrubbed from client params.',
    ],
    code: 'backend/idempotency.py · backend/mcp/pipeline.py · backend/routes_approvals.py',
  },
  {
    title: 'Budget + rate enforcement, concurrency-safe',
    summary: 'Reserve-then-settle accounting. Concurrent calls cannot over-spend a cap.',
    bullets: [
      'BudgetReservation rows with held → settled / released / expired states.',
      'SELECT + INSERT serialised under BEGIN IMMEDIATE and a per-user asyncio.Lock.',
      'Per-tenant rate buckets on (client_id, user_id); Redis-backed with in-process fallback.',
    ],
    code: 'backend/budget_service.py · backend/rate_limit.py',
  },
  {
    title: 'Secure boundaries in and out',
    summary: 'Inputs are schema-validated. Outputs are HMAC-signed to a registered allowlist.',
    bullets: [
      'Request body capped at 256 KB; JSON depth capped at 16 before parsing.',
      'Outbound callbacks: HTTPS-only, private-IP blocklist, DNS re-resolved at send time, HMAC-SHA256.',
      'Schema-driven redaction at the audit/ledger boundary — adapters still receive raw values.',
    ],
    code: 'backend/callback_client.py · backend/redaction.py · backend/mcp/pipeline.py',
  },
];

const DEEP_LINKS = [
  { href: '/product', eyebrow: 'PRODUCT', title: 'One pipeline between agent and API', d: 'Anatomy of a single tool call, with file pointers.' },
  { href: '/security', eyebrow: 'SECURITY', title: 'Secure by construction', d: 'Threat → control mapping a reviewer can read in a minute.' },
  { href: '/governance', eyebrow: 'GOVERNANCE', title: 'A ledger that proves itself', d: 'Verify the chain with one GET. No dashboard to trust.' },
];

const NOT_CLAIMED = [
  { t: 'Live reasoning traces', d: 'Tables exist (AgentTrace, ReasoningSpan) but capture points are not wired into the pipeline yet.' },
  { t: 'Kill switches', d: 'Policy denial and human escalation exist. A universal "halt everything for user X" does not.' },
  { t: 'SOC 2-ready exports', d: 'Ledger export with integrity hash is shipped. Formal SOC 2 attestation templates are not.' },
];

export default function LandingPage() {
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      <section className="h">
        <R><p className="h-tag">MCP-native control plane · two tools · one pipeline</p></R>
        <R d={40}>
          <h1 className="h-t">Every AI action,<br/><span className="h-g">authorized and auditable.</span></h1>
        </R>
        <R d={80}>
          <p className="h-s">
            Your agents call <code>stryda.check_action</code> to ask permission and
            <code> stryda.record_outcome</code> to report the result. Stryda decides,
            signs, and hash-chains every row. Every call flows through one code path;
            there is no bypass.
          </p>
        </R>
        <R d={100}>
          <div className="h-stats">
            <div className="h-stat"><span className="h-stat-n">Hash-chained</span><span className="h-stat-l">tamper-evident ledger</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><span className="h-stat-n">Single-execution</span><span className="h-stat-l">guarantees under race</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><span className="h-stat-n">HMAC-signed</span><span className="h-stat-l">SSRF-defended callbacks</span></div>
          </div>
        </R>
        <R d={140}>
          <div className="h-c">
            <Link to="/signup" className="btn-p" aria-label="Sign up for free">Sign Up Free <ArrowRight size={14} aria-hidden="true"/></Link>
            <Link to="/login" className="btn-g" aria-label="Sign in to your account">Sign In</Link>
          </div>
        </R>
        <R d={180}>
          <div className="trust-bar">
            <p className="trust-label">Works with the agents you already run</p>
            <div className="trust-logos">
              <span className="trust-logo">Zapier</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">n8n</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">Make</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">Claude Desktop</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">Cursor</span>
            </div>
          </div>
        </R>
      </section>

      <section className="lc-s">
        <R><h2 className="sec-h">What happens when an agent calls a tool</h2></R>
        <R d={40}>
          <p className="lc-sub">Every <code>tools/call</code> RPC lands on one pipeline. Adapters have no other entrypoint — that's the guarantee behind "centralized governance."</p>
        </R>
        <div className="lc-row">
          {LIFECYCLE.map((s, i) => (
            <R key={s.n} d={i * 40}>
              <div className="lc-step">
                <div className="lc-n">{s.n}</div>
                <h3 className="lc-t">{s.t}</h3>
                <p className="lc-d">{s.d}</p>
                <code className="lc-ref">{s.ref}</code>
              </div>
            </R>
          ))}
        </div>
      </section>

      <section className="g-s">
        <R><h2 className="sec-h">Five guarantees, grounded in code</h2></R>
        <R d={40}><p className="g-sub">Each one cites the module it comes from. If it's not in the codebase, it's not on this list.</p></R>
        <div className="g-grid">
          {GUARANTEES.map((g, i) => (
            <R key={g.title} d={i * 40}>
              <article className="g-card">
                <h3 className="g-t">{g.title}</h3>
                <p className="g-sum">{g.summary}</p>
                <ul className="g-bullets">
                  {g.bullets.map(b => (<li key={b}><span className="g-dot" aria-hidden="true"/><span>{b}</span></li>))}
                </ul>
                <code className="g-code">{g.code}</code>
              </article>
            </R>
          ))}
        </div>
      </section>

      <section className="dl-s">
        <R><h2 className="sec-h">Three places to go next</h2></R>
        <div className="dl-grid">
          {DEEP_LINKS.map((c, i) => (
            <R key={c.href} d={i * 40}>
              <Link to={c.href} className="dl-card">
                <span className="dl-eye">{c.eyebrow}</span>
                <h3 className="dl-t">{c.title}</h3>
                <p className="dl-d">{c.d}</p>
                <span className="dl-arrow">Read <ArrowRight size={12} aria-hidden="true"/></span>
              </Link>
            </R>
          ))}
        </div>
      </section>

      <section className="nc-s">
        <R>
          <div className="nc-box">
            <h2 className="sec-h nc-h">What we don't claim</h2>
            <p className="nc-sub">If a capability isn't in the codebase, it isn't on this page. These are on the roadmap, not in production:</p>
            <ul className="nc-list">
              {NOT_CLAIMED.map(item => (
                <li key={item.t}>
                  <span className="nc-dot" aria-hidden="true"/>
                  <div><div className="nc-t">{item.t}</div><div className="nc-d">{item.d}</div></div>
                </li>
              ))}
            </ul>
          </div>
        </R>
      </section>

      <section className="cta">
        <R>
          <h2 className="sec-h">Sit between your agents and the tools they call.</h2>
          <p className="cta-sub">Point your MCP client at Stryda in under ten minutes. Every call from that moment on is authorized, budgeted, and recorded.</p>
          <div className="h-c" style={{marginTop:'1.25rem'}}>
            <Link to="/signup" className="btn-p btn-glow" aria-label="Start onboarding">Start onboarding <ArrowRight size={14} aria-hidden="true"/></Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const CSS = `
.lp{
  --lp-bg:#FAFAF8; --lp-card-bg:#FFFFFF; --lp-heading:#0C0B09;
  --lp-text:#3A3832; --lp-subtle:#6B6960; --lp-border:#DDDBD2;
  --lp-btn-primary-bg:#0C0B09; --lp-btn-primary-text:#FAFAF8;
  --lp-accent:#3b82f6;
  background:var(--lp-bg);color:var(--lp-text);
  font-family:'DM Sans',system-ui,sans-serif;line-height:1.55;
}

.h{max-width:720px;margin:0 auto;padding:7rem 1.25rem 2.5rem;text-align:center}
@media(min-width:640px){.h{padding:9rem 2rem 3rem}}
.h-tag{font-size:12px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.4rem}
.h-t{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.85rem,5vw,3.4rem);font-weight:400;line-height:1.15;letter-spacing:-0.03em;color:var(--lp-heading);margin-bottom:1.2rem}
.h-g{font-style:italic;background:linear-gradient(135deg,#3b82f6,#06b6d4 60%,#7c3aed);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.h-s{font-size:14px;line-height:1.65;color:var(--lp-subtle);max-width:560px;margin:0 auto 2rem}
@media(min-width:640px){.h-s{font-size:15px}}
.h-c{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap}

.trust-bar{margin-top:2.5rem;text-align:center}
.trust-label{font-size:11px;text-transform:uppercase;letter-spacing:0.1em;color:var(--lp-subtle);margin-bottom:0.75rem;font-weight:500}
.trust-logos{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.trust-logo{font-size:13px;font-weight:600;color:var(--lp-subtle);opacity:0.6}
.trust-dot{width:3px;height:3px;border-radius:50%;background:var(--lp-subtle);opacity:0.3}

.h-stats{display:flex;align-items:center;justify-content:center;gap:14px;margin-bottom:2.5rem;flex-wrap:wrap}
@media(min-width:640px){.h-stats{gap:24px}}
.h-stat{text-align:center}
.h-stat-n{display:block;font-size:20px;font-weight:700;color:var(--lp-heading);font-family:'Instrument Serif',Georgia,serif}
@media(min-width:640px){.h-stat-n{font-size:22px}}
.h-stat-l{font-size:10px;color:var(--lp-subtle);text-transform:uppercase;letter-spacing:0.06em;margin-top:2px}
.h-stat-div{width:1px;height:32px;background:var(--lp-border)}
@media(max-width:500px){.h-stat-div{display:none}}

.btn-p{display:inline-flex;align-items:center;gap:7px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:14px;padding:11px 24px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-glow{box-shadow:0 0 24px rgba(59,130,246,0.12)}
.btn-g{font-size:14px;color:var(--lp-text);text-decoration:none;padding:11px 20px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.35rem,2.5vw,1.75rem);font-weight:400;line-height:1.25;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1rem}

.lc-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem}
@media(min-width:640px){.lc-s{padding:4rem 2rem}}
.lc-sub{text-align:center;font-size:13px;color:var(--lp-subtle);max-width:560px;margin:0 auto 2rem;line-height:1.65}
.lc-sub code{font-family:'JetBrains Mono',monospace;font-size:12px;background:var(--lp-card-bg);padding:1px 6px;border-radius:4px;border:1px solid var(--lp-border)}
.lc-row{display:grid;gap:10px;grid-template-columns:repeat(2,1fr);margin-top:1rem}
@media(min-width:900px){.lc-row{grid-template-columns:repeat(7,1fr);gap:8px}}
@media(min-width:640px) and (max-width:899px){.lc-row{grid-template-columns:repeat(3,1fr)}}
.lc-row>div{display:flex}
.lc-step{background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:10px;padding:14px 12px;display:flex;flex-direction:column;gap:6px;width:100%}
.lc-n{width:22px;height:22px;border-radius:50%;background:rgba(59,130,246,0.08);color:var(--lp-heading);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;font-family:'JetBrains Mono',monospace}
.lc-t{font-size:13px;font-weight:600;color:var(--lp-heading);margin:0}
.lc-d{font-size:11px;color:var(--lp-text);line-height:1.45;margin:0}
.lc-ref{margin-top:auto;font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--lp-subtle);background:var(--lp-bg);border:1px solid var(--lp-border);border-radius:4px;padding:2px 6px;align-self:flex-start}

.g-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem}
@media(min-width:640px){.g-s{padding:4rem 2rem}}
.g-sub{text-align:center;font-size:13px;line-height:1.65;color:var(--lp-subtle);max-width:520px;margin:0 auto 2rem}
.g-grid{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:800px){.g-grid{grid-template-columns:1fr 1fr}}
.g-grid>div{display:flex}
.g-card{background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:10px;padding:1.5rem 1.5rem 1.25rem;display:flex;flex-direction:column;gap:12px;width:100%}
.g-t{font-family:'Instrument Serif',Georgia,serif;font-weight:400;font-size:20px;line-height:1.2;color:var(--lp-heading);margin:0}
.g-sum{font-size:13px;color:var(--lp-text);line-height:1.55;margin:0}
.g-bullets{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}
.g-bullets li{display:flex;gap:8px;align-items:flex-start;font-size:12px;color:var(--lp-text);line-height:1.5}
.g-dot{width:6px;height:6px;border-radius:50%;background:var(--lp-accent);margin-top:7px;flex-shrink:0}
.g-code{font-family:'JetBrains Mono',monospace;font-size:10.5px;color:var(--lp-subtle);background:var(--lp-bg);border:1px solid var(--lp-border);border-radius:4px;padding:4px 8px;align-self:flex-start;word-break:break-word}

.dl-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem 2rem}
@media(min-width:640px){.dl-s{padding:4rem 2rem 3rem}}
.dl-grid{display:grid;grid-template-columns:1fr;gap:12px;margin-top:1.5rem}
@media(min-width:720px){.dl-grid{grid-template-columns:repeat(3,1fr)}}
.dl-grid>div{display:flex}
.dl-card{display:flex;flex-direction:column;gap:8px;background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:12px;padding:1.25rem 1.25rem 1rem;transition:all 0.15s;color:inherit;text-decoration:none;width:100%}
.dl-card:hover{border-color:rgba(59,130,246,0.4);transform:translateY(-2px);box-shadow:0 6px 18px rgba(59,130,246,0.08)}
.dl-eye{font-family:'JetBrains Mono',monospace;font-size:10.5px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-accent);font-weight:700}
.dl-t{font-family:'Instrument Serif',Georgia,serif;font-weight:400;font-size:20px;line-height:1.25;color:var(--lp-heading);margin:0}
.dl-d{font-size:12.5px;color:var(--lp-text);line-height:1.55;margin:0}
.dl-arrow{margin-top:auto;display:inline-flex;align-items:center;gap:6px;font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--lp-accent);padding-top:8px}

.nc-s{padding:1rem 1.25rem 3rem}
@media(min-width:640px){.nc-s{padding:2rem 2rem 4rem}}
.nc-box{max-width:820px;margin:0 auto;background:var(--lp-card-bg);border:1px dashed var(--lp-border);border-radius:12px;padding:2rem 1.75rem}
.nc-h{text-align:left;margin-bottom:0.25rem}
.nc-sub{font-size:13px;color:var(--lp-subtle);line-height:1.6;margin:0 0 1rem}
.nc-list{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:14px}
.nc-list li{display:flex;gap:12px;align-items:flex-start}
.nc-dot{width:8px;height:8px;border-radius:50%;background:var(--lp-subtle);opacity:0.4;margin-top:7px;flex-shrink:0}
.nc-t{font-size:13px;font-weight:600;color:var(--lp-heading);margin:0 0 3px}
.nc-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin:0}

.cta{padding:4rem 1.25rem;text-align:center;border-top:1px solid var(--lp-border)}
@media(min-width:640px){.cta{padding:5rem 2rem}}
.cta-sub{font-size:13px;color:var(--lp-subtle);line-height:1.65;max-width:560px;margin:0 auto}
`;
