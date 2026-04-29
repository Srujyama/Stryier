# Decisions page — browser verification (handoff for `claude --chrome`)

## What changed

The Decisions page (`/audit`, file `src/pages/AuditPage.tsx`) was reworked to:

1. Always group rows by `agent_id` so multi-agent accounts read as distinct sections.
2. Surface "which Stryda enforcement layer is managing this agent" — the
   MCP / SDK / API / Manual chip — pulled from `source_platform` on each
   ledger row (with an `agent_id` prefix fallback).
3. Resolve `agent_id = "mcp:<connection_id>"` to the human MCP-client name
   (Claude Desktop / Cursor / custom) by looking up `/api/mcp/clients`.
4. Add a 30-day summary strip (allowed / escalated / denied / avg latency
   / approved cost) using `/api/governance/ledger/stats` — only rendered
   when there are decisions. No fabrication on empty accounts.
5. Switch the data source from `/api/governance/ledger/live` → the richer
   `/api/governance/ledger` endpoint so previously-hidden fields
   (`agent_name`, `source_platform`, `model_used`, `duration_ms`,
   `tokens_used`, `scope_id`, `policy_id`) now render.
6. New columns per row: **Surface**, **Model**, **Latency** alongside
   the existing When / Decision / Action / Cost / Integrity hash.
7. Per-agent **Focus** button to scope the table to that agent
   (toggles off; chip in filter bar clears it).

Verify chain + CSV export buttons were not touched and must still work.

## Pre-flight

- App is served from the FastAPI backend in production (`/dist` SPA fallback).
  In dev, `npm run dev` serves the SPA on `http://localhost:5173` against
  `VITE_BACKEND_URL` (defaults to `https://stryda.ai`).
- Auth is Firebase. The verifier needs a real signed-in account. Use the
  `bobbyzli@berkeley.edu` account (the user's own login) — that's the
  only account where multi-agent state is realistic.
- Route to verify: `/audit`. Sidebar label: **Decisions**.

## Verification steps

For each step, capture a screenshot if anything looks off and note the
exact text observed.

### 1. Page loads, no console errors
- Open `/audit` in Chrome.
- DevTools → Console: there must be **zero** red errors during initial load.
- DevTools → Network: every request to `/api/governance/ledger`,
  `/api/governance/ledger/stats`, `/api/mcp/clients` returns **200**.
  A `401` means the auth token wasn't picked up — re-login and retry.
- DevTools → Network: there should be **no** request to
  `/api/governance/ledger/live` from this page anymore. Seeing one means
  a stale bundle is loaded — hard-refresh.

### 2. Empty-state contract (CLAUDE.md rule 2)
If the account has zero decisions:
- Page renders the **"No decisions yet"** empty state with a
  `Register an agent` button.
- The summary tiles (allowed / escalated / denied / avg latency)
  must **not** render at all in this case.
- The page must not show a fabricated row count, fake $ value, or
  pseudo-baseline metric. If you see one, that's a fake-data bug —
  flag it.

### 3. Single-agent account
If the account has decisions from exactly one agent:
- Exactly one section card renders.
- Section header shows: **agent name** (resolved MCP client name if
  available, otherwise short agent-id hash), the **kind** label
  (e.g. "Claude Desktop"), the **via MCP / SDK / API / Manual** chip,
  and the short agent-id chip.
- Roll-up on the right side of the header reads correctly:
  `N decisions · X allowed · Y escalated · Z denied · $… · last <date>`.
  Counts that are zero are omitted (no `0 allowed` clutter).
- Table columns in order: **When · Decision · Action · Surface · Model
  · Latency · Cost · Integrity hash**.
- Hovering the integrity hash chip shows the full SHA-256 in the title
  tooltip.

### 4. Multi-agent account (the headline change)
If the account has decisions from 2+ agents:
- Sections are sorted **descending by row count** — the most-active
  agent appears first.
- Each section's header has a different agent identity. Verify the
  surface chips are correct: rows ingested via the MCP server should
  show **MCP**, rows via the SDK wrapper should show **SDK**, rows via
  webhook/API ingest should show **API**, manual entries should show
  **Manual**.
- Click the **Focus** link in any section header. Confirm:
  - Other sections disappear.
  - Filter bar shows an `agent: <hash>` chip with a clear button.
  - Row counter at the top right of the panel updates correctly
    (`N / total rows · 1 agent`).
- Click **Focus** again on the same section (now reads "Clear filter"
  in that section's header) — all sections return.

### 5. Search
- Type a partial action name (e.g. `draft`) — only matching rows render
  inside each section, sections with zero matches still show the header
  but with empty body. Counter at top-right reflects the filtered total.
- Type a model name (e.g. `claude` or `gpt-4`) — rows where `model_used`
  contains that text should match.
- Type a surface name (e.g. `mcp` or `sdk`) — rows match by source.
- Clear the search; everything returns.

### 6. action_type filter (URL-driven)
- Navigate to `/audit?action_type=draft_email` (substitute an action
  type that exists in the account's ledger). The filter chip "action:
  draft_email" appears with a `clear` button. Only matching rows render.
- Click `clear`. URL drops the param. All rows return.

### 7. Verify chain (untouched behavior)
- Click **Verify chain** in the page header.
- Expect a green toast: "Chain verified · N rows, 0 broken".
- If a red "Chain broken" toast appears on a healthy account, the chain
  is genuinely broken — file a bug. Do not retry.

### 8. CSV export (untouched behavior)
- Click **Export**. A `ledger_export.csv` file downloads.
- Open it and confirm at least one row matches what's on screen
  (timestamp, action_type, decision).

### 9. Summary strip (when populated)
- If the account has 30-day activity, five tiles render at the top:
  **Decisions (30d) · Allowed (xx%) · Escalated (xx%) · Denied (xx%) · Avg latency**.
- Math check: `allowed + escalated + denied` should equal
  `total_actions` (or be off by at most 1–2 if a result string outside
  those three exists; flag if so).
- Avg latency should be in ms (e.g. `48ms`) or seconds (`1.20s`),
  never a raw integer like `1234.5`.

### 10. Row detail (the previously-hidden fields)
For at least one row, confirm:
- **Surface** column: shows `MCP` / `SDK` / `API` / `Manual`, never blank
  unless the row is from a pre-source_platform legacy ledger entry (in
  which case it falls back to the agent_id prefix — e.g. an `mcp:` agent
  shows `MCP`).
- **Model** column: shows the model string (e.g. `claude-opus-4-7`) or
  `—` honestly when not recorded. Never a fake placeholder.
- **Latency** column: shows time in ms/s or `—`. Never `0ms` or `NaN`.
- **Cost** column: shows `$X.YY` or `<$0.01` or `—`. Never `$NaN`,
  `$0.00` (unless the cost was genuinely zero — but we currently render
  `—` for zero), or a synthetic value.

## What "done" looks like

Report back to the user with:
- ✅ for each numbered step that passed.
- A screenshot for each section-grouped multi-agent state (step 4) and
  the populated summary strip (step 9).
- For any failure: the step number, the exact symptom, the relevant
  Network/Console line, and a guess at the root cause.

## What I am specifically worried about

These are the high-risk failure modes — please probe them deliberately:

1. **Surface chip wrong on legacy rows.** Pre-`source_platform` ledger
   rows fall back to the agent_id prefix. If an account has rows where
   `agent_id` doesn't start with `mcp:` / `sdk:` / `api:`, the surface
   shows `—`. Confirm that's what happens (not a crash, not a guess).

2. **Client-name resolution silently failing.** The header uses
   `/api/mcp/clients` to map `mcp:<id>` → "Claude Desktop". If the
   network call fails, the section header should fall back to the
   short agent_id, not crash. Force this by Network-throttling-blocking
   `/api/mcp/clients` and reloading; the page must still render.

3. **Action-type filter regression.** The previous SPA filtered
   `action_type` client-side after fetching `/live`; the new SPA passes
   it as a server-side query param to `/api/governance/ledger`.
   Confirm the chip + `clear` round-trip still works and the row count
   is correct after filtering.

4. **8-column table overflow.** The table grew from 6 to 8 columns. On
   a narrow viewport (resize the browser to ~1024px), confirm the table
   is still readable — horizontal scroll is acceptable, but truncation
   that hides the integrity hash entirely is not.

5. **Section header wraps badly on narrow viewports.** Verify the
   header `flex flex-wrap` doesn't push the roll-up onto a third line
   in a way that looks broken.

## Backend endpoint reference (for cross-checking)

- `GET /api/governance/ledger?limit=200&action_type=…`
  → `{ entries: LedgerEntry[], total, limit, offset }`
  Source: `backend/routes_ledger.py::list_ledger`.
- `GET /api/governance/ledger/stats?days=30`
  → `{ period_days, total_actions, by_result, total_cost_usd, total_tokens, avg_duration_ms, by_platform }`
  Source: `backend/routes_ledger.py::ledger_stats`.
- `GET /api/mcp/clients`
  → `{ clients: [{ id, name, kind, status, … }] }`
  Source: `backend/routes_mcp_clients.py::list_clients`.
- `GET /api/ledger/verify`
  → `{ ok, checked, broken, detail? }`
  Source: existing chain verifier; not changed in this PR.
- `POST /api/governance/ledger/export?format=csv` — CSV download path.

## Files changed

- `src/api/governance.ts` — `LedgerEntry` expanded; `LedgerStats` added;
  `listLedgerEntries` switched to `/api/governance/ledger`; `ledgerStats`
  wrapper added; `qk.ledgerStats` query key added.
- `src/pages/AuditPage.tsx` — full re-layout to per-agent sections,
  surface chips, summary strip, model/latency columns. Verify chain
  + CSV export untouched.
