# End-to-End tests

Playwright specs that drive a real browser against a running Stryda stack.
They live here instead of under `tests/` to keep them out of the pytest
discovery and because they have a separate toolchain (`@playwright/test`).

## Prereqs

1. Install browsers once:
   ```bash
   pnpm exec playwright install --with-deps
   ```
2. Start the backend and frontend dev servers in two terminals:
   ```bash
   # Terminal A — backend (port 8000)
   cd backend && uvicorn main:app --reload --port 8000

   # Terminal B — frontend (port 5173)
   pnpm dev
   ```

## Run

```bash
# All specs on both browsers (chromium + firefox)
pnpm test:e2e

# Single spec
pnpm exec playwright test e2e/signup-to-first-workflow.spec.ts

# Headed, with devtools
pnpm exec playwright test --headed --project=chromium

# Against a deployed env (staging, preview)
E2E_BASE_URL=https://staging.stryda.ai pnpm test:e2e
```

## Specs

- `signup-to-first-workflow.spec.ts` — Brand-new user reaches the dashboard,
  creates a workflow, runs it, and sees a completed run.
- `budget-alert.spec.ts` — User sets a $1 monthly cap, sees the overage
  state, and acknowledges the alert banner.
- `audit-export.spec.ts` — Admin loads the audit page (addon gated) and
  triggers a CSV/JSON export, plus a regression check that the audit page
  does not return 5xx on an empty user (CLAUDE.md mandatory check #2).

## Why these three?

They cover the money-critical paths: user onboarding, cost control, and
compliance/audit. Regressions in any of them would hurt trust or revenue.
Everything else is covered by pytest (backend) + Vitest (frontend).

## Debugging failures

1. `pnpm exec playwright show-report` — opens the HTML report
   from the last run with screenshots, video, and traces.
2. `pnpm exec playwright test --debug e2e/<spec>.spec.ts` — step
   through the spec with the inspector.
3. Trace files: `test-results/**/trace.zip`. Drop them into
   <https://trace.playwright.dev> for a full timeline.
