import { useEffect, useState } from 'react';
import { ledgerRows } from '../../content/landing';

/**
 * The only interactive piece of the homepage. Rendered as a React island
 * via `client:visible` in index.astro — the rest of the page ships zero JS.
 *
 * Deliberately no props. Copy lives in content/landing.ts so a non-engineer
 * can reword a row without editing TSX.
 */
export default function LedgerIsland() {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setOffset((o) => (o + 1) % ledgerRows.length), 3500);
    return () => clearInterval(t);
  }, []);

  const visible = Array.from({ length: 6 }, (_, i) => ledgerRows[(offset + i) % ledgerRows.length]);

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
