#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// The built app, started and used once (PLAN REL-4): before an installer goes anywhere, its unpacked folder
// (dist-desktop/win-unpacked, dist-desktop/linux-unpacked) runs the sample part through the built-in route with
// the command line a client would use (scan2cad.cmd, scan2cad), in folders of its own: the app starts hidden, the
// engine opens the scan, a STEP and an STL come out, and the app closes again. A file the package left out (the
// service's node_modules, the engine, the sample's maker) fails here, not on a client's computer.
//
//   node scripts/smoke-app.mjs --app <unpacked folder> [--work <folder>] [--keep]
//
// Nothing is spent: no AI model is set up. On Linux run it under a display (xvfb-run -a). --work: where its
// folders go (default: a new temporary one), kept on failure or with --keep. Exit code 0 when it worked.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name) => {
  const i = process.argv.indexOf(name)
  return i > 0 ? process.argv[i + 1] : undefined
}
const appDir = arg('--app') && path.resolve(arg('--app'))
if (!appDir || !fs.existsSync(appDir)) {
  console.error('Usage: node scripts/smoke-app.mjs --app <unpacked app folder> [--work <folder>] [--keep]')
  process.exit(2)
}
const work = path.resolve(arg('--work') ?? fs.mkdtempSync(path.join(os.tmpdir(), 's2c-smoke-')))
const keep = process.argv.includes('--keep')
const TIMEOUT_MIN = Number(process.env.SMOKE_TIMEOUT_MIN) || 25

const dirs = Object.fromEntries(['userData', 'jobs', 'inbox', 'models', 'out'].map((d) => [d, path.join(work, d)]))
dirs.config = path.join(dirs.userData, 'config')
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })

// Set up as a client who chose "Not now" at setup and started the engine: the built-in route, nothing to ask.
fs.writeFileSync(
  path.join(dirs.config, 'settings.json'),
  JSON.stringify({ engine: { consent: true }, pipeline: { useLlm: false }, setup: { done: true, choice: 'skip' }, inbox: { enabled: false }, updates: { check: false } }, null, 2),
)
const { SAMPLE, writeSample } = await import(pathToFileURL(path.join(root, 'server', 'src', 'sample.js')).href)
const scan = path.join(work, SAMPLE.file)
await writeSample(scan)

const env = {
  ...process.env,
  SCANLOCAL_USER_DATA: dirs.userData,
  SCANLOCAL_CONFIG_DIR: dirs.config,
  SCANLOCAL_JOBS_DIR: dirs.jobs,
  SCANLOCAL_INBOX_DIR: dirs.inbox,
  SCANLOCAL_MODELS_DIR: dirs.models,
  // Any free ports: a copy of the app already running, or a CI runner's own services, are left alone.
  SCANLOCAL_PORT: '0',
  SCANLOCAL_ENGINE_PORT: '0',
  SCANLOCAL_TRAY: '0',
}
for (const k of ['OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'XAI_API_KEY', 'MISTRAL_API_KEY', 'GROQ_API_KEY', 'SCANLOCAL_API_TOKEN', 'ELECTRON_RUN_AS_NODE']) delete env[k]

const args = [scan, '--out', dirs.out]
let child
if (process.platform === 'win32') {
  const cmd = path.join(appDir, 'scan2cad.cmd')
  if (!fs.existsSync(cmd)) throw new Error(`No scan2cad.cmd in ${appDir}: the package left the command line out.`)
  // cmd.exe's own quoting: the whole line in one more pair of quotes, passed as it is.
  const line = [cmd, ...args].map((a) => `"${a}"`).join(' ')
  child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { env, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
} else {
  const sh = path.join(appDir, 'scan2cad')
  if (!fs.existsSync(sh)) throw new Error(`No scan2cad in ${appDir}: the package left the command line out.`)
  child = spawn('sh', [sh, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
}
const t0 = Date.now()
child.stdout.on('data', (b) => process.stdout.write(b))
child.stderr.on('data', (b) => process.stderr.write(b))
const timer = setTimeout(() => {
  console.error(`\nsmoke: no answer within ${TIMEOUT_MIN} minutes; stopping it`)
  child.kill()
}, TIMEOUT_MIN * 60_000)
const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)))
clearTimeout(timer)

const problems = []
if (code !== 0) problems.push(`the command line ended with exit code ${code}`)

/** Every file under dir, its path. */
const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((d) => d.isFile()).map((d) => path.join(d.parentPath ?? d.path, d.name))
const outs = filesIn(dirs.out)
const step = outs.find((f) => /\.(step|stp)$/i.test(f))
const stl = outs.find((f) => /\.stl$/i.test(f) && !/_inches\.stl$/i.test(f))
if (!step) problems.push('no STEP came out')
else if (!fs.readFileSync(step, 'latin1').startsWith('ISO-10303-21;')) problems.push(`${path.basename(step)} is not a STEP file`)
if (!stl) problems.push('no STL came out')
else if (fs.statSync(stl).size < 84) problems.push(`${path.basename(stl)} is empty`)

// The command line closes an app it started: its control file goes with it.
const control = path.join(dirs.userData, 'control.json')
for (let i = 0; i < 60 && fs.existsSync(control); i++) await new Promise((r) => setTimeout(r, 500))
if (fs.existsSync(control)) {
  problems.push('the app did not close after its scan')
  try {
    process.kill(JSON.parse(fs.readFileSync(control, 'utf8')).pid)
  } catch {
    /* gone meanwhile */
  }
}

const took = `${Math.round((Date.now() - t0) / 1000)} s`
if (!problems.length) {
  console.log(`\nsmoke: passed in ${took}: ${outs.map((f) => path.relative(dirs.out, f)).join(', ')}`)
  // The app just closed may hold its folder a moment longer (Windows); a scratch folder left behind is no failure.
  if (!keep) {
    try {
      fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch (err) {
      console.log(`Its folders are still held (${err.code}): ${work}`)
    }
  }
  process.exit(0)
}
console.error(`\nsmoke: FAILED after ${took}: ${problems.join('; ')}`)
const tail = (f, n = 60) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trimEnd().split('\n').slice(-n).join('\n') : '(none)')
console.error(`\n--- the app's log (last lines)\n${tail(path.join(dirs.config, 'scan2cad.log'))}`)
for (const id of fs.existsSync(dirs.jobs) ? fs.readdirSync(dirs.jobs) : []) {
  const log = path.join(dirs.jobs, id, 'log.jsonl')
  if (fs.existsSync(log)) console.error(`\n--- job ${id}\n${tail(log, 40)}`)
}
console.error(`\nIts folders are kept in ${work}`)
process.exit(1)
