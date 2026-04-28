/**
 * stryda-sdk — governance wrapper for agents that cannot route through MCP.
 *
 * Contract (Layer 3 — see docs/system-architecture.md):
 *
 *   check_action → if authorized, execute locally → record_outcome
 *
 * The wrapper is NOT a proxy: your code still calls Stripe / Twilio / OpenAI
 * directly. Stryda only sits in front of the decision and behind the receipt.
 *
 * Usage:
 *
 *   import { StrydaClient, governed } from "stryda-sdk";
 *
 *   // Reads process.env.STRYDA_API_KEY automatically when apiKey is omitted.
 *   const stryda = new StrydaClient();
 *   // baseUrl defaults to https://mcp.stryda.ai (override with
 *   //   STRYDA_BASE_URL env var or `new StrydaClient({ baseUrl: ... })`).
 *
 *   const result = await governed(
 *     stryda,
 *     {
 *       tool: "stripe.create_refund",
 *       actionType: "payment_refund",
 *       args: { chargeId, amountCents },
 *       costEstimate: amountCents / 100,
 *     },
 *     async () => stripe.refunds.create({ charge: chargeId, amount: amountCents })
 *   );
 *
 * Behaviour:
 *   - On `authorized`, runs `execute()`, reports success/error via
 *     `record_outcome`, returns the tool result (or rethrows).
 *   - On `escalated`, throws {@link PendingApproval} carrying the escalation
 *     id so the agent loop can surface it.
 *   - On `denied`, throws {@link PolicyDenied}.
 */

export type Decision = "authorized" | "escalated" | "denied";

export interface CheckActionRequest {
  /** Stable tool identifier — e.g. "stripe.create_refund". */
  tool: string;
  /** Governance action_type used by policy rules (default: "tool_call"). */
  actionType?: string;
  /** Tool arguments. Secrets (keys containing token/secret/password/…)
   *  are redacted server-side before being persisted. */
  args?: Record<string, unknown>;
  /** Pre-call cost estimate in USD — feeds budget caps. */
  costEstimate?: number;
  model?: string;
  tokens?: number;
  /** Stable id for the agent / process making the call. */
  agentId?: string;
  /** Retry-safe key. Repeated calls with the same value return the same
   *  decision instead of re-escalating. */
  idempotencyKey?: string;
}

export interface CheckActionResponse {
  decision: Decision;
  reason: string;
  /** Hand this back to record_outcome so audit rows link up. */
  checkId: string;
  escalationId: string | null;
  durationMs: number;
}

export interface RecordOutcomeRequest {
  tool: string;
  actionType?: string;
  /** From `CheckActionResponse.checkId`. */
  checkId?: string;
  outcome: "success" | "error" | "cancelled";
  providerRef?: string;
  costUsd?: number;
  latencyMs?: number;
  error?: string;
  agentId?: string;
}

export interface RecordOutcomeResponse {
  auditId: string;
  recordedAt: string;
  /** EdDSA JWT — verify offline against the JWKS at
   *  `${baseUrl}/api/.well-known/jwks.json` using {@link verifyAttestation}
   *  or any off-the-shelf JWT library. */
  attestation: string;
  attestationKid: string;
  attestationJti: string;
  attestationClaims: Record<string, unknown>;
}

export class StrydaError extends Error {
  constructor(message: string, public readonly detail?: unknown) {
    super(message);
    this.name = "StrydaError";
  }
}

export class PolicyDenied extends StrydaError {
  constructor(public readonly reason: string, public readonly checkId: string) {
    super(`Policy denied this action: ${reason}`);
    this.name = "PolicyDenied";
  }
}

export class PendingApproval extends StrydaError {
  constructor(
    public readonly reason: string,
    public readonly escalationId: string | null,
    public readonly checkId: string
  ) {
    super(`Approval required (${escalationId ?? "unknown"}): ${reason}`);
    this.name = "PendingApproval";
  }
}

export interface StrydaClientOptions {
  /** Falls back to process.env.STRYDA_API_KEY when omitted. */
  apiKey?: string;
  /** Falls back to process.env.STRYDA_BASE_URL, then the default
   *  https://mcp.stryda.ai. Override for self-hosted or dev. */
  baseUrl?: string;
  /** Per-request timeout in ms. Defaults to 10s. */
  timeoutMs?: number;
  /** Optional custom fetch (for testing). Defaults to globalThis.fetch. */
  fetch?: typeof fetch;
}

// Env-var convention. Mirror of the Python SDK — keep these in sync.
const ENV_API_KEY = "STRYDA_API_KEY";
const ENV_BASE_URL = "STRYDA_BASE_URL";
const DEFAULT_BASE_URL = "https://mcp.stryda.ai";

function readEnv(name: string): string | undefined {
  // `process` is undefined in browser contexts; guard rather than crash so
  // a bundled SDK works in the browser when apiKey is passed explicitly.
  const proc = (globalThis as any)?.process;
  return proc?.env?.[name];
}

export class StrydaClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: StrydaClientOptions = {}) {
    const resolvedKey = opts.apiKey ?? readEnv(ENV_API_KEY) ?? "";
    if (!resolvedKey) {
      throw new StrydaError(
        `StrydaClient: apiKey is required. Pass apiKey or set the ${ENV_API_KEY} environment variable.`
      );
    }
    const resolvedBase = opts.baseUrl ?? readEnv(ENV_BASE_URL) ?? DEFAULT_BASE_URL;
    this.apiKey = resolvedKey;
    this.baseUrl = resolvedBase.replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Pre-flight policy check. Does NOT execute the tool. */
  async checkAction(req: CheckActionRequest): Promise<CheckActionResponse> {
    const body = await this.post("/api/v1/check-action", {
      tool: req.tool,
      action_type: req.actionType ?? "tool_call",
      args: req.args ?? {},
      cost_estimate: req.costEstimate ?? 0,
      model: req.model ?? "",
      tokens: req.tokens ?? 0,
      agent_id: req.agentId ?? "default",
      idempotency_key: req.idempotencyKey,
    });
    return {
      decision: body.decision as Decision,
      reason: body.reason ?? "",
      checkId: body.check_id ?? "",
      escalationId: body.escalation_id ?? null,
      durationMs: body.duration_ms ?? 0,
    };
  }

  /** Record the terminal state of a governed call. Returns an attestation
   *  the caller can archive / hand to an auditor. */
  async recordOutcome(req: RecordOutcomeRequest): Promise<RecordOutcomeResponse> {
    const body = await this.post("/api/v1/record-outcome", {
      tool: req.tool,
      action_type: req.actionType ?? "tool_call",
      check_id: req.checkId ?? "",
      outcome: req.outcome,
      provider_ref: req.providerRef ?? "",
      cost_usd: req.costUsd ?? 0,
      latency_ms: req.latencyMs ?? 0,
      error: req.error ?? "",
      agent_id: req.agentId ?? "default",
    });
    return {
      auditId: body.audit_id,
      recordedAt: body.recorded_at,
      attestation: body.attestation,
      attestationKid: body.attestation_kid,
      attestationJti: body.attestation_jti,
      attestationClaims: body.attestation_claims ?? {},
    };
  }

  private async post(path: string, body: unknown): Promise<any> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      const json = text ? safeJson(text) : {};
      if (!res.ok) {
        throw new StrydaError(
          `Stryda ${res.status} on ${path}: ${json?.detail ?? text.slice(0, 200)}`,
          json
        );
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Convenience wrapper: check_action → execute → record_outcome.
 *
 *  Rethrows {@link PolicyDenied} / {@link PendingApproval} for non-authorized
 *  decisions so the caller's control flow matches the governance decision. */
export async function governed<T>(
  client: StrydaClient,
  req: CheckActionRequest,
  execute: () => Promise<T>
): Promise<T> {
  const check = await client.checkAction(req);
  if (check.decision === "denied") {
    throw new PolicyDenied(check.reason, check.checkId);
  }
  if (check.decision === "escalated") {
    throw new PendingApproval(check.reason, check.escalationId, check.checkId);
  }

  const startedAt = Date.now();
  let outcome: "success" | "error" = "success";
  let result: T | undefined;
  let error: unknown;
  try {
    result = await execute();
  } catch (e) {
    outcome = "error";
    error = e;
  }

  const latencyMs = Date.now() - startedAt;
  await client.recordOutcome({
    tool: req.tool,
    actionType: req.actionType,
    checkId: check.checkId,
    outcome,
    latencyMs,
    error: outcome === "error" ? String((error as Error)?.message ?? error) : "",
    agentId: req.agentId,
  });

  if (outcome === "error") throw error;
  return result as T;
}

// ── Offline attestation verifier ───────────────────────────────────────────
//
// Stryda attestations are EdDSA (Ed25519) JWTs signed by a key whose public
// half is published at `/api/.well-known/jwks.json`. Auditors can verify any
// stored attestation by fetching that JWKS once and using the verifier
// below — no Stryda API call required past the initial JWKS pull, and the
// JWKS itself is cacheable for the key-rotation window (5 minutes).
//
// We verify directly against SubtleCrypto's Ed25519 support rather than
// depend on a JWT library. That keeps the SDK one file with zero runtime
// deps. If you already use `jose` or similar, it will verify these tokens
// out of the box — no Stryda-specific glue needed.

function b64uDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = (s + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64uEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i] ?? 0);
  const b64 =
    typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
  return b64.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export interface Jwk {
  kty: string;
  crv: string;
  alg?: string;
  kid: string;
  x: string;
  use?: string;
}

export interface Jwks {
  keys: Jwk[];
}

/** Fetch the Stryda JWKS document. Caches nothing — callers that verify
 *  many attestations in a loop should fetch once and pass it to
 *  {@link verifyAttestation} repeatedly. */
export async function fetchJwks(
  baseUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)
): Promise<Jwks> {
  const base = baseUrl.replace(/\/+$/, "");
  const res = await fetchImpl(`${base}/api/.well-known/jwks.json`);
  if (!res.ok) throw new StrydaError(`fetchJwks: ${res.status} ${res.statusText}`);
  return (await res.json()) as Jwks;
}

/** Verify a Stryda attestation JWT (EdDSA) against a JWKS document.
 *
 *  Returns the decoded claims on success. Throws {@link StrydaError} when
 *  the signature does not verify, the `kid` is unknown, or the token is
 *  expired / not-yet-valid. No network calls — pass the JWKS in. */
export async function verifyAttestation(
  token: string,
  jwks: Jwks,
  opts: { audience?: string; leewaySeconds?: number; now?: number } = {}
): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new StrydaError("verifyAttestation: malformed JWT (expected 3 segments)");
  }
  const headerB64 = parts[0] as string;
  const payloadB64 = parts[1] as string;
  const sigB64 = parts[2] as string;

  const header = JSON.parse(new TextDecoder().decode(b64uDecode(headerB64)));
  if (header.alg !== "EdDSA" || header.typ !== "JWT") {
    throw new StrydaError(`verifyAttestation: unsupported header alg=${header.alg} typ=${header.typ}`);
  }

  const jwk = jwks.keys.find((k) => k.kid === header.kid && k.crv === "Ed25519");
  if (!jwk) throw new StrydaError(`verifyAttestation: unknown kid '${header.kid}'`);

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, alg: "EdDSA", ext: true, key_ops: ["verify"] } as any,
    { name: "Ed25519" } as any,
    false,
    ["verify"]
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  // Cast through BufferSource — TypeScript 5.7+ tightened the
  // ArrayBuffer/SharedArrayBuffer split; runtime semantics unchanged.
  const ok = await crypto.subtle.verify(
    { name: "Ed25519" } as any,
    key,
    b64uDecode(sigB64) as unknown as BufferSource,
    signingInput as unknown as BufferSource,
  );
  if (!ok) throw new StrydaError("verifyAttestation: signature does not verify");

  const claims = JSON.parse(new TextDecoder().decode(b64uDecode(payloadB64))) as Record<
    string,
    unknown
  >;
  const leeway = opts.leewaySeconds ?? 30;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const nbf = Number(claims.nbf ?? 0);
  const exp = Number(claims.exp ?? 0);
  if (nbf && now + leeway < nbf) throw new StrydaError("verifyAttestation: not yet valid (nbf)");
  if (exp && now - leeway > exp) throw new StrydaError("verifyAttestation: expired (exp)");
  if (opts.audience && claims.aud !== opts.audience) {
    throw new StrydaError(`verifyAttestation: wrong audience (${String(claims.aud)})`);
  }
  return claims;
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const __version__ = "0.1.0";

// Re-export b64u helpers for testing/tooling — not part of the stable surface.
export const _internal = { b64uDecode, b64uEncode };
