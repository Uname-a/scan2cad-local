// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What the person brushed away (ROADMAP B4): putty, a clamp or a second part
// marked on the scan in the 3D view, left out before the scan is aligned,
// measured and modelled.
//
// The page marks the scan's points (mark-points.bin), in the scan file's
// coordinates as hints are, so they show in any run's axes whatever the units,
// the calipers or the scanner's calibration made of the size. They are made
// when the page first asks, of the points the run wrote for the 3D view
// (makeMarkPoints); a run with marks keeps them itself, whole, as it opened
// them, before what is marked is cut off. They are kept with their marks
// (marks.bin). A run then asks of every point of the
// scan it opened whether the nearest kept point is a marked one, and has
// Banana Scan delete those. A scan of more than MAX_MARK_POINTS is thinned for
// the page, and the marks reach all of it the same way.
//
// The marks belong to one scan (scanPrint): on another they are dropped, said.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { toRun } from './hints.js'
import { MAX_MARKED_SHARE, MAX_MARK_POINTS, countOf, packBits, packPoints, unpackBits, unpackPoints } from '../public/marks.js'

export const MARK_POINTS = 'mark-points.bin'
export const MARKS = 'marks.bin'
export const SCAN_POINTS_NOTE = 'scan-points.json'

const pct = (share) => `${(100 * share).toFixed(1).replace(/\.0$/, '')} %`

/** The print of a scan's files: their sizes, and up to 64 stretches of each spread over it. */
export function scanPrint(files) {
  const h = crypto.createHash('sha256')
  const buf = Buffer.alloc(65536)
  for (const file of files) {
    const fd = fs.openSync(file, 'r')
    try {
      const size = fs.fstatSync(fd).size
      h.update(`${size};`)
      const parts = Math.min(64, Math.ceil(size / buf.length))
      for (let i = 0; i < parts; i++) {
        const at = parts > 1 ? Math.round((i * Math.max(0, size - buf.length)) / (parts - 1)) : 0
        h.update(buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, at)))
      }
    } finally {
      fs.closeSync(fd)
    }
  }
  return h.digest('hex').slice(0, 32)
}

/** Refused where nearly everything is marked: a message, or null. */
export function tooMuch(marked, of) {
  if (!(of > 0) || marked <= of * MAX_MARKED_SHARE) return null
  return marked >= of
    ? 'All of the scan is marked as not the part: nothing would be left to model. Take some of it back.'
    : `${pct(Math.floor((1000 * marked) / of) / 1000)} of the scan is marked as not the part: at most ${pct(MAX_MARKED_SHARE)} can be left out. Take some of it back.`
}

// ---- the points to mark on

/**
 * The scan's points as a run opened them, kept for the page to mark: cloud
 * { positions, normals, count } in mm as the scan lies before it is aligned.
 */
export function writeMarkPoints(file, cloud, { scan, mmPer = 1, stretch = null, max = MAX_MARK_POINTS }) {
  const step = Math.max(1, Math.ceil(cloud.count / max))
  const n = Math.ceil(cloud.count / step)
  const per = [0, 1, 2].map((a) => mmPer * (stretch?.[a] ?? 1))
  // A scan far from its origin keeps its digits: float32 holds the way from the first point.
  const origin = [0, 1, 2].map((a) => cloud.positions[a] / per[a])
  const positions = new Float32Array(3 * n)
  const normals = cloud.normals ? new Int8Array(3 * n) : null
  for (let i = 0, j = 0; j < n; i += step, j++) {
    for (let a = 0; a < 3; a++) {
      positions[3 * j + a] = cloud.positions[3 * i + a] / per[a] - origin[a]
      if (normals) normals[3 * j + a] = Math.round(127 * cloud.normals[3 * i + a])
    }
  }
  writeFileAtomic(file, packPoints({ v: 1, scan, step, total: cloud.count, origin, spacing: spacingOf(positions, n) }, { positions, normals }))
  return n
}

const readPoints = (file) => unpackPoints(fs.readFileSync(file))

/** Beside scan-points.ply as a run writes it: the frame its points lie in and the scan's print. Written after them, so never of other points. A run with marks has none: its points lack what was left out. */
export function noteScanPoints(dir, { frame, scan }) {
  if (frame && scan) writeFileAtomic(path.join(dir, SCAN_POINTS_NOTE), JSON.stringify({ frame, scan }))
}

/** The points about to be written anew: the last ones go with their note, and what was made of them — but the points a run with marks has just kept (marked). */
export function forgetScanPoints(dir, { marked = false } = {}) {
  for (const f of [SCAN_POINTS_NOTE, 'scan-points.ply', ...(marked ? [] : [MARK_POINTS])]) fs.rmSync(path.join(dir, f), { force: true })
}

/**
 * The points to mark, made when they are first asked for, of a run that left
 * nothing out: its own points (scan-points.ply, written in its axes for the 3D
 * view), turned and moved back to how the file lay. A run pays nothing for
 * them. False where its points, or what they lie in (noteScanPoints), are not
 * kept; a run with marks keeps its own, whole, before it cuts them off.
 */
export function makeMarkPoints(dir, read) {
  const from = path.join(dir, 'scan-points.ply')
  let note
  try {
    note = JSON.parse(fs.readFileSync(path.join(dir, SCAN_POINTS_NOTE), 'utf8'))
  } catch {
    return false
  }
  const { frame, scan } = note ?? {}
  if (!frame?.rotation || !frame.translation || typeof scan !== 'string' || !fs.existsSync(from)) return false
  const { rotation: r, translation: t } = frame
  const cloud = read(from)
  const back = (v, move) => {
    if (!v) return null
    const out = new Float64Array(v.length)
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i] - move[0]
      const y = v[i + 1] - move[1]
      const z = v[i + 2] - move[2]
      for (let k = 0; k < 3; k++) out[i + k] = r[k] * x + r[3 + k] * y + r[6 + k] * z
    }
    return out
  }
  if (!cloud?.count) return false
  writeMarkPoints(path.join(dir, MARK_POINTS), { positions: back(cloud.positions, t), normals: back(cloud.normals, [0, 0, 0]), count: cloud.count }, { scan, mmPer: frame.mmPerUnit, stretch: frame.stretch ?? null })
  return true
}

/** The marks kept with a job: { header, positions, flags } in the file's coordinates, or null for none (or a damaged file). */
export function readMarks(dir) {
  const file = path.join(dir, MARKS)
  if (!fs.existsSync(file)) return null
  try {
    const { header, positions, bits } = readPoints(file)
    if (!bits) return null
    return { header, positions, flags: unpackBits(bits, header.points) }
  } catch {
    return null
  }
}

/** A run's frame without its size: the kept points in the file's units turned and moved as the part lies. */
export function pointsInRun({ header, positions }, frame) {
  const o = header.origin
  // toRun is linear but for the move: worked out once from four points, not once a point.
  const at = (p) => toRun([o[0] + p[0], o[1] + p[1], o[2] + p[2]], frame)
  const t = at([0, 0, 0])
  const c = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => at(e).map((v, i) => v - t[i]))
  const out = new Float32Array(positions.length)
  for (let i = 0; i < out.length; i += 3) {
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]]
    for (let k = 0; k < 3; k++) out[i + k] = c[0][k] * x + c[1][k] * y + c[2][k] * z + t[k]
  }
  return out
}

/**
 * What the page is given to mark, in a run's axes: the points, their normals
 * turned as the part is, and the marks made so far. Null when no run has kept
 * the points. Up to seconds on a large scan marked before: run in a worker
 * (scanwork.js markViewApart).
 */
export function markView(dir, frame) {
  const file = path.join(dir, MARK_POINTS)
  if (!fs.existsSync(file)) return null
  const pts = readPoints(file)
  const positions = pointsInRun(pts, frame)
  let normals = null
  if (pts.normals) {
    normals = new Int8Array(pts.normals.length)
    const r = frame.rotation
    for (let i = 0; i < normals.length; i += 3) {
      for (let k = 0; k < 3; k++) normals[i + k] = Math.max(-127, Math.min(127, Math.round(r[3 * k] * pts.normals[i] + r[3 * k + 1] * pts.normals[i + 1] + r[3 * k + 2] * pts.normals[i + 2])))
    }
  }
  const kept = readMarks(dir)
  const fits = kept && kept.header.scan === pts.header.scan
  const flags = fits ? labelsOf(kept, inFileOf(pts), pts.header) : new Uint8Array(pts.header.points)
  return packPoints({ scan: pts.header.scan, total: pts.header.total, spacing: pts.header.spacing * frame.mmPerUnit, cleared: Boolean(kept) && !fits }, { positions, normals, bits: packBits(flags) })
}

const inFileOf = ({ header, positions }) => {
  const out = new Float64Array(positions.length)
  for (let i = 0; i < out.length; i++) out[i] = positions[i] + header.origin[i % 3]
  return out
}

// ---- the marks the page sends

/**
 * The marks as the page sends them, { scan, points, marks: base64, a bit a
 * point }, checked against the points kept and kept with them. Returns
 * { scan, marked, of, at } for the job; null clears them.
 */
export function keepMarks(dir, input) {
  const file = path.join(dir, MARKS)
  if (input === null) {
    fs.rmSync(file, { force: true })
    return null
  }
  const refuse = (text, status = 400) => Object.assign(new Error(text), { status })
  if (typeof input !== 'object' || Array.isArray(input)) throw refuse('The marks are not as the page sends them.')
  if (typeof input.marks !== 'string' || !Number.isInteger(input.points) || typeof input.scan !== 'string') throw refuse('The marks need the scan they were made on, its count of points, and the marks.')
  if (input.points < 1 || input.points > MAX_MARK_POINTS) throw refuse(`At most ${MAX_MARK_POINTS.toLocaleString('en')} points can be marked.`)
  const bytes = Math.ceil(input.points / 8)
  if (input.marks.length !== 4 * Math.ceil(bytes / 3) || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.marks)) throw refuse('The marks are not a bit for each point.')
  const bits = new Uint8Array(Buffer.from(input.marks, 'base64'))
  if (bits.length !== bytes) throw refuse('The marks are not a bit for each point.')
  const from = path.join(dir, MARK_POINTS)
  if (!fs.existsSync(from)) throw refuse('The scan’s points are not kept for this part: run it again, then mark them.')
  const pts = readPoints(from)
  if (pts.header.scan !== input.scan || pts.header.points !== input.points) throw refuse('The marks were made on another scan: open the brush again and mark this one.', 409)
  const flags = unpackBits(bits, input.points)
  const marked = countOf(flags)
  if (!marked) {
    fs.rmSync(file, { force: true })
    return null
  }
  const much = tooMuch(marked, input.points)
  if (much) throw refuse(much)
  writeFileAtomic(file, packPoints({ v: 1, scan: input.scan, step: pts.header.step, total: pts.header.total, origin: pts.header.origin, marked }, { positions: pts.positions, bits: packBits(flags) }))
  return { scan: input.scan, marked, of: input.points, at: new Date().toISOString() }
}

// ---- the marks carried to every point of the scan

/** The nearest of the points to any place: a k-d tree over them, its middle points in an array (no nodes). */
export function nearestTree(P, n = P.length / 3) {
  const order = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[i] = i
  const axisOf = new Uint8Array(n)
  // Each stretch lo..hi split at its middle along its longest side, found by quickselect.
  const todo = [[0, n - 1]]
  while (todo.length) {
    const [lo, hi] = todo.pop()
    if (hi <= lo) continue
    let axis = 0
    let widest = -1
    for (let a = 0; a < 3; a++) {
      let min = Infinity
      let max = -Infinity
      for (let i = lo; i <= hi; i++) {
        const v = P[3 * order[i] + a]
        if (v < min) min = v
        if (v > max) max = v
      }
      if (max - min > widest) {
        widest = max - min
        axis = a
      }
    }
    const mid = (lo + hi) >> 1
    let l = lo
    let h = hi
    while (h > l) {
      const pivot = P[3 * order[(l + h) >> 1] + axis]
      let i = l
      let j = h
      while (i <= j) {
        while (P[3 * order[i] + axis] < pivot) i++
        while (P[3 * order[j] + axis] > pivot) j--
        if (i <= j) {
          const s = order[i]
          order[i++] = order[j]
          order[j--] = s
        }
      }
      if (mid <= j) h = j
      else if (mid >= i) l = i
      else break
    }
    axisOf[mid] = axis
    todo.push([lo, mid - 1], [mid + 1, hi])
  }
  const stack = []
  /** The nearest point's number, -1 of none. */
  return (x, y, z) => {
    let best = -1
    let d2 = Infinity
    stack.length = 0
    stack.push(0, n - 1, 0)
    while (stack.length) {
      const off = stack.pop()
      const hi = stack.pop()
      const lo = stack.pop()
      if (hi < lo || off >= d2) continue
      const mid = (lo + hi) >> 1
      const i = order[mid]
      const dx = x - P[3 * i]
      const dy = y - P[3 * i + 1]
      const dz = z - P[3 * i + 2]
      const d = dx * dx + dy * dy + dz * dz
      if (d < d2) {
        d2 = d
        best = i
      }
      const a = axisOf[mid]
      const side = a === 0 ? dx : a === 1 ? dy : dz
      // The far side first on the stack, so the near side is looked at first.
      if (side < 0) stack.push(mid + 1, hi, side * side, lo, mid - 1, off)
      else stack.push(lo, mid - 1, side * side, mid + 1, hi, off)
    }
    return best
  }
}

/**
 * Whether each place (x y z in the file's coordinates) is marked, by the
 * nearest of the kept points: a byte a place. of: how they were numbered, when
 * the places are the kept scan's own ({ step, total }) — then the same place
 * is known at once.
 */
export function labelsOf(kept, places, of = null) {
  const n = places.length / 3
  const out = new Uint8Array(n)
  const { positions, flags, header } = kept
  const o = header.origin
  let reach = 0
  for (let i = 0; i < positions.length; i++) reach = Math.max(reach, Math.abs(positions[i]))
  const same = 1e-6 * reach
  // Which kept point a place would be, if the scan is numbered as it was then.
  const numbered = of && of.total === header.total
  let tree = null
  for (let i = 0; i < n; i++) {
    const x = places[3 * i] - o[0]
    const y = places[3 * i + 1] - o[1]
    const z = places[3 * i + 2] - o[2]
    if (numbered) {
      const j = (i * of.step) / header.step
      if (Number.isInteger(j) && j < header.points && Math.abs(positions[3 * j] - x) <= same && Math.abs(positions[3 * j + 1] - y) <= same && Math.abs(positions[3 * j + 2] - z) <= same) {
        out[i] = flags[j]
        continue
      }
    }
    tree ??= nearestTree(positions)
    out[i] = flags[tree(x, y, z)] ?? 0
  }
  return out
}

/**
 * The points of a scan just opened (cloud, mm, before it is aligned) that the
 * marks kept in dir leave out, by their number. Null without marks.
 */
export function markedOf(dir, cloud, { mmPer = 1, stretch = null } = {}) {
  const kept = readMarks(dir)
  if (!kept) return null
  const per = [0, 1, 2].map((a) => mmPer * (stretch?.[a] ?? 1))
  const places = new Float64Array(3 * cloud.count)
  for (let i = 0; i < places.length; i++) places[i] = cloud.positions[i] / per[i % 3]
  const flags = labelsOf(kept, places, { step: 1, total: cloud.count })
  const out = new Uint32Array(countOf(flags))
  for (let i = 0, j = 0; i < flags.length; i++) if (flags[i]) out[j++] = i
  return out
}

/**
 * A run's part of it, on the scan just opened and at its size, before anything
 * is read off it: with marks, the points kept for the page, and those marked
 * deleted. With none nothing is read (makeMarkPoints).
 * files: the scan's own files, as dropped. work: the points worked over
 * in a worker (scanwork.js markPointsApart). Returns what was left out, {
 * points, of, triangles, sharePct }, { dropped: why } for marks of another
 * scan, or null for no marks. Throws where the marks cannot be followed: a
 * part is never modelled with what was marked still on it.
 */
export async function leaveOutMarked({ dir, files, prepare, mmPer, stretch, triangles = null, call, tryCall, log = () => {}, signal, work }) {
  // The points an earlier run or the page kept are of that run's scan: made again when asked for.
  fs.rmSync(path.join(dir, MARK_POINTS), { force: true })
  if (!prepare?.marks) return null
  const scan = scanPrint(files)
  if (prepare.marks.scan !== scan) return { dropped: 'The marks made with the brush or the lasso were on another scan: they were not used, and are cleared. Mark this scan in Prepare.' }
  const ply = path.join(dir, 'mark-scan.ply')
  const look = async () => {
    const got = await tryCall('export_cloud', { format: 'ply', path: ply }, { quiet: true })
    if (!got || !fs.existsSync(ply)) return null
    try {
      return await work({ ply, dir, scan, mmPer, stretch }, { signal })
    } finally {
      fs.rmSync(ply, { force: true })
    }
  }
  let found = null
  try {
    found = await look()
  } catch (err) {
    if (err.code === 'cancelled' || signal?.aborted) throw err
    throw new Error(`What was marked as not the part could not be found on the scan (${err.message}). Clear the marks in Prepare, or mark them again.`, { cause: err })
  }
  if (!found?.vertices) throw new Error('What was marked as not the part could not be found on the scan. Clear the marks in Prepare, or mark them again.')
  const { vertices, count } = found
  if (!vertices.length) return { points: 0, of: count, triangles: 0, sharePct: 0 }
  const much = tooMuch(vertices.length, count)
  if (much) throw new Error(much)
  // By number, so the numbers must be those of the mesh the cut is made on.
  const inspect = (await call('mesh_inspect', {})).json
  if (inspect?.working !== 'scan' || inspect.vertices !== count) throw new Error('What was marked as not the part could not be matched to the scan as opened. Clear the marks in Prepare, or mark them again.')
  const before = inspect.triangles ?? triangles
  await call('mesh_delete_marked', { region: { vertices: Array.from(vertices) } })
  await call('mesh_use_edited', {})
  const after = (await call('session_state', {})).json?.scan?.triangles ?? null
  const out = { points: vertices.length, of: count, triangles: before && after ? before - after : null, left: after, sharePct: Number(((100 * vertices.length) / count).toFixed(1)) }
  log(`Prepare: ${out.points.toLocaleString('en')} of ${count.toLocaleString('en')} points (${out.sharePct} %) marked as not the part left out`)
  return out
}

/** What was left out, as the run's record says it. */
export const describeMarked = (m) => ({
  step: `left out ${m.points.toLocaleString('en')} of the scan's ${m.of.toLocaleString('en')} points (${m.sharePct} %${m.triangles ? `, ${m.triangles.toLocaleString('en')} triangles` : ''}), marked with the brush or lasso`,
  note: 'marked in Prepare the scan as not the part: omitted, not measured against; where it hid the part, the surface is inferred',
})

/** How far apart the points lie (three in four of a sample at most this far from the next): what the page draws them by. */
export function spacingOf(positions, n) {
  const step = Math.max(2, Math.floor(n / 2000))
  // A sample, each asked for its nearest among the rest: among all of them it would find itself.
  const rest = new Float32Array(3 * (n - Math.ceil(n / step)))
  for (let i = 0, j = 0; i < n; i++) if (i % step) rest.set(positions.subarray(3 * i, 3 * i + 3), 3 * j++)
  if (!rest.length) return 1
  const near = nearestTree(rest)
  const d = []
  for (let i = 0; i < n; i += step) {
    const k = near(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
    d.push(Math.hypot(rest[3 * k] - positions[3 * i], rest[3 * k + 1] - positions[3 * i + 1], rest[3 * k + 2] - positions[3 * i + 2]))
  }
  d.sort((a, b) => a - b)
  return d[Math.floor(0.75 * d.length)] || 1
}
