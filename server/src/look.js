// SPDX-License-Identifier: AGPL-3.0-only
// A scan looked at before anything runs: dropped on the window, it is read
// here as its file has it — no engine, no AI model, nothing spent — and
// shown in the 3D view with its size and counts. The person sets what they
// want (what it is for, its units, a tolerance, a box to keep, what to leave
// out, hints), then starts the run with one button.
//
// What the page is given: the facts (look.json) and a light shape to draw
// (look.bin: float32 x y z, three corners a triangle for a mesh, a point each
// for a cloud), in the file's own coordinates less an origin. A mesh over
// MAX_LOOK_TRIANGLES is thinned by vertex clustering: every vertex in a small
// cube moved to their middle, the triangles that fold flat left out. It keeps
// the outline and closes no hole. It is for looking at: the run reads the
// file itself.
//
// The tools placed on it (hints.js, prepare.js, marks.js) keep what they are
// given in the file's coordinates already, so a provisional frame — the file
// as it lies, its units turned to millimetres — is all they need (lookFrame).

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { ENGINE_UNREAD } from './cloud/meshread.js'
import { referenceOf } from './inspect.js'
import { classifyInputs, ext } from './meshprep.js'
import { piecesOf } from './pieces.js'
import { readPointCloud } from './pointcloud.js'
import { isPointsList } from './points.js'
import { scanPoints, scanTriangles } from './scanfile.js'
import { MM_PER, UNITS, chooseUnits, unitsHint } from './units.js'

export const LOOK_FACTS = 'look.json'
export const LOOK_SHAPE = 'look.bin'
/** The most triangles and points the page is given to draw. */
export const MAX_LOOK_TRIANGLES = 400_000
export const MAX_LOOK_POINTS = 400_000
/** A scan file past this is not read for a look (bytes): it is said, and the run reads it as ever. */
export const MAX_LOOK_BYTES = 1500 * 1024 * 1024
/** A scan this many times its own size from the origin loses its digits in the view's 32-bit floats: drawn from its corner, the tools left off. */
const FAR = 2000

const isFile = (f) => {
  try {
    return fs.statSync(f).isFile()
  } catch {
    return false
  }
}

/**
 * The scans of a job not yet run, as the run will choose them (pipeline.js ingest): { scans, kind: 'mesh' | 'cloud' |
 * 'step' | null, reference (the CAD part's name, a scan checked against it), pieces (a part in pieces) }.
 */
export function lookScans(inputDir, job = {}) {
  let dropped = []
  try {
    dropped = fs.readdirSync(inputDir).filter((f) => !f.startsWith('.')).map((f) => path.join(inputDir, f)).filter(isFile)
  } catch {
    /* no folder: no scans */
  }
  const files = dropped.filter((f) => !isPointsList(f))
  const ref = job.inspect === false ? null : referenceOf(files, (f) => fs.statSync(f).size)
  const picked = classifyInputs(ref ? ref.rest : files)
  const reference = ref ? path.basename(ref.reference) : null
  if (picked.mesh) {
    if (/^(step|stp)$/.test(ext(picked.mesh))) return { scans: [picked.mesh], kind: 'step', reference, pieces: false }
    const pieces = job.pieces && picked.meshes.length > 1 ? piecesOf(picked.meshes) : []
    return pieces.length > 1 ? { scans: pieces, kind: 'mesh', reference, pieces: true } : { scans: [picked.mesh], kind: 'mesh', reference, pieces: false }
  }
  if (picked.cloud) return { scans: [picked.cloud], kind: 'cloud', reference, pieces: false }
  return { scans: [], kind: null, reference, pieces: false }
}

/** What a look was read from: the scans' names, sizes and times, and whether they are pieces. Read again when it changes. */
export function lookKey(found) {
  return JSON.stringify([found.pieces, found.kind, ...found.scans.map((f) => {
    const st = fs.statSync(f)
    return [path.basename(f), st.size, Math.round(st.mtimeMs)]
  })])
}

const triangleArea = (P, a, b, c) => {
  const ux = P[3 * b] - P[3 * a]
  const uy = P[3 * b + 1] - P[3 * a + 1]
  const uz = P[3 * b + 2] - P[3 * a + 2]
  const vx = P[3 * c] - P[3 * a]
  const vy = P[3 * c + 1] - P[3 * a + 1]
  const vz = P[3 * c + 2] - P[3 * a + 2]
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
}

/** The box round points (x y z in turn), those that are numbers: { min, max }, or null for none. */
export function boundsOf(P, n = Math.floor(P.length / 3)) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let any = false
  for (let i = 0; i < n; i++) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    any = true
    if (x < min[0]) min[0] = x
    if (y < min[1]) min[1] = y
    if (z < min[2]) min[2] = z
    if (x > max[0]) max[0] = x
    if (y > max[1]) max[1] = y
    if (z > max[2]) max[2] = z
  }
  return any ? { min, max } : null
}

/** One clustering of a mesh at a cell size: the corners of the triangles that keep three corners apart, less origin. */
function clustered(P, T, bounds, cell, origin) {
  const nV = P.length / 3
  const nx = Math.floor((bounds.max[0] - bounds.min[0]) / cell) + 1
  const ny = Math.floor((bounds.max[1] - bounds.min[1]) / cell) + 1
  const ids = new Map()
  const of = new Int32Array(nV).fill(-1)
  let sums = new Float64Array(3 * 4096)
  let counts = new Uint32Array(4096)
  let n = 0
  for (let v = 0; v < nV; v++) {
    const x = P[3 * v]
    const y = P[3 * v + 1]
    const z = P[3 * v + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    const key = Math.floor((x - bounds.min[0]) / cell) + nx * (Math.floor((y - bounds.min[1]) / cell) + ny * Math.floor((z - bounds.min[2]) / cell))
    let id = ids.get(key)
    if (id === undefined) {
      id = n++
      ids.set(key, id)
      if (3 * n > sums.length) {
        const s = new Float64Array(2 * sums.length)
        s.set(sums)
        sums = s
        const c = new Uint32Array(2 * counts.length)
        c.set(counts)
        counts = c
      }
    }
    of[v] = id
    sums[3 * id] += x
    sums[3 * id + 1] += y
    sums[3 * id + 2] += z
    counts[id]++
  }
  let out = new Float32Array(9 * 65536)
  let kept = 0
  for (let t = 0; t + 2 < T.length; t += 3) {
    const a = of[T[t]]
    const b = of[T[t + 1]]
    const c = of[T[t + 2]]
    if (a === undefined || b === undefined || c === undefined || a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) continue
    if (9 * (kept + 1) > out.length) {
      const o = new Float32Array(2 * out.length)
      o.set(out)
      out = o
    }
    for (const [k, id] of [[0, a], [1, b], [2, c]]) for (let j = 0; j < 3; j++) out[9 * kept + 3 * k + j] = sums[3 * id + j] / counts[id] - origin[j]
    kept++
  }
  return out.subarray(0, 9 * kept)
}

/**
 * A mesh as triangles to draw, at most about max of them: { soup (float32, three corners a triangle, less origin),
 * triangles (how many the mesh has), thinned }. P: its vertices; T: three vertex numbers a triangle.
 */
export function thinMesh(P, T, { max = MAX_LOOK_TRIANGLES, bounds = boundsOf(P), origin = [0, 0, 0] } = {}) {
  const nV = P.length / 3
  const nT = Math.floor(T.length / 3)
  if (!bounds || !nT) return { soup: new Float32Array(0), triangles: nT, thinned: false }
  if (nT <= max) {
    const soup = new Float32Array(9 * nT)
    let kept = 0
    for (let t = 0; t < nT; t++) {
      const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]]
      // A corner the file does not have, or not a number: a triangle not drawn.
      if (!(a < nV && b < nV && c < nV)) continue
      let ok = true
      for (const [k, v] of [[0, a], [1, b], [2, c]]) {
        for (let j = 0; j < 3; j++) {
          const x = P[3 * v + j]
          if (!Number.isFinite(x)) ok = false
          soup[9 * kept + 3 * k + j] = x - origin[j]
        }
      }
      if (ok) kept++
    }
    return { soup: soup.subarray(0, 9 * kept), triangles: nT, thinned: false }
  }
  // A cell that leaves about max triangles: a surface of area A clustered at cell c keeps some 2·A/c² of them.
  let area = 0
  for (let t = 0; t < nT; t++) {
    const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]]
    if (!(a < nV && b < nV && c < nV)) continue
    const s = triangleArea(P, a, b, c)
    if (Number.isFinite(s)) area += s
  }
  const size = Math.hypot(...bounds.max.map((v, i) => v - bounds.min[i]))
  let cell = Math.max(Math.sqrt((2 * area) / max), size / 2000) || size / 500
  let soup = clustered(P, T, bounds, cell, origin)
  // Thin walls and doubled skins keep more than a single surface would: once more, coarser.
  for (let tries = 0; tries < 3 && soup.length / 9 > 1.5 * max; tries++) {
    cell *= Math.sqrt(soup.length / 9 / max) * 1.05
    soup = clustered(P, T, bounds, cell, origin)
  }
  return { soup, triangles: nT, thinned: true }
}

/** Points to draw, at most about max of them, evenly taken: float32 x y z less origin. */
export function thinPoints(P, n, { max = MAX_LOOK_POINTS, origin = [0, 0, 0] } = {}) {
  const step = Math.max(1, Math.ceil(n / max))
  const out = new Float32Array(3 * Math.ceil(n / step))
  let kept = 0
  for (let i = 0; i < n; i += step) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    out[3 * kept] = x - origin[0]
    out[3 * kept + 1] = y - origin[1]
    out[3 * kept + 2] = z - origin[2]
    kept++
  }
  return out.subarray(0, 3 * kept)
}

const round = (v, d = 4) => v.map((x) => Number(x.toFixed(d)))

/**
 * Read a job's scans for a look and keep what the page draws (dir/look.bin) with its facts (dir/look.json). Seconds
 * on a large scan: run in a worker (scanwork.js lookApart). Returns the facts:
 * { v, key, kind, file, files, reference, pieces, triangles, points, bounds (the file's units), origin, shown: { kind:
 *   'mesh' | 'points', count, thinned } | null, why (no shape: said), unitsAuto, unitsFixed, far, unread }, and doubt,
 * what a file that was read all the same has against it (las.js), where there is any.
 */
export function readLook({ dir, inputDir, job = {} }) {
  const found = lookScans(inputDir, job)
  const facts = { v: 1, key: lookKey(found), kind: found.kind, file: found.scans[0] ? path.basename(found.scans[0]) : null, files: found.scans.map((f) => path.basename(f)), reference: found.reference, pieces: found.pieces, triangles: null, points: null, bounds: null, origin: [0, 0, 0], shown: null, why: null, unitsAuto: null, unitsFixed: false, far: false, unread: found.scans[0] ? ENGINE_UNREAD.has(ext(found.scans[0])) : false }
  const keep = (shape) => {
    if (shape) writeFileAtomic(path.join(dir, LOOK_SHAPE), Buffer.from(shape.buffer, shape.byteOffset, shape.byteLength))
    else fs.rmSync(path.join(dir, LOOK_SHAPE), { force: true })
    writeFileAtomic(path.join(dir, LOOK_FACTS), JSON.stringify(facts))
    return facts
  }
  if (!found.scans.length) {
    facts.why = 'none'
    return keep(null)
  }
  // The units the run will read the file in when none are chosen, and whether a choice is taken at all (units.js).
  facts.unitsAuto = chooseUnits(found.scans[0], null)
  facts.unitsFixed = chooseUnits(found.scans[0], 'mm').from !== 'as chosen'
  if (found.kind === 'step') {
    facts.why = 'step'
    return keep(null)
  }
  if (found.scans.some((f) => fs.statSync(f).size > MAX_LOOK_BYTES)) {
    facts.why = 'large'
    return keep(null)
  }
  const read = []
  try {
    for (const file of found.scans) {
      if (found.kind === 'mesh') {
        const m = scanTriangles(file)
        if (m?.triangles?.length) read.push({ P: m.positions, T: m.triangles, n: m.positions.length / 3 })
        else {
          // A mesh whose faces are not read here: its vertices, as points.
          const P = scanPoints(file, Infinity)
          read.push({ P, T: null, n: Math.floor(P.length / 3) })
        }
      } else {
        const c = readPointCloud(file)
        read.push({ P: c.positions, T: null, n: c.count })
        if (c.doubt) facts.doubt = facts.doubt ? `${facts.doubt} ${c.doubt}` : c.doubt
      }
    }
  } catch (err) {
    facts.why = 'unread'
    facts.error = String(err.message ?? err).slice(0, 300)
    return keep(null)
  }
  let bounds = null
  for (const r of read) {
    const b = boundsOf(r.P, r.n)
    if (!b) continue
    bounds = bounds ? { min: bounds.min.map((v, i) => Math.min(v, b.min[i])), max: bounds.max.map((v, i) => Math.max(v, b.max[i])) } : b
  }
  if (!bounds) {
    facts.why = 'unread'
    facts.error = 'No point of the scan is a number.'
    return keep(null)
  }
  const size = Math.hypot(...bounds.max.map((v, i) => v - bounds.min[i]))
  facts.bounds = { min: round(bounds.min, 6), max: round(bounds.max, 6) }
  facts.far = Math.max(...bounds.min.map(Math.abs), ...bounds.max.map(Math.abs)) > FAR * Math.max(size, 1e-9)
  if (facts.far) facts.origin = [...bounds.min]
  const meshes = read.filter((r) => r.T)
  facts.triangles = meshes.length ? meshes.reduce((s, r) => s + Math.floor(r.T.length / 3), 0) : null
  facts.points = read.reduce((s, r) => s + r.n, 0)
  let shape
  if (meshes.length === read.length) {
    // Each piece its share of the triangles drawn, by its own count.
    const parts = meshes.map((r) => thinMesh(r.P, r.T, { max: Math.max(2000, Math.round((MAX_LOOK_TRIANGLES * Math.floor(r.T.length / 3)) / Math.max(1, facts.triangles))), origin: facts.origin }))
    shape = new Float32Array(parts.reduce((s, p) => s + p.soup.length, 0))
    let at = 0
    for (const p of parts) {
      shape.set(p.soup, at)
      at += p.soup.length
    }
    facts.shown = { kind: 'mesh', count: shape.length / 9, thinned: parts.some((p) => p.thinned) }
  } else {
    const parts = read.map((r) => thinPoints(r.P, r.n, { max: Math.max(2000, Math.round((MAX_LOOK_POINTS * r.n) / Math.max(1, facts.points))), origin: facts.origin }))
    shape = new Float32Array(parts.reduce((s, p) => s + p.length, 0))
    let at = 0
    for (const p of parts) {
      shape.set(p, at)
      at += p.length
    }
    facts.shown = { kind: 'points', count: shape.length / 3, thinned: shape.length / 3 < facts.points }
  }
  if (!facts.shown.count) {
    facts.shown = null
    facts.why = 'unread'
    facts.error = 'Nothing of the scan could be drawn.'
    return keep(null)
  }
  return keep(shape)
}

/** The facts kept for a job's scans as they are now, or null: not read yet, or the files have changed since. */
export function keptLook(dir, inputDir, job = {}) {
  let facts
  try {
    facts = JSON.parse(fs.readFileSync(path.join(dir, LOOK_FACTS), 'utf8'))
  } catch {
    return null
  }
  if (facts?.v !== 1) return null
  try {
    if (facts.key !== lookKey(lookScans(inputDir, job))) return null
  } catch {
    return null
  }
  if (facts.shown && !fs.existsSync(path.join(dir, LOOK_SHAPE))) return null
  return facts
}

/** A look's files put away: the run has its own points to show from here on. */
export function dropLook(dir) {
  for (const f of [LOOK_FACTS, LOOK_SHAPE]) fs.rmSync(path.join(dir, f), { force: true })
}

/** The units a looked-at scan is read in, as the run will choose them: the person's, unless the file fixes its own. */
export function lookUnits(facts, chosen) {
  if (!facts?.unitsAuto) return { units: 'mm', from: 'assumed' }
  if (!facts.unitsFixed && UNITS.includes(chosen)) return { units: chosen, from: 'as chosen' }
  return facts.unitsAuto
}

/**
 * Whether the tools that mark the scan (hints, the box, the brush) can be used before a run, and why not: they keep
 * what they are given in the file's coordinates, which must be the ones the run will open.
 * cleanedFirst: the scan is cleaned into a copy in millimetres before it is modelled (pipeline.js cleanfirst).
 */
export function lookTools(facts, { cleanedFirst = false, units = 'mm', purpose = null } = {}) {
  const off = (why) => ({ mark: false, brush: false, why })
  if (!facts?.shown) return off('none')
  if (purpose === 'clean') return off('clean')
  if (facts.pieces) return off('pieces')
  if (facts.far) return off('far')
  if (cleanedFirst && units !== 'mm') return off('cleaned')
  // A glTF, GLB or FBX is written as a PLY for the engine first: the brush's marks are bound to the file the run opens.
  return { mark: true, brush: !facts.unread, why: null }
}

/** The frame a scan not yet run is looked at in: as its file has it, its units in millimetres (hints.js frameOf). */
export function lookFrame(units = 'mm') {
  return { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: MM_PER[units] ?? 1 }
}

/** What the page shows of a look: the facts with the units they are read in, the size in millimetres, and the tools. */
export function lookView(facts, job = {}, { cleanedFirst = false } = {}) {
  const units = lookUnits(facts, job.units)
  const mmPer = MM_PER[units.units] ?? 1
  const sizeFile = facts.bounds ? facts.bounds.max.map((v, i) => v - facts.bounds.min[i]) : null
  const sizeMm = sizeFile ? sizeFile.map((v) => Number((v * mmPer).toFixed(2))) : null
  return {
    kind: facts.kind,
    file: facts.file,
    files: facts.files,
    reference: facts.reference,
    pieces: facts.pieces,
    triangles: facts.triangles,
    points: facts.points,
    shown: facts.shown,
    why: facts.why,
    error: facts.error ?? null,
    doubt: facts.doubt ?? null,
    origin: facts.origin,
    units: units.units,
    unitsFrom: units.from,
    unitsFixed: facts.unitsFixed,
    mmPerUnit: mmPer,
    sizeMm,
    // So small it may be in inches, where the units were only assumed (units.js): said, never changed by itself.
    unitsHint: sizeMm ? unitsHint(sizeMm, units) : null,
    tools: lookTools(facts, { cleanedFirst, units: units.units, purpose: job.purpose ?? null }),
    key: facts.key,
  }
}
