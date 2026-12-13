#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Builds the camera reader (CAPTURE.md Y108) from
// native/camera-reader/s2c-camera.cpp into native/camera-reader/build/, and
// prints its size and SHA-256. It is apart from the graphics card helper
// (native/capture-helper), which needs NVIDIA's compiler: the reader has to run
// on every computer that scans, AMD cards and Linux included. Needs, on
// Windows, the Visual Studio C++ build tools; on Linux, a C++ compiler (c++).
//
//   node scripts/build-camera-reader.mjs

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const win = process.platform === 'win32'
const src = path.join(root, 'native', 'camera-reader', 's2c-camera.cpp')
const outDir = path.join(root, 'native', 'camera-reader', 'build')
const out = path.join(outDir, win ? 's2c-camera.exe' : 's2c-camera')

function vcvars() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (!fs.existsSync(vswhere)) throw new Error('The Visual Studio installer (vswhere.exe) is not here: install the Visual Studio C++ build tools.')
  const at = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim()
  const bat = at && path.join(at, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
  if (!bat || !fs.existsSync(bat)) throw new Error('The Visual Studio C++ build tools (vcvars64.bat) are not here.')
  return bat
}

fs.mkdirSync(outDir, { recursive: true })
const t0 = Date.now()
let r
if (win) {
  // cl.exe runs inside the build tools' environment; the C++ runtime linked in (/MT), objects kept out of the tree.
  const q = (s) => (/[\s&()^]/.test(s) ? `"${s}"` : s)
  const obj = path.join(outDir, 's2c-camera.obj')
  const line = `call ${q(vcvars())} >nul && cl /nologo /O2 /MT /W3 /EHsc /std:c++17 /Fo${q(obj)} /Fe${q(out)} ${q(src)}`
  r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { stdio: 'inherit', windowsVerbatimArguments: true })
  fs.rmSync(obj, { force: true })
} else {
  r = spawnSync('c++', ['-O2', '-std=c++17', '-Wall', '-Wextra', '-o', out, src, '-lpthread'], { stdio: 'inherit' })
}
if (r.status !== 0) {
  console.error(`The camera reader did not build (exit ${r.status ?? r.error?.message}).`)
  process.exit(1)
}
const bytes = fs.readFileSync(out)
console.log(`built ${path.relative(root, out)} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${(bytes.length / 1024).toFixed(0)} KB, sha256 ${crypto.createHash('sha256').update(bytes).digest('hex')}`)
