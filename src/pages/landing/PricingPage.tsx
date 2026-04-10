import { useState, useEffect, useRef } from 'react';
import { Check, ArrowRight, Zap, Sparkles, Brain, Shield, BarChart3, Users, Palette, HeadphonesIcon, ChevronDown, CircleDot } from 'lucide-react';
import { Link } from 'react-router-dom';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setV(true); obs.disconnect(); } }, { threshold: 0.08 });
    obs.observe(el); return () => obs.disconnect();
  }, []);
  return { ref, v };
}
function R({ children, delay = 0, className = '' }: { children: React.ReactNode; delay?: number; className?: string }) {
  const { ref, v } = useReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: v ? 1 : 0,
      transform: v ? 'translateY(0)' : 'translateY(20px)',
      transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

const PLANS = [
  {
    name:'Free', monthly:0, desc:'get started',
    features:['100 tasks/month','5 workflows','3 AI models','1 chatbot','1 agent','Community support'],
    highlight:false, accent:'#a1a1aa',
  },
  {
    name:'Cloud', monthly:null, desc:'pay for what you use',
    features:['$0.01 per task','Unlimited workflows','22 AI models','Unlimited chatbots & agents','Unlimited tables & forms','Priority support','$5 minimum/mo'],
    highlight:true, accent:'#8b5cf6',
  },
  {
    name:'Self-Hosted', monthly:10, desc:'run on your servers',
    features:['Unlimited tasks','Full source access','Docker deploy','Your infrastructure','Your data','Bring your own AI keys','Community support'],
    highlight:false, accent:'#a1a1aa',
  },
  {
    name:'Enterprise', monthly:null, desc:'managed + support',
    features:['Everything in Cloud or Self-Hosted','We deploy on your cloud','White-label','HIPAA / SOC2 ready','Custom domain','Dedicated support','SLA guarantee'],
    highlight:false, accent:'#a1a1aa',
  },
];

const ADDONS = [
  { name:'Advanced Memory',        price:'$19/mo',       desc:'Pinecone-powered semantic search across all memories. AI finds the most relevant context for every interaction — not just recent entries. Unlimited memory storage.', icon: Brain, color:'#8b5cf6' },
  { name:'Audit Trail & Compliance', price:'$29/mo',     desc:'Immutable activity logs for every action. Compliance export (PDF/CSV). Anomaly detection. Data flow mapping. Configurable retention. SOC 2 / HIPAA ready.', icon: Shield, color:'#6366f1' },
  { name:'Advanced Analytics',     price:'$19/mo',       desc:'Cost breakdown by model, workflow, and team member. Daily spend charts. ROI tracking. Usage forecasting.', icon: BarChart3, color:'#10b981' },
  { name:'Priority Support',       price:'$49/mo',       desc:'2-hour response SLA. Dedicated Slack channel. Screen-share debugging sessions.', icon: HeadphonesIcon, color:'#f59e0b' },
  { name:'White-label',            price:'$29/mo',       desc:'Remove all Stryda branding. Custom domain for chatbot embeds. Your logo on PDFs and emails.', icon: Palette, color:'#ec4899' },
  { name:'Team & Collaboration',   price:'$19/mo',       desc:'Up to 25 team members. Role-based access control. Shared workflows and templates. Team activity feed.', icon: Users, color:'#06b6d4' },
];

const FAQ = [
  { q:'What counts as a task?', a:'A task is one unit of work: one workflow run, one agent action, one chatbot message, or one form submission. Multi-step workflows count as one task regardless of how many nodes they have.' },
  { q:'How does pay-per-task work?', a:'Cloud plan charges $0.01 per task with a $5/month minimum. If you run 200 tasks in a month, you pay $5. If you run 2,000 tasks, you pay $20. No surprise bills — you only pay for what you use.' },
  { q:'What does self-hosted include?', a:'Full source access to the entire platform — frontend, backend, AI service, memory system. Deploy with Docker on any server. $10/month covers the license, updates, and community support. Bring your own AI keys.' },
  { q:'Can I bring my own API key?', a:'Yes. Add your Anthropic, OpenAI, or Google Gemini key in Settings. Your key is encrypted at rest. On self-hosted, you always use your own keys.' },
  { q:'What is the Enterprise plan?', a:'We deploy and maintain Stryda on your cloud (AWS, GCP, Azure). White-labeled with your domain. HIPAA/SOC2 ready. Dedicated support with SLA. Contact us for pricing.' },
  { q:'Can I switch between Cloud and Self-Hosted?', a:'Yes. Your data is portable. Export from Cloud, import to self-hosted (or vice versa). No lock-in.' },
  { q:'Is there a free tier?', a:'Yes. 100 tasks/month, 5 workflows, 3 AI models. No credit card required. Free forever.' },
];

const COMPARE_FEATURES = [
  'AI Workflow Builder',
  'Human-in-the-Loop',
  'Cost Control',
  'Agent Memory',
  'Company Brain (RAG)',
  'Per-task pricing',
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="pp landing-root">
      <style>{PAGE_CSS}</style>
      <div className="grain"/>
      <LandingNav/>

      {/* Hero */}
      <section className="pp-hero">
        <div className="pp-hero-bg"/>
        <div className="pp-hero-glow pp-hero-glow-1"/>
        <div className="pp-hero-glow pp-hero-glow-2"/>
        <R className="pp-hero-inner">
          <p className="pp-eyebrow"><Sparkles size={12} style={{ display:'inline', verticalAlign:'-1px', marginRight:6 }}/>pricing</p>
          <h1 className="pp-h1"><span className="pp-gradient-text">simple, flat pricing.</span><br/><em>no surprises.</em></h1>
          <p className="pp-lead" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>no per-task fees. no metered AI calls. five systems included on every plan.</p>
          {/* Toggle */}
          <div className="pp-toggle">
            <button
              className={`pp-toggle-btn ${!annual ? 'pp-toggle-active' : ''}`}
              onClick={() => setAnnual(false)}
            >Monthly</button>
            <button
              className={`pp-toggle-btn ${annual ? 'pp-toggle-active' : ''}`}
              onClick={() => setAnnual(true)}
            >
              Annual <span className="pp-toggle-badge">-20%</span>
            </button>
          </div>
        </R>
      </section>

      {/* Plans */}
      <section className="pp-plans-section">
        <div className="pp-plans-grid">
          {PLANS.map((plan, i) => {
            const isFree = plan.name === 'Free';
            const isCloud = plan.name === 'Cloud';
            const isSelfHosted = plan.name === 'Self-Hosted';
            const isEnterprise = plan.name === 'Enterprise';
            return (
              <R key={plan.name} delay={i * 70}>
                <div className={`pp-card ${plan.highlight ? 'pp-card-highlight' : ''}`}>
                  {plan.highlight && (
                    <div className="pp-recommended-badge">
                      <Sparkles size={10}/> RECOMMENDED
                    </div>
                  )}
                  <div style={{ marginBottom:8 }}>
                    <p className="pp-plan-name">{plan.name}</p>
                    <p className="pp-plan-desc">{plan.desc}</p>
                  </div>
                  <div className="pp-price-block">
                    {isFree && <><span className="pp-price-dollar">$</span><span className="pp-price">0</span><span className="pp-price-unit">/mo</span></>}
                    {isCloud && <><span className="pp-price-dollar">$</span><span className="pp-price">0.01</span><span className="pp-price-unit">/task</span></>}
                    {isSelfHosted && <><span className="pp-price-dollar">$</span><span className="pp-price">10</span><span className="pp-price-unit">/mo</span></>}
                    {isEnterprise && <span className="pp-price">Custom</span>}
                    {isCloud && <p style={{ fontSize:10, color:'var(--lp-subtle)', marginTop:4 }}>$5/mo minimum</p>}
                  </div>
                  {isEnterprise
                    ? <a href="mailto:info@stryda.ai?subject=Enterprise" className="pp-cta-btn pp-cta-btn-secondary">Contact us</a>
                    : <Link to="/login" className={`pp-cta-btn ${plan.highlight ? 'pp-cta-btn-primary' : 'pp-cta-btn-secondary'}`}>{isFree ? 'Start free' : isCloud ? 'Start building' : 'Get started'}</Link>
                  }
                  <ul className="pp-features">
                    {plan.features.map(f => (
                      <li key={f}>
                        <div className="pp-feature-check" style={{ background: plan.highlight ? 'linear-gradient(135deg,#22c55e,#16a34a)' : '#22c55e' }}>
                          <Check size={9} style={{ color:'#fff', flexShrink:0 }}/>
                        </div>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </R>
            );
          })}
        </div>
      </section>

      {/* vs Competitors */}
      <div className="pp-divider"/>
      <section className="pp-vs">
        <R className="pp-vs-inner">
          <p className="pp-eyebrow" style={{ textAlign:'left' }}>comparison</p>
          <h2 className="pp-h2"><span className="pp-gradient-text">stryda vs. the rest.</span></h2>

          <div className="pp-compare-table">
            <div className="pp-compare-header">
              <div className="pp-compare-feature-col">Feature</div>
              <div className="pp-compare-col pp-compare-dim">Zapier</div>
              <div className="pp-compare-col pp-compare-dim">n8n</div>
              <div className="pp-compare-col pp-compare-dim">Relay</div>
              <div className="pp-compare-col pp-compare-stryda">Stryda</div>
            </div>
            {COMPARE_FEATURES.map((feat, idx) => {
              const checks: Record<string, boolean> = {
                'AI Workflow Builder': true,
                'Human-in-the-Loop': false,
                'Cost Control': false,
                'Agent Memory': false,
                'Company Brain (RAG)': false,
                'Per-task pricing': true,
              };
              const n8nChecks: Record<string, boolean> = {
                'AI Workflow Builder': true,
                'Human-in-the-Loop': false,
                'Cost Control': false,
                'Agent Memory': false,
                'Company Brain (RAG)': false,
                'Per-task pricing': false,
              };
              const relayChecks: Record<string, boolean> = {
                'AI Workflow Builder': true,
                'Human-in-the-Loop': true,
                'Cost Control': false,
                'Agent Memory': false,
                'Company Brain (RAG)': false,
                'Per-task pricing': true,
              };
              return (
                <div key={feat} className={`pp-compare-row ${idx % 2 === 0 ? 'pp-compare-row-alt' : ''}`}>
                  <div className="pp-compare-feature-col">{feat}</div>
                  <div className="pp-compare-col pp-compare-dim">{checks[feat] ? <Check size={14} style={{ color:'var(--lp-subtle)' }}/> : <span style={{ color:'var(--lp-subtle)' }}>--</span>}</div>
                  <div className="pp-compare-col pp-compare-dim">{n8nChecks[feat] ? <Check size={14} style={{ color:'var(--lp-subtle)' }}/> : <span style={{ color:'var(--lp-subtle)' }}>--</span>}</div>
                  <div className="pp-compare-col pp-compare-dim">{relayChecks[feat] ? <Check size={14} style={{ color:'var(--lp-subtle)' }}/> : <span style={{ color:'var(--lp-subtle)' }}>--</span>}</div>
                  <div className="pp-compare-col pp-compare-stryda"><div className="pp-compare-check-yes"><Check size={12} style={{ color:'#fff' }}/></div></div>
                </div>
              );
            })}
            <div className="pp-compare-row pp-compare-row-price">
              <div className="pp-compare-feature-col" style={{ fontWeight:600 }}>Starting price</div>
              <div className="pp-compare-col pp-compare-dim"><span style={{ fontWeight:600, color:'var(--lp-text)' }}>$299+/mo</span></div>
              <div className="pp-compare-col pp-compare-dim"><span style={{ fontWeight:600, color:'var(--lp-text)' }}>$60+/mo</span></div>
              <div className="pp-compare-col pp-compare-dim"><span style={{ fontWeight:600, color:'var(--lp-text)' }}>$138/mo</span></div>
              <div className="pp-compare-col pp-compare-stryda"><span style={{ fontWeight:700, color:'#8b5cf6' }}>$0/mo</span></div>
            </div>
          </div>
        </R>
      </section>

      {/* Overages */}
      <div className="pp-divider"/>
      <section className="pp-overages">
        <R className="pp-overages-inner">
          <div className="pp-overage-icon">
            <Zap size={24} style={{ color:'#f59e0b' }}/>
          </div>
          <h2 className="pp-h2">transparent overages.</h2>
          <p className="pp-lead" style={{ marginBottom:'1.5rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>go over your plan limit? no sudden shutoffs. just flat overage pricing.</p>
          <div className="pp-overage-pill">
            <span className="pp-overage-price">$0.01</span>
            <span style={{ color:'var(--lp-text)', fontSize:14 }}>/run over limit</span>
          </div>
        </R>
      </section>

      {/* Add-ons */}
      <div className="pp-divider"/>
      <section className="pp-addons">
        <R className="pp-addons-header">
          <p className="pp-eyebrow">add-ons</p>
          <h2 className="pp-h2"><span className="pp-gradient-text">customize your plan.</span></h2>
        </R>
        <div className="pp-addons-grid">
          {ADDONS.map((a, i) => (
            <R key={a.name} delay={i * 60}>
              <div className="pp-addon-card" style={{ '--addon-color': a.color } as React.CSSProperties}>
                <div className="pp-addon-accent" style={{ background:`linear-gradient(135deg,${a.color},${a.color}60)` }}/>
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:8, marginBottom:10 }}>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <div className="pp-addon-icon" style={{ background:`${a.color}12`, border:`1px solid ${a.color}20` }}>
                      <a.icon size={16} style={{ color:a.color }}/>
                    </div>
                    <h3 style={{ fontSize:13, fontWeight:600, color:'var(--lp-heading)' }}>{a.name}</h3>
                  </div>
                  <span className="pp-addon-price">{a.price}</span>
                </div>
                <p style={{ fontSize:11, color:'var(--lp-text)', lineHeight:1.6, fontWeight:300 }}>{a.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* How it works */}
      <div className="pp-divider"/>
      <section style={{ padding:'4rem 1.5rem', maxWidth:700, margin:'0 auto' }}>
        <R>
          <h2 style={{ fontSize:'clamp(1.4rem,2.5vw,1.8rem)', fontWeight:400, color:'var(--lp-heading)', marginBottom:'2rem' }}>how pricing works</h2>
        </R>
        <R delay={40}>
          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
            {[
              { q:'Cloud (pay per task)', a:'$0.01 per task. A task = one workflow run, one agent action, one chatbot message, or one form submission. $5/month minimum. No task limits, no workflow limits. You bring your own AI keys — you pay your AI provider directly.' },
              { q:'Self-Hosted ($10/mo)', a:'Run the entire platform on your own servers with Docker. Unlimited tasks, unlimited users. $10/month covers the license and updates. You provide the server and AI keys.' },
              { q:'Enterprise (custom)', a:'We deploy on your AWS/GCP/Azure, white-label it with your domain, maintain it for you. HIPAA/SOC2 ready. For agencies deploying for clients or companies that need managed infrastructure.' },
            ].map(item => (
              <div key={item.q} className="pp-how-card">
                <p style={{ fontSize:14, fontWeight:500, color:'var(--lp-heading)', marginBottom:6 }}>{item.q}</p>
                <p style={{ fontSize:13, color:'var(--lp-text)', lineHeight:1.65 }}>{item.a}</p>
              </div>
            ))}
          </div>
        </R>
      </section>

      {/* FAQ */}
      <div className="pp-divider"/>
      <section className="pp-faq">
        <R className="pp-faq-header">
          <p className="pp-eyebrow">faq</p>
          <h2 className="pp-h2">common questions.</h2>
        </R>
        <div className="pp-faq-list">
          {FAQ.map((f, i) => (
            <R key={f.q} delay={i * 50}>
              <div
                className={`pp-faq-item ${openFaq === i ? 'pp-faq-item-open' : ''}`}
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                <div className="pp-faq-question">
                  <p style={{ fontSize:14, fontWeight:600, color: openFaq === i ? 'var(--lp-heading)' : 'var(--lp-text)', transition:'color 0.3s' }}>{f.q}</p>
                  <ChevronDown size={16} className={`pp-faq-chevron ${openFaq === i ? 'pp-faq-chevron-open' : ''}`}/>
                </div>
                <div className={`pp-faq-answer ${openFaq === i ? 'pp-faq-answer-open' : ''}`}>
                  <p style={{ fontSize:13, color:'var(--lp-text)', lineHeight:1.7, fontWeight:300, paddingTop:12, borderTop:'1px solid var(--lp-border)' }}>{f.a}</p>
                </div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <div className="pp-divider"/>
      <section className="pp-cta">
        <div className="pp-cta-bg"/>
        <R className="pp-cta-inner">
          <h2 className="pp-h2"><span className="pp-gradient-text">start your free trial today.</span></h2>
          <p className="pp-lead" style={{ marginBottom:'2rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>14 days free. no credit card. cancel anytime.</p>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12, justifyContent:'center' }}>
            <Link to="/login" className="pp-btn-primary">
              start free trial <ArrowRight size={14}/>
            </Link>
            <Link to="/how-it-works" className="pp-btn-ghost">
              see how it works
            </Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const PAGE_CSS = `
.pp { background:var(--lp-bg); color:var(--lp-text); font-family:'JetBrains Mono','Fira Code',monospace; overflow-x:hidden; }
.pp ::selection { background:var(--lp-selection-bg); color:var(--lp-selection-color); }
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0; }
.pp-divider { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:1100px; margin:0 auto; }

/* ===== HERO ===== */
.pp-hero { position:relative; padding:8rem 1.5rem 4rem; text-align:left; overflow:hidden; }
.pp-hero-bg { position:absolute; inset:0; background:
  radial-gradient(ellipse 80% 60% at 20% 40%, rgba(139,92,246,0.08) 0%, transparent 70%),
  radial-gradient(ellipse 60% 50% at 80% 30%, rgba(99,102,241,0.06) 0%, transparent 70%); }
.pp-hero-glow { position:absolute; border-radius:50%; filter:blur(80px); pointer-events:none; animation:pp-float 8s ease-in-out infinite; }
.pp-hero-glow-1 { width:500px; height:500px; top:-100px; left:5%; background:rgba(139,92,246,0.1); }
.pp-hero-glow-2 { width:400px; height:400px; top:50px; right:10%; background:rgba(99,102,241,0.07); animation-delay:-4s; animation-direction:reverse; }
@keyframes pp-float {
  0%,100% { transform:translateY(0) scale(1); }
  50% { transform:translateY(-20px) scale(1.05); }
}
.pp-hero-inner { position:relative; z-index:10; max-width:700px; margin:0 auto; }
.pp-eyebrow { font-size:11px; text-transform:lowercase; letter-spacing:0.2em; font-weight:600; color:#8b5cf6; margin-bottom:1.25rem; font-family:'JetBrains Mono','Fira Code',monospace; display:flex; align-items:center; }
.pp-gradient-text { background:linear-gradient(135deg,var(--lp-heading) 0%,#8b5cf6 50%,#6366f1 100%); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
.pp-h1 { font-size:clamp(2.4rem,5vw,4.8rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:var(--lp-heading); margin-bottom:1.25rem; }
.pp-h1 em { font-family:'Instrument Serif',Georgia,serif; font-style:italic; color:#c4b5fd; -webkit-text-fill-color:#c4b5fd; }
.pp-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:400; line-height:1.12; letter-spacing:-0.025em; color:var(--lp-heading); margin-bottom:1rem; }
.pp-lead { font-size:1rem; color:var(--lp-text); line-height:1.72; font-weight:300; max-width:580px; margin:0 auto 1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

/* ===== TOGGLE ===== */
.pp-toggle { display:inline-flex; background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:9999px; padding:4px; margin-top:1.25rem; box-shadow:0 2px 8px rgba(0,0,0,0.06); }
.pp-toggle-btn { padding:9px 20px; border-radius:9999px; font-size:13px; font-weight:500; cursor:pointer; border:none; background:transparent; color:var(--lp-text); transition:all 0.3s cubic-bezier(0.16,1,0.3,1); font-family:'JetBrains Mono','Fira Code',monospace; display:flex; align-items:center; gap:6; }
.pp-toggle-active { background:linear-gradient(135deg,#7c3aed,#6366f1); color:#fff; box-shadow:0 2px 8px rgba(124,58,237,0.3); }
.pp-toggle-badge { font-size:10px; color:#d4d4d8; background:rgba(255,255,255,0.15); padding:2px 7px; borderRadius:6px; border-radius:6px; font-weight:600; }
.pp-toggle-active .pp-toggle-badge { background:rgba(255,255,255,0.2); color:#fff; }

/* ===== PLANS ===== */
.pp-plans-section { padding:4rem 1.5rem 5rem; }
.pp-plans-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:repeat(4,1fr); gap:16px; }
@media(max-width:1000px){ .pp-plans-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:600px){ .pp-plans-grid { grid-template-columns:1fr; } }

.pp-card { border:1px solid var(--lp-border); border-radius:20px; padding:28px 24px; position:relative; transition:transform 0.4s cubic-bezier(0.16,1,0.3,1),box-shadow 0.4s,border-color 0.4s; background:var(--lp-card-bg); }
.pp-card:hover { transform:translateY(-6px); box-shadow:0 20px 40px rgba(0,0,0,0.08); }
.pp-card-highlight { border-color:rgba(124,58,237,0.3); background:rgba(124,58,237,0.03); box-shadow:0 0 80px rgba(124,58,237,0.08),inset 0 1px 0 rgba(124,58,237,0.15); }
.pp-card-highlight::before { content:''; position:absolute; inset:-1px; border-radius:21px; padding:1px; background:linear-gradient(135deg,rgba(124,58,237,0.5),rgba(99,102,241,0.2),rgba(124,58,237,0.5)); -webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0); -webkit-mask-composite:xor; mask-composite:exclude; pointer-events:none; }
.pp-card-highlight:hover { box-shadow:0 20px 60px rgba(124,58,237,0.15),inset 0 1px 0 rgba(124,58,237,0.15); }

.pp-recommended-badge { position:absolute; top:-14px; left:50%; transform:translateX(-50%); background:linear-gradient(135deg,#7c3aed,#6366f1); color:#fff; fontSize:10px; font-size:10px; font-weight:700; padding:5px 16px; border-radius:999px; letter-spacing:0.08em; white-space:nowrap; display:flex; align-items:center; gap:5px; box-shadow:0 4px 12px rgba(124,58,237,0.3); }

.pp-plan-name { font-size:18px; font-weight:700; color:var(--lp-heading); margin-bottom:3px; }
.pp-plan-desc { font-size:12px; color:var(--lp-text); margin-bottom:16px; font-weight:300; }
.pp-price-block { margin-bottom:22px; display:flex; align-items:baseline; flex-wrap:wrap; gap:2px; }
.pp-price-dollar { font-size:20px; font-weight:400; color:var(--lp-subtle); margin-right:1px; }
.pp-price { font-size:40px; font-weight:800; color:var(--lp-heading); letter-spacing:-0.04em; line-height:1; }
.pp-price-unit { font-size:14px; color:var(--lp-text); font-weight:300; margin-left:3px; }

.pp-cta-btn { display:block; width:100%; padding:12px; border-radius:10px; font-weight:600; font-size:13px; text-align:center; text-decoration:none; border:1px solid; margin-bottom:22px; transition:all 0.3s; cursor:pointer; font-family:'JetBrains Mono','Fira Code',monospace; }
.pp-cta-btn-primary { background:linear-gradient(135deg,#7c3aed,#6366f1); color:#fff; border-color:transparent; box-shadow:0 4px 12px rgba(124,58,237,0.25); }
.pp-cta-btn-primary:hover { box-shadow:0 6px 20px rgba(124,58,237,0.35); transform:translateY(-1px); }
.pp-cta-btn-secondary { background:var(--lp-border); color:var(--lp-heading); border-color:var(--lp-shell-border); }
.pp-cta-btn-secondary:hover { border-color:var(--lp-text); }

.pp-features { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:9px; }
.pp-features li { display:flex; align-items:flex-start; gap:9px; font-size:12px; color:var(--lp-text); line-height:1.4; font-weight:300; }
.pp-feature-check { width:16px; height:16px; min-width:16px; border-radius:4px; display:flex; align-items:center; justify-content:center; margin-top:1px; }

/* ===== COMPARISON TABLE ===== */
.pp-vs { padding:5rem 1.5rem; }
.pp-vs-inner { max-width:900px; margin:0 auto; text-align:left; }
.pp-compare-table { margin-top:2rem; border:1px solid var(--lp-border); border-radius:16px; overflow:hidden; background:var(--lp-card-bg); }
.pp-compare-header { display:grid; grid-template-columns:1.5fr repeat(4,1fr); background:var(--lp-shell-bg); border-bottom:1px solid var(--lp-border); }
.pp-compare-header > div { padding:14px 16px; font-size:12px; font-weight:600; color:var(--lp-heading); }
.pp-compare-row { display:grid; grid-template-columns:1.5fr repeat(4,1fr); border-bottom:1px solid var(--lp-border); transition:background 0.2s; }
.pp-compare-row:last-child { border-bottom:none; }
.pp-compare-row:hover { background:var(--lp-shell-bar); }
.pp-compare-row-alt { background:var(--lp-shell-bar); }
.pp-compare-row-alt:hover { background:var(--lp-border); }
.pp-compare-feature-col { padding:12px 16px; font-size:12px; color:var(--lp-text); font-weight:400; display:flex; align-items:center; }
.pp-compare-col { padding:12px 16px; font-size:12px; display:flex; align-items:center; justify-content:center; }
.pp-compare-dim { color:var(--lp-subtle); }
.pp-compare-stryda { background:rgba(139,92,246,0.04); }
.pp-compare-header .pp-compare-stryda { background:rgba(139,92,246,0.08); color:#8b5cf6; }
.pp-compare-check-yes { width:22px; height:22px; border-radius:6px; background:linear-gradient(135deg,#22c55e,#16a34a); display:flex; align-items:center; justify-content:center; }
.pp-compare-row-price { border-top:2px solid var(--lp-border); }
@media(max-width:700px){
  .pp-compare-header,.pp-compare-row { grid-template-columns:1.2fr repeat(4,1fr); }
  .pp-compare-feature-col,.pp-compare-col,.pp-compare-header>div { padding:10px 8px; font-size:11px; }
}

/* ===== OVERAGES ===== */
.pp-overages { padding:5rem 1.5rem; text-align:left; }
.pp-overages-inner { max-width:500px; margin:0 auto; }
.pp-overage-icon { width:52px; height:52px; border-radius:14px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.2); display:flex; align-items:center; justify-content:center; margin-bottom:18px; }
.pp-overage-pill { display:inline-flex; align-items:baseline; gap:10px; background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:18px; padding:22px 36px; box-shadow:0 8px 24px rgba(0,0,0,0.06); }
.pp-overage-price { font-size:2.8rem; font-weight:800; letter-spacing:-0.04em; background:linear-gradient(135deg,var(--lp-heading),#8b5cf6); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }

/* ===== ADD-ONS ===== */
.pp-addons { padding:5rem 1.5rem; }
.pp-addons-header { text-align:left; margin-bottom:2.5rem; }
.pp-addons-grid { max-width:900px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
@media(max-width:700px){ .pp-addons-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:500px){ .pp-addons-grid { grid-template-columns:1fr; } }
.pp-addon-card { position:relative; overflow:hidden; background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:14px; padding:18px; transition:border-color 0.3s,transform 0.4s cubic-bezier(0.16,1,0.3,1),box-shadow 0.4s; }
.pp-addon-card:hover { border-color:var(--lp-text); transform:translateY(-3px); box-shadow:0 16px 32px rgba(0,0,0,0.06); }
.pp-addon-accent { position:absolute; top:0; left:0; right:0; height:3px; opacity:0.6; transition:opacity 0.3s; }
.pp-addon-card:hover .pp-addon-accent { opacity:1; }
.pp-addon-icon { width:32px; height:32px; border-radius:8px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.pp-addon-price { font-size:12px; color:var(--lp-heading); font-family:monospace; font-weight:600; background:var(--lp-shell-bg); border:1px solid var(--lp-border); padding:3px 10px; border-radius:6px; flex-shrink:0; }

/* ===== HOW IT WORKS ===== */
.pp-how-card { background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:12px; padding:1.25rem; transition:border-color 0.3s,transform 0.3s; }
.pp-how-card:hover { border-color:var(--lp-text); transform:translateY(-2px); }

/* ===== FAQ ===== */
.pp-faq { padding:5rem 1.5rem; }
.pp-faq-header { text-align:left; margin-bottom:2.5rem; }
.pp-faq-list { max-width:680px; margin:0 auto; display:flex; flex-direction:column; gap:10px; }
.pp-faq-item { background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:14px; padding:18px 22px; transition:border-color 0.3s,box-shadow 0.3s; cursor:pointer; }
.pp-faq-item:hover { border-color:var(--lp-text); }
.pp-faq-item-open { border-color:rgba(139,92,246,0.3); box-shadow:0 4px 16px rgba(0,0,0,0.04); }
.pp-faq-question { display:flex; align-items:center; justify-content:space-between; gap:16px; }
.pp-faq-chevron { color:var(--lp-subtle); flex-shrink:0; transition:transform 0.35s cubic-bezier(0.16,1,0.3,1),color 0.3s; }
.pp-faq-chevron-open { transform:rotate(180deg); color:#8b5cf6; }
.pp-faq-answer { max-height:0; overflow:hidden; transition:max-height 0.4s cubic-bezier(0.16,1,0.3,1),opacity 0.3s; opacity:0; }
.pp-faq-answer-open { max-height:300px; opacity:1; margin-top:12px; }

/* ===== CTA ===== */
.pp-cta { position:relative; padding:8rem 1.5rem; text-align:left; overflow:hidden; }
.pp-cta-bg { position:absolute; inset:0; background:
  radial-gradient(ellipse 70% 50% at 30% 50%, rgba(139,92,246,0.06) 0%, transparent 70%),
  radial-gradient(ellipse 50% 40% at 70% 60%, rgba(99,102,241,0.05) 0%, transparent 70%); }
.pp-cta-inner { position:relative; z-index:10; max-width:600px; margin:0 auto; }

.pp-btn-primary { display:inline-flex; align-items:center; gap:8px; background:linear-gradient(135deg,#7c3aed,#6366f1); color:#fff; font-weight:600; font-size:15px; padding:14px 30px; border-radius:10px; text-decoration:none; transition:all 0.3s; font-family:'JetBrains Mono','Fira Code',monospace; box-shadow:0 4px 16px rgba(124,58,237,0.25); }
.pp-btn-primary:hover { transform:translateY(-2px); box-shadow:0 8px 24px rgba(124,58,237,0.35); }
.pp-btn-ghost { display:inline-flex; align-items:center; gap:8px; color:var(--lp-btn-ghost-text); font-weight:500; font-size:15px; padding:14px 24px; border-radius:10px; text-decoration:none; border:1px solid var(--lp-btn-ghost-border); transition:all 0.3s; font-family:'JetBrains Mono','Fira Code',monospace; }
.pp-btn-ghost:hover { color:var(--lp-heading); border-color:var(--lp-text); transform:translateY(-2px); }
`;
