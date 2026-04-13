import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Check, X, Key, Shield, DollarSign, Cpu, GitBranch, Zap, Bot, Brain, Code, Lock, FileSearch, Activity } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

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

export default function LandingPage() {
  const { guestLogin, loading, error, user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => { if (user?.isGuest) navigate('/dashboard'); }, [user, navigate]);

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="h">
        <R><p className="h-tag">AI Workflow Engine</p></R>
        <R d={40}>
          <h1 className="h-t">Build AI workflows.<br/><span className="h-g">Keep humans in control.</span></h1>
        </R>
        <R d={80}>
          <p className="h-s">Approval gates, per-run cost caps, and BYOK.<br className="hide-m"/> Ship automations your team can trust.</p>
        </R>
        <R d={120}>
          <div className="h-c">
            <button onClick={() => guestLogin()} disabled={loading} className="btn-p" aria-label={loading ? 'Loading demo' : 'Start building with a free demo'}>{loading ? 'Loading...' : 'Start Building'} <ArrowRight size={14} aria-hidden="true"/></button>
            <Link to="/login" className="btn-g" aria-label="Sign in to your account">Sign In</Link>
          </div>
        </R>
        {error && <p className="h-err">{error}</p>}
      </section>

      {/* Product UI */}
      <section className="ui-s">
        <R>
          <div className="ui-frame" aria-hidden="true">
            <div className="ui-bar"><div className="ui-dots"><i/><i/><i/></div><span className="ui-url">stryda.ai/workflows/lead-qualifier</span></div>
            <div className="ui-body">
              <div className="ui-sidebar">
                <div className="ui-sb-h">Nodes</div>
                {['Trigger','AI Action','Approval','Condition','Output'].map(n=>(
                  <div key={n} className="ui-sb-item">{n}</div>
                ))}
              </div>
              <div className="ui-canvas">
                <div className="ui-flow">
                  {[
                    { icon: Zap, l: 'Webhook', s: '/inbound-leads', c: '#22c55e', st: 'completed' },
                    { icon: Cpu, l: 'Score Lead', s: 'Claude Sonnet 4 · $0.015', c: '#8b5cf6', st: 'completed' },
                    { icon: Shield, l: 'Approve', s: 'Waiting · Slack #sales', c: '#f59e0b', st: 'waiting' },
                    { icon: GitBranch, l: 'Route to CRM', s: 'If approved', c: '#3b82f6', st: 'pending' },
                  ].map((n,i)=>(
                    <div key={n.l} className="ui-node-wrap">
                      <div className={`ui-node ui-node-${n.st}`}>
                        <div className="ui-node-dot" style={{background:n.c}}/>
                        <div className="ui-node-icon" style={{color:n.c}}><n.icon size={14}/></div>
                        <div><div className="ui-node-l">{n.l}</div><div className="ui-node-s">{n.s}</div></div>
                      </div>
                      {i<3 && <div className="ui-edge"/>}
                    </div>
                  ))}
                </div>
              </div>
              <div className="ui-panel">
                <div className="ui-panel-h">Run #f8a3c1</div>
                <div className="ui-panel-row"><span>Status</span><span className="ui-badge-w">Waiting approval</span></div>
                <div className="ui-panel-row"><span>Cost</span><span>$0.015</span></div>
                <div className="ui-panel-row"><span>Tokens</span><span>412 → 318</span></div>
                <div className="ui-panel-row"><span>Model</span><span>claude-sonnet-4</span></div>
                <div className="ui-panel-row"><span>Duration</span><span>1.4s</span></div>
              </div>
            </div>
          </div>
        </R>
      </section>

      {/* Pillars */}
      <section className="p-s">
        {[
          { Icon: Key, t: 'Bring your own keys', b: 'Use your Anthropic, OpenAI, or Google keys. No markup. Encrypted at rest with Fernet.' },
          { Icon: Shield, t: 'Human-in-the-loop', b: 'Approval gates on any step. Slack & email notifications. Timeout policies.' },
          { Icon: DollarSign, t: 'Cost control', b: 'Per-run, daily, and monthly budgets. Real-time token tracking. Kill switch.' },
          { Icon: Lock, t: 'AI Governance', b: 'Guardrails, permission scopes, sandbox mode, and kill switches per agent.' },
          { Icon: FileSearch, t: 'Audit trail', b: 'Immutable logs of every AI decision, approval, and action. Compliance-ready.' },
          { Icon: Activity, t: 'Run monitoring', b: 'Real-time execution logs. Per-node cost breakdown. Error tracking with Sentry.' },
        ].map((p,i)=>(
          <R key={p.t} d={i*50}>
            <div className="p-card">
              <div className="p-icon"><p.Icon size={18} aria-hidden="true"/></div>
              <h3 className="p-t">{p.t}</h3>
              <p className="p-b">{p.b}</p>
            </div>
          </R>
        ))}
      </section>

      {/* How it works */}
      <section className="hw-s">
        <R><h2 className="sec-h">How it works</h2></R>
        <div className="hw-row">
          {[
            { n: '1', t: 'Build', d: 'Drag nodes onto the canvas. Connect triggers, AI steps, conditions, and actions.' },
            { n: '2', t: 'Control', d: 'Add approval gates, set per-run budgets, configure notifications.' },
            { n: '3', t: 'Ship', d: 'Deploy with one click. Monitor runs, costs, and approvals in real-time.' },
          ].map((s,i)=>(
            <R key={s.n} d={i*50}>
              <div className="hw-step">
                <div className="hw-n">{s.n}</div>
                <h3 className="hw-t">{s.t}</h3>
                <p className="hw-d">{s.d}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Models */}
      <section className="m-s">
        <R>
          <div className="m-strip">
            {['Claude Sonnet 4', 'Claude Opus 4', 'GPT-4.1', 'GPT-4o', 'Gemini 2.5 Pro', 'Gemini 2.5 Flash', 'o3-mini', 'Claude Haiku'].map(m=>(
              <span key={m} className="m-tag">{m}</span>
            ))}
          </div>
          <p className="m-sub">22 models across Anthropic, OpenAI, and Google. Bring your own keys.</p>
        </R>
      </section>

      {/* Features */}
      <section className="f-s">
        <R><h2 className="sec-h">Everything in the box</h2></R>
        <div className="f-grid">
          {[
            { icon: GitBranch, t: 'Visual Workflow Builder', d: 'Drag-and-drop. Triggers, AI, conditions, actions.' },
            { icon: Bot, t: 'Autonomous Agents', d: 'ReAct agents with tool use, memory, guardrails.' },
            { icon: Cpu, t: 'Chatbot Builder', d: 'Embed AI chatbots. Custom instructions, knowledge base.' },
            { icon: Brain, t: 'Agent Memory', d: 'Persistent across runs. Tag, search, scope per workflow.' },
            { icon: Code, t: 'API & Webhooks', d: 'Trigger via HTTP. Full REST API. Custom endpoints.' },
            { icon: Zap, t: '200+ Integrations', d: 'Slack, Gmail, Notion, HubSpot, Salesforce, GitHub.' },
          ].map((f,i)=>(
            <R key={f.t} d={i*30}>
              <div className="f-item">
                <f.icon size={15} className="f-icon" aria-hidden="true"/>
                <div><div className="f-t">{f.t}</div><div className="f-d">{f.d}</div></div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Compare */}
      <section className="c-s">
        <R><h2 className="sec-h">How we compare</h2></R>
        <R d={60}>
          <div className="c-wrap">
            <table className="c-tbl" role="table" aria-label="Feature comparison between Stryda, Zapier, and n8n">
              <thead><tr>
                <th scope="col" className="c-th" style={{width:'40%'}}>Capability</th>
                <th scope="col" className="c-th c-thc" style={{width:'15%'}}>Zapier</th>
                <th scope="col" className="c-th c-thc" style={{width:'15%'}}>n8n</th>
                <th scope="col" className="c-th c-thc c-ths" style={{width:'15%'}}>Stryda</th>
              </tr></thead>
              <tbody>
                {([
                  ['AI-native workflows', false, false, true],
                  ['Human approval gates', false, false, true],
                  ['Per-run cost tracking', false, false, true],
                  ['BYOK (bring your own keys)', false, false, true],
                  ['AI governance & guardrails', false, false, true],
                  ['Audit trail', false, false, true],
                  ['Self-hostable', false, true, true],
                  ['Visual builder', true, true, true],
                ] as [string, boolean, boolean, boolean][]).map(([f, z, n, s])=>(
                  <tr key={f} className="c-tr">
                    <th scope="row" className="c-td">{f}</th>
                    <td className="c-td c-tdc">{z ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{n ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc c-tds"><Check size={14} className="c-ck" aria-hidden="true"/><span className="sr-only">Yes</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Start free. No credit card.</h2>
          <div className="h-c" style={{marginTop:'1.5rem'}}>
            <button onClick={() => guestLogin()} disabled={loading} className="btn-p btn-glow" aria-label={loading ? 'Loading demo' : 'Get started with a free demo'}>{loading ? 'Loading...' : 'Get Started'} <ArrowRight size={14} aria-hidden="true"/></button>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const CSS = `
.lp{background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

/* Hero */
.h{max-width:800px;margin:0 auto;padding:9rem 2rem 2.5rem;text-align:center}
.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.h-t{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(2rem,5vw,3.4rem);font-weight:400;line-height:1.1;letter-spacing:-0.03em;color:var(--lp-heading);margin-bottom:1rem}
.h-g{font-style:italic;background:linear-gradient(135deg,#a78bfa,#38bdf8 60%,#fbbf24);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.h-s{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:520px;margin:0 auto 1.75rem}
.hide-m{display:inline}@media(max-width:500px){.hide-m{display:none}}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.h-err{color:#f87171;font-size:13px;margin-top:1rem}

/* Buttons */
.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06)}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-p:disabled{opacity:0.5;cursor:not-allowed}
.btn-glow{box-shadow:0 0 24px rgba(139,92,246,0.08)}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

/* Product UI */
.ui-s{max-width:1200px;margin:0 auto;padding:0 2rem 4rem}
.ui-frame{border:1px solid var(--lp-border);border-radius:12px;overflow:hidden;background:var(--lp-card-bg);box-shadow:0 2px 20px rgba(0,0,0,0.04)}
.ui-bar{display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--lp-border);background:var(--lp-bg)}
.ui-dots{display:flex;gap:4px}.ui-dots i{width:8px;height:8px;border-radius:50%;background:var(--lp-border);display:block}
.ui-url{font-size:10px;color:var(--lp-subtle);font-family:monospace}
.ui-body{display:flex;min-height:260px}

.ui-sidebar{width:140px;border-right:1px solid var(--lp-border);padding:12px 10px;flex-shrink:0}
.ui-sb-h{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);margin-bottom:8px}
.ui-sb-item{font-size:11px;color:var(--lp-text);padding:5px 8px;border-radius:5px;margin-bottom:2px;cursor:default;transition:background 0.15s}
.ui-sb-item:hover{background:var(--lp-border)}

.ui-canvas{flex:1;padding:24px 20px;display:flex;align-items:center;justify-content:center}
.ui-flow{display:flex;align-items:center;gap:0;flex-wrap:wrap;justify-content:center}
.ui-node-wrap{display:flex;align-items:center}
.ui-node{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:8px;border:1px solid var(--lp-border);background:var(--lp-bg);position:relative}
.ui-node-completed{border-color:rgba(34,197,94,0.2)}
.ui-node-waiting{border-color:rgba(245,158,11,0.3);box-shadow:0 0 12px rgba(245,158,11,0.06)}
.ui-node-pending{opacity:0.5}
.ui-node-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0}
.ui-node-icon{flex-shrink:0}
.ui-node-l{font-size:11px;font-weight:600;color:var(--lp-heading);line-height:1.2}
.ui-node-s{font-size:9px;color:var(--lp-subtle);line-height:1.3}
.ui-edge{width:20px;height:1px;background:var(--lp-border);flex-shrink:0}

.ui-panel{width:160px;border-left:1px solid var(--lp-border);padding:12px 10px;flex-shrink:0}
.ui-panel-h{font-size:10px;font-weight:600;color:var(--lp-heading);margin-bottom:10px;font-family:monospace}
.ui-panel-row{display:flex;justify-content:space-between;font-size:10px;padding:4px 0;border-bottom:1px solid var(--lp-border)}
.ui-panel-row span:first-child{color:var(--lp-subtle)}
.ui-panel-row span:last-child{color:var(--lp-heading);font-weight:500;font-family:monospace;font-size:9px}
.ui-panel-row:last-child{border-bottom:none}
.ui-badge-w{background:rgba(245,158,11,0.1);color:#d97706;padding:1px 6px;border-radius:4px;font-size:9px;font-weight:500;font-family:inherit}

@media(max-width:700px){
  .ui-sidebar,.ui-panel{display:none}
  .ui-flow{flex-direction:column;gap:6px}
  .ui-edge{width:1px;height:12px}
}

/* Pillars */
.p-s{max-width:1200px;margin:0 auto;padding:3rem 2rem 4rem;display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
.p-card{background:var(--lp-card-bg);padding:1.75rem 1.5rem;transition:background 0.15s}
.p-card:hover{background:var(--lp-bg)}
.p-icon{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(139,92,246,0.07);color:var(--lp-heading);margin-bottom:12px}
.p-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.p-b{font-size:12px;color:var(--lp-text);line-height:1.55}
@media(max-width:700px){.p-s{grid-template-columns:1fr}}

/* How it works */
.hw-s{max-width:1200px;margin:0 auto;padding:3rem 2rem}
.hw-row{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden;margin-top:1.5rem}
.hw-step{background:var(--lp-card-bg);padding:1.5rem 1.25rem;text-align:center}
.hw-n{width:28px;height:28px;border-radius:50%;background:rgba(139,92,246,0.08);color:var(--lp-heading);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;margin:0 auto 10px}
.hw-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.hw-d{font-size:11px;color:var(--lp-text);line-height:1.5}
@media(max-width:600px){.hw-row{grid-template-columns:1fr}}

/* Models strip */
.m-s{max-width:1200px;margin:0 auto;padding:2rem 2rem;text-align:center}
.m-strip{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:8px}
.m-tag{font-size:11px;padding:4px 10px;border-radius:6px;border:1px solid var(--lp-border);color:var(--lp-text);font-family:monospace;background:var(--lp-card-bg)}
.m-sub{font-size:11px;color:var(--lp-subtle)}

/* Features */
.f-s{max-width:1200px;margin:0 auto;padding:3rem 2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.f-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0}
.f-item{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border:0.5px solid var(--lp-border);transition:background 0.1s}
.f-item:hover{background:var(--lp-card-bg)}
.f-icon{color:var(--lp-subtle);margin-top:1px;flex-shrink:0}
.f-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:1px}
.f-d{font-size:11px;color:var(--lp-text);line-height:1.45}
@media(max-width:768px){.f-grid{grid-template-columns:1fr 1fr}}
@media(max-width:500px){.f-grid{grid-template-columns:1fr}}

/* Compare */
.c-s{max-width:900px;margin:0 auto;padding:3rem 2rem}
.c-wrap{border:1px solid var(--lp-border);border-radius:10px;overflow:hidden;background:var(--lp-card-bg);margin-top:1rem}
.c-tbl{width:100%;border-collapse:collapse;font-size:13px}
.c-th{padding:10px 14px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);border-bottom:1px solid var(--lp-border);text-align:left}
.c-thc{text-align:center;width:18%}
.c-ths{color:var(--lp-heading);background:rgba(139,92,246,0.04)}
.c-tr{transition:background 0.1s}.c-tr:hover{background:rgba(139,92,246,0.02)}
.c-td{padding:9px 14px;border-bottom:1px solid var(--lp-border);color:var(--lp-heading);font-size:12px}
.c-tdc{text-align:center}
.c-tds{background:rgba(139,92,246,0.03)}
.c-tr:last-child .c-td{border-bottom:none}
.c-x{color:var(--lp-subtle);opacity:0.25}
.c-ck{color:#8b5cf6}
.c-ck-m{color:var(--lp-subtle);opacity:0.5}

/* CTA */
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}
`;
