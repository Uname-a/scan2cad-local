#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# Build the Linux installers on Linux: dist-desktop/Scan2CAD-Local-<version>-x86_64.AppImage and the .deb
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$root/engine/dist/index.html" ] || { echo 'Run scripts/setup.sh first.'; exit 1; }
node "$root/scripts/fetch-llama.mjs" linux-x64
# The Revopoint add-on's helper (needs cc); the build refuses to go on without it.
node "$root/scripts/build-revopoint-hid.mjs"
# The camera reader (CAPTURE.md Y108, needs c++); the build refuses to go on without it too.
node "$root/scripts/build-camera-reader.mjs"
cd "$root/desktop"
npx electron-builder --linux --publish never
ls -la "$root/dist-desktop/"*.AppImage "$root/dist-desktop/"*.deb
