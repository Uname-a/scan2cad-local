// SPDX-License-Identifier: AGPL-3.0-only
// What a drawing of the part shows (ROADMAP.md D8), read off its STEP by the
// CAD kernel (occt-wasm, as stepfaces.js): the edges of the solid as they are
// seen from the front, the top, the right and at an angle, hidden ones told
// from seen; and its sizes — the box, the round holes and pegs with how they
// repeat, the rounds. So every figure on the sheet is the model's own.
//
// Each size is held against the scan's readings on the part
// (deviation-reference.ply): one whose surfaces the scan hardly saw was
// inferred, not measured (provenance.js), and is marked so.
//
// Seconds on a part of thousands of faces: run in a worker (scanwork.js
// drawReadApart).

import fs from 'node:fs'
import { readDeviationPly } from './deviation.js'
import { pattern2d } from './details.js'
import { INFERRED } from './provenance.js'

let kernel = null
const theKernel = () => (kernel ??= import('occt-wasm').then(({ OcctKernel }) => OcctKernel.init()))

/** The views: to: from the part toward who looks at it; x: what lies to the right on the sheet; u, v: the part's axes along the sheet's. */
const S2 = Math.SQRT1_2
export const VIEWS = {
  front: { to: [0, -1, 0], x: [1, 0, 0], u: 0, v: 2, along: 1 },
  top: { to: [0, 0, 1], x: [1, 0, 0], u: 0, v: 1, along: 2 },
  side: { to: [1, 0, 0], x: [0, 1, 0], u: 1, v: 2, along: 0 },
  iso: { to: [1, -1, 1], x: [S2, S2, 0] },
}
/** Past so many edges a view leaves out the hidden ones: a sheet black with dashes says nothing. */
const MANY_EDGES = 1500
/** Holes and pegs go this far round at least (standards.js roundFeatures). */
const WHOLE = 0.75
/** Shorter than this along its axis, mm, a cylinder is a sliver at an edge, no hole or peg. */
const SLIVER = 0.1
/** Alike within this, mm: a diameter, a radius, a place on a line. */
const SAME = 0.02
/** The scan's readings taken for a surface's own: this near it, mm (the readings lie on a mesh a little inside a round). */
const ON = 0.06

const xyz = (a) => ({ x: a[0], y: a[1], z: a[2] })
const arr = (p) => [p.x, p.y, p.z]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const r4 = (v) => Math.round(v * 1e4) / 1e4 + 0

/** One projected edge as the sheet draws it, in the view's own axes (mm): a line, a circle, an arc (counter-clockwise, radians), or points. */
function flat(k, edge, fine) {
  const kind = k.curveType(edge)
  const { first, last } = k.curveParameters(edge)
  const at = (t) => k.curvePointAtParam(edge, t)
  const [a, b] = [at(first), at(last)]
  if (kind === 'line') return Math.hypot(b.x - a.x, b.y - a.y) > 1e-6 ? { line: [a.x, a.y, b.x, b.y].map(r4) } : null
  if (kind === 'circle') {
    const c = k.curveData(edge)
    const [x, y, r] = [c.center.x, c.center.y, c.radius].map(r4)
    if (Math.abs(last - first) > 2 * Math.PI - 1e-6) return { circle: [x, y, r] }
    const angle = (p) => Math.atan2(p.y - c.center.y, p.x - c.center.x)
    const [from, to] = c.axis.z > 0 ? [a, b] : [b, a]
    return { arc: [x, y, r, angle(from), angle(to)] }
  }
  // Points along it by halves, closer until each middle is as near its chord as fine (the kernel's own wireframe of an
  // ellipse shows its corners); one that comes back to its start is halved once at least.
  const out = [[a.x, a.y]]
  const half = (t0, p0, t1, p1, deep) => {
    const tm = (t0 + t1) / 2
    const c = at(tm)
    const pm = [c.x, c.y]
    const [dx, dy] = [p1[0] - p0[0], p1[1] - p0[1]]
    const l = Math.hypot(dx, dy)
    const off = l > 1e-9 ? Math.abs((pm[0] - p0[0]) * dy - (pm[1] - p0[1]) * dx) / l : Math.hypot(pm[0] - p0[0], pm[1] - p0[1])
    if (deep < 3 || (off > fine && deep < 9)) half(t0, p0, tm, pm, deep + 1), half(tm, pm, t1, p1, deep + 1)
    else out.push(p1)
  }
  half(first, [a.x, a.y], last, [b.x, b.y], 0)
  const points = out.map((p) => p.map(r4)).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1])
  return points.length > 1 ? { points } : null
}

/** The edges of a view: { seen, smooth (seen, where two faces run into each other), hidden }, each a list as flat() gives; drawn once. */
function viewOf(k, shape, { to, x }, fine, hidden) {
  const p = k.projectEdges(shape, xyz([0, 0, 0]), xyz(to), xyz(x))
  const have = new Set()
  const take = (...names) => {
    const out = []
    for (const n of names) {
      let edges
      try {
        edges = k.getSubShapes(p[n], 'edge')
      } catch {
        continue // none of that kind
      }
      for (const e of edges) {
        const f = flat(k, e, fine)
        if (!f) continue
        const key = JSON.stringify(f.line ? [f.line.slice(0, 2), f.line.slice(2)].map((q) => q.map((v) => v.toFixed(3)).join()).sort() : Object.values(f)[0], (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v))
        if (have.has(key)) continue
        have.add(key)
        out.push(f)
      }
    }
    return out
  }
  const seen = take('visibleSharp', 'visibleOutline')
  const smooth = take('visibleSmooth')
  return { seen, smooth, hidden: hidden && seen.length < MANY_EDGES ? take('hiddenSharp', 'hiddenOutline') : [] }
}

/** The faces with their triangles: [{ s (surfaceData), tris: [first, count] }], and the mesh. */
function facesOf(k, shape, size) {
  const mesh = k.meshShape(shape, { linearDeflection: Math.max(0.01, size / 4000), angularDeflection: 0.15 })
  const handles = k.getSubShapes(shape, 'face')
  const { faceGroups: g, faceGroupsIndexed: of } = mesh
  const faces = handles.map((h) => ({ s: k.surfaceData(h), tris: [] }))
  for (let i = 0; i < of.length; i++) faces[of[i]].tris.push([g[3 * i] / 3, g[3 * i + 1] / 3])
  const { offsets, values } = k.ancestorsIndexed(shape, 'edge', 'face')
  const meets = handles.map(() => new Set())
  for (let e = 0; e + 1 < offsets.length; e++) {
    const on = Array.from(values.slice(offsets[e], offsets[e + 1]))
    for (const a of on) for (const b of on) if (a !== b) meets[a].add(b)
  }
  return { mesh, faces, meets }
}

/** A line in space the same however it is written: its direction with the first clear component positive, and its point nearest the origin. */
function lineOf(location, axis) {
  const l = Math.hypot(...axis)
  let a = axis.map((v) => v / l)
  if (a[a.findIndex((v) => Math.abs(v) > 1e-6)] < 0) a = a.map((v) => -v)
  const t = dot(location, a)
  return { a, foot: location.map((v, i) => v - t * a[i]) }
}
const sameLine = (p, q) => Math.abs(dot(p.a, q.a)) > 0.99999 && Math.hypot(...p.foot.map((v, i) => v - q.foot[i])) < SAME

/** The cylinders of a solid: { a, foot, r, bore, from, to (along a), round (the share of a turn), faces }, the faces on one line and radius one. */
function cylindersOf({ mesh, faces }) {
  const { positions: P, normals: N, indices: I } = mesh
  const out = []
  faces.forEach((f, index) => {
    if (f.s.kind !== 'cylinder' || !f.tris.length) return
    const line = lineOf(arr(f.s.location), arr(f.s.axis))
    const u = Math.abs(line.a[0]) < 0.9 ? [0, -line.a[2], line.a[1]] : [line.a[2], 0, -line.a[0]]
    const lu = Math.hypot(...u)
    const e1 = u.map((v) => v / lu)
    const e2 = [line.a[1] * e1[2] - line.a[2] * e1[1], line.a[2] * e1[0] - line.a[0] * e1[2], line.a[0] * e1[1] - line.a[1] * e1[0]]
    let c = out.find((x) => x.r && Math.abs(x.r - f.s.radius) < SAME / 2 && sameLine(x, line))
    const turn = new Uint8Array(180)
    let [from, to, outward] = [Infinity, -Infinity, 0]
    for (const [first, count] of f.tris) {
      for (let t = first; t < first + count; t++) {
        const angles = []
        for (let j = 0; j < 3; j++) {
          const i = 3 * I[3 * t + j]
          const d = [0, 1, 2].map((x) => P[i + x] - line.foot[x])
          const h = dot(d, line.a)
          from = Math.min(from, h)
          to = Math.max(to, h)
          angles.push(Math.atan2(dot(d, e2), dot(d, e1)))
          outward += dot(d.map((v, x) => v - h * line.a[x]), [N[i], N[i + 1], N[i + 2]])
        }
        // A triangle's own stretch of the turn, the short way round.
        const a0 = angles[0]
        const rel = angles.map((x) => Math.atan2(Math.sin(x - a0), Math.cos(x - a0)))
        const lo = a0 + Math.min(...rel)
        const hi = a0 + Math.max(...rel)
        for (let x = lo + 0.005; x < hi; x += Math.PI / 180) turn[((Math.floor((x * 90) / Math.PI) % 180) + 180) % 180] = 1
      }
    }
    const bore = outward < 0
    if (c && c.bore !== bore) c = null
    if (!c) out.push((c = { ...line, e1, e2, r: f.s.radius, bore, from, to, turn, faces: [] }))
    c.from = Math.min(c.from, from)
    c.to = Math.max(c.to, to)
    turn.forEach((v, i) => v && (c.turn[i] = 1))
    c.faces.push(index)
  })
  for (const c of out) c.round = c.turn.reduce((n, v) => n + v, 0) / 180
  return out
}

/**
 * Whether a line from a point, one way, meets a face of the part but own ones: the hole's walls, which never close it,
 * though the kernel's mesh of one may have a triangle right across it at its seam (seen on a bore of the bench's
 * flange). Plain numbers throughout: it is asked for every hole, of every triangle.
 */
function hits({ mesh: { positions: P, indices: I }, faces }, own, from, way) {
  return faces.some((f, i) => !own.includes(i) && f.tris.some(([first, count]) => meetsAny(P, I, 3 * first, 3 * (first + count), from, way)))
}
function meetsAny(P, I, start, end, [ox, oy, oz], [wx, wy, wz]) {
  for (let t = start; t < end; t += 3) {
    const [i, j, k] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]]
    const [ax, ay, az] = [P[i], P[i + 1], P[i + 2]]
    const [ex, ey, ez] = [P[j] - ax, P[j + 1] - ay, P[j + 2] - az]
    const [fx, fy, fz] = [P[k] - ax, P[k + 1] - ay, P[k + 2] - az]
    const [px, py, pz] = [wy * fz - wz * fy, wz * fx - wx * fz, wx * fy - wy * fx]
    const det = ex * px + ey * py + ez * pz
    // Along a wall, or as good as: what the way leans toward by a rounding error stops nothing.
    if (Math.abs(det) <= 1e-4 * Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx)) continue
    const [sx, sy, sz] = [ox - ax, oy - ay, oz - az]
    const u = (sx * px + sy * py + sz * pz) / det
    if (u < 0 || u > 1) continue
    const [qx, qy, qz] = [sy * ez - sz * ey, sz * ex - sx * ez, sx * ey - sy * ex]
    const v = (wx * qx + wy * qy + wz * qz) / det
    if (v < 0 || u + v > 1) continue
    if ((fx * qx + fy * qy + fz * qz) / det > 1e-6) return true
  }
  return false
}

/** How the scan backs a surface: takes readings' numbers by where they lie (on(x, y, z)); true where it was inferred, null with none to tell by. */
function inferredBy(readings, on) {
  if (!readings) return null
  const { positions: P, values, count } = readings
  let n = 0
  let seen = 0
  for (let i = 0; i < count; i++) {
    if (!on(P[3 * i], P[3 * i + 1], P[3 * i + 2])) continue
    n++
    if (!Number.isNaN(values[i])) seen++
  }
  return n < 5 ? null : seen / n < INFERRED
}

/** Rounds: part of a cylinder, or of a ring, that runs smoothly into a face on each side: [{ r, count, inferred, end: { along, at } — those seen as an arc from one side, at the middle of each }]. Those that meet are one round. */
function roundsOf({ mesh, faces, meets }, cylinders, readings) {
  const { positions: P, normals: N, indices: I } = mesh
  const whole = new Set(cylinders.filter((c) => c.round >= WHOLE).flatMap((c) => c.faces))
  /** Each corner of a face by its place, with its normal there. */
  const cornersOf = (f) => {
    if (faces[f].corners) return faces[f].corners
    const m = new Map()
    for (const [first, count] of faces[f].tris) for (let j = 3 * first; j < 3 * (first + count); j++) {
      const i = 3 * I[j]
      m.set(`${P[i].toFixed(3)},${P[i + 1].toFixed(3)},${P[i + 2].toFixed(3)}`, [N[i], N[i + 1], N[i + 2]])
    }
    return (faces[f].corners = m)
  }
  /** Two faces run smoothly into each other: at the places they share, most of them, they face the same way. */
  const smooth = (f, g) => {
    let same = 0
    let shared = 0
    for (const [key, n] of cornersOf(f)) {
      const m = cornersOf(g).get(key)
      if (!m) continue
      shared++
      if (dot(n, m) > 0.995) same++
    }
    return shared >= 2 && same >= 0.8 * shared
  }
  const ones = []
  faces.forEach((f, i) => {
    const r = f.s.kind === 'cylinder' && !whole.has(i) ? f.s.radius : f.s.kind === 'torus' ? f.s.minorRadius : null
    if (!r || [...meets[i]].filter((j) => smooth(i, j)).length < 2) return
    const c = cylinders.find((x) => x.faces.includes(i))
    ones.push({ i, r, c })
  })
  const out = []
  const left = new Set(ones)
  while (left.size) {
    const chain = [left.values().next().value]
    left.delete(chain[0])
    for (const x of chain) for (const y of left) if (Math.abs(x.r - y.r) < SAME && meets[x.i].has(y.i)) chain.push(y), left.delete(y)
    let same = out.find((g) => Math.abs(g.r - chain[0].r) < SAME)
    if (!same) out.push((same = { r: r4(chain[0].r), count: 0, faces: [], ends: [] }))
    same.count++
    same.faces.push(...chain.map((x) => x.i))
    if (chain.length === 1 && chain[0].c) same.ends.push(chain[0].c)
  }
  return out.map(({ faces: own, ends, ...g }) => {
    const box = own.map((i) => {
      const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      for (const [first, count] of faces[i].tris) for (let j = 3 * first; j < 3 * (first + count); j++) for (let x = 0; x < 3; x++) {
        b[x] = Math.min(b[x], P[3 * I[j] + x] - ON)
        b[x + 3] = Math.max(b[x + 3], P[3 * I[j] + x] + ON)
      }
      return b
    })
    const inferred = inferredBy(readings, (x, y, z) => box.some((b) => x >= b[0] && y >= b[1] && z >= b[2] && x <= b[3] && y <= b[4] && z <= b[5]))
    // Those seen as an arc from the front, the top or the side, the way the most of them are, each with the middle of its arc.
    const way = (c) => c.a.findIndex((v) => Math.abs(v) > 0.99999)
    const along = [0, 1, 2].map((a) => ends.filter((c) => way(c) === a)).sort((a, b) => b.length - a.length)[0]
    const middle = (c) => {
      const [s, t] = c.turn.reduce((m, v, i) => (v ? [m[0] + Math.sin(((i + 0.5) * Math.PI) / 90), m[1] + Math.cos(((i + 0.5) * Math.PI) / 90)] : m), [0, 0])
      const l = Math.hypot(s, t) || 1
      return c.foot.map((v, i) => r4(v + (c.r * (t * c.e1[i] + s * c.e2[i])) / l))
    }
    return { ...g, inferred, end: along.length ? { along: way(along[0]), at: along.map(middle) } : null }
  }).sort((a, b) => b.count - a.count || b.r - a.r)
}

/** Holes and pegs alike — side, size, direction, depth — as one: { bore, d, along (0 x, 1 y, 2 z, or null at an angle), through, depth, at: [[x, y, z]], pattern, inferred }. */
function holesOf(got, cylinders, readings) {
  const groups = []
  for (const c of cylinders) {
    if (c.round < WHOLE || c.to - c.from < SLIVER) continue
    const along = c.a.findIndex((v) => Math.abs(v) > 0.99999)
    const mid = (c.from + c.to) / 2
    const at = c.foot.map((v, i) => v + mid * c.a[i])
    let through = null
    if (c.bore) {
      // Off the middle a little: a flat bottom's triangles meet there.
      const p = at.map((v, i) => v + c.r * (0.131 * c.e1[i] + 0.073 * c.e2[i]))
      // The wider end of a stepped hole has its own depth, though the narrow one goes on through it.
      const stepped = cylinders.some((o) => o !== c && o.bore && o.round >= WHOLE && o.r < c.r - SAME && sameLine(o, c))
      through = !stepped && !hits(got, c.faces, p, c.a) && !hits(got, c.faces, p, c.a.map((v) => -v))
    }
    const depth = c.to - c.from
    const d = 2 * c.r
    const inferred = inferredBy(readings, (x, y, z) => {
      const q = [x - c.foot[0], y - c.foot[1], z - c.foot[2]]
      const h = dot(q, c.a)
      return h > c.from + 1e-3 && h < c.to - 1e-3 && Math.abs(Math.hypot(...q.map((v, i) => v - h * c.a[i])) - c.r) < ON
    })
    let g = groups.find((x) => x.bore === c.bore && Math.abs(x.d - d) < SAME && x.along === (along < 0 ? null : along) && x.through === through && Math.abs(x.depth - depth) < SAME)
    if (!g) groups.push((g = { bore: c.bore, d: r4(d), along: along < 0 ? null : along, through, depth: r4(depth), at: [], inferred: false }))
    g.at.push(at.map(r4))
    if (inferred) g.inferred = true
    else if (inferred === null && !readings) g.inferred = null
  }
  for (const g of groups) {
    const view = Object.values(VIEWS).find((v) => v.along === g.along && v.u !== undefined)
    g.pattern = view ? layoutOf(g.at.map((p) => [p[view.u], p[view.v]])) : null
  }
  return groups
}

/** How several alike lie: a bolt circle { pcd, center }, a row { pitch, dir, n }, a grid { pitch, pitch2, dirs, cols, rows }, or null. */
export function layoutOf(points) {
  if (points.length === 2) {
    const d = [points[1][0] - points[0][0], points[1][1] - points[0][1]]
    const l = Math.hypot(...d)
    return l > SAME ? { kind: 'linear', n: 2, pitch: r4(l), dirs: [d.map((v) => v / l)] } : null
  }
  const p = pattern2d(points, SAME)
  if (!p) return null
  if (p.kind === 'circular') return { kind: 'circular', n: p.count, pcd: r4(2 * p.radius), center: p.center }
  if (p.kind === 'linear') return { kind: 'linear', n: p.count, pitch: p.pitch, dirs: p.dirs }
  return { kind: 'grid', n: points.length, pitch: p.pitch, pitch2: p.pitch2, cols: p.cols, rows: p.rows, dirs: p.dirs }
}

/**
 * All of it: { box: { min, max, inferred: [x, y, z] }, views: { front, top, side, iso }, holes, rounds, solids }.
 * step: the STEP file; matrix: what takes it to the run's axes (scanframe.js toRunMatrix), or null; readings: the
 * part's deviation readings, in the run's axes, or null.
 */
export async function readDrawing({ step, matrix = null, readings: file = null }) {
  const k = await theKernel()
  try {
    let shape = k.importStep(fs.readFileSync(step, 'utf8'))
    if (matrix) shape = k.transform(shape, matrix.slice(0, 12))
    const solids = k.subShapeCount(shape, 'solid')
    const rough = k.getBoundingBox(shape, false)
    const size = Math.hypot(rough.xmax - rough.xmin, rough.ymax - rough.ymin, rough.zmax - rough.zmin)
    const got = facesOf(k, shape, size)
    // The box off the triangles and the edges' own ends: the kernel's box of a curved part stands a hair proud.
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    const P = got.mesh.positions
    for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) {
      if (P[i + a] < min[a]) min[a] = P[i + a]
      if (P[i + a] > max[a]) max[a] = P[i + a]
    }
    const cylinders = cylindersOf(got)
    // …and off a round lying across an axis, whose highest line the triangles may miss.
    for (const c of cylinders) {
      if (c.round < WHOLE || c.bore) continue
      for (let a = 0; a < 3; a++) {
        if (Math.abs(c.a[a]) > 1e-6) continue
        min[a] = Math.min(min[a], c.foot[a] - c.r)
        max[a] = Math.max(max[a], c.foot[a] + c.r)
      }
    }
    const readings = file && fs.existsSync(file) ? readDeviationPly(file) : null
    const inferred = [0, 1, 2].map((a) => {
      const ends = [min[a], max[a]].map((v) => inferredBy(readings, (...p) => Math.abs(p[a] - v) < ON))
      return ends.includes(true)
    })
    const fine = Math.max(0.005, size / 3000)
    const views = Object.fromEntries(Object.entries(VIEWS).map(([name, v]) => [name, viewOf(k, shape, v, fine, name !== 'iso')]))
    return { box: { min: min.map(r4), max: max.map(r4), inferred }, views, holes: holesOf(got, cylinders, readings), rounds: roundsOf(got, cylinders, readings), solids }
  } finally {
    k.releaseAll()
  }
}
