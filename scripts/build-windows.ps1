# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# Build the Windows installer: dist-desktop\Scan2CAD-Local-Setup-<version>.exe
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path "$root\engine\dist\index.html")) { throw 'Run scripts\setup.ps1 first.' }
node "$root\scripts\fetch-llama.mjs" win-x64
# The Revopoint add-on's helper (needs the Visual Studio C++ build tools); the build refuses to go on without it.
node "$root\scripts\build-revopoint-hid.mjs"
if ($LASTEXITCODE -ne 0) { throw 'The Revopoint helper did not build.' }
# The camera reader (CAPTURE.md Y108), the same build tools; the build refuses to go on without it too.
node "$root\scripts\build-camera-reader.mjs"
if ($LASTEXITCODE -ne 0) { throw 'The camera reader did not build.' }
Push-Location "$root\desktop"
npx electron-builder --win --publish never
Pop-Location
Get-ChildItem "$root\dist-desktop\*.exe" | Format-Table Name, Length
