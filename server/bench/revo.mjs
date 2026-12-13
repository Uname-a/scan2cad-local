// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The cleanup's bench on real scans (CLEANUP.md K46): the Revo Scan 6 projects
// copied into testdata/revo (out of the repository), so a figure the plan gives
// on a real scan can be made again and a change read against the last run.
//
//   node bench/revo.mjs mesh [--port 8470] [--token <api token>] [--preset standard]
//                            [--quality quick,fine] [--method closed,open] [--label <name>] [--no-normals] [scan ...]
//   node bench/revo.mjs align [--label <name>] [--seed 1] [merge ...]
//   node bench/revo.mjs oneclick [--label <name>] [--preset standard] [merge ...]
//   node bench/revo.mjs --compare <results.json> <results.json> ...
//
// mesh: through a running app, as the page works. Each scan is a cleanup job
// cleaned with the preset, then meshed each way asked; the mesh and the cleaned
// cloud are fetched and the mesh measured against the cloud (bench/cloudmesh.js):
// the share of points within ±0.1 mm, the median, the 95th percentile, the
// share of the mesh over 1 mm from any point, with the triangles, faults, the
// area drawn across and the time. A scan is named by the first characters of
// its folder (12a751e2) or a part of its name (Merge_05); with none, the six
// of K15 and Merge_05.
//
// align: in this process, no app. Each merge's sources (the .revox's
// merge_depends), each project's marker list beside its scan, aligned by the
// app's alignment by shape (its markers asked only where the shape leaves a
// scan open, K70); each scan placed, then
// fitted closely onto Revo Scan's merged cloud from there: how far that moved
// it, and how much of it lies on the merge. The merge lies in the first
// source's frame, so the first scan reads near 0 whichever scan is held
// still; the others' figures are the alignment's error. That fit slides where
// the shape lets it (a sheet's faces, a cup turned about its axis), so each scan
// is also set against its true place (K70): Revo's merge holds each source's
// points, so each is fitted onto it from where it stands (the first), from
// scratch by shape and from where its markers put it, the fit laying most of it
// within a spacing of the merge kept; found once, in
// testdata/bench-results/revo-truth.json, so later runs are read against the same.
//
// oneclick (K76): the same sources as one cleanup job, as the inbox or the
// scanner's bridge makes it (each project's marker list beside its scan),
// cleaned unattended with the preset: aligned, merged, tidied, checked. Judged
// as align is, with what was left out, the part kept and what it was unsure of.
//
// Results go to testdata/bench-results/revo-<when>-<what>-<label>.json. Run it
// on a quiet machine: one scan at a time, each heavy (a minute or two a mesh).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudToMesh } from './cloudmesh.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// The scans: SCAN2CAD_REVO, else this checkout's testdata/revo, else the main checkout's (a worktree has none).
const REVO = [process.env.SCAN2CAD_REVO, path.resolve(HERE, '../../testdata/revo'), path.resolve(HERE, '../../../../../testdata/revo')].find((d) => d && fs.existsSync(d)) ?? path.resolve(HERE, '../../testdata/revo')
const RESULTS = path.resolve(HERE, '../../testdata/bench-results')
/** The scans K15 measured (not seen all round, cleaned with Standard) and a merge seen all round. */
const SCANS = ['fc8168ec', '63920be9', '823b16bf', '476792f2', 'e529f51d', '12a751e2', 'Merge_05']
const DONE = new Set(['done', 'failed', 'cancelled'])
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function args(argv) {
  const o = { what: null, port: 8470, token: process.env.SCANLOCAL_API_TOKEN ?? null, preset: 'standard', quality: ['quick'], method: ['closed'], label: null, seed: 1, timeout: 20, names: [], compare: null, normals: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--compare') {
      o.compare = argv.slice(i + 1)
      break
    }
    if (a === '--no-normals') {
      o.normals = false
      continue
    }
    if (a.startsWith('--')) {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      if (a === '--quality' || a === '--method') o[a.slice(2)] = v.split(',')
      else if (a === '--port' || a === '--timeout' || a === '--seed') o[a.slice(2)] = Number(v)
      else if (['--token', '--preset', '--label'].includes(a)) o[a.slice(2)] = v
      else throw new Error(`Not known: ${a}`)
    } else if (!o.what) o.what = a
    else o.names.push(a)
  }
  return o
}

/** The project folder named by id: its folder's name starts with it, or holds it (Merge_05 in 16fa2252-Merge_05_). */
function project(id) {
  const all = fs.readdirSync(REVO)
  const d = all.find((x) => x.startsWith(id)) ?? all.find((x) => x.includes(id))
  if (!d) throw new Error(`No project in testdata/revo is named by ${id}.`)
  return path.join(REVO, d)
}

/** A project's cloud: its last fused cloud, or a merge's own. */
function cloudOf(dir) {
  const pc = path.join(dir, 'pointclouds')
  const files = fs.existsSync(pc) ? fs.readdirSync(pc) : []
  const f = files.filter((x) => x.startsWith('Fused')).at(-1) ?? files.find((x) => x === 'pc_merge.ply')
  if (!f) throw new Error(`${path.basename(dir)} has no cloud.`)
  return path.join(pc, f)
}

function client(port, token) {
  const base = `http://127.0.0.1:${port}`
  const call = async (p, opt = {}) => {
    const r = await fetch(base + p, { ...opt, headers: { ...(token ? { 'x-scan2cad-token': token } : {}), ...(opt.json ? { 'content-type': 'application/json' } : {}), ...(opt.headers ?? {}) }, body: opt.json ? JSON.stringify(opt.json) : opt.body })
    if (r.status === 401 || r.status === 403) throw new Error('The app refused the request: pass its API token with --token (or SCANLOCAL_API_TOKEN).')
    const ct = r.headers.get('content-type') ?? ''
    const body = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
    if (!r.ok) throw new Error(`${opt.method ?? 'GET'} ${p}: ${r.status} ${body?.error ?? ''}`)
    return body
  }
  return {
    get: (p) => call(p),
    post: (p, json) => call(p, { method: 'POST', json: json ?? {} }),
    put: (p, buf) => call(p, { method: 'PUT', body: buf, headers: { 'content-type': 'application/octet-stream' } }),
  }
}

/** Waits for the job's run to finish: with since (a mesh record's time, or null for none), a run that changed it. */
async function settled(api, id, since, minutes) {
  const t0 = Date.now()
  for (;;) {
    await wait(3000)
    const job = (await api.get(`/api/jobs/${id}`)).job
    if (!DONE.has(job.status)) continue
    const c = await api.get(`/api/jobs/${id}/clean`)
    if (since === undefined || job.status !== 'done' || (c.mesh?.current?.at ?? null) !== since) return { job, clean: c }
    if (Date.now() - t0 > minutes * 60000) throw new Error(`Still not finished after ${minutes} min.`)
  }
}

async function meshBench(o) {
  const api = client(o.port, o.token)
  const eng = await api.post('/api/engine/start', { consent: true }).catch((e) => ({ ok: false, error: e.message }))
  if (eng.ok === false) throw new Error(`The engine did not start: ${eng.error}`)
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'revo-bench-'))
  const run = { what: 'mesh', label: o.label, started: new Date().toISOString(), preset: o.preset, normals: o.normals, scans: [] }
  const file = resultFile('mesh', o.label)
  try {
    for (const id of o.names.length ? o.names : SCANS) {
      const src = cloudOf(project(id))
      const rec = { scan: id, source: path.relative(REVO, src), meshes: [] }
      run.scans.push(rec)
      console.log(`${id}: ${rec.source}`)
      try {
        const t0 = Date.now()
        const j = await api.post('/api/jobs', { purpose: 'clean', name: `Revo bench · ${id}`, cleanPreset: o.preset })
        const jid = j.id ?? j.job?.id
        rec.job = jid
        // --no-normals: the scan as an export without them would come (CLEANUP.md K50).
        await api.put(`/api/jobs/${jid}/files/${encodeURIComponent(`${id}.ply`)}`, o.normals ? fs.readFileSync(src) : withoutNormals(fs.readFileSync(src)))
        await api.post(`/api/jobs/${jid}/start`)
        let s = await settled(api, jid, undefined, o.timeout)
        rec.cleaned = { seconds: Math.round((Date.now() - t0) / 1000), points: s.clean.scans.reduce((n, x) => n + x.count, 0), kept: s.clean.current?.count ?? null, steps: s.clean.steps.filter((x) => x.enabled).map((x) => x.op) }
        if (s.job.status !== 'done') throw new Error(`The cleanup ${s.job.status}: ${s.job.error ?? ''}`)
        const cloudName = (s.job.outputs ?? []).find((f) => /_clean\.ply$/i.test(f.name ?? f))
        const cloud = path.join(work, `${id}-cloud.ply`)
        fs.writeFileSync(cloud, await api.get(`/api/jobs/${jid}/out/${encodeURIComponent(cloudName.name ?? cloudName)}`))
        for (const quality of o.quality) {
          for (const method of o.method) {
            const m = { quality, method }
            rec.meshes.push(m)
            try {
              const cur = s.clean.mesh
              const t1 = Date.now()
              if (!(cur?.wanted && cur.method === method && cur.quality === quality && cur.current)) {
                await api.post(`/api/jobs/${jid}/clean/mesh`, { method, quality, wanted: true })
                s = await settled(api, jid, cur?.current?.at ?? null, o.timeout)
                m.seconds = Math.round((Date.now() - t1) / 1000)
              } else m.seconds = null
              const c = s.clean.mesh?.current
              if (!c) throw new Error(`No mesh made${s.job.error ? `: ${s.job.error}` : ''}.`)
              Object.assign(m, { how: c.how, closed: c.closed, open: c.open, faults: c.doctor?.faults ?? null, drawnAcross: c.drawnAcross ?? null })
              const stl = c.files.find((f) => /\.stl$/i.test(f))
              const mesh = path.join(work, `${id}-${quality}-${method}.stl`)
              fs.writeFileSync(mesh, await api.get(`/api/jobs/${jid}/out/${encodeURIComponent(stl)}`))
              Object.assign(m, cloudToMesh(cloud, mesh))
              fs.rmSync(mesh, { force: true })
              console.log(`  ${quality} ${method}: ${m.triangles} triangles, ${m.cloud.within01} % within ±0.1 mm, median ${m.cloud.median} mm, ${m.overOneMm} % of the mesh over 1 mm, faults ${m.faults}, ${m.seconds === null ? `made with the cleanup, ${rec.cleaned.seconds} s in all` : `${m.seconds} s`}`)
            } catch (err) {
              m.error = err.message
              console.log(`  ${quality} ${method}: ${err.message}`)
            }
            fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
          }
        }
        fs.rmSync(cloud, { force: true })
      } catch (err) {
        rec.error = err.message
        console.log(`  ${err.message}`)
      }
      fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  console.log(`Written: ${file}`)
}

async function alignBench(o) {
  const clean = await import('../src/cloud/clean.js')
  const R = await import('../src/cloud/register.js')
  const { alignAuto } = await import('../src/cloud/align.js')
  const { readCloud } = await import('../src/cloud/store.js')
  const { Grid } = await import('../src/cloud/grid.js')
  const sub = (c, max = 300000) => [c.positions.subarray(0, 3 * Math.min(c.count, max)), Math.min(c.count, max)]
  // The scan's own normals, as far as sub takes its points (K70: which way each faces).
  const ownN = (c, max = 300000) => ({ N: c.normals ? c.normals.subarray(0, 3 * Math.min(c.count, max)) : null })
  // How far apart two poses put a scan's points: mean and largest, on an even pick.
  const apart = (S, A, B) => {
    let mx = 0
    let sum = 0
    let n = 0
    for (let i = 0; i < S.count; i += Math.max(1, Math.floor(S.count / 20000))) {
      const p = R.applyTo(A, S.positions[3 * i], S.positions[3 * i + 1], S.positions[3 * i + 2])
      const q = R.applyTo(B, S.positions[3 * i], S.positions[3 * i + 1], S.positions[3 * i + 2])
      const e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
      mx = Math.max(mx, e)
      sum += e
      n++
    }
    return { mean: +(sum / n).toFixed(3), max: +mx.toFixed(3) }
  }
  const { alignMarkers } = await import('../src/cloud/align.js')
  const truthFile = path.join(RESULTS, 'revo-truth.json')
  const truths = fs.existsSync(truthFile) ? JSON.parse(fs.readFileSync(truthFile, 'utf8')) : {}
  /** Each source's true place in the merge's frame (the first source's), found once (K70). */
  const truthOf = (md, deps, M, pm, grid, sp) => {
    if (truths[md]) return truths[md]
    const tdir = fs.mkdtempSync(path.join(os.tmpdir(), 'revo-truth-'))
    try {
      const input = path.join(tdir, 'input')
      fs.mkdirSync(input, { recursive: true })
      const files = deps.map((d, k) => {
        const base = `${k + 1}-${path.basename(d, path.extname(d))}`
        const to = path.join(input, `${base}${path.extname(d)}`)
        fs.copyFileSync(d, to)
        const mkf = path.join(path.dirname(path.dirname(d)), 'marker_framework.mkf')
        if (fs.existsSync(mkf)) fs.copyFileSync(mkf, path.join(input, `${base}.mkf`))
        return to
      })
      const scans = clean.importScans(tdir, files)
      const state = { ...clean.readState(tdir), scans }
      clean.replay(tdir, state)
      const mk = alignMarkers(tdir, state, {}).scans
      const C = scans.map((s) => readCloud(clean.scanFile(tdir, s.k), { only: ['positions', 'normals'] }))
      const out = C.map((c, k) => {
        const [P, n] = sub(c)
        const ps = R.prepareScan(P, n, 2 * sp, { dense: 60000, ...ownN(c) })
        const starts = [{ T: R.IDENTITY, from: 'where it stands' }]
        if (k > 0) {
          const v = R.voxelFor(P, n, 8000)
          const f = R.fitSteady(R.prepareScan(P, n, v, ownN(c)), R.prepareScan(...sub(M, 600000), v, ownN(M, 600000)), { seed: 5 })
          if (f) starts.push({ T: f.T, from: 'shape' })
          if (mk[k]?.placed && mk[0]?.placed) starts.push({ T: R.compose(R.invert(mk[0].pose), mk[k].pose), from: 'its markers' })
        }
        const got = starts
          .map((x) => {
            const g = R.icp(ps.dense.P, ps.dense.n, x.T, pm.dense.P, pm.dense.N, grid, [4 * sp, 2 * sp, sp], { iters: 20, NP: ps.dense.N })
            return { T: g.T, from: x.from, ...R.measure(ps.dense.P, ps.dense.n, g.T, pm.dense.P, pm.dense.N, grid, sp, 1, ps.dense.N) }
          })
          .sort((x, y) => y.overlap - x.overlap)
        console.log(`  truth of scan ${k}: ${got.map((g) => `from ${g.from} ${Math.round(100 * g.overlap)} % within ${sp.toFixed(2)} mm`).join(', ')}: the first kept`)
        return got[0].T.map((x) => +x.toFixed(9))
      })
      truths[md] = out
      fs.writeFileSync(truthFile, JSON.stringify(truths, null, 2) + '\n')
      return out
    } finally {
      fs.rmSync(tdir, { recursive: true, force: true })
    }
  }
  const what = o.what === 'oneclick' ? 'oneclick' : 'align'
  const run = { what, label: o.label, seed: o.seed, preset: what === 'oneclick' ? o.preset : undefined, started: new Date().toISOString(), merges: [] }
  const file = resultFile(what, o.label)
  const merges = fs.readdirSync(REVO).filter((d) => /Merge_/.test(d) && (!o.names.length || o.names.some((p) => d.startsWith(p) || d.includes(p))))
  for (const md of merges) {
    const revox = fs.readdirSync(path.join(REVO, md)).find((f) => f.endsWith('.revox'))
    const deps = JSON.parse(fs.readFileSync(path.join(REVO, md, revox), 'utf8')).point_clouds[0].merge_depends.map((x) => cloudOf(project(x.path.replace(/\\/g, '/').split('/').at(-2).slice(0, 8))))
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revo-align-'))
    try {
      let scans
      let res
      let oneclick = null
      const t0 = Date.now()
      if (what === 'oneclick') {
        // One job: the sources in its input, named in their order, each project's marker list beside its scan.
        const input = path.join(dir, 'input')
        fs.mkdirSync(input, { recursive: true })
        fs.mkdirSync(path.join(dir, 'out'))
        deps.forEach((d, k) => {
          const base = `${k + 1}-${path.basename(d, path.extname(d))}`
          fs.copyFileSync(d, path.join(input, `${base}${path.extname(d)}`))
          const mkf = path.join(path.dirname(path.dirname(d)), 'marker_framework.mkf')
          if (fs.existsSync(mkf)) fs.copyFileSync(mkf, path.join(input, `${base}.mkf`))
        })
        const { runClean } = await import('../src/cloud/cleanjobs.js')
        const { BUILT_IN } = await import('../src/cloud/cleanpresets.js')
        const preset = { ...BUILT_IN.find((p) => p.id === o.preset), mesh: false }
        const lines = []
        try {
          await runClean({ dir, name: md, cleanPreset: preset }, { log: (l) => lines.push(l), stage: () => {} })
        } catch (e) {
          lines.push(`Failed: ${e.message}`)
        }
        const st = clean.readState(dir)
        scans = st.scans
        const left = new Set(st.steps.filter((x) => x.enabled && x.op === 'delete' && x.params?.selection?.kind === 'scan').map((x) => x.params.selection.scan))
        res = { scans: scans.map((x) => ({ k: x.k, placed: !left.has(x.k), fixed: false, pose: x.pose, why: left.has(x.k) ? 'left out' : null })) }
        oneclick = { played: st.preset?.played ?? false, aligned: st.preset?.aligned ?? null, partKept: st.preset?.partKept ?? null, unsure: st.preset?.unsure ?? [], kept: st.current?.count ?? null, steps: st.steps.filter((x) => x.enabled).map((x) => x.op), log: lines.filter((l) => /^(Aligned|By their marker|Unsure|Tried again|Several scans|Failed)/.test(l) || /left out$/.test(l)) }
      } else {
        // Each project's marker list beside its scan, as a Revo project comes in (K70: the markers settle what the
        // shape leaves open).
        const input = path.join(dir, 'input')
        fs.mkdirSync(input, { recursive: true })
        const files = deps.map((d, k) => {
          const base = `${k + 1}-${path.basename(d, path.extname(d))}`
          const to = path.join(input, `${base}${path.extname(d)}`)
          fs.copyFileSync(d, to)
          const mkf = path.join(path.dirname(path.dirname(d)), 'marker_framework.mkf')
          if (fs.existsSync(mkf)) fs.copyFileSync(mkf, path.join(input, `${base}.mkf`))
          return to
        })
        scans = clean.importScans(dir, files)
        const state = { ...clean.readState(dir), scans }
        clean.replay(dir, state)
        try {
          res = alignAuto(dir, state, { log: () => {}, seed: o.seed })
        } catch (e) {
          res = { error: e.message, scans: [] }
        }
      }
      const S = scans.map((s) => readCloud(clean.scanFile(dir, s.k), { only: ['positions', 'normals'] }))
      const seconds = +((Date.now() - t0) / 1000).toFixed(1)
      // Revo Scan's merged cloud, in the first source's frame: each scan put there by the app's poses, then fitted.
      const [ms] = clean.importScans(path.join(dir, 'merge'), [path.join(REVO, md, 'pointclouds/pc_merge.ply')])
      const M = readCloud(clean.scanFile(path.join(dir, 'merge'), 0), { only: ['positions', 'normals'] })
      const sp = Math.max(ms.spacing, ...scans.map((s) => s.spacing))
      const pm = R.prepareScan(...sub(M, 600000), 2 * sp, { dense: 300000, ...ownN(M, 600000) })
      const grid = new Grid(pm.dense.P, pm.dense.n, 4 * sp)
      const p0 = res.scans.find((x) => x.k === 0)
      const pose0 = p0 && (p0.placed ? p0.pose : p0.doubt?.pose)
      const truth = truthOf(md, deps, M, pm, grid, sp)
      const judged = res.scans.map((s) => {
        const out = { k: s.k, source: path.relative(REVO, deps[s.k]), placed: s.placed, fixed: s.fixed ?? false, overlap: s.overlap ?? null, rms: s.rms ?? null, why: s.why ?? null, byMarkers: s.byMarkers ?? 0 }
        if (s.doubt) out.offered = { overlap: s.doubt.overlap, rms: s.doubt.rms }
        const pose = s.placed ? s.pose : s.doubt?.pose
        if (!pose || !pose0) return out
        const rel = R.compose(R.invert(pose0), pose)
        const ps = R.prepareScan(...sub(S[s.k]), 2 * sp, { dense: 60000, ...ownN(S[s.k]) })
        const before = R.measure(ps.dense.P, ps.dense.n, rel, pm.dense.P, pm.dense.N, grid, 2 * sp)
        // Each point matched with one facing its way: a thin wall's two faces both in the merge, the scan is not fitted
        // onto the wrong one (K70).
        const f = R.icp(ps.dense.P, ps.dense.n, rel, pm.dense.P, pm.dense.N, grid, [8 * sp, 4 * sp, 2 * sp, sp], { iters: 20, NP: ps.dense.N })
        const after = R.measure(ps.dense.P, ps.dense.n, f.T, pm.dense.P, pm.dense.N, grid, 2 * sp)
        out.onMerge = { before: +before.overlap.toFixed(3), after: +after.overlap.toFixed(3), rms: +after.rms.toFixed(3), moved: apart(S[s.k], rel, f.T) }
        // From its true place (K70), the first scan's error taken out as the merge's frame is the first's.
        const t = R.compose(R.invert(truth[0]), truth[s.k])
        out.fromTruth = { ...apart(S[s.k], t, rel), turn: +R.turnOf(R.compose(R.invert(t), rel)).toFixed(3) }
        return out
      })
      const rec = { merge: md, points: S.map((c) => c.count), spacing: res.spacing ?? null, seconds, error: res.error ?? null, scans: judged, ...(oneclick ? { oneclick } : {}) }
      run.merges.push(rec)
      console.log(`${md}: ${seconds} s${rec.error ? `, ${rec.error}` : ''}`)
      if (oneclick) {
        console.log(`  ${oneclick.played ? 'played' : 'not played'}, ${oneclick.aligned ? `${oneclick.aligned.placed} of ${scans.length} placed (${oneclick.aligned.byMarkers} by markers)` : 'not aligned'}, the part ${oneclick.partKept === null ? '–' : (100 * oneclick.partKept).toFixed(2) + ' %'} kept, steps ${oneclick.steps.join(' ')}`)
        for (const l of oneclick.log) console.log(`  | ${l}`)
      }
      for (const s of judged) console.log(`  scan ${s.k}: ${s.fixed ? 'held still' : s.placed ? `placed${s.byMarkers ? ` by ${s.byMarkers} markers` : ''}` : s.offered ? `offered (${s.why})` : `not placed (${s.why})`}${s.onMerge ? `, ${s.onMerge.moved.mean} mm from Revo's merge (${s.onMerge.moved.max} at worst), ${Math.round(100 * s.onMerge.after)} % on it; ${s.fromTruth.mean} mm from its true place (${s.fromTruth.max} at worst), turned ${s.fromTruth.turn}°` : ''}`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
  }
  console.log(`Written: ${file}`)
}

/** A binary PLY point cloud (its vertices only) with its nx, ny and nz taken out, every other property kept. */
function withoutNormals(buf) {
  const end = buf.indexOf('end_header')
  const dataAt = buf.indexOf(10, end) + 1
  const lines = buf.subarray(0, end).toString('latin1').split(/\r?\n/)
  if (!lines.some((l) => /^format binary_little_endian/.test(l))) throw new Error('Not a little-endian binary PLY')
  const els = lines.filter((l) => l.startsWith('element '))
  if (els.length !== 1 || !els[0].startsWith('element vertex ')) throw new Error('Not a point cloud alone')
  const n = Number(els[0].split(/\s+/)[2])
  const SIZE = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 }
  const props = lines.filter((l) => l.startsWith('property ')).map((l) => {
    const [, type, name] = l.trim().split(/\s+/)
    if (!SIZE[type]) throw new Error(`A property ${l}: not read`)
    return { type, name, size: SIZE[type], line: l }
  })
  const row = props.reduce((a, p) => a + p.size, 0)
  const keep = []
  let off = 0
  for (const p of props) {
    if (!['nx', 'ny', 'nz'].includes(p.name)) keep.push({ off, size: p.size })
    off += p.size
  }
  const out = Buffer.alloc(n * keep.reduce((a, k) => a + k.size, 0))
  let w = 0
  for (let i = 0; i < n; i++) for (const k of keep) {
    buf.copy(out, w, dataAt + i * row + k.off, dataAt + i * row + k.off + k.size)
    w += k.size
  }
  const head = `${lines.filter((l) => l.trim() && !(l.startsWith('property ') && /\s(nx|ny|nz)$/.test(l.trim()))).join('\n')}\nend_header\n`
  return Buffer.concat([Buffer.from(head, 'latin1'), out])
}

function resultFile(what, label) {
  fs.mkdirSync(RESULTS, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)
  return path.join(RESULTS, `revo-${stamp}-${what}${label ? `-${label.replace(/[^\w.-]+/g, '_')}` : ''}.json`)
}

/** Runs side by side: one line a scan and way (mesh), or a scan of a merge (align), one column a run. */
function compare(files) {
  const runs = files.map((f) => ({ name: path.basename(f, '.json'), ...JSON.parse(fs.readFileSync(f, 'utf8')) }))
  const what = runs[0].what
  if (runs.some((r) => r.what !== what)) throw new Error('Compare mesh runs with mesh runs, align with align.')
  const rows = new Map()
  const put = (key, i, text) => {
    if (!rows.has(key)) rows.set(key, Array(runs.length).fill('—'))
    rows.get(key)[i] = text
  }
  runs.forEach((r, i) => {
    if (what === 'mesh') {
      for (const s of r.scans) for (const m of s.meshes ?? []) put(`${s.scan} ${m.quality} ${m.method}`, i, m.error ? 'failed' : `${m.cloud.within01} % · ${m.cloud.median} mm · ${m.overOneMm} % over 1 mm · ${m.faults ?? '?'} faults · ${m.seconds ?? '–'} s`)
    } else {
      for (const g of r.merges) for (const s of g.scans) put(`${g.merge} scan ${s.k}`, i, s.fixed ? 'held' : s.onMerge ? `${s.placed ? 'placed' : 'offered'} · ${s.onMerge.moved.mean} mm · ${Math.round(100 * s.onMerge.after)} %` : `not placed (${s.why})`)
    }
  })
  const width = Math.max(...[...rows.keys()].map((k) => k.length))
  console.log(['', ...runs.map((r) => r.name)].join(' | '))
  for (const [k, v] of rows) console.log([k.padEnd(width), ...v].join(' | '))
}

const o = args(process.argv.slice(2))
if (o.compare) compare(o.compare)
else {
  if (!fs.existsSync(REVO)) {
    console.error(`No Revo scans: ${REVO} is not there. It holds copies of Revo Scan 6 projects, kept out of the repository.`)
    process.exit(2)
  }
  if (o.what === 'mesh') await meshBench(o)
  else if (o.what === 'align' || o.what === 'oneclick') await alignBench(o)
  else {
    console.error('Say what to run: mesh, align or oneclick (or --compare). See the top of bench/revo.mjs.')
    process.exit(2)
  }
}
