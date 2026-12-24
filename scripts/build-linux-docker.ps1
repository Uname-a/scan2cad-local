# SPDX-License-Identifier: AGPL-3.0-only
# Build the Linux AppImage and .deb from Windows, in electron-builder's Docker image.
# The desktop folder's node_modules stay Windows': the container gets its own in a volume.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path "$root\engine\dist\index.html")) { throw 'Run scripts\setup.ps1 first.' }
docker run --rm `
  -v "${root}:/project" `
  -v scan2cad-desktop-node-modules:/project/desktop/node_modules `
  -v scan2cad-electron-cache:/root/.cache/electron `
  -v scan2cad-builder-cache:/root/.cache/electron-builder `
  -w /project/desktop `
  electronuserland/builder:22 `
  /bin/bash -c "node /project/scripts/fetch-llama.mjs linux-x64 && node /project/scripts/build-revopoint-hid.mjs && node /project/scripts/build-camera-reader.mjs && node /project/scripts/build-capture-helper.mjs && npm ci --no-audit --no-fund && npx electron-builder --linux --publish never"
Get-ChildItem "$root\dist-desktop\*.AppImage", "$root\dist-desktop\*.deb" | Format-Table Name, Length
