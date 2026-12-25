// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's part made editable as a designer's would be: each
// fitted sketch dimensioned (a line's length, an arc's radius, a circle's
// diameter, as measured to 0.01 mm), and the part's main sizes — each
// extrude's length, each round's radius — named parameters that the features
// follow. Then the Features list on the results page has numbers to change,
// with or without an AI model.
//
// Nothing here moves the part by more than the rounding: a dimension at the
// measured value holds the piece where the scan put it. A sketch the
// dimensions would over-define, or a feature that would not build on its
// parameter, is put back as it was.

import { snapEdits } from './snap.js'

const DECIMALS = 2
const MIN_LINE_MM = 0.05
const round = (x) => Number(x.toFixed(DECIMALS))
const DIMENSIONED = new Set(['length', 'radius', 'diameter'])

/**
 * The lines closing a sketch drawn as half (mirror.js halveSketch): held along its centreline, a construction line. Their
 * lengths follow from the outline they close, so they get no dimension of their own. Returns entity ids.
 */
function closingLines(sketch) {
  const guides = new Set((sketch?.entities ?? []).filter((e) => e.construction).map((e) => e.id))
  return new Set((sketch?.constraints ?? []).filter((c) => c.kind === 'collinear' && guides.has(c.on?.line)).map((c) => c.line))
}

/**
 * The dimensions a fitted sketch gets: one per piece not dimensioned yet —
 * a line's length, an arc's radius, a circle's diameter — numbered from the
 * sketch's next free id. sketch: { entities, constraints, nextId }.
 */
export function sketchDimensions(sketch) {
  const done = new Set((sketch?.constraints ?? []).filter((c) => DIMENSIONED.has(c.kind)).map((c) => c.entity))
  // The lengths a closed loop already says: left off, or the sketch is defined twice over.
  const implied = new Set([...impliedLengths(sketch), ...closingLines(sketch)])
  let id = Number(sketch?.nextId) || 1 + Math.max(0, ...(sketch?.entities ?? []).map((e) => e.id), ...(sketch?.constraints ?? []).map((c) => c.id ?? 0))
  const out = []
  for (const e of sketch?.entities ?? []) {
    if (done.has(e.id) || e.construction || implied.has(e.id)) continue
    if (e.kind === 'line') {
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
      if (L >= MIN_LINE_MM) out.push({ id: id++, kind: 'length', entity: e.id, value: round(L) })
    } else if (e.kind === 'arc' && e.r > 0) out.push({ id: id++, kind: 'radius', entity: e.id, value: round(e.r) })
    else if (e.kind === 'circle' && e.r > 0) out.push({ id: id++, kind: 'diameter', entity: e.id, value: round(2 * e.r) })
  }
  return out
}

const ARC_END = (e, t) => [e.c[0] + e.r * Math.cos(e.start + t * e.sweep), e.c[1] + e.r * Math.sin(e.start + t * e.sweep)]

/**
 * The lines of a sketch whose lengths its closed loops already say. Going
 * round a loop comes back to the start: two equations. Where every side's
 * direction is held (level, upright, square or parallel to one that is, at
 * a set angle) and each arc is tangent at both ends, two lengths follow from
 * the rest; with one direction free, one does; with two or more, none. The
 * lines left off are taken one per direction, the last of each, so the two
 * left are not parallel. A snapped profile (snap.js) is mostly such loops:
 * dimensioned whole, every edit of it was refused as over-defined and tried
 * again in halves, seconds an edit on a long part. A sketch drawn as half
 * is closed along its centreline by lines with no length of their own
 * (closingLines): each run of pieces from the centreline back to it says one
 * thing alone, that it ends as far out as it began, so one length follows
 * from the rest, of a line not along the centreline. Returns entity ids.
 */
export function impliedLengths(sketch) {
  const entities = (sketch?.entities ?? []).filter((e) => !e.construction)
  const constraints = sketch?.constraints ?? []
  // Directions tied together: union-find, the part's axes one of the groups.
  const parent = new Map()
  const root = (x) => {
    if (!parent.has(x)) parent.set(x, x)
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)
    return r
  }
  const tie = (a, b) => parent.set(root(a), root(b))
  const tangents = new Map()
  for (const c of constraints) {
    if (c.kind === 'horizontal' || c.kind === 'vertical') tie(c.entity, 'axes')
    else if (['parallel', 'perpendicular', 'angle'].includes(c.kind) && c.a !== undefined && c.b !== undefined) tie(c.a, c.b)
    else if (c.kind === 'tangent' && c.a !== undefined && c.b !== undefined) for (const x of [c.a, c.b]) tangents.set(x, (tangents.get(x) ?? 0) + 1)
  }
  // A round piece with its centre on a centreline has that much less freedom.
  const closers = closingLines(sketch)
  const guides = new Map((sketch?.entities ?? []).filter((e) => e.construction && e.kind === 'line').map((e) => [e.id, e]))
  const guideOf = new Map(constraints.filter((c) => c.kind === 'collinear' && closers.has(c.line)).map((c) => [c.line, guides.get(c.on.line)]))
  const centred = new Set(constraints.filter((c) => c.kind === 'pointOn' && c.p?.at === 'center' && guides.has(c.on?.line)).map((c) => c.p.entity))
  // Loops: the pieces joined end to end.
  const ends = (e) => (e.kind === 'line' ? [e.a, e.b] : e.kind === 'arc' && e.c && e.r > 0 ? [ARC_END(e, 0), ARC_END(e, 1)] : null)
  const pieces = entities.filter((e) => e.kind !== 'point')
  const key = (p) => `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)}`
  const at = new Map()
  for (const e of pieces) {
    for (const p of ends(e) ?? []) {
      const k = key(p)
      if (!at.has(k)) at.set(k, [])
      at.get(k).push(e)
    }
  }
  /** The pieces joined to start, those of among only. */
  const joined = (start, seen, among = () => true) => {
    const loop = []
    const todo = [start]
    seen.add(start)
    while (todo.length) {
      const e = todo.pop()
      loop.push(e)
      for (const p of ends(e) ?? []) {
        for (const n of at.get(key(p)) ?? []) {
          if (!seen.has(n) && among(n)) {
            seen.add(n)
            todo.push(n)
          }
        }
      }
    }
    return loop
  }
  const seen = new Set()
  const out = new Set()
  for (const start of pieces) {
    if (seen.has(start) || !ends(start)) continue
    // The loop through start: everything joined to it.
    const loop = joined(start, seen)
    // Closed: every piece a plain line or arc, each end met by exactly one other.
    const closed = loop.every((e) => ends(e) && ends(e).every((p) => at.get(key(p)).length === 2))
    if (!closed) continue
    const guide = guideOf.get(loop.find((e) => closers.has(e.id))?.id)
    if (!guide) {
      takeOff(loop, 2, [])
      continue
    }
    const run = new Set()
    for (const e of loop) {
      if (closers.has(e.id) || run.has(e)) continue
      const of = new Set(joined(e, run, (n) => !closers.has(n.id)))
      takeOff(pieces.filter((x) => of.has(x)), 1, [unit(guide)])
    }
  }
  return out

  function unit(e) {
    const d = [e.b[0] - e.a[0], e.b[1] - e.a[1]]
    const n = Math.hypot(d[0], d[1]) || 1
    return [d[0] / n, d[1] / n]
  }

  /** The lengths the pieces of a loop, or of a half's run, say already: says of them, less one for each direction left free. */
  function takeOff(loop, says, taken) {
    const lines = loop.filter((e) => e.kind === 'line')
    const arcs = loop.filter((e) => e.kind === 'arc')
    const free = new Set(lines.map((e) => root(e.id)).filter((r) => r !== root('axes'))).size + arcs.reduce((n, e) => n + Math.max(0, 2 - (tangents.get(e.id) ?? 0) - (centred.has(e.id) ? 1 : 0)), 0)
    let drop = Math.max(0, says - free)
    // The last line of each direction held to the axes, taken off, until drop are.
    const held = lines.filter((e) => root(e.id) === root('axes')).reverse()
    for (const e of held) {
      if (!drop) break
      const d = unit(e)
      if (taken.some((t) => Math.abs(t[0] * d[1] - t[1] * d[0]) < 0.1)) continue
      taken.push(d)
      out.add(e.id)
      drop--
    }
  }
}

/**
 * The parameters for the part's main sizes and the features that follow
 * them: extrudes [{ feature, axis, value }] → len_<axis>; rounds
 * [{ feature, radius, edges }] → r_round (one) or r_round1… (several,
 * smallest first).
 */
export function parameterPlan({ extrudes = [], fillets = [] }) {
  const parameters = []
  const updates = []
  for (const x of extrudes) {
    if (!(x.value > 0)) continue
    const name = `len_${x.axis}`
    parameters.push({ name, expression: String(round(x.value)), comment: `${x.feature}: its profile extruded ${round(x.value)} mm along ${x.axis.toUpperCase()}, the scan's span` })
    updates.push({ feature: x.feature, set: { exprs: { 'extent.total': name } } })
  }
  // A round that runs along its edge: a radius for each end (rounds.js).
  const runs = fillets.filter((f) => f.variable)
  runs.forEach((f, i) => {
    const name = runs.length === 1 ? 'r_run' : `r_run${i + 1}`
    f.variable.forEach((r, k) => parameters.push({ name: `${name}_${k ? 'end' : 'start'}`, expression: String(round(r)), comment: `${f.feature}: its radius at the edge's ${k ? 'other' : 'first'} end, read off the scan` }))
    updates.push({ feature: f.feature, set: { exprs: { 'variable.0.start': `${name}_start`, 'variable.0.end': `${name}_end` } } })
  })
  const rounds = fillets.filter((f) => f.radius > 0).sort((a, b) => a.radius - b.radius)
  rounds.forEach((f, i) => {
    const name = rounds.length === 1 ? 'r_round' : `r_round${i + 1}`
    parameters.push({ name, expression: String(round(f.radius)), comment: `${f.feature}: ${f.edges} edge${f.edges === 1 ? '' : 's'}, the radius read off the scan` })
    updates.push({ feature: f.feature, set: { exprs: { radius: name } } })
  })
  return { parameters, updates }
}

/** How far a hole's tool runs past the ends of the extrude it goes through, mm: flush with them, a skin could be left. */
export const PAST_END = 0.001

/**
 * The tools of hole patterns made as deep as the extrudes their holes go through (details.js holePatternFeatures:
 * depths [{ tool, feature, flip }]), by the numbers those extrudes follow (updates, as parameterPlan's and
 * levelParameterPlan's): a plate made thicker by its parameter kept its holes at the depth they were built, blind.
 * flip: the tool runs against its extrude. One whose extrude follows no parameter is left as it is.
 */
export function depthUpdates(updates, depths = []) {
  return depths.flatMap(({ tool, feature, flip }) => {
    const x = updates.find((u) => u.feature === feature)?.set?.exprs ?? {}
    const [from, to] = x['extent.total'] ? [`-(${x['extent.total']}) / 2`, `(${x['extent.total']}) / 2`] : [x['extent.from'], x['extent.to']]
    if (!from || !to) return []
    const [lo, hi] = flip ? [`-(${to})`, `-(${from})`] : [from, to]
    return [{ feature: tool, set: { exprs: { 'extent.from': `${lo} - ${PAST_END}`, 'extent.to': `${hi} + ${PAST_END}` } } }]
  })
}

/** The copy a sketch's dimensions are tried on (settledAside). */
const ASIDE = 'Dimensions tried'

/**
 * Which of a sketch's dimensions it takes without being defined twice over, tried on a copy of it that nothing is built
 * on: an edit of the sketch itself builds the part again each time, a minute on the bench housing (GPU.md GP19), one of
 * the copy takes milliseconds. All at once, as most sketches take them; where they over-define it (a profile whose every
 * side is held level, upright or at an angle has two lengths too many round each loop), in halves, those that would
 * leave it defined twice over left off; at most `most` tries.
 * Returns { dims: those it takes, why: what kept the others out } or null where the engine does not take the copy.
 */
async function settledAside({ tryCall, sketch, dims, most }) {
  const kept = []
  let why = null
  let tries = 0
  const add = async (group) => {
    if (tries++ >= most) return true
    const feature = { kind: 'sketch', name: ASIDE, plane: { kind: 'world', axis: 'z', offset: 0 }, sketch: { ...sketch, constraints: [...(sketch.constraints ?? []), ...kept, ...group], infer: false } }
    const r = (await tryCall('reverse_feature_add', { feature, detail: 'brief' }, { quiet: true }))?.json
    if (r) await tryCall('history_undo', {}, { quiet: true })
    if (r && !r.solve) return false
    if (r?.solve.ok && !(r.solve.redundant > 0)) return kept.push(...group) > 0
    why ??= r?.solve.redundant > 0 ? 'the dimensions would over-define it' : 'it would not solve'
    // Refused whole, it may be the copy that is not taken: the first half says.
    if (group.length === 1) return Boolean(r) || kept.length > 0
    const half = Math.ceil(group.length / 2)
    const first = await add(group.slice(0, half))
    return (await add(group.slice(half))) || first
  }
  return (await add(dims)) ? { dims: kept, why } : null
}

/**
 * Every sketch's dimensions, and the features on their parameters, in one edit: the part is built again once after it,
 * where an edit a sketch built it once each. Kept where all of it was made and the part builds on it; put back otherwise,
 * for each to be tried alone. todo: [{ name, sketch, dims }]; plan: { parameters, updates }. Returns whether it was kept.
 */
async function allAtOnce({ tryCall, todo, plan, broke }) {
  if (plan.parameters.length && !(await tryCall('reverse_parameter_add', { parameters: plan.parameters }, { quiet: true }))) return false
  const drawn = todo.map((t) => ({ feature: t.name, set: { sketch: { ...t.sketch, constraints: [...(t.sketch.constraints ?? []), ...t.dims], infer: false } } }))
  const features = [...drawn, ...(plan.parameters.length ? plan.updates : [])]
  const r = (await tryCall('reverse_feature_update', { features, detail: 'none' }, { quiet: true }))?.json
  const rows = r?.updated ?? []
  if (r && !r.stopped && rows.length === features.length && rows.every((x) => x.status === 'ok') && !broke(r)) return true
  // Two undo steps: the update, when any of it was made, and the parameters.
  if (rows.length) await tryCall('history_undo', {}, { quiet: true })
  if (plan.parameters.length) await tryCall('history_undo', {}, { quiet: true })
  return false
}

/**
 * Dimension the kept sketches and give the main sizes parameters, on the
 * part open in the engine. also: more { parameters, updates } plans (a
 * stacked part's levels, profile.js levelParameterPlan), added with the rest.
 * depths: the hole patterns whose tools go as deep as an extrude (depthUpdates).
 * laid: the sketches whose walls are one another's (leaningsolid.js), left as they are.
 * Returns { sketches: [{ sketch, dimensions } |
 * { sketch, left: why }], parameters: [names] }.
 */
export async function dimensionPart({ tryCall, log = () => {}, sketches = [], extrudes = [], fillets = [], also = [], depths = [], laid = [], maxEdits = 12 }) {
  const out = { sketches: [], parameters: [] }
  // A sketch can take a dimension and the body made from it no longer build (its outline come apart at a corner): the
  // features an answer says failed count, but for those that did before.
  const failing = new Set(((await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []).filter((f) => f.status === 'failed').map((f) => f.id))
  const broke = (r) => (r?.failed ?? []).some((f) => !failing.has(f.id))
  const todo = []
  for (const name of sketches) {
    if (laid.includes(name)) {
      // Each at its own hundredth of a millimetre, walls that are one would come a hair apart.
      const left = 'its walls go on in the sketch over it'
      out.sketches.push({ sketch: name, left })
      log(`${name}: left without dimensions (${left})`)
      continue
    }
    const sketch = (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json?.sketch
    const dims = sketchDimensions(sketch)
    if (dims.length) todo.push({ name, sketch, dims })
  }
  const plan = parameterPlan({ extrudes, fillets })
  for (const p of also) {
    plan.parameters.push(...(p?.parameters ?? []))
    plan.updates.push(...(p?.updates ?? []))
  }
  const deep = depthUpdates(plan.updates, depths)
  // At most maxEdits tries a sketch. A scanned free-form section of a hundred pieces or more re-solves for seconds a try: fewer still than its snaps get (snap.js snapEdits).
  const mostOf = (sketch) => Math.min(maxEdits, snapEdits((sketch?.entities ?? []).filter((e) => !e.construction).length, 240))
  const settled = []
  for (const t of todo) {
    const aside = await settledAside({ tryCall, sketch: t.sketch, dims: t.dims, most: mostOf(t.sketch) })
    if (aside) settled.push({ ...t, ...aside, of: t.dims.length })
  }
  const ready = settled.filter((t) => t.dims.length)
  const taken = ready.length > 0 && (await allAtOnce({ tryCall, todo: ready, plan, broke }))
  const parametersTaken = taken && plan.parameters.length > 0
  for (const t of todo) {
    const aside = settled.find((x) => x.name === t.name)
    if (aside && !aside.dims.length) {
      out.sketches.push({ sketch: t.name, left: aside.why })
      log(`${t.name}: left without dimensions (${aside.why})`)
      continue
    }
    if (aside && taken) {
      out.sketches.push({ sketch: t.name, dimensions: aside.dims.length, ...(aside.dims.length < aside.of ? { over: aside.of - aside.dims.length } : {}) })
      continue
    }
    // On the sketch itself, in halves where they will not all stand: each edit builds the part again.
    const { name, sketch } = t
    const dims = aside?.dims ?? t.dims
    let kept = 0
    let why = null
    let edits = 0
    const most = mostOf(sketch)
    const add = async (group) => {
      if (edits++ >= most) return
      const r = (await tryCall('reverse_sketch_edit', { sketch: name, add: { constraints: group }, detail: 'brief' }, { quiet: true }))?.json
      const solve = r?.solve
      if (r && (r.feature?.status ?? r.status) === 'ok' && solve?.ok !== false && !(solve?.redundant > 0) && !broke(r)) {
        kept += group.length
        return
      }
      // Over-defined, or the part would not build on it: back as it was.
      if (r) await tryCall('history_undo', {}, { quiet: true })
      why ??= !r ? 'refused' : solve?.redundant > 0 ? 'the dimensions would over-define it' : solve?.ok !== false && broke(r) ? 'the part would not build on them' : 'it would not solve'
      if (group.length > 1 && r) {
        const half = Math.ceil(group.length / 2)
        await add(group.slice(0, half))
        await add(group.slice(half))
      }
    }
    await add(dims)
    if (kept) {
      out.sketches.push({ sketch: name, dimensions: kept, ...(kept < t.dims.length ? { over: t.dims.length - kept } : {}) })
      continue
    }
    out.sketches.push({ sketch: name, left: why })
    log(`${name}: left without dimensions (${why})`)
  }
  if (plan.parameters.length && (parametersTaken || (await tryCall('reverse_parameter_add', { parameters: plan.parameters }, { quiet: true })))) {
    const u = parametersTaken ? null : (await tryCall('reverse_feature_update', { features: plan.updates, detail: 'none' }, { quiet: true }))?.json
    const ok = parametersTaken || (u && !u.stopped && (u.updated ?? []).every((x) => x.status === 'ok') && !broke(u))
    if (ok) {
      out.parameters = plan.parameters.map((p) => p.name)
      // The holes' depths apart from the rest: one that would not build on them costs the part none of its parameters.
      if (deep.length) {
        const d = (await tryCall('reverse_feature_update', { features: deep, detail: 'none' }, { quiet: true }))?.json
        if (!d || d.stopped || !(d.updated ?? []).every((x) => x.status === 'ok') || broke(d)) {
          if (d) await tryCall('history_undo', {}, { quiet: true })
          log('The hole patterns were left at the depth they were built: they would not build on the part’s thickness')
        }
      }
    } else {
      // A feature that would not build on its parameter: the features as they
      // were, and the parameters taken off again — a parameter that drives
      // nothing is clutter. Two undo steps: the update (when it was made), the parameters.
      if (u) await tryCall('history_undo', {}, { quiet: true })
      await tryCall('history_undo', {}, { quiet: true })
      log('The features were left on their own numbers: one would not build on its parameter')
    }
  }
  const dims = out.sketches.reduce((n, s) => n + (s.dimensions ?? 0), 0)
  const said = [dims ? `${dims} sketch dimension${dims === 1 ? '' : 's'}` : '', out.parameters.length ? `parameters ${out.parameters.join(', ')}` : ''].filter(Boolean)
  if (said.length) log(`Dimensioned the profile: ${said.join(', ')}`)
  return out
}

/**
 * dimensionPart kept only where the part fits the scan as well after it. Where it does not, the sketch dimensions and the
 * parameters are each tried alone, so that one that moves the part does not take the other with it. guarded(what, edits):
 * runs the edits between checkpoints and answers whether they were kept (pipeline.js). opts: dimensionPart's. Returns its
 * result as kept, { sketches: [], parameters: [], undone: true } where nothing was.
 */
export async function dimensionGuarded({ guarded, ...opts }) {
  const attempt = async (what, only) => {
    let made = null
    const kept = await guarded(what, async () => {
      made = await dimensionPart({ ...opts, ...only })
    })
    return { kept, made }
  }
  const both = await attempt('The dimensions', {})
  if (both.kept) return both.made
  const dimensioned = (both.made?.sketches ?? []).filter((s) => s.dimensions)
  if (dimensioned.length && both.made.parameters.length) {
    const less = 'the part would fit the scan less well'
    const parameters = await attempt('The parameters alone', { sketches: [] })
    if (parameters.kept && parameters.made.parameters.length) return { sketches: both.made.sketches.map((s) => (s.dimensions ? { sketch: s.sketch, left: less } : s)), parameters: parameters.made.parameters }
    const sketches = await attempt('The sketch dimensions alone', { extrudes: [], fillets: [], also: [] })
    if (sketches.kept) return sketches.made
  }
  return { sketches: [], parameters: [], undone: true }
}
