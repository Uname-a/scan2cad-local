// SPDX-License-Identifier: AGPL-3.0-only
// One press from a raw capture to its STEP, measured (CLEANUP.md K80): the
// Revo Scan projects whose own mesh is a hand-cleaned copy (bench/auto.mjs
// REVO_CLEANED), each built through a running app from
//   raw    the raw cloud, cleaned before it is modelled (cleaning.beforeRuns)
//   hand   the hand-cleaned mesh itself, that setting off
//   asis   the raw cloud with the setting off, for what is gained
// and every part scored against the hand-cleaned mesh: cover, the share of
// that mesh within ±T of the part; fit, the share of the part within ±T of
// that mesh; at ±0.1 and ±0.25 mm. handed: the same two figures of the scan
// the part was modelled from, as the cleanup left it, which say what cleaning
// did whatever the route then makes of the shape. The made-up scenes
// (bench/autoclean.js SCENES) are built too: hand is there the part's own
// points alone, and the truth its true shape. No AI model: the built-in route, so the
// same scan gives the same part.
//
//   node bench/onepress.mjs [scenes] [revo] [--handed] [--port 8470] [--token <api token>] [--label <name>] [--arms raw,hand,asis] [--timeout 40] [--out <folder>] [scan ...]
//
// --handed: only the cleanup, stopped before the part is modelled.
// A part that waits because its cleanup is unsure is gone on with as it is,
// and that is noted. Results go to onepress-<when>-<label>.json in testdata/bench-results, or in --out.
// Run it on a quiet machine: one part at a time.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanPoints, scanTriangles } from '../src/scanfile.js'
import { toFile, toRun } from '../src/hints.js'
import { distanceTo, meshFromIndexed, meshFromStl, sampleMesh } from './measure.js'
import { compile, rng, sampleSurface } from './shapes.js'
import { SCENES, SCENE_PARTS } from './autoclean.js'
import { LABEL, writeCloudPly } from './rawclouds.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DATA = [path.resolve(HERE, '../../testdata'), path.resolve(HERE, '../../../../../testdata')].find((d) => fs.existsSync(path.join(d, 'revo'))) ?? path.resolve(HERE, '../../testdata')
const REVO = process.env.SCAN2CAD_REVO ?? path.join(DATA, 'revo')
const RESULTS = path.join(DATA, 'bench-results')
const SCANS = ['3aed2317', '72f3b78a', 'e529f51d', 'f3759c9c', 'fc8168ec', '34cf221e', '44a8ac6f']
const BANDS = [0.1, 0.25]
const DONE = new Set(['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled'])
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const o = { port: 8470, token: process.env.SCANLOCAL_API_TOKEN ?? null, label: 'k80', arms: ['raw', 'hand', 'asis'], timeout: 40, out: RESULTS, names: [], what: [], handed: false }
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--arms') o.arms = argv[++i].split(',')
  else if (argv[i] === '--port' || argv[i] === '--timeout') o[argv[i].slice(2)] = Number(argv[++i])
  else if (argv[i] === '--token' || argv[i] === '--label' || argv[i] === '--out') o[argv[i].slice(2)] = argv[++i]
  else if (argv[i] === '--handed') o.handed = true
  else if (argv[i] === 'scenes' || argv[i] === 'revo') o.what.push(argv[i])
  else o.names.push(argv[i])
}
if (!o.what.length) o.what = ['scenes', 'revo']

async function call(p, opt = {}) {
  // Scoring holds this thread for longer than the app keeps an idle connection: the close it sent meanwhile is read
  // first (bench/run.mjs), and no connection is kept for the next request.
  await wait(50)
  const r = await fetch(`http://127.0.0.1:${o.port}${p}`, { ...opt, headers: { connection: 'close', ...(o.token ? { 'x-scan2cad-token': o.token } : {}), ...(opt.json ? { 'content-type': 'application/json' } : {}), ...(opt.headers ?? {}) }, body: opt.json ? JSON.stringify(opt.json) : opt.body })
  const body = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
  if (!r.ok) throw new Error(`${opt.method ?? 'GET'} ${p}: ${r.status} ${body?.error ?? ''}`)
  return body
}
const post = (p, json = {}) => call(p, { method: 'POST', json })

const ply = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.ply')).map((f) => path.join(dir, f))[0]
const share = (xs, T) => Number((xs.filter((x) => x <= T).length / xs.length).toFixed(4))

const FRAME0 = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }
/** An STL against the truth ({ points: on it, off: a point's distance from it }), in the scan file's coordinates. */
function score(stl, truth, result = {}) {
  const M = meshFromStl(stl)
  const frame = result.exportFrame === 'scan' || !result.frame ? FRAME0 : result.frame
  const toPart = distanceTo(M, 1)
  const cover = truth.points.map((p) => toPart(toRun(p, frame)))
  const fit = sampleMesh(M, 20000, rng(99)).points.map((p) => truth.off(toFile(p, frame)))
  return { cover: BANDS.map((T) => share(cover, T)), fit: BANDS.map((T) => share(fit, T)) }
}

/** The mesh of a job's own cleanup (cloud/wholeclean.js), fetched by opening it as a cleanup; null with none. */
async function handed(id, arm, jobId, truth, tmp) {
  const c = await post(`/api/jobs/${jobId}/cleanup`)
  for (;;) {
    const s = await call(`/api/jobs/${c.id}`)
    if (DONE.has(s.job.status)) {
      const f = s.files?.find((x) => /_clean_mesh\.stl$/i.test(x.name))
      if (!f) return null
      const stl = path.join(tmp, `${id}-${arm}-handed.stl`)
      fs.writeFileSync(stl, await call(`/api/jobs/${c.id}/out/${encodeURIComponent(f.name)}`))
      return score(stl, truth)
    }
    await wait(1000)
  }
}

async function part(id, arm, file, truth, tmp) {
  await post('/api/settings', { cleaning: { beforeRuns: arm === 'raw' }, pipeline: { useLlm: false, lookFirst: false } })
  const t0 = Date.now()
  const job = await post('/api/jobs', { name: `K80 ${id} ${arm}`, purpose: 'cad', route: 'builtin', checkAxes: o.handed })
  await call(`/api/jobs/${job.id}/files/${encodeURIComponent(path.basename(file))}`, { method: 'PUT', body: fs.readFileSync(file), headers: { 'content-type': 'application/octet-stream' } })
  await post(`/api/jobs/${job.id}/start`)
  const rec = { arm, job: job.id, waited: false }
  let s
  for (;;) {
    await wait(2000)
    s = await call(`/api/jobs/${job.id}`)
    if (s.job.status === 'waiting') {
      rec.waited = s.job.waitFor === 'cleaned'
      if (o.handed) break
      await post(`/api/jobs/${job.id}/axes`, { up: '+z', x: '+x' })
    } else if (DONE.has(s.job.status)) break
    else if (Date.now() - t0 > o.timeout * 60000) {
      await post(`/api/jobs/${job.id}/cancel`).catch(() => {})
      rec.error = `stopped after ${o.timeout} min`
      break
    }
  }
  const r = s.result ?? {}
  Object.assign(rec, { status: s.job.status, seconds: Math.round((Date.now() - t0) / 1000), T: r.tolerance?.T ?? null, within: r.review?.withinT ?? null, route: r.route ?? null, whole: r.whole ? { why: r.whole.why, kept: r.whole.kept, points: r.whole.points, unsure: r.whole.unsure.map((u) => u.words) } : null, error: rec.error ?? s.job.error ?? null })
  if (r.whole && (o.handed || DONE.has(s.job.status))) rec.handed = await handed(id, arm, job.id, truth, tmp)
  const step = s.files?.find((f) => /\.step$/i.test(f.name))
  const name = r.stl?.file
  rec.step = Boolean(step)
  if (name && s.files?.some((f) => f.name === name)) {
    const stl = path.join(tmp, `${id}-${arm}.stl`)
    fs.writeFileSync(stl, await call(`/api/jobs/${job.id}/out/${encodeURIComponent(name)}`))
    Object.assign(rec, score(stl, truth, r))
  }
  return rec
}

const run = { what: 'onepress', label: o.label, started: new Date().toISOString(), bands: BANDS, scans: [] }
fs.mkdirSync(o.out, { recursive: true })
const out = path.join(o.out, `onepress-${run.started.replace(/[:T]/g, '-').slice(0, 16)}-${o.label}.json`)
const tmp = out.replace(/\.json$/, '')
fs.mkdirSync(tmp, { recursive: true })
const eng = await post('/api/engine/start', { consent: true })
if (eng.ok === false) throw new Error(`The engine did not start: ${eng.error}`)
const pc = (v) => (v === undefined ? '    –' : (100 * v).toFixed(1).padStart(5))
/** A made-up scene: its cloud, the part's own points alone, and the part's true shape. */
function scene(name) {
  const c = SCENES[name]()
  const id = name.replace(/[^a-z]+/gi, '-').slice(0, 24)
  const own = []
  for (let i = 0; i < c.count; i++) if (c.labels[i] === LABEL.part) own.push(i)
  const take = (a) => Float32Array.from(own.flatMap((i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]]))
  const raw = path.join(tmp, `${id}.ply`)
  const hand = path.join(tmp, `${id}-hand.ply`)
  writeCloudPly(raw, c, { withNormals: true })
  writeCloudPly(hand, { positions: take(c.positions), normals: take(c.normals), count: own.length }, { withNormals: true })
  const F = compile(SCENE_PARTS[name])
  // Only what a scanner could see: the side it stood on is not in either scan.
  const cloud = scanPoints(hand)
  const near = new Set()
  const cell = (x, y, z) => `${Math.round(x)},${Math.round(y)},${Math.round(z)}`
  for (let i = 0; i < cloud.length; i += 3) near.add(cell(cloud[i], cloud[i + 1], cloud[i + 2]))
  const S = sampleSurface(SCENE_PARTS[name], 0.6)
  const points = []
  for (const p of S.points) {
    if (near.has(cell(...p))) points.push(p)
  }
  return { id, raw, hand, truth: { points, off: (p) => Math.abs(F(...p)) } }
}

/** A Revo project: its cloud, its hand-cleaned mesh, which is the truth too. */
function project(id) {
  const dir = path.join(REVO, fs.readdirSync(REVO).find((d) => d.startsWith(id)))
  const hand = ply(path.join(dir, 'meshs'))
  const M = meshFromIndexed(scanTriangles(hand))
  return { id, raw: ply(path.join(dir, 'pointclouds')), hand, truth: { points: sampleMesh(M, 20000, rng(98)).points, off: distanceTo(M, 1) } }
}

const wanted = (list) => list.filter((n) => !o.names.length || o.names.some((x) => n.includes(x)))
const list = [...(o.what.includes('scenes') ? wanted(Object.keys(SCENES)).map((n) => () => scene(n)) : []), ...(o.what.includes('revo') ? wanted(SCANS).map((n) => () => project(n)) : [])]
for (const make of list) {
  const { id, raw, hand, truth } = make()
  const row = { id, parts: [] }
  run.scans.push(row)
  if (o.handed) o.arms = ['raw']
  for (const arm of o.arms) {
    const r = await part(id, arm, arm === 'hand' ? hand : raw, truth, tmp).catch((err) => ({ arm, error: err.message }))
    row.parts.push(r)
    fs.writeFileSync(out, JSON.stringify(run, null, 2) + '\n')
    console.log(`${id} ${arm.padEnd(4)}  cover ${pc(r.cover?.[0])} ${pc(r.cover?.[1])}  fit ${pc(r.fit?.[0])} ${pc(r.fit?.[1])}  ${r.status ?? ''} ${r.within ?? '–'} % T ${r.T ?? '–'}  ${r.seconds ?? '–'} s${r.whole ? `  whole: ${r.whole.why}` : ''}${r.handed ? `  handed: cover ${r.handed.cover.map(pc).join(' ')} fit ${r.handed.fit.map(pc).join(' ')}` : ''}${r.waited ? `  waited: ${r.whole?.unsure.join('; ')}` : ''}${r.error ? `  ${r.error}` : ''}`)
  }
}
console.log(`Written: ${out}`)
