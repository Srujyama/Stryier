/**
 * ⚠️  UNWIRED — DO NOT REIMPORT WITHOUT A REAL DATA SOURCE.
 *
 * This island previously rendered ``ledgerRows`` from content/landing.ts
 * as a pseudo-live stream of fabricated agents. Removed from index.astro
 * on the Friday launch pass because the "Live" badge + invented agent
 * names (Sales Outreach, Support Bot, etc.) misrepresented actual
 * customer activity. See MISSION.md + the fake-data memory rule: no
 * invented data in marketing or product dashboards.
 *
 * Reuse path: when the public SSE stream at /api/ledger/stream is wired
 * to a public demo account, replace ``ledgerRows`` with an EventSource
 * subscription and add LedgerPreview back to index.astro.
 */
import { useEffect, useState } from 'react';

// Legacy fallback data — kept only so this file still type-checks while
// unwired. Do not ship to the homepage without replacing with a real feed.
const ledgerRows: readonly { s: string; agent: string; action: string; cost: string; t: string }[] = [];

export default function LedgerIsland() {
  const [offset, setOffset] = useState(0);
  const rowCount = ledgerRows.length;

  useEffect(() => {
    if (rowCount === 0) return;
    const t = setInterval(() => setOffset((o) => (o + 1) % rowCount), 3500);
    return () => clearInterval(t);
  }, [rowCount]);

  // Intentional empty-state guard: if a future caller re-imports this
  // island before wiring a real data source, it renders a visible
  // "unwired" frame instead of silently looping an empty array.
  if (rowCount === 0) {
    return (
      <div className="ui-frame" aria-hidden="true" style={{ padding: '2rem', textAlign: 'center' }}>
        <p style={{ fontSize: 12, color: '#8C8A84' }}>
          Ledger preview unwired — see LedgerIsland.tsx for the reuse path.
        </p>
      </div>
    );
  }

  const visible = Array.from({ length: 6 }, (_, i) => ledgerRows[(offset + i) % rowCount]);

  return (
    <div className="ui-frame" aria-hidden="true">
      <div className="ui-topbar">
        <div className="ui-topbar-left">
          <span className="ui-topbar-icon">S</span>
          <span className="ui-topbar-title">Governance Ledger</span>
          <span className="ui-topbar-sep">/</span>
          <span className="ui-topbar-sub">All clients</span>
        </div>
        <span className="ui-topbar-badge">Live</span>
      </div>
      <div className="ui-table">
        <div className="ui-thead">
          <span className="ui-th ui-th-status">Status</span>
          <span className="ui-th ui-th-agent">Agent</span>
          <span className="ui-th ui-th-action">Action</span>
          <span className="ui-th ui-th-cost">Cost</span>
          <span className="ui-th ui-th-time">Time</span>
        </div>
        {visible.map((r, i) => (
          <div key={`${offset}-${i}`} className={`ui-row${i === 0 ? ' ui-row-new' : ''}`}>
            <span className="ui-cell ui-th-status">
              <span className={`ui-status ui-s-${r.s}`}>{r.s}</span>
            </span>
            <span className="ui-cell ui-th-agent ui-agent-name">{r.agent}</span>
            <span className="ui-cell ui-th-action ui-action-text">{r.action}</span>
            <span className="ui-cell ui-th-cost ui-cost-text">{r.cost}</span>
            <span className="ui-cell ui-th-time ui-time-text">{r.t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
