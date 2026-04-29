# Releasing the SDKs to PyPI / npm

Operator-side checklist for publishing `stryda-sdk` (Python + JS),
`stryda-langchain`, and `stryda-langgraph`. These are public-facing
packages — the publish step is irreversible (every published version
stays on the registry), so this doc treats it as a deliberate release
event, not a CI-on-tag side effect.

The build is automated. The publish is one command. The decision
between them is yours.

---

## Pre-publish (one-time, the first time only)

The SDK packages were built in early-access mode and are still marked
private in their manifests. Before the first release:

1. **Pick the registry account that owns these names.** The Python
   packages publish under the names declared in their `pyproject.toml`:
   - `stryda-sdk` (in `packages/stryda-sdk-python`)
   - `stryda-langchain`
   - `stryda-langgraph`

   The JS package publishes under the name in
   `packages/stryda-sdk-js/package.json` — currently `stryda-sdk`
   (no scope).

   Reserve those names on PyPI and npm before the first publish, or
   the first `twine upload` / `npm publish` will fail.

2. **Drop `"private": true` from `packages/stryda-sdk-js/package.json`.**
   This is the explicit "we are publishing" decision. Keep it private
   if you're not ready.

3. **Confirm the README and `pyproject.toml`/`package.json` describe
   the package accurately.** Before the first publish, check the
   "description" field on each package matches what a `pip search` or
   npm registry page should show.

4. **Decide the versioning policy.** Today every package is at
   `0.1.0`. Recommended: stay at `0.1.x` while the API is unstable;
   bump to `1.0.0` only when the SDK contract is locked. Keep all
   four packages on the same major.minor — easier to reason about
   compatibility.

---

## Each release

Workflow is the same every time:

### 1. Bump versions

Edit the version field in each manifest you're releasing:
- `packages/stryda-sdk-python/pyproject.toml` → `version = "..."`
- `packages/stryda-sdk-js/package.json` → `"version": "..."`
- `packages/stryda-langchain/pyproject.toml`
- `packages/stryda-langgraph/pyproject.toml`

If a release only touches one package, only bump that one.

### 2. Update the changelog

Add an entry to `marketing/src/content/changelog.ts` — the dashboard
docs page reads from it directly. Cite the version, the user-facing
change, and a link to the relevant PR or commit if useful.

### 3. Run the build

```bash
./scripts/release-sdks.sh                    # all 4 packages
./scripts/release-sdks.sh stryda-sdk-python  # one
```

Artifacts land in:
- `packages/stryda-sdk-python/dist/*.whl` + `*.tar.gz`
- `packages/stryda-sdk-js/stryda-sdk-X.Y.Z.tgz`
- `packages/stryda-langchain/dist/*.whl` + `*.tar.gz`
- `packages/stryda-langgraph/dist/*.whl` + `*.tar.gz`

The script refuses to publish — it only builds. Publish is a separate
step on purpose.

### 4. Smoke-test the artifact locally

Before uploading, make sure the wheel installs and imports cleanly in
a fresh venv:

```bash
python3 -m venv /tmp/release-test
source /tmp/release-test/bin/activate
pip install packages/stryda-sdk-python/dist/stryda_sdk-*.whl
python3 -c "from stryda_sdk import StrydaClient, AsyncStrydaClient; print('ok')"
deactivate
rm -rf /tmp/release-test
```

For the JS package:

```bash
# Run from the repo root so the relative path resolves.
REPO=$(pwd)
cd /tmp && mkdir release-test-js && cd release-test-js && npm init -y
npm install "$REPO/packages/stryda-sdk-js/"stryda-sdk-*.tgz
node -e "const { StrydaClient } = require('stryda-sdk'); console.log('ok')"
cd .. && rm -rf release-test-js
```

If either fails, the release is not ready.

### 5. Publish

The actual upload commands (you run these — the build script
deliberately does NOT):

**PyPI** (needs a PyPI API token in `~/.pypirc` or as `TWINE_PASSWORD`):

```bash
twine upload packages/stryda-sdk-python/dist/*
twine upload packages/stryda-langchain/dist/*
twine upload packages/stryda-langgraph/dist/*
```

Use `twine upload --repository testpypi` first if you want to dry-run
the upload to test.pypi.org.

**npm** (needs `npm login` first; `npm publish` reads ~/.npmrc):

```bash
cd packages/stryda-sdk-js
npm publish --access public
```

(`--access public` is required for unscoped names that look private to
npm by default.)

### 6. Tag and push

```bash
git tag -a "sdk-vX.Y.Z" -m "Release SDKs vX.Y.Z"
git push origin "sdk-vX.Y.Z"
```

The tag is the audit-trail anchor; the actual artifacts are on the
registries already.

### 7. Post-publish verification

Confirm the install commands in the docs actually work against the
freshly published version:

```bash
pip install stryda-sdk==X.Y.Z
python3 -c "from stryda_sdk import StrydaClient, AsyncStrydaClient; print('ok')"

npm install stryda-sdk@X.Y.Z
node -e "const { StrydaClient } = require('stryda-sdk'); console.log('ok')"
```

If either fails, the release is broken — yank with
`npm unpublish` (within 72 hours) or `pip` registry's
contact-support flow, and ship a fixed `X.Y.Z+1`.

### 8. Update docs

Once published, update `marketing/src/pages/docs/index.astro` and
`marketing/src/pages/docs/sdks.astro` to drop the "coming to PyPI /
npm soon" line and replace the from-source install instructions with
the bare `pip install stryda-sdk` / `npm install stryda-sdk` form. The
`test_docs_honesty_invariant.py` check
`test_sdk_install_does_not_claim_published_packages` will need its
deny-list trimmed at the same time — that's the gate that proves
publication actually happened.

---

## What ships in CI vs locally

Today the build runs locally only. A GitHub Actions workflow at
`.github/workflows/release-sdks.yml` (also added in this commit) fires
on `sdk-v*` tags and:

1. Runs `./scripts/release-sdks.sh` on a clean Ubuntu runner.
2. Attaches the resulting `.whl` / `.tar.gz` / `.tgz` files to the
   GitHub Release as assets.
3. **Does not publish to PyPI or npm.** That stays manual until the
   operator opts in.

If you want CI to publish on tag, add a step that runs `twine upload`
with `TWINE_USERNAME=__token__` and `TWINE_PASSWORD=$\{\{ secrets.PYPI_TOKEN \}\}`,
plus `npm publish` with `NODE_AUTH_TOKEN=$\{\{ secrets.NPM_TOKEN \}\}`.
The choice to add those secrets is the "automate the publish" decision.

---

## Yanking a bad release

PyPI does not allow re-uploading the same version. If `0.2.0` has a
critical bug:

1. **Bump immediately**: edit pyproject to `0.2.1`, fix the bug, build,
   publish.
2. **Yank** the bad version (it stays installable for callers who pin
   it explicitly, but `pip install stryda-sdk` won't pick it up):
   ```bash
   twine yank stryda-sdk --version 0.2.0
   ```
3. **Add a CHANGELOG entry** explaining the yank.

For npm, `npm unpublish stryda-sdk@0.2.0` works only within 72 hours
of publish. After that, ship `0.2.1` and document the yank in CHANGELOG.

---

## Why publish is operator-side, not automated

The autonomous loop deliberately doesn't auto-publish. Three reasons:

1. **Registry credentials are operator-owned.** A publish needs a token
   that lives in `~/.pypirc` or a CI secret, both of which belong to
   the operator's identity, not Stryda's automation.
2. **Published versions are forever.** A bad publish is harder to
   revert than a bad ECS deploy. The "are you sure" gate is the
   one-command publish step.
3. **Versioning is a product decision.** Bumping `0.x.y` → `1.0.0`
   tells users the API is stable. That's a conversation, not a
   commit message.
