# Loop pause — AWS credentials expired

**When**: 2026-04-26 ~07:00 PT, mid-iteration 4 (F4 deploy step).

**What happened**: The shell's AWS credentials returned
``ExpiredTokenException`` on ``codebuild start-build``. The S3 upload
of the source zip SUCCEEDED before the expiry, so
``s3://stryda-deploy/stryda-source.zip`` IS the F4 build artifact —
only the build trigger failed.

## State of the world

- **Local commits**: 5 ahead of origin
  - F1 schema fix + tests + migration 0008
  - F1 iteration log
  - F3 score-honesty fix + 6 tests
  - F3 iteration log
  - F2 auth-unify + 3 tests + dashboard_empty fixture update
  - F2 postgres-compat is_active=TRUE fix + regex regression test
  - F2 iteration log
  - **F4 frontend↔backend route fixes + new export-options endpoint**
    (3 frontend renames + 1 new backend endpoint, 3 tests)
- **Test suite**: 494 passing locally (was 477 at loop start)
- **Production**: still on td:42 (last successful deploy = postgres-compat fix
  from iteration 3, build ``stryda-build:812a5aee-...``)
- **F4 not yet live**: Frontend bundle on production still calls the
  broken paths. Dashboard live-feed remains silently empty, Compliance
  framework list 404s, Risk "Run assessment" button 404s, export
  dropdown empty.

## What you (the operator) need to do

**IMPORTANT (added iteration 5):** the S3 zip already in
``s3://stryda-deploy/stryda-source.zip`` is from iteration 4 and
contains a F4 bug that an iteration-5 commit (``ed734b3``) reverts.
**Re-upload the zip before triggering the build, otherwise the buggy
F4 code ships.**

1. **Refresh AWS credentials** in this shell. Whichever flow you use
   (``aws sso login``, ``aws-vault``, manual ``aws configure``, etc.).
2. **Re-bundle and upload from the current working tree** so the F5
   revert is included:
   ```
   cd /Users/srujanyamali/Downloads/Coding/Websites/zapier
   rm -f /tmp/stryda-source.zip
   zip -rq /tmp/stryda-source.zip . \
     -x "*.git/*" "*.venv/*" "*venv/*" "*node_modules/*" "*__pycache__/*" "*.pyc" \
        "dist/*" "marketing/dist/*" "marketing/node_modules/*" \
        ".claude/*" ".pytest_cache/*" "tmp/*" "*.log" "memory/*" \
        "packages/*/node_modules/*" "packages/*/dist/*" \
        "*.env" "*.env.*" ".DS_Store"
   aws s3 cp /tmp/stryda-source.zip s3://stryda-deploy/stryda-source.zip --region us-east-1
   ```
3. **Trigger the build:**
   ```
   aws codebuild start-build --region us-east-1 --project-name stryda-build
   ```
   That fires the auto-deploy buildspec which builds + tags + pushes +
   registers a new td revision + rolls the service.
4. **Or** push to origin so a future loop iteration / GHA workflow
   triggers it (origin is currently behind the local branch by 9+
   commits):
   ```
   git push origin main
   ```

## Why I didn't try to fix this myself

Per loop hard rules:
- "never modify Secrets Manager values"
- credential refresh is operator-side action by design
- the AWS SSO/SAML/auth flow is interactive (browser, MFA, etc.)

The loop should resume cleanly once creds are refreshed — local state
is clean (no half-shipped work, all tests green), F4 is fully ready
to ship, and subsequent iterations can pick up from there.
