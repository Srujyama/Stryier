import { useState, useEffect, useRef } from 'react';
import { Check, X, ArrowRight, ChevronDown, Brain, Shield, BarChart3, Users, Palette, HeadphonesIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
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

const PLANS = [
  { name: 'Free', price: '$0', unit: '/mo', desc: '100 tasks/month, 5 workflows, 3 AI models', features: ['100 tasks/month', '5 workflows', '3 AI models', '1 chatbot', 'Community support'], highlight: false },
  { name: 'Cloud', price: '$0.01', unit: '/task', desc: 'Pay for what you use. $5/mo minimum.', features: ['Unlimited tasks', 'Unlimited workflows', '22 AI models', 'Unlimited chatbots & agents', 'Priority support'], highlight: true },
  { name: 'Self-Hosted', price: '$10', unit: '/mo', desc: 'Run on your servers with Docker.', features: ['Unlimited tasks', 'Full source access', 'Docker deploy', 'Your infrastructure & data', 'Bring your own AI keys'], highlight: false },
  { name: 'Enterprise', price: 'Custom', unit: '', desc: 'Managed deploy on your cloud.', features: ['Everything in Cloud or Self-Hosted', 'White-label', 'HIPAA / SOC2 ready', 'Custom domain', 'SLA guarantee'], highlight: false },
];

const COMPARE = [
  { cap: 'AI Workflow Builder', zapier: true, n8n: true, stryda: true },
  { cap: 'Human-in-the-Loop', zapier: false, n8n: false, stryda: true },
  { cap: 'Cost Control', zapier: false, n8n: false, stryda: true },
  { cap: 'Agent Memory', zapier: false, n8n: false, stryda: true },
  { cap: 'Company Brain (RAG)', zapier: false, n8n: false, stryda: true },
  { cap: 'Self-hostable (Docker)', zapier: false, n8n: true, stryda: true },
];

const ADDONS = [
  { name: 'Advanced Memory', price: '$19/mo', desc: 'Pinecone-powered semantic search across all memories.', icon: Brain },
  { name: 'Audit Trail', price: '$29/mo', desc: 'Immutable activity logs. Compliance export. SOC 2 ready.', icon: Shield },
  { name: 'Advanced Analytics', price: '$19/mo', desc: 'Cost breakdown by model, workflow, and team member.', icon: BarChart3 },
  { name: 'Priority Support', price: '$49/mo', desc: '2-hour response SLA. Dedicated Slack channel.', icon: HeadphonesIcon },
  { name: 'White-label', price: '$29/mo', desc: 'Remove Stryda branding. Custom domain for embeds.', icon: Palette },
  { name: 'Team & Collaboration', price: '$19/mo', desc: 'Up to 25 members. Role-based access. Shared workflows.', icon: Users },
];

const FAQ = [
  { q: 'What counts as a task?', a: 'One workflow run, one agent action, one chatbot message, or one form submission. Multi-step workflows count as one task.' },
  { q: 'How does Cloud pricing work?', a: '$0.01 per task with a $5/month minimum. 200 tasks = $5. 2,000 tasks = $20. You bring your own AI keys and pay your provider directly.' },
  { q: 'What does self-hosted include?', a: 'Full source access. Deploy with Docker. $10/month covers the license and updates. You provide the server and AI keys.' },
  { q: 'Can I bring my own API keys?', a: 'Yes. Anthropic, OpenAI, or Google Gemini. Encrypted at rest. On self-hosted, you always use your own keys.' },
  { q: 'Is there a free tier?', a: '100 tasks/month, 5 workflows, 3 AI models. No credit card required. Free forever.' },
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="pp-hero">
        <R><p className="h-tag">Pricing</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Simple, honest pricing</h1></R>
        <R d={80}>
          <div className="pp-toggle">
            <button className={`pp-tbtn ${!annual ? 'pp-tact' : ''}`} onClick={() => setAnnual(false)} aria-pressed={!annual}>Monthly</button>
            <button className={`pp-tbtn ${annual ? 'pp-tact' : ''}`} onClick={() => setAnnual(true)} aria-pressed={annual}>Annual <span className="pp-tsave">-20%</span></button>
          </div>
        </R>
      </section>

      {/* Plans */}
      <section className="pp-plans">
        <div className="pp-grid">
          {PLANS.map((p, i) => (
            <R key={p.name} d={i * 40}>
              <div className={`pp-card ${p.highlight ? 'pp-hl' : ''}`}>
                <div className="pp-name">{p.name}</div>
                <div className="pp-price">{p.price}<span className="pp-unit">{p.unit}</span></div>
                <p className="pp-desc">{p.desc}</p>
                {p.name === 'Enterprise'
                  ? <a href="mailto:info@stryda.ai?subject=Enterprise" className="btn-g pp-cta-btn">Contact us</a>
                  : <Link to="/login" className={p.highlight ? 'btn-p pp-cta-btn' : 'btn-g pp-cta-btn'}>{p.name === 'Free' ? 'Start free' : 'Get started'}</Link>
                }
                <ul className="pp-feat">
                  {p.features.map(f => (
                    <li key={f}><Check size={10} className="pp-ck" /><span>{f}</span></li>
                  ))}
                </ul>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="c-s">
        <R><h2 className="sec-h">Stryda vs. the rest</h2></R>
        <R d={60}>
          <div className="c-wrap">
            <table className="c-tbl" role="table" aria-label="Feature comparison">
              <thead><tr><th scope="col" className="c-th">Capability</th><th scope="col" className="c-th c-thc">Zapier</th><th scope="col" className="c-th c-thc">n8n</th><th scope="col" className="c-th c-thc c-ths">Stryda</th></tr></thead>
              <tbody>
                {COMPARE.map(r => (
                  <tr key={r.cap} className="c-tr">
                    <th scope="row" className="c-td">{r.cap}</th>
                    <td className="c-td c-tdc">{r.zapier ? <><Check size={14} className="c-ck" aria-hidden="true" /><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true" /><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{r.n8n ? <><Check size={14} className="c-ck" aria-hidden="true" /><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true" /><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc c-tds"><Check size={14} className="c-ck" aria-hidden="true" /><span className="sr-only">Yes</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* Add-ons */}
      <section className="pp-addons">
        <R><h2 className="sec-h">Add-ons</h2></R>
        <div className="pp-ao-grid">
          {ADDONS.map((a, i) => (
            <R key={a.name} d={i * 25}>
              <div className="pp-ao">
                <div className="pp-ao-top">
                  <a.icon size={14} className="pp-ao-icon" />
                  <span className="pp-ao-name">{a.name}</span>
                  <span className="pp-ao-price">{a.price}</span>
                </div>
                <p className="pp-ao-desc">{a.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="pp-faq">
        <R><h2 className="sec-h">FAQ</h2></R>
        <div className="pp-faq-list">
          {FAQ.map((f, i) => (
            <R key={f.q} d={i * 30}>
              <div className={`pp-fq ${openFaq === i ? 'pp-fq-open' : ''}`}>
                <button
                  className="pp-fq-q"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                  aria-controls={`faq-answer-${i}`}
                  style={{ background: 'none', border: 'none', width: '100%', cursor: 'pointer', textAlign: 'left', padding: 'inherit', font: 'inherit', color: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <span>{f.q}</span>
                  <ChevronDown size={14} className={`pp-fq-chev ${openFaq === i ? 'pp-fq-chev-open' : ''}`} aria-hidden="true" />
                </button>
                <div id={`faq-answer-${i}`} role="region" className={`pp-fq-a ${openFaq === i ? 'pp-fq-a-open' : ''}`}>
                  <p>{f.a}</p>
                </div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Start free. No credit card.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/login" className="btn-p">Get Started <ArrowRight size={14} /></Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;background:transparent;font-family:inherit}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 1.5rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.pp-hero{max-width:620px;margin:0 auto;padding:9rem 1.5rem 2rem;text-align:center}

/* Toggle */
.pp-toggle{display:inline-flex;background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:999px;padding:3px}
.pp-tbtn{padding:7px 16px;border-radius:999px;font-size:12px;font-weight:500;cursor:pointer;border:none;background:transparent;color:var(--lp-text);transition:all 0.2s;font-family:inherit;display:flex;align-items:center;gap:5px}
.pp-tact{background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text)}
.pp-tsave{font-size:10px;opacity:0.7}

/* Plans grid */
.pp-plans{max-width:960px;margin:0 auto;padding:2rem 1.5rem 3rem}
.pp-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
@media(max-width:900px){.pp-grid{grid-template-columns:1fr 1fr}}
@media(max-width:500px){.pp-grid{grid-template-columns:1fr}}

.pp-card{border:1px solid var(--lp-border);border-radius:10px;padding:20px 16px;background:var(--lp-card-bg);transition:transform 0.2s,box-shadow 0.2s}
.pp-card:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,0.06)}
.pp-hl{border-color:rgba(139,92,246,0.3);background:rgba(139,92,246,0.03)}

.pp-name{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.pp-price{font-size:28px;font-weight:700;color:var(--lp-heading);letter-spacing:-0.03em;margin-bottom:2px}
.pp-unit{font-size:13px;font-weight:400;color:var(--lp-text);margin-left:2px}
.pp-desc{font-size:11px;color:var(--lp-subtle);margin-bottom:12px;line-height:1.4}
.pp-cta-btn{display:block;width:100%;text-align:center;margin-bottom:14px;font-size:12px;padding:8px 14px}

.pp-feat{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.pp-feat li{display:flex;align-items:flex-start;gap:6px;font-size:11px;color:var(--lp-text);line-height:1.4}
.pp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Comparison table */
.c-s{max-width:560px;margin:0 auto;padding:3rem 1.5rem}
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

/* Add-ons */
.pp-addons{max-width:680px;margin:0 auto;padding:3rem 1.5rem}
.pp-ao-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:600px){.pp-ao-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.pp-ao-grid{grid-template-columns:1fr}}
.pp-ao{background:var(--lp-card-bg);padding:14px 12px;transition:background 0.15s}
.pp-ao:hover{background:var(--lp-bg)}
.pp-ao-top{display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap}
.pp-ao-icon{color:var(--lp-subtle);flex-shrink:0}
.pp-ao-name{font-size:12px;font-weight:600;color:var(--lp-heading);flex:1;min-width:0}
.pp-ao-price{font-size:10px;color:var(--lp-subtle);font-family:monospace}
.pp-ao-desc{font-size:11px;color:var(--lp-text);line-height:1.45}

/* FAQ */
.pp-faq{max-width:560px;margin:0 auto;padding:3rem 1.5rem}
.pp-faq-list{display:flex;flex-direction:column;gap:6px}
.pp-fq{border:1px solid var(--lp-border);border-radius:8px;padding:12px 14px;cursor:pointer;transition:border-color 0.2s}
.pp-fq:hover{border-color:var(--lp-heading)}
.pp-fq-open{border-color:rgba(139,92,246,0.3)}
.pp-fq-q{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;font-weight:500;color:var(--lp-heading)}
.pp-fq-chev{color:var(--lp-subtle);flex-shrink:0;transition:transform 0.25s}
.pp-fq-chev-open{transform:rotate(180deg);color:#8b5cf6}
.pp-fq-a{max-height:0;overflow:hidden;transition:max-height 0.3s ease,opacity 0.2s;opacity:0}
.pp-fq-a-open{max-height:200px;opacity:1;margin-top:8px}
.pp-fq-a p{font-size:12px;color:var(--lp-text);line-height:1.6;padding-top:8px;border-top:1px solid var(--lp-border)}
`;
