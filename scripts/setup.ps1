# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# Set up the workspace for development or for building the installers (Windows).
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 [-PointClouds]
# -PointClouds also makes a Python venv with Open3D for meshing point-cloud exports.
param([switch]$PointClouds)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$nodeMajor = [int]((node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 22) { throw "Node 22 or newer is needed (found $(node --version))." }

if (-not (Test-Path engine\package.json)) {
  Write-Host '== Cloning the Banana Scan engine'
  git clone https://github.com/Uname-a/banana-scan.git engine
  git -C engine checkout dev
}
Write-Host '== Engine: install and build'
Push-Location engine
npm ci --no-audit --no-fund
npm --prefix mcp ci --omit=dev --no-audit --no-fund
npx vite build
Pop-Location

Write-Host '== Service'
npm --prefix server ci --omit=dev --no-audit --no-fund
Write-Host '== Desktop shell'
npm --prefix desktop ci --no-audit --no-fund
node desktop\build\make-icon.mjs
Write-Host '== Local model runner (llama.cpp, pinned and hash-checked)'
node scripts\fetch-llama.mjs

if ($PointClouds) {
  Write-Host '== Point-cloud mesher (Python + Open3D)'
  $py = (Get-Command py -ErrorAction SilentlyContinue)
  if ($py) { py -3.11 -m venv .venv-pointcloud } else { python -m venv .venv-pointcloud }
  .\.venv-pointcloud\Scripts\python.exe -m pip install --upgrade pip open3d numpy
}
Write-Host ''
Write-Host 'Ready. Run the desktop app:  npm --prefix desktop start'
Write-Host 'Or the service alone:        node server\src\main.js --open'
Write-Host 'Build the installer:         powershell -File scripts\build-windows.ps1'
