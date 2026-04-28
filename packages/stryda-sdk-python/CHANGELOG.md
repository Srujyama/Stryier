# Changelog

All notable changes to `stryda-sdk` (Python). Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
package adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] — 2026-04-27

Launch-readiness pass. Sign-in flow, framework adapters, and async
client landed in PR #16 (commit `fd3de9b`).

### Added

- **`stryda` CLI** — `login` / `logout` / `whoami` / `quickstart`
  subcommands wired via `pyproject.toml [project.scripts]`. Implements
  RFC 8628 device-authorization grant against `/api/auth/device/*` and
  writes the minted key to `~/.config/stryda/credentials` (chmod 600).
- **Session-fixation defense in CLI** — `/poll` returns the approver's
  email so the CLI can refuse to write a key the user did not approve
  themselves. New flags: `--expected-email`, `--yes`. Non-TTY without
  either refuses rather than silently trust.
- **`AsyncStrydaClient` + `agoverned`** — surface-parity async client
  for asyncio-native callers. Same shape as the sync client; the
  context manager raises `DeniedError` on deny and
  `PendingApprovalError` on escalate.
- **Credentials precedence**: `api_key=` kwarg → `STRYDA_API_KEY` env
  → `~/.config/stryda/credentials` (third-priority fallback). Same for
  `base_url=` / `STRYDA_BASE_URL`.
- **Examples**: `examples/quickstart.py`, `examples/autogen_governed_tool.py`,
  `examples/llamaindex_governed_tool.py`,
  `examples/pydantic_ai_governed_tool.py`.

### Changed

- `StrydaClient` default `base_url` is now `https://mcp.stryda.ai`
  (previously the sync client defaulted to a non-resolving
  `https://api.stryda.ai`; the async client already used the correct
  host). Caught by `test_docs_honesty_invariant`.

### Fixed

- Backend now mints `PlatformApiKey` rows server-side via
  `routes_platform_keys.py`. Pre-2026-04-27 the SPA generated
  `stryda_live_*` strings client-side and wrote them only to
  Firestore, so every SDK call returned 401 against the SQL-backed
  `get_api_user` lookup.

## [0.1.0] — 2026-04-23

Initial public release.

- `StrydaClient.check_action` / `record_outcome` HTTP wrapper.
- `governed()` context manager with allow/deny/escalate semantics.
- Offline EdDSA JWT verification (`fetch_jwks` + `verify_attestation`)
  against published `/api/.well-known/jwks.json`. Optional dep:
  `pip install stryda-sdk[verify]`.
