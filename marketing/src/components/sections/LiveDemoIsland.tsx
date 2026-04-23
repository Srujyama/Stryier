import { useEffect, useMemo, useRef, useState } from 'react';
import { liveDemo } from '../../content/landing';

/**
 * Real-pipeline Stryda check_action demo.
 *
 * The visitor picks a scenario (or types a custom amount) and the island
 * POSTs to the unauthenticated ``/api/public/demo/check-action`` endpoint
 * (``backend/routes_demo.py``). That endpoint funnels the call through
 * ``backend/mcp/pipeline.py::run`` against a dedicated ``demo@stryda.local``
 * tenant seeded with the same starter refund policies every new account
 * gets (`backend/user_defaults.py`). The response — decision, reason,
 * latency_ms, Ed25519-signed attestation JWT, ledger row id — is the
 * exact envelope production ``/api/v1/check-action`` returns. Nothing is
 * mocked.
 *
 * UX:
 *  - Left rail: pick a scenario. A click fills the amount/reason/action
 *    fields in the form and fires one live request.
 *  - Right panel: form + "Run" button, live request/response JSON, phase
 *    strip coloured by the pipeline's raw decision, "Verify this JWT"
 *    button that opens a modal linking to jwt.io with the JWT preselected.
 *
 * The endpoint is IP-rate-limited (15 calls/min) and tool-allowlisted to
 * ``payments.refund`` only — scenarios that aren't refunds (PII email,
 * SSRF callback, budget blast) still display their intended decision but
 * mark the result clearly as "static illustration" so nothing is stubbed-
 * yet-claimed-real. Refund scenarios are the ones the starter policies
 * back and therefore the ones the live endpoint can honestly evaluate.
 */

type RawDecision = 'allow' | 'escalate' | 'deny';
type Decision = 'authorized' | 'escalated' | 'denied';
type Scenario = (typeof liveDemo.scenarios)[number];

interface Attestation {
  jwt: string;
  jti: string;
  kid: string;
  algorithm?: string;
  signed_at?: string;
  expires_at?: string;
}

interface DemoResponse {
  decision: Decision;
  raw_decision: RawDecision;
  reason: string;
  check_id: string;
  escalation_id: string | null;
  duration_ms: number;
  attestation: Attestation | null;
  demo_notice: string;
}

type Mode = 'live' | 'static';

function toneFor(raw: RawDecision): 'ok' | 'amber' | 'rose' {
  if (raw === 'allow') return 'ok';
  if (raw === 'escalate') return 'amber';
  return 'rose';
}

function canonicalJson(obj: unknown): string {
  return JSON.stringify(obj, null, 2);
}

/** Extract amount (USD number) from scenario.args for pre-fill. Non-refund
 * scenarios lack it and we just leave the current value untouched. */
function scenarioAmount(s: Scenario): number | null {
  const a = (s.args as Record<string, unknown>) ?? {};
  const v = a.amount;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}

/** Whether a scenario maps to our allowlisted live-demo tool. Everything
 * else still renders (with its canned decision + a "static illustration"
 * badge) because the marketing value of showing PII / SSRF / budget
 * scenarios is higher than hiding them — just don't claim they're live. */
function scenarioMode(s: Scenario): Mode {
  return s.tool.startsWith('payments.refund') ? 'live' : 'static';
}

function buildStaticResponse(s: Scenario): DemoResponse {
  const raw = s.decision as RawDecision;
  const decisionMap: Record<RawDecision, Decision> = {
    allow: 'authorized',
    escalate: 'escalated',
    deny: 'denied',
  };
  return {
    decision: decisionMap[raw],
    raw_decision: raw,
    reason: s.reason,
    check_id: 'static-illustration',
    escalation_id: null,
    duration_ms: s.latency_ms,
    attestation: null,
    demo_notice:
      'Static illustration — the starter demo tenant only carries policies for payments.refund. Sign up to try other tools live.',
  };
}

function LiveDemoIsland() {
  const initial = liveDemo.scenarios[0];
  const [selectedId, setSelectedId] = useState<string>(initial.id);
  const [amount, setAmount] = useState<string>(String(scenarioAmount(initial) ?? 42));
  const [reason, setReason] = useState<string>(String((initial.args as Record<string, unknown>).reason ?? 'customer_request'));
  const [response, setResponse] = useState<DemoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(scenarioMode(initial));
  const [showVerify, setShowVerify] = useState(false);
  const firstRunRef = useRef(true);

  const scenario = useMemo(
    () => liveDemo.scenarios.find((s) => s.id === selectedId) ?? liveDemo.scenarios[0],
    [selectedId],
  );

  // One-shot initial request so visitors see a real response immediately
  // (rather than an empty right panel). Uses the initial scenario's
  // amount/reason so the displayed result matches the highlighted rail
  // entry. Falls back silently if the backend is unreachable — the
  // homepage must remain renderable even if /api/public/demo is down.
  useEffect(() => {
    if (!firstRunRef.current) return;
    firstRunRef.current = false;
    if (scenarioMode(initial) === 'live') {
      void runLive(String(scenarioAmount(initial) ?? 42), String((initial.args as Record<string, unknown>).reason ?? 'customer_request'));
    } else {
      setResponse(buildStaticResponse(initial));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runLive(amtStr: string, rsn: string) {
    setLoading(true);
    setError(null);
    try {
      const amt = Number.parseFloat(amtStr);
      if (!Number.isFinite(amt) || amt < 0) {
        setError('Amount must be a positive number.');
        return;
      }
      if (amt > 20_000) {
        setError('Public demo caps amount at $20,000. Sign up for higher limits.');
        return;
      }
      const res = await fetch('/api/public/demo/check-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amt,
          action_type: 'payments.refund',
          tool: 'payments.refund',
          reason: rsn || 'customer_request',
        }),
      });
      if (res.status === 429) {
        setError('Rate limit hit (15 demo runs / minute). Try again in a few seconds.');
        return;
      }
      if (!res.ok) {
        const txt = await res.text();
        setError(`Demo endpoint returned ${res.status}: ${txt.slice(0, 160)}`);
        return;
      }
      const data = (await res.json()) as DemoResponse;
      setResponse(data);
      setMode('live');
    } catch (e) {
      setError((e as Error).message || 'Network error talking to demo endpoint.');
    } finally {
      setLoading(false);
    }
  }

  function onScenarioClick(s: Scenario) {
    setSelectedId(s.id);
    const amt = scenarioAmount(s);
    const rsn = (s.args as Record<string, unknown>).reason;
    const isLive = scenarioMode(s) === 'live';
    setMode(isLive ? 'live' : 'static');
    if (amt !== null) setAmount(String(amt));
    if (typeof rsn === 'string') setReason(rsn);
    if (isLive) {
      void runLive(amt !== null ? String(amt) : amount, typeof rsn === 'string' ? rsn : reason);
    } else {
      setResponse(buildStaticResponse(s));
      setError(null);
    }
  }

  function onRunClick() {
    // Manual runs always go live (we don't expose the static scenarios via
    // the form — only via the left-rail click-throughs). The action_type
    // and tool are locked to payments.refund to match the allowlist the
    // backend enforces.
    void runLive(amount, reason);
  }

  const tone = response ? toneFor(response.raw_decision) : 'ok';
  const request = {
    jsonrpc: '2.0',
    id: scenario.id,
    method: 'tools/call',
    params: {
      name: 'stryda.check_action',
      arguments: {
        tool: 'payments.refund',
        action_type: 'payments.refund',
        args: { amount: Number.parseFloat(amount) || 0, currency: 'USD', reason },
        idempotency_key: 'demo-<server-synthesized>',
      },
    },
  };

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
                onClick={() => onScenarioClick(s)}
              >
                <span className={`demo-scen-dot demo-scen-dot-${toneFor(s.decision as RawDecision)}`} />
                <span className="demo-scen-body">
                  <span className="demo-scen-title">{s.title}</span>
                  <span className="demo-scen-tool">
                    {s.tool}
                    {scenarioMode(s) === 'live' ? (
                      <span className="demo-scen-livetag">LIVE</span>
                    ) : (
                      <span className="demo-scen-statictag">ILLUSTRATION</span>
                    )}
                  </span>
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
            {loading ? 'running…' : response ? `decision: ${response.raw_decision}` : 'idle'}
            {mode === 'static' && response ? ' · illustration' : ''}
            {mode === 'live' && response ? ' · live' : ''}
          </span>
        </div>

        <div className="demo-form">
          <label className="demo-form-row">
            <span className="demo-form-label">action_type</span>
            <span className="demo-form-static">payments.refund</span>
          </label>
          <label className="demo-form-row">
            <span className="demo-form-label">amount (USD)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={20000}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="demo-form-input"
            />
          </label>
          <label className="demo-form-row">
            <span className="demo-form-label">reason</span>
            <input
              type="text"
              maxLength={120}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="demo-form-input"
            />
          </label>
          <div className="demo-form-actions">
            <button
              type="button"
              onClick={onRunClick}
              disabled={loading}
              className="demo-form-run"
            >
              {loading ? 'Running…' : 'Run stryda.check_action'}
            </button>
            {error ? <span className="demo-form-err">{error}</span> : null}
          </div>
        </div>

        <div className="demo-phase-strip">
          {['auth', 'validate', 'policy', 'budget', 'audit'].map((phase, i) => {
            const raw = response?.raw_decision;
            const denied = raw === 'deny' && phase === 'policy';
            const escalated = raw === 'escalate' && phase === 'policy';
            const cls = denied ? 'demo-phase-denied' : escalated ? 'demo-phase-escalated' : raw ? 'demo-phase-pass' : 'demo-phase-idle';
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
            <div className="demo-io-head">Request → /api/public/demo/check-action</div>
            <pre className="demo-code"><code>{canonicalJson(request)}</code></pre>
          </div>
          <div className="demo-io-block">
            <div className="demo-io-head">
              Response
              {response?.attestation?.jwt ? (
                <button
                  type="button"
                  onClick={() => setShowVerify(true)}
                  className="demo-verify-btn"
                >
                  Verify this JWT →
                </button>
              ) : null}
            </div>
            <pre className={`demo-code demo-code-${tone}`}><code>{response ? canonicalJson(response) : '// waiting for first run…'}</code></pre>
          </div>
        </div>

        {response ? (
          <div className="demo-ledger">
            <div className="demo-ledger-head">
              Ledger row {mode === 'live' ? 'written' : '(would be written)'} — per-user hash chain
            </div>
            <div className="demo-ledger-row">
              <span className={`demo-led-status demo-led-status-${tone}`}>
                {response.raw_decision === 'allow' ? 'authorized' : response.raw_decision === 'escalate' ? 'escalated' : 'blocked'}
              </span>
              <span className="demo-led-tool">payments.refund</span>
              <span className="demo-led-reason">{response.reason}</span>
              <span className="demo-led-time">{response.duration_ms}ms</span>
            </div>
          </div>
        ) : null}

        {response ? (
          <p className="demo-notice">{response.demo_notice}</p>
        ) : null}
      </div>

      {showVerify && response?.attestation?.jwt ? (
        <VerifyJwtModal
          jwt={response.attestation.jwt}
          jti={response.attestation.jti}
          kid={response.attestation.kid}
          onClose={() => setShowVerify(false)}
        />
      ) : null}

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
          display: inline-flex; align-items: center; gap: 6px;
        }
        .demo-scen-livetag {
          font-size: 9px; letter-spacing: 0.1em;
          background: var(--lp-ok-soft); color: var(--lp-ok);
          border: 1px solid var(--lp-ok-border);
          padding: 1px 5px; border-radius: 3px; font-weight: 600;
        }
        .demo-scen-statictag {
          font-size: 9px; letter-spacing: 0.1em;
          background: var(--lp-bg-sunken); color: var(--lp-faint);
          border: 1px solid var(--lp-border-soft);
          padding: 1px 5px; border-radius: 3px; font-weight: 600;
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

        .demo-form {
          display: flex; flex-direction: column; gap: 8px;
          padding: 10px 12px; border: 1px solid var(--lp-border-soft);
          border-radius: 8px; background: var(--lp-card-bg-soft);
        }
        .demo-form-row {
          display: grid; grid-template-columns: 120px 1fr; gap: 10px;
          align-items: center; font-size: 12px;
        }
        .demo-form-label {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          color: var(--lp-subtle); text-transform: lowercase;
        }
        .demo-form-static {
          font-family: var(--lp-font-mono); font-size: 11px;
          color: var(--lp-text); opacity: 0.85;
        }
        .demo-form-input {
          font-family: var(--lp-font-mono); font-size: 12px;
          background: var(--lp-bg-sunken); color: var(--lp-text);
          border: 1px solid var(--lp-border-soft); border-radius: 6px;
          padding: 6px 10px; outline: none; width: 100%;
          transition: border-color var(--lp-dur) var(--lp-ease-soft);
        }
        .demo-form-input:focus { border-color: var(--lp-accent); }
        .demo-form-actions {
          display: flex; align-items: center; gap: 12px;
          margin-top: 4px;
        }
        .demo-form-run {
          font-family: var(--lp-font-sans); font-size: 12px; font-weight: 600;
          background: var(--lp-accent); color: var(--lp-accent-fg, #fff);
          border: 1px solid var(--lp-accent); border-radius: 6px;
          padding: 7px 14px; cursor: pointer;
          transition: transform var(--lp-dur) var(--lp-ease-soft), opacity var(--lp-dur) var(--lp-ease-soft);
        }
        .demo-form-run:hover:not(:disabled) { transform: translateY(-1px); }
        .demo-form-run:disabled { opacity: 0.55; cursor: default; }
        .demo-form-err {
          font-size: 11px; color: var(--lp-rose);
          font-family: var(--lp-font-mono);
        }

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
        .demo-phase-idle { opacity: 0.75; }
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
          display: flex; align-items: center; gap: 8px;
          justify-content: space-between;
        }
        .demo-verify-btn {
          font-family: var(--lp-font-mono); font-size: 10.5px;
          background: transparent; color: var(--lp-accent);
          border: 1px solid var(--lp-accent); border-radius: 4px;
          padding: 2px 8px; cursor: pointer;
          text-transform: none; letter-spacing: 0;
          transition: background var(--lp-dur) var(--lp-ease-soft);
        }
        .demo-verify-btn:hover { background: var(--lp-accent-soft, rgba(90,120,255,0.12)); }
        .demo-code {
          font-family: var(--lp-font-mono); font-size: 11px;
          background: #0b1020; color: #d6e1ff;
          padding: 12px; border-radius: 8px;
          overflow-x: auto; max-height: 280px;
          margin: 0; line-height: 1.5;
          border: 1px solid #161f3d;
        }
        .demo-code-ok { border-color: #0e4232; }
        .demo-code-amber { border-color: #4d3a13; }
        .demo-code-rose { border-color: #4a1a20; }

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

        .demo-notice {
          margin: 0; padding-top: 8px; font-size: 11px; line-height: 1.5;
          color: var(--lp-faint); font-family: var(--lp-font-sans);
        }
      `}</style>
    </div>
  );
}

function VerifyJwtModal(props: { jwt: string; jti: string; kid: string; onClose: () => void }) {
  const { jwt, jti, kid, onClose } = props;
  const [copied, setCopied] = useState(false);

  // jwt.io's debugger reads the JWT from the URL fragment. Pre-filling
  // it saves the visitor a paste and makes the "verifiable" story
  // tangible — they see the EdDSA header + decoded claims immediately.
  const jwtIoHref = `https://jwt.io/?value=${encodeURIComponent(jwt)}`;

  async function copyJwt() {
    try {
      await navigator.clipboard.writeText(jwt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked — no-op.
    }
  }

  return (
    <div className="vj-overlay" role="dialog" aria-modal="true" aria-label="Verify attestation JWT" onClick={onClose}>
      <div className="vj-modal" onClick={(e) => e.stopPropagation()}>
        <div className="vj-head">
          <div>
            <p className="vj-eyebrow">Verify this decision</p>
            <h3 className="vj-title">Ed25519 attestation JWT</h3>
          </div>
          <button type="button" className="vj-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <p className="vj-body">
          Every decision is signed with Stryda's Ed25519 key. The JWT below is <strong>real</strong>, issued
          by <code>backend/mcp/attestations.py</code> and bound to the ledger row <code>{jti}</code> with key id <code>{kid}</code>.
          Verify it offline against our public JWKS — no API call needed.
        </p>
        <pre className="vj-jwt"><code>{jwt}</code></pre>
        <div className="vj-actions">
          <button type="button" className="vj-btn vj-btn-ghost" onClick={copyJwt}>
            {copied ? 'Copied' : 'Copy JWT'}
          </button>
          <a className="vj-btn vj-btn-ghost" href="/api/.well-known/jwks.json" target="_blank" rel="noreferrer">
            View JWKS →
          </a>
          <a className="vj-btn vj-btn-primary" href={jwtIoHref} target="_blank" rel="noreferrer">
            Open in jwt.io →
          </a>
        </div>
        <style>{`
          .vj-overlay {
            position: fixed; inset: 0; z-index: 80;
            background: rgba(2, 6, 20, 0.65);
            display: flex; align-items: center; justify-content: center;
            padding: 20px;
          }
          .vj-modal {
            background: var(--lp-card-bg);
            border: 1px solid var(--lp-border);
            border-radius: var(--lp-radius-lg);
            box-shadow: 0 20px 60px rgba(0,0,0,0.4);
            width: 100%; max-width: 640px;
            padding: 22px 24px; display: flex; flex-direction: column; gap: 14px;
          }
          .vj-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
          .vj-eyebrow {
            font-family: var(--lp-font-mono); font-size: 10.5px;
            letter-spacing: 0.14em; text-transform: uppercase;
            color: var(--lp-subtle); margin: 0;
          }
          .vj-title {
            font-family: var(--lp-font-sans); font-size: 18px; font-weight: 600;
            color: var(--lp-heading); margin: 2px 0 0 0;
          }
          .vj-close {
            background: transparent; border: none; color: var(--lp-faint);
            font-size: 22px; line-height: 1; cursor: pointer;
            padding: 0; width: 24px; height: 24px;
          }
          .vj-body {
            margin: 0; font-size: 13px; line-height: 1.55;
            color: var(--lp-text);
          }
          .vj-body code {
            font-family: var(--lp-font-mono); font-size: 11.5px;
            color: var(--lp-subtle);
          }
          .vj-jwt {
            font-family: var(--lp-font-mono); font-size: 10.5px;
            background: #0b1020; color: #d6e1ff;
            padding: 10px 12px; border-radius: 8px;
            margin: 0; line-height: 1.55;
            max-height: 140px; overflow: auto; word-break: break-all;
          }
          .vj-actions {
            display: flex; gap: 10px; flex-wrap: wrap;
          }
          .vj-btn {
            font-family: var(--lp-font-sans); font-size: 12px; font-weight: 600;
            padding: 8px 14px; border-radius: 6px;
            cursor: pointer; text-decoration: none;
            display: inline-flex; align-items: center; gap: 6px;
          }
          .vj-btn-primary {
            background: var(--lp-accent); color: var(--lp-accent-fg, #fff);
            border: 1px solid var(--lp-accent);
          }
          .vj-btn-ghost {
            background: transparent; color: var(--lp-text);
            border: 1px solid var(--lp-border);
          }
          .vj-btn-ghost:hover { background: var(--lp-bg-sunken); }
        `}</style>
      </div>
    </div>
  );
}

export default LiveDemoIsland;
