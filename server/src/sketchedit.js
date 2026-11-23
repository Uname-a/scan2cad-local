// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A part's sketches changed piece by piece (ROADMAP C4; public/sketcher.js is
// the sheet): lines, arcs and circles moved, drawn and taken out, relations
// and dimensions given and let go, over the scan's cut. Banana Scan solves
// them (reverse_sketch_edit); here the steps are checked, played and read back.
//
// A change is a list of steps, not the sketch it comes to: a fitted piece
// moved by hand lets its scan points go, and a sketch handed back whole has
// them again and pulls it back. Played from the part as saved, the same steps
// come to the same sketch. They are played with the rollback bar just under
// the sketch, so that nothing is built but once, after the last.

/** A step's parts, and what each may hold. */
const OP_KEYS = new Set(['set', 'add', 'remove', 'trim'])
const ADD_KEYS = new Set(['entities', 'shapes', 'constraints', 'rounds', 'infer'])
const PIECES = new Set(['line', 'arc', 'circle', 'point', 'spline'])
const SHAPES = new Set(['rectangle', 'slot', 'polygon', 'polyline'])
export const RELATIONS = ['coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'tangent', 'concentric', 'equal', 'pointOn', 'collinear', 'symmetric', 'length', 'distance', 'radius', 'diameter', 'angle']
export const MAX_OPS = 300
const MAX_CHARS = 200000
/** Under this a line has no length, a circle no radius, mm. */
const NO_SIZE = 1e-3
/** The scan's cut: chains at most, and corners in each. */
const MAX_CHAINS = 60
const CHAIN_POINTS = 1500

/** Every number in it a number, and nothing deeper than a step is. */
function sound(v, depth = 0) {
  if (depth > 8) return false
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) < 1e6
  if (v === null || typeof v === 'boolean') return true
  if (typeof v === 'string') return v.length <= 200
  if (Array.isArray(v)) return v.every((x) => sound(x, depth + 1))
  if (typeof v === 'object') return Object.values(v).every((x) => sound(x, depth + 1))
  return false
}

const plain = (o) => Boolean(o) && typeof o === 'object' && !Array.isArray(o)

/** The steps of a change, checked; throws with the one that cannot be. Banana Scan refuses the rest by what the sketch holds. */
export function checkOps(ops) {
  if (!Array.isArray(ops)) throw new Error('A sketch changes by a list of steps.')
  if (ops.length > MAX_OPS) throw new Error(`A sketch takes at most ${MAX_OPS} steps at once.`)
  if (JSON.stringify(ops).length > MAX_CHARS) throw new Error('The steps of the sketch are too long.')
  ops.forEach((op, i) => {
    const bad = (why) => {
      throw new Error(`Step ${i + 1} of the sketch: ${why}.`)
    }
    if (!plain(op) || !Object.keys(op).length) bad('it changes nothing')
    for (const k of Object.keys(op)) if (!OP_KEYS.has(k)) bad(`“${k}” is not a change`)
    if (!sound(op)) bad('a number in it is none')
    if (op.set !== undefined && (!plain(op.set) || !Object.keys(op.set).length || !Object.values(op.set).every(plain))) bad('set names pieces and where they go')
    if (op.trim !== undefined && (!Array.isArray(op.trim) || !op.trim.every((x) => Number.isInteger(x?.piece) && Array.isArray(x.at) && x.at.length === 2))) bad('trim names a piece and a point on it')
    if (op.remove !== undefined) {
      const r = op.remove
      if (!plain(r) || Object.keys(r).some((k) => !['pieces', 'constraints'].includes(k)) || !Object.values(r).every((a) => Array.isArray(a) && a.every(Number.isInteger))) bad('remove names pieces and relations')
    }
    if (op.add !== undefined) {
      const a = op.add
      if (!plain(a)) bad('add lists what is new')
      for (const k of Object.keys(a)) if (!ADD_KEYS.has(k)) bad(`“${k}” cannot be added`)
      for (const k of ['entities', 'shapes', 'constraints', 'rounds']) if (a[k] !== undefined && (!Array.isArray(a[k]) || !a[k].every(plain))) bad(`${k} is a list`)
      if (a.entities?.some((e) => !PIECES.has(e.kind) || 'source' in e || 'projected' in e)) bad('a line, an arc, a circle, a point or a curve')
      if (a.shapes?.some((s) => !SHAPES.has(s.kind))) bad('a rectangle, a slot or a polygon')
      if (a.constraints?.some((c) => !RELATIONS.includes(c.kind))) bad('a relation or a dimension')
    }
  })
  return ops
}

/** What the steps come to, in words: "2 pieces moved, 1 drawn, 1 relation added". */
export function opsWords(ops) {
  const moved = new Set()
  let drawn = 0
  let gone = 0
  let held = 0
  let freed = 0
  let trimmed = 0
  for (const op of ops) {
    for (const id of Object.keys(op.set ?? {})) moved.add(id)
    drawn += (op.add?.entities?.length ?? 0) + (op.add?.shapes?.length ?? 0) + (op.add?.rounds?.length ?? 0)
    gone += op.remove?.pieces?.length ?? 0
    // A dimension given another value is taken out and put back: one change.
    const back = new Set((op.add?.constraints ?? []).map((c) => c.id).filter((id) => id !== undefined))
    held += op.add?.constraints?.length ?? 0
    freed += (op.remove?.constraints ?? []).filter((id) => !back.has(id)).length
    trimmed += op.trim?.length ?? 0
  }
  const n = (k, one, many) => (k ? [`${k} ${k === 1 ? one : many}`] : [])
  return [...n(moved.size, 'piece moved', 'pieces moved'), ...n(drawn, 'drawn', 'drawn'), ...n(gone, 'piece taken out', 'pieces taken out'), ...n(trimmed, 'trimmed', 'trimmed'), ...n(held, 'relation or dimension set', 'relations or dimensions set'), ...n(freed, 'relation let go', 'relations let go')].join(', ')
}

/** The pieces with no size left: a line or an arc whose ends meet, a circle closed to a point. */
export function vanished(sketch) {
  return (sketch?.entities ?? []).filter((e) => (e.kind === 'line' ? Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) : e.kind === 'arc' ? e.r * Math.min(e.sweep, 1) : e.kind === 'circle' ? e.r : 1) < NO_SIZE).map((e) => e.id)
}

/** A step on a sketch; call: (tool, args) → { json }. Returns the engine's answer. */
export const playOp = async (call, sketch, op) => (await call('reverse_sketch_edit', { sketch, ...op, detail: 'brief' })).json ?? {}

/** The steps played on a sketch, the features above it held back meanwhile and built once after. */
export async function playOps(call, sketch, ops) {
  await call('reverse_feature_rollback', { after: sketch, detail: 'none' })
  try {
    for (const op of ops) await playOp(call, sketch, op)
  } finally {
    await call('reverse_feature_rollback', { to: null, detail: 'none' })
  }
}

const r4 = (v) => Math.round(v * 1e4) / 1e4
/** A point, or a list of them, to a tenth of a micron: the page's, small; the engine keeps its own. */
const r4all = (v) => (typeof v === 'number' ? r4(v) : Array.isArray(v) ? v.map(r4all) : v)

/** A sketch as the page shows it, from reverse_feature_list { feature, detail: "full" } and the last step's answer (or none). */
export function sheetOf(f, answer = null) {
  const fitted = f.fitted ?? {}
  return {
    id: f.id,
    name: f.name,
    pieces: (f.sketch?.entities ?? []).map((e) => ({ ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'points' && k !== 'scatter' && k !== 'source')), ...Object.fromEntries(['a', 'b', 'c', 'p', 'pts'].filter((k) => e[k]).map((k) => [k, r4all(e[k])])), ...(fitted[e.id] ? { fitted: fitted[e.id] } : {}) })),
    relations: (f.sketch?.constraints ?? []).map((c) => ({ ...c })),
    regions: f.regions?.length ?? 0,
    // Where the outline does not meet, from the last step; unknown before one.
    open: Array.isArray(answer?.open) ? answer.open.length : null,
    loose: answer?.solve?.underConstrained ?? null,
    moved: answer?.moved?.count ?? null,
    short: answer?.set?.short?.length ?? 0,
  }
}

/** Places along a sketch's profile, some on each piece. */
function along(pieces) {
  const on = (e, t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
  return pieces.flatMap((e) => {
    if (e.construction) return []
    if (e.kind === 'line') return [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => [e.a[0] + t * (e.b[0] - e.a[0]), e.a[1] + t * (e.b[1] - e.a[1])])
    if (e.kind === 'circle') return Array.from({ length: 8 }, (_, i) => on(e, (i * Math.PI) / 4))
    if (e.kind === 'arc') return [0.1, 0.5, 0.9].map((t) => on(e, e.start + t * e.sweep))
    return e.kind === 'spline' ? e.pts : []
  })
}

/** How much of a sketch a cut follows, 0 to 1: the places along it with the cut within 0.5 mm. A cut grazing a rough face is long, and follows nothing. */
export function followed(pieces, chains) {
  const places = along(pieces)
  if (!places.length) return 0
  const near = (p) =>
    chains.some((c) =>
      c.points.some((b, i) => {
        if (!i) return false
        const a = c.points[i - 1]
        const d = [b[0] - a[0], b[1] - a[1]]
        const l2 = d[0] * d[0] + d[1] * d[1]
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)) : 0
        return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]) <= 0.5
      }),
    )
  return places.filter(near).length / places.length
}

/** The scan cut on a sketch's plane (offset: mm along its normal from it), on its sheet: [{ closed, points }], the longest first. */
export async function scanCut(call, plane, offset = 0) {
  const level = (await call('reverse_section_stack', { plane, offsets: [offset] })).json?.levels?.[0]
  const chains = (level?.chains ?? [])
    .map((c) => ({ index: c.index, closed: c.closed, points: c.points ?? 0 }))
    .sort((a, b) => b.points - a.points)
    .slice(0, MAX_CHAINS)
  const at = offset ? { ...plane, offset } : plane
  const out = []
  for (const c of chains) {
    try {
      const points = (await call('reverse_section_outline', { plane: at, chain: c.index, maxPoints: CHAIN_POINTS, tolerance: 0.005 })).json?.shape?.points
      if (points?.length > 1) out.push({ closed: c.closed, points })
    } catch (err) {
      if (err.code === 'cancelled') throw err
      // A chain too short to have an outline.
    }
  }
  return out
}
