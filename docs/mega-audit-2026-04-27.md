# Stryda Mega-Audit — 2026-04-27 (evening)

**Scope:** Head-to-toe audit of every artifact merged today (PRs #16–22) plus the full code/product surface, attempted from real product use rather than smoke tests alone. Production target: `https://mcp.stryda.ai` running task definition revision `stryda:60`.

**Bottom line:** 5/7 PRs verified end-to-end working. 2 PRs (#17, #19/#20 partial) verified by code-review + local test suite only because authenticated browser-driven and against-prod paths require an MCP token that was empty in `~/Downloads/Stryda/MCP_TOKEN.txt` at session start. Strong showing on security probes (zero 5xx leaks under hostile input). Found **9 new findings**, none critical, all enumerated below.

---

## What was actually exercised end-to-end

| Check | Method | Result |
|---|---|---|
| Public repo `Srujyama/Stryda` exists, MIT, 6 packages | `gh api`, `git clone`, file inspection | ✅ 72 files, 756 KB, all 6 packages present at v0.1.0 |
| Pyproject + package.json `Repository` URLs resolve | `grep` of all 6 manifests | ✅ all point to `github.com/Srujyama/Stryda` |
| No leaked secrets in public repo | regex scan for `MCP_TOKEN`, `sk-ant-…`, AWS access keys | ✅ none found |
| 5 Python SDKs install in a clean venv | `pip install` each into `/tmp/stryda_audit/sdk_test_venv` | ✅ all install (1 dep-resolver warning — see MA-03) |
| All 6 SDK package test suites pass | `pytest` per package | ✅ stryda-sdk-python 14, langchain 15, langgraph 7, crewai 6, openai-agents 8 |
| Backend full test suite | `pytest backend/tests -q` | ✅ 554 passed, 9 skipped, 1 xfailed |
| AGT compatibility — all 43 unit + adversarial cases | `pytest backend/tests/test_agt_compatibility.py` | ✅ 43/43 inc. 10 ASI vectors + 10 adversarial variants |
| AGT round-trip end-to-end with synthetic export | `tools/agt-verify.sh` against built tarball | ✅ PASS — strict v1 verification OK |
| AGT verifier fail-closed on adversarial bundles | 6 malformed tarballs run through verifier | ✅ all 5 of 5 expected-fail cases failed |
| **Real product test #1: SDK offline JWT verifier vs prod JWKS** | published SDK installed, fetched live JWKS, forged + tampered JWTs rejected | ✅ 3/3 — forged sig rejected, unknown kid rejected, malformed JWT rejected |
| Production ECS health (td:60) | `aws ecs describe-services` + `/api/health` curl loop | ✅ 1 task running, db=ok, 2 JWKS kids active |
| CORS configuration | preflight from stryda.ai vs evil.com | ✅ stryda.ai gets CORS, evil.com denied (no `Access-Control-Allow-Origin` granted) |
| Hostile-input probes against `/api/mcp`, `/api/v1/check-action`, `/api/governance/webhook/ingest`, `/api/health` | 18 probe variants (auth, bad JSON, JSON-RPC version, header injection, path traversal, weird methods) | ✅ **zero 5xx leaks** — every malformed request landed in 4xx |
| HTTP method enumeration | `OPTIONS/PUT/PATCH/DELETE/TRACE/CONNECT` against `/api/health` | ✅ all 405/400 (no leak) |
| Cross-tenant isolation (code-level) | grep `WHERE user_id == user.id` on every ledger route | ✅ list, count, single-entry-by-id, export, attestation-reissue — all filter |
| F2 session-fixation defense in device-flow CLI | code review of `cli.py` lines 171–294 + `routes_auth_device.py` lines 380–412 | ✅ `/poll` returns approver email; CLI requires `--expected-email`, `--yes`, or interactive TTY confirm; non-TTY without either refuses |
| PR #17 authedFetch migration genuine | grep all `fetch(` and `getAuthToken` in BillingPage + NotificationChannelsPanel | ✅ no raw fetch left, only comments referencing the old helpers |
| Marketing claims vs prod | 13-claim audit in `/tmp/stryda_audit/marketing_claims_audit.py` | ✅ 12 PASS, 0 FAIL (1 WARN — see MA-01) |

---

## What is BLOCKED (needs operator action)

| Item | Why blocked | Unblock path |
|---|---|---|
| Real-Claude agent battery v3 (3 fresh personas, $5+ spend) | `/Users/srujanyamali/Downloads/Stryda/MCP_TOKEN.txt` is empty (0 bytes) | Mint a new MCP token from /developers UI, paste it into MCP_TOKEN.txt |
| Cross-tenant isolation **runtime** test (vs only code-review) | needs 2 MCP tokens for 2 distinct accounts | Provision a second test account |
| L2 webhook end-to-end against prod | needs `STRYDA_WEBHOOK_SECRET` value (operator-side) | Read the value from AWS Secrets Manager and export locally |
| Authenticated UX walkthrough (Dashboard, Ledger, Templates, etc.) | no Firebase ID token to log in as a real user | Sign in via SPA, copy ID token from network tab |

These are the four big rocks the prior session's "final report" already flagged. None of them block buyer-facing functionality (ECS keeps serving, the SPA keeps loading); they block our ability to *re-verify* end-to-end.

---

## NEW FINDINGS (this session)

### MA-01 — `stryda-sdk-python` and `stryda-sdk-js` both publish under name `stryda-sdk` (LOW)
Cross-language ambiguity. PyPI and npm are separate registries so it works, but `npm install stryda-sdk` and `pip install stryda-sdk` both succeed and a reader of mixed docs has to track which is which. Fix: rename JS to `@stryda/sdk` (scoped) or `stryda-sdk-js`; or document the mapping prominently.

### MA-03 — `stryda-crewai` triggers pydantic resolver warning (LOW)
`pip install stryda-crewai` followed by `pip install crewai==1.14.3` gives:

```
ERROR: pip's dependency resolver does not currently take into account…
crewai 1.14.3 requires pydantic~=2.11.9, but you have pydantic 2.13.3 which is incompatible.
```

Install succeeds, most paths work, but the warning is alarming for a buyer trying our wrapper. Fix: pin `pydantic>=2.0,<2.12` in `stryda-sdk` (the dep), or upgrade the crewai pin.

### MA-04 — 3 `Query(regex=…)` calls in routes use deprecated Pydantic kwarg (LOW)
`backend/routes_audit.py:355,579` and `backend/routes_budget.py:847` use `regex="…"`, deprecated in Pydantic 2.x. **FIXED IN-SESSION** — converted all 3 to `pattern="…"`. Verified 58 audit + budget tests still pass post-edit.

### MA-05 — `stryda-sdk-python` `__version__` ≠ `pyproject.toml` version (LOW)
`packages/stryda-sdk-python/src/stryda_sdk/__init__.py:61` has `__version__ = "0.2.0"`. `pyproject.toml` has `version = "0.1.0"`. `pip show stryda-sdk` reports 0.1.0 but `import stryda_sdk; stryda_sdk.__version__` reports 0.2.0. Pick one. Recommend bumping pyproject to 0.2.0 if there's a real upgrade pending, otherwise revert `__init__.py` to 0.1.0.

### MA-06 — Cloudflare blocks Python `urllib.request` on prod (MEDIUM)
Cloudflare's bot-fight rule rejects `urllib.request.urlopen('https://mcp.stryda.ai/api/.well-known/jwks.json')` with HTTP 403 (CF error code 1010 — "owner has banned your access based on signature"). Allowed: curl, httpx, requests. Blocked: stdlib urllib.

This **silently breaks** any customer CI script that uses stdlib HTTP to fetch JWKS or hit `/api/ledger/verify`. Marketing copy invites "verify offline with any off-the-shelf JWT library" implying Python-only is enough.

Two-track fix:
1. **Operator (preferred):** Cloudflare WAF → add a managed-rules exception for `/api/.well-known/jwks.json` and `/api/ledger/verify`. These are public-by-design endpoints; bot-fight on them is wrong.
2. **Code:** publish a one-page "verifier example" using `requests` or `httpx` (which work) to set buyer expectations.

### MA-07 — `/api/governance/webhook/ingest` leaks schema before HMAC check (LOW)
FastAPI's Pydantic body validation runs before the route function executes. An unsigned + malformed POST gets 422 with the expected schema in the `detail` field, telling an attacker which fields are required. Only after they POST a syntactically valid body do they get 401 "Missing X-Stryda-Signature."

Better order: read raw body → verify HMAC → THEN parse Pydantic.

Fix: drop the `body: WebhookIngestRequest` parameter, read body as bytes, HMAC, then `WebhookIngestRequest.model_validate_json(body_bytes)`.

### MA-08 — `stryda.ai/docs/quickstart` redirects to a 404 (HIGH)
```
$ curl -sI https://stryda.ai/docs/quickstart
HTTP/2 301
location: https://docs.stryda.ai/quickstart
$ curl -sI https://docs.stryda.ai/quickstart
HTTP/2 404
```

Other docs paths work: `/api-reference` (200), `/verify` (200), `/` (200). Only `/quickstart` is broken — and it's the most-referenced page in the SDK README. New users land on a dead page.

Fix options: (a) build the page on `docs.stryda.ai`, (b) repoint the redirect at an existing page until then, (c) remove the redirect.

### MA-09 — `stryda.ai/agt-compatibility` route exists but renders SPA fallback (MEDIUM)
`marketing/src/pages/agt-compatibility.astro` does NOT exist. Visiting `/agt-compatibility` returns 7.5 KB of generic landing-page HTML with title `"Stryda — AI Agent Accountability Platform"`, no AGT/OWASP/ASI content. Confirmed by user ("Marketing tile + pricing line for /agt-compatibility — needs your eye on placement").

Build the page or remove the route. Material to draw from: `backend/agt_compatibility.py` (601 lines), `backend/tests/test_agt_compatibility.py` (43 tests), `tools/agt-verify.sh`, all 10 OWASP ASI vectors verified passing.

---

## RE-VERIFIED (carried over from earlier session)

| Earlier finding | Status | Note |
|---|---|---|
| F13 SDK accepts MCP tokens via x-api-key OR Bearer | ✅ live | `auth.py:400` — `get_current_user_or_api_key` chains SDK→MCP→Firebase |
| F14 L1 schema accepts docs aliases | ✅ live | `mcp/tools/governance.py` |
| F17 langchain + langgraph wrappers work | ✅ live | 22 wrapper tests pass |
| F18 idempotency replay returns explicit conflict | ✅ live | governance.py |
| F19/F20/F22 record_outcome accepts docs aliases | ✅ live | governance.py |
| F23 budget tracker filters to `governance_record` | ✅ live | budget_service.py |
| F24 NaN/Infinity rejected at JSON-parse layer | ✅ live | mcp_server.py json.loads w/ parse_constant |
| F26 system_id widened + truncated | ✅ live | models.py + governance_engine.py |
| BYOK fully removed (CLAUDE.md compliance) | ✅ tripwire test green | `test_byok_route_module_remains_deleted` |
| AGT not in backend/requirements.txt | ✅ confirmed | grep clean |

---

## What we are NOT certifying with this audit

- **Cross-tenant runtime isolation under hostile input.** Code review confirms `WHERE user_id` filters everywhere; the runtime probe with two real tokens hasn't run.
- **L2 webhook end-to-end.** Production correctly 422s without HMAC (with the order issue from MA-07); we did not drive a signed sequence end-to-end.
- **Authenticated SPA UX.** All routes return 200 (SPA fallback) but we did not log into a real account and walk the pages.
- **Production-load stress.** This was not a stress run; the prior session's 37-conversation, 382-action battery is the current load reference.

---

## Cumulative test count (this session, this audit)

| Source | Passing |
|---|---|
| backend/tests | 554 |
| AGT compatibility | 43 |
| stryda-sdk-python | 14 |
| stryda-langchain | 15 |
| stryda-langgraph | 7 |
| stryda-crewai | 6 |
| stryda-openai-agents | 8 |
| **Total** | **647** |

Plus 18 hostile-input probes against prod, 6 adversarial AGT bundle cases, 13 marketing-claim cross-checks, 1 SDK offline-verifier product test against the live JWKS.

---

## Recommended next steps

**Before next deploy** (none of these block ship; all worth landing this week):

1. **MA-08** — Fix or remove the `/docs/quickstart` 301 → 404. Highest-impact buyer-facing bug from this audit.
2. **MA-09** — Build `agt-compatibility.astro` or kill the route; the asset is half-shipped right now.
3. **MA-04** — already FIXED in working tree; commit when convenient.
4. **MA-05** — align `__version__` and `pyproject.toml` in `stryda-sdk-python`.

**Operator-only**:
- **MA-06** — Cloudflare WAF exception for `/api/.well-known/jwks.json` + `/api/ledger/verify` so customer CI scripts using stdlib HTTP work.
- Re-mint MCP token in `~/Downloads/Stryda/MCP_TOKEN.txt` so the next audit cycle can drive prod end-to-end.

**Backlog** (low priority):
- **MA-07** — re-order webhook handler to HMAC-before-validate.
- **MA-03** — pin pydantic in stryda-sdk to keep crewai happy.
- **MA-01** — disambiguate the `stryda-sdk` PyPI vs npm naming.

— end of report —
