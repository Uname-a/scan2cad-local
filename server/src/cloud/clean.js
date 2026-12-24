// SPDX-License-Identifier: AGPL-3.0-only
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
import { readPointCloud, finiteOnly } from '../pointcloud.js'
import { scanPoints } from '../scanfile.js'
import { MM_PER, chooseUnits } from '../units.js'
import { planeAsked } from './otherside.js'
import { ARRAYS, concat, interleaved, readCloud, readHeader, shuffled, pick, writeCloud, boundsOf } from './store.js'
import { OPS, checkStep } from './ops.js'
import { MESH_OPS, checkMeshStep } from './meshops.js'
import { checkSelection, selectionMask, countSet, goesBy } from './select.js'
import { tooLarge } from './selectkept.js'
import { packState, unpackState } from './cleanfile.js'
import { CLOUD_FORMATS, MARKER_FORMATS, MESH_FORMATS } from './files.js'
import { isRigid } from './register.js'
import { markersPlaced } from './markerfile.js'
import { spacingOf } from './grid.js'
import { allScans, playedScans, playStep, scansAs } from './scanlist.js'
import { MESH_READ_EXT, readMesh, plyTextureColours } from './meshread.js'
import { startPoses } from '../capture/markerframes.js'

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
export const MESH_DEFAULTS = { method: 'closed', quality: 'quick', detail: 'high', size: null, holes: null, triangles: null, spikes: false, even: false, otherSide: null, texture: true, brightness: 0, contrast: 0, formats: ['stl'], cloudFormats: ['ply'], wanted: false, steps: [], raw: null, current: null, stale: false }

/** A job's cleanup as it stands: { scans, steps, undo, redo, saved, current, mesh }; an empty one before its scans are read. */
export function readState(jobDir) {
  let s = {}
  try {
    s = unpackState(JSON.parse(fs.readFileSync(path.join(cleanDir(jobDir), STATE), 'utf8')))
  } catch {
    /* none yet */
  }
  return { scans: [], steps: [], undo: [], redo: [], saved: [], current: null, ...s, mesh: { ...MESH_DEFAULTS, ...(s.mesh ?? {}) } }
}

export function writeState(jobDir, state) {
  fs.mkdirSync(cleanDir(jobDir), { recursive: true })
  writeFileAtomic(path.join(cleanDir(jobDir), STATE), JSON.stringify(packState(state)))
}

/** The state as the page and the agent see it: no undo stacks, how far each goes instead. */
export function viewOf(state) {
  const { undo, redo, ...rest } = state
  // large: selecting on it is slow (selectkept.js), which the page says once.
  // A scan renamed (CLEANUP.md K82) goes by its new name; file: the one it was read from.
  const scans = rest.scans.map((s) => ({ ...s, name: nameOf(s), file: s.made ? null : s.name }))
  const { aside: _aside, asked: _asked, standing: _standing, ...seen } = rest
  // The files there are, those of scans taken out too: a name is not given twice.
  const files = allScans(state).filter((s) => !s.made).map((s) => ({ name: s.name, size: s.source?.size ?? null, k: s.k, out: !state.scans.includes(s) }))
  return { ...seen, scans, files, large: tooLarge(state.current?.count ?? 0, state.scans.some((s) => s.normals)), canUndo: undo.length > 0, canRedo: redo.length > 0, ops: Object.entries(OPS).map(([op, o]) => ({ op, words: o.words })), meshOps: Object.entries(MESH_OPS).map(([op, o]) => ({ op, words: o.words })) }
}

// ---------------------------------------------------------------- the scans

/**
 * A scan file's points in mm, with whatever colour, intensity and normals it has: a cloud, or a mesh's vertices (an
 * OBJ, glTF, GLB or FBX with its colour and normals, a textured one's colour from its picture: CLEANUP.md K61). notes:
 * what of it was not read, in words.
 */
function readScanFile(file, chosenUnits) {
  const units = chooseUnits(file, chosenUnits)
  const k = MM_PER[units.units] ?? 1
  const ext = path.extname(file).toLowerCase()
  let cloud
  let notes = []
  if (MESH_READ_EXT.has(ext.slice(1))) {
    const m = readMesh(file)
    notes = m.notes
    cloud = { positions: Float32Array.from(m.positions), normals: m.normals, colors: m.colors, count: m.count, format: `${m.format}, its vertices` }
  } else if (['.stl', '.3mf'].includes(ext)) {
    const P = scanPoints(file, Infinity)
    cloud = { positions: Float32Array.from(P), normals: null, count: P.length / 3, format: `${ext.slice(1)} mesh, its vertices` }
  } else {
    cloud = readPointCloud(file)
    // A textured PLY: its picture's colour on its vertices, where they have none of their own.
    if (ext === '.ply' && !cloud.colors) {
      const t = plyTextureColours(file, cloud.count)
      if (t) {
        notes = t.notes
        if (t.colors) cloud = { ...cloud, colors: t.colors, format: `${cloud.format}, textured` }
      }
    }
  }
  cloud = finiteOnly(cloud)
  if (k !== 1) for (let i = 0; i < cloud.count * 3; i++) cloud.positions[i] *= k
  return { cloud, units, notes }
}

/**
 * Each scan file read into the job's clean folder, in mm, by its place in the list or its number in ks: [{ k, name, count, format, units, unitsFrom, bounds,
 * spacing, colors, intensity, normals, pose, visible, locked }]. log(line) says what is read.
 */
export function importScans(jobDir, files, { units = null, ks = null, log = () => {} } = {}) {
  if (files.length > MAX_SCANS) throw new Error(`At most ${MAX_SCANS} scans in one cleanup.`)
  fs.mkdirSync(cleanDir(jobDir), { recursive: true })
  // Scans made on a marker frame kept by name begin where it has them (capture/markerframes.js, CAPTURE.md Y80).
  const starts = startPoses(jobDir)
  return files.map((file, i) => {
    const k = ks ? ks[i] : i
    const { cloud: read, units: u, notes } = readScanFile(file, units)
    // Read against every point (CLEANUP.md K51): a sample of 200,000 read its own spacing, 1.2 to 3 times the scan's
    // on Revo scans of 0.3 to 2 million points.
    const spacing = spacingOf(read.positions, read.count)
    // Shuffled once, here: any first N of it are an even sample, and every step after keeps the order (store.js pick).
    const cloud = { ...pick(read, { order: shuffled(read.count, k + 1) }), format: read.format }
    const header = writeCloud(scanFile(jobDir, k), cloud, { source: path.basename(file), shuffled: true })
    log(`${path.basename(file)}: ${cloud.count.toLocaleString('en')} points (${cloud.format}, ${u.units}: ${u.from})${cloud.colors ? ', with colour' : ''}${cloud.intensity ? ', with intensity' : ''}${cloud.scatter ? ', with how sure each point is' : ''}${cloud.normals ? ', with normals' : ''}`)
    for (const w of notes) log(`${path.basename(file)}: ${w}`)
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
      sureness: Boolean(cloud.scatter),
      normals: Boolean(cloud.normals),
      pose: [...(starts.get(path.basename(file)) ?? IDENTITY)],
      visible: true,
      locked: false,
    }
  })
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
 * The job's scans, each through its pose: one cloud, each point's scan its number (k). One scan is taken as it is;
 * several are interleaved in proportion to their sizes, so that, each shuffled, any first N of the whole are an
 * even sample of it, and of every scan.
 */
export function loadScans(jobDir, scans) {
  const clouds = scans.map((s) => applyPose(readCloud(scanFile(jobDir, s.k)), s.pose))
  if (clouds.length === 1) return { ...clouds[0], scan: new Uint8Array(clouds[0].count).fill(scans[0].k) }
  const joined = concat(clouds, scans.map((s) => s.k))
  return pick(joined, { order: interleaved(clouds.map((c) => c.count)) })
}

/**
 * The scans played through the steps that are on, written to the result, in the scans' shuffled order, so any first N
 * are an even sample. Returns { count, bounds, colors, intensity, steps: [{ id, before, after, did, ms }], at }; a
 * step that cannot be applied is left out of what it does and says why (error), and the rest go on. With from
 * ({ current, step }: the result as it stands and one step more), only that step is played, on the result: what a step
 * added last needs, without reading the scans again.
 */
export function replay(jobDir, state, { log = () => {}, from = null, ply = null, further = () => {}, writing = () => {} } = {}) {
  let cloud = from ? readCloud(resultFile(jobDir)) : loadScans(jobDir, playedScans(state))
  const steps = from ? [...from.current.steps] : []
  const ctx = stepContext(jobDir, state, from ? [from.step] : state.steps)
  for (const step of from ? [from.step] : state.steps) {
    if (!step.enabled) continue
    const t = Date.now()
    const before = cloud.count
    try {
      const { cloud: next, did } = playStep(cloud, step, ctx)
      cloud = next
      steps.push({ id: step.id, before, after: cloud.count, did, ms: Date.now() - t })
    } catch (err) {
      steps.push({ id: step.id, before, after: cloud.count, error: err.message, ms: Date.now() - t })
      log(`Step ${step.id} (${step.op}) not applied: ${err.message}`)
    }
    further()
  }
  writing()
  const header = writeCloud(resultFile(jobDir), cloud, { steps: state.steps.filter((s) => s.enabled).map((s) => s.id), scans: state.scans.map((s) => s.k) })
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

/** Both lists, the scans there are, their names and where each stands, and what was answered (findings.js, K81), as they are: what undo keeps. */
export const snapshot = (state) => ({ steps: state.steps, meshSteps: state.mesh?.steps ?? [], answers: state.answers ?? {}, poses: state.scans.map((s) => ({ k: s.k, pose: s.pose })), scans: state.scans.map((s) => ({ k: s.k, ...(s.label ? { label: s.label } : {}) })) })

/** The scans with the poses a snapshot or a kept list had (by k, or by name with names), the others as they are. */
function withPoses(scans, poses, by = 'k') {
  if (!Array.isArray(poses)) return scans
  const of = new Map(poses.map((p) => [p[by], p.pose]))
  return scans.map((s) => (of.has(s[by]) && isRigid(of.get(s[by])) ? { ...s, pose: [...of.get(s[by])] } : s))
}

/** The state with its lists (scans and poses) as a snapshot had them (one undo kept before phase 2 held the cloud's list alone). */
function restored(given, entry) {
  if (Array.isArray(entry)) return { ...given, steps: entry }
  const state = scansAs(given, entry.scans)
  return { ...state, steps: entry.steps, mesh: { ...state.mesh, steps: entry.meshSteps ?? state.mesh.steps }, answers: entry.answers ?? state.answers ?? {}, scans: withPoses(state.scans, entry.poses) }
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
export function meshSettings(state, { method, quality, detail, size, holes, triangles, spikes, even, otherSide, texture, brightness, contrast, formats, cloudFormats, wanted } = {}) {
  const m = { ...state.mesh }
  if (method !== undefined) {
    if (!['closed', 'half', 'open', 'scan'].includes(method)) throw new Error('A mesh is made closed, half-closed, open, or as scanned.')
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
  // CLEANUP.md K71, the makers' choices: half-closed's holes shut, round under this perimeter; a most triangles; spikes.
  if (holes !== undefined) {
    if (holes !== null && holes !== '' && !(Number(holes) >= 1 && Number(holes) <= 5000)) throw new Error('Holes shut, round under: 1 to 5000 mm, or none.')
    m.holes = holes === null || holes === '' ? null : Number(holes)
  }
  if (triangles !== undefined) {
    if (triangles !== null && triangles !== '' && !(Number.isInteger(Number(triangles)) && Number(triangles) >= 1000 && Number(triangles) <= 50_000_000)) throw new Error('Most triangles: 1,000 to 50,000,000, or none.')
    m.triangles = triangles === null || triangles === '' ? null : Number(triangles)
  }
  if (spikes !== undefined) {
    if (typeof spikes !== 'boolean') throw new Error('Spikes: taken off or not.')
    m.spikes = spikes
  }
  // CLEANUP.md K72: the mesh made again of even triangles, smaller where it turns (Shining's Mesh Optimization).
  if (even !== undefined) {
    if (typeof even !== 'boolean') throw new Error('Even triangles: made or not.')
    m.even = even
  }
  // CLEANUP.md K91: where there is no scan, the other side's brought across the part's mirror plane: found, or picked.
  if (otherSide !== undefined) m.otherSide = planeAsked(otherSide)
  // CLEANUP.md K63: the scans' texture on the mesh written (OBJ, PLY, glTF, GLB, FBX), its brightness and contrast.
  if (texture !== undefined) {
    if (typeof texture !== 'boolean') throw new Error('Texture: written or not.')
    m.texture = texture
  }
  for (const [k, v] of [['brightness', brightness], ['contrast', contrast]]) {
    if (v === undefined) continue
    const n = v === null || v === '' ? 0 : Number(v)
    if (!(Number.isFinite(n) && n >= -100 && n <= 100)) throw new Error(`The texture's ${k}: −100 to 100.`)
    m[k] = Math.round(n)
  }
  if (formats !== undefined) {
    if (!Array.isArray(formats) || !formats.every((f) => MESH_FORMATS.includes(f))) throw new Error(`Mesh formats: ${MESH_FORMATS.join(', ')}.`)
    m.formats = [...new Set(['stl', ...formats])]
  }
  if (cloudFormats !== undefined) {
    // The markers' formats ride with the cloud's (CLEANUP.md K62).
    if (!Array.isArray(cloudFormats) || !cloudFormats.every((f) => CLOUD_FORMATS.includes(f) || MARKER_FORMATS.includes(f))) throw new Error(`Cloud formats: ${CLOUD_FORMATS.join(', ')}; markers: ${MARKER_FORMATS.join(', ')}.`)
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

/** The state with its scans changed by fn(state) → state (scanlist.js: one taken out, renamed), one undo. */
export const withScans = (state, fn) => ({ ...fn(state), undo: [...state.undo, snapshot(state)].slice(-MAX_UNDO), redo: [] })

/** What the scan is called: the name the person gave it, else its file's. */
export const nameOf = (s) => s.label || s.name

// ---------------------------------------------------------------- reading the result

/**
 * The result's first max points (an even sample), for the 3D view: { count, total, positions, colors?, intensity?, scan?,
 * frames?, scatter?, bounds } (frames and scatter: how sure each point is, a scan fused from its frames, CAPTURE.md Y20).
 */
export function samplePoints(jobDir, max) {
  const c = readCloud(resultFile(jobDir), { first: max, only: ['positions', 'colors', 'intensity', 'scan', 'frames', 'scatter'] })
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

/** As beforePoints, of what another list of steps leaves of the scans (state, K94): played here, and nothing written. */
export function playedPoints(jobDir, state, max) {
  let cloud = loadScans(jobDir, playedScans(state))
  const ctx = stepContext(jobDir, state)
  for (const step of state.steps) {
    if (!step.enabled) continue
    try {
      cloud = playStep(cloud, step, ctx).cloud
    } catch {
      // Left out of what it does, as when the list is played (replay).
    }
  }
  const count = Math.min(max, cloud.count)
  // Copies of their own: handed to the page's request, the whole cloud's memory is not.
  return { count, total: cloud.count, positions: cloud.positions.slice(0, 3 * count), colors: cloud.colors?.slice(0, 3 * count) ?? null, scan: cloud.scan?.slice(0, count) ?? null }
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
  return previewOn(readCloud(resultFile(jobDir), { only: ['positions', 'scan', ...goesBy(selection)] }), selection, first, box)
}

/** previewSelection on a cloud read already; kept: what the selections before it on this cloud left (selectkept.js). */
export function previewOn(c, selection, first, box = null, kept = null) {
  // Two short of as deep as one may be: a step (Keep only the selection) puts it inside others, and is not refused.
  checkSelection(selection, 2)
  const mask = selectionMask(selection, c, kept)
  // The box of all it selects, mm (CLEANUP.md K73): said beside the count.
  const size = selectedBox(c.positions, mask)
  if (!box) return { count: size.count, total: c.count, first: mask.slice(0, Math.min(first, c.count)), size: size.box }
  const inBox = selectionMask({ kind: 'box', ...box }, c)
  const out = []
  for (let i = 0; i < c.count && out.length < first; i++) if (inBox[i]) out.push(mask[i])
  return { count: size.count, total: c.count, first: Uint8Array.from(out), size: size.box }
}

/** The box of the points a mask takes, to the micron, and how many it takes: { count, box } (box null for none). */
export function selectedBox(P, mask) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let count = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    count++
    for (let a = 0; a < 3; a++) {
      const v = P[3 * i + a]
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  }
  const r3 = (v) => +v.toFixed(3)
  return { count, box: count ? { min: min.map(r3), max: max.map(r3), size: max.map((v, a) => r3(v - min[a])) } : null }
}

/** Whether the result was made from this list (the steps that are on, in order). */
export function resultIsFor(jobDir, state) {
  try {
    const h = readHeader(resultFile(jobDir))
    const on = state.steps.filter((s) => s.enabled).map((s) => s.id)
    // Of these scans too (CLEANUP.md K82), where it says which: one made before does not.
    if (h.scans && JSON.stringify(h.scans) !== JSON.stringify(state.scans.map((s) => s.k))) return false
    return JSON.stringify(h.steps ?? []) === JSON.stringify(on) && h.count === state.current?.count
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- writing it out

/** The result as a binary PLY: x y z, then normals, colour, intensity and sureness where it has them. Returns the points written. */
export function writeResultPly(jobDir, file) {
  return writePly(file, readCloud(resultFile(jobDir)))
}

/**
 * A cloud as a binary PLY — x y z, then normals, colour and intensity where it has them — written a million points
 * at a time to a name beside the file, then renamed over it: whole or not at all, and never all in memory twice.
 * Returns the points written. comment: what the file says of itself, a unit in it read as its own (units.js).
 */
export function writePly(file, c, { comment = 'Scan2CAD Local: cleaned scan, mm' } = {}) {
  const props = ['property float x', 'property float y', 'property float z']
  if (c.normals) props.push('property float nx', 'property float ny', 'property float nz')
  if (c.colors) props.push('property uchar red', 'property uchar green', 'property uchar blue')
  if (c.intensity) props.push('property float intensity')
  // A fused cloud's sureness (CAPTURE.md Y19, Y20), named as capture/fuse.js fusedPly names it, so the run reads it.
  const sure = c.frames && c.angle && c.scatter
  if (sure) props.push('property ushort frames', 'property float angle', 'property float scatter')
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\ncomment ${comment}\nelement vertex ${c.count}\n${props.join('\n')}\nend_header\n`, 'latin1')
  const stride = 12 + (c.normals ? 12 : 0) + (c.colors ? 3 : 0) + (c.intensity ? 4 : 0) + (sure ? 10 : 0)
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
        if (c.intensity) {
          body.writeFloatLE(c.intensity[i], o)
          o += 4
        }
        if (sure) {
          body.writeUInt16LE(c.frames[i], o)
          body.writeFloatLE(c.angle[i], o + 2)
          body.writeFloatLE(c.scatter[i], o + 6)
        }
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

export { ARRAYS, interleaved }
