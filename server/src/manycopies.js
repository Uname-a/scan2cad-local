// SPDX-License-Identifier: AGPL-3.0-only
// More copies than the engine can hold, refused before it is asked for them:
// 100,000 ran its page out of memory until it was started again. Studio's
// tool boxes count what they send themselves (public/studio/slips.js); this is
// the same rule (public/copies.js) where every other way to such a number
// passes: a parameter a pattern reads, by itself or through a formula, set
// under Features, in Studio's Parameters, over the API or by a person's own
// agent (model.js planEdits, studio.js call). What an AI model does in a run
// of its own does not come through here.

import { FACES, FEATURE_FACES, tooMany } from '../public/copies.js'
import { valuesOf, worksOutTo } from '../public/formula.js'

/** What a pattern copies and how often, as the engine gives the feature or takes it; null for any other feature. */
export function patternOf(f) {
  if (f?.kind !== 'pattern') return null
  return { body: f.body, ...(f.features?.length ? { features: f.features.length } : {}), count: f.count, ...(f.mode !== 'circular' && f.axis2 ? { count2: f.count2 ?? 1 } : {}), ...(f.exprs ? { exprs: f.exprs } : {}) }
}

/** A number a pattern is given: by its formula, or as it stands. NaN for none. */
const given = (p, key, valueOf) => {
  const by = p.exprs?.[key] ?? (typeof p[key] === 'string' ? p[key] : null)
  const v = by ? worksOutTo(by, valueOf) : NaN
  return Number.isNaN(v) ? Number(p[key] ?? NaN) : v
}
/** As the engine takes a count: whole, at least that many. */
const whole = (v, least) => (Number.isFinite(v) ? Math.max(least, Math.round(Math.abs(v))) : least)
const copiesOf = (p, valueOf) => whole(given(p, 'count', valueOf), 2) * (p.count2 === undefined ? 1 : whole(given(p, 'count2', valueOf), 1))
/** As built: by the numbers themselves, whatever its formulas come to. */
const builtOf = (p) => copiesOf({ ...p, exprs: null }, () => NaN)

/**
 * Why a change is not to be sent, or null: a pattern would make more copies than the engine can hold, and more than it
 * makes now. before, after: patterns in the order they are built, [{ id, name, out: not in the part as built,
 * ...patternOf() }]; parameters: as they are after it, [{ name, expression, value }]; bodies: the part's as built now,
 * [{ id, name, faces }]. A pattern left out of the part counts too: it would be back with a press.
 */
export function copiesRefused(before, after, parameters, bodies = []) {
  const now = valuesOf(parameters)
  // Features repeated on their body multiply no body's faces: each pattern of them is counted by itself.
  for (const p of after.filter((x) => x.features)) {
    const was = before.find((b) => b.id === p.id)
    const faces = p.features * FEATURE_FACES
    const why = was && builtOf(was) >= copiesOf(p, now) ? null : tooMany(copiesOf(p, now), faces, { features: true })
    if (why) return p.name ? `${p.name}: ${why}` : why
  }
  ;[before, after] = [before, after].map((list) => list.filter((p) => !p.features))
  const old = new Map(before.map((p) => [p.id, p]))
  const bodyOf = (p) => bodies.find((b) => b.id === p.body || b.name === p.body)
  const key = (p) => bodyOf(p)?.id ?? p.body
  // Copies that touch are one body with what they copy; apart, each is a body of its own, by the pattern's number.
  const fused = (p) => old.has(p.id) && !p.out && !bodies.some((b) => Math.floor(b.id) === p.id)
  // Faces of a body before any pattern of it.
  const own = new Map()
  for (const p of before) if (fused(p)) own.set(key(p), (own.get(key(p)) ?? bodyOf(p)?.faces ?? FACES) / builtOf(p))
  const [then, next] = [new Map(own), new Map(own)]
  const facesOf = (map, p) => Math.max(1, map.get(key(p)) ?? bodyOf(p)?.faces ?? FACES)
  const made = new Map()
  for (const p of before) {
    const all = facesOf(then, p) * builtOf(p)
    made.set(p.id, all)
    if (fused(p)) then.set(key(p), all)
  }
  // The last pattern of a body that makes more than it did: what is said is of its number, not of one that stood.
  const grown = new Map()
  for (const p of after) {
    const copies = copiesOf(p, now)
    const all = copies * facesOf(next, p)
    if (!old.has(p.id) || copies > builtOf(old.get(p.id))) grown.set(key(p), { p, copies })
    if (all > (made.get(p.id) ?? 0)) {
      const of = grown.get(key(p)) ?? { p, copies }
      const why = tooMany(of.copies, all / of.copies)
      if (why) return of.p.name ? `${of.p.name}: ${why}` : why
    }
    if (fused(p)) next.set(key(p), all)
  }
  return null
}

/** A tree's patterns (model.js summarizeModel). */
const patternsIn = (tree) => (tree?.features ?? []).filter((f) => f.pattern).map((f) => ({ id: f.id, name: f.name, out: f.status !== 'ok', ...f.pattern }))

/** Changes of parameters to a tree: [{ id, expression }]. Why they are not to be made, or null. */
export function parametersRefused(tree, changes) {
  const patterns = patternsIn(tree)
  if (!patterns.length || !changes.length) return null
  const to = new Map(changes.map((c) => [c.id, c.expression]))
  const parameters = tree.parameters ?? []
  return copiesRefused(patterns, patterns, parameters.map((p) => (to.has(p.id) ? { ...p, expression: to.get(p.id), value: NaN } : p)), tree.bodies)
}

/** Pieces repeated inside a sketch, in whatever a tool is given: each copy of a piece is a face at least. */
function repeatedIn(v, depth = 0) {
  if (!v || typeof v !== 'object' || depth > 8) return null
  if (Array.isArray(v.pieces) && Number(v.count) > 1) {
    const why = tooMany(Number(v.count) * (v.step2 ? Math.max(1, Number(v.count2) || 1) : 1), Math.max(1, v.pieces.length))
    if (why) return why
  }
  for (const x of Object.values(v)) {
    const why = repeatedIn(x, depth + 1)
    if (why) return why
  }
  return null
}

/** One of the engine's tools about to be run on the part open in Studio. state: studio.js's. Why it is not to be, or null. */
export function toolRefused(tool, args, state) {
  if (!state) return null
  const named = (list, ref) => list.find((x) => x.id === ref || x.name === ref)
  const tree = { ...state.tree, bodies: state.bodies }
  if (tool === 'reverse_parameter_set') {
    const p = named(tree.parameters ?? [], args.parameter ?? args.name)
    return p && args.expression !== undefined ? parametersRefused(tree, [{ id: p.id, expression: String(args.expression) }]) : null
  }
  if (!/^reverse_(feature_(add|update)|sketch_edit)$/.test(tool)) return null
  const repeated = repeatedIn(args)
  if (repeated || tool === 'reverse_sketch_edit') return repeated
  const patterns = patternsIn(tree)
  let after = patterns
  if (tool === 'reverse_feature_add') {
    const adds = (Array.isArray(args.features) ? args.features : [args.feature]).map((f, i) => ({ p: patternOf(f), id: `new ${i}`, name: f?.name }))
    after = [...patterns, ...adds.filter((a) => a.p).map(({ p, id, name }) => ({ ...p, id, name }))]
  } else {
    for (const { feature, set } of Array.isArray(args.features) ? args.features : [args]) {
      const was = named(after, feature)
      if (was && set) after = after.map((p) => (p === was ? changed(p, set) : p))
    }
  }
  return after === patterns ? null : copiesRefused(patterns, after, tree.parameters, state.bodies)
}

/** A pattern with a tool's set made: a number set lets go of the formula it had. */
function changed(p, set) {
  const out = { ...p, exprs: { ...p.exprs } }
  if (set.body !== undefined) out.body = set.body
  if (set.features === null) delete out.features
  else if (set.features !== undefined) out.features = set.features.length
  if (set.axis2 === null || set.mode === 'circular') delete out.count2
  else if (set.axis2 !== undefined) out.count2 ??= 1
  for (const k of ['count', 'count2']) {
    if (set[k] === undefined || (k === 'count2' && out.count2 === undefined)) continue
    out[k] = set[k]
    delete out.exprs[k]
  }
  for (const [k, v] of Object.entries(set.exprs ?? {})) {
    if (v) out.exprs[k] = v
    else delete out.exprs[k]
  }
  return out
}
