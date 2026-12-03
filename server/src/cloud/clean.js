// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A "Clean the scan" job (CLEANUP.md K1): the scans it holds, the list of
// steps made on them, and the cloud those steps leave. The files dropped are
// never changed. Each scan is read once into clean/scan-<k>.s2cc, in mm, every
// point kept; the steps are a list in clean/clean.json, each an operation
// (ops.js), its numbers, who made it, on or off; and the result,
// clean/result.s2cc, is the scans played through the steps that are on, again
// whenever the list changes. Undo and redo step through the list's earlier
// states; up to five lists are kept by name, to compare and go back to.
//
// The heavy parts (reading a scan, playing the steps, a selection over every
// point) run in a worker thread (work.js); the list itself is small and
// changed here.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { writeFileAtomic } from '../atomic.js'
import { readPointCloud, finiteOnly, medianSpacing } from '../pointcloud.js'
import { scanPoints } from '../scanfile.js'
import { MM_PER, chooseUnits } from '../units.js'
import { ARRAYS, concat, readCloud, readHeader, shuffled, pick, writeCloud, boundsOf } from './store.js'
import { OPS, checkStep } from './ops.js'
import { MESH_OPS, checkMeshStep } from './meshops.js'
import { selectionMask, countSet } from './select.js'
import { CLOUD_FORMATS, MESH_FORMATS } from './files.js'
import { isRigid } from './register.js'
import { markersPlaced } from './markerfile.js'

export const CLEAN_DIR = 'clean'
const STATE = 'clean.json'
const RESULT = 'result.s2cc'
/** How many earlier lists undo keeps, and how many lists are kept by name. */
export const MAX_UNDO = 50
export const MAX_SAVED = 5
/** At most this many steps in a list, and this many scans in a job (a point's scan is a byte). */
export const MAX_STEPS = 200
export const MAX_SCANS = 64

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export const cleanDir = (jobDir) => path.join(jobDir, CLEAN_DIR)
export const scanFile = (jobDir, k) => path.join(jobDir, CLEAN_DIR, `scan-${k}.s2cc`)
export const resultFile = (jobDir) => path.join(jobDir, CLEAN_DIR, RESULT)

/**
 * The mesh's part of a cleanup (meshing.js, CLEANUP.md phase 2): how it is made (closed or open, quick or fine), the
 * formats written, whether it is wanted, its own list of steps, and what the last run made of it.
 */
export const MESH_DEFAULTS = { method: 'closed', quality: 'quick', detail: 'high', size: null, formats: ['stl'], cloudFormats: ['ply'], wanted: false, steps: [], raw: null, current: null, stale: false }

/** A job's cleanup as it stands: { scans, steps, undo, redo, saved, current, mesh }; an empty one before its scans are read. */
export function readState(jobDir) {
  let s = {}
  try {
    s = JSON.parse(fs.readFileSync(path.join(cleanDir(jobDir), STATE), 'utf8'))
  } catch {
    /* none yet */
  }
  return { scans: [], steps: [], undo: [], redo: [], saved: [], current: null, ...s, mesh: { ...MESH_DEFAULTS, ...(s.mesh ?? {}) } }
}

export function writeState(jobDir, state) {
  fs.mkdirSync(cleanDir(jobDir), { recursive: true })
  writeFileAtomic(path.join(cleanDir(jobDir), STATE), JSON.stringify(state, null, 1))
}

/** The state as the page and the agent see it: no undo stacks, how far each goes instead. */
export function viewOf(state) {
  const { undo, redo, ...rest } = state
  return { ...rest, canUndo: undo.length > 0, canRedo: redo.length > 0, ops: Object.entries(OPS).map(([op, o]) => ({ op, words: o.words })), meshOps: Object.entries(MESH_OPS).map(([op, o]) => ({ op, words: o.words })) }
}

// ---------------------------------------------------------------- the scans

/** A scan file's points in mm, with whatever colour, intensity and normals it has: a cloud, or a mesh's vertices. */
function readScanFile(file, chosenUnits) {
  const units = chooseUnits(file, chosenUnits)
  const k = MM_PER[units.units] ?? 1
  const ext = path.extname(file).toLowerCase()
  let cloud
  if (['.stl', '.obj', '.3mf'].includes(ext)) {
    const P = scanPoints(file, Infinity)
    cloud = { positions: Float32Array.from(P), normals: null, count: P.length / 3, format: `${ext.slice(1)} mesh, its vertices` }
  } else cloud = readPointCloud(file)
  cloud = finiteOnly(cloud)
  if (k !== 1) for (let i = 0; i < cloud.count * 3; i++) cloud.positions[i] *= k
  return { cloud, units }
}

/**
 * Each scan file read into the job's clean folder, in mm: [{ k, name, file, count, format, units, unitsFrom, bounds,
 * spacing, colors, intensity, normals, pose, visible, locked }]. log(line) says what is read.
 */
export function importScans(jobDir, files, { units = null, log = () => {} } = {}) {
  if (files.length > MAX_SCANS) throw new Error(`At most ${MAX_SCANS} scans in one cleanup.`)
  fs.mkdirSync(cleanDir(jobDir), { recursive: true })
  return files.map((file, k) => {
    const { cloud: read, units: u } = readScanFile(file, units)
    const spacing = spacingOf(read)
    // Shuffled once, here: any first N of it are an even sample, and every step after keeps the order (store.js pick).
    const cloud = { ...pick(read, { order: shuffled(read.count, k + 1) }), format: read.format }
    const header = writeCloud(scanFile(jobDir, k), cloud, { source: path.basename(file), shuffled: true })
    log(`${path.basename(file)}: ${cloud.count.toLocaleString('en')} points (${cloud.format}, ${u.units}: ${u.from})${cloud.colors ? ', with colour' : ''}${cloud.intensity ? ', with intensity' : ''}`)
    return {
      k,
      name: path.basename(file),
      count: cloud.count,
      format: cloud.format,
      units: u.units,
      unitsFrom: u.from,
      bounds: header.bounds,
      spacing: Number(spacing.toPrecision(4)),
      colors: Boolean(cloud.colors),
      intensity: Boolean(cloud.intensity),
      normals: Boolean(cloud.normals),
      pose: [...IDENTITY],
      visible: true,
      locked: false,
    }
  })
}

/**
 * The median distance from a point to its nearest other, read against every point (CLEANUP.md K51). A sample's own
 * spacing is the sample's: on 10 million points one of 200,000 read 0.50 mm for 0.11, and Revo scans of 0.3 to 0.9
 * million points 1.2 to 1.8 times their own. So 20,000 points of the cloud are each matched with their nearest of all
 * the points, in cells about them only.
 */
export function spacingOf(cloud, { sample = 200000, queries = 20000 } = {}) {
  const n = cloud.count
  if (n < 2) return 0
  if (n <= sample) return medianSpacing(cloud.positions, n)
  const P = cloud.positions
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = P[3 * i + a]
    if (v < lo[a]) lo[a] = v
    if (v > hi[a]) hi[a] = v
  }
  // The sample's spacing over the square root of how far it is thinned: the whole's, were the points even. Cells twice
  // that, made wider while fewer than nine in ten of the points asked find another within reach.
  const s0 = medianSpacing(...sampleFor(cloud, sample))
  let cell = Math.max((2 * s0) / Math.sqrt(n / sample), Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 100000, 1e-6)
  const step = n / queries
  for (;;) {
    const K = 131072
    const keyOf = (x, y, z) => Math.floor((x - lo[0]) / cell) + 1 + K * (Math.floor((y - lo[1]) / cell) + 1 + K * (Math.floor((z - lo[2]) / cell) + 1))
    const want = new Set()
    for (let j = 0; j < queries; j++) {
      const i = Math.floor(j * step)
      const k = keyOf(P[3 * i], P[3 * i + 1], P[3 * i + 2])
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) want.add(k + dx + K * (dy + K * dz))
    }
    const near = new Map()
    for (let i = 0; i < n; i++) {
      const k = keyOf(P[3 * i], P[3 * i + 1], P[3 * i + 2])
      if (!want.has(k)) continue
      const list = near.get(k)
      if (list) list.push(i)
      else near.set(k, [i])
    }
    const d = []
    for (let j = 0; j < queries; j++) {
      const i = Math.floor(j * step)
      const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
      const k = keyOf(x, y, z)
      let best = Infinity
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        for (const o of near.get(k + dx + K * (dy + K * dz)) ?? []) {
          if (o === i) continue
          const e = (P[3 * o] - x) ** 2 + (P[3 * o + 1] - y) ** 2 + (P[3 * o + 2] - z) ** 2
          if (e < best) best = e
        }
      }
      // One with none within reach counts as farther than any found: the median stays the median of all asked.
      d.push(best <= cell * cell ? Math.sqrt(best) : Infinity)
    }
    d.sort((a, b) => a - b)
    const found = d.findIndex((v) => v === Infinity)
    if (found === -1 || found >= 0.9 * queries || cell >= s0) return Number.isFinite(d[d.length >> 1]) ? d[d.length >> 1] : s0
    cell = Math.min(2 * cell, s0)
  }
}

/** At most max points of a cloud, evenly picked: (positions, count), for a spacing read off a sample. */
function sampleFor(cloud, max) {
  if (cloud.count <= max) return [cloud.positions, cloud.count]
  const step = cloud.count / max
  const P = new Float32Array(max * 3)
  for (let j = 0; j < max; j++) {
    const i = Math.floor(j * step)
    P.set(cloud.positions.subarray(3 * i, 3 * i + 3), 3 * j)
  }
  return [P, max]
}

/** A cloud moved by a pose (16 numbers, column-major, as three.js keeps a matrix): in place. */
export function applyPose(cloud, m) {
  if (!m || m.every((v, i) => v === IDENTITY[i])) return cloud
  const P = cloud.positions
  const N = cloud.normals
  for (let i = 0; i < cloud.count; i++) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    P[3 * i] = m[0] * x + m[4] * y + m[8] * z + m[12]
    P[3 * i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
    P[3 * i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    if (N) {
      const a = N[3 * i]
      const b = N[3 * i + 1]
      const c = N[3 * i + 2]
      N[3 * i] = m[0] * a + m[4] * b + m[8] * c
      N[3 * i + 1] = m[1] * a + m[5] * b + m[9] * c
      N[3 * i + 2] = m[2] * a + m[6] * b + m[10] * c
    }
  }
  return cloud
}

// ---------------------------------------------------------------- playing the steps

/**
 * The job's scans, each through its pose: one cloud, each point's scan its place in the list. One scan is taken as it
 * is; several are interleaved in proportion to their sizes, so that, each shuffled, any first N of the whole are an
 * even sample of it, and of every scan.
 */
export function loadScans(jobDir, scans) {
  const clouds = scans.map((s) => applyPose(readCloud(scanFile(jobDir, s.k)), s.pose))
  if (clouds.length === 1) return { ...clouds[0], scan: new Uint8Array(clouds[0].count) }
  const joined = concat(clouds)
  return pick(joined, { order: interleaved(clouds.map((c) => c.count)) })
}

/** The order that takes from lists of these sizes (laid end to end) in proportion: each the next of whichever is furthest behind its share. */
export function interleaved(sizes) {
  const total = sizes.reduce((a, b) => a + b, 0)
  const start = []
  let at = 0
  for (const n of sizes) {
    start.push(at)
    at += n
  }
  const taken = sizes.map(() => 0)
  const order = new Uint32Array(total)
  for (let j = 0; j < total; j++) {
    // Whichever has the most still owed by now: (j + 1) × its share, less what it has given.
    let best = -1
    let owed = -Infinity
    for (let k = 0; k < sizes.length; k++) {
      if (taken[k] >= sizes[k]) continue
      const o = ((j + 1) * sizes[k]) / total - taken[k]
      if (o > owed) {
        owed = o
        best = k
      }
    }
    order[j] = start[best] + taken[best]++
  }
  return order
}

/**
 * The scans played through the steps that are on, written to the result, in the scans' shuffled order, so any first N
 * are an even sample. Returns { count, bounds, colors, intensity, steps: [{ id, before, after, did, ms }], at }; a
 * step that cannot be applied is left out of what it does and says why (error), and the rest go on. With from
 * ({ current, step }: the result as it stands and one step more), only that step is played, on the result: what a step
 * added last needs, without reading the scans again.
 */
export function replay(jobDir, state, { log = () => {}, from = null, ply = null } = {}) {
  let cloud = from ? readCloud(resultFile(jobDir)) : loadScans(jobDir, state.scans)
  const steps = from ? [...from.current.steps] : []
  const ctx = stepContext(jobDir, state, from ? [from.step] : state.steps)
  for (const step of from ? [from.step] : state.steps) {
    if (!step.enabled) continue
    const t = Date.now()
    const before = cloud.count
    try {
      const { cloud: next, did } = OPS[step.op].apply(cloud, step.params, ctx)
      cloud = next
      steps.push({ id: step.id, before, after: cloud.count, did, ms: Date.now() - t })
    } catch (err) {
      steps.push({ id: step.id, before, after: cloud.count, error: err.message, ms: Date.now() - t })
      log(`Step ${step.id} (${step.op}) not applied: ${err.message}`)
    }
  }
  const header = writeCloud(resultFile(jobDir), cloud, { steps: state.steps.filter((s) => s.enabled).map((s) => s.id) })
  // The cleaned scan written out from the points in hand, where asked: not read back from the result.
  if (ply) writePly(ply, cloud)
  return { count: cloud.count, bounds: header.bounds, colors: Boolean(cloud.colors), intensity: Boolean(cloud.intensity), steps, at: new Date().toISOString() }
}

/** What steps read beyond the cloud: the scans' marker files' markers, placed (K52), where a markers step is on. */
export function stepContext(jobDir, state, steps = state.steps) {
  return { markers: steps.some((s) => s.enabled && s.op === 'markers') ? markersPlaced(jobDir, state.scans) : [] }
}

// ---------------------------------------------------------------- the list

const newId = () => crypto.randomBytes(4).toString('hex')

/** Both lists, and where each scan stands, as they are: what undo keeps. */
export const snapshot = (state) => ({ steps: state.steps, meshSteps: state.mesh?.steps ?? [], poses: state.scans.map((s) => ({ k: s.k, pose: s.pose })) })

/** The scans with the poses a snapshot or a kept list had (by k, or by name with names), the others as they are. */
function withPoses(scans, poses, by = 'k') {
  if (!Array.isArray(poses)) return scans
  const of = new Map(poses.map((p) => [p[by], p.pose]))
  return scans.map((s) => (of.has(s[by]) && isRigid(of.get(s[by])) ? { ...s, pose: [...of.get(s[by])] } : s))
}

/** The state with its lists (and poses) as a snapshot had them (one undo kept before phase 2 held the cloud's list alone). */
function restored(state, entry) {
  if (Array.isArray(entry)) return { ...state, steps: entry }
  return { ...state, steps: entry.steps, mesh: { ...state.mesh, steps: entry.meshSteps ?? state.mesh.steps }, scans: withPoses(state.scans, entry.poses) }
}

/** A list's steps: the cloud's (state.steps) or the mesh's (state.mesh.steps). */
const listOf = (state, list) => (list === 'mesh' ? state.mesh.steps : state.steps)
const checkFor = (list, op, params) => (list === 'mesh' ? checkMeshStep(op, params) : checkStep(op, params))

/** The state with a list changed by fn(steps) → steps: both lists as they were put on undo, redo cleared. */
function changed(state, fn, list = 'cloud') {
  const steps = fn(listOf(state, list).map((s) => ({ ...s })))
  if (steps.length > MAX_STEPS) throw new Error(`At most ${MAX_STEPS} steps in one cleanup.`)
  const next = list === 'mesh' ? { ...state, mesh: { ...state.mesh, steps } } : { ...state, steps }
  return { ...next, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }
}

/**
 * A step added (at the end, or before the step `before`): { op, params, by: 'app' | 'person' | 'ai', list: 'cloud' (the
 * default) or 'mesh' }.
 */
export function addStep(state, { op, params, by = 'person', before = null, list = 'cloud' }) {
  const step = { id: newId(), op, params: checkFor(list, op, params), enabled: true, by: ['app', 'person', 'ai'].includes(by) ? by : 'person', at: new Date().toISOString() }
  return {
    state: changed(
      state,
      (steps) => {
        const i = before ? steps.findIndex((s) => s.id === before) : -1
        if (before && i < 0) throw new Error('No such step to put it before.')
        if (i < 0) steps.push(step)
        else steps.splice(i, 0, step)
        return steps
      },
      list,
    ),
    step,
  }
}

/** A step switched on or off, or its numbers changed: { enabled, params }. */
export function changeStep(state, id, { enabled, params } = {}, list = 'cloud') {
  return changed(
    state,
    (steps) => {
      const s = steps.find((x) => x.id === id)
      if (!s) throw new Error('No such step.')
      if (typeof enabled === 'boolean') s.enabled = enabled
      if (params !== undefined) s.params = checkFor(list, s.op, params)
      return steps
    },
    list,
  )
}

/** A step taken out of its list. */
export function removeStep(state, id, list = 'cloud') {
  return changed(
    state,
    (steps) => {
      if (!steps.some((s) => s.id === id)) throw new Error('No such step.')
      return steps.filter((s) => s.id !== id)
    },
    list,
  )
}

/** A step moved to stand before another, or to the end (before: null). */
export function moveStep(state, id, before = null, list = 'cloud') {
  return changed(
    state,
    (steps) => {
      const i = steps.findIndex((s) => s.id === id)
      if (i < 0) throw new Error('No such step.')
      const [s] = steps.splice(i, 1)
      const j = before ? steps.findIndex((x) => x.id === before) : -1
      if (before && j < 0) throw new Error('No such step to put it before.')
      if (j < 0) steps.push(s)
      else steps.splice(j, 0, s)
      return steps
    },
    list,
  )
}

export function undo(state) {
  if (!state.undo.length) throw new Error('Nothing to undo.')
  return { ...restored(state, state.undo.at(-1)), undo: state.undo.slice(0, -1), redo: [...state.redo, snapshot(state)].slice(-MAX_UNDO) }
}

export function redo(state) {
  if (!state.redo.length) throw new Error('Nothing to redo.')
  return { ...restored(state, state.redo.at(-1)), redo: state.redo.slice(0, -1), undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO) }
}

/** How the mesh is made and written, and whether it is wanted: { method, quality, formats, cloudFormats, wanted }. */
export function meshSettings(state, { method, quality, detail, size, formats, cloudFormats, wanted } = {}) {
  const m = { ...state.mesh }
  if (method !== undefined) {
    if (!['closed', 'open', 'scan'].includes(method)) throw new Error('A mesh is made closed, open, or as scanned.')
    m.method = method
  }
  if (quality !== undefined) {
    if (!['quick', 'fine'].includes(quality)) throw new Error('A mesh is made quick or fine.')
    m.quality = quality
  }
  // CLEANUP.md K15: the detail kept against the scanner's noise (Revo's Low, Medium, High), and a triangle size.
  if (detail !== undefined) {
    if (!['high', 'medium', 'low'].includes(detail)) throw new Error('Detail: high, medium or low.')
    m.detail = detail
  }
  if (size !== undefined) {
    if (size !== null && size !== '' && !(Number(size) >= 0.05 && Number(size) <= 100)) throw new Error('Triangle size: 0.05 to 100 mm, or none.')
    m.size = size === null || size === '' ? null : Number(size)
  }
  if (formats !== undefined) {
    if (!Array.isArray(formats) || !formats.every((f) => MESH_FORMATS.includes(f))) throw new Error(`Mesh formats: ${MESH_FORMATS.join(', ')}.`)
    m.formats = [...new Set(['stl', ...formats])]
  }
  if (cloudFormats !== undefined) {
    if (!Array.isArray(cloudFormats) || !cloudFormats.every((f) => CLOUD_FORMATS.includes(f))) throw new Error(`Cloud formats: ${CLOUD_FORMATS.join(', ')}.`)
    m.cloudFormats = [...new Set(['ply', ...cloudFormats])]
  }
  if (typeof wanted === 'boolean') m.wanted = wanted
  return { ...state, mesh: m }
}

/**
 * The list as it stands kept by name, with where each scan stands (by its file's name, to be used again on another
 * export of the same scans), the oldest let go past MAX_SAVED.
 */
export function saveList(state, name) {
  const n = String(name ?? '').trim().slice(0, 60) || `List ${state.saved.length + 1}`
  const entry = { name: n, at: new Date().toISOString(), steps: state.steps, meshSteps: state.mesh?.steps ?? [], poses: state.scans.map((s) => ({ name: s.name, pose: s.pose })), count: state.current?.count ?? null }
  return { ...state, saved: [...state.saved.filter((s) => s.name !== n), entry].slice(-MAX_SAVED) }
}

/** A kept list made the list again (undoable). */
export function useList(state, name) {
  const s = state.saved.find((x) => x.name === name)
  if (!s) throw new Error('No list kept by that name.')
  const next = changed(state, () => s.steps.map((x) => ({ ...x })))
  const scans = withPoses(next.scans, s.poses, 'name')
  return s.meshSteps ? { ...next, scans, mesh: { ...next.mesh, steps: s.meshSteps.map((x) => ({ ...x })) } } : { ...next, scans }
}

export function forgetList(state, name) {
  if (!state.saved.some((x) => x.name === name)) throw new Error('No list kept by that name.')
  return { ...state, saved: state.saved.filter((x) => x.name !== name) }
}

/**
 * Where scans stand (CLEANUP.md phase 3): { k: pose } (16 numbers each, column-major, rigid), one undo for the lot.
 * A locked scan does not move.
 */
export function setPoses(state, poses) {
  if (!poses || typeof poses !== 'object') throw new Error('Poses: { scan: 16 numbers }.')
  const want = new Map(Object.entries(poses).map(([k, m]) => [Number(k), Array.isArray(m) ? m.map(Number) : m]))
  for (const [k, m] of want) {
    const s = state.scans.find((x) => x.k === k)
    if (!s) throw new Error('No such scan.')
    if (!isRigid(m)) throw new Error('A pose turns and moves a scan, nothing else: 16 numbers, column-major.')
    if (s.locked && JSON.stringify(m) !== JSON.stringify(s.pose)) throw new Error(`${s.name} is locked: unlock it to move it.`)
  }
  const scans = state.scans.map((s) => (want.has(s.k) ? { ...s, pose: [...want.get(s.k)] } : s))
  return { ...state, scans, undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] }
}

/** A scan shown or hidden, locked or not: { visible, locked }. */
export function changeScan(state, k, { visible, locked } = {}) {
  const scans = state.scans.map((s) => (s.k === k ? { ...s, ...(typeof visible === 'boolean' ? { visible } : {}), ...(typeof locked === 'boolean' ? { locked } : {}) } : s))
  if (!scans.some((s) => s.k === k)) throw new Error('No such scan.')
  return { ...state, scans }
}

// ---------------------------------------------------------------- reading the result

/** The result's first max points (an even sample), for the 3D view: { count, total, positions, colors?, intensity?, scan?, bounds }. */
export function samplePoints(jobDir, max) {
  const c = readCloud(resultFile(jobDir), { first: max, only: ['positions', 'colors', 'intensity', 'scan'] })
  return { ...c, total: c.header.count, bounds: c.header.bounds }
}

/**
 * The scans as read, before any step (CLEANUP.md K23: the view's before and after): each scan's first points in
 * proportion to its size (its points shuffled as read, an even sample), placed as it stands. { count, total, positions,
 * colors, scan }.
 */
export function beforePoints(jobDir, scans, max) {
  const total = scans.reduce((n, s) => n + s.count, 0)
  const parts = scans.map((s) => {
    const take = Math.max(1, Math.round((max * s.count) / Math.max(1, total)))
    const c = applyPose(readCloud(scanFile(jobDir, s.k), { first: take, only: ['positions', 'colors'] }), s.pose)
    return { ...c, scan: new Uint8Array(c.count).fill(s.k) }
  })
  const count = parts.reduce((n, c) => n + c.count, 0)
  const positions = new Float32Array(count * 3)
  const colors = parts.every((c) => c.colors) ? new Uint8Array(count * 3) : null
  const scan = new Uint8Array(count)
  let at = 0
  for (const c of parts) {
    positions.set(c.positions.subarray(0, c.count * 3), at * 3)
    if (colors) colors.set(c.colors.subarray(0, c.count * 3), at * 3)
    scan.set(c.scan, at)
    at += c.count
  }
  return { count, total, positions, colors, scan }
}

/** Of the result's points, the first max within a box (min, max), in the result's order: for the view zoomed in. */
export function pointsInBox(jobDir, box, max) {
  const c = readCloud(resultFile(jobDir))
  const mask = selectionMask({ kind: 'box', ...box }, c)
  let m = 0
  for (let i = 0; i < c.count && m < max; i++) if (mask[i]) m++
  const idx = new Uint32Array(m)
  for (let i = 0, j = 0; i < c.count && j < m; i++) if (mask[i]) idx[j++] = i
  const out = pick(c, { order: idx })
  return { ...out, total: countSet(mask), bounds: boundsOf(out.positions, out.count) }
}

/**
 * A selection over every point of the result: { count (all selected), total, first: a byte for each of the first
 * `first` points } — the view marks its sample with `first`, the count says how many the step would take. With box,
 * `first` runs over the points inside it, as pointsInBox gave them to the view.
 */
export function previewSelection(jobDir, selection, first, box = null) {
  const c = readCloud(resultFile(jobDir), { only: ['positions', 'scan'] })
  const mask = selectionMask(selection, c)
  if (!box) return { count: countSet(mask), total: c.count, first: mask.slice(0, Math.min(first, c.count)) }
  const inBox = selectionMask({ kind: 'box', ...box }, c)
  const out = []
  for (let i = 0; i < c.count && out.length < first; i++) if (inBox[i]) out.push(mask[i])
  return { count: countSet(mask), total: c.count, first: Uint8Array.from(out) }
}

/** Whether the result was made from this list (the steps that are on, in order). */
export function resultIsFor(jobDir, state) {
  try {
    const h = readHeader(resultFile(jobDir))
    const on = state.steps.filter((s) => s.enabled).map((s) => s.id)
    return JSON.stringify(h.steps ?? []) === JSON.stringify(on) && h.count === state.current?.count
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- writing it out

/** The result as a binary PLY: x y z, then normals, colour and intensity where it has them. Returns the points written. */
export function writeResultPly(jobDir, file) {
  return writePly(file, readCloud(resultFile(jobDir)))
}

/**
 * A cloud as a binary PLY — x y z, then normals, colour and intensity where it has them — written a million points
 * at a time to a name beside the file, then renamed over it: whole or not at all, and never all in memory twice.
 * Returns the points written.
 */
export function writePly(file, c) {
  const props = ['property float x', 'property float y', 'property float z']
  if (c.normals) props.push('property float nx', 'property float ny', 'property float nz')
  if (c.colors) props.push('property uchar red', 'property uchar green', 'property uchar blue')
  if (c.intensity) props.push('property float intensity')
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\ncomment Scan2CAD Local: cleaned scan, mm\nelement vertex ${c.count}\n${props.join('\n')}\nend_header\n`, 'latin1')
  const stride = 12 + (c.normals ? 12 : 0) + (c.colors ? 3 : 0) + (c.intensity ? 4 : 0)
  const per = 1_000_000
  const body = Buffer.alloc(Math.min(per, Math.max(1, c.count)) * stride)
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`)
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, head)
    for (let at = 0; at < c.count; at += per) {
      const m = Math.min(per, c.count - at)
      for (let j = 0; j < m; j++) {
        const i = at + j
        let o = j * stride
        for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(c.positions[3 * i + a], o)
        if (c.normals) for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(c.normals[3 * i + a], o)
        if (c.colors) for (let a = 0; a < 3; a++, o += 1) body[o] = c.colors[3 * i + a]
        if (c.intensity) body.writeFloatLE(c.intensity[i], o)
      }
      fs.writeSync(fd, body, 0, m * stride)
    }
    fs.closeSync(fd)
    fs.renameSync(tmp, file)
  } catch (err) {
    try {
      fs.closeSync(fd)
    } catch {
      /* closed already */
    }
    fs.rmSync(tmp, { force: true })
    throw err
  }
  return c.count
}

export { ARRAYS }
