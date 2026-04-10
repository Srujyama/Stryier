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
      transform: v ? 'translateY(0)' : 'translateY(20px)',
      transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

const PLANS = [
  {
    name:'Free', monthly:0, desc:'get started',
    features:['100 tasks/month','5 workflows','3 AI models','1 chatbot','1 agent','Community support'],
    highlight:false, accent:'#d4d4d8',
  },
  {
    name:'Cloud', monthly:null, desc:'pay for what you use',
    features:['$0.01 per task','Unlimited workflows','22 AI models','Unlimited chatbots & agents','Unlimited tables & forms','Priority support','$5 minimum/mo'],
    highlight:true, accent:'#a1a1aa',
  },
  {
    name:'Self-Hosted', monthly:10, desc:'run on your servers',
    features:['Unlimited tasks','Full source access','Docker deploy','Your infrastructure','Your data','Bring your own AI keys','Community support'],
    highlight:false, accent:'#d4d4d8',
  },
  {
    name:'Enterprise', monthly:null, desc:'managed + support',
    features:['Everything in Cloud or Self-Hosted','We deploy on your cloud','White-label','HIPAA / SOC2 ready','Custom domain','Dedicated support','SLA guarantee'],
    highlight:false, accent:'#a1a1aa',
  },
];

const ADDONS = [
  { name:'Advanced Memory',        price:'$19/mo',       desc:'Pinecone-powered semantic search across all memories. AI finds the most relevant context for every interaction — not just recent entries. Unlimited memory storage.' },
  { name:'Audit Trail & Compliance', price:'$29/mo',     desc:'Immutable activity logs for every action. Compliance export (PDF/CSV). Anomaly detection. Data flow mapping. Configurable retention. SOC 2 / HIPAA ready.' },
  { name:'Advanced Analytics',     price:'$19/mo',       desc:'Cost breakdown by model, workflow, and team member. Daily spend charts. ROI tracking. Usage forecasting.' },
  { name:'Priority Support',       price:'$49/mo',       desc:'2-hour response SLA. Dedicated Slack channel. Screen-share debugging sessions.' },
  { name:'White-label',            price:'$29/mo',       desc:'Remove all Stryda branding. Custom domain for chatbot embeds. Your logo on PDFs and emails.' },
  { name:'Team & Collaboration',   price:'$19/mo',       desc:'Up to 25 team members. Role-based access control. Shared workflows and templates. Team activity feed.' },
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
        <div className="pp-aurora"/>
        <div className="pp-blob" style={{ width:700, height:700, top:-200, left:'10%', background:'radial-gradient(circle,rgba(161,161,170,0.18),transparent)' }}/>
        <div className="pp-blob" style={{ width:500, height:500, top:0, right:'5%', background:'radial-gradient(circle,rgba(212,212,216,0.1),transparent)' }}/>
        <R className="pp-hero-inner">
          <p className="pp-eyebrow">pricing</p>
          <h1 className="pp-h1">simple, flat pricing.<br/><em>no surprises.</em></h1>
          <p className="pp-lead" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>no per-task fees. no metered AI calls. five systems included on every plan.</p>
          {/* Toggle */}
          <div className="pp-toggle">
            <button
              onClick={() => setAnnual(false)}
              style={{ padding:'8px 18px', borderRadius:9999, fontSize:13, fontWeight:500, cursor:'pointer', border:'none', background: !annual ? '#7c3aed' : 'transparent', color: !annual ? '#fff' : 'var(--lp-text)', transition:'all 0.25s' }}
            >Monthly</button>
            <button
              onClick={() => setAnnual(true)}
              style={{ padding:'8px 18px', borderRadius:9999, fontSize:13, fontWeight:500, cursor:'pointer', border:'none', background: annual ? '#7c3aed' : 'transparent', color: annual ? '#fff' : 'var(--lp-text)', transition:'all 0.25s', display:'flex', alignItems:'center', gap:6 }}
            >
              Annual <span style={{ fontSize:10, color:'#d4d4d8', background:'rgba(212,212,216,0.12)', padding:'1px 6px', borderRadius:4 }}>−20%</span>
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
                <div
                  className="pp-card"
                  style={{
                    borderColor: plan.highlight ? `rgba(124,58,237,0.4)` : 'var(--lp-border)',
                    background: plan.highlight ? 'rgba(124,58,237,0.03)' : 'var(--lp-card-bg)',
                    boxShadow: plan.highlight ? '0 0 60px rgba(124,58,237,0.1), inset 0 1px 0 rgba(124,58,237,0.15)' : 'none',
                  }}
                >
                  {plan.highlight && (
                    <div style={{ position:'absolute', top:-13, left:'50%', transform:'translateX(-50%)', background:'#7c3aed', color:'#fff', fontSize:10, fontWeight:700, padding:'4px 14px', borderRadius:999, letterSpacing:'0.08em', whiteSpace:'nowrap' }}>
                      RECOMMENDED
                    </div>
                  )}
                  <div style={{ marginBottom:6 }}>
                    <p className="pp-plan-name">{plan.name}</p>
                    <p className="pp-plan-desc">{plan.desc}</p>
                  </div>
                  <div style={{ marginBottom:20 }}>
                    {isFree && <><span className="pp-price">$0</span><span style={{ color:'var(--lp-text)', fontSize:13 }}>/mo</span></>}
                    {isCloud && <><span className="pp-price">$0.01</span><span style={{ color:'var(--lp-text)', fontSize:13 }}>/task</span></>}
                    {isSelfHosted && <><span className="pp-price">$10</span><span style={{ color:'var(--lp-text)', fontSize:13 }}>/mo</span></>}
                    {isEnterprise && <span className="pp-price">Custom</span>}
                    {isCloud && <p style={{ fontSize:10, color:'var(--lp-subtle)', marginTop:3 }}>$5/mo minimum</p>}
                  </div>
                  {isEnterprise
                    ? <a href="mailto:info@stryda.ai?subject=Enterprise" className="pp-cta-btn" style={{ background:'var(--lp-border)', color:'var(--lp-heading)', borderColor:'var(--lp-shell-border)' }}>Contact us</a>
                    : <Link to="/login" className="pp-cta-btn" style={{ background: plan.highlight ? '#7c3aed' : 'var(--lp-border)', color: plan.highlight ? '#fff' : 'var(--lp-heading)', borderColor: plan.highlight ? 'transparent' : 'var(--lp-shell-border)' }}>{isFree ? 'Start free' : isCloud ? 'Start building' : 'Get started'}</Link>
                  }
                  <ul className="pp-features">
                    {plan.features.map(f => (
                      <li key={f}>
                        <Check size={12} style={{ color:'#22c55e', flexShrink:0 }}/>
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
          <p className="pp-eyebrow" style={{ textAlign:'left' }}>comparison</p>
          <h2 className="pp-h2">stryda vs. the rest.</h2>
          <div className="pp-vs-grid">
            {[
              { name:'Zapier',  price:'$299+/mo', note:'Per-task fees. No cost control. No built-in HITL.', dim:true },
              { name:'n8n',     price:'$60+/mo',  note:'Self-hosted complexity. No HITL. No cost control.',  dim:true },
              { name:'Relay',   price:'$138/mo',  note:'HITL but no cost enforcement, no memory.',          dim:true },
              { name:'Stryda',  price:'$29/mo',   note:'All five systems. Flat pricing. No per-task fees.', dim:false },
            ].map(v => (
              <div key={v.name} className="pp-vs-card" style={{
                borderColor: !v.dim ? 'rgba(161,161,170,0.4)' : 'var(--lp-border)',
                background: !v.dim ? 'rgba(161,161,170,0.05)' : 'var(--lp-card-bg)',
              }}>
                <p style={{ fontSize:12, color: v.dim ? 'var(--lp-text)' : 'var(--lp-heading)', fontWeight:600, marginBottom:4 }}>{v.name}</p>
                <p style={{ fontSize:24, fontWeight:700, color: v.dim ? 'var(--lp-text)' : 'var(--lp-heading)', letterSpacing:'-0.03em', marginBottom:6 }}>{v.price}</p>
                <p style={{ fontSize:11, color: v.dim ? 'var(--lp-subtle)' : 'var(--lp-text)', lineHeight:1.5, fontWeight:300 }}>{v.note}</p>
              </div>
            ))}
          </div>
        </R>
      </section>

      {/* Overages */}
      <div className="pp-divider"/>
      <section className="pp-overages">
        <R className="pp-overages-inner">
          <Zap size={28} style={{ color:'var(--lp-text)', marginBottom:16 }}/>
          <h2 className="pp-h2">transparent overages.</h2>
          <p className="pp-lead" style={{ marginBottom:'1.5rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>go over your plan limit? no sudden shutoffs. just flat overage pricing.</p>
          <div className="pp-overage-pill">
            <span style={{ fontSize:'2.5rem', fontWeight:700, color:'var(--lp-heading)', letterSpacing:'-0.03em' }}>$0.01</span>
            <span style={{ color:'var(--lp-text)', fontSize:14 }}>/run over limit</span>
          </div>
        </R>
      </section>

      {/* Add-ons */}
      <div className="pp-divider"/>
      <section className="pp-addons">
        <R className="pp-addons-header">
          <p className="pp-eyebrow">add-ons</p>
          <h2 className="pp-h2">customize your plan.</h2>
        </R>
        <div className="pp-addons-grid">
          {ADDONS.map((a, i) => (
            <R key={a.name} delay={i * 60}>
              <div className="pp-addon-card">
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:8, marginBottom:8 }}>
                  <h3 style={{ fontSize:13, fontWeight:600, color:'var(--lp-heading)' }}>{a.name}</h3>
                  <span style={{ fontSize:11, color:'var(--lp-text)', fontFamily:'monospace', flexShrink:0 }}>{a.price}</span>
                </div>
                <p style={{ fontSize:11, color:'var(--lp-text)', lineHeight:1.5, fontWeight:300 }}>{a.desc}</p>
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
              <div key={item.q} style={{ background:'var(--lp-card-bg)', border:'1px solid var(--lp-border)', borderRadius:8, padding:'1.25rem' }}>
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
                className="pp-faq-item"
                style={{ borderColor: openFaq === i ? 'var(--lp-text)' : 'var(--lp-border)' }}
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:16, cursor:'pointer' }}>
                  <p style={{ fontSize:14, fontWeight:600, color: openFaq === i ? 'var(--lp-heading)' : 'var(--lp-text)' }}>{f.q}</p>
                  <span style={{ color:'var(--lp-text)', fontSize:18, flexShrink:0, transform: openFaq === i ? 'rotate(45deg)' : 'none', transition:'transform 0.3s' }}>+</span>
                </div>
                {openFaq === i && (
                  <p style={{ fontSize:13, color:'var(--lp-text)', lineHeight:1.7, fontWeight:300, marginTop:12, paddingTop:12, borderTop:'1px solid var(--lp-border)' }}>{f.a}</p>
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
        <div className="pp-blob" style={{ width:800, height:800, bottom:-300, left:'15%', background:'radial-gradient(circle,rgba(161,161,170,0.18),transparent)' }}/>
        <R className="pp-cta-inner">
          <h2 className="pp-h2">start your free trial today.</h2>
          <p className="pp-lead" style={{ marginBottom:'2rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>14 days free. no credit card. cancel anytime.</p>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12, justifyContent:'center' }}>
            <Link to="/login" style={{ display:'inline-flex', alignItems:'center', gap:8, background:'var(--lp-btn-primary-bg)', color:'var(--lp-btn-primary-text)', fontWeight:600, fontSize:15, padding:'13px 30px', borderRadius:6, textDecoration:'none', transition:'all 0.3s', fontFamily:"'JetBrains Mono','Fira Code',monospace" }}>
              start free trial <ArrowRight size={14}/>
            </Link>
            <Link to="/how-it-works" style={{ display:'inline-flex', alignItems:'center', gap:8, color:'var(--lp-btn-ghost-text)', fontWeight:500, fontSize:15, padding:'13px 24px', borderRadius:6, textDecoration:'none', border:'1px solid var(--lp-btn-ghost-border)', transition:'all 0.3s', fontFamily:"'JetBrains Mono','Fira Code',monospace" }}>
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
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0; }
.pp-aurora { display:none; }
.pp-blob { display:none; }
.pp-divider { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:1100px; margin:0 auto; }

.pp-hero { position:relative; padding:7rem 1.5rem 4rem; text-align:left; overflow:hidden; }
.pp-hero-inner { position:relative; z-index:10; max-width:700px; margin:0 auto; }
.pp-eyebrow { font-size:10px; text-transform:lowercase; letter-spacing:0.2em; font-weight:500; color:#8b5cf6; margin-bottom:1rem; font-family:'JetBrains Mono','Fira Code',monospace; }
.pp-h1 { font-size:clamp(2.4rem,5vw,4.8rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:var(--lp-heading); margin-bottom:1.25rem; }
.pp-h1 em { font-family:'Instrument Serif',Georgia,serif; font-style:italic; color:#c4b5fd; }
.pp-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:400; line-height:1.12; letter-spacing:-0.025em; color:var(--lp-heading); margin-bottom:1rem; }
.pp-lead { font-size:1rem; color:var(--lp-text); line-height:1.72; font-weight:300; max-width:580px; margin:0 auto 1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

.pp-toggle { display:inline-flex; background:var(--lp-border); border:1px solid var(--lp-shell-border); border-radius:9999px; padding:4px; margin-top:1rem; }

.pp-plans-section { padding:4rem 1.5rem 5rem; }
.pp-plans-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:repeat(4,1fr); gap:14px; }
@media(max-width:1000px){ .pp-plans-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:600px){ .pp-plans-grid { grid-template-columns:1fr; } }

.pp-card { border:1px solid; border-radius:18px; padding:24px; position:relative; transition:transform 0.4s cubic-bezier(0.16,1,0.3,1); }
.pp-card:hover { transform:translateY(-4px); }
.pp-plan-dot { width:8px; height:8px; border-radius:50%; margin-bottom:10px; }
.pp-plan-name { font-size:17px; font-weight:700; color:var(--lp-heading); margin-bottom:3px; }
.pp-plan-desc { font-size:12px; color:var(--lp-text); margin-bottom:16px; font-weight:300; }
.pp-price { font-size:36px; font-weight:700; color:var(--lp-heading); letter-spacing:-0.03em; }
.pp-cta-btn { display:block; width:100%; padding:11px; border-radius:6px; font-weight:600; font-size:13px; text-align:center; text-decoration:none; border:1px solid; margin-bottom:20px; transition:all 0.25s; cursor:pointer; font-family:'JetBrains Mono','Fira Code',monospace; }
.pp-cta-btn:hover { opacity:0.85; }
.pp-features { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:7px; }
.pp-features li { display:flex; align-items:flex-start; gap:7px; font-size:12px; color:var(--lp-text); line-height:1.4; font-weight:300; }

.pp-vs { padding:5rem 1.5rem; }
.pp-vs-inner { max-width:860px; margin:0 auto; text-align:left; }
.pp-vs-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-top:2rem; }
@media(max-width:800px){ .pp-vs-grid { grid-template-columns:1fr 1fr; } }
.pp-vs-card { border:1px solid; border-radius:14px; padding:20px; text-align:left; }

.pp-overages { padding:5rem 1.5rem; text-align:left; }
.pp-overages-inner { max-width:500px; margin:0 auto; }
.pp-overage-pill { display:inline-flex; align-items:baseline; gap:10px; background:var(--lp-card-bg); border:1px solid var(--lp-shell-border); border-radius:16px; padding:20px 32px; }

.pp-addons { padding:5rem 1.5rem; }
.pp-addons-header { text-align:left; margin-bottom:2.5rem; }
.pp-addons-grid { max-width:900px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
@media(max-width:700px){ .pp-addons-grid { grid-template-columns:1fr 1fr; } }
.pp-addon-card { background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:12px; padding:16px; transition:border-color 0.3s; }
.pp-addon-card:hover { border-color:var(--lp-text); }

.pp-faq { padding:5rem 1.5rem; }
.pp-faq-header { text-align:left; margin-bottom:2.5rem; }
.pp-faq-list { max-width:680px; margin:0 auto; display:flex; flex-direction:column; gap:10px; }
.pp-faq-item { background:var(--lp-card-bg); border:1px solid; border-radius:12px; padding:18px 20px; transition:border-color 0.3s; }

.pp-cta { position:relative; padding:8rem 1.5rem; text-align:left; overflow:hidden; }
.pp-cta-inner { position:relative; z-index:10; max-width:600px; margin:0 auto; }
`;
