#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// scan2cad: scans to CAD from the command line — one, a folder of them, a
// night's batch — through Scan2CAD Local, with its settings, its AI model and
// its keys. It finds the app running (the control file it writes), or starts
// it hidden and closes it again when the scans are done.
//
//   scan2cad <scan | folder | pattern> ... [--out <folder>] [--tolerance <mm>]
//            [--units mm|cm|in] [--broken whole|piece] [--description <text>]
//            [--scanner-coordinates | --squared] [--no-wait] [--quiet]
//
// Each scan's files land in <out>/<scan name>/, by default a folder beside the
// scan named "<scan name> CAD". Exit code 0 when every scan came out as a part,
// 1 when one did not, 2 when nothing could run.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isScan, filesOf } from '../src/openfiles.js'

const DONE = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting'])
const WORDS = { done: 'met', target_reached: 'target reached', not_done: 'not done', changed: 'changed', failed: 'failed', cancelled: 'cancelled', waiting: 'waiting for its axes' }

const HELP = `scan2cad — scans to CAD through Scan2CAD Local

  scan2cad <scan | folder | pattern> ... [options]

  A folder takes every scan in it; a pattern like parts\\*.stl is expanded here.

  --out <folder>        where each part's files go: <folder>/<scan name>/
                        (default: a folder beside each scan, "<scan name> CAD")
  --tolerance <mm>      hold the part to this, instead of what the app decides
  --units mm|cm|in      the scan's units, when its file does not say
  --broken whole|piece  a broken part: rebuilt whole, or the missing piece alone
  --description <text>  what the part is: material, process, known sizes
  --scanner-coordinates the files where the part sat in the scan, so parts of
                        an assembly line up (--squared: on the axes instead;
                        neither: as the app's settings say)
  --pieces              the scans are pieces of one part (its top and its
                        underside, say): one job, each placed on the largest
                        where they share surface and merged before modelling
  --no-wait             queue the scans in the app and return at once
  --quiet               only each scan's outcome
  -h, --help            this

Scan2CAD Local is used as it is set up: start it once and accept the engine's
note first. When it is not running it is started without a window, and closed
again when the scans are done.`

export function parseArgs(argv) {
  const o = { inputs: [], out: null, tolerance: null, units: null, broken: null, description: '', scanFrame: null, pieces: false, wait: true, quiet: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const val = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '-h' || a === '--help') o.help = true
    else if (a === '--out' || a === '-o') o.out = val()
    else if (a === '--tolerance') {
      o.tolerance = Number(val())
      if (!(o.tolerance > 0)) throw new Error('--tolerance takes a number of mm above 0')
    } else if (a === '--units') {
      o.units = val()
      if (!['mm', 'cm', 'in', 'm'].includes(o.units)) throw new Error('--units takes mm, cm, m or in')
    } else if (a === '--broken') {
      const b = val()
      if (!['whole', 'piece'].includes(b)) throw new Error('--broken takes whole or piece')
      o.broken = { mode: b }
    } else if (a === '--description') o.description = val()
    else if (a === '--scanner-coordinates') o.scanFrame = true
    else if (a === '--squared') o.scanFrame = false
    else if (a === '--pieces') o.pieces = true
    else if (a === '--no-wait') o.wait = false
    else if (a === '--quiet' || a === '-q') o.quiet = true
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`)
    else o.inputs.push(a)
  }
  return o
}

/** The scans named: files, every scan in a folder, a * or ? pattern in the last part of a path. */
export function expandInputs(inputs) {
  const out = []
  for (const input of inputs) {
    if (/[*?]/.test(path.basename(input))) {
      const dir = path.dirname(input)
      const re = new RegExp(`^${path.basename(input).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i')
      const found = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f)) : []
      if (!found.length) throw new Error(`Nothing matches ${input}`)
      out.push(...found.filter((f) => isScan(f) && fs.statSync(f).isFile()))
    } else if (fs.existsSync(input) && fs.statSync(input).isDirectory()) {
      out.push(...fs.readdirSync(input).map((f) => path.join(input, f)).filter((f) => isScan(f) && fs.statSync(f).isFile()))
    } else if (fs.existsSync(input)) {
      if (!isScan(input)) throw new Error(`Not a scan: ${input} (STL, PLY, OBJ, 3MF, or a point cloud)`)
      out.push(input)
    } else throw new Error(`No such file: ${input}`)
  }
  return [...new Set(out.map((f) => path.resolve(f)))]
}

/** Where the app writes its control file: its user-data folder, as Electron names it. */
export function controlFile(env = process.env, platform = process.platform) {
  if (env.SCANLOCAL_USER_DATA) return path.join(env.SCANLOCAL_USER_DATA, 'control.json')
  const appData =
    platform === 'win32'
      ? env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
      : platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(appData, 'Scan2CAD Local', 'control.json')
}

function client(url, token) {
  const call = async (p, opt = {}) => {
    let lastErr = null
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const r = await fetch(new URL(p, url), { ...opt, headers: { 'content-type': 'application/json', 'x-scan2cad-token': token, ...(opt.headers ?? {}) } })
        const ct = r.headers.get('content-type') ?? ''
        const body = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
        if (!r.ok) throw Object.assign(new Error(body?.error ?? `${r.status}`), { status: r.status })
        return body
      } catch (err) {
        if (err.status || (opt.method && opt.method !== 'GET')) throw err
        lastErr = err
        await new Promise((res) => setTimeout(res, 2000))
      }
    }
    throw lastErr
  }
  return {
    get: (p) => call(p),
    post: (p, b) => call(p, { method: 'POST', body: JSON.stringify(b ?? {}) }),
    put: (p, buf) => call(p, { method: 'PUT', body: buf, headers: { 'content-type': 'application/octet-stream', 'content-length': String(buf.length) } }),
  }
}

async function reach(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'))
    const api = client(c.url, c.token)
    await api.get('/api/state')
    return { api, control: c }
  } catch {
    return null
  }
}

/** The running app, or one started without a window; { api, started }. */
async function connect(say) {
  const file = controlFile()
  const found = await reach(file)
  if (found) return { api: found.api, started: false }
  // Run as the app itself (scan2cad.cmd: the app's own executable as Node): start it hidden.
  const exe = process.env.SCAN2CAD_APP || (process.versions.electron ? process.execPath : null)
  if (!exe) throw new Error('Scan2CAD Local is not running. Start it, then run this again.')
  say('Starting Scan2CAD Local without a window…')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  // From source the app is Electron given its folder (SCAN2CAD_APP_DIR); installed, its own executable.
  const args = [...(process.env.SCAN2CAD_APP_DIR ? [process.env.SCAN2CAD_APP_DIR] : []), '--hidden']
  spawn(exe, args, { detached: true, stdio: 'ignore', env, windowsHide: true }).unref()
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    const up = await reach(file)
    if (up) return { api: up.api, started: true }
  }
  throw new Error('Scan2CAD Local did not start within two minutes.')
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

async function main() {
  let o
  try {
    o = parseArgs(process.argv.slice(2))
    if (o.help || !o.inputs.length) {
      console.log(HELP)
      return o.help ? 0 : 2
    }
  } catch (err) {
    console.error(`scan2cad: ${err.message}\n\n${HELP}`)
    return 2
  }
  const say = o.quiet ? () => {} : (m) => console.log(m)
  let scans
  try {
    scans = expandInputs(o.inputs)
    if (!scans.length) throw new Error('No scans found in what was named.')
  } catch (err) {
    console.error(`scan2cad: ${err.message}`)
    return 2
  }
  let app
  try {
    app = await connect(say)
  } catch (err) {
    console.error(`scan2cad: ${err.message}`)
    return 2
  }
  const { api } = app
  try {
    const state = await api.get('/api/state')
    if (!state.settings?.engine?.consent) {
      console.error('scan2cad: open Scan2CAD Local once and accept the engine\'s note (what the AI model reads goes to the model you chose), then run this again.')
      return 2
    }
    // Every scan queued first: the app runs them one after another while this waits.
    const jobs = []
    // Pieces of one part: one job holding every scan given, merged in the app (server pieces.js).
    const pieces = o.pieces && scans.length > 1
    for (const scan of pieces ? scans.slice(0, 1) : scans) {
      const name = pieces ? `${path.basename(scan)} and ${scans.length - 1} more piece${scans.length === 2 ? '' : 's'}` : path.basename(scan)
      const job = await api.post('/api/jobs', { name, description: o.description, tolerance: o.tolerance, units: o.units, broken: o.broken, scanFrame: o.scanFrame, pieces })
      for (const f of (pieces ? scans : [scan]).flatMap((one) => filesOf(one))) await api.put(`/api/jobs/${job.id}/files/${encodeURIComponent(path.basename(f))}`, fs.readFileSync(f))
      await api.post(`/api/jobs/${job.id}/start`)
      jobs.push({ scan, id: job.id, last: '', t0: Date.now() })
      say(`Queued ${path.basename(scan)}`)
    }
    if (!o.wait) {
      say(`${jobs.length} scan${jobs.length === 1 ? '' : 's'} queued in Scan2CAD Local.`)
      return 0
    }
    let failed = 0
    for (const [k, j] of jobs.entries()) {
      let s
      for (;;) {
        s = await api.get(`/api/jobs/${j.id}`)
        const st = s.job?.status
        if (st !== j.last && st === 'running') {
          j.t0 = Date.now()
          say(`[${k + 1}/${jobs.length}] ${path.basename(j.scan)}: modelling…`)
        }
        j.last = st
        if (DONE.has(st)) break
        await new Promise((r) => setTimeout(r, 3000))
      }
      const r = s.result ?? {}
      const st = s.job.status
      const ok = ['done', 'target_reached', 'not_done', 'changed'].includes(st) && s.files?.some((f) => /\.step$/i.test(f.name))
      const base = path.basename(j.scan, path.extname(j.scan))
      const dest = o.out ? path.join(path.resolve(o.out), base) : path.join(path.dirname(j.scan), `${base} CAD`)
      if (s.files?.length) {
        fs.mkdirSync(dest, { recursive: true })
        for (const f of s.files) fs.writeFileSync(path.join(dest, f.name), await api.get(`/api/jobs/${j.id}/out/${encodeURIComponent(f.name)}`))
      }
      const score = r.review?.withinT != null ? ` — ${r.review.withinT} % within ±${r.tolerance?.T} mm` : ''
      const why = st === 'failed' ? `: ${s.job.error ?? 'see its log in the app'}` : ''
      console.log(`[${k + 1}/${jobs.length}] ${path.basename(j.scan)}: ${WORDS[st] ?? st}${score}${why} (${clock(r.started && r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) / 1000 : (Date.now() - j.t0) / 1000)})${s.files?.length ? ` → ${dest}` : ''}`)
      if (!ok) failed++
    }
    say(failed ? `${jobs.length - failed} of ${jobs.length} came out as parts.` : `All ${jobs.length} came out as parts.`)
    return failed ? 1 : 0
  } catch (err) {
    console.error(`scan2cad: ${err.message}`)
    return 2
  } finally {
    if (app.started) await api.post('/api/app/quit').catch(() => {})
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Ended by itself, not process.exit(): on Windows, exiting while fetch's connections close trips a libuv assertion.
  main().then((code) => {
    process.exitCode = code
  })
}
