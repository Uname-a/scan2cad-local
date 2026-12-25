// SPDX-License-Identifier: AGPL-3.0-only
// The reference bench: runs reference parts through a running Scan2CAD Local
// and scores each model against the sizes the part truly has.
//
//   node bench/run.mjs [--port 8470] [--token <api token>] [--label <name>]
//                      [--settings '<json>'] [--out <folder>] [--timeout <min>]
//                      [--second yes] [--photos no|<part>] [--tolerance <mm>] [part ...]
//   node bench/run.mjs --job <job id> <part>        (score a job already run)
//   node bench/run.mjs --compare <results.json> <results.json> ...
//
// A part is a synthetic one by name (bench/parts.js: plate, bracket, shaft,
// flange, link — made by bench/make.mjs when missing) or a folder holding a
// reference.json (a real scan with sizes measured by calipers). With none
// named, every synthetic part runs. --settings is applied for the run and
// put back after: '{"pipeline":{"useLlm":false}}' for the built-in route, or
// another model. --second yes adds the part's second scan (what the first did
// not see) to the finished part and scores it again, sizes and faces. A part
// with photos (ROADMAP.md A10) is given them; --photos no leaves them out, and
// --photos <part> gives every part that part's, which are of another. --tolerance
// has every part modelled at that tolerance, not its own. Results are written to testdata/bench-results.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PARTS } from './parts.js'
import { DEFAULT_DIR, makePart } from './make.mjs'
import { meshFromStl } from './measure.js'
import { scoreDims, scoreHoles, scoreSurface } from './score.js'
import { table } from './table.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RESULTS = path.resolve(HERE, '../../testdata/bench-results')
const DONE = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting'])

function args(argv) {
  const o = { port: 8470, token: process.env.SCANLOCAL_API_TOKEN ?? null, label: null, settings: null, out: RESULTS, timeout: 60, parts: [], compare: null, job: null, second: null, photos: null, tolerance: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--compare') o.compare = argv.slice(i + 1)
    else if (a.startsWith('--')) {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      if (a === '--settings') o.settings = JSON.parse(v)
      else if (a === '--port' || a === '--timeout') o[a.slice(2)] = Number(v)
      else if (['--token', '--label', '--out', '--job', '--second', '--photos', '--tolerance'].includes(a)) o[a.slice(2)] = v
      else throw new Error(`Unknown option ${a}`)
    } else o.parts.push(a)
    if (o.compare) break
  }
  return o
}

/** The reference.json of a part named, making a synthetic one when it is not there yet. */
export function findReference(name) {
  if (fs.existsSync(path.join(name, 'reference.json'))) return path.resolve(name, 'reference.json')
  if (PARTS[name]) {
    const file = path.join(DEFAULT_DIR, name, 'reference.json')
    if (!fs.existsSync(file)) makePart(name)
    return file
  }
  throw new Error(`"${name}" is neither a synthetic part (${Object.keys(PARTS).join(', ')}) nor a folder with a reference.json`)
}

function client(port, token) {
  const base = `http://127.0.0.1:${port}`
  const headers = token ? { 'x-scan2cad-token': token } : {}
  const call = async (p, opt = {}) => {
    // A part's scoring holds this thread for longer than the app keeps an idle connection: the close it sent meanwhile is
    // read first, or the next request goes out on a connection that is gone (ECONNRESET), and a POST is not sent twice.
    await new Promise((res) => setTimeout(res, 50))
    // A request the app drops (a file read as a finishing job writes it) is tried again, a few times.
    let r
    for (let attempt = 1; ; attempt++) {
      try {
        r = await fetch(base + p, { ...opt, headers: { 'content-type': 'application/json', ...headers, ...(opt.headers ?? {}) } })
        const ct = r.headers.get('content-type') ?? ''
        r.body_ = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
        break
      } catch (err) {
        if (attempt >= 4 || (opt.method && opt.method !== 'GET')) throw new Error(`${opt.method ?? 'GET'} ${p}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ''}`, { cause: err })
        await new Promise((res) => setTimeout(res, 3000))
      }
    }
    if (r.status === 401 || r.status === 403) throw new Error('The app refused the request: pass its API token with --token (or SCANLOCAL_API_TOKEN).')
    const body = r.body_
    if (!r.ok) throw new Error(`${opt.method ?? 'GET'} ${p}: ${r.status} ${body?.error ?? ''}`)
    return body
  }
  return {
    get: (p) => call(p),
    post: (p, b) => call(p, { method: 'POST', body: JSON.stringify(b ?? {}) }),
    put: (p, buf) => call(p, { method: 'PUT', body: buf, headers: { 'content-type': 'application/octet-stream', 'content-length': String(buf.length) } }),
  }
}

/** The settings a patch would change, as they are now: what to put back. */
function before(current, patch) {
  const out = {}
  for (const [k, v] of Object.entries(patch)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? before(current?.[k] ?? {}, v) : (current?.[k] ?? null)
  return out
}

async function runPart(api, refFile, { timeout, keepDir, log, jobId = null, second = false, photos = null, tolerance = null }) {
  const ref = JSON.parse(fs.readFileSync(refFile, 'utf8'))
  const dir = path.dirname(refFile)
  const name = ref.synthetic ?? path.basename(dir)
  let t0 = Date.now()
  let job = { id: jobId }
  if (!jobId) {
    const scan = fs.readFileSync(path.join(dir, ref.scan))
    job = await api.post('/api/jobs', { name: `Bench · ${ref.title ?? name}`, units: ref.units ?? null, ...(ref.job ?? {}), ...(tolerance ? { tolerance: Number(tolerance) } : {}) })
    await api.put(`/api/jobs/${job.id}/files/${encodeURIComponent(ref.scan)}`, scan)
    const of = photos && photos !== 'no' ? findReference(photos) : refFile
    const given = photos === 'no' ? [] : (JSON.parse(fs.readFileSync(of, 'utf8')).photos ?? [])
    for (const p of given) await api.put(`/api/jobs/${job.id}/photos?${new URLSearchParams({ shows: p.shows, note: p.note ?? '' })}`, fs.readFileSync(path.join(path.dirname(of), p.file)))
    await api.post(`/api/jobs/${job.id}/start`)
  }
  let s
  let last = ''
  for (;;) {
    s = await api.get(`/api/jobs/${job.id}`)
    const st = s.job?.status
    if (st !== last) log(`  ${name}: ${st}${s.job?.stage ? ` (${s.job.stage})` : ''}`)
    last = st
    if (DONE.has(st)) break
    if (Date.now() - t0 > timeout * 60000) {
      await api.post(`/api/jobs/${job.id}/cancel`).catch(() => {})
      log(`  ${name}: stopped after ${timeout} min`)
      break
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
  const rec = await scoredPart(api, { s, ref, dir, name, job, jobId, t0, keepDir })
  if (second && rec.stl) rec.second = await addSecond(api, { ref, dir, name, job, keepDir, timeout, log, before: s.result })
  return rec
}

/** The part's faces, as its result has them measured, in part or only inferred. */
const faces = (r) => (r?.provenance ? { ...r.provenance.faces, inferredPct: r.provenance.inferredPct } : null)

/** The part's second scan added to it (POST /api/jobs/:id/scans), and the part scored again. */
async function addSecond(api, { ref, dir, name, job, keepDir, timeout, log, before: was }) {
  if (!ref.second) throw new Error(`${name} has no second scan: make it again (bench/make.mjs).`)
  const t0 = Date.now()
  const sent = await api.put(`/api/jobs/${job.id}/scans/${encodeURIComponent(ref.second)}`, fs.readFileSync(path.join(dir, ref.second)))
  await api.post(`/api/jobs/${job.id}/scans`, { id: sent.id, file: sent.file, units: ref.units ?? null })
  let s
  // Built again where the scan shows otherwise, it is queued anew at once: at rest twice, it is done.
  for (let rest = 0; rest < 2 && Date.now() - t0 < timeout * 60000; ) {
    await new Promise((r) => setTimeout(r, 2000))
    s = await api.get(`/api/jobs/${job.id}`)
    rest = DONE.has(s.job?.status) ? rest + 1 : 0
  }
  const rec = await scoredPart(api, { s, ref, dir, name: `${name}-second`, job, jobId: null, t0, keepDir })
  const a = s.result?.addedScans?.at(-1) ?? null
  rec.added = a && { source: a.source, overlap: a.overlap, rms: a.rms, moved: a.moved, freshArea: a.freshArea, within: a.within, places: a.places, rebuilt: a.rebuilt === true }
  rec.faces = { before: faces(was), after: faces(s.result) }
  log(`  ${name}, its second scan added: ${rec.error ?? JSON.stringify(rec.faces)}`)
  return rec
}

/** A finished part scored against the sizes it truly has. */
async function scoredPart(api, { s, ref, dir, name, job, jobId, t0, keepDir }) {
  const r = s.result ?? {}
  const T = r.tolerance?.T ?? 0.1
  const usage = r.agent?.usage ?? null
  const rec = {
    part: name,
    title: ref.title ?? name,
    job: job.id,
    status: s.job?.status ?? 'unknown',
    model: r.agent?.model ?? (r.agent ? 'unknown' : 'built-in'),
    route: r.route ?? null,
    T,
    seconds: jobId && s.job?.created && s.job?.finished ? Math.round((Date.parse(s.job.finished) - Date.parse(s.job.created)) / 1000) : Math.round((Date.now() - t0) / 1000),
    cost: usage ? { usd: Number((usage.cost ?? 0).toFixed(4)), known: Boolean(usage.costKnown), turns: usage.turns ?? null } : null,
    // Where the run's seconds went (src/runclock.js): its stages, the app's engine calls, the model's time and its tools'.
    clock: r.clock ?? null,
    dims: null,
    surface: null,
    holes: null,
    stl: null,
    error: s.job?.error ?? null,
  }
  const stlName = r.stl?.file
  if (stlName && s.files?.some((f) => f.name === stlName)) {
    const buf = await api.get(`/api/jobs/${job.id}/out/${encodeURIComponent(stlName)}`)
    fs.mkdirSync(keepDir, { recursive: true })
    const kept = path.join(keepDir, `${name}.stl`)
    fs.writeFileSync(kept, buf)
    rec.stl = path.relative(path.dirname(keepDir), kept)
    const M = meshFromStl(kept)
    // Files in the scanner's coordinates are where the reference's places are: no frame to undo.
    const frame = r.exportFrame === 'scan' ? undefined : (r.frame ?? undefined)
    rec.dims = scoreDims(M, ref, { frame, T })
    const truthMesh = !ref.synthetic && ref.truthMesh ? meshFromStl(path.join(dir, ref.truthMesh)) : null
    rec.holes = scoreHoles(M, ref, { truthMesh })
    if (ref.synthetic || truthMesh) rec.surface = scoreSurface(M, ref, { frame, T, truthMesh })
  }
  return rec
}

async function main() {
  const o = args(process.argv.slice(2))
  if (o.compare) {
    const runs = o.compare.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
    console.log(table(runs))
    return
  }
  const names = o.parts.length ? o.parts : Object.keys(PARTS)
  const refs = names.map(findReference)
  if (o.job && refs.length !== 1) throw new Error('--job scores one finished job: name its one part.')
  const api = client(o.port, o.token)
  const state = await api.get('/api/state')
  // The STL scored is the part as drawn: a print clearance would loosen its threads on purpose.
  const patch = { ...(o.settings ?? {}), pipeline: { ...(o.settings?.pipeline ?? {}), printClearanceMm: 0 } }
  const restore = before(state.settings, patch)
  await api.post('/api/settings', patch)
  const now = await api.get('/api/state')
  const llm = now.settings.llm
  const label = o.label ?? (now.settings.pipeline.useLlm ? `${llm.provider}-${llm.model || 'default'}` : 'built-in').replace(/[^\w.-]+/g, '_')
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)
  const run = {
    label,
    started: new Date().toISOString(),
    app: { port: o.port, engine: now.engine?.version ?? null },
    model: now.settings.pipeline.useLlm ? `${llm.provider} · ${llm.model || '(default)'}` : 'built-in route (no AI model)',
    parts: [],
  }
  const file = path.join(o.out, `${stamp}-${label}.json`)
  fs.mkdirSync(o.out, { recursive: true })
  console.log(`Bench "${label}": ${refs.length} part${refs.length === 1 ? '' : 's'}, ${run.model}`)
  try {
    const eng = await api.post('/api/engine/start').catch((e) => ({ ok: false, error: e.message }))
    if (eng.ok === false) throw new Error(`The engine did not start: ${eng.error}`)
    for (const ref of refs) {
      run.parts.push(await runPart(api, ref, { timeout: o.timeout, keepDir: file.replace(/\.json$/, ''), log: console.log, jobId: o.job, second: o.second === 'yes', photos: o.photos, tolerance: o.tolerance }))
      fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
    }
  } finally {
    await api.post('/api/settings', restore).catch((e) => console.error(`Settings not put back: ${e.message}`))
  }
  console.log('\n' + table([run]))
  console.log(`\nWritten to ${path.relative(process.cwd(), file)}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
