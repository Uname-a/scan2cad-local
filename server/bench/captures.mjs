// SPDX-License-Identifier: AGPL-3.0-only
// Real captures built in one press and held against the figures kept, before a
// change to the built-in route, the cleanup or the engine's pin goes in
// (CLEANUP.md K80). No test does it: the scans are not in the repository. It
// starts an app of its own, on scratch folders and ports of its own, builds
// each capture from its raw cloud by the built-in route (bench/onepress.mjs),
// and ends with 1 where any part came out worse than bench/captures.json says.
//
//   node bench/captures.mjs [capture ...] [--keep] [--port 8876] [--timeout 40]
//
// Without a name, every capture kept. --keep writes the figures measured into
// bench/captures.json: for a change that is meant to move them, said in its
// commit. SCANLOCAL_ENGINE_DIR says which engine, the checkout's own else;
// SCAN2CAD_REVO where the scans are, testdata/revo else. No AI model: nothing is paid.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { figuresOf, heldAgainst } from './captures.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const KEPT = path.join(HERE, 'captures.json')
const TOKEN = 'captures-bench'
const o = { port: 8876, timeout: 40, keep: false, names: [] }
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--port' || argv[i] === '--timeout') o[argv[i].slice(2)] = Number(argv[++i])
  else if (argv[i] === '--keep') o.keep = true
  else o.names.push(argv[i])
}
const kept = JSON.parse(fs.readFileSync(KEPT, 'utf8'))
const names = o.names.length ? o.names : Object.keys(kept.captures)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-captures-'))
const env = { ...process.env, SCANLOCAL_PORT: String(o.port), SCANLOCAL_ENGINE_PORT: String(o.port + 1), SCANLOCAL_CDP_PORT: String(o.port + 2), SCANLOCAL_API_TOKEN: TOKEN }
for (const [name, folder] of [['USER_DATA', 'user'], ['CONFIG_DIR', 'config'], ['DATA_DIR', 'data'], ['JOBS_DIR', 'jobs'], ['INBOX_DIR', 'inbox'], ['MODELS_DIR', 'models'], ['ENGINES_DIR', 'engines']]) {
  env[`SCANLOCAL_${name}`] = path.join(dir, folder)
  fs.mkdirSync(env[`SCANLOCAL_${name}`])
}
// No key of the person's is given to it: it calls no model.
for (const k of Object.keys(env)) if (/API_KEY$/.test(k)) delete env[k]

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const ask = (p, method = 'GET') => fetch(`http://127.0.0.1:${o.port}${p}`, { method, headers: { 'x-scan2cad-token': TOKEN, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}), signal: AbortSignal.timeout(20000) })

const log = fs.openSync(path.join(dir, 'app.log'), 'w')
const app = spawn(process.execPath, [path.join(HERE, '../src/main.js')], { cwd: path.join(HERE, '..'), env, stdio: ['ignore', log, log] })
const ended = new Promise((r) => app.on('exit', r))
let code = 1
try {
  for (let i = 0; !(await ask('/api/state').then((r) => r.ok, () => false)); i++) {
    if (i > 90 || app.exitCode !== null) throw new Error(`The app did not start: see ${path.join(dir, 'app.log')}`)
    await wait(1000)
  }
  const run = spawn(process.execPath, [path.join(HERE, 'onepress.mjs'), 'revo', '--arms', 'raw', '--port', String(o.port), '--token', TOKEN, '--label', 'captures', '--timeout', String(o.timeout), '--out', path.join(dir, 'out'), ...names], { env, stdio: 'inherit' })
  await new Promise((r) => run.on('exit', r))
  const file = fs.readdirSync(path.join(dir, 'out')).find((f) => f.endsWith('.json'))
  const { scans } = JSON.parse(fs.readFileSync(path.join(dir, 'out', file), 'utf8'))
  let worse = names.length > scans.length ? 1 : 0
  if (worse) console.log(`Not run: ${names.filter((n) => !scans.some((s) => s.id.includes(n))).join(', ')}`)
  for (const { id, parts } of scans) {
    const now = figuresOf(parts[0] ?? {})
    const held = heldAgainst(kept.captures[id], now)
    if (held.worse.length) worse++
    console.log(`${id}  ${held.worse.length ? `WORSE  ${held.worse.join('; ')}` : 'no worse'}${held.better.length ? `  better: ${held.better.join('; ')}` : ''}${held.said.length ? `  (${held.said.join('; ')})` : ''}`)
    if (o.keep && now.cover) kept.captures[id] = now
  }
  if (o.keep) fs.writeFileSync(KEPT, JSON.stringify(kept, null, 2) + '\n')
  code = worse ? 1 : 0
} catch (err) {
  console.error(err.message)
} finally {
  // The engine and its browser first, by the app's own word; then the app, which this started.
  await ask('/api/engine/stop', 'POST').catch(() => {})
  await wait(2000)
  app.kill()
  await Promise.race([ended, wait(5000)])
  fs.closeSync(log)
  if (code === 0) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  else console.log(`Its log, its jobs and the parts: ${dir}`)
}
process.exit(code)
