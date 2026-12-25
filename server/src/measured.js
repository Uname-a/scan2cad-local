// SPDX-License-Identifier: AGPL-3.0-only
// What a person asks to have measured on a scan checked against its CAD part
// (CAPTURE.md Y48, Y94), read from what the check itself kept: the scan's
// points in the part's coordinates with their distance from it
// (deviation-scan.ply), their normals (scan-points.ply), and the part's faces
// (faces.bin, stepfaces.js). No engine: a place clicked is read at once, and
// a run, a plan and a click read it by the same rule.
//
//   a point   its nominal place, the scan met along the normal there; clicked,
//             typed or from a CSV, one kind of record (points.js)
//   a face    one or more faces of the CAD part: the share of the scan on them
//             within their own tolerance
//   a size    a diameter, or the distance or angle of two faces, fitted to the
//             scan (featurefit.js) and held to its limits
//
// Each has its own ± (95 in 100), and it is this that decides "cannot be told".
//
// The scan lies as the best fit laid it, or, where three datums are picked
// (ROADMAP B7, datums.js), as they set it: then all of this, and the share of
// the whole scan within its tolerance, is read from there, and each ± has the
// datums' own in it.

import fs from 'node:fs'
import path from 'node:path'
import { outline, parseFaces } from '../public/facemesh.js'
import { writeFileAtomic } from './atomic.js'
import { DEPTHS, ENOUGH, alongCut, cutElement, cutIn, ontoCut, piecesOf, wayOf } from './cuts.js'
import { LETTERS, datumRules, laidBy, moveSize, moved, setBy, turned } from './datums.js'
import { readDeviationPly } from './deviation.js'
import { across, along, angleBetween, axisAt, fitElement, independentOf, limitVerdict, meetsAt, moveRow, planeAt, planeHit, readSize, scatterOf, sizeOf, spread, unit, weigh } from './featurefit.js'
import { lengthOf, middleOff, slotsIn } from './slots.js'
import { PASS_PCT, errorWith, scannerCheck } from './inspect.js'
import { SEARCH_MM, nearestOn, triangleTree } from './livemeasure.js'
import { FEWEST, RADIUS, WIDEST, readPoint } from './points.js'
import { readCloudPly } from './scancheck.js'
import { PLANES } from './sections.js'
import { createHash } from 'node:crypto'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const round = (v, d = 4) => Number(v.toFixed(d)) + 0
const at3 = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]]

/** Vertices facing more than this far from a point's normal are another side of the part. */
const FACING = Math.cos((60 * Math.PI) / 180)
/** How far round a point its scatter is read, mm: neighbours err together over more than the patch it is read from. */
const AROUND = 6
/** The most vertices that is read from. */
const AROUND_MOST = 2500
/** The most points of a whole scan its datums' own ± is worked out at. */
const WHOLE_POINTS = 60000
/** The most points a face's share is counted on. */
const FACE_POINTS = 60000
/** A face's edges as made are broken or rounded: this far from them, mm at most, is left out of a fit. */
const EDGE = 0.5

// ------------------------------------------------------------ the part's faces

/** faces.bin read (facemesh.js parseFaces), with a tree over its triangles. */
export function readFaces(file) {
  const b = fs.readFileSync(file)
  const f = parseFaces(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const soup = new Float32Array(3 * f.indices.length)
  for (let i = 0; i < f.indices.length; i++) soup.set(f.positions.subarray(3 * f.indices[i], 3 * f.indices[i] + 3), 3 * i)
  return { ...f, soup, tree: triangleTree(soup) }
}

/** What a face is known by, for it to be found again in another STEP of the part: kept with a plan. */
export const signatureOf = (f) => ({ kind: f.kind, at: f.at, way: f.way, area: f.area, ...(f.radius ? { radius: f.radius } : {}) })

/**
 * The face a signature is of, its number among faces, or −1: of the same kind, in the same place facing the same way,
 * about as large. Its own number first (index), so a part unchanged is found at once.
 */
export function findFace(faces, sig, index = -1) {
  const fits = (f) => f && f.kind === sig.kind && Math.hypot(...sub(f.at, sig.at)) <= 0.05 && dot(f.way, sig.way) > 0.999 * Math.hypot(...f.way) * Math.hypot(...sig.way) - 1e-6 && Math.abs(f.area - sig.area) <= Math.max(0.05, 0.01 * sig.area) && Math.abs((f.radius ?? 0) - (sig.radius ?? 0)) <= 0.005
  if (fits(faces[index])) return index
  return faces.findIndex(fits)
}

/** Each triangle of some faces: its corners. */
function* trianglesOf(part, which) {
  for (const i of which) {
    const [from, count] = part.faces[i].tris
    for (let t = from; t < from + count; t++) yield [0, 1, 2].map((k) => at3(part.soup, 3 * t + k))
  }
}

/** The way a symmetric 3×3 matrix is weakest (its smallest eigenvector), by turning it diagonal. */
function weakest(m) {
  const a = m.map((r) => [...r])
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 40; sweep++) {
    let off = 0
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      off += Math.abs(a[p][q])
      if (Math.abs(a[p][q]) < 1e-15) continue
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (let k = 0; k < 3; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]]
      for (let k = 0; k < 3; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]]
      for (let k = 0; k < 3; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]]
    }
    if (off < 1e-14) break
  }
  const i = [0, 1, 2].reduce((x, y) => (a[y][y] < a[x][x] ? y : x))
  return unit(v.map((r) => r[i]))
}

/**
 * The flat or round surface some faces of the part lie on together, as the drawing has it (featurefit.js): exact, from
 * their triangles' corners, which lie on it. { why } where they are not one: 'kind', 'apart'.
 */
export function elementOf(part, which) {
  const kinds = new Set(which.map((i) => part.faces[i]?.kind))
  const [kind] = kinds
  if (!which.length || kinds.size !== 1 || !['plane', 'cylinder', 'cone', 'sphere'].includes(kind)) return { why: 'kind' }
  const tris = [...trianglesOf(part, which)].map(([a, b, c]) => {
    const n = cross(sub(b, a), sub(c, a))
    const area = Math.hypot(...n) / 2
    return { a, b, c, n: area > 0 ? unit(n) : [0, 0, 0], area, mid: scale(add(a, add(b, c)), 1 / 3) }
  })
  const area = tris.reduce((s, t) => s + t.area, 0)
  if (!(area > 0)) return { why: 'kind' }
  const mean = (f) => scale(tris.reduce((s, t) => add(s, scale(f(t), t.area)), [0, 0, 0]), 1 / area)
  const at = mean((t) => t.mid)
  if (kind === 'plane') {
    const n = unit(mean((t) => t.n))
    // One plane, facing one way.
    if (tris.some((t) => t.area > 1e-6 && (dot(t.n, n) < 0.9999 || Math.abs(dot(sub(t.mid, at), n)) > 0.01))) return { why: 'apart' }
    return { kind, n, at, area }
  }
  if (kind === 'sphere' || kind === 'cone') return { ...(kind === 'sphere' ? ballOf : coneOf)(part, which, tris, at), area }
  // Every triangle of a round face runs along its axis: the axis is the one way none of them faces.
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => tris.reduce((s, t) => s + t.area * t.n[i] * t.n[j], 0) / area))
  const axis = weakest(m)
  const [u, v] = across(axis)
  // The circle through the corners seen along it.
  const s = Array.from({ length: 3 }, () => [0, 0, 0])
  const b = [0, 0, 0]
  let [lo, hi] = [Infinity, -Infinity]
  for (const t of tris)
    for (const p of [t.a, t.b, t.c]) {
      const d = sub(p, at)
      const row = [dot(d, u), dot(d, v), 1]
      const y = row[0] ** 2 + row[1] ** 2
      for (let i = 0; i < 3; i++) {
        b[i] += row[i] * y
        for (let j = 0; j < 3; j++) s[i][j] += row[i] * row[j]
      }
      const z = dot(d, axis)
      lo = Math.min(lo, z)
      hi = Math.max(hi, z)
    }
  const c = solve3(s, b)
  if (!c) return { why: 'apart' }
  const [x, y] = [c[0] / 2, c[1] / 2]
  const radius = Math.sqrt(c[2] + x * x + y * y)
  const centre = add(at, add(add(scale(u, x), scale(v, y)), scale(axis, (lo + hi) / 2)))
  // Two holes, or two sizes of one, are not one round face.
  for (const i of which) if (Math.abs((part.faces[i].radius ?? radius) - radius) > 0.01) return { why: 'apart' }
  const out = tris.reduce((q, t) => q + t.area * Math.sign(dot(t.n, sub(t.mid, add(centre, scale(axis, dot(sub(t.mid, centre), axis)))))), 0)
  return { kind, axis, at: centre, radius, side: out < 0 ? 'bore' : 'boss', area, tall: hi - lo }
}

/** The corners of some faces with the way the surface faces at each, by its triangles outward: [{ p, n }]. */
function cornersOf(part, which) {
  const out = []
  for (const i of which) {
    const [from, count] = part.faces[i].tris
    for (let t = from; t < from + count; t++) for (let k = 0; k < 3; k++) out.push({ p: at3(part.soup, 3 * t + k), n: at3(part.normals, part.indices[3 * t + k]) })
  }
  return out
}
/** Least squares for three unknowns: rows [[a, b, c], y]. */
const least3 = (rows) => solve3([0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((s, [r]) => s + r[i] * r[j], 0))), [0, 1, 2].map((i) => rows.reduce((s, [r, y]) => s + r[i] * y, 0)))
/** How far a corner may stand off the ball or cone it is taken to be on, mm. */
const OFF = 0.01

/** A ball by its corners: each one's own line inward meets the others in the middle. */
function ballOf(part, which, tris, mid) {
  const all = cornersOf(part, which)
  // |p − c|² = r², from the corners' own mean place: linear in c once their mean is taken out.
  const ds = all.map(({ p }) => sub(p, mid))
  const m2 = ds.reduce((s, d) => s + dot(d, d), 0) / ds.length
  const m1 = scale(ds.reduce(add, [0, 0, 0]), 1 / ds.length)
  const c = least3(ds.map((d) => [scale(sub(d, m1), 2), dot(d, d) - m2]))
  if (!c) return { why: 'apart' }
  const radius = Math.sqrt(ds.reduce((s, d) => s + dot(sub(d, c), sub(d, c)), 0) / ds.length)
  if (ds.some((d) => Math.abs(Math.hypot(...sub(d, c)) - radius) > OFF)) return { why: 'apart' }
  const at = add(mid, c)
  return { kind: 'sphere', at, radius, side: tris.reduce((s, t) => s + t.area * dot(t.n, unit(sub(t.mid, at))), 0) < 0 ? 'bore' : 'boss' }
}

/** A cone by its corners: every way it faces leans the same from its axis, and every tangent plane goes through its tip. */
function coneOf(part, which, tris, mid) {
  const all = cornersOf(part, which)
  const mean = scale(all.reduce((s, { n }) => add(s, n), [0, 0, 0]), 1 / all.length)
  const spreadOf = [0, 1, 2].map((i) => [0, 1, 2].map((j) => all.reduce((s, { n }) => s + (n[i] - mean[i]) * (n[j] - mean[j]), 0) / all.length))
  let axis = weakest(spreadOf)
  const tip = least3(all.map(({ p, n }) => [n, dot(n, sub(p, mid))]))
  if (!tip) return { why: 'apart' }
  // Wider along its axis from the tip.
  if (dot(sub(all[0].p, add(mid, tip)), axis) < 0) axis = scale(axis, -1)
  let [rr, zz, lo, hi, far] = [0, 0, Infinity, -Infinity, 0]
  const seen = all.map(({ p }) => {
    const d = sub(p, add(mid, tip))
    const z = dot(d, axis)
    const r = Math.hypot(...sub(d, scale(axis, z)))
    rr += r * z
    zz += z * z
    lo = Math.min(lo, z)
    hi = Math.max(hi, z)
    return [r, z]
  })
  const slope = rr / zz
  for (const [r, z] of seen) far = Math.max(far, Math.abs(r - slope * z))
  if (!(slope > 1e-4) || lo < 0 || far > OFF) return { why: 'apart' }
  const z = (lo + hi) / 2
  const at = add(add(mid, tip), scale(axis, z))
  const out = tris.reduce((s, t) => s + t.area * dot(t.n, unit(sub(t.mid, add(at, scale(axis, dot(sub(t.mid, at), axis)))))), 0)
  return { kind: 'cone', axis, at, radius: slope * z, slope, side: out < 0 ? 'bore' : 'boss', tall: hi - lo }
}

function solve3(m, b) {
  const det = (q) => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0])
  const d = det(m)
  if (!(Math.abs(d) > 1e-12)) return null
  return [0, 1, 2].map((i) => det(m.map((r, k) => r.map((v, j) => (j === i ? b[k] : v)))) / d)
}

const ROUND = new Set(['cylinder', 'cone', 'sphere'])
/** Round faces picked, with the rest of the same round (a kernel writes a hole as two halves): its faces, in order. */
export function wholeRound(part, which) {
  const out = new Set(which)
  const queue = [...which]
  while (queue.length) {
    const i = queue.pop()
    const f = part.faces[i]
    if (!ROUND.has(f?.kind)) continue
    for (const j of f.meets) {
      if (out.has(j) || part.faces[j].kind !== f.kind || Math.abs((part.faces[j].radius ?? 0) - (f.radius ?? 0)) > 1e-3) continue
      const e = elementOf(part, [...out, j])
      if (!e.why) {
        out.add(j)
        queue.push(j)
      }
    }
  }
  return [...out].sort((a, b) => a - b)
}

// ------------------------------------------------------------ the scan on them

/** The run's scan: its points, their distance from the part, their normals where the same points were kept with theirs. */
export function readScan(dir) {
  const s = readDeviationPly(path.join(dir, 'deviation-scan.ply'))
  let normals = null
  try {
    const c = readCloudPly(path.join(dir, 'scan-points.ply'))
    if (c.count === s.count && [0, c.count >> 1, c.count - 1].every((i) => Math.hypot(...sub(at3(c.positions, i), at3(s.positions, i))) < 1e-3)) normals = c.normals
  } catch {
    /* without: by nearness alone */
  }
  return { count: s.count, positions: s.positions, values: s.values, normals }
}

/** What a reading kept beside the scan is of: the scan's file and the faces', as they stand. */
const stampOf = (dir) =>
  ['deviation-scan.ply', 'faces.bin'].flatMap((f) => {
    const s = fs.statSync(path.join(dir, f))
    return [s.size, Math.round(s.mtimeMs)]
  })

/** Which face each of the scan's points lies on, −1 where none is within reach; kept beside the scan (scan-faces.bin) while both files stand (stamp: what they are). */
export function facesUnder(dir, scan, part, stamp = stampOf(dir)) {
  const file = path.join(dir, 'scan-faces.bin')
  const head = Float64Array.from([1, scan.count, part.faces.length, ...stamp])
  try {
    const b = fs.readFileSync(file)
    const a = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
    if (a.byteLength === head.byteLength + 4 * scan.count && new Float64Array(a, 0, head.length).every((v, i) => v === head[i])) return new Int32Array(a, head.byteLength)
  } catch {
    /* read now */
  }
  const of = new Int32Array(scan.count).fill(-1)
  for (let i = 0; i < scan.count; i++) {
    if (Number.isNaN(scan.values[i])) continue
    const hit = nearestOn(part.tree, at3(scan.positions, i), scan.normals && at3(scan.normals, i))
    if (hit) of[i] = part.faceOf[hit.triangle]
  }
  writeFileAtomic(file, Buffer.concat([Buffer.from(head.buffer), Buffer.from(of.buffer)]))
  return of
}

/** How far a place is from the line round some faces, mm: asked of many places, its segments sorted into cells once. */
function edgeOf(part, which, reach) {
  const ends = outline(part, which)
  const cell = Math.max(reach, 1)
  const cells = new Map()
  const key = (x, y, z) => (x + 100000) * 4e10 + (y + 100000) * 200000 + z + 100000
  const floor = (p) => p.map((v) => Math.floor(v / cell))
  for (let s = 0; s + 5 < ends.length; s += 6) {
    const a = at3(ends, s / 3)
    const b = at3(ends, s / 3 + 1)
    const n = Math.max(1, Math.ceil((2 * Math.hypot(...sub(b, a))) / cell))
    // Into the cells about it as well, so that a place asks its own alone.
    const in1 = new Set()
    for (let i = 0; i <= n; i++) {
      const c = floor(add(a, scale(sub(b, a), i / n)))
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) in1.add(key(c[0] + x, c[1] + y, c[2] + z))
    }
    for (const k of in1) (cells.get(k) ?? cells.set(k, []).get(k)).push([a, b])
  }
  return (p) => {
    let best = Infinity
    for (const [a, b] of cells.get(key(...floor(p))) ?? []) {
      const d = sub(b, a)
      const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1)))
      best = Math.min(best, Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]))
    }
    return best
  }
}

/** Places spread evenly over some faces, some 300 of them: { places, spacing }. */
function spreadOver(part, which) {
  const area = which.reduce((s, i) => s + part.faces[i].area, 0)
  const spacing = Math.sqrt(area / 300) || 1
  const places = []
  let owed = 0
  for (const [a, b, c] of trianglesOf(part, which)) {
    const u = sub(b, a)
    const v = sub(c, a)
    owed += Math.hypot(...cross(u, v)) / 2 / (spacing * spacing)
    const n = Math.floor(owed)
    owed -= n
    for (let k = 0; k < n; k++) {
      // Evenly in a triangle, by the golden ratio's two companions.
      let [x, y] = [((k + 0.5) * 0.7548776662) % 1, ((k + 0.5) * 0.569840291) % 1]
      if (x + y > 1) [x, y] = [1 - x, 1 - y]
      places.push(add(a, add(scale(u, x), scale(v, y))))
    }
  }
  return { places, spacing }
}

/** The share of some faces with scan on them, 0 to 100. feet: where the scan's points on them lie on the part. */
function seenShare(part, which, feet) {
  const { places, spacing } = spreadOver(part, which)
  if (!places.length || !feet.length) return 0
  const cell = 1.5 * spacing
  const cells = new Map()
  for (const f of feet) {
    const k = f.map((v) => Math.floor(v / cell)).join()
    ;(cells.get(k) ?? cells.set(k, []).get(k)).push(f)
  }
  let seen = 0
  for (const p of places) {
    const c = p.map((v) => Math.floor(v / cell))
    let hit = false
    for (let x = -1; x <= 1 && !hit; x++) for (let y = -1; y <= 1 && !hit; y++) for (let z = -1; z <= 1 && !hit; z++) hit = (cells.get([c[0] + x, c[1] + y, c[2] + z].join()) ?? []).some((f) => Math.hypot(...sub(f, p)) <= cell)
    if (hit) seen++
  }
  return round((100 * seen) / places.length, 1)
}

/** Which of the scan's points lie on some faces, in order: sorted by face once for all that is asked. */
function pointsOf(ctx, which) {
  if (!ctx.byFace) {
    const { of } = ctx
    ctx.byFace = ctx.part.faces.map(() => [])
    for (let i = 0; i < of.length; i++) if (of[i] >= 0) ctx.byFace[of[i]].push(i)
  }
  const lists = [...new Set(which)].map((f) => ctx.byFace[f])
  return lists.length === 1 ? lists[0] : lists.flat().sort((a, b) => a - b)
}

/**
 * The scan's points on some faces: { values, positions, feet, seenPct }; those that hang over the faces' own edge (a
 * corner's round, the next wall) left out. margin: also those within so far of it.
 */
function scanOn(ctx, which, { margin = 0, most = FACE_POINTS } = {}) {
  const { scan, part } = ctx
  const idx = pointsOf(ctx, which)
  const step = Math.max(1, Math.ceil(idx.length / most))
  const far = edgeOf(part, which, Math.max(margin, 0.01))
  const values = []
  const positions = []
  const feet = []
  const normals = []
  for (let j = 0; j < idx.length; j += step) {
    const i = idx[j]
    const p = at3(scan.positions, i)
    const hit = nearestOn(part.tree, p, scan.normals && at3(scan.normals, i))
    if (!hit || far(hit.foot) <= Math.max(margin, 1e-3)) continue
    values.push(scan.values[i])
    positions.push(...p)
    feet.push(hit.foot)
    if (ctx.laid) normals.push(normalUnder(part, hit))
  }
  return { values, positions, feet, normals, seenPct: seenShare(part, which, feet) }
}

// ------------------------------------------------------------ set by datums

/** The surface's own way under a place on it (nearestOn's hit): its corners' normals, by how near each is. */
function normalUnder(part, hit) {
  const [a, b, c] = [0, 1, 2].map((k) => part.indices[3 * hit.triangle + k])
  const [A, B, C] = [a, b, c].map((i) => at3(part.positions, i))
  const n = cross(sub(B, A), sub(C, A))
  const l2 = dot(n, n)
  const w = l2 > 0 ? [dot(cross(sub(C, B), sub(hit.foot, B)), n) / l2, dot(cross(sub(A, C), sub(hit.foot, C)), n) / l2] : [1, 0]
  return unit(add(add(scale(at3(part.normals, a), w[0]), scale(at3(part.normals, b), w[1])), scale(at3(part.normals, c), 1 - w[0] - w[1])))
}

/** The scan moved as one piece: its places and the ways they face; values and of still to be read. */
const carry = (scan, move) => {
  const [positions, normals] = [new Float32Array(3 * scan.count), scan.normals && new Float32Array(3 * scan.count)]
  for (let i = 0; i < scan.count; i++) {
    positions.set(moved(move, at3(scan.positions, i)), 3 * i)
    if (normals) normals.set(turned(move, at3(scan.normals, i)), 3 * i)
  }
  return { count: scan.count, positions, normals }
}

/**
 * The scan read again where a move has put it: each point's distance from the part and its face. The part's triangles
 * stand a little off a round face, the engine's readings do not: a point still over the face it was over is read by
 * those and by how far it has gone from the surface since, by the way that faces before and after.
 */
function readAgain(scan, of, part, move) {
  const now = carry(scan, move)
  const values = new Float32Array(scan.count).fill(NaN)
  const under = new Int32Array(scan.count).fill(-1)
  for (let i = 0; i < scan.count; i++) {
    const p = at3(now.positions, i)
    const hit = nearestOn(part.tree, p, now.normals && at3(now.normals, i))
    if (!hit) continue
    under[i] = part.faceOf[hit.triangle]
    values[i] = hit.d
    if (Number.isNaN(scan.values[i]) || under[i] !== of[i]) continue
    const from = at3(scan.positions, i)
    const was = nearestOn(part.tree, from, scan.normals && at3(scan.normals, i))
    if (was) values[i] = scan.values[i] + dot(sub(p, from), add(normalUnder(part, was), normalUnder(part, hit))) / 2
  }
  return { scan: { ...now, values }, of: under }
}

/** The three datums' faces in the part as it is: { groups: [{ which, element }] }, or { gone: [letters] } or { why, which } (datums.js). */
function datumsOn(part, datums) {
  const found = datums.map((d) => facesOf(part, d.faces))
  if (found.some((f) => f.gone)) return { gone: LETTERS.filter((_, i) => found[i].gone) }
  const groups = found.map(({ which }) => ({ which, element: elementOf(part, which) }))
  const odd = groups.findIndex((g) => g.element.why)
  if (odd >= 0) return { why: groups[odd].element.why, which: odd }
  const { rules, why, which } = datumRules(groups.map((g) => g.element))
  return why ? { why, which } : { groups, rules }
}

/**
 * The scan set by its datums: { ctx, move, laid, seen } with ctx the scan as it lies now, or { gone } or { missing }, letters.
 * Where it lies is kept beside it (scan-datums.bin) while the datums and both files stand.
 */
function setOn(dir, ctx, datums) {
  const at = datumsOn(ctx.part, datums)
  if (at.gone) return at
  if (at.why) return { why: at.why, letter: LETTERS[at.which] }
  const { scan, part } = ctx
  const file = path.join(dir, 'scan-datums.bin')
  const mark1 = createHash('sha256').update(JSON.stringify(at.groups.map((g) => g.which))).digest().readUInt32LE(0)
  const head = [2, scan.count, part.faces.length, ...stampOf(dir), mark1]
  const on = (c) => at.groups.map((g) => scanOn(c, g.which, { margin: marginOf(part, g.which), most: 20000 }))
  const letters = (missing) => ({ missing: missing.map((i) => LETTERS[i]) })
  let now = null
  let move = null
  try {
    const b = fs.readFileSync(file)
    const a = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
    const h = new Float64Array(a, 0, head.length + 12)
    if (a.byteLength === h.byteLength + 8 * scan.count && head.every((v, i) => v === h[i])) {
      const m = [...h.subarray(head.length)]
      move = { R: [m.slice(0, 3), m.slice(3, 6), m.slice(6, 9)], t: m.slice(9) }
      now = { scan: { ...carry(scan, move), values: new Float32Array(a, h.byteLength, scan.count) }, of: new Int32Array(a, h.byteLength + 4 * scan.count, scan.count) }
    }
  } catch {
    /* read now */
  }
  if (!now) {
    // The points on each datum are chosen as the scan lies: set, and chosen again, until it moves no more.
    let got = on(ctx)
    for (let round = 0; round < 4; round++) {
      const set = setBy(at.groups.map((g) => g.element), got.map((s) => Float64Array.from(s.positions)))
      if (set.missing) return letters(set.missing)
      const step = moveSize(set.move, ctx.corners).mm
      if (round && step < 0.002) break
      move = move ? { R: set.move.R.map((r) => [0, 1, 2].map((j) => r[0] * move.R[0][j] + r[1] * move.R[1][j] + r[2] * move.R[2][j])), t: moved(set.move, move.t) } : set.move
      now = readAgain(scan, ctx.of, part, move)
      if (step < 0.02) break
      got = on({ ...ctx, scan: now.scan, of: now.of, byFace: null })
    }
    writeFileAtomic(file, Buffer.concat([Buffer.from(Float64Array.from([...head, ...move.R.flat(), ...move.t]).buffer), Buffer.from(now.scan.values.buffer), Buffer.from(now.of.buffer)]))
  }
  const set = { part, mid: ctx.mid, corners: ctx.corners, check: ctx.check, normalAt: ctx.normalAt, scan: now.scan, of: now.of, fits: new Map() }
  const got = on(set)
  const fits = got.map((s, i) => fitElement(at.groups[i].element, Float64Array.from(s.positions)))
  const missing = fits.flatMap((f, i) => (f ? [] : [i]))
  if (missing.length) return letters(missing)
  set.laid = laidBy(at.rules, fits)
  if (!set.laid) return letters([1, 2])
  at.groups.forEach((g, i) => set.fits.set(g.which.join(), { fit: fits[i], seenPct: got[i].seenPct }))
  return { ctx: set, move, groups: at.groups, fits, seen: got.map((s) => s.seenPct) }
}

/** What the scan set by its datums reads as a whole, and the datums themselves, for the result (inspect.datums). */
function datumReading({ ctx, move, groups, fits, seen }, T) {
  const { scan, part, corners, check, laid } = ctx
  const off = laid.off(check)
  const rms = Number(check?.rmsMm) || 0
  const every = Math.max(1, Math.ceil(scan.count / WHOLE_POINTS))
  let [n, within, read, low, high, most] = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < scan.count; i++) {
    const d = Math.abs(scan.values[i])
    if (Number.isNaN(d)) continue
    n++
    if (d <= T + 5e-5) within++
    if (i % every) continue
    read++
    const own = off(at3(scan.positions, i), scan.normals ? at3(scan.normals, i) : ctx.normalAt(at3(scan.positions, i)))
    const e = Math.hypot(rms, own)
    most = Math.max(most, own)
    if (d + e <= T + 5e-5) low++
    if (d - e <= T + 5e-5) high++
  }
  const pct = (a, b) => (b ? round((100 * a) / b, 1) : null)
  const size = moveSize(move, corners)
  return {
    set: true,
    list: groups.map((g, i) => ({ letter: LETTERS[i], faces: g.which.length, kind: g.element.kind, ...(g.element.radius ? { radius: round(g.element.radius), side: g.element.side } : {}), at: g.element.at.map((v) => round(v, 3)), face: part.faces[g.which[0]].at, scatterMm: round(fits[i].scatter.sd), n: fits[i].n, seenPct: seen[i] })),
    movedMm: round(size.mm, 3),
    turnedDeg: round(size.deg, 3),
    // The datums' own ± at the place of the scan it is largest.
    u: round(most),
    withinT: pct(within, n),
    lowPct: pct(low, read),
    highPct: pct(high, read),
    T,
  }
}

// ------------------------------------------------------------ the readings

const middleOf = (scan) => {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < scan.count; i++) for (let k = 0; k < 3; k++) {
    const v = scan.positions[3 * i + k]
    if (v < lo[k]) lo[k] = v
    if (v > hi[k]) hi[k] = v
  }
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [0, 1, 2].map((k) => ((c >> k) & 1 ? hi : lo)[k]))
  return { mid: scale(add(lo, hi), 0.5), size: Math.max(...sub(hi, lo)), corners }
}

/** The place on the CAD part nearest to one clicked, and the way it faces there: { at, normal }, or null with none within reach. */
export function nominalAt(part, p, reach = 5) {
  const hit = nearestOn(part.tree, p, null, reach)
  if (!hit) return null
  return { at: hit.foot.map((v) => round(v)), normal: normalUnder(part, hit).map((v) => round(v, 5)), face: part.faceOf[hit.triangle], off: hit.d }
}

/**
 * The scatter of the scan round a point, off a flat trend: { sd, near, length, from } (featurefit.js scatterOf), or null
 * with too few vertices. The patch a point is read from cannot show an error its vertices all share.
 */
function scatterAround({ scan }, at, normal) {
  let which = []
  for (let i = 0; i < scan.count; i++) {
    if (Number.isNaN(scan.values[i])) continue
    const d = sub(at3(scan.positions, i), at)
    if (dot(d, d) > AROUND ** 2 || (scan.normals && dot(at3(scan.normals, i), normal) < FACING)) continue
    which.push(i)
  }
  if (which.length < 30) return null
  const every = Math.ceil(which.length / AROUND_MOST)
  which = which.filter((_, k) => k % every === 0)
  const [u, v] = across(normal)
  const rows = which.map((i) => {
    const d = sub(at3(scan.positions, i), at)
    return [1, dot(d, u), dot(d, v)]
  })
  const m = [0, 1, 2].map((a) => [0, 1, 2].map((b) => rows.reduce((s, r) => s + r[a] * r[b], 0)))
  const trend = solve3(m, [0, 1, 2].map((a) => rows.reduce((s, r, k) => s + r[a] * scan.values[which[k]], 0)))
  if (!trend) return null
  const left = rows.map((r, k) => scan.values[which[k]] - trend[0] - trend[1] * r[1] - trend[2] * r[2])
  const scatter = scatterOf(left, Float64Array.from(which.flatMap((i) => at3(scan.positions, i))), 3)
  return { ...scatter, from: independentOf(which.map((i) => ({ w: 1 / which.length, p: at3(scan.positions, i), n: normal })), scatter) }
}

/**
 * A point read off the scan: its vertices round it that face its way, by how far each stands from the part (so a curved
 * face reads true, where a plane through them would cut its corner), met along the point's normal. A point off the
 * part's surface, or a scan with no readings there, by the plane through them (points.js readPoint).
 */
function pointReading(ctx, p) {
  const { scan, part, check, mid, laid } = ctx
  const on = nominalAt(part, p.at, SEARCH_MM)
  const normal = p.normal ?? on?.normal ?? null
  let near = []
  let radius = RADIUS
  for (; radius <= WIDEST; radius *= 2) {
    near = []
    for (let i = 0; i < scan.count; i++) {
      const o = 3 * i
      const x = scan.positions[o] - p.at[0]
      if (x > radius || x < -radius) continue
      const y = scan.positions[o + 1] - p.at[1]
      const z = scan.positions[o + 2] - p.at[2]
      if (x * x + y * y + z * z > radius * radius) continue
      if (normal && scan.normals && dot(at3(scan.normals, i), normal) < FACING) continue
      near.push(i)
    }
    if (near.length >= FEWEST) break
  }
  if (near.length < FEWEST) return null
  const cos = on && normal ? dot(on.normal, normal) : 0
  const read = on && cos > 0.3 ? near.filter((i) => !Number.isNaN(scan.values[i])) : []
  const way = normal ?? [0, 0, 1]
  if (read.length < FEWEST) {
    if (!scan.normals) return null
    const r = readPoint({ at: p.at, normal }, near.map((i) => at3(scan.positions, i)), near.map((i) => at3(scan.normals, i)))
    if (!r) return null
    const s = { sd: r.scatterMm, near: 0, length: 0 }
    const points = near.map((i) => ({ w: 1 / near.length, p: at3(scan.positions, i), n: way }))
    const own = [{ points, scatter: s, unknowns: 3 }]
    return { ...r, u: (laid ? laid.spread({ own, move: moveRow(way, p.at), check }) : spread(own, { lengthMm: Math.hypot(...sub(p.at, mid)), check })).u }
  }
  // Their distance from the part as it runs across the face, read at the point itself.
  const [u, v] = across(on.normal)
  const rows = read.map((i) => {
    const d = sub(at3(scan.positions, i), p.at)
    return [1, dot(d, u), dot(d, v)]
  })
  const m = [0, 1, 2].map((a) => [0, 1, 2].map((b) => rows.reduce((s, r) => s + r[a] * r[b], 0)))
  const cols = [0, 1, 2].map((k) => solve3(m, [0, 1, 2].map((i) => (i === k ? 1 : 0))))
  // Vertices all in a line fix no slope: their mean.
  const flat = cols.every(Boolean)
  const weights = rows.map((r) => (flat ? cols[0][0] * r[0] + cols[0][1] * r[1] + cols[0][2] * r[2] : 1 / rows.length))
  const height = read.reduce((s, i, k) => s + weights[k] * scan.values[i], 0)
  const slope = flat ? [1, 2].map((a) => rows.reduce((s, r, k) => s + (cols[a][0] * r[0] + cols[a][1] * r[1] + cols[a][2] * r[2]) * scan.values[read[k]], 0)) : [0, 0]
  const left = read.map((i, k) => scan.values[i] - height - slope[0] * rows[k][1] - slope[1] * rows[k][2])
  const places = Float64Array.from(read.flatMap((i) => at3(scan.positions, i)))
  const unknowns = flat ? 3 : 1
  const points = read.map((i, k) => ({ w: weights[k], p: at3(scan.positions, i), n: on.normal }))
  // From the nominal place, which may stand off the part itself, along its own normal.
  const t = (height - on.off) / cos
  // By its own patch's scatter and by the surface's round it: the wider of the two.
  const lengthMm = Math.hypot(...sub(p.at, mid))
  const spreadU = Math.max(...[scatterOf(left, places, unknowns), scatterAround(ctx, p.at, on.normal)].filter(Boolean).map((scatter) => {
    const own = [{ points, scatter, unknowns }]
    return (laid ? laid.spread({ own, move: moveRow(on.normal, p.at), check }) : spread(own, { lengthMm, check })).u
  }))
  return {
    actual: p.at.map((x, i) => round(x + t * way[i])),
    deviationMm: round(t),
    normal: way.map((x) => round(x, 5)),
    n: read.length,
    scatterMm: round(Math.sqrt(left.reduce((s, r) => s + r * r, 0) / left.length)),
    u: spreadU / cos,
    ...(Math.abs(on.off) > 0.05 ? { offPartMm: round(on.off, 3) } : {}),
  }
}

/** A face, or several: the share of the scan on them within their tolerance, judged as the part is (inspect.js inspectVerdict). */
function faceReading(ctx, item, T) {
  const s = scanOn(ctx, item.which)
  const tol = item.tolMm ?? T
  const n = s.values.length
  if (n < FEWEST) return { tolMm: tol, seenPct: s.seenPct, verdict: 'none' }
  const mean = s.values.reduce((a, b) => a + b, 0) / n
  const worst = s.values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
  const sample = Math.max(1, Math.ceil(n / 6000))
  const take = (a) => a.filter((_, i) => i % sample === 0)
  const places = Float64Array.from(take(s.values.map((_, i) => at3(s.positions, i))).flat())
  const kept = take(s.values)
  const el = item.element
  const points = kept.map((_, i) => ({ w: 1 / kept.length, p: at3(places, i), n: el?.kind === 'plane' ? el.n : ctx.normalAt(at3(places, i)) }))
  const lengthMm = Math.hypot(...sub(item.at ?? ctx.mid, ctx.mid))
  const own = [{ points, scatter: scatterOf(kept.map((v) => v - mean), places, 1), unknowns: 1 }]
  const { laid } = ctx
  const { u } = laid ? laid.spread({ own, move: points.reduce((m, x) => moveRow(x.n, x.p).map((v, k) => m[k] + v * x.w), [0, 0, 0, 0, 0, 0]), check: ctx.check }) : spread(own, { lengthMm, check: ctx.check })
  // One reading of the scan is off by the scanner's error alone: its own scatter is part of what is judged.
  const one = ctx.check ? Math.hypot(2 * (Number(ctx.check.rmsMm) || 0), laid ? 0 : ((Number(ctx.check.uPct) || 0) / 100) * lengthMm) : 0
  // Set by datums, their own error at each place too, the scale from them out in it.
  const off = laid?.off(ctx.check)
  const e = off ? s.values.map((_, i) => Math.hypot(one, off(at3(s.positions, i), s.normals[i]))) : null
  const share = (t, way = 0) => (100 * s.values.filter((v, i) => Math.abs(v) - way * (e ? e[i] : one) <= t + 5e-5).length) / n
  const [low, high] = [share(tol, -1), share(tol, 1)]
  const verdict = low >= PASS_PCT ? 'in' : high < PASS_PCT ? 'out' : 'untold'
  return { tolMm: tol, withinPct: round(share(tol), 1), meanMm: round(mean), u: round(u), worstMm: round(worst), rmsMm: round(Math.sqrt(s.values.reduce((a, b) => a + b * b, 0) / n)), n, seenPct: s.seenPct, verdict }
}

/** How far from its faces' edges a fit begins: a narrow face is not left without its middle, at most a sixth of its width from each side. */
function marginOf(part, which) {
  const area = which.reduce((s, i) => s + part.faces[i].area, 0)
  const ends = outline(part, which)
  let round1 = 0
  for (let i = 0; i + 5 < ends.length; i += 6) round1 += Math.hypot(ends[i] - ends[i + 3], ends[i + 1] - ends[i + 4], ends[i + 2] - ends[i + 5])
  return round1 > 0 ? Math.min(EDGE, area / round1 / 3) : 0
}

/** The most features of a CAD part read unasked, the largest first, and the points each is fitted to. */
const FEATURES = 300
const FEATURE_POINTS = 1500
const NAMES = { plane: 'Plane', cylinder: 'Cylinder', cone: 'Cone', sphere: 'Sphere', circle: 'Circle', slot: 'Slot' }

/**
 * Every plane, cylinder, cone, sphere, circle and slot of the CAD part (CAPTURE.md Y50): [{ id, kind, name, faces, groups:
 * [{ which, element }], at }]. A round one in halves is one; a circle is where a cylinder or a cone meets a flat face
 * square to it; a slot is two walls and two round ends (slots.js), its groups the ends and then the walls, and has its
 * width and length too. Named by kind and number, in the STEP's own order.
 */
export function featuresOf(part) {
  const list = []
  const taken = new Set()
  const count = {}
  const put = (kind, groups, at, more = {}) => {
    const n = (count[kind] = (count[kind] ?? 0) + 1)
    list.push({ id: `${kind}${n}`, kind, name: `${NAMES[kind]} ${n}`, faces: groups.flatMap((g) => g.which), groups, at, ...more })
  }
  const sides = []
  part.faces.forEach((f, i) => {
    if (taken.has(i) || !(f.kind in NAMES)) return
    const which = wholeRound(part, [i])
    which.forEach((j) => taken.add(j))
    const element = elementOf(part, which)
    if (element.why) return
    put(f.kind, [{ which, element }], element.at)
    if (f.kind === 'plane' || f.kind === 'cylinder') sides.push({ which, element, meets: new Set(which.flatMap((w) => part.faces[w].meets)) })
    if (f.kind !== 'cylinder' && f.kind !== 'cone') return
    const at = []
    for (const j of new Set(which.flatMap((w) => part.faces[w].meets))) {
      const flat = part.faces[j].kind === 'plane' ? elementOf(part, [j]) : null
      if (!flat || flat.why || Math.abs(dot(flat.n, element.axis)) < 0.99999) continue
      const z = meetsAt(element, flat)
      // Two flat faces at one height are one rim.
      if (at.some((o) => Math.abs(o - z) < 0.01)) continue
      at.push(z)
      put('circle', [{ which, element }, { which: [j], element: flat }], add(element.at, scale(element.axis, z)))
    }
  })
  for (const { ends, walls, at, width, length } of slotsIn(sides)) put('slot', [...ends, ...walls].map(({ which, element }) => ({ which, element })), at, { width, length })
  return list
}

/** A slot read off the scan: its width as its size, its length beside it, and how far its middle is off, each with its ±. */
function slotReading(ctx, f, fits, base, read) {
  const nominal = round(f.width)
  const lengthNominal = round(f.length)
  const more = { ...base, nominal, lengthNominal, ends: f.groups.slice(0, 2).flatMap((g) => g.which), walls: f.groups.slice(2).flatMap((g) => g.which) }
  if (fits.some((x) => !x.fit)) return { ...more, read: false }
  const [ea, eb, wa, wb] = fits.map((x) => x.fit)
  const by = { check: ctx.check, laid: ctx.laid }
  const width = readSize({ kind: 'distance' }, wa, wb, by)
  const length = readSize({ kind: 'length' }, ea, eb, by)
  const middle = middleOff({ ends: [ea, eb], walls: [wa, wb], at: f.at })
  const got = held({ ...more, read: true, n: fits.reduce((s, x) => s + x.fit.n, 0), scatterMm: round(Math.max(...fits.map((x) => x.fit.scatter.sd))), value: round(width.value), u: round(width.u), length: round(length.value), lengthU: round(length.u), off: round(middle.off), offU: round(Math.hypot(...middle.ways.map(({ on, move }) => read(on, move, f.at)))) })
  return got.read && length.u < Math.max(1, f.length) ? got : { ...got, value: undefined, u: undefined, length: undefined, lengthU: undefined, off: undefined, offU: undefined, read: false }
}

/** One feature read off the scan as it lies: its size (a flat one's place along its normal), how far its place is off and how it leans, each length with its ±. */
function featureReading(ctx, f) {
  const [a, b] = f.groups
  const E0 = a.element
  const fits = f.groups.map((g) => fitOf(ctx, g, FEATURE_POINTS))
  const seenPct = Math.min(...fits.map((x) => x.seenPct))
  const base = { id: f.id, kind: f.kind, name: f.name, faces: f.faces, at: f.at.map((v) => round(v, 3)), ...(E0.side ? { side: E0.side } : {}), seenPct }
  const { check, laid } = ctx
  const read = (on, move, at) => (laid ? laid.spread({ on, move, check }) : spread(on.map(([x, g]) => weigh(x, g)), { lengthMm: Math.hypot(...sub(at, ctx.mid)), check })).u
  if (f.kind === 'slot') return slotReading(ctx, f, fits, base, read)
  const size = f.kind === 'plane' ? null : sizeOf(E0, f.kind === 'circle' && E0.kind === 'cone' ? b.element : null)
  const nominal = size?.nominal ?? 0
  if (fits.some((x) => !x.fit)) return { ...base, nominal: round(nominal), read: false }
  const { fit } = fits[0]
  const { element: E, nominal: N } = fit
  const base1 = { ...base, nominal: round(nominal), read: true, n: fits.reduce((s, x) => s + x.fit.n, 0), scatterMm: round(fit.scatter.sd) }
  const lean = E.axis ?? E.n ? { leanDeg: round(angleBetween(E.axis ?? E.n, N.axis ?? N.n), 3) } : {}
  if (f.kind === 'plane') return held({ ...base1, value: round(planeHit(E, N.at, N.n)), u: round(read([[fit, planeAt(fit, N.at)]], moveRow(N.n, N.at), N.at)), ...lean })
  const r = readSize(size, fit, f.kind === 'circle' && E0.kind === 'cone' ? fits[1].fit : null, { check, laid })
  // Its place: where its axis passes the drawing's own, or a ball's middle.
  const z = E.axis ? along(E, f.at) : 0
  const away = sub(E.axis ? add(E.at, scale(E.axis, z)) : E.at, f.at)
  const off = Math.hypot(...away)
  const dir = off > 1e-6 ? scale(away, 1 / off) : across(N.axis ?? [0, 0, 1])[0]
  return held({ ...base1, value: round(r.value), u: round(r.u), off: round(off), offU: round(read([[fit, E.axis ? axisAt(fit, dir, z) : [0, ...dir]]], moveRow(dir, f.at), f.at)), ...lean })
}
/** A ± as large as the figure itself: the scan does not hold it. */
const held = (x) => (Number.isFinite(x.value) && x.u < Math.max(1, x.nominal) ? x : { ...x, value: undefined, u: undefined, off: undefined, offU: undefined, leanDeg: undefined, read: false })

/** Every feature of the CAD part read (featuresOf): { list, left (how many more there are) }. */
function readFeatures(ctx) {
  const all = featuresOf(ctx.part)
  const area = (f) => f.faces.reduce((s, i) => s + ctx.part.faces[i].area, 0)
  const keep = new Set(all.length > FEATURES ? [...all].sort((x, y) => area(y) - area(x)).slice(0, FEATURES) : all)
  return { list: all.filter((f) => keep.has(f)).map((f) => featureReading(ctx, f)), left: all.length - keep.size }
}

/** Faces fitted to the scan on them: { fit, seenPct }, once for all that is read of them. few: to so many points at most, where a rougher fit will do. */
export function fitOf(ctx, g, few = 0) {
  const full = g.which.join()
  const key = few ? `${full} ${few}` : full
  const had = ctx.fits.get(full) ?? ctx.fits.get(key)
  if (had) return had
  const s = scanOn(ctx, g.which, { margin: marginOf(ctx.part, g.which), most: few ? 2 * few : 20000 })
  const made = { fit: fitElement(g.element, Float64Array.from(s.positions), few ? { most: few } : {}), seenPct: s.seenPct }
  ctx.fits.set(key, made)
  return made
}

/** A side of a size on the CAD part: its faces, and what they are; on a cut, the line or arc they make there. */
function sideOf(part, which, cut = null) {
  const element = elementOf(part, which)
  if (!cut || element.why) return { which, element }
  const pieces = piecesOf(trianglesOf(part, which), cut)
  return { which, cut, pieces, element: cutElement(element, cut, pieces) }
}

/** A line or arc of a cut fitted to the scan beside it, from as near the cut as has points enough: { fit, seenPct, depthMm }. */
function cutFitOf(ctx, g) {
  const key = `${g.cut.plane} ${g.cut.offset} ${g.which.join()}`
  const had = ctx.fits.get(key)
  if (had) return had
  const { scan, part } = ctx
  const way = wayOf(g.cut)
  const margin = marginOf(part, g.which)
  const along1 = alongCut(g.pieces, margin)
  const all = []
  for (const i of pointsOf(ctx, g.which)) {
    const p = at3(scan.positions, i)
    const off = Math.abs(dot(p, way) - g.cut.offset)
    if (off <= DEPTHS.at(-1)) all.push({ off, from: p, p: ontoCut(g.element, g.cut, p) })
  }
  let made = null
  for (const depthMm of DEPTHS) {
    const near = all.filter((x) => x.off <= depthMm && along1.keep(x.p))
    if (near.length < ENOUGH && depthMm !== DEPTHS.at(-1)) continue
    made = { fit: fitElement(g.element, Float64Array.from(near.flatMap((x) => x.p)), { from: Float64Array.from(near.flatMap((x) => x.from)) }), seenPct: along1.seen(near.map((x) => x.p)), depthMm }
    break
  }
  ctx.fits.set(key, made)
  return made
}

/** What the readings are made on: the scan where the best fit has it, which face each of its points is on, the fits made so far. */
function contextOf(dir, part, calibration = null, twenty = null) {
  const scan = readScan(dir)
  const { mid, size, corners } = middleOf(scan)
  let under = null
  return {
    part,
    scan,
    mid,
    corners,
    check: errorWith(scannerCheck(calibration, size), twenty, size),
    normalAt: (p) => nominalAt(part, p)?.normal ?? [0, 0, 1],
    fits: new Map(),
    laid: null,
    get of() {
      return (under ??= facesUnder(dir, scan, part))
    },
  }
}

/** The most of the scan drawn on a cut's sheet. */
const SHEET_POINTS = 4000
/**
 * A cut as a sheet to pick from (tools/named.js): { cut, range (how far the part goes along it), outline: [{ face, what:
 * 'line' | 'arc' | null (no size to be had of it), pts: [[u, v], …] pairs }], scan: [[u, v, off]] }, u and v the drawing's
 * axes of that plane (sections.js PLANES), the scan as it lies: by its datums where it has them.
 */
export function cutSheet({ dir, cut: asked, datums = null }) {
  const part = readFaces(path.join(dir, 'faces.bin'))
  const { u, v, axis } = PLANES[asked.plane]
  let [lo, hi] = [Infinity, -Infinity]
  for (let i = axis; i < part.soup.length; i += 3) {
    lo = Math.min(lo, part.soup[i])
    hi = Math.max(hi, part.soup[i])
  }
  const cut = cutIn({ plane: asked.plane, offset: asked.offset ?? (lo + hi) / 2 })
  const on = (p) => [round(dot(p, u), 3), round(dot(p, v), 3)]
  const outline = part.faces.flatMap((_, face) => {
    const { pieces, element } = { pieces: piecesOf(trianglesOf(part, [face]), cut), element: elementOf(part, [face]) }
    if (!pieces.length) return []
    const e = element.why ? element : cutElement(element, cut, pieces)
    return [{ face, what: e.why ? null : e.kind === 'plane' ? 'line' : 'arc', pts: pieces.map((s) => s.map(on)) }]
  })
  let ctx = contextOf(dir, part)
  if (datums) {
    const set = setOn(dir, ctx, datums)
    if (!set.ctx) return { why: 'datums' }
    ctx = set.ctx
  }
  const { scan } = ctx
  const beside = []
  for (let i = 0; i < scan.count; i++) if (Math.abs(scan.positions[3 * i + axis] - cut.offset) <= DEPTHS[0] && !Number.isNaN(scan.values[i])) beside.push(i)
  const step = Math.max(1, Math.ceil(beside.length / SHEET_POINTS))
  return { cut, range: [round(lo, 3), round(hi, 3)], outline, scan: beside.filter((_, j) => j % step === 0).map((i) => [...on(at3(scan.positions, i)), round(scan.values[i], 3)]) }
}

/** A size: its faces fitted, read, and held to its limits. */
function sizeReading(ctx, item) {
  const limits = { nominal: round(item.size.nominal), lower: item.lower ?? null, upper: item.upper ?? null }
  const fits = []
  for (const g of item.groups) {
    const got = g.cut ? cutFitOf(ctx, g) : fitOf(ctx, g)
    if (!got.fit) return { ...limits, kind: item.size.kind, seenPct: got.seenPct, verdict: 'none' }
    fits.push(got)
  }
  const r = readSize(item.size, fits[0].fit, fits[1]?.fit ?? null, { check: ctx.check, laid: ctx.laid })
  // A ± as large as the size itself says the scan does not hold it at all.
  const held = Number.isFinite(r.value) && Number.isFinite(r.u) && r.u < Math.max(1, Math.abs(r.value))
  const n = fits.reduce((a, f) => a + f.fit.n, 0)
  const seenPct = Math.min(...fits.map((f) => f.seenPct))
  if (!held) return { ...limits, kind: item.size.kind, n, seenPct, verdict: 'none' }
  return { ...limits, kind: item.size.kind, value: round(r.value), u: round(r.u), scatterU: round(r.scatter), scannerU: round(Math.hypot(r.scanner, r.scale)), n, seenPct, ...(fits[0].depthMm ? { depthMm: Math.max(...fits.map((f) => f.depthMm)) } : {}), verdict: limitVerdict(r.value, item.lower, item.upper, r.u) }
}

/**
 * The faces an item names, found in the part's STEP as it is: { which } or { gone: how many are not there }. faces:
 * [{ index, ...signatureOf }].
 */
export function facesOf(part, faces) {
  const which = (faces ?? []).map((f) => findFace(part.faces, f, f.index))
  return which.includes(-1) ? { gone: which.filter((i) => i < 0).length } : { which: [...new Set(which)] }
}

const tally = (list) => ({ in: 0, out: 0, untold: 0, none: 0, ...Object.fromEntries(['in', 'out', 'untold', 'none'].map((v) => [v, list.filter((x) => x.verdict === v).length])) })

/**
 * All that is asked of a finished check, read (in the worker, scanwork.js measuredApart): dir, the job's folder; items
 * { points, faces, sizes } (measureset.js); T, the part's tolerance, for what has none of its own; calibration, the
 * run's (result.calibration), for the scanner's error; twenty, the run's (result.twenty: parttemp.js), for the ± of a part
 * brought back to 20 °C, by each value's own length; features: every feature of the CAD part read too (readFeatures).
 * Returns { points, faces, sizes }, each { list, in, out, untold, none } or null, each of the list its item with what was
 * read and its verdict.
 */
export function measureItems({ dir, items, T, calibration = null, twenty = null, features = false }) {
  const part = readFaces(path.join(dir, 'faces.bin'))
  let ctx = contextOf(dir, part, calibration, twenty)
  let datums = null
  if (items.datums) {
    const set = setOn(dir, ctx, items.datums)
    // Not set: nothing is read from where the best fit put it as if it were.
    if (!set.ctx) return notSet(items, T, set)
    ctx = set.ctx
    datums = datumReading(set, T)
  }
  const points = (items.points ?? []).map((p) => {
    const r = pointReading(ctx, p)
    const tolMm = p.tolMm ?? T
    const base = { id: p.id, name: p.name, from: p.from, nominal: p.at, normal: r?.normal ?? p.normal ?? null, tolMm }
    if (!r) return { ...base, verdict: 'none' }
    return { ...base, actual: r.actual, deviationMm: r.deviationMm, u: round(r.u), n: r.n, scatterMm: r.scatterMm, ...(r.offPartMm ? { offPartMm: r.offPartMm } : {}), verdict: limitVerdict(r.deviationMm, -tolMm, tolMm, r.u) }
  })
  const faces = (items.faces ?? []).map((f) => {
    const base = { id: f.id, name: f.name, faces: f.faces.length }
    const found = facesOf(part, f.faces)
    if (found.gone) return { ...base, tolMm: f.tolMm ?? T, gone: found.gone, verdict: 'none' }
    const element = elementOf(part, found.which)
    const at = part.faces[found.which[0]].at
    return { ...base, at, ...faceReading(ctx, { which: found.which, tolMm: f.tolMm, element: element.why ? null : element, at }, T) }
  })
  const sizes = (items.sizes ?? []).map((s) => {
    const base = { id: s.id, name: s.name, ...(s.cut ? { cut: s.cut } : {}) }
    const groups = []
    for (const g of [s.a, s.b].filter(Boolean)) {
      const found = facesOf(part, g)
      if (found.gone) return { ...base, kind: s.kind, nominal: s.nominal, lower: s.lower, upper: s.upper, gone: found.gone, verdict: 'none' }
      groups.push(sideOf(part, found.which, s.cut))
    }
    const size1 = groups.some((g) => g.element.why) ? { why: 'kind' } : (s.kind === 'length' ? lengthOf : sizeOf)(groups[0].element, groups[1]?.element ?? null)
    if (size1.why) return { ...base, kind: s.kind, nominal: s.nominal, lower: s.lower, upper: s.upper, verdict: 'none' }
    return { ...base, at: groups[0].element.at.map((v) => round(v, 3)), ...sizeReading(ctx, { groups, size: size1, lower: s.lower, upper: s.upper }) }
  })
  const all = (list) => (list.length ? { list, ...tally(list) } : null)
  return { points: all(points), faces: all(faces), sizes: all(sizes), ...(datums ? { datums } : {}), ...(features ? { features: readFeatures(ctx) } : {}) }
}

/** All that is asked, not read: the scan could not be set by its datums, why as datums' { gone, missing } (letters) or { why, letter }; or the part's faces could not be read. */
export function notSet(items, T, why = {}) {
  const missed = (list) => (list?.length ? { list, ...tally(list) } : null)
  const none = { verdict: 'none' }
  return {
    points: missed((items.points ?? []).map((p) => ({ id: p.id, name: p.name, from: p.from, nominal: p.at, normal: p.normal ?? null, tolMm: p.tolMm ?? T, ...none }))),
    faces: missed((items.faces ?? []).map((f) => ({ id: f.id, name: f.name, faces: f.faces.length, tolMm: f.tolMm ?? T, ...none }))),
    sizes: missed((items.sizes ?? []).map((s) => ({ id: s.id, name: s.name, kind: s.kind, nominal: s.nominal, lower: s.lower, upper: s.upper, ...none }))),
    ...(items.datums ? { datums: { set: false, T, list: items.datums.map((d) => ({ letter: d.letter, faces: d.faces.length, kind: d.faces[0].kind, face: d.faces[0].at })), ...why } } : {}),
  }
}

/**
 * What faces picked in the window are, for an item to be made of them (measureset.js): faces, their numbers in
 * faces.bin, in the order picked. { faces: signatures, area } for a check of the faces; { a, b, kind, nominal } for the
 * size they have, or { why }: 'kind', 'apart', 'one-flat', 'not-parallel', 'same-place', 'many'. For datums, which has the
 * faces of A, B and C, each a list, or of the first of them: { datums: [{ letter, faces, kind }] }, or { why, letter }.
 * cut (cuts.js): the size the lines and arcs they make on it have. as 'length': a slot's length over its two round ends.
 */
export function pickedFaces({ dir, which, as, cut = null }) {
  const part = readFaces(path.join(dir, 'faces.bin'))
  if (!which.length || which.flat().some((i) => !part.faces[i])) return { why: 'gone' }
  const signed = (list) => list.map((i) => ({ index: i, ...signatureOf(part.faces[i]) }))
  if (as === 'datums') {
    const groups = which.map((g) => wholeRound(part, g))
    const els = groups.map((g) => elementOf(part, g))
    const odd = els.findIndex((e) => e.why)
    if (odd >= 0) return { why: els[odd].why === 'apart' ? 'datum-apart' : 'datum-kind', letter: LETTERS[odd] }
    const said = { flat: 'datum-flat', kind: 'datum-kind', across: 'datum-across', square: 'datum-square', same: 'datum-same' }
    // With the first alone, or two, what can be said of them already.
    const { why, which: at } = els.length === 3 ? datumRules(els) : datumRules([els[0], els[1] ?? els[0], els[1] ?? els[0]])
    if (why && (els.length === 3 || why === 'flat' || (els.length === 2 && at === 1))) return { why: said[why], letter: LETTERS[at] }
    return { datums: groups.map((g, i) => ({ letter: LETTERS[i], faces: signed(g), kind: els[i].kind })) }
  }
  if (as === 'faces') return { faces: signed(which), area: round(which.reduce((s, i) => s + part.faces[i].area, 0), 2) }
  // The halves of one round face, and the pieces of one flat one, are one side of the size.
  const groups = []
  for (const i of which) {
    if (groups.some((g) => g.includes(i))) continue
    const own = wholeRound(part, [i])
    const with1 = groups.find((g) => !elementOf(part, [...g, ...own]).why)
    if (with1) with1.push(...own.filter((j) => !with1.includes(j)))
    else groups.push(own)
  }
  if (groups.length > 2) return { why: 'many' }
  const els = groups.map((g) => sideOf(part, g, cut).element)
  const odd = els.find((e) => e.why)
  if (odd) return { why: cut && odd.why.startsWith('cut') ? odd.why : 'kind' }
  const size = (as === 'length' ? lengthOf : sizeOf)(els[0], els[1] ?? null)
  return size.why ? size : { a: signed(groups[0]), b: groups[1] ? signed(groups[1]) : null, kind: size.kind, nominal: round(size.nominal), ...(cut ? { cut } : {}) }
}

/** The place on the CAD part under a click (nominalAt), for a point to be named there. */
export const pointUnder = ({ dir, at }) => nominalAt(readFaces(path.join(dir, 'faces.bin')), at)

/**
 * A plan's items on another STEP of the part (plans.js): each face found again by what it is, its number there; a point
 * whose surface has moved from under it (was: the old STEP's faces) is not on it any more. { items, lost: [names of
 * what is not there] }, those lost left out.
 */
export function itemsOn({ file, was = null, items }) {
  const part = readFaces(file)
  const old = was ? readFaces(was) : null
  const off = (on, p) => Math.abs(nominalAt(on, p)?.off ?? 5)
  const lost = []
  const again = (list) => {
    const f = facesOf(part, list)
    return f.gone ? null : (list ?? []).map((x) => {
      const i = findFace(part.faces, x, x.index)
      return { index: i, ...signatureOf(part.faces[i]) }
    })
  }
  const faces = (items.faces ?? []).flatMap((f) => {
    const now = again(f.faces)
    return now ? [{ ...f, faces: now }] : (lost.push(f.name), [])
  })
  const sizes = (items.sizes ?? []).flatMap((s) => {
    const a = again(s.a)
    const b = s.b ? again(s.b) : null
    // On a cut: it still goes through them there.
    const met = !s.cut || [a, b].every((g) => !g || !sideOf(part, g.map((f) => f.index), s.cut).element.why)
    return a && (!s.b || b) && met ? [{ ...s, a, b }] : (lost.push(s.name), [])
  })
  const points = (items.points ?? []).filter((p) => !old || off(part, p.at) <= off(old, p.at) + 0.05 || (lost.push(p.name), false))
  const datums = items.datums?.map((d) => ({ ...d, faces: again(d.faces) ?? (lost.push(`datum ${d.letter}`), null) }))
  return { items: { points, faces, sizes, ...(datums ? { datums: datums.every((d) => d.faces) ? datums : null } : {}) }, lost }
}

export { angleBetween }
