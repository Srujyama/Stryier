# CLAUDE.md — Project Guardrails

These rules apply to every session in this repo. Read them before touching code.

## Mandatory checks before declaring a task "done"

These exist because TypeScript compiling and tests passing do **not** mean the feature works. Runtime 404s and 500s slip through every other check. Follow these in order.

### 1. Frontend ↔ backend route sync

After any backend route change (add/rename/move/delete), grep the frontend for every caller and verify path + HTTP method match **exactly** — including trailing slashes and query params.

- Backend routes live in `backend/routes_*.py` and are registered in `backend/main.py`.
- Frontend callers live mainly in `src/api/*.ts` and individual page files under `src/pages/`.
- A rename on one side without the other = guaranteed 404.

### 2. Empty-state curl check

After any backend change, actually run the server and hit each changed endpoint with `curl` — including the empty-state case (no rows in DB, no workflows, no runs, new user with nothing yet). Paste the response.

- Empty-state crashes (`KeyError`, `AttributeError: NoneType`, `IndexError` on `result[0]`, `sum()` on `None`) are the #1 source of 500s on a fresh dashboard.
- If the endpoint queries a DB, test: (a) empty table, (b) one row, (c) many rows. The empty case is the one that breaks.

### 3. Never report UI-visible work done based on type checks or tests alone

For any change that renders in the browser:

- Load the page in a real browser (or at minimum curl the endpoint the page calls).
- Check the Network tab for any non-2xx responses — a red status on even one subresource means the task is not done.
- Check the server log for any `ERROR` or `Internal Server Error` lines during the request.

"TypeScript compiles" ≠ "the feature works." Say so explicitly if you cannot run the UI in this environment, rather than claiming success.

### 4. Read server logs before guessing on a 500

When the user reports an `Internal Server Error`, the first action is to read the server logs (stdout of the running backend, or the in-memory buffer at `/api/logs`) for the stack trace. Do not start patching suspected call sites from intuition.

- The real exception + line number is in the log.
- Patch the root cause, not the symptom. Wrapping everything in `try/except: pass` masks bugs and makes the next 500 even harder to find.

## Project layout (quick reference)

- Backend: FastAPI under `backend/`, entry `backend/main.py`. Routes mounted via `include_router`.
- Frontend: Vite + React under `src/`. API calls in `src/api/client.ts` and `src/api/firestoreApi.ts`.
- Static build output: `dist/` (served by FastAPI in production via SPA fallback in `main.py`).
- Auth: `backend/auth.py`, `get_current_user` dependency.
- MCP control plane: `backend/mcp/` (registry, pipeline, policy, audit, adapters, tools). Transport
  lives in `backend/mcp_server.py`. Architecture doc at `docs/mcp-architecture.md`.

## MCP guardrails

- **One server, not one per platform.** All tools hang off `/api/mcp` via the namespaced registry
  (`comms.*`, `payments.*`, `crm.*`, `workflow.*`). Do not spin up a second MCP server for a
  specific SaaS.
- **Never bypass the pipeline.** Tool handlers must go through `mcp.pipeline.run` — that is what
  enforces validation → policy → approval → adapter → audit. If you need something the pipeline
  does not expose, extend the pipeline, don't sidestep it.
- **Onboarding is `/onboarding`, not `/connections/setup`.** The legacy pasted-API-key page stays
  around for workflow retrofits but is not the primary flow.
