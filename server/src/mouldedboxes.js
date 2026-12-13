// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Moulded parts of several hollow boxes (ROADMAP A3): a bracket whose arm is
// open underneath and whose plate is open behind has no outline a section
// closes, and no wall all round that one end opens. Each box is told by its
// roof — a flat face with another looking back at it one wall behind — and by
// the walls round the roof's inside: four sides, each with its own two faces
// or, where the scan shows one of them, the part's wall. The outsides are built
// as solid boxes drafted as their walls lean, joined and rounded; then each
// cavity is cut from its open end, drafted as the insides lean — a moulding's
// inside often stands upright in an outside that leans — and rounded.
// One more candidate (pipeline.js), kept only where it fits the scan better.

import { draftFeature, MIN_DEG } from './walldraft.js'
import { addEdgeFeature, readRounds, roundSize } from './rounds.js'

const AXES = ['x', 'y', 'z']
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const round = (v, d = 1000) => Math.round(v * d) / d + 0
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}
const mainAxis = (n) => n.map(Math.abs).reduce((m, v, k, all) => (v > all[m] ? k : m), 0)
const size = (b, k) => b.max[k] - b.min[k]
const shared = (a, b, k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])

/** A wall, mm: a moulding's. Its two faces are parallel within this, degrees. */
const WALL = [0.6, 4]
const COS_OPPOSED = Math.cos((3 * Math.PI) / 180)
/** A roof is this share of the largest face at least; and square to its axis within this. */
const ROOF_SHARE = 0.12
const COS_SQUARE = Math.cos((3 * Math.PI) / 180)
/** A side wall's inside is found this far past the roof inside's edge, mm, or this many walls: a round between them. */
const EDGE = 2
const EDGE_WALLS = 4
/** A side leans at most this, degrees. */
const SIN_SIDE = Math.sin((8 * Math.PI) / 180)
/** Boxes at most. */
const MOST = 4

const behind = (a, b) => (dot(a.normal, [0, 1, 2].map((k) => a.point[k] - b.point[k])) + dot(b.normal, [0, 1, 2].map((k) => b.point[k] - a.point[k]))) / 2
/** Where a side's plane stands on axis m at a level along axis i. */
const at = (f, m, i, level) => f.point[m] - (f.normal[i] / f.normal[m]) * (level - f.point[i])
const leanOf = (f, i) => (Math.asin(f.normal[i]) * 180) / Math.PI

/**
 * The boxes a part is made of, off the scan's flat faces (regions.json): [{ i (its pull's axis), up (the way its roof looks:
 * 1 or −1), roof (the roof's level), rim (where it opens), wall, sides: [{ m, s (the way it looks), at (its outside, at
 * level), leanDeg }], level }], or null with fewer than two. ends: the part's extent along X, Y, Z.
 */
export function readBoxes(faces, ends) {
  const planes = (faces ?? []).filter((f) => f.kind === 'plane' && Array.isArray(f.normal) && Array.isArray(f.point) && f.box)
  const most = Math.max(0, ...planes.map((f) => f.area))
  const squared = (f) => Math.abs(f.normal[mainAxis(f.normal)]) >= COS_SQUARE
  const pairs = []
  for (const o of planes) {
    if (o.area < ROOF_SHARE * most || !squared(o)) continue
    const i = mainAxis(o.normal)
    const [m, n] = [0, 1, 2].filter((k) => k !== i)
    const back = planes
      .filter((f) => f !== o && squared(f) && dot(f.normal, o.normal) <= -COS_OPPOSED && f.area >= ROOF_SHARE * most * 0.5 && [m, n].every((k) => shared(o.box, f.box, k) >= 0.5 * Math.min(size(o.box, k), size(f.box, k))))
      .map((f) => ({ o, f, i, m, n, t: behind(o, f) }))
      .filter((p) => p.t >= WALL[0] && p.t <= WALL[1])
      .sort((p, q) => p.t - q.t)[0]
    if (back) pairs.push(back)
  }
  const boxes = []
  const used = new Set()
  for (const p of pairs.sort((x, y) => y.o.area - x.o.area)) {
    const { i, m, n, o, f } = p
    // A wall is one box's roof, not two's back to back.
    if (used.has(o) || used.has(f)) continue
    const up = Math.sign(o.normal[i])
    // Its sides: the faces looking in at the roof's inside, just past its edges, reaching from it the way it opens.
    const below = (g) => (up > 0 ? f.point[i] - g.box.min[i] : g.box.max[i] - f.point[i]) > 2 * p.t
    const sideAt = (k, s) => {
      const other = k === m ? n : m
      const edge = s > 0 ? f.box.max[k] : f.box.min[k]
      const reach = Math.max(EDGE, EDGE_WALLS * p.t)
      const inner = planes
        .filter((g) => mainAxis(g.normal) === k && Math.sign(g.normal[k]) === -s && Math.abs(g.normal[i]) <= SIN_SIDE && shared(g.box, f.box, other) > 0.15 * Math.min(size(g.box, other), size(f.box, other)))
        .filter((g) => s * (g.point[k] - edge) > -reach && s * (g.point[k] - edge) < reach && below(g))
        .sort((a, b) => b.area - a.area)[0]
      // Its outside: the face one wall out, looking away.
      const outer = planes
        .filter((g) => mainAxis(g.normal) === k && Math.sign(g.normal[k]) === s && Math.abs(g.normal[i]) <= SIN_SIDE && shared(g.box, f.box, other) > 0.15 * Math.min(size(g.box, other), size(f.box, other)))
        .filter((g) => (inner ? behind(g, inner) >= WALL[0] * 0.8 && behind(g, inner) <= 2 * p.t : s * (g.point[k] - edge) > 0 && s * (g.point[k] - edge) < reach + p.t) && below(g))
        .sort((a, b) => b.area - a.area)[0]
      return { k, s, inner, outer }
    }
    const sides = [sideAt(m, -1), sideAt(m, 1), sideAt(n, -1), sideAt(n, 1)]
    // Three sides of four at least, two of them with both their faces.
    if (sides.filter((x) => x.inner || x.outer).length < 3 || sides.filter((x) => x.inner && x.outer).length < 2) continue
    const ts = [p.t, ...sides.filter((x) => x.inner && x.outer).map((x) => behind(x.outer, x.inner))]
    const wall = median(ts)
    const walls = sides.flatMap((x) => [x.inner, x.outer]).filter(Boolean)
    // It opens where its walls end, the way its roof does not look: at the part's end there where they come near it.
    const low = up > 0 ? Math.min(...walls.map((g) => g.box.min[i])) : Math.max(...walls.map((g) => g.box.max[i]))
    const end = up > 0 ? ends[i].lo : ends[i].hi
    const rim = Math.abs(low - end) < 1 ? end : low
    const depth = up * (o.point[i] - rim)
    if (depth < 2 * wall) continue
    const level = round((o.point[i] + rim) / 2)
    const out = sides.map(({ k, s, inner, outer }) => {
      // A side's faces in one plane, or nearly: where most of their area stands.
      const face = (g, way) => {
        if (!g) return null
        const like = planes.filter((q) => mainAxis(q.normal) === k && Math.sign(q.normal[k]) === way && Math.abs(q.normal[i]) <= SIN_SIDE && Math.abs(at(q, k, i, level) - at(g, k, i, level)) < 0.25 && [m, n, i].filter((x) => x !== k).every((x) => shared(q.box, { min: f.box.min.map((v) => v - 3), max: f.box.max.map((v) => v + 3) }, x) > 0 || x === i))
        const area = like.reduce((a, q) => a + q.area, 0)
        const mean = (fn) => like.reduce((a, q) => a + q.area * fn(q), 0) / area
        const lean = mean((q) => leanOf(q, i))
        // And the way it leans along its own length, about where it was read.
        const o2 = [m, n].find((x) => x !== k)
        const across = mean((q) => (Math.asin(q.normal[o2]) * 180) / Math.PI)
        return { at: mean((q) => at(q, k, i, level)), leanDeg: Math.abs(lean) >= MIN_DEG ? round(lean, 10) : 0, ...(Math.abs(across) >= MIN_DEG && Math.abs(across) < 6 ? { across: { k: o2, deg: round(across, 10), about: round(mean((q) => q.point[o2])) } } : {}) }
      }
      const [x, y] = [face(outer, s), face(inner, -s)]
      const o2 = x ?? (y ? { at: y.at + s * wall, leanDeg: 0 } : { at: s > 0 ? ends[k].hi : ends[k].lo, leanDeg: 0 })
      const i2 = y ?? { at: o2.at - s * wall, leanDeg: -o2.leanDeg }
      return { m: k, s, out: { ...o2, at: round(o2.at) }, in: { ...i2, at: round(i2.at) } }
    })
    // The roof's own lean, outside and in: about which axis, and how far.
    const roofLean = (g) => [m, n].map((k) => ({ k, deg: round((Math.asin(g.normal[k]) * 180) / Math.PI, 10), about: g.point[k] })).filter((x) => Math.abs(x.deg) >= MIN_DEG)
    const box = { i, up, roof: { out: round(o.point[i]), in: round(f.point[i]), outLean: roofLean(o), inLean: roofLean(f) }, rim: round(rim), wall: round(wall, 100), sides: out, level }
    // Another box's wall seen from its other side is no box.
    if (!boxes.some((b) => b.i === i && b.up === up && Math.abs(b.roof.out - box.roof.out) < 0.5)) boxes.push(box)
    used.add(o).add(f)
    // Its own sides are no other box's roof; a wall that goes on past it may be.
    const [from, to] = [Math.min(rim, o.point[i]), Math.max(rim, o.point[i])]
    for (const g of walls) if (g.box.min[i] > from - 2 * wall && g.box.max[i] < to + 2 * wall) used.add(g)
    if (boxes.length >= MOST) break
  }
  return boxes.length >= 2 ? boxes : null
}

/** The boxes in words: "2 hollow boxes, walls 1.25 and 1.3 mm". */
export const boxesWords = (boxes) => `${boxes.length} hollow boxes, ${boxes.map((b) => `a ${b.wall} mm wall open along ${b.up > 0 ? '−' : '+'}${AXES[b.i].toUpperCase()}`).join(', ')}`

const ok = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/** The boxes built, joined, hollowed: { body, features, rounds } or null with nothing left behind. */
export async function buildBoxes({ boxes, tryCall, log = () => {}, name = 'Body boxes' }) {
  const made = []
  const rounds = []
  const add = async (feature) => {
    // A round with a time limit of its own; one stopped at it is taken off there.
    const r = feature.kind === 'fillet' ? ((await addEdgeFeature(tryCall, feature, { quiet: true })).answer ?? null) : await tryCall('reverse_feature_add', { feature, detail: 'none' }, { quiet: true })
    if (ok(r)) {
      made.push(feature.name)
      return r
    }
    if (Number.isFinite(r?.json?.id)) await tryCall('reverse_feature_remove', { feature: feature.name, detail: 'none' }, { quiet: true })
    return null
  }
  const undo = async () => {
    for (const feature of [...made].reverse()) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
    return null
  }
  const planesOf = async (body) => (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'plane' } }, { quiet: true }))?.json?.bodies?.flatMap((x) => x.faceList ?? []) ?? []
  // A solid box: its sides where a side's out or in stands, from its rim (past it, a cavity's) to its roof, drafted.
  const block = async (b, which, body, sketch) => {
    const [lo, hi] = [[0, 0, 0], [0, 0, 0]]
    lo[b.i] = hi[b.i] = b.level
    for (const s of b.sides) (s.s > 0 ? hi : lo)[s.m] = s[which].at
    if ([0, 1, 2].some((a) => a !== b.i && hi[a] - lo[a] < 2 * b.wall)) return false
    const rim = b.rim - (which === 'in' ? b.up : 0)
    const [from, to] = [rim - b.level, b.roof[which] - b.level].sort((x, y) => x - y).map((v) => round(v))
    if (!(await add({ kind: 'sketch', name: sketch, plane: { kind: 'world', axis: AXES[b.i], offset: b.level }, sketch: { shapes: [{ kind: 'rectangle', from: lo, to: hi, world: true }] } }))) return false
    if (!(await add({ kind: 'extrude', name: body, sketchId: sketch, regions: 'all', extent: { kind: 'distance', from, to }, op: 'new' }))) return false
    // scan.draft's sign, as draftFeature takes it: positive where a face looks along the axis. A cavity's faces look the other way.
    const leaning = b.sides.filter((s) => s[which].leanDeg)
    if (leaning.length) {
      const faces = await planesOf(body)
      const groups = leaning.map((s) => ({ faces: faces.filter((q) => q.normal?.[s.m] * s.s > 0.99), deg: which === 'out' ? s.out.leanDeg : -s.in.leanDeg })).filter((g) => g.faces.length)
      const draft = (gs, nm) => add({ ...draftFeature({ body, i: b.i, at: b.level, turn: 1, groups: gs }), name: nm })
      // All at once, else each side by itself: one that will not lean keeps no other from it.
      if (groups.length && !(await draft(groups, `${body} draft`))) for (const [j, g] of groups.entries()) await draft([g], `${body} draft ${j + 1}`)
    }
    for (const s of b.sides.filter((q) => q[which].across)) {
      const { k, deg, about } = s[which].across
      const side = (await planesOf(body)).filter((q) => q.normal?.[s.m] * s.s > 0.99)
      if (side.length) await add({ ...draftFeature({ body, i: k, at: about, turn: 1, groups: [{ faces: side, deg: which === 'out' ? deg : -deg }] }), name: `${body} side ${AXES[s.m]}${s.s > 0 ? '+' : '-'} draft` })
    }
    for (const x of which === 'out' ? b.roof.outLean : b.roof.inLean) {
      const roof = (await planesOf(body)).filter((q) => q.normal?.[b.i] * b.up > 0.99)
      if (roof.length) await add({ ...draftFeature({ body, i: x.k, at: x.about, turn: 1, groups: [{ faces: roof, deg: which === 'out' ? x.deg : -x.deg }] }), name: `${body} roof draft` })
    }
    return true
  }
  const bodies = boxes.map((_, k) => (k ? `Box ${k + 1}` : name))
  for (const [k, b] of boxes.entries()) if (!(await block(b, 'out', bodies[k], `Sketch box ${k + 1}`))) return undo()
  const rest = bodies.slice(1)
  if (!(await add({ kind: 'boolean', name: 'Boxes joined', op: 'join', body: name, tool: rest.length > 1 ? rest : rest[0] }))) return undo()
  const atRim = (p) => boxes.some((b) => Math.abs(p[b.i] - b.rim) < 0.2)
  const least = Math.min(...boxes.map((b) => b.wall))
  // The largest first, each size by itself: a smaller runs round a larger, not the other way. An edge a round before it
  // took is there no more; one that will not build is left, its size's others tried one at a time.
  const roundOff = async (tag) => {
    const found = await readRounds({ tryCall, body: name })
    const read = [...found.one, ...found.running.map((e) => ({ mid: e.mid, radius: e.plain ?? (e.radius[0] + e.radius[1]) / 2 }))]
      .map((e) => ({ mid: e.mid, radius: roundSize(e.radius) }))
      .filter((e) => !atRim(e.mid) || e.radius >= 2 * least)
    for (const radius of [...new Set(read.map((e) => e.radius))].sort((x, y) => y - x)) {
      const edges = read.filter((e) => e.radius === radius).map((e) => ({ through: { at: e.mid }, optional: true }))
      const feature = (es, nm) => ({ kind: 'fillet', name: nm, body: name, edges: es, radius })
      const nm = `Round R${radius.toFixed(2)} ${tag}`
      if (await add(feature(edges, nm))) rounds.push({ radius, edges: edges.length, feature: nm })
      else if (edges.length > 1) for (const [j, e] of edges.entries()) if (await add(feature([e], `${nm} ${j + 1}`))) rounds.push({ radius, edges: 1, feature: `${nm} ${j + 1}` })
    }
  }
  await roundOff('outside')
  for (const [k, b] of boxes.entries()) {
    if (!(await block(b, 'in', `Cavity ${k + 1}`, `Sketch cavity ${k + 1}`)) || !(await add({ kind: 'boolean', name: `Hollow ${k + 1}`, op: 'cut', body: name, tool: `Cavity ${k + 1}` }))) {
      log('A hollow box would not build: left')
      return undo()
    }
  }
  await roundOff('inside')
  return { body: name, features: made, rounds }
}
