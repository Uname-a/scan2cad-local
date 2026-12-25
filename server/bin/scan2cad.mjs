#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// scan2cad: scans to CAD from the command line — one, a folder of them, a
// night's batch — through Scan2CAD Local, with its settings, its AI model and
// its keys. It finds the app running (the control file it writes), or starts
// it hidden and closes it again when the scans are done.
//
//   scan2cad <scan | folder | pattern> ... [--out <folder>] [--tolerance <mm>]
//            [--units mm|cm|in] [--broken whole|piece] [--description <text>]
//            [--photo <file>] [--photo-before <file>] [--photo-side <file>]
//            [--scanner-coordinates | --squared] [--no-wait] [--quiet]
//   scan2cad --clean [--clean-with <preset>] <scan | folder | pattern> ... [--out <folder>]
//   scan2cad add <job id> <scan> [--units mm|cm|m|in] [--across <mm>] [--shows any] [--no-rebuild] [--no-wait]
//   scan2cad diagnostics [<job id>] [--out <file>] [--no-pictures]
//   scan2cad queue [pause | resume | at <HH:MM> | move <job id> up|down|top|bottom|<n>]
//   scan2cad pause <job id> | resume <job id>
//   scan2cad allow <job id> | all [--builtin]
//   scan2cad cleanup [--days <n>] [--with <kinds>] [--without <kinds>] [--dry-run]
//
// Each scan's files land in <out>/<scan name>/, by default a folder beside the
// scan named "<scan name> CAD" ("<scan name> clean" with --clean), or "… (2)" and on when that one holds files already. Exit code 0 when every scan came out as a part,
// 1 when one did not, 2 when nothing could run.

import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isScan, filesOf } from '../src/openfiles.js'
import { addedLines } from '../src/addedwords.js'
import { MAX_PHOTOS, SHOWS } from '../src/photos.js'

/** A job's statuses that end the wait: jobs.js TERMINAL (a test keeps the two the same). */
export const DONE = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting', 'byhand', 'interrupted', 'paused'])
/**
 * What a finished check of a scan against its CAD part came to (inspect.js), '' for any other job: its status alone
 * is not_done for a failure and for one that cannot be told alike, and the second is neither pass nor fail.
 */
export function checkWord(s) {
  const v = ['done', 'not_done'].includes(s.job?.status) ? s.result?.inspect?.verdict : null
  return !v ? '' : v.pass === true ? 'pass' : v.pass === false ? 'fail' : 'cannot be told'
}
const WORDS = { done: 'met', target_reached: 'target reached', not_done: 'not done', changed: 'changed', failed: 'failed', cancelled: 'cancelled', waiting: 'waiting for its axes', byhand: 'waiting to be modelled in Studio', interrupted: 'cut short when the app stopped (pick it up in the app)', paused: 'paused (scan2cad resume <job id>, or in the app)' }

/** Whether a job's wait is over from here: it ended, or it waits in the queue for the person's OK to a paid AI model. */
export const settled = (job) => DONE.has(job?.status) || Boolean(job?.asks)
/** The paid models a start was told of (the job's pays), for its line: '' for none. */
export const paysWords = (job) => (job?.pays?.length ? `uses ${job.pays.join(' and ')}, which costs money` : '')
/** What a job that waits for an OK says of itself, or null. */
const asksWords = (job) => (job?.asks ? `waiting for your OK: it would use ${job.asks.join(' and ')}, which costs money (scan2cad allow ${job.id}, or in the app)` : null)

const HELP = `scan2cad — scans to CAD through Scan2CAD Local

  scan2cad <scan | folder | pattern> ... [options]

  A folder takes every scan in it; a pattern like parts\\*.stl is expanded here.

  --out <folder>        where each part's files go: <folder>/<scan name>/
                        (default: a folder beside each scan, "<scan name> CAD");
                        one that holds files already is left: "… (2)" then
  --tolerance <mm>      hold the part to this, instead of what the app decides
  --units mm|cm|in      the scan's units, when its file does not say
  --broken whole|piece  a broken part: rebuilt whole, or the missing piece alone
  --description <text>  what the part is: material, process, known sizes
  --photo <file>        a photo of the part, for the AI model: it says what is
                        there where the scan did not see, never how big it is.
                        With a cloud model it goes to that model's provider,
                        without the place, time and camera in its file. JPEG,
                        PNG or WebP; each option as often as wanted, 8 in all,
                        with one scan (or the pieces of one part)
  --photo-before <file> one of the part before it broke, or of another like it
  --photo-side <file>   one of a side the scan missed
  --scanner-coordinates the files where the part sat in the scan, so parts of
                        an assembly line up (--squared: on the axes instead;
                        neither: as the app's settings say)
  --pieces              the scans are pieces of one part (its top and its
                        underside, say): one job, each placed on the largest
                        where they share surface and merged before modelling
  --preset <name>       a preset's details (material, process, tolerance, its
                        description), as saved in the app
  --clean               clean each scan, nothing modelled: the table, loose
                        bits, doubled layers, marker dots and stray points
                        taken, then a mesh made and mended, as the app's
                        cleanup preset says (Standard unless Settings choose
                        another); the files go to "<scan name> clean"
  --clean-with <name>   clean with this cleanup preset: draft, standard,
                        fine, or one of your own (implies --clean)
  --route app|builtin   how the part is built: the app's AI model as set up
                        (app, the default), or the built-in route alone, no AI
                        model and nothing spent (builtin)
  --json                one line of JSON per scan, for scripts: its status,
                        score, tolerance, time, folder and files
  --no-wait             queue the scans in the app and return at once
  --quiet               only each scan's outcome
  -h, --help            this

  scan2cad add <job id> <scan> [--units mm|cm|m|in] [--across <mm>] [--shows any] [--no-rebuild] [--no-wait]

  Another scan of a finished part, of what the first did not see: placed on
  the first by marker dots or shape, and the part measured against it. Where
  it shows otherwise the part is built again there, by the app's AI model
  where one is set up (which may cost money), else by the built-in route.
  Not placed surely, it is refused and the part stays as it was (exit code 1).
  --across <mm>         what calipers read across a flat part turned over, of
                        which both scans saw the rim alone: it lies that far
                        from the first scan's side
  --shows any           the scan may show nothing new: a part that looks the
                        same turned over is then refused, not taken as the
                        side the first scan did not see
  --no-rebuild          only measure, and list where the part is otherwise

  scan2cad diagnostics [<job id>] [--out <file>] [--no-pictures]

  A diagnostics bundle for support: the job's record, log and transcript (or
  the app's alone), the app's log, versions, hardware and settings, as one
  zip with no API key or token in it. From the running app, or, when it is
  not running, from its files.

  scan2cad queue                  what runs and what waits, in order
  scan2cad queue pause | resume   hold the queue (the job under way runs on) or let it go
  scan2cad queue at <HH:MM>       hold the queue until then: "run tonight"
  scan2cad queue move <job id> up | down | top | bottom | <n>
  scan2cad pause <job id>         pause the job under way at its next safe point,
                                  its checkpoint kept; scan2cad resume <job id>
                                  picks it up (it waits its turn in the queue)

  scan2cad allow <job id> | all [--builtin]

  A part nobody pressed a button for (from the inbox folder, or kept in the
  queue across a restart) waits for your OK before an AI model that costs
  money builds it: scan2cad queue names the model. This gives the OK, for one
  part or all that wait. --builtin: by the built-in route instead, no AI
  model and nothing spent. A scan sent from here is your own start: it goes,
  and the model it uses is named.

  scan2cad cleanup [--days <n>] [--with <kinds>] [--without <kinds>] [--dry-run]

  Old parts' working files to the trash (kept a week): of each part that
  ended more than <n> days ago, the kinds the app's clean-up settings name
  (by default transcripts, pictures and checkpoints after 30 days), with
  --with and --without changing them: a list of transcripts, pictures,
  checkpoints, readings (the 3D view's deviation colours) and inputs (the
  scans as given). The files made, the job's record and its log stay.
  --dry-run says what would go. Works on the files when the app is not running.

Scan2CAD Local is used as it is set up: start it once and accept the engine's
note first. When it is not running it is started without a window, and closed
again when the scans are done.`

export function parseArgs(argv) {
  const o = { inputs: [], out: null, tolerance: null, units: null, broken: null, description: '', photos: [], scanFrame: null, pieces: false, preset: null, clean: false, cleanWith: null, route: 'app', json: false, wait: true, quiet: false, help: false }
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
    else if (a === '--photo') o.photos.push({ file: val(), shows: 'now' })
    else if (a === '--photo-before') o.photos.push({ file: val(), shows: 'before' })
    else if (a === '--photo-side') o.photos.push({ file: val(), shows: 'side' })
    else if (a === '--scanner-coordinates') o.scanFrame = true
    else if (a === '--squared') o.scanFrame = false
    else if (a === '--pieces') o.pieces = true
    else if (a === '--preset') o.preset = val()
    else if (a === '--clean') o.clean = true
    else if (a === '--clean-with') {
      o.cleanWith = val()
      o.clean = true
    }
    else if (a === '--route') {
      o.route = val()
      if (!['app', 'builtin'].includes(o.route)) throw new Error('--route takes app or builtin')
    } else if (a === '--json') o.json = true
    else if (a === '--no-wait') o.wait = false
    else if (a === '--quiet' || a === '-q') o.quiet = true
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`)
    else o.inputs.push(a)
  }
  if (o.photos.length > MAX_PHOTOS) throw new Error(`${MAX_PHOTOS} photos at most`)
  if (o.photos.length && (o.clean || o.route === 'builtin')) throw new Error('photos are for an AI model: neither a cleanup nor the built-in route looks at them')
  return o
}

/**
 * Photos of the part (server photos.js) sent to a job: [{ file, shows, note }], one of them that cannot be taken said by
 * its name. change: given with a change. Their ids.
 */
export async function sendPhotos(api, job, photos = [], { change = false } = {}) {
  const ids = []
  if ((photos ?? []).length > MAX_PHOTOS) throw new Error(`${MAX_PHOTOS} photos at most.`)
  for (const p of photos ?? []) {
    const file = path.resolve(String(p?.file ?? ''))
    if (!p?.file || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`No such photo: ${p?.file ?? '(none given)'}`)
    const q = new URLSearchParams({ shows: Object.hasOwn(SHOWS, p.shows) ? p.shows : 'now', note: String(p.note ?? ''), ...(change ? { change: '1' } : {}) })
    try {
      ids.push((await api.putFile(`/api/jobs/${job}/photos?${q}`, file)).photo.id)
    } catch (err) {
      throw new Error(`${path.basename(file)}: ${err.message}`, { cause: err })
    }
  }
  return ids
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

/**
 * A folder for a part's files that holds nothing yet: dir when it is not there or empty, else "dir (2)", "dir (3)" …
 * Another scan of the same name, or an earlier run of this one, keeps its files: never written over without a word
 * (AUDIT-2026-11-30 J10), as the inbox's results folder (service.js resultsFolder).
 */
export function freeFolder(dir) {
  const busy = (d) => {
    try {
      return fs.readdirSync(d).length > 0
    } catch (err) {
      // A file of that name, or a folder that cannot be read: not this part's either.
      return err.code !== 'ENOENT'
    }
  }
  let candidate = dir
  for (let i = 2; busy(candidate); i++) candidate = `${dir} (${i})`
  return candidate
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

/** A wait of `ms` that Ctrl+C (`signal`) ends at once, rejecting. */
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const done = () => {
      clearTimeout(t)
      reject(signal.reason)
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', done)
      resolve()
    }, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}

/**
 * A file sent to the service as it is read (AUDIT A16): never whole in memory,
 * so a scan above 2 GB goes too. PUT `url` with the token; the service's JSON answer.
 */
export function putFile(url, token, file, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const size = fs.statSync(file).size
    const req = http.request(url, { method: 'PUT', signal, headers: { 'content-type': 'application/octet-stream', 'content-length': String(size), 'x-scan2cad-token': token } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('error', reject)
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let body = null
        try {
          body = JSON.parse(text)
        } catch {
          /* not JSON */
        }
        if (res.statusCode >= 400) return reject(Object.assign(new Error(body?.error ?? `${res.statusCode}`), { status: res.statusCode }))
        resolve(body)
      })
    })
    req.on('error', reject)
    const src = fs.createReadStream(file)
    src.on('error', (err) => {
      req.destroy(err)
      reject(err)
    })
    src.pipe(req)
  })
}

function client(url, token, signal) {
  const call = async (p, opt = {}) => {
    let lastErr = null
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const r = await fetch(new URL(p, url), { signal, ...opt, headers: { 'content-type': 'application/json', 'x-scan2cad-token': token, ...(opt.headers ?? {}) } })
        const ct = r.headers.get('content-type') ?? ''
        // A part's own file comes as it is, one that is JSON too (the record behind the report): it is saved, not read.
        const file = r.ok && /^\/api\/jobs\/[^/]+\/out\//.test(p)
        const body = ct.includes('json') && !file ? await r.json() : Buffer.from(await r.arrayBuffer())
        if (!r.ok) throw Object.assign(new Error(body?.error ?? `${r.status}`), { status: r.status })
        return body
      } catch (err) {
        if (err.status || signal?.aborted || (opt.method && opt.method !== 'GET')) throw err
        lastErr = err
        await pause(2000, signal)
      }
    }
    throw lastErr
  }
  return {
    get: (p) => call(p),
    post: (p, b) => call(p, { method: 'POST', body: JSON.stringify(b ?? {}) }),
    delete: (p) => call(p, { method: 'DELETE' }),
    putFile: (p, file) => putFile(new URL(p, url), token, file, { signal }),
    /** Close the app; after Ctrl+C too, so not tied to it, and given 10 s. */
    quit: () => fetch(new URL('/api/app/quit', url), { method: 'POST', signal: AbortSignal.timeout(10000), headers: { 'content-type': 'application/json', 'x-scan2cad-token': token }, body: '{}' }),
  }
}

async function reach(file, signal) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'))
    const api = client(c.url, c.token, signal)
    await api.get('/api/state')
    return { api, control: c }
  } catch {
    return null
  }
}

/**
 * The running app, or one started without a window; { api, started }. When
 * Ctrl+C (`signal`) comes while a started app is coming up, it is waited for a
 * little longer and closed, or ended, so it is not left running hidden.
 */
export async function connect(say, signal) {
  const file = controlFile()
  const found = await reach(file, signal)
  if (found) return { api: found.api, started: false }
  if (signal?.aborted) throw signal.reason
  // Run as the app itself (scan2cad.cmd: the app's own executable as Node): start it hidden.
  const exe = process.env.SCAN2CAD_APP || (process.versions.electron ? process.execPath : null)
  if (!exe) throw new Error('Scan2CAD Local is not running. Start it, then run this again.')
  say('Starting Scan2CAD Local without a window…')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  // From source the app is Electron given its folder (SCAN2CAD_APP_DIR); installed, its own executable.
  const args = [...(process.env.SCAN2CAD_APP_DIR ? [process.env.SCAN2CAD_APP_DIR] : []), '--hidden']
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', env, windowsHide: true })
  child.unref()
  try {
    for (let i = 0; i < 120; i++) {
      await pause(1000, signal)
      const up = await reach(file, signal)
      if (up) return { api: up.api, started: true }
    }
  } catch (err) {
    if (!signal?.aborted) throw err
    // Interrupted while it starts: close it the way it would be closed after its scans.
    for (let i = 0; i < 15; i++) {
      const up = await reach(file)
      if (up) {
        await up.api.quit().catch(() => {})
        throw err
      }
      await pause(1000)
    }
    try {
      child.kill()
    } catch {
      /* gone */
    }
    throw err
  }
  throw new Error('Scan2CAD Local did not start within two minutes.')
}

/** scan2cad diagnostics's options: [<job id>] [--out <file>] [--no-pictures]. */
export function parseDiagnosticsArgs(argv) {
  const o = { job: null, out: null, pictures: true, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') o.help = true
    else if (a === '--out' || a === '-o') {
      o.out = argv[++i]
      if (o.out === undefined) throw new Error(`${a} needs a value`)
    } else if (a === '--no-pictures') o.pictures = false
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`)
    else if (!o.job) {
      if (!/^[\w-]+$/.test(a)) throw new Error(`Not a job id: ${a}`)
      o.job = a
    } else throw new Error(`One job at a time: ${a}`)
  }
  return o
}

/** Where the app keeps its jobs and settings when it is not running to say: as the desktop app sets them (desktop/main.cjs). */
export function appDirs(env = process.env, platform = process.platform) {
  const configDir = env.SCANLOCAL_CONFIG_DIR || path.join(path.dirname(controlFile(env, platform)), 'config')
  const docs = [path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'OneDrive', 'Documents')].map((d) => path.join(d, 'Scan2CAD', 'jobs'))
  const jobsDir = env.SCANLOCAL_JOBS_DIR || docs.find((d) => fs.existsSync(d)) || docs[0]
  return { configDir, jobsDir }
}

/** The diagnostics bundle written to a file: its exit code. The running app makes it; one not running, this from its files. */
export async function diagnostics(argv, { signal, say = (m) => console.log(m) } = {}) {
  let o
  try {
    o = parseDiagnosticsArgs(argv)
  } catch (err) {
    console.error(`scan2cad diagnostics: ${err.message}`)
    return 2
  }
  if (o.help) {
    console.log(HELP)
    return 0
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
  const dest = path.resolve(o.out ?? `scan2cad-diagnostics-${o.job ?? 'app'}-${stamp}.zip`)
  try {
    let zip
    const found = await reach(controlFile(), signal)
    if (found) {
      zip = await found.api.get(`/api${o.job ? `/jobs/${o.job}` : ''}/diagnostics${o.pictures ? '' : '?pictures=0'}`)
    } else {
      // The app not running (or not starting: the case support most needs): from its files.
      say('Scan2CAD Local is not running: the bundle is made from its files.')
      const { configDir, jobsDir } = appDirs()
      const job = o.job ? { id: o.job, dir: path.join(jobsDir, o.job) } : null
      if (job && !fs.existsSync(path.join(job.dir, 'job.json'))) throw new Error(`No job ${o.job} in ${jobsDir}`)
      let rawSettings = null
      try {
        rawSettings = JSON.parse(fs.readFileSync(path.join(configDir, 'settings.json'), 'utf8'))
      } catch {
        /* none, or not readable: left out */
      }
      let token = null
      try {
        token = JSON.parse(fs.readFileSync(controlFile(), 'utf8')).token
      } catch {
        /* no control file */
      }
      const { buildDiagnostics } = await import('../src/diagnostics.js')
      zip = (await buildDiagnostics({ job, rawSettings, configDir, secrets: [token], pictures: o.pictures })).zip
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, zip)
    say(`Diagnostics written to ${dest} — no API key or token is in it. Send this file for support.`)
    return 0
  } catch (err) {
    console.error(`scan2cad diagnostics: ${signal?.aborted ? 'stopped.' : err.message}`)
    return signal?.aborted ? 130 : 2
  }
}

/** scan2cad cleanup's options: { days, kinds: { kind: true | false }, dryRun }. */
export function parseCleanupArgs(argv) {
  const KINDS = ['transcripts', 'pictures', 'checkpoints', 'readings', 'inputs']
  const o = { days: undefined, kinds: {}, dryRun: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const val = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '-h' || a === '--help') o.help = true
    else if (a === '--days') {
      o.days = Number(val())
      if (!(o.days >= 0)) throw new Error('--days takes a number, 0 or more')
    } else if (a === '--with' || a === '--without') {
      for (const k of val().split(',').map((x) => x.trim()).filter(Boolean)) {
        if (!KINDS.includes(k)) throw new Error(`${a} takes ${KINDS.join(', ')}`)
        o.kinds[k] = a === '--with'
      }
    } else if (a === '--dry-run') o.dryRun = true
    else throw new Error(`Unknown option ${a}`)
  }
  return o
}

const mb = (bytes) => `${(bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0)} MB`

/** What a clean-up did (or would do, dry run), in lines. */
export function cleanupLines(r) {
  const what = r.kinds.length ? r.kinds.join(', ') : 'nothing (every kind is off)'
  const lines = r.jobs.map((j) => `  ${j.name} (${j.id}): ${j.files} file${j.files === 1 ? '' : 's'}, ${mb(j.bytes)}`)
  const head = !r.jobs.length
    ? `Nothing to clean: no part that ended more than ${r.days} days ago has ${what} left.`
    : `${r.dryRun ? 'Would move' : 'Moved'} ${r.files} working file${r.files === 1 ? '' : 's'} of ${r.jobs.length} part${r.jobs.length === 1 ? '' : 's'} older than ${r.days} days to the trash (${mb(r.bytes)}): ${what}.${r.dryRun ? '' : ' They are kept there for a week.'}`
  return [head, ...lines]
}

/** The queue in lines: what runs, whether it is held, what waits in order (names from the job list). */
export function queueLines(q, jobs = []) {
  const name = (id) => `${jobs.find((j) => j.id === id)?.name ?? '?'} (${id})`
  const at = q.runAt ? new Date(q.runAt).toLocaleString() : null
  return [
    q.running ? `Running: ${name(q.running)}${q.pausing ? ', pausing at its next safe point' : ''}` : 'Nothing running.',
    at ? `The queue is held until ${at}.` : q.paused ? 'The queue is paused: nothing new starts (scan2cad queue resume).' : q.order.length > (q.asks?.length ?? 0) ? 'The queue runs.' : q.order.length ? 'Nothing goes on by itself: what waits needs your OK.' : 'Nothing waits.',
    ...q.order.map((id, i) => {
      const asks = q.asks?.includes(id) ? jobs.find((j) => j.id === id)?.asks : null
      return `  ${i + 1}. ${name(id)}${asks ? `, waiting for your OK: it would use ${asks.join(' and ')}, which costs money (scan2cad allow ${id})` : ''}`
    }),
  ]
}

/**
 * scan2cad queue | pause | resume | allow | cleanup: the running app driven from here; the exit code.
 * A clean-up with the app not running works on its files (appDirs).
 */
export async function control(cmd, argv, { signal, say = (m) => console.log(m) } = {}) {
  const fail = (m, code = 2) => (console.error(`scan2cad ${cmd}: ${m}`), code)
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(HELP)
    return 0
  }
  let cleanup = null
  try {
    if (cmd === 'cleanup') cleanup = parseCleanupArgs(argv)
    else if (cmd === 'pause' || cmd === 'resume') {
      if (argv.length !== 1 || !/^[\w-]+$/.test(argv[0])) throw new Error(`give one job id: scan2cad ${cmd} <job id>`)
    } else if (cmd === 'allow') {
      const ids = argv.filter((a) => a !== '--builtin')
      if (ids.length !== 1 || !/^[\w-]+$/.test(ids[0]) || ids[0].startsWith('-')) throw new Error('give one job id, or all: scan2cad allow <job id> | all [--builtin]')
    } else if (!(argv.length === 0 || (argv.length === 1 && ['pause', 'resume'].includes(argv[0])) || (argv.length === 2 && argv[0] === 'at') || (argv.length === 3 && argv[0] === 'move'))) {
      throw new Error('scan2cad queue [pause | resume | at <HH:MM> | move <job id> up|down|top|bottom|<n>]')
    }
  } catch (err) {
    return fail(err.message)
  }
  try {
    const found = await reach(controlFile(), signal)
    if (cleanup) {
      const rules = { ...cleanup.kinds, ...(cleanup.days !== undefined ? { days: cleanup.days } : {}) }
      let r
      if (found) r = await found.api.post('/api/cleanup', { ...rules, dryRun: cleanup.dryRun })
      else {
        say('Scan2CAD Local is not running: its job folders are cleaned directly.')
        const { configDir, jobsDir } = appDirs()
        if (!fs.existsSync(jobsDir)) throw new Error(`No jobs folder at ${jobsDir}`)
        let fromSettings = {}
        try {
          const { enabled: _on, ...rest } = JSON.parse(fs.readFileSync(path.join(configDir, 'settings.json'), 'utf8')).cleanup ?? {}
          fromSettings = rest
        } catch {
          /* none: the defaults */
        }
        const { cleanJobs } = await import('../src/jobs.js')
        r = cleanJobs(jobsDir, { ...fromSettings, ...rules }, { dryRun: cleanup.dryRun })
      }
      for (const l of cleanupLines(r)) say(l)
      return 0
    }
    if (!found) return fail('Scan2CAD Local is not running. Start it, then run this again.')
    const { api } = found
    if (cmd === 'pause') {
      const j = await api.post(`/api/jobs/${argv[0]}/pause`)
      say(`${j.name}: pausing at its next safe point; its checkpoint is kept. Pick it up with scan2cad resume ${j.id}.`)
      return 0
    }
    if (cmd === 'resume') {
      const j = await api.post(`/api/jobs/${argv[0]}/resume`)
      say(j.status === 'running' ? `${j.name}: the pause is called off; it runs on.` : `${j.name}: ${j.status === 'queued' ? `queued again, to pick up where it stopped${paysWords(j) ? `; it ${paysWords(j)}` : ''}` : j.status}.`)
      return 0
    }
    if (cmd === 'allow') {
      const id = argv.find((a) => a !== '--builtin')
      const builtin = argv.includes('--builtin')
      // The models named are the ones seen now: were one switched since, the app refuses rather than pay another.
      const asking = ((await api.get('/api/state')).jobs ?? []).filter((j) => j.asks && (id === 'all' || j.id === id))
      if (!asking.length) return fail(id === 'all' ? 'no part waits for an OK.' : 'this part does not wait for an OK.', 1)
      const r = await api.post('/api/queue/allow', { ids: asking.map((j) => j.id), ...(builtin ? { route: 'builtin' } : { models: [...new Set(asking.flatMap((j) => j.asks))] }) })
      for (const j of r.jobs) say(`${j.name}: ${builtin ? 'to be built by the built-in route, nothing spent' : `goes on; it ${paysWords(j) || `uses ${asking.find((a) => a.id === j.id).asks.join(' and ')}, which costs money`}`}.`)
      return 0
    }
    let q
    if (argv[0] === 'pause' || argv[0] === 'resume') q = await api.post('/api/queue', { paused: argv[0] === 'pause' })
    else if (argv[0] === 'at') q = await api.post('/api/queue', { runAt: argv[1] })
    else if (argv[0] === 'move') q = await api.post('/api/queue/move', { id: argv[1], to: argv[2] })
    else q = await api.get('/api/queue')
    const state = await api.get('/api/state').catch(() => ({}))
    for (const l of queueLines(q, state.jobs ?? [])) say(l)
    return 0
  } catch (err) {
    return fail(signal?.aborted ? 'stopped.' : err.message, signal?.aborted ? 130 : 2)
  }
}

/** scan2cad add's arguments: { job, file, units, across, shows, rebuild, wait }. */
export function parseAddArgs(argv) {
  const o = { job: null, file: null, units: null, across: null, shows: 'unseen', rebuild: true, wait: true }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--no-rebuild') o.rebuild = false
    else if (a === '--no-wait') o.wait = false
    else if (a === '--across') {
      o.across = Number(argv[++i])
      if (!(o.across > 0)) throw new Error('--across takes what calipers read, mm')
    } else if (a === '--units' || a === '--shows') {
      const v = argv[++i]
      const may = a === '--units' ? ['mm', 'cm', 'm', 'in'] : ['unseen', 'any']
      if (!may.includes(v)) throw new Error(`${a} takes ${may.join(', ')}`)
      o[a.slice(2)] = v
    } else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`)
    else rest.push(a)
  }
  if (rest.length !== 2 || !/^[\w-]+$/.test(rest[0])) throw new Error('give a job id and one scan: scan2cad add <job id> <scan>')
  ;[o.job, o.file] = rest
  return o
}

/** scan2cad add: another scan added to a finished part of the running app (POST /api/jobs/{id}/scans); the exit code. */
export async function addScan(argv, { signal, say = (m) => console.log(m), pause = 2000 } = {}) {
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(HELP)
    return 0
  }
  const fail = (m, code = 2) => (console.error(`scan2cad add: ${m}`), code)
  try {
    const o = parseAddArgs(argv)
    if (!fs.existsSync(o.file) || !fs.statSync(o.file).isFile()) return fail(`no such file: ${o.file}`)
    const found = await reach(controlFile(), signal)
    if (!found) return fail('Scan2CAD Local is not running. Start it, then run this again.')
    const { api } = found
    const sent = await api.putFile(`/api/jobs/${o.job}/scans/${encodeURIComponent(path.basename(o.file))}`, o.file)
    const j = await api.post(`/api/jobs/${o.job}/scans`, { id: sent.id, file: sent.file, units: o.units, ...(o.across ? { across: o.across } : {}), shows: o.shows, rebuild: o.rebuild })
    say(`${j.name}: ${sent.file} is being added.${paysWords(j) ? ` Built again where it shows otherwise, it ${paysWords(j)}.` : ''}`)
    if (!o.wait) return 0
    let s
    for (;;) {
      s = await api.get(`/api/jobs/${o.job}`)
      if (settled(s.job)) break
      await new Promise((r) => setTimeout(r, pause))
      if (signal?.aborted) return fail('stopped.', 130)
    }
    const a = s.result?.addedScans?.at(-1)
    if (a?.id === sent.id) for (const l of addedLines(s.result)) say(l)
    if (s.job.asks) console.error(`${s.job.name}: to be built again, ${asksWords(s.job)}.`)
    if (s.job.error) console.error(s.job.error)
    if (s.result?.review?.withinT != null) say(`The part: ${s.result.review.withinT} % of the scan within ±${s.result.tolerance?.T} mm.`)
    return a?.id === sent.id ? 0 : 1
  } catch (err) {
    return fail(signal?.aborted ? 'stopped.' : err.message, signal?.aborted ? 130 : 2)
  }
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/**
 * The command line's run: its exit code. `stop` is aborted by Ctrl+C (or the
 * console closing): the wait ends, and an app this started is closed (AUDIT A16).
 */
export async function main(argv = process.argv.slice(2), { stop = new AbortController() } = {}) {
  const signal = stop.signal
  if (argv[0] === 'diagnostics') return diagnostics(argv.slice(1), { signal })
  if (argv[0] === 'add') return addScan(argv.slice(1), { signal })
  if (['queue', 'pause', 'resume', 'allow', 'cleanup'].includes(argv[0])) return control(argv[0], argv.slice(1), { signal })
  let o
  try {
    o = parseArgs(argv)
    if (o.help || !o.inputs.length) {
      console.log(HELP)
      return o.help ? 0 : 2
    }
  } catch (err) {
    console.error(`scan2cad: ${err.message}\n\n${HELP}`)
    return 2
  }
  // --json: only the JSON lines go to the output; the rest is left out, as with --quiet.
  const say = o.quiet || o.json ? () => {} : (m) => console.log(m)
  let scans
  try {
    scans = expandInputs(o.inputs)
    if (!scans.length) throw new Error('No scans found in what was named.')
    if (o.photos.length && scans.length > 1 && !o.pieces) throw new Error('photos go with one part: name one scan, or the pieces of one with --pieces.')
    for (const p of o.photos) if (!fs.existsSync(p.file)) throw new Error(`No such photo: ${p.file}`)
  } catch (err) {
    console.error(`scan2cad: ${err.message}`)
    return 2
  }
  let app
  try {
    app = await connect(say, signal)
  } catch (err) {
    if (signal.aborted) {
      console.error('scan2cad: stopped.')
      return 130
    }
    console.error(`scan2cad: ${err.message}`)
    return 2
  }
  const { api } = app
  const queued = []
  try {
    const state = await api.get('/api/state')
    // Cleaning reads nothing to an AI model: the engine's note is for modelling.
    if (!o.clean && !state.settings?.engine?.consent) {
      console.error('scan2cad: open Scan2CAD Local once and accept the engine\'s note (what the AI model reads goes to the model you chose), then run this again.')
      return 2
    }
    if (o.preset && !(state.settings?.presets ?? []).some((p) => p.name.toLowerCase() === o.preset.trim().toLowerCase())) {
      console.error(`scan2cad: no preset named "${o.preset}" in the app${state.settings?.presets?.length ? `: it has ${state.settings.presets.map((p) => p.name).join(', ')}` : ''}.`)
      return 2
    }
    // Cleaning (CLEANUP.md K39): the preset named, else the one Settings choose, else Standard; refused here when the app
    // has none of that name, before any scan is sent.
    let cleanPreset = null
    if (o.clean) {
      const builtIn = { draft: 'Draft', standard: 'Standard', fine: 'Fine detail', 'fine detail': 'Fine detail' }
      const own = state.settings?.cleaning?.presets ?? []
      const want = (o.cleanWith ?? state.settings?.cleaning?.preset) || 'standard'
      cleanPreset = builtIn[want.trim().toLowerCase()] ?? own.find((p) => p.name.toLowerCase() === want.trim().toLowerCase())?.name ?? null
      if (!cleanPreset) {
        console.error(`scan2cad: no cleanup preset named "${want}": draft, standard, fine${own.length ? `, or ${own.map((p) => p.name).join(', ')}` : ''}.`)
        return 2
      }
    }
    // Every scan queued first: the app runs them one after another while this waits.
    const jobs = []
    // Pieces of one part: one job holding every scan given, merged in the app (server pieces.js).
    const pieces = o.pieces && scans.length > 1
    for (const scan of pieces ? scans.slice(0, 1) : scans) {
      const name = pieces ? `${path.basename(scan)} and ${scans.length - 1} more piece${scans.length === 2 ? '' : 's'}` : path.basename(scan)
      const job = await api.post('/api/jobs', { name, description: o.description, tolerance: o.tolerance, units: o.units, broken: o.broken, scanFrame: o.scanFrame, pieces, ...(o.preset ? { preset: o.preset } : {}), ...(o.route === 'builtin' ? { route: 'builtin' } : {}), ...(o.clean ? { purpose: 'clean', cleanPreset } : {}) })
      queued.push(job.id)
      for (const f of (pieces ? scans : [scan]).flatMap((one) => filesOf(one))) await api.putFile(`/api/jobs/${job.id}/files/${encodeURIComponent(path.basename(f))}`, f)
      await sendPhotos(api, job.id, o.photos)
      const started = await api.post(`/api/jobs/${job.id}/start`)
      jobs.push({ scan, id: job.id, last: '', t0: Date.now(), pays: started?.pays ?? null })
      say(`Queued ${path.basename(scan)}${o.clean ? ` to clean (${cleanPreset})` : ''}${paysWords(started) ? `: it ${paysWords(started)}` : ''}`)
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
          say(`[${k + 1}/${jobs.length}] ${path.basename(j.scan)}: ${o.clean ? 'cleaning' : 'modelling'}…`)
        }
        j.last = st
        if (settled(s.job)) break
        await pause(3000, signal)
      }
      const r = s.result ?? {}
      const st = s.job.status
      // A cleanup came out when its cleaned points are there; a part, when its STEP is.
      const ok = ['done', 'target_reached', 'not_done', 'changed'].includes(st) && s.files?.some((f) => (o.clean ? /_clean\.ply$/i : /\.step$/i).test(f.name))
      const base = path.basename(j.scan, path.extname(j.scan))
      // A folder that holds nothing yet: another scan's files, or an earlier run's, are left as they are (freeFolder).
      const dest = s.files?.length ? freeFolder(o.out ? path.join(path.resolve(o.out), base) : path.join(path.dirname(j.scan), `${base} ${o.clean ? 'clean' : 'CAD'}`)) : null
      if (s.files?.length) {
        fs.mkdirSync(dest, { recursive: true })
        for (const f of s.files) fs.writeFileSync(path.join(dest, f.name), await api.get(`/api/jobs/${j.id}/out/${encodeURIComponent(f.name)}`))
      }
      const c = r.clean ?? s.job?.result?.clean
      const score = c ? ` — ${c.kept.toLocaleString('en')} of ${c.points.toLocaleString('en')} points kept${c.mesh ? `, a mesh of ${(c.mesh.triangles ?? 0).toLocaleString('en')} triangles` : ''}` : r.review?.withinT != null ? ` — ${r.review.withinT} % within ±${r.tolerance?.T} mm` : ''
      // What the cleanup of a raw capture took before the part was modelled (CLEANUP.md K80).
      const w = r.whole ?? null
      const cleaned = w ? `, cleaned first: ${(w.points - w.kept).toLocaleString('en')} of ${w.points.toLocaleString('en')} points taken away` : ''
      const unsure = st === 'waiting' && s.job.waitFor === 'cleaned'
      const check = checkWord(s)
      const word = asksWords(s.job) ?? (unsure ? 'waiting: its cleanup is unsure of a place, look at it in the app' : o.clean && st === 'done' ? 'cleaned' : check || (WORDS[st] ?? st))
      const why = st === 'failed' ? `: ${s.job.error ?? 'see its log in the app'}` : ''
      const seconds = r.started && r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) / 1000 : (Date.now() - j.t0) / 1000
      if (o.json) console.log(JSON.stringify({ scan: j.scan, job: j.id, status: st, ...(s.job.asks ? { asks: s.job.asks } : {}), pays: j.pays, ...(check ? { check, checkWords: r.inspect.verdict.words ?? null } : {}), ...(c ? { kept: c.kept, points: c.points, triangles: c.mesh?.triangles ?? null } : {}), ...(w ? { cleaned: { points: w.points, kept: w.kept, scans: w.scans, unsure: w.unsure.map((u) => u.words) } } : {}), withinT: r.review?.withinT ?? null, tolerance: r.tolerance?.T ?? null, route: r.route ?? null, seconds: Math.round(seconds), error: st === 'failed' ? (s.job.error ?? null) : null, folder: s.files?.length ? dest : null, files: (s.files ?? []).map((f) => f.name) }))
      else console.log(`[${k + 1}/${jobs.length}] ${path.basename(j.scan)}: ${word}${score}${cleaned}${why} (${clock(r.started && r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) / 1000 : (Date.now() - j.t0) / 1000)})${s.files?.length ? ` → ${dest}` : ''}`)
      if (!o.json && check === 'cannot be told' && r.inspect.verdict.words) say(`  ${r.inspect.verdict.words}`)
      if (!ok) failed++
    }
    const as = o.clean ? 'cleaned' : 'came out as parts'
    say(failed ? `${jobs.length - failed} of ${jobs.length} ${as}.` : `All ${jobs.length} ${as}.`)
    return failed ? 1 : 0
  } catch (err) {
    if (signal.aborted) {
      // Ctrl+C: an app this started is closed below; one already running keeps the scans queued in it.
      if (app.started) console.error(`scan2cad: stopped. Closing the Scan2CAD Local it started${queued.length ? '; the scans it was running are kept, to pick up in the app' : ''}.`)
      else console.error(`scan2cad: stopped.${queued.length ? ' The scans queued run on in Scan2CAD Local.' : ''}`)
      return 130
    }
    console.error(`scan2cad: ${err.message}`)
    return 2
  } finally {
    if (app.started) await api.quit().catch(() => {})
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Ctrl+C, Ctrl+Break or the console closing ends the wait, and main() closes an app it started
  // (AUDIT A16: before, an interrupt skipped that). A second one ends at once.
  const stop = new AbortController()
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', ...(process.platform === 'win32' ? ['SIGBREAK'] : [])]
  for (const sig of signals) {
    process.on(sig, () => {
      if (stop.signal.aborted) process.exit(130)
      stop.abort(Object.assign(new Error('Interrupted'), { code: 'interrupted' }))
    })
  }
  // Ended by itself, not process.exit(): on Windows, exiting while fetch's connections close trips a libuv assertion.
  main(process.argv.slice(2), { stop }).then((code) => {
    process.exitCode = code
    for (const sig of signals) process.removeAllListeners(sig)
  })
}
