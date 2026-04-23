import { useMemo, useState } from 'react';
import { riskCalc } from '../../content/landing';

/**
 * Interactive "what does one agent misfire cost" calculator. Purely
 * client-side. Inputs are conservative and visible — we want the visitor
 * to see every assumption rather than trust an opaque number.
 *
 * Math (per month):
 *   financial_actions  = actions * pct_financial
 *   dup_charges        = financial_actions * 0.008     // retry-loop rate
 *   dup_cost           = dup_charges * avg_refund_disputed($180)
 *   dispute_fees       = dup_charges * (15 + 0.029 * 180)
 *   pii_actions        = actions * pct_pii
 *   pii_incidents      = pii_actions / 10000 * 0.004
 *   pii_cost           = pii_incidents * 14000
 *   webhook_actions    = actions * pct_webhook
 *   ssrf_near_miss     = webhook_actions / 120000
 *   expected_annual    = (dup_cost + dispute_fees + pii_cost) * 12
 */

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${Math.round(n).toLocaleString()}`;
  return `$${n.toFixed(2)}`;
}

function fmtK(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n)}`;
}

export default function RiskCalcIsland() {
  const [actions, setActions] = useState<number>(riskCalc.defaults.actions_per_month);
  const [pctFinancial, setPctFinancial] = useState<number>(riskCalc.defaults.pct_financial);
  const [pctPii, setPctPii] = useState<number>(riskCalc.defaults.pct_pii);
  const [pctWebhook, setPctWebhook] = useState<number>(riskCalc.defaults.pct_webhook);

  const math = useMemo(() => {
    const financial = actions * (pctFinancial / 100);
    const dupCharges = financial * 0.008;
    const avgRefund = 180;
    const dupCost = dupCharges * avgRefund;
    const disputeFees = dupCharges * (15 + 0.029 * avgRefund);

    const piiActions = actions * (pctPii / 100);
    const piiIncidents = (piiActions / 10_000) * 0.004;
    const piiCost = piiIncidents * 14_000;

    const webhookActions = actions * (pctWebhook / 100);
    const ssrfNearMiss = webhookActions / 120_000;

    const monthly = dupCost + disputeFees + piiCost;
    const annual = monthly * 12;

    return {
      financial, dupCharges, dupCost, disputeFees,
      piiActions, piiIncidents, piiCost,
      webhookActions, ssrfNearMiss,
      monthly, annual,
    };
  }, [actions, pctFinancial, pctPii, pctWebhook]);

  return (
    <div className="rc-wrap">
      <div className="rc-inputs">
        <div className="rc-field">
          <label className="rc-label" htmlFor="rc-actions">Actions / month</label>
          <div className="rc-input-row">
            <input
              id="rc-actions"
              type="range" min={500} max={100_000} step={500}
              value={actions}
              onChange={(e) => setActions(Number(e.target.value))}
            />
            <span className="rc-value">{fmtK(actions)}</span>
          </div>
        </div>

        <div className="rc-field">
          <label className="rc-label" htmlFor="rc-fin">% that move money</label>
          <div className="rc-input-row">
            <input
              id="rc-fin"
              type="range" min={0} max={100} step={1}
              value={pctFinancial}
              onChange={(e) => setPctFinancial(Number(e.target.value))}
            />
            <span className="rc-value">{pctFinancial}%</span>
          </div>
        </div>

        <div className="rc-field">
          <label className="rc-label" htmlFor="rc-pii">% that handle PII</label>
          <div className="rc-input-row">
            <input
              id="rc-pii"
              type="range" min={0} max={100} step={1}
              value={pctPii}
              onChange={(e) => setPctPii(Number(e.target.value))}
            />
            <span className="rc-value">{pctPii}%</span>
          </div>
        </div>

        <div className="rc-field">
          <label className="rc-label" htmlFor="rc-wh">% that hit external URLs</label>
          <div className="rc-input-row">
            <input
              id="rc-wh"
              type="range" min={0} max={100} step={1}
              value={pctWebhook}
              onChange={(e) => setPctWebhook(Number(e.target.value))}
            />
            <span className="rc-value">{pctWebhook}%</span>
          </div>
        </div>

        <details className="rc-assumptions">
          <summary className="rc-assumptions-summary">Show assumptions</summary>
          <ul className="rc-assumptions-list">
            {riskCalc.assumptions.map((a) => (
              <li key={a} className="rc-assumption">{a}</li>
            ))}
          </ul>
        </details>
      </div>

      <div className="rc-results">
        <div className="rc-headline">
          <span className="rc-headline-label">Expected annual loss at this scale</span>
          <span className="rc-headline-value">{fmtUsd(math.annual)}</span>
          <span className="rc-headline-sub">{fmtUsd(math.monthly)} / month · with no governance in place</span>
        </div>

        <div className="rc-breakdown">
          <div className="rc-break-row">
            <div className="rc-break-top">
              <span className="rc-break-label">Duplicate charges from retry loops</span>
              <span className="rc-break-value">{fmtUsd(math.dupCost * 12)} / yr</span>
            </div>
            <p className="rc-break-d">
              {math.dupCharges.toFixed(1)} dup refunds / month × $180 avg. Stryda&rsquo;s idempotency gate drops this to 0 — same key returns the stored result.
            </p>
          </div>

          <div className="rc-break-row">
            <div className="rc-break-top">
              <span className="rc-break-label">Stripe dispute fees on dup refunds</span>
              <span className="rc-break-value">{fmtUsd(math.disputeFees * 12)} / yr</span>
            </div>
            <p className="rc-break-d">
              $15 + 2.9% per dispute on {math.dupCharges.toFixed(1)} duplicated refunds / month.
            </p>
          </div>

          <div className="rc-break-row">
            <div className="rc-break-top">
              <span className="rc-break-label">PII-leak incident exposure</span>
              <span className="rc-break-value">{fmtUsd(math.piiCost * 12)} / yr</span>
            </div>
            <p className="rc-break-d">
              {math.piiIncidents.toFixed(3)} expected incidents / month × $14k floor cost. Stryda&rsquo;s redaction boundary removes the root cause.
            </p>
          </div>

          <div className="rc-break-row rc-break-muted">
            <div className="rc-break-top">
              <span className="rc-break-label">SSRF / callback near-miss frequency</span>
              <span className="rc-break-value">{(math.ssrfNearMiss * 12).toFixed(2)} / yr</span>
            </div>
            <p className="rc-break-d">
              Usually non-monetary but the tail risk is severe. Stryda blocks DNS-rebound destinations at send time.
            </p>
          </div>
        </div>

        <div className="rc-stamp">
          <span className="rc-stamp-dot" />
          Controlled denial, not a postmortem. Stryda neutralizes this exposure for the cost of a seat plan.
        </div>
      </div>

      <style>{`
        .rc-wrap {
          display: grid; gap: 18px;
          grid-template-columns: 1fr;
          margin-top: 28px;
        }
        @media (min-width: 900px) {
          .rc-wrap { grid-template-columns: 360px 1fr; align-items: start; }
        }

        .rc-inputs {
          background: var(--lp-card-bg);
          border: 1px solid var(--lp-border);
          border-radius: var(--lp-radius-lg);
          padding: 18px;
          display: flex; flex-direction: column; gap: 16px;
        }
        .rc-field { display: flex; flex-direction: column; gap: 6px; }
        .rc-label {
          font-family: var(--lp-font-mono); font-size: 11px;
          text-transform: uppercase; letter-spacing: 0.12em;
          color: var(--lp-subtle); font-weight: 500;
        }
        .rc-input-row { display: flex; align-items: center; gap: 10px; }
        .rc-input-row input[type=range] {
          flex: 1; accent-color: var(--lp-accent);
          height: 4px;
        }
        .rc-value {
          font-family: var(--lp-font-mono); font-size: 13px;
          color: var(--lp-heading); font-weight: 600;
          min-width: 48px; text-align: right;
        }
        .rc-assumptions {
          border-top: 1px dashed var(--lp-border);
          padding-top: 14px;
        }
        .rc-assumptions-summary {
          font-family: var(--lp-font-mono); font-size: 11px;
          color: var(--lp-accent); cursor: pointer;
          text-transform: uppercase; letter-spacing: 0.1em;
          list-style: none;
        }
        .rc-assumptions-summary::-webkit-details-marker { display: none; }
        .rc-assumptions-list {
          list-style: disc; padding-left: 20px; margin: 10px 0 0;
          display: flex; flex-direction: column; gap: 6px;
        }
        .rc-assumption {
          font-size: 11.5px; color: var(--lp-subtle); line-height: 1.55;
        }

        .rc-results {
          background: var(--lp-card-bg);
          border: 1px solid var(--lp-border);
          border-radius: var(--lp-radius-lg);
          padding: 22px 20px;
          display: flex; flex-direction: column; gap: 18px;
        }
        .rc-headline {
          display: flex; flex-direction: column; gap: 6px;
          padding-bottom: 14px;
          border-bottom: 1px solid var(--lp-border-soft);
        }
        .rc-headline-label {
          font-family: var(--lp-font-mono); font-size: 11px;
          text-transform: uppercase; letter-spacing: 0.12em;
          color: var(--lp-subtle); font-weight: 500;
        }
        .rc-headline-value {
          font-family: var(--lp-font-serif);
          font-size: clamp(34px, 5vw, 48px); font-weight: 400;
          line-height: 1; color: var(--lp-rose);
          letter-spacing: -0.02em;
        }
        .rc-headline-sub {
          font-size: 12.5px; color: var(--lp-subtle);
        }
        .rc-breakdown {
          display: flex; flex-direction: column; gap: 12px;
        }
        .rc-break-row {
          padding: 12px 14px;
          border-radius: var(--lp-radius);
          border: 1px solid var(--lp-border-soft);
          background: var(--lp-card-bg-soft);
          display: flex; flex-direction: column; gap: 6px;
        }
        .rc-break-muted { opacity: 0.8; }
        .rc-break-top {
          display: flex; justify-content: space-between; align-items: baseline; gap: 12px;
        }
        .rc-break-label {
          font-size: 13px; color: var(--lp-heading); font-weight: 500;
        }
        .rc-break-value {
          font-family: var(--lp-font-mono); font-size: 13px;
          color: var(--lp-heading); font-weight: 600;
        }
        .rc-break-d {
          font-size: 12px; color: var(--lp-subtle); line-height: 1.5; margin: 0;
        }
        .rc-stamp {
          display: inline-flex; align-items: center; gap: 8px;
          padding: 10px 14px; border-radius: 999px;
          background: var(--lp-ok-soft); border: 1px solid var(--lp-ok-border);
          color: var(--lp-ok); font-size: 12px; font-weight: 500;
          align-self: flex-start;
        }
        .rc-stamp-dot {
          width: 6px; height: 6px; border-radius: 50%;
          background: var(--lp-ok);
        }
      `}</style>
    </div>
  );
}
