import { useState, useEffect, useRef } from 'react';
import { Check, ArrowRight, Zap } from 'lucide-react';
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
      transform: v ? 'translateY(0)' : 'translateY(32px)',
      transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

const PLANS = [
  {
    name:'Starter', monthly:29, desc:'For individuals',
    features:['5 workflows','1 user','1,000 runs/mo','All node types','HITL approvals','Cost dashboard','Email support'],
    highlight:false, accent:'#06b6d4',
  },
  {
    name:'Pro', monthly:79, desc:'For teams',
    features:['Unlimited workflows','5 users','10,000 runs/mo','Advanced HITL','Full cost analytics','Template library','Managed AI tokens','Priority support'],
    highlight:true, accent:'#7c3aed',
  },
  {
    name:'Team', monthly:199, desc:'For scaling',
    features:['Unlimited everything','20 users','Unlimited runs','Analytics add-on','White-label','Preview environments','Compliance logs','Dedicated Slack'],
    highlight:false, accent:'#10b981',
  },
  {
    name:'Enterprise', monthly:null, desc:'Custom',
    features:['Unlimited everything','SSO / SAML','SLA guarantee','Dedicated support','On-prem option','Audit + compliance','Custom integrations','Agency program'],
    highlight:false, accent:'#f59e0b',
  },
];

const ADDONS = [
  { name:'Priority Support',       price:'$99/mo',       desc:'2-hour SLA, dedicated Slack channel' },
  { name:'Compliance & Audit',     price:'$49/mo',       desc:'Tamper-proof logs, SOC 2 documentation' },
  { name:'Analytics',              price:'$39/mo',       desc:'A/B test workflows, optimization insights' },
  { name:'White-label',            price:'$49/mo',       desc:'Remove Stryda branding entirely' },
  { name:'Preview Environments',   price:'$29/mo',       desc:'Shareable test URLs for QA' },
  { name:'Template Marketplace',   price:'30% rev share',desc:'Sell your workflow templates' },
];

const FAQ = [
  { q:'What counts as a "run"?', a:'A run is one execution of a workflow — from trigger to completion (or pause). A run that gets paused for HITL approval and then resumes counts as one run.' },
  { q:'Can I bring my own OpenAI or Anthropic key?', a:'Yes. Add your key in Settings. It will be used instead of the platform key. Your key is encrypted at rest with Fernet and never logged.' },
  { q:'What happens when I hit my run limit?', a:'Your workflows keep running at $0.01 per additional run. No sudden shutoffs. You\'ll see the overage on your next invoice.' },
  { q:'Is there a free trial?', a:'Every paid plan starts with a 14-day free trial. No credit card required. The demo (no signup) is always free.' },
  { q:'Can I change plans mid-month?', a:'Yes — upgrades take effect immediately and are prorated. Downgrades take effect at the end of your billing cycle.' },
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="pp">
      <style>{PAGE_CSS}</style>
      <div className="grain"/>
      <LandingNav/>

      {/* Hero */}
      <section className="pp-hero">
        <div className="pp-aurora"/>
        <div className="pp-blob" style={{ width:700, height:700, top:-200, left:'10%', background:'radial-gradient(circle,rgba(124,58,237,0.18),transparent)' }}/>
        <div className="pp-blob" style={{ width:500, height:500, top:0, right:'5%', background:'radial-gradient(circle,rgba(6,182,212,0.1),transparent)' }}/>
        <R className="pp-hero-inner">
          <p className="pp-eyebrow">Pricing</p>
          <h1 className="pp-h1">Simple, flat pricing.<br/><em>No surprises.</em></h1>
          <p className="pp-lead">No per-task fees. No metered AI calls. Five systems included on every plan.</p>
          {/* Toggle */}
          <div className="pp-toggle">
            <button
              onClick={() => setAnnual(false)}
              style={{ padding:'8px 18px', borderRadius:9999, fontSize:13, fontWeight:500, cursor:'pointer', border:'none', background: !annual ? '#fff' : 'transparent', color: !annual ? '#000' : '#71717a', transition:'all 0.25s' }}
            >Monthly</button>
            <button
              onClick={() => setAnnual(true)}
              style={{ padding:'8px 18px', borderRadius:9999, fontSize:13, fontWeight:500, cursor:'pointer', border:'none', background: annual ? '#fff' : 'transparent', color: annual ? '#000' : '#71717a', transition:'all 0.25s', display:'flex', alignItems:'center', gap:6 }}
            >
              Annual <span style={{ fontSize:10, color:'#10b981', background:'rgba(16,185,129,0.12)', padding:'1px 6px', borderRadius:4 }}>−20%</span>
            </button>
          </div>
        </R>
      </section>

      {/* Plans */}
      <section className="pp-plans-section">
        <div className="pp-plans-grid">
          {PLANS.map((plan, i) => {
            const price = plan.monthly ? (annual ? Math.round(plan.monthly * 0.8) : plan.monthly) : null;
            return (
              <R key={plan.name} delay={i * 70}>
                <div
                  className="pp-card"
                  style={{
                    borderColor: plan.highlight ? `rgba(124,58,237,0.5)` : 'rgba(255,255,255,0.07)',
                    background: plan.highlight ? 'rgba(124,58,237,0.05)' : 'rgba(255,255,255,0.02)',
                    boxShadow: plan.highlight ? '0 0 60px rgba(124,58,237,0.1), inset 0 1px 0 rgba(124,58,237,0.15)' : 'none',
                  }}
                >
                  {plan.highlight && (
                    <div style={{ position:'absolute', top:-13, left:'50%', transform:'translateX(-50%)', background:'linear-gradient(135deg,#7c3aed,#6d28d9)', color:'#fff', fontSize:10, fontWeight:700, padding:'4px 14px', borderRadius:999, letterSpacing:'0.08em', whiteSpace:'nowrap' }}>
                      MOST POPULAR
                    </div>
                  )}
                  <div style={{ marginBottom:6 }}>
                    <div className="pp-plan-dot" style={{ background:plan.accent }}/>
                    <p className="pp-plan-name">{plan.name}</p>
                    <p className="pp-plan-desc">{plan.desc}</p>
                  </div>
                  <div style={{ marginBottom:20 }}>
                    {price
                      ? <><span className="pp-price">${price}</span><span style={{ color:'#52525b', fontSize:13 }}>/mo</span></>
                      : <span className="pp-price">Custom</span>
                    }
                    {annual && price && <p style={{ fontSize:10, color:'#10b981', marginTop:3 }}>billed annually</p>}
                  </div>
                  {plan.monthly
                    ? <Link to="/login" className="pp-cta-btn" style={{ background: plan.highlight ? '#fff' : 'rgba(255,255,255,0.07)', color: plan.highlight ? '#000' : '#d4d4d8', borderColor: plan.highlight ? 'transparent' : 'rgba(255,255,255,0.1)' }}>Start free trial</Link>
                    : <a href="mailto:sales@stryda.ai" className="pp-cta-btn" style={{ background:'rgba(255,255,255,0.06)', color:'#d4d4d8', borderColor:'rgba(255,255,255,0.1)' }}>Contact sales</a>
                  }
                  <ul className="pp-features">
                    {plan.features.map(f => (
                      <li key={f}>
                        <Check size={12} style={{ color:'#10b981', flexShrink:0 }}/>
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

      {/* vs Zapier */}
      <div className="pp-divider"/>
      <section className="pp-vs">
        <R className="pp-vs-inner">
          <p className="pp-eyebrow" style={{ color:'#71717a', textAlign:'center' }}>Comparison</p>
          <h2 className="pp-h2">Stryda vs. the rest.</h2>
          <div className="pp-vs-grid">
            {[
              { name:'Zapier',  price:'$299+/mo', note:'Per-task fees. No cost control. No built-in HITL.', dim:true },
              { name:'n8n',     price:'$60+/mo',  note:'Self-hosted complexity. No HITL. No cost control.',  dim:true },
              { name:'Relay',   price:'$138/mo',  note:'HITL but no cost enforcement, no memory.',          dim:true },
              { name:'Stryda',  price:'$29/mo',   note:'All five systems. Flat pricing. No per-task fees.', dim:false },
            ].map(v => (
              <div key={v.name} className="pp-vs-card" style={{
                borderColor: !v.dim ? 'rgba(124,58,237,0.4)' : 'rgba(255,255,255,0.06)',
                background: !v.dim ? 'rgba(124,58,237,0.05)' : 'rgba(255,255,255,0.02)',
              }}>
                <p style={{ fontSize:12, color: v.dim ? '#52525b' : '#c084fc', fontWeight:600, marginBottom:4 }}>{v.name}</p>
                <p style={{ fontSize:24, fontWeight:700, color: v.dim ? '#52525b' : '#fff', letterSpacing:'-0.03em', marginBottom:6 }}>{v.price}</p>
                <p style={{ fontSize:11, color: v.dim ? '#3f3f46' : '#71717a', lineHeight:1.5, fontWeight:300 }}>{v.note}</p>
              </div>
            ))}
          </div>
        </R>
      </section>

      {/* Overages */}
      <div className="pp-divider"/>
      <section className="pp-overages">
        <R className="pp-overages-inner">
          <Zap size={28} style={{ color:'#f59e0b', marginBottom:16 }}/>
          <h2 className="pp-h2">Transparent overages.</h2>
          <p className="pp-lead" style={{ marginBottom:'1.5rem' }}>Go over your plan limit? No sudden shutoffs. Just flat overage pricing.</p>
          <div className="pp-overage-pill">
            <span style={{ fontSize:'2.5rem', fontWeight:700, color:'#fff', letterSpacing:'-0.03em' }}>$0.01</span>
            <span style={{ color:'#71717a', fontSize:14 }}>/run over limit</span>
          </div>
        </R>
      </section>

      {/* Add-ons */}
      <div className="pp-divider"/>
      <section className="pp-addons">
        <R className="pp-addons-header">
          <p className="pp-eyebrow" style={{ color:'#71717a' }}>Add-ons</p>
          <h2 className="pp-h2">Customize your plan.</h2>
        </R>
        <div className="pp-addons-grid">
          {ADDONS.map((a, i) => (
            <R key={a.name} delay={i * 60}>
              <div className="pp-addon-card">
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:8, marginBottom:8 }}>
                  <h3 style={{ fontSize:13, fontWeight:600, color:'#fff' }}>{a.name}</h3>
                  <span style={{ fontSize:11, color:'#71717a', fontFamily:'monospace', flexShrink:0 }}>{a.price}</span>
                </div>
                <p style={{ fontSize:11, color:'#52525b', lineHeight:1.5, fontWeight:300 }}>{a.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <div className="pp-divider"/>
      <section className="pp-faq">
        <R className="pp-faq-header">
          <p className="pp-eyebrow" style={{ color:'#71717a' }}>FAQ</p>
          <h2 className="pp-h2">Common questions.</h2>
        </R>
        <div className="pp-faq-list">
          {FAQ.map((f, i) => (
            <R key={f.q} delay={i * 50}>
              <div
                className="pp-faq-item"
                style={{ borderColor: openFaq === i ? 'rgba(124,58,237,0.3)' : 'rgba(255,255,255,0.06)' }}
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:16, cursor:'pointer' }}>
                  <p style={{ fontSize:14, fontWeight:600, color: openFaq === i ? '#fff' : '#a1a1aa' }}>{f.q}</p>
                  <span style={{ color:'#52525b', fontSize:18, flexShrink:0, transform: openFaq === i ? 'rotate(45deg)' : 'none', transition:'transform 0.3s' }}>+</span>
                </div>
                {openFaq === i && (
                  <p style={{ fontSize:13, color:'#71717a', lineHeight:1.7, fontWeight:300, marginTop:12, paddingTop:12, borderTop:'1px solid rgba(255,255,255,0.05)' }}>{f.a}</p>
                )}
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <div className="pp-divider"/>
      <section className="pp-cta">
        <div className="pp-aurora" style={{ opacity:0.5 }}/>
        <div className="pp-blob" style={{ width:800, height:800, bottom:-300, left:'15%', background:'radial-gradient(circle,rgba(124,58,237,0.18),transparent)' }}/>
        <R className="pp-cta-inner">
          <h2 className="pp-h2">Start your free trial today.</h2>
          <p className="pp-lead" style={{ marginBottom:'2rem' }}>14 days free. No credit card. Cancel anytime.</p>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12, justifyContent:'center' }}>
            <Link to="/login" style={{ display:'inline-flex', alignItems:'center', gap:8, background:'#fff', color:'#000', fontWeight:600, fontSize:15, padding:'13px 30px', borderRadius:9999, textDecoration:'none', transition:'all 0.3s' }}>
              Start free trial <ArrowRight size={14}/>
            </Link>
            <Link to="/how-it-works" style={{ display:'inline-flex', alignItems:'center', gap:8, color:'#71717a', fontWeight:500, fontSize:15, padding:'13px 24px', borderRadius:9999, textDecoration:'none', border:'1px solid rgba(255,255,255,0.1)', transition:'all 0.3s' }}>
              See how it works
            </Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const PAGE_CSS = `
.pp { background:#060609; color:#e4e4e7; font-family:'Inter',system-ui,sans-serif; overflow-x:hidden; }
.pp ::selection { background:rgba(124,58,237,0.4); color:#fff; }
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0.03; background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E"); }
.pp-aurora { position:absolute; inset:0; pointer-events:none; background:radial-gradient(ellipse 80% 60% at 20% 40%,rgba(124,58,237,0.17) 0%,transparent 60%),radial-gradient(ellipse 60% 50% at 80% 20%,rgba(6,182,212,0.1) 0%,transparent 60%); animation:ppAurora 14s ease-in-out infinite alternate; }
@keyframes ppAurora { 0%{filter:hue-rotate(0deg)} 100%{filter:hue-rotate(20deg)} }
.pp-blob { position:absolute; border-radius:50%; filter:blur(90px); pointer-events:none; }
.pp-divider { height:1px; background:linear-gradient(90deg,transparent,rgba(124,58,237,0.18),rgba(6,182,212,0.1),transparent); max-width:1100px; margin:0 auto; }

.pp-hero { position:relative; padding:7rem 1.5rem 4rem; text-align:center; overflow:hidden; }
.pp-hero-inner { position:relative; z-index:10; max-width:700px; margin:0 auto; }
.pp-eyebrow { font-size:11px; text-transform:uppercase; letter-spacing:0.2em; font-weight:600; color:#c084fc; margin-bottom:1rem; }
.pp-h1 { font-size:clamp(2.2rem,5vw,4.5rem); font-weight:700; line-height:1.1; letter-spacing:-0.03em; color:#fff; margin-bottom:1.25rem; }
.pp-h1 em { font-family:Georgia,serif; font-style:italic; background:linear-gradient(135deg,#c084fc,#818cf8,#67e8f9); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
.pp-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:700; line-height:1.12; letter-spacing:-0.025em; color:#fff; margin-bottom:1rem; }
.pp-lead { font-size:1rem; color:#71717a; line-height:1.72; font-weight:300; max-width:580px; margin:0 auto 1.5rem; }

.pp-toggle { display:inline-flex; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.07); border-radius:9999px; padding:4px; margin-top:1rem; }

.pp-plans-section { padding:4rem 1.5rem 5rem; }
.pp-plans-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:repeat(4,1fr); gap:14px; }
@media(max-width:1000px){ .pp-plans-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:600px){ .pp-plans-grid { grid-template-columns:1fr; } }

.pp-card { border:1px solid; border-radius:18px; padding:24px; position:relative; transition:transform 0.4s cubic-bezier(0.16,1,0.3,1); }
.pp-card:hover { transform:translateY(-4px); }
.pp-plan-dot { width:8px; height:8px; border-radius:50%; margin-bottom:10px; }
.pp-plan-name { font-size:17px; font-weight:700; color:#fff; margin-bottom:3px; }
.pp-plan-desc { font-size:12px; color:#52525b; margin-bottom:16px; font-weight:300; }
.pp-price { font-size:36px; font-weight:700; color:#fff; letter-spacing:-0.03em; }
.pp-cta-btn { display:block; width:100%; padding:11px; border-radius:9999px; font-weight:600; font-size:13px; text-align:center; text-decoration:none; border:1px solid; margin-bottom:20px; transition:all 0.25s; cursor:pointer; }
.pp-cta-btn:hover { opacity:0.85; }
.pp-features { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:7px; }
.pp-features li { display:flex; align-items:flex-start; gap:7px; font-size:12px; color:#a1a1aa; line-height:1.4; font-weight:300; }

.pp-vs { padding:5rem 1.5rem; }
.pp-vs-inner { max-width:860px; margin:0 auto; text-align:center; }
.pp-vs-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-top:2rem; }
@media(max-width:800px){ .pp-vs-grid { grid-template-columns:1fr 1fr; } }
.pp-vs-card { border:1px solid; border-radius:14px; padding:20px; text-align:left; }

.pp-overages { padding:5rem 1.5rem; text-align:center; }
.pp-overages-inner { max-width:500px; margin:0 auto; }
.pp-overage-pill { display:inline-flex; align-items:baseline; gap:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:16px; padding:20px 32px; }

.pp-addons { padding:5rem 1.5rem; }
.pp-addons-header { text-align:center; margin-bottom:2.5rem; }
.pp-addons-grid { max-width:900px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
@media(max-width:700px){ .pp-addons-grid { grid-template-columns:1fr 1fr; } }
.pp-addon-card { background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:12px; padding:16px; transition:border-color 0.3s; }
.pp-addon-card:hover { border-color:rgba(255,255,255,0.12); }

.pp-faq { padding:5rem 1.5rem; }
.pp-faq-header { text-align:center; margin-bottom:2.5rem; }
.pp-faq-list { max-width:680px; margin:0 auto; display:flex; flex-direction:column; gap:10px; }
.pp-faq-item { background:rgba(255,255,255,0.02); border:1px solid; border-radius:12px; padding:18px 20px; transition:border-color 0.3s; }

.pp-cta { position:relative; padding:8rem 1.5rem; text-align:center; overflow:hidden; }
.pp-cta-inner { position:relative; z-index:10; max-width:600px; margin:0 auto; }
`;
