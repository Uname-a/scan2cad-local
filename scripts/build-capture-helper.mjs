#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Builds the graphics card helper (CAPTURE.md Y55) from native/capture-helper/
// into native/capture-helper/build/, and prints its size and SHA-256. The
// installers carry it (electron-builder.yml; after-pack.cjs refuses a build
// without it). Needs, on Windows, the Visual Studio C++ build tools; on Linux,
// a C++ compiler (c++). Not NVIDIA's toolkit: the kernels come compiled, as
// s2c-capture.ptx, and nothing of NVIDIA's is linked in (s2c-capture.cpp says
// why).
//
//   node scripts/build-capture-helper.mjs
//   node scripts/build-capture-helper.mjs --kernels   the kernels compiled again first (after a change to
//                                                     s2c-capture.cu or .h): needs the CUDA toolkit (nvcc)

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'native', 'capture-helper')
const outDir = path.join(dir, 'build')
const win = process.platform === 'win32'
const out = path.join(outDir, win ? 's2c-capture.exe' : 's2c-capture')
const PTX = path.join(dir, 's2c-capture.ptx')

/** The oldest cards the kernels are compiled for: Turing, the GTX 16 and RTX 20 series (compute 7.5). */
const TARGET = 'sm_75'
/** The PTX version written in the file. The toolkit writes its own newest, which only a driver as new takes; the kernels use nothing newer than this one, which every driver since CUDA 11 (2020) takes. */
const PTX_VERSION = '7.0'

/** What the kernels are compiled from, as one hash whatever the computer's line ends: s2c-capture.ptx names it. */
export function kernelSourceHash(folder = dir) {
  const h = crypto.createHash('sha256')
  for (const f of ['s2c-capture.cu', 's2c-capture.h']) h.update(fs.readFileSync(path.join(folder, f), 'utf8').replace(/\r\n/g, '\n'))
  return h.digest('hex')
}
/** The hash s2c-capture.ptx says it was compiled from, or null. */
export const ptxSourceHash = (ptx = fs.readFileSync(PTX, 'utf8')) => /^\/\/ source: ([0-9a-f]{64})\s*$/m.exec(ptx)?.[1] ?? null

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

/** A compiler run: on Windows inside the build tools' environment. */
function run(command, args) {
  if (!win) return spawnSync(command, args, { stdio: 'inherit' })
  const q = (s) => (/[\s&()^]/.test(s) ? `"${s}"` : s)
  const line = `call ${q(vcvars())} >nul && ${[command, ...args].map(q).join(' ')}`
  return spawnSync('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { stdio: 'inherit', windowsVerbatimArguments: true })
}
function must(r, what) {
  if (r.status === 0) return
  console.error(`${what} did not build (exit ${r.status ?? r.error?.message}).`)
  process.exit(1)
}

/** The kernels compiled to PTX: -fmad=false keeps the card's arithmetic the processor's. */
function buildKernels() {
  const raw = path.join(outDir, 'kernels.ptx')
  const r = run(nvccPath(), ['-ptx', '-O3', '-std=c++17', '-fmad=false', '-arch', TARGET.replace('sm_', 'compute_'), '-o', raw, path.join(dir, 's2c-capture.cu')])
  must(r, 'The kernels')
  const ptx = fs.readFileSync(raw, 'utf8').replace(/\r\n/g, '\n')
  fs.rmSync(raw, { force: true })
  const at = ptx.search(/^\.version /m)
  const by = /Cuda compilation tools, release ([\d.]+)/.exec(ptx.slice(0, at))?.[1] ?? 'unknown'
  const body = ptx.slice(at).replace(/^\.version .*$/m, `.version ${PTX_VERSION}`)
  fs.writeFileSync(
    PTX,
    `// SPDX-License-Identifier: AGPL-3.0-only\n// Compiled from s2c-capture.cu by scripts/build-capture-helper.mjs --kernels (nvcc ${by}): not edited by hand.\n// source: ${kernelSourceHash()}\n${body.trimEnd()}\n`,
  )
  console.log(`compiled ${path.relative(root, PTX)}: ${(fs.statSync(PTX).size / 1024).toFixed(0)} KB, for ${TARGET} and newer`)
}

function build() {
  const t0 = Date.now()
  const ptx = fs.readFileSync(PTX, 'utf8').replace(/\r\n/g, '\n')
  if (ptxSourceHash(ptx) !== kernelSourceHash()) {
    console.error('s2c-capture.ptx was not compiled from s2c-capture.cu and .h as they are: run node scripts/build-capture-helper.mjs --kernels (needs the CUDA toolkit).')
    process.exit(1)
  }
  // The PTX as bytes ending in a 0, not as a string: compilers limit how long a string may be.
  const bytes = [...Buffer.from(ptx, 'utf8'), 0]
  const lines = []
  for (let i = 0; i < bytes.length; i += 40) lines.push(bytes.slice(i, i + 40).join(','))
  fs.writeFileSync(path.join(outDir, 'kernels.inc'), `${lines.join(',\n')}\n`)
  const src = path.join(dir, 's2c-capture.cpp')
  if (win) {
    // The C++ runtime linked in (/MT), objects kept out of the tree.
    const obj = path.join(outDir, 's2c-capture.obj')
    const r = run('cl', ['/nologo', '/O2', '/MT', '/W3', '/EHsc', '/std:c++17', '/D_CRT_SECURE_NO_WARNINGS', `/Fo${obj}`, `/Fe${out}`, src])
    fs.rmSync(obj, { force: true })
    must(r, 'The helper')
  } else {
    must(run('c++', ['-O2', '-std=c++17', '-Wall', '-Wextra', '-o', out, src, '-ldl']), 'The helper')
  }
  fs.rmSync(path.join(outDir, 'kernels.inc'), { force: true })
  const exe = fs.readFileSync(out)
  console.log(`built ${path.relative(root, out)} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${(exe.length / 1024).toFixed(0)} KB, sha256 ${crypto.createHash('sha256').update(exe).digest('hex')}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync(outDir, { recursive: true })
  if (process.argv.includes('--kernels')) buildKernels()
  build()
}
