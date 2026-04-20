import { useState } from 'react';
import { form as formContent } from '../../content/agencies';

/**
 * Partner-program application form. React island (`client:load`) because
 * it has local state (form fields, submitting/success/error).
 *
 * POSTs to /api/governance/agencies/apply — same origin as the Astro
 * marketing site (FastAPI serves both). Endpoint is verified at
 * backend/routes_billing.py:1411 (AgencyApplication lead row, public).
 *
 * Fallback: if the POST fails, surface a mailto link so the user still
 * has a way to reach us. Never leave the user with an error and no path
 * forward.
 */
export default function AgencyForm() {
  const [fields, setFields] = useState({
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
    if (!fields.agency_name.trim() || !fields.email.trim()) {
      setError('Agency name and email are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(formContent.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Submission failed (${res.status})`);
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="ag-success">
        <div className="ag-success-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M20 6L9 17l-5-5"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h3 className="ag-success-h">{formContent.successHeading}</h3>
        <p className="ag-success-p">{formContent.successBody}</p>
        <a href="/" className="btn-g ag-success-back">Back to home</a>
      </div>
    );
  }

  return (
    <form className="ag-form" onSubmit={handleSubmit} noValidate>
      <div className="ag-form-row">
        <div className="ag-field">
          <label className="ag-label" htmlFor="agency_name">Agency name *</label>
          <input
            id="agency_name"
            className="ag-input"
            placeholder="Acme Automations"
            value={fields.agency_name}
            onChange={(e) =>
              setFields((f) => ({ ...f, agency_name: e.target.value }))
            }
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
            value={fields.email}
            onChange={(e) =>
              setFields((f) => ({ ...f, email: e.target.value }))
            }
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
            value={fields.website}
            onChange={(e) =>
              setFields((f) => ({ ...f, website: e.target.value }))
            }
          />
        </div>
        <div className="ag-field">
          <label className="ag-label" htmlFor="client_count">Approximate client count</label>
          <input
            id="client_count"
            className="ag-input"
            placeholder="e.g. 10-25"
            value={fields.client_count}
            onChange={(e) =>
              setFields((f) => ({ ...f, client_count: e.target.value }))
            }
          />
        </div>
      </div>

      <div className="ag-field">
        <span className="ag-label">Primary automation platform</span>
        <div className="ag-platform-group" role="radiogroup" aria-label="Primary automation platform">
          {formContent.platforms.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={fields.platform === p}
              className={`ag-platform-btn ${fields.platform === p ? 'ag-platform-active' : ''}`}
              onClick={() =>
                setFields((f) => ({
                  ...f,
                  platform: f.platform === p ? '' : p,
                }))
              }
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
          value={fields.message}
          onChange={(e) =>
            setFields((f) => ({ ...f, message: e.target.value }))
          }
        />
      </div>

      {error && (
        <div className="ag-error" role="alert">
          <p className="ag-error-msg">{error}</p>
          <p className="ag-error-fallback">
            Or email us directly:{' '}
            <a href={`mailto:${formContent.fallbackMailto}`}>
              {formContent.fallbackMailto}
            </a>
          </p>
        </div>
      )}

      <button type="submit" className="btn-p ag-submit" disabled={submitting}>
        {submitting ? 'Submitting…' : 'Submit Application'}
      </button>
    </form>
  );
}
