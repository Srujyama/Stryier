#!/usr/bin/env bash
#
# sync-stryda.sh — push the SDK monorepo (this repo's packages/ + docs/)
# to the public Srujyama/Stryda repo on a release.
#
# How it works:
#   1. Stages a clean working copy of the 6 SDK packages + the
#      customer-facing docs/ subtrees into a temp dir.
#   2. Strips the internal references the public repo doesn't have
#      (MISSION.md, CLAUDE.md, backend/* paths in package READMEs).
#   3. Clones the public Stryda repo into the temp dir.
#   4. Replaces its packages/ + docs/ + top-level files with the staged
#      copy.
#   5. Commits + pushes if anything changed. No-op on a clean diff.
#
# Usage:
#   tools/sync-stryda.sh                # dry-run (default)
#   tools/sync-stryda.sh --apply        # actually push
#
# Requires: rsync, git, gh (authenticated to Srujyama/Stryda).
#
# This is the canonical release path. Don't push to Stryda directly
# from a working tree; always go through this script so the public
# repo stays a clean, internal-leak-free mirror of the SDK surface.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLIC_REPO="https://github.com/Srujyama/Stryda.git"
APPLY=0

if [[ "${1:-}" == "--apply" ]]; then
  APPLY=1
elif [[ -n "${1:-}" ]]; then
  echo "usage: $0 [--apply]" >&2
  exit 2
fi

WORK="$(mktemp -d -t stryda-sync.XXXXXX)"
STAGE="$WORK/stage"
PUBLIC="$WORK/public"
trap 'rm -rf "$WORK"' EXIT

echo "→ Staging SDK packages from $REPO_ROOT/packages/ …"
mkdir -p "$STAGE/packages"
for pkg in stryda-sdk-python stryda-sdk-js stryda-langchain stryda-langgraph stryda-crewai stryda-openai-agents; do
  rsync -a \
    --exclude='__pycache__' \
    --exclude='.pytest_cache' \
    --exclude='node_modules' \
    --exclude='dist' \
    --exclude='*.egg-info' \
    --exclude='*.tgz' \
    --exclude='*.pyc' \
    --exclude='package-lock.json' \
    "$REPO_ROOT/packages/$pkg" "$STAGE/packages/"
done

echo "→ Staging customer-facing docs …"
mkdir -p "$STAGE/docs/integrations" "$STAGE/docs/guides"
cp "$REPO_ROOT/docs/sdk-quickstart.md"        "$STAGE/docs/"
cp "$REPO_ROOT/docs/mcp-setup-guide.md"       "$STAGE/docs/"
cp "$REPO_ROOT/docs/system-architecture.md"   "$STAGE/docs/"
cp "$REPO_ROOT/docs/AGT-COMPATIBILITY.md"     "$STAGE/docs/"
cp "$REPO_ROOT/docs/README.md"                "$STAGE/docs/"
cp "$REPO_ROOT/docs/integrations/"*.md        "$STAGE/docs/integrations/"
cp "$REPO_ROOT/docs/guides/"*.md              "$STAGE/docs/guides/"

# Sed-strip internal refs the public repo doesn't have. Keep this list
# in sync with the bootstrap pass that created the initial public repo.
# Each pattern's purpose is documented inline so additions are obvious.
echo "→ Stripping internal-only references …"

# 1. Package README cleanup — remove backend/* paths, MISSION.md / CLAUDE.md
#    references, replace with public-friendly equivalents.
find "$STAGE/packages" -name "README.md" -print0 | while IFS= read -r -d '' f; do
  sed -i '' \
    -e 's|`/api/mcp` directly — the pipeline at `backend/mcp/pipeline.py` already governs every call|the MCP endpoint at `https://mcp.stryda.ai/api/mcp` directly — the same governance pipeline runs there|g' \
    -e 's|See `docs/system-architecture.md`|See [system-architecture.md](../../docs/system-architecture.md)|g' \
    -e 's|`MISSION.md`, `docs/system-architecture.md`|[`docs/system-architecture.md`](../../docs/system-architecture.md), or [stryda.ai/architecture](https://stryda.ai/architecture)|g' \
    -e 's|see `MISSION.md` "do-not-do" list|silently allowing during outages would defeat the entire compliance argument|g' \
    "$f"
done

# 2. ../stryda/packages/ pre-launch install snippet → public-repo path
#    (only stryda-sdk-js README references this). The legacy ../zapier/
#    form is also rewritten so older clones of this script keep working
#    if someone reverts the README on a side branch.
sed -i '' \
  -e 's|file:../stryda/packages/stryda-sdk-js|file:/path/to/Stryda/packages/stryda-sdk-js|g' \
  -e 's|file:../zapier/packages/stryda-sdk-js|file:/path/to/Stryda/packages/stryda-sdk-js|g' \
  "$STAGE/packages/stryda-sdk-js/README.md" 2>/dev/null || true

# 3. AGT-COMPATIBILITY.md — strip CLAUDE.md cross-link and table reference.
sed -i '' \
  -e 's|CLAUDE.md → "AGT compatibility"|Internal Stryda guardrails (see this doc)|g' \
  -e 's|see \[`CLAUDE.md` → "AGT compatibility"\](../CLAUDE.md) for why|see the boundary rules at the bottom of this doc for why|g' \
  -e 's|`CLAUDE.md` → "AGT compatibility"|Internal Stryda guardrails (see this doc)|g' \
  "$STAGE/docs/AGT-COMPATIBILITY.md" 2>/dev/null || true

# 4. system-architecture.md — strip CLAUDE.md cross-references.
sed -i '' \
  -e 's|update this doc and the[\n[:space:]]*CLAUDE.md invariant|update this doc and the internal architecture invariant first|g' \
  -e 's|CLAUDE.md invariant|internal architecture invariant first|g' \
  -e 's|^\* CLAUDE.md: repo-wide guardrails (invariants that must not drift)\.||g' \
  "$STAGE/docs/system-architecture.md" 2>/dev/null || true

# 5. Add a one-line note at the top of system-architecture.md acknowledging
#    that backend/* paths in the doc refer to the private monorepo. This
#    is the only doc with surviving backend/* paths after stripping; we
#    keep them as a mental map but flag the convention.
if ! grep -q "File paths in this doc" "$STAGE/docs/system-architecture.md" 2>/dev/null; then
  python3 - "$STAGE/docs/system-architecture.md" <<'PY' 2>/dev/null || true
import sys
path = sys.argv[1]
with open(path) as f:
    text = f.read()
note = """
> **Note.** File paths in this doc (e.g. `backend/mcp/pipeline.py`) refer
> to Stryda's private backend monorepo. They identify the implementation
> module for each architectural layer; readers of this public repo can use
> them as a mental map even though the paths aren't browsable here.

"""
# Insert after the H1 + first paragraph.
parts = text.split("\n", 4)
if len(parts) >= 4 and parts[0].startswith("# "):
    out = parts[0] + "\n" + parts[1] + "\n" + parts[2] + "\n" + parts[3] + "\n" + note + parts[4]
    with open(path, "w") as f:
        f.write(out)
PY
fi

echo "→ Final no-leak audit on stage …"
LEAK=0
for pat in 'zapier' 'MISSION\.md' '\bCLAUDE\.md\b'; do
  if grep -rEnH "$pat" "$STAGE/" 2>/dev/null | grep -v '^Binary' >/dev/null; then
    echo "  ✗ leak: $pat"
    grep -rEnH "$pat" "$STAGE/" 2>/dev/null | grep -v '^Binary' | head -3
    LEAK=1
  fi
done
if [[ $LEAK -eq 1 ]]; then
  echo "✗ Leak detected. Investigate before re-running."
  exit 1
fi
echo "  ✓ no internal-only references"

echo "→ Cloning public Stryda repo …"
git clone --depth 1 --branch main "$PUBLIC_REPO" "$PUBLIC" 2>&1 | tail -3

echo "→ Comparing stage ↔ public …"
# Replace packages/ + docs/ wholesale; keep the public repo's top-level
# README / LICENSE / CONTRIBUTING / .gitignore as the authoritative
# versions (they were authored once on bootstrap and shouldn't drift).
rsync -a --delete "$STAGE/packages/" "$PUBLIC/packages/"
rsync -a --delete "$STAGE/docs/"     "$PUBLIC/docs/"

cd "$PUBLIC"
if git diff --quiet && [[ -z "$(git status --porcelain)" ]]; then
  echo "✓ No changes to push. Public Stryda is in sync."
  exit 0
fi

echo ""
echo "=== Diff that would land on Srujyama/Stryda ==="
git status --short
echo ""
git diff --stat | tail -5

if [[ $APPLY -eq 0 ]]; then
  echo ""
  echo "→ Dry run (no --apply). Re-run with --apply to push."
  exit 0
fi

git add -A
git commit -m "sync from internal monorepo

Mirrors the latest packages/ + docs/ from the private working tree.
Generated by tools/sync-stryda.sh.
"
git push origin main 2>&1 | tail -3
echo "✓ Pushed to Srujyama/Stryda."
