# SPDX-License-Identifier: AGPL-3.0-only
# Build the Windows installer: dist-desktop\Scan2CAD-Local-Setup-<version>.exe
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path "$root\engine\dist\index.html")) { throw 'Run scripts\setup.ps1 first.' }
Push-Location "$root\desktop"
npx electron-builder --win --publish never
Pop-Location
Get-ChildItem "$root\dist-desktop\*.exe" | Format-Table Name, Length
