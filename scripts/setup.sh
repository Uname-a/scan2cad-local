#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# Set up the workspace for development or for building the installers (Linux, macOS).
#   ./scripts/setup.sh [--point-clouds]
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

major="$(node --version | sed 's/^v//; s/\..*//')"
[ "$major" -ge 22 ] || { echo "Node 22 or newer is needed (found $(node --version))"; exit 1; }

repo="$(node -p "require('./engine.json').repository")"
commit="$(node -p "require('./engine.json').commit")"
if [ ! -f engine/package.json ]; then
  echo '== Cloning the Banana Scan engine'
  git clone "$repo" engine
fi
# The commit engine.json pins: what the app is built and tested with, and what
# the installer bundles the source of. A clone with local changes stops here.
echo "== Banana Scan at ${commit:0:7}"
git -C engine fetch --quiet origin
git -C engine checkout --quiet "$commit" || { echo "engine/ could not check out $commit: commit or put away its local changes first."; exit 1; }
echo '== Engine: install and build'
(cd engine && npm ci --no-audit --no-fund && npm --prefix mcp ci --omit=dev --no-audit --no-fund && npx vite build)
echo '== Service'
npm --prefix server ci --omit=dev --no-audit --no-fund
echo '== Desktop shell'
npm --prefix desktop ci --no-audit --no-fund
node desktop/build/make-icon.mjs || echo '(icon render skipped: no Chrome; the committed icon is used)'
echo '== Local model runner (llama.cpp, pinned and hash-checked)'
node scripts/fetch-llama.mjs

if [ "${1:-}" = "--point-clouds" ]; then
  echo '== Point-cloud mesher (Python + Open3D)'
  python3 -m venv .venv-pointcloud
  .venv-pointcloud/bin/python -m pip install --upgrade pip open3d numpy
fi
echo
echo 'Ready. Desktop app:   npm --prefix desktop start'
echo 'Service alone:        node server/src/main.js --open   (needs Chrome or Chromium for the engine page)'
echo 'Installers:           ./scripts/build-linux.sh'
