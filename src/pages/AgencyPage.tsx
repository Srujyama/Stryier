import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, Users, BarChart3, FileText, Headphones,
  Layers, Shield, Building2, Globe, Send, Loader2,
} from 'lucide-react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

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

const VALUE_PROPS = [
  {
    icon: Users,
    title: 'Multi-Client Dashboard',
    desc: 'Manage governance for all your clients from a single pane of glass. One login, every client.',
  },
  {
    icon: FileText,
    title: 'White-Label Reports',
    desc: 'Generate compliance and audit reports branded with your agency logo. Your clients see your brand.',
  },
  {
    icon: BarChart3,
    title: 'Volume Pricing',
    desc: 'Scale without breaking the bank. Agency pricing gives you significant discounts as your client base grows.',
  },
  {
    icon: Headphones,
    title: 'Dedicated Support',
    desc: 'Priority Slack channel and a dedicated success manager who understands your agency needs.',
  },
];

const PLATFORMS = ['Zapier', 'Make', 'n8n', 'Gumloop', 'ElevenLabs', 'Other'];

const STATS = [
  { n: '40%', l: 'average margin on governance services' },
  { n: '$0', l: 'upfront cost to get started' },
  { n: '< 1 day', l: 'to onboard a new client' },
];

export default function AgencyPage() {
  useEffect(() => { document.title = 'Agencies — Stryda'; return () => { document.title = 'Stryda'; }; }, []);
  const [form, setForm] = useState({
    agency_name: '',
    website: '',
    platform: '',
    client_count: '',
    email: '',
    message: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.agency_name.trim() || !form.email.trim()) {
      setError('Agency name and email are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${BASE_URL}/api/governance/agencies/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Submission failed');
      }
      setForm({ agency_name: '', website: '', platform: '', client_count: '', email: '', message: '' });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="ag-hero">
        <R>
          <div className="ag-badge">
            <Building2 size={12} />
            <span>Agency Partner Program</span>
          </div>
        </R>
        <R d={40}>
          <h1 className="ag-hero-h">
            White-label AI governance<br />
            <span className="ag-hero-accent">for your clients.</span>
          </h1>
        </R>
        <R d={80}>
          <p className="ag-hero-sub">
            Offer enterprise-grade AI governance as a service. Multi-client dashboard,
            branded reports, volume pricing. Your clients get compliant. You get recurring revenue.
          </p>
        </R>
        <R d={100}>
          <div className="ag-hero-stats">
            {STATS.map(s => (
              <div key={s.l} className="ag-hero-stat">
                <span className="ag-hero-stat-n">{s.n}</span>
                <span className="ag-hero-stat-l">{s.l}</span>
              </div>
            ))}
          </div>
        </R>
        <R d={120}>
          <div className="h-c">
            <a href="#apply" className="btn-p">Apply Now <ArrowRight size={14} /></a>
            <Link to="/pricing" className="btn-g">View Pricing</Link>
          </div>
        </R>
      </section>

      {/* Value props */}
      <section className="ag-vp-section">
        <R><h2 className="sec-h">Everything you need to govern your clients' AI</h2></R>
        <div className="ag-vp-grid">
          {VALUE_PROPS.map((vp, i) => (
            <R key={vp.title} d={i * 40}>
              <div className="ag-vp">
                <div className="ag-vp-icon-wrap">
                  <vp.icon size={18} className="ag-vp-icon" />
                </div>
                <h3 className="ag-vp-title">{vp.title}</h3>
                <p className="ag-vp-desc">{vp.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="ag-how-section">
        <R><h2 className="sec-h">How the partner program works</h2></R>
        <div className="ag-how-grid">
          {[
            { step: '01', title: 'Apply', desc: 'Fill out the form below. We review every application within one business day.' },
            { step: '02', title: 'Onboard', desc: 'Get access to the agency dashboard, white-label settings, and your dedicated Slack channel.' },
            { step: '03', title: 'Launch', desc: 'Add your first client in under an hour. Import their automations, apply governance policies, and deliver branded compliance reports.' },
          ].map((s, i) => (
            <R key={s.step} d={i * 60}>
              <div className="ag-how-card">
                <span className="ag-how-step">{s.step}</span>
                <h3 className="ag-how-title">{s.title}</h3>
                <p className="ag-how-desc">{s.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Capabilities list */}
      <section className="ag-cap-section">
        <R><h2 className="sec-h">Agency-exclusive features</h2></R>
        <R d={40}>
          <div className="ag-cap-grid">
            {[
              'Multi-tenant client management',
              'White-label audit & compliance reports',
              'Bulk policy templates',
              'Client-level scope isolation',
              'Aggregated risk dashboard',
              'Volume-based pricing tiers',
              'Dedicated partner Slack channel',
              'Co-marketing opportunities',
              'Early access to new features',
              'Priority escalation support',
              'Custom compliance frameworks',
              'Revenue sharing on referrals',
            ].map(f => (
              <div key={f} className="ag-cap-item">
                <Check size={12} className="ag-cap-ck" />
                <span>{f}</span>
              </div>
            ))}
          </div>
        </R>
      </section>

      {/* Application form */}
      <section className="ag-form-section" id="apply">
        <R><h2 className="sec-h">Apply to the partner program</h2></R>
        <R d={40}><p className="ag-form-sub">We review every application within one business day.</p></R>

        {submitted ? (
          <R d={60}>
            <div className="ag-success">
              <div className="ag-success-icon">
                <Check size={24} />
              </div>
              <h3 className="ag-success-h">Application received</h3>
              <p className="ag-success-p">
                Thank you for applying to the Stryda Agency Partner Program.
                We will review your application and get back to you within one business day.
              </p>
              <Link to="/" className="btn-g" style={{ marginTop: '1rem' }}>
                Back to home
              </Link>
            </div>
          </R>
        ) : (
          <R d={60}>
            <form className="ag-form" onSubmit={handleSubmit}>
              <div className="ag-form-row">
                <div className="ag-field">
                  <label className="ag-label" htmlFor="agency_name">Agency name *</label>
                  <input
                    id="agency_name"
                    className="ag-input"
                    placeholder="Acme Automations"
                    value={form.agency_name}
                    onChange={e => setForm(f => ({ ...f, agency_name: e.target.value }))}
                    required
                  />
                </div>
                <div className="ag-field">
                  <label className="ag-label" htmlFor="email">Contact email *</label>
                  <input
                    id="email"
                    type="email"
                    className="ag-input"
                    placeholder="you@agency.com"
                    value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    required
                  />
                </div>
              </div>

              <div className="ag-form-row">
                <div className="ag-field">
                  <label className="ag-label" htmlFor="website">Website</label>
                  <input
                    id="website"
                    className="ag-input"
                    placeholder="https://agency.com"
                    value={form.website}
                    onChange={e => setForm(f => ({ ...f, website: e.target.value }))}
                  />
                </div>
                <div className="ag-field">
                  <label className="ag-label" htmlFor="client_count">Approximate client count</label>
                  <input
                    id="client_count"
                    className="ag-input"
                    placeholder="e.g. 10-25"
                    value={form.client_count}
                    onChange={e => setForm(f => ({ ...f, client_count: e.target.value }))}
                  />
                </div>
              </div>

              <div className="ag-field">
                <label className="ag-label">Primary automation platform</label>
                <div className="ag-platform-group">
                  {PLATFORMS.map(p => (
                    <button
                      key={p}
                      type="button"
                      className={`ag-platform-btn ${form.platform === p ? 'ag-platform-active' : ''}`}
                      onClick={() => setForm(f => ({ ...f, platform: p }))}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ag-field">
                <label className="ag-label" htmlFor="message">Tell us about your agency</label>
                <textarea
                  id="message"
                  className="ag-textarea"
                  rows={4}
                  placeholder="What services do you offer? What industries do your clients operate in? What governance challenges are you facing?"
                  value={form.message}
                  onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
                />
              </div>

              {error && <p className="ag-error">{error}</p>}

              <button type="submit" className="btn-p ag-submit" disabled={submitting}>
                {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {submitting ? 'Submitting...' : 'Submit Application'}
              </button>
            </form>
          </R>
        )}
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Your clients need governance. You need recurring revenue.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <a href="#apply" className="btn-p">Apply Now <ArrowRight size={14} /></a>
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
.btn-p:disabled{opacity:0.5;cursor:not-allowed;transform:none}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;background:transparent;font-family:inherit}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.ag-hero{max-width:720px;margin:0 auto;padding:8rem 2rem 3rem;text-align:center}
.ag-badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:0.1em;color:var(--lp-subtle);background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:20px;padding:5px 14px;margin-bottom:1.5rem}
.ag-hero-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(2rem,4vw,2.8rem);font-weight:400;line-height:1.15;letter-spacing:-0.02em;color:var(--lp-heading);margin-bottom:1rem}
.ag-hero-accent{background:linear-gradient(135deg,#3b82f6,#8b5cf6);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.ag-hero-sub{font-size:15px;color:var(--lp-text);max-width:520px;margin:0 auto 2rem;line-height:1.6}

.ag-hero-stats{display:flex;align-items:center;justify-content:center;gap:2rem;margin-bottom:2rem;flex-wrap:wrap}
.ag-hero-stat{display:flex;flex-direction:column;align-items:center;gap:2px}
.ag-hero-stat-n{font-size:22px;font-weight:700;color:var(--lp-heading);letter-spacing:-0.03em}
.ag-hero-stat-l{font-size:11px;color:var(--lp-subtle)}

/* Value props */
.ag-vp-section{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.ag-vp-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
@media(max-width:800px){.ag-vp-grid{grid-template-columns:repeat(2,1fr)}}
@media(max-width:500px){.ag-vp-grid{grid-template-columns:1fr}}

.ag-vp{border:1px solid var(--lp-border);border-radius:10px;padding:20px 16px;background:var(--lp-card-bg);transition:transform 0.2s,box-shadow 0.2s}
.ag-vp:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,0.06)}
.ag-vp-icon-wrap{width:32px;height:32px;border-radius:8px;background:rgba(59,130,246,0.08);display:flex;align-items:center;justify-content:center;margin-bottom:10px}
.ag-vp-icon{color:#3b82f6}
.ag-vp-title{font-size:13px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.ag-vp-desc{font-size:11px;color:var(--lp-text);line-height:1.5}

/* How it works */
.ag-how-section{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.ag-how-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
@media(max-width:600px){.ag-how-grid{grid-template-columns:1fr}}

.ag-how-card{border:1px solid var(--lp-border);border-radius:10px;padding:20px 16px;background:var(--lp-card-bg);position:relative;transition:transform 0.2s}
.ag-how-card:hover{transform:translateY(-2px)}
.ag-how-step{font-size:28px;font-weight:700;color:rgba(59,130,246,0.12);letter-spacing:-0.04em;margin-bottom:4px;display:block;font-family:'JetBrains Mono','Fira Code',monospace}
.ag-how-title{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.ag-how-desc{font-size:12px;color:var(--lp-text);line-height:1.5}

/* Capabilities */
.ag-cap-section{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.ag-cap-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:700px){.ag-cap-grid{grid-template-columns:repeat(2,1fr)}}
@media(max-width:400px){.ag-cap-grid{grid-template-columns:1fr}}
.ag-cap-item{display:flex;align-items:center;gap:8px;padding:12px 14px;background:var(--lp-card-bg);font-size:12px;color:var(--lp-heading);transition:background 0.15s}
.ag-cap-item:hover{background:var(--lp-bg)}
.ag-cap-ck{color:#22c55e;flex-shrink:0}

/* Form */
.ag-form-section{max-width:640px;margin:0 auto;padding:3rem 2rem 4rem}
.ag-form-sub{font-size:14px;color:var(--lp-text);text-align:center;margin-bottom:2rem}

.ag-form{display:flex;flex-direction:column;gap:14px}
.ag-form-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:500px){.ag-form-row{grid-template-columns:1fr}}

.ag-field{display:flex;flex-direction:column;gap:4px}
.ag-label{font-size:11px;font-weight:600;color:var(--lp-heading);letter-spacing:0.02em}

.ag-input,.ag-textarea{font-size:13px;padding:9px 12px;border-radius:8px;border:1px solid var(--lp-border);background:var(--lp-card-bg);color:var(--lp-heading);font-family:inherit;transition:border-color 0.2s;outline:none;width:100%;box-sizing:border-box}
.ag-input:focus,.ag-textarea:focus{border-color:rgba(59,130,246,0.5)}
.ag-textarea{resize:vertical;min-height:80px}

.ag-platform-group{display:flex;gap:6px;flex-wrap:wrap}
.ag-platform-btn{font-size:12px;padding:6px 14px;border-radius:6px;border:1px solid var(--lp-border);background:transparent;color:var(--lp-text);cursor:pointer;transition:all 0.2s;font-family:inherit}
.ag-platform-btn:hover{border-color:var(--lp-heading);color:var(--lp-heading)}
.ag-platform-active{border-color:rgba(59,130,246,0.5);background:rgba(59,130,246,0.06);color:#3b82f6}

.ag-submit{width:100%;justify-content:center;margin-top:6px}

.ag-error{font-size:12px;color:#ef4444;padding:6px 10px;background:rgba(239,68,68,0.06);border-radius:6px}

/* Success state */
.ag-success{text-align:center;padding:2rem 1rem}
.ag-success-icon{width:48px;height:48px;border-radius:50%;background:rgba(34,197,94,0.1);display:flex;align-items:center;justify-content:center;margin:0 auto 1rem;color:#22c55e}
.ag-success-h{font-size:18px;font-weight:600;color:var(--lp-heading);margin-bottom:6px}
.ag-success-p{font-size:13px;color:var(--lp-text);max-width:380px;margin:0 auto;line-height:1.6}
`;
