import { useMemo, useState } from 'react';
import { liveDemo } from '../../content/landing';

/**
 * Interactive stryda.check_action simulator. The visitor picks a tool call
 * from the left rail; the island evaluates it against the (static) policy
 * bundle declared in content/landing.ts and renders:
 *   - the JSON-RPC request that would hit mcp_server.py
 *   - the pipeline's decision + reason string
 *   - a (fake) signed attestation header so the shape is visible
 *   - the ledger row that would land in the user's hash chain
 *
 * Everything runs client-side. There is no network call — the point is to
 * show the *shape* of a production decision. Latency numbers come from
 * content and are descriptive of the real P50/P95 we observe on our own
 * deployment, not a claim that this JS island runs in 38ms.
 */

type Decision = 'allow' | 'escalate' | 'deny';
type Scenario = (typeof liveDemo.scenarios)[number];

function toneFor(d: Decision): string {
  if (d === 'allow') return 'ok';
  if (d === 'escalate') return 'amber';
  return 'rose';
}

function canonicalJson(obj: unknown): string {
  return JSON.stringify(obj, null, 2);
}

function mockHash(seed: string): string {
  // Deterministic pseudo-hash for UI only. The real chain uses SHA-256;
  // this is just a 64-char hex string so the shape is recognizable.
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const base = Math.abs(h).toString(16).padStart(8, '0');
  return (base + base + base + base + base + base + base + base).slice(0, 64);
}

function buildRequest(s: Scenario) {
  return {
    jsonrpc: '2.0',
    id: s.id,
    method: 'tools/call',
    params: {
      name: 'stryda.check_action',
      arguments: {
        tool: s.tool,
        args: s.args,
        idempotency_key: `idem_${s.id}_${Math.floor(Date.now() / 1000)}`,
      },
    },
  };
}

function buildResponse(s: Scenario) {
  const jti = mockHash(s.id + ':jti').slice(0, 32);
  const att = mockHash(s.id + ':attestation');
  return {
    jsonrpc: '2.0',
    id: s.id,
    result: {
      decision: s.decision,
      reason: s.reason,
      latency_ms: s.latency_ms,
      attestation: {
        alg: 'EdDSA',
        jti,
        signature: att,
        kid: 'stryda-signing-2026-q2',
      },
      ledger_entry_id: mockHash(s.id + ':ledger').slice(0, 40),
    },
  };
}

export default function LiveDemoIsland() {
  const [selectedId, setSelectedId] = useState<string>(liveDemo.scenarios[0].id);
  const [runFlash, setRunFlash] = useState<number>(0);

  const scenario = useMemo(
    () => liveDemo.scenarios.find((s) => s.id === selectedId) ?? liveDemo.scenarios[0],
    [selectedId],
  );

  const request = useMemo(() => buildRequest(scenario), [scenario]);
  const response = useMemo(() => buildResponse(scenario), [scenario, runFlash]);
  const tone = toneFor(scenario.decision as Decision);

  return (
    <div className="demo-wrap">
      <div className="demo-panel demo-left">
        <div className="demo-panel-head">
          <span className="demo-panel-eyebrow">Tool call</span>
          <span className="demo-panel-hint">Pick a scenario</span>
        </div>
        <ul className="demo-scen-list" role="listbox" aria-label="Scenarios">
          {liveDemo.scenarios.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                role="option"
                aria-selected={s.id === selectedId}
                className={`demo-scen${s.id === selectedId ? ' demo-scen-active' : ''}`}
                onClick={() => {
                  setSelectedId(s.id);
                  setRunFlash((n) => n + 1);
                }}
              >
                <span className={`demo-scen-dot demo-scen-dot-${toneFor(s.decision as Decision)}`} />
                <span className="demo-scen-body">
                  <span className="demo-scen-title">{s.title}</span>
                  <span className="demo-scen-tool">{s.tool}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <div className="demo-policy">
          <div className="demo-policy-head">Active policy bundle</div>
          <ul className="demo-policy-list">
            {liveDemo.policyBundle.map((p) => (
              <li key={p.rule} className="demo-policy-row">
                <code className="demo-policy-rule">{p.rule}</code>
                <span className={`demo-policy-effect demo-policy-effect-${p.effect.startsWith('allow') ? 'ok' : p.effect.startsWith('escalate') ? 'amber' : 'rose'}`}>
                  {p.effect}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="demo-panel demo-right">
        <div className="demo-panel-head">
          <span className="demo-panel-eyebrow">Pipeline</span>
          <span className={`demo-badge demo-badge-${tone}`}>
            <span className="demo-badge-dot" />
            decision: {scenario.decision}
          </span>
        </div>

        <div className="demo-phase-strip">
          {['auth', 'validate', 'policy', 'budget', 'audit'].map((phase, i) => {
            const denied = scenario.decision === 'deny' && (
              (phase === 'policy' && (scenario.reason.startsWith('policy.') || scenario.reason.startsWith('redaction_'))) ||
              (phase === 'budget' && scenario.reason.startsWith('budget_')) ||
              (phase === 'validate' && scenario.reason.startsWith('callback_'))
            );
            const escalated = scenario.decision === 'escalate' && phase === 'policy';
            const cls = denied ? 'demo-phase-denied' : escalated ? 'demo-phase-escalated' : 'demo-phase-pass';
            return (
              <div key={phase} className={`demo-phase ${cls}`}>
                <span className="demo-phase-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="demo-phase-t">{phase}</span>
              </div>
            );
          })}
        </div>

        <div className="demo-io">
          <div className="demo-io-block">
            <div className="demo-io-head">Request → /api/mcp</div>
            <pre className="demo-code"><code>{canonicalJson(request)}</code></pre>
          </div>
          <div className="demo-io-block">
            <div className="demo-io-head">Response</div>
            <pre className={`demo-code demo-code-${tone}`} key={runFlash}><code>{canonicalJson(response)}</code></pre>
          </div>
        </div>

        <div className="demo-ledger">
          <div className="demo-ledger-head">Ledger row written (per-user hash chain)</div>
          <div className="demo-ledger-row">
            <span className={`demo-led-status demo-led-status-${tone}`}>{scenario.decision === 'allow' ? 'authorized' : scenario.decision === 'escalate' ? 'escalated' : 'blocked'}</span>
            <span className="demo-led-tool">{scenario.tool}</span>
            <span className="demo-led-reason">{scenario.reason}</span>
            <span className="demo-led-time">{scenario.latency_ms}ms</span>
          </div>
        </div>
      </div>

      <style>{`
        .demo-wrap {
          display: grid; gap: 14px;
          grid-template-columns: 1fr;
          margin-top: 28px;
        }
        @media (min-width: 900px) {
          .demo-wrap { grid-template-columns: 320px 1fr; align-items: start; }
        }

        .demo-panel {
          background: var(--lp-card-bg);
          border: 1px solid var(--lp-border);
          border-radius: var(--lp-radius-lg);
          padding: 14px;
          display: flex; flex-direction: column; gap: 12px;
          min-width: 0;
        }
        .demo-panel-head {
          display: flex; align-items: center; justify-content: space-between; gap: 12px;
        }
        .demo-panel-eyebrow {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          text-transform: uppercase; letter-spacing: 0.14em;
          color: var(--lp-subtle); font-weight: 600;
        }
        .demo-panel-hint {
          font-family: var(--lp-font-mono); font-size: 10.5px; color: var(--lp-faint);
        }

        .demo-scen-list {
          list-style: none; padding: 0; margin: 0;
          display: flex; flex-direction: column; gap: 6px;
        }
        .demo-scen {
          width: 100%; text-align: left;
          background: transparent; border: 1px solid transparent;
          padding: 10px 10px; border-radius: 8px;
          display: flex; align-items: center; gap: 10px;
          color: var(--lp-text); cursor: pointer;
          transition: background var(--lp-dur) var(--lp-ease-soft),
                      border-color var(--lp-dur) var(--lp-ease-soft),
                      transform var(--lp-dur) var(--lp-ease-soft);
        }
        .demo-scen:hover { background: var(--lp-bg-sunken); }
        .demo-scen-active {
          background: var(--lp-bg-sunken);
          border-color: var(--lp-border);
        }
        .demo-scen-dot {
          width: 8px; height: 8px; border-radius: 50%;
          flex-shrink: 0;
        }
        .demo-scen-dot-ok { background: var(--lp-ok); }
        .demo-scen-dot-amber { background: var(--lp-amber); }
        .demo-scen-dot-rose { background: var(--lp-rose); }
        .demo-scen-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .demo-scen-title {
          font-size: 13px; color: var(--lp-heading); line-height: 1.3;
        }
        .demo-scen-tool {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          color: var(--lp-subtle);
        }

        .demo-policy {
          border-top: 1px dashed var(--lp-border);
          padding-top: 12px; display: flex; flex-direction: column; gap: 6px;
        }
        .demo-policy-head {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          text-transform: uppercase; letter-spacing: 0.14em;
          color: var(--lp-subtle); font-weight: 600;
        }
        .demo-policy-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; }
        .demo-policy-row {
          display: flex; justify-content: space-between; align-items: center; gap: 8px;
          font-size: 11.5px;
        }
        .demo-policy-rule {
          font-family: var(--lp-font-mono); font-size: 11px;
          color: var(--lp-text);
        }
        .demo-policy-effect {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          padding: 2px 6px; border-radius: 4px;
          font-weight: 500;
        }
        .demo-policy-effect-ok { background: var(--lp-ok-soft); color: var(--lp-ok); }
        .demo-policy-effect-amber { background: var(--lp-amber-soft); color: var(--lp-amber); }
        .demo-policy-effect-rose { background: var(--lp-rose-soft); color: var(--lp-rose); }

        .demo-badge {
          display: inline-flex; align-items: center; gap: 6px;
          font-family: var(--lp-font-mono); font-size: 11px; font-weight: 500;
          padding: 4px 10px; border-radius: 999px;
        }
        .demo-badge-ok { background: var(--lp-ok-soft); color: var(--lp-ok); border: 1px solid var(--lp-ok-border); }
        .demo-badge-amber { background: var(--lp-amber-soft); color: var(--lp-amber); border: 1px solid var(--lp-amber-border); }
        .demo-badge-rose { background: var(--lp-rose-soft); color: var(--lp-rose); border: 1px solid var(--lp-rose-border); }
        .demo-badge-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }

        .demo-phase-strip {
          display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px;
        }
        .demo-phase {
          display: flex; flex-direction: column; gap: 2px;
          padding: 8px 10px; border-radius: 8px;
          border: 1px solid var(--lp-border-soft);
          background: var(--lp-card-bg-soft);
          transition: all var(--lp-dur) var(--lp-ease-soft);
        }
        .demo-phase-n {
          font-family: var(--lp-font-mono); font-size: 9.5px;
          color: var(--lp-subtle); letter-spacing: 0.1em;
        }
        .demo-phase-t {
          font-family: var(--lp-font-mono); font-size: 11.5px;
          color: var(--lp-heading); text-transform: lowercase;
        }
        .demo-phase-pass {
          border-color: var(--lp-ok-border);
          background: var(--lp-ok-soft);
        }
        .demo-phase-pass .demo-phase-t { color: var(--lp-ok); }
        .demo-phase-escalated {
          border-color: var(--lp-amber-border);
          background: var(--lp-amber-soft);
        }
        .demo-phase-escalated .demo-phase-t { color: var(--lp-amber); }
        .demo-phase-denied {
          border-color: var(--lp-rose-border);
          background: var(--lp-rose-soft);
        }
        .demo-phase-denied .demo-phase-t { color: var(--lp-rose); }

        .demo-io {
          display: grid; gap: 10px;
          grid-template-columns: 1fr;
        }
        @media (min-width: 1100px) { .demo-io { grid-template-columns: 1fr 1fr; } }
        .demo-io-block { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
        .demo-io-head {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          text-transform: uppercase; letter-spacing: 0.14em;
          color: var(--lp-subtle); font-weight: 600;
        }
        .demo-code {
          font-family: var(--lp-font-mono); font-size: 11px;
          background: #0b1020; color: #d6e1ff;
          padding: 12px; border-radius: 8px;
          overflow-x: auto; max-height: 280px;
          margin: 0; line-height: 1.5;
          animation: demoFlash 0.36s var(--lp-ease-soft);
          border: 1px solid #161f3d;
        }
        .demo-code-ok { border-color: #0e4232; }
        .demo-code-amber { border-color: #4d3a13; }
        .demo-code-rose { border-color: #4a1a20; }
        @keyframes demoFlash {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .demo-ledger {
          border-top: 1px dashed var(--lp-border);
          padding-top: 12px; display: flex; flex-direction: column; gap: 8px;
        }
        .demo-ledger-head {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          text-transform: uppercase; letter-spacing: 0.14em;
          color: var(--lp-subtle); font-weight: 600;
        }
        .demo-ledger-row {
          display: grid; grid-template-columns: auto auto 1fr auto; gap: 10px;
          align-items: center; padding: 8px 12px;
          border-radius: 8px; background: var(--lp-bg-sunken);
          border: 1px solid var(--lp-border-soft);
          font-size: 12px;
        }
        .demo-led-status {
          font-family: var(--lp-font-mono); font-size: 10.5px; font-weight: 500;
          padding: 2px 8px; border-radius: 999px;
        }
        .demo-led-status-ok { background: var(--lp-ok-soft); color: var(--lp-ok); }
        .demo-led-status-amber { background: var(--lp-amber-soft); color: var(--lp-amber); }
        .demo-led-status-rose { background: var(--lp-rose-soft); color: var(--lp-rose); }
        .demo-led-tool { font-family: var(--lp-font-mono); font-size: 11.5px; color: var(--lp-text); }
        .demo-led-reason { color: var(--lp-subtle); font-size: 11.5px; }
        .demo-led-time { font-family: var(--lp-font-mono); font-size: 11px; color: var(--lp-faint); }
      `}</style>
    </div>
  );
}
