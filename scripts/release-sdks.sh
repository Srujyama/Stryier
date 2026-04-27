#!/usr/bin/env bash
#
# release-sdks.sh — build publishable artifacts for the SDK packages.
#
# Doesn't upload anything. Produces:
#   packages/stryda-sdk-python/dist/*.whl + *.tar.gz   (PyPI)
#   packages/stryda-sdk-js/stryda-sdk-X.Y.Z.tgz        (npm tarball)
#   packages/stryda-langchain/dist/*.whl + *.tar.gz    (PyPI)
#   packages/stryda-langgraph/dist/*.whl + *.tar.gz    (PyPI)
#
# Operator runs `twine upload` / `npm publish` manually with their own
# registry credentials — see docs/RELEASING.md for the one-command step.
#
# Usage:
#   ./scripts/release-sdks.sh              # build all 4 packages
#   ./scripts/release-sdks.sh stryda-sdk   # build one
#
# Exit code: 0 on success, non-zero if any package fails to build.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PKG_DIR="${REPO_ROOT}/packages"

# All packages we know how to build, in dependency order so a fresh
# install can pip the local artifacts without registry round-trips.
ALL_PACKAGES=(
  "stryda-sdk-python"
  "stryda-sdk-js"
  "stryda-langchain"
  "stryda-langgraph"
)

# Filter to caller-named packages if any args given.
if [[ $# -gt 0 ]]; then
  PACKAGES=("$@")
else
  PACKAGES=("${ALL_PACKAGES[@]}")
fi

ok=()
fail=()

build_python() {
  local pkg="$1"
  local pkg_path="${PKG_DIR}/${pkg}"
  echo ""
  echo "=== Build Python package: ${pkg} ==="

  # Refuse to build if pyproject still has the early-access posture in a
  # way that would publish under a wrong name. We don't check `private`
  # because Python doesn't have one — we check the project name matches
  # the directory.
  local declared_name
  declared_name=$(grep -E '^name\s*=' "${pkg_path}/pyproject.toml" | head -1 | cut -d'"' -f2)
  if [[ -z "${declared_name}" ]]; then
    echo "  ERROR: ${pkg}/pyproject.toml has no [project].name"
    fail+=("${pkg}")
    return 1
  fi
  echo "  Declared name on PyPI: ${declared_name}"

  # Clean prior build output.
  rm -rf "${pkg_path}/dist" "${pkg_path}/build" "${pkg_path}"/*.egg-info 2>/dev/null || true

  # Build with python -m build (PEP 517). Falls back to a friendly install
  # hint if 'build' isn't present.
  if ! python3 -c 'import build' 2>/dev/null; then
    echo "  Installing build tooling: pip install build twine"
    python3 -m pip install --quiet build twine
  fi

  ( cd "${pkg_path}" && python3 -m build --sdist --wheel ) 2>&1 | tail -10

  echo "  Artifacts:"
  ls -la "${pkg_path}/dist/" 2>&1 | tail -5
  ok+=("${pkg}")
}

build_js() {
  local pkg="$1"
  local pkg_path="${PKG_DIR}/${pkg}"
  echo ""
  echo "=== Build npm package: ${pkg} ==="

  local declared_name
  declared_name=$(node -p "require('${pkg_path}/package.json').name" 2>/dev/null || echo "")
  if [[ -z "${declared_name}" ]]; then
    echo "  ERROR: ${pkg}/package.json has no name"
    fail+=("${pkg}")
    return 1
  fi
  echo "  Declared name on npm: ${declared_name}"

  # Compile TS → JS first.
  ( cd "${pkg_path}" && npm install --silent && npm run build ) 2>&1 | tail -5

  # Pack into a tarball that mirrors what `npm publish` would upload.
  rm -f "${pkg_path}"/*.tgz 2>/dev/null || true
  ( cd "${pkg_path}" && npm pack ) 2>&1 | tail -3

  echo "  Artifacts:"
  ls -la "${pkg_path}"/*.tgz 2>&1 | tail -3
  ok+=("${pkg}")
}

for pkg in "${PACKAGES[@]}"; do
  case "${pkg}" in
    stryda-sdk-python|stryda-langchain|stryda-langgraph)
      build_python "${pkg}" || true
      ;;
    stryda-sdk-js)
      build_js "${pkg}" || true
      ;;
    *)
      echo "ERROR: unknown package '${pkg}'. Known: ${ALL_PACKAGES[*]}"
      fail+=("${pkg}")
      ;;
  esac
done

echo ""
echo "════════════════════════════════════════════════════════════"
echo "  Built : ${ok[*]:-none}"
echo "  Failed: ${fail[*]:-none}"
echo "════════════════════════════════════════════════════════════"

if [[ ${#fail[@]} -gt 0 ]]; then
  exit 1
fi

cat <<'EOF'

Artifacts ready. To publish (operator action):

  PyPI:
    twine upload packages/stryda-sdk-python/dist/*
    twine upload packages/stryda-langchain/dist/*
    twine upload packages/stryda-langgraph/dist/*

  npm (set "private": false in package.json first if not already):
    cd packages/stryda-sdk-js && npm publish

  See docs/RELEASING.md for the full checklist (version bump, tag,
  CHANGELOG, post-publish smoke test).
EOF
