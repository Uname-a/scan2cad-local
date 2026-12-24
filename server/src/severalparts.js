// SPDX-License-Identifier: AGPL-3.0-only
// Several parts in one scan (ROADMAP.md A9): two halves laid on one table, the
// parts of a small assembly scanned apart but at once. The scan's pieces are
// told by the cleanup's own rules (cloud/clusters.js, CLEANUP.md K7): the
// table, marker blocks and specks are none. Of the rest, those each large
// enough, and a body of its own, are parts; found two or more, the window asks
// once whether to model each (app/look.js), and each is then written out as a
// scan of its own, where it lay (partsplit.js).
//
// A question asked where there is one part is worse than one not asked: the
// part is modelled whole today, and is without an answer. So a piece is taken
// for a part only where nothing speaks against it:
// - it is large beside the largest (PART_SHARE of its surface, PART_SIZE of
//   its size): not a speck, a loose bit, a scrap of a holder;
// - it is a body of its own. On a table the scan shows, it stands on it, the
//   table seen all round it (a marker block at the table's rim has it on one
//   side). With none, it closes round on itself, or is open underneath as the
//   others are, their feet at one level: the table was taken off before. A
//   patch of one part's surface, left apart by what the scanner missed, is
//   open any way;
// - a plane goes between it and each other one: a bore's wall cut off from
//   its part lies inside it, and is that part's;
// - it has a side toward the others. Two pieces with none across the gap
//   between them are one part, a strip of it not scanned.
// Held against the 196 scan files in testdata (24 December 2026): every one is
// of one part, 48 of them in two large pieces or more, and none is asked about.
// A clamp beside the part, touching nothing, is as large and as whole as a
// part, and no rule here tells it from one: it is shown, and left out by a
// click.

import { BLOCK_MAX, baseMask, scorePieces } from './cloud/clusters.js'
import { Grid, eigen3, gridFor, localFits } from './cloud/grid.js'
import { shuffled } from './cloud/store.js'
import { readPointCloud } from './pointcloud.js'
import { scanTriangles } from './scanfile.js'
import { weld } from '../public/clean/meshpick.js'

/** The points a scan's pieces are told by: an even sample of its surface. */
const SAMPLE = 200_000
/** A part has this share at least of the largest one's surface… */
export const PART_SHARE = 0.1
/** …is this share of its size at least, corner to corner… */
export const PART_SIZE = 0.2
/** …and at least so large (mm), with so many of the sample's points on it. */
const PART_LEAST = 5
const PART_POINTS = 300
/** More pieces of a part's size than this are no parts: a scan in tatters. */
export const MAX_PARTS_OF_SCAN = 12
/**
 * How open a piece is: the sum of its surface as vectors over its area, 0 for a closed body, 1 for a flat sheet; a
 * cube without its underside is at 0.2, a plate 100 × 60 × 8 mm without it at 0.7. Up to this it is closed.
 */
const CLOSED = 0.25
/** …and past this it is a sheet of scan, whatever way it faces. */
const SHEET = 0.9
/** Open underneath as another is: the two ways up within this (a cosine), and their feet within so much (mm, a share of the size). */
const SAME_WAY = 0.95
const SAME_FOOT = [1.5, 0.02]
/** The table is seen in so many of the twelve directions round what stands on it, this far past it (mm). */
const ROUND = 9
const PAST = 3
/** Among marker blocks the rules found, a piece no larger than this (mm) is one more, scanned poorly. */
const BLOCK_LIKE = 1.5 * BLOCK_MAX
/**
 * A side facing the other piece, square to it within 45°: less than this share of the one facing away is none, where
 * that one is this share of the piece's surface at least (a thin sheet's edges tell nothing).
 */
const NO_SIDE = 0.25
const SIDE_LEAST = 0.01
/** A body is this thick at least (mm), or this many of the sample's spacings: a sheet of scan is not. */
const THICK = [0.8, 2]
/** On the table: its lowest point this near the plane, mm. */
const STANDS = 3
/** A plane goes between two pieces with this share of each at most on its wrong side. */
const PAST_PLANE = 0.01
/** A small piece goes with a part this near it: mm, or a share of the part's size. */
const NEAR_PART = [2, 0.04]

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => {
  const l = Math.hypot(...a)
  return l > 1e-12 ? a.map((v) => v / l) : [0, 0, 1]
}

/** A seeded random source: the same sample, so the same parts, each time a scan is read. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * An even sample of a scan's surface in mm, less its corner (origin, the file's units), in no order: { positions,
 * normals (a mesh's, by its triangles; else the file's own, or null), count, origin, each (the surface a point stands
 * for, mm², a mesh's) }. scan: { P, T (a mesh's triangles, or null), n, N }, mm: millimetres to a unit.
 */
function sampleOf({ P, T, n, N }, mm) {
  const origin = [Infinity, Infinity, Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) if (P[3 * i + a] < origin[a]) origin[a] = P[3 * i + a]
  const at = (i, a) => (P[3 * i + a] - origin[a]) * mm
  if (!T) {
    const m = Math.min(n, SAMPLE)
    const order = shuffled(n, 9)
    const positions = new Float32Array(3 * m)
    const normals = N ? new Float32Array(3 * m) : null
    for (let j = 0; j < m; j++) for (let a = 0; a < 3; a++) {
      positions[3 * j + a] = at(order[j], a)
      if (normals) normals[3 * j + a] = N[3 * order[j] + a]
    }
    return { positions, normals, count: m, origin, each: null }
  }
  const cross = (t) => {
    const u = [0, 1, 2].map((a) => at(T[t + 1], a) - at(T[t], a))
    const v = [0, 1, 2].map((a) => at(T[t + 2], a) - at(T[t], a))
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  }
  let area = 0
  for (let t = 0; t + 2 < T.length; t += 3) area += Math.hypot(...cross(t)) / 2 || 0
  if (!(area > 0)) return null
  const each = area / SAMPLE
  const pos = new Float32Array(3 * SAMPLE)
  const nrm = new Float32Array(3 * SAMPLE)
  const rand = rng(5)
  let next = rand() * each
  let sum = 0
  let m = 0
  for (let t = 0; t + 2 < T.length && m < SAMPLE; t += 3) {
    const c = cross(t)
    const l = Math.hypot(...c)
    if (!(l > 0)) continue
    sum += l / 2
    for (; next < sum && m < SAMPLE; next += each, m++) {
      let u = rand()
      let v = rand()
      if (u + v > 1) [u, v] = [1 - u, 1 - v]
      for (let a = 0; a < 3; a++) {
        pos[3 * m + a] = at(T[t], a) * (1 - u - v) + at(T[t + 1], a) * u + at(T[t + 2], a) * v
        nrm[3 * m + a] = c[a] / l
      }
    }
  }
  const order = shuffled(m, 9)
  const positions = new Float32Array(3 * m)
  const normals = new Float32Array(3 * m)
  for (let j = 0; j < m; j++) for (let a = 0; a < 3; a++) {
    positions[3 * j + a] = pos[3 * order[j] + a]
    normals[3 * j + a] = nrm[3 * order[j] + a]
  }
  return { positions, normals, count: m, origin, each }
}

/** The mesh's vertices, corners at one place made one, in mm less the origin: { V (float32), of (a number a corner of T), count }. */
function verticesOf({ P, T, n }, origin, mm) {
  const V = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) V[3 * i + a] = (P[3 * i + a] - origin[a]) * mm
  const w = weld(V)
  const out = new Float32Array(3 * w.count)
  for (let v = 0; v < w.count; v++) for (let a = 0; a < 3; a++) out[3 * v + a] = V[3 * w.first[v] + a]
  return { V: out, of: (c) => w.of[T[c]], count: w.count }
}

/** The label of the nearest sample to each of count points (mm less the origin): −1 the base's or none's. */
function nearestLabels(s, labels, spacing) {
  const grid = new Grid(s.positions, s.count, Math.max(2 * spacing, 1e-4))
  const reach = 12 * spacing
  const out = [0]
  return (x, y, z) => {
    const j = grid.closest(x, y, z, reach, out)
    return j < 0 ? -1 : labels[j]
  }
}

/** What each of a set of points (mm less the origin) is of: its piece, −1 for the base. */
export function labelsAt({ positions, count }, found) {
  const { base, near } = found
  // The base by its plane, every point tried: the part's foot kept to the last triangle (clusters.js keepWallFeet).
  const off = base ? baseMask({ positions, count }, base) : null
  const out = new Int32Array(count).fill(-1)
  for (let i = 0; i < count; i++) if (!off?.[i]) out[i] = near(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
  return out
}

/** A piece's measures off its points in the sample. */
function measuresOf(s, list) {
  const P = s.positions
  const c = [0, 0, 0]
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const i of list) for (let a = 0; a < 3; a++) {
    const v = P[3 * i + a]
    c[a] += v / list.length
    if (v < min[a]) min[a] = v
    if (v > max[a]) max[a] = v
  }
  const cov = [0, 0, 0, 0, 0, 0]
  for (const i of list) {
    const d = [P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]]
    let k = 0
    for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) cov[k++] += d[a] * d[b]
  }
  const axes = eigen3(cov).vectors
  // Along each of its own axes, without the hundredth at each end: a scan's edges trail spikes.
  const spans = axes.map((v) => {
    const t = Float64Array.from(list, (i) => P[3 * i] * v[0] + P[3 * i + 1] * v[1] + P[3 * i + 2] * v[2]).sort()
    return t[Math.floor(0.99 * (t.length - 1))] - t[Math.floor(0.01 * (t.length - 1))]
  })
  return { list, centre: c, min, max, axes, spans, size: Math.hypot(...spans) }
}

/**
 * A piece's size as a caliper would have it (mm, the longest side first): of the boxes round it, turned about each of
 * its own axes and the scan's, the one of least volume. Its principal axes alone lie across a square one's corners.
 */
function sizeOf(s, m) {
  const P = s.positions
  const step = Math.max(1, Math.floor(m.list.length / 2000))
  const pts = m.list.filter((_, i) => i % step === 0).map((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]])
  const span = (v) => {
    const t = Float64Array.from(pts, (p) => dot(p, v)).sort()
    return t[Math.floor(0.995 * (t.length - 1))] - t[Math.floor(0.005 * (t.length - 1))]
  }
  let best = null
  for (const n of [...m.axes, [1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const h = span(n)
    const u = unit(Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]])
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    for (let a = 0; a < 90; a += 2) {
      const [c, d] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]
      const box = [h, span(u.map((x, i) => c * x + d * v[i])), span(u.map((x, i) => c * v[i] - d * x))]
      const volume = box[0] * box[1] * box[2]
      if (!best || volume < best.volume) best = { volume, box }
    }
  }
  return best.box.sort((x, y) => y - x)
}

/**
 * How open a piece is, and which way its outside faces, with its normals: { open, out, N (unit, a sample's) }. Normals
 * of a cloud with none are fitted, and turned from the piece's middle.
 */
function openness(s, m) {
  const P = s.positions
  const list = m.list.length > 20000 ? Array.from({ length: 20000 }, (_, k) => m.list[Math.floor((k * m.list.length) / 20000)]) : m.list
  const N = new Float32Array(3 * list.length)
  if (s.normals) {
    list.forEach((i, j) => {
      const n = [s.normals[3 * i], s.normals[3 * i + 1], s.normals[3 * i + 2]]
      if (Math.hypot(...n) > 0.5) N.set(unit(n), 3 * j)
    })
  }
  if (!N.some((v) => v !== 0)) {
    const pos = new Float32Array(3 * list.length)
    list.forEach((i, j) => pos.set(P.subarray(3 * i, 3 * i + 3), 3 * j))
    const cloud = { positions: pos, count: list.length }
    N.set(localFits(cloud, gridFor(cloud), 12).normals)
    for (let j = 0; j < list.length; j++) {
      if (dot([N[3 * j], N[3 * j + 1], N[3 * j + 2]], sub([pos[3 * j], pos[3 * j + 1], pos[3 * j + 2]], m.centre)) < 0) for (let a = 0; a < 3; a++) N[3 * j + a] *= -1
    }
  }
  const sum = [0, 0, 0]
  for (let j = 0; j < list.length; j++) for (let a = 0; a < 3; a++) sum[a] += N[3 * j + a] / list.length
  return { open: Math.hypot(...sum), out: unit(sum), N }
}

/** So many directions evenly over half a ball. */
const DIRECTIONS = Array.from({ length: 150 }, (_, k) => {
  const z = 1 - (k + 0.5) / 150
  const a = k * Math.PI * (3 - Math.sqrt(5))
  const r = Math.sqrt(1 - z * z)
  return [r * Math.cos(a), r * Math.sin(a), z]
})

/** Whether a plane goes between two pieces: { apart (mm between them along the best direction tried), toB (that way, from a to b) } or null. */
function planeBetween(s, a, b) {
  const P = s.positions
  const some = (list) => (list.length <= 3000 ? list : Array.from({ length: 3000 }, (_, k) => list[Math.floor((k * list.length) / 3000)]))
  const [A, B] = [some(a.list), some(b.list)]
  const along = (list, n) => Float64Array.from(list, (i) => P[3 * i] * n[0] + P[3 * i + 1] * n[1] + P[3 * i + 2] * n[2]).sort()
  let best = null
  for (const n of [unit(sub(b.centre, a.centre)), ...a.axes, ...b.axes, ...DIRECTIONS]) {
    const [p, q] = [along(A, n), along(B, n)]
    const lo = (t) => t[Math.floor(PAST_PLANE * (t.length - 1))]
    const hi = (t) => t[Math.ceil((1 - PAST_PLANE) * (t.length - 1))]
    const gap = Math.max(lo(q) - hi(p), lo(p) - hi(q))
    if (!best || gap > best.apart) best = { apart: gap, toB: lo(q) - hi(p) >= lo(p) - hi(q) ? n : n.map((v) => -v) }
  }
  return best.apart > 0 ? best : null
}

/** Pieces of one part made one: one within another's outline, or two with no side toward each other. */
function joinSides(s, bodies, spacing, why, words) {
  let parts = bodies
  for (let again = true; again; ) {
    again = false
    for (let i = 0; i < parts.length && !again; i++) {
      for (let j = i + 1; j < parts.length && !again; j++) {
        const [a, b] = [parts[i], parts[j]]
        const plane = planeBetween(s, a, b)
        const strip = plane && noSide(s, a, plane.toB) && noSide(s, b, plane.toB.map((v) => -v))
        if (plane && !strip) continue
        why.push(`${words(b)}: ${strip ? 'no side between it and' : 'within'} ${words(a)}`)
        const list = a.list.concat(b.list)
        const joined = { ...a, ...measuresOf(s, list), count: list.length, pieces: [...a.pieces, ...b.pieces], stands: a.stands || b.stands }
        Object.assign(joined, openness(s, joined))
        parts = parts.map((p, k) => (k === i ? joined : p)).filter((_, k) => k !== j)
        again = true
      }
    }
  }
  return parts
}

/** Whether a piece has next to no surface facing along n, but plenty facing the other way. */
function noSide(s, b, n) {
  const N = b.N
  if (!N) return false
  let toward = 0
  let away = 0
  const count = N.length / 3
  for (let i = 0; i < count; i++) {
    const c = N[3 * i] * n[0] + N[3 * i + 1] * n[1] + N[3 * i + 2] * n[2]
    if (c > 0.7) toward++
    else if (c < -0.7) away++
  }
  return away >= SIDE_LEAST * count && toward < NO_SIDE * away
}

/** Of the pieces, those that stand on the table with the table seen round them. */
function onTable(s, r, bodies, why, words) {
  const { normal: n } = r.base
  const u = unit(Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]])
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
  const P = s.positions
  const flat = (i) => [P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2], P[3 * i] * v[0] + P[3 * i + 1] * v[1] + P[3 * i + 2] * v[2]]
  const table = []
  for (let i = 0; i < s.count; i++) if (r.labels[i] < 0) table.push(flat(i))
  return bodies.filter((b) => {
    if (!b.stands) {
      why.push(`${words(b)}: off the table`)
      return false
    }
    const c = [dot(b.centre, u), dot(b.centre, v)]
    const way = (p) => Math.floor(((Math.atan2(p[1] - c[1], p[0] - c[0]) + Math.PI) / (2 * Math.PI)) * 12) % 12
    // How far the piece goes each way, and whether the table goes on past it there.
    const reach = new Float64Array(12)
    for (const i of b.list) {
      const p = flat(i)
      const k = way(p)
      reach[k] = Math.max(reach[k], Math.hypot(p[0] - c[0], p[1] - c[1]))
    }
    const past = new Uint32Array(12)
    for (const p of table) {
      const k = way(p)
      if (Math.hypot(p[0] - c[0], p[1] - c[1]) > reach[k] + PAST) past[k]++
    }
    const round = past.reduce((m, x) => m + (x >= 10 ? 1 : 0), 0)
    if (round < ROUND) why.push(`${words(b)}: at the table's rim`)
    return round >= ROUND
  })
}

/** Of the pieces of a scan with no table in it: those closed round, or those open underneath the same way, at one level; whichever are more. */
function bodiesOf(s, bodies, why, words) {
  const closed = bodies.filter((b) => b.open <= CLOSED)
  let most = closed
  for (const a of bodies) {
    const up = a.out
    const foot = (b) => {
      const t = Float64Array.from(b.list, (i) => s.positions[3 * i] * up[0] + s.positions[3 * i + 1] * up[1] + s.positions[3 * i + 2] * up[2]).sort()
      return t[Math.floor(0.005 * (t.length - 1))]
    }
    const at = foot(a)
    const level = bodies.filter((b) => b.open <= SHEET && (b.open <= CLOSED || dot(b.out, up) >= SAME_WAY) && Math.abs(foot(b) - at) <= Math.max(SAME_FOOT[0], SAME_FOOT[1] * Math.min(a.size, b.size)))
    if (level.length > most.length) most = level
  }
  for (const b of bodies) if (!most.includes(b)) why.push(`${words(b)}: open at ${b.open.toFixed(2)}, no body of its own`)
  return most
}

/**
 * The parts of a scan: { parts: [{ pieces (their numbers), share, size (mm along its own axes, the largest first),
 * min, max (the file's units), open, stands }], largest first — none or one where it holds no several —, base, left:
 * [words of what is no part], why: [what each large piece was not taken for], near, labels… (what partsplit.js splits by) }.
 * scan: { P, T, n, N }; mm: millimetres to a unit of its.
 */
export function findParts(scan, mm = 1) {
  const none = (why = null) => ({ parts: [], base: false, left: [], why: why ? [why] : [] })
  const s = sampleOf(scan, mm)
  if (!s || s.count < 2 * PART_POINTS) return none('too few points')
  const r = scorePieces(s)
  const sizes = r.pieces.map((p) => p.count)
  const large = (n, of) => n >= PART_POINTS && n >= PART_SHARE * of
  const ofPart = (p) => p.kind !== 'marker' && p.kind !== 'base'
  const most = Math.max(0, ...r.pieces.filter(ofPart).map((p) => p.count))
  if (r.pieces.filter((p) => ofPart(p) && large(p.count, most)).length < 2) return none()
  const found = { base: r.base, near: nearestLabels(s, r.labels, r.spacing), origin: s.origin, mm }
  // A mesh's own triangles join what the sample's points, further apart than the mesh's, left in two.
  const to = Int32Array.from(sizes, (_, k) => k)
  const root = (k) => {
    while (to[k] !== k) k = to[k] = to[to[k]]
    return k
  }
  const join = (a, b) => {
    const [x, y] = [root(a), root(b)]
    if (x !== y) to[Math.max(x, y)] = Math.min(x, y)
  }
  let mesh = null
  if (scan.T) {
    mesh = verticesOf(scan, s.origin, mm)
    mesh.labels = labelsAt({ positions: mesh.V, count: mesh.count }, found)
    for (let t = 0; t + 2 < scan.T.length; t += 3) {
      const [a, b, c] = [mesh.labels[mesh.of(t)], mesh.labels[mesh.of(t + 1)], mesh.labels[mesh.of(t + 2)]]
      if (a < 0 || b < 0 || c < 0) continue
      if (a !== b) join(a, b)
      if (b !== c) join(b, c)
    }
  }
  const lists = new Map()
  for (let i = 0; i < s.count; i++) {
    const k = r.labels[i]
    if (k < 0) continue
    const g = root(k)
    const l = lists.get(g)
    if (l) l.push(i)
    else lists.set(g, [i])
  }
  // A group is what most of its points were scored: a marker block, the table, or neither.
  const kindOf = (g) => {
    const by = {}
    for (const p of r.pieces) if (root(p.k) === g) by[p.kind] = (by[p.kind] ?? 0) + p.count
    return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0]
  }
  const why = []
  const groups = [...lists].map(([g, list]) => ({ g, count: list.length, kind: kindOf(g), list })).sort((a, b) => b.count - a.count)
  const top = groups.find((x) => ofPart(x))?.count ?? 0
  const bodies = groups.filter((x) => ofPart(x) && large(x.count, top)).map((x) => ({ ...x, ...measuresOf(s, x.list), pieces: [x.g] }))
  const biggest = Math.max(0, ...bodies.map((b) => b.size))
  // The table's height under each: what stands on it has its underside there.
  const height = r.base ? (b) => {
    const { normal: n, point } = r.base
    const t = Float64Array.from(b.list, (i) => (s.positions[3 * i] - point[0]) * n[0] + (s.positions[3 * i + 1] - point[1]) * n[1] + (s.positions[3 * i + 2] - point[2]) * n[2]).sort()
    return [t[Math.floor(0.002 * (t.length - 1))], t[Math.floor(0.99 * (t.length - 1))]]
  } : null
  const words = (b) => `${b.spans.map((v) => v.toFixed(0)).sort((x, y) => y - x).join(' × ')} mm`
  const thick = Math.max(THICK[0], THICK[1] * r.spacing)
  const blocks = groups.filter((x) => x.kind === 'marker').length
  const candidates = []
  for (const b of bodies) {
    Object.assign(b, openness(s, b))
    const [low, high] = height?.(b) ?? [Infinity, 0]
    b.stands = low <= STANDS && high >= thick
    if (b.size < Math.max(PART_LEAST, PART_SIZE * biggest)) why.push(`${words(b)}: small beside the largest`)
    else if (Math.min(...b.spans) < thick && !b.stands) why.push(`${words(b)}: a sheet, no body`)
    else if (blocks >= 2 && Math.max(...b.spans) <= BLOCK_LIKE) why.push(`${words(b)}: a block's size, among marker blocks`)
    else candidates.push(b)
  }
  let parts = joinSides(s, candidates, r.spacing, why, words)
  parts = r.base ? onTable(s, r, parts, why, words) : bodiesOf(s, parts, why, words)
  // The largest thing in the scan no part by these rules: the scan is not of parts side by side.
  const first = bodies[0]?.pieces[0]
  if (!parts.some((p) => p.pieces.includes(first))) parts = []
  if (parts.length > MAX_PARTS_OF_SCAN) return none(`${parts.length} pieces of a part's size: a scan in tatters`)
  parts.sort((a, b) => b.count - a.count)
  // What else there is goes with the part it lies in or against; what lies by none is left out.
  const taken = new Set(parts.flatMap((p) => p.pieces))
  const left = { table: Boolean(r.base), markers: 0, loose: 0 }
  if (parts.length > 1) {
    const grids = parts.map((p) => {
      const pos = new Float32Array(3 * p.list.length)
      p.list.forEach((i, j) => pos.set(s.positions.subarray(3 * i, 3 * i + 3), 3 * j))
      return new Grid(pos, p.list.length, Math.max(4 * r.spacing, 0.5))
    })
    for (const x of groups) {
      if (taken.has(x.g)) continue
      if (x.kind === 'base') left.table = true
      else if (x.kind === 'marker') left.markers++
      if (!ofPart(x)) continue
      const m = measuresOf(s, x.list.length > 2000 ? x.list.filter((_, k) => k % Math.ceil(x.list.length / 2000) === 0) : x.list)
      const best = parts.map((p, k) => {
        const reach = Math.max(NEAR_PART[0], NEAR_PART[1] * p.size)
        const out = [0]
        let d = Infinity
        for (let q = 0; q < m.list.length; q += Math.max(1, Math.floor(m.list.length / 200))) {
          const i = m.list[q]
          if (grids[k].closest(s.positions[3 * i], s.positions[3 * i + 1], s.positions[3 * i + 2], reach, out) >= 0) d = Math.min(d, Math.sqrt(out[0]))
        }
        return { k, d }
      }).sort((a, b) => a.d - b.d)[0]
      const inside = parts.findIndex((p) => m.centre.every((v, a) => v >= p.min[a] && v <= p.max[a]))
      const k = Number.isFinite(best.d) ? best.k : inside
      if (k >= 0) parts[k].pieces.push(x.g)
      else left.loose++
    }
  }
  // Each piece's part, 1 for the first; 0 for none's.
  const partOf = new Uint8Array(sizes.length)
  parts.forEach((p, k) => p.pieces.forEach((g) => (partOf[g] = k + 1)))
  for (let k = 0; k < partOf.length; k++) partOf[k] = partOf[root(k)]
  const inFile = (v) => v.map((x, a) => x / mm + s.origin[a])
  return {
    parts: parts.map((p) => ({ share: +(p.count / parts[0].count).toFixed(3), size: sizeOf(s, p).map((v) => +v.toFixed(1)), min: inFile(p.min), max: inFile(p.max), open: +p.open.toFixed(2), stands: p.stands })),
    base: Boolean(r.base),
    left,
    why,
    found,
    partOf,
    mesh,
  }
}

/** The scan in a file as findParts takes it. */
export function readForParts(file, kind) {
  if (kind === 'mesh') {
    const m = scanTriangles(file)
    if (m?.triangles?.length) return { P: m.positions, T: m.triangles, n: m.positions.length / 3, N: null }
  }
  const c = readPointCloud(file)
  return { P: c.positions, T: null, n: c.count, N: c.normals ?? null, cloud: c }
}
