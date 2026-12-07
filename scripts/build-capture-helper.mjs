#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Builds the graphics card helper (CAPTURE.md Y55) from
// native/capture-helper/s2c-capture.cu into native/capture-helper/build/, and
// prints its size and SHA-256 (to be pinned, as llama-server is, once it is
// shipped). Needs the CUDA toolkit (nvcc) and, on Windows, the Visual Studio
// C++ build tools.
//
//   node scripts/build-capture-helper.mjs
//
// The CUDA runtime is linked in (-cudart static), so the program needs only
// the card's driver; -fmad=false keeps its arithmetic the processor's.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'native', 'capture-helper', 's2c-capture.cu')
const outDir = path.join(root, 'native', 'capture-helper', 'build')
const win = process.platform === 'win32'
const out = path.join(outDir, win ? 's2c-capture.exe' : 's2c-capture')

// NVIDIA cards from the RTX 20 series (Turing, the oldest CUDA 13 builds for) to the RTX 50 series, and PTX for later ones.
const ARCHES = [75, 80, 86, 89, 90, 100, 120]

function nvccPath() {
  const fromEnv = process.env.CUDA_PATH && path.join(process.env.CUDA_PATH, 'bin', win ? 'nvcc.exe' : 'nvcc')
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv
  if (!win && fs.existsSync('/usr/local/cuda/bin/nvcc')) return '/usr/local/cuda/bin/nvcc'
  if (win) {
    // A shell opened before the toolkit was installed has no CUDA_PATH: its default folder, newest version first.
    const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA GPU Computing Toolkit', 'CUDA')
    const versions = fs.existsSync(base) ? fs.readdirSync(base).filter((v) => /^v\d+\.\d+$/.test(v)) : []
    versions.sort((a, b) => b.slice(1).localeCompare(a.slice(1), 'en', { numeric: true }))
    for (const v of versions) if (fs.existsSync(path.join(base, v, 'bin', 'nvcc.exe'))) return path.join(base, v, 'bin', 'nvcc.exe')
  }
  return 'nvcc'
}

function vcvars() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (!fs.existsSync(vswhere)) throw new Error('The Visual Studio installer (vswhere.exe) is not here: install the Visual Studio C++ build tools.')
  const at = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim()
  const bat = at && path.join(at, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
  if (!bat || !fs.existsSync(bat)) throw new Error('The Visual Studio C++ build tools (vcvars64.bat) are not here.')
  return bat
}

fs.mkdirSync(outDir, { recursive: true })
const flags = [
  '-O3',
  '-std=c++17',
  '-fmad=false',
  '-cudart', 'static',
  ...ARCHES.flatMap((a) => ['-gencode', `arch=compute_${a},code=sm_${a}`]),
  '-gencode', `arch=compute_${ARCHES.at(-1)},code=compute_${ARCHES.at(-1)}`,
  ...(win ? ['-Xcompiler', '/MT', '-Xcompiler', '/O2', '-Xcompiler', '/Zc:preprocessor'] : ['-Xcompiler', '-O2']),
  '-o', out,
  src,
]
const t0 = Date.now()
let r
if (win) {
  // nvcc needs cl.exe on the path: run it inside the build tools' environment.
  const q = (s) => (/[\s&()^]/.test(s) ? `"${s}"` : s)
  const line = `call ${q(vcvars())} >nul && ${q(nvccPath())} ${flags.map(q).join(' ')}`
  r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { stdio: 'inherit', windowsVerbatimArguments: true })
} else {
  r = spawnSync(nvccPath(), flags, { stdio: 'inherit' })
}
if (r.status !== 0) {
  console.error(`The helper did not build (exit ${r.status ?? r.error?.message}).`)
  process.exit(1)
}
const bytes = fs.readFileSync(out)
console.log(`built ${path.relative(root, out)} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${(bytes.length / 1048576).toFixed(1)} MB, sha256 ${crypto.createHash('sha256').update(bytes).digest('hex')}`)
