// SPDX-License-Identifier: AGPL-3.0-only
// Features repeated (PARITY.md X20): where the copies lie, which of them the
// engine's own pattern makes in one step, how well the scan shows each, and
// the steps that build them. Pure but for repeatFeatures, which calls the
// engine through the call it is given.
//
// The engine's pattern copies whole bodies. So what the features took out of
// their body, and what they put on it, is made a body first: the body as it
// was before them less the body as it is after, and the other way round. That
// is patterned, and cut from the body or joined to it in one step. The rounds
// and holes of a pocket go along, and a copy left out is one never made.

import { t } from '../i18n.js'
import { nameFor } from './featurecopy.js'
import { signedDistance, triangleTree } from '../mesh/signed.js'

const RAD = Math.PI / 180
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => {
  const l = Math.hypot(...a) || 1
  return a.map((x) => x / l)
}

// ---- where the copies lie

/** The turn between two neighbours, degrees: a full turn is shared by all, less by those between the first and the last. */
export const pitchOf = ({ count, span }) => (count < 2 ? 0 : Math.abs(Math.abs(span) - 360) < 1e-6 ? span / count : span / (count - 1))

/**
 * The copies of how: { mode: 'round' | 'row' | 'grid', axis: { origin, dir }, count, span (degrees) or step (mm), axis2, count2, step2 }.
 * [{ k: its number, 0 the features themselves, i, j, deg?, by? }]: turned about the axis, or moved.
 */
export function copiesOf(how) {
  const out = []
  if (how.mode === 'round') {
    const pitch = pitchOf(how)
    for (let i = 0; i < how.count; i++) out.push({ k: i, i, j: 0, deg: i * pitch })
    return out
  }
  const [d, e] = [unit(how.axis.dir), how.mode === 'grid' ? unit(how.axis2.dir) : [0, 0, 0]]
  const rows = how.mode === 'grid' ? how.count2 : 1
  for (let j = 0; j < rows; j++) for (let i = 0; i < how.count; i++) out.push({ k: j * how.count + i, i, j, by: d.map((x, a) => x * i * how.step + e[a] * j * (how.step2 ?? 0)) })
  return out
}

/** What a copy does to a place, and to a way: { at(p), way(n) }. */
export function motionOf(copy, axis) {
  if (copy.by) return { at: (p) => p.map((x, i) => x + copy.by[i]), way: (n) => n }
  const u = unit(axis.dir)
  const [c, s] = [Math.cos(copy.deg * RAD), Math.sin(copy.deg * RAD)]
  const way = (v) => {
    const w = cross(u, v)
    const along = dot(u, v) * (1 - c)
    return v.map((x, i) => x * c + w[i] * s + u[i] * along)
  }
  return { way, at: (p) => way(p.map((x, i) => x - axis.origin[i])).map((x, i) => x + axis.origin[i]) }
}

/** A turn about an axis as the engine's Move takes it: degrees about X, then Y, then Z. */
export function turnsXYZ(dir, deg) {
  const { way } = motionOf({ deg }, { origin: [0, 0, 0], dir })
  const [x, y, z] = [way([1, 0, 0]), way([0, 1, 0]), way([0, 0, 1])]
  const b = Math.asin(Math.max(-1, Math.min(1, -x[2])))
  // Straight up: one of the other two turns says it all.
  if (Math.abs(x[2]) > 1 - 1e-12) return [0, b / RAD, Math.atan2(-y[0], y[1]) / RAD]
  return [Math.atan2(y[2], z[2]) / RAD, b / RAD, Math.atan2(x[1], x[0]) / RAD]
}

/** The copies wanted as runs of neighbours, each one pattern of the engine's: [{ first, count }]; the features themselves (0) are never in one. */
export function runsOf(copies, wanted) {
  const runs = []
  for (const c of copies) {
    if (!c.k || !wanted.has(c.k)) continue
    const last = runs.at(-1)
    if (last && last.first.j === c.j && last.first.i + last.count === c.i) last.count++
    else runs.push({ first: c, count: 1 })
  }
  return runs
}

// ---- how the scan shows them

/** Places spread over some of the part's faces, and the way it looks there: { P, N }, three numbers each. read: the part's { positions, index }; tris: the faces' runs [from, n]; most: about so many. */
export function samplesOf({ positions, index }, tris, most = 400) {
  const at = (i, k) => positions[3 * (index ? index[i] : i) + k]
  const list = []
  let all = 0
  for (const [from, n] of tris)
    for (let q = from; q < from + n; q++) {
      const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((k) => at(3 * q + j, k)))
      const cr = cross(b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k]))
      const area = Math.hypot(...cr) / 2
      if (area > 1e-9) list.push({ a, b, c, n: unit(cr), area }), (all += area)
    }
  const [P, N] = [[], []]
  for (const { a, b, c, n, area } of list) {
    const m = Math.max(1, Math.round((most * area) / all))
    for (let i = 0; i < m; i++) {
      // Spread evenly over the triangle, the same each time.
      const [u, v] = [Math.sqrt((i + 0.5) / m), (0.5 + i * 0.618034) % 1]
      P.push(...a.map((x, k) => (1 - u) * x + u * (1 - v) * b[k] + u * v * c[k]))
      N.push(...n)
    }
  }
  return { P, N }
}

/** A place further from the scan than this is where the scan shows none, mm. */
export const SEEK_MM = 3

/**
 * How far places lie from the scan's surface that looks their way, mm; NaN past SEEK_MM. soup: the scan's triangles, 9
 * numbers each. Only the triangles about them are looked at, so that a scan of millions takes no tree of all of it.
 */
export function offScan(soup, P, N, reach = SEEK_MM) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) (box[i % 3] = Math.min(box[i % 3], P[i] - reach)), (box[3 + (i % 3)] = Math.max(box[3 + (i % 3)], P[i] + reach))
  const near = []
  for (let o = 0; o < soup.length; o += 9) {
    let out = false
    for (let k = 0; k < 3 && !out; k++) {
      const [a, b, c] = [soup[o + k], soup[o + 3 + k], soup[o + 6 + k]]
      out = (a < box[k] && b < box[k] && c < box[k]) || (a > box[3 + k] && b > box[3 + k] && c > box[3 + k])
    }
    if (!out) near.push(o)
  }
  const cut = new Float32Array(9 * near.length)
  near.forEach((o, i) => cut.set(soup.subarray(o, o + 9), 9 * i))
  const tree = triangleTree(cut)
  const d = new Float32Array(P.length / 3)
  for (let i = 0; i < d.length; i++) d[i] = signedDistance(tree, P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, N[3 * i], N[3 * i + 1], N[3 * i + 2])
  return d
}

/** A copy's fit: { within: the share of its places that the scan has within the tolerance, mid: the middle one's distance, mm }. */
export function fitOf(d, T) {
  const all = [...d].map((x) => (Number.isNaN(x) ? SEEK_MM : Math.abs(x))).sort((a, b) => a - b)
  return { within: all.filter((x) => x <= T).length / (all.length || 1), mid: all[all.length >> 1] ?? NaN }
}
/** Whether the scan does not show a copy: fewer than half of what it shows of the features themselves, or of all where those were not seen either. */
export const missing = (fit, own) => fit.within < 0.5 * Math.max(own?.within ?? 1, 0.3)

/** The reading of `scan_pattern` that is about the features: the height nearest theirs among those that repeat, the surest first where two are as near. axis: { origin, dir }; at: a place of the features. */
export function readingFor(heights, axis, at) {
  const h = axis.origin ? dot(at.map((x, i) => x - axis.origin[i]), unit(axis.dir)) : 0
  const some = (heights ?? []).filter((x) => x.count > 1)
  return some.sort((a, b) => Math.abs(a.at - h) - Math.abs(b.at - h) || b.score - a.score)[0] ?? null
}

// ---- the steps

const refuse = (why) => Object.assign(new Error(why), { code: 'repeat' })
const makers = (rows, id) => rows.find((f) => f.id === id)

/** What stands between the first and the last of the features and is none of them: it would be repeated too. */
export function between(rows, ids) {
  const mine = new Set(ids)
  const at = rows.flatMap((f, i) => (mine.has(f.id) ? [i] : []))
  return rows.slice(at[0], at.at(-1) + 1).filter((f) => !mine.has(f.id) && f.kind !== 'sketch')
}

/** The body the features change, by its id; or { why }. fulls: them whole; rows: the state's. */
export function bodyOf(fulls, rows) {
  const own = new Set(fulls.map((f) => f.id))
  const named = [...fulls.map((f) => f.body ?? f.target ?? (f.op && f.op !== 'new' ? makers(rows, f.id)?.bodies?.[0] : undefined)), ...fulls.map((f) => f.plane?.body)].filter((b) => typeof b === 'number')
  const on = named.find((b) => !own.has(Math.floor(b)))
  if (fulls.some((f) => f.op === 'new')) return { why: t('One of these makes a body of its own: repeat that with Pattern.') }
  return on === undefined ? { why: t('Nothing here changes a body: pick a cut, a hole, a boss, with what is made on it.') } : on
}

/**
 * The features repeated: ids, in the list's order; body: the one they change; how: copiesOf's, its axis with `ref`, the
 * engine's own word for it; wanted: the numbers of the copies to make; name: what the steps are called after. io:
 * { call(tool, args) → { ok, json, error }, rows(), bodies() → [{ id, volume }], far: mm that clear the part }.
 * Resolves to { ids: the steps', in order }; throws with why.
 */
export async function repeatFeatures({ ids, body, how, wanted, name }, io) {
  const rows = io.rows()
  const above = rows[rows.findIndex((f) => f.id === ids[0]) - 1]?.id ?? null
  const runs = runsOf(copiesOf(how), wanted)
  if (!runs.length) throw refuse(t('Take one copy or more.'))
  // Later features would cut and join the bodies made here: they wait meanwhile.
  const later = rows.at(-1).id !== ids.at(-1)
  const made = []
  let end = ids.at(-1)
  const bar = async (args) => {
    const r = await io.call('reverse_feature_rollback', args)
    if (!r.ok) throw refuse(r.error)
  }
  const taken = new Set(rows.map((f) => f.name))
  /** Adds one; answers the bodies there are since. */
  const add = async (feature, after) => {
    // The engine finds features by name, so no two have one.
    if (taken.has(feature.name)) feature.name = nameFor(feature.name, taken)
    taken.add(feature.name)
    const had = new Set(io.bodies().map((b) => b.id))
    const r = await io.call('reverse_feature_add', { feature, ...(after === undefined ? {} : { after }) })
    const why = r.ok ? r.json?.result?.status === 'failed' && r.json.result.message : r.error
    const id = r.json?.feature?.id
    if (why || id === undefined) throw refuse(String(why ?? t('The engine does not answer.')))
    made.push(id)
    if (after === undefined) end = id
    // The bar is at the end again after a step put further up.
    else if (later) await bar({ after: end })
    return io.bodies().flatMap((b) => (had.has(b.id) ? [] : [b.id]))
  }
  const volume = (list) => io.bodies().reduce((sum, b) => sum + (list.includes(b.id) ? b.volume : 0), 0)
  /** The body as it was before the features, a copy set far off while they are built: a cut goes through every body it meets. */
  const asWas = async () => {
    const off = [1, 1.3, 1.7].map((k) => k * io.far)
    const own = await add({ kind: 'moveBody', name: t('{name}, before it', { name }), bodies: [body], translate: off, copy: true }, above)
    await add({ kind: 'moveBody', name: t('{name}, before it, back', { name }), bodies: own, translate: off.map((x) => -x), copy: false })
    return own
  }

  // Which of the two there is, the change of the volume says; what it leaves over is the other's.
  let was = await asWas()
  const [before, whole] = [volume(was), volume([body])]
  const some = (v) => v > Math.max(1e-3, 1e-6 * before)
  const parts = []
  const takenOut = async () => {
    const own = was ?? (await asWas())
    was = null
    const more = await add({ kind: 'boolean', name: t('{name}, what it takes out', { name }), op: 'cut', body: own[0], tool: body, keep: true })
    parts.push({ bodies: [...own, ...more], op: 'cut' })
    return volume(parts.at(-1).bodies)
  }
  const putOn = async () => {
    const own = await add({ kind: 'moveBody', name: t('{name}, after it', { name }), bodies: [body], translate: [0, 0, 0], copy: true })
    const less = was ?? (await asWas())
    was = null
    const more = await add({ kind: 'boolean', name: t('{name}, what it puts on', { name }), op: 'cut', body: own[0], tool: less[0] })
    parts.unshift({ bodies: [...own, ...more], op: 'join' })
    return volume(parts[0].bodies)
  }
  if (some(before - whole)) {
    const out = await takenOut()
    if (some(whole - before + out)) await putOn()
  } else if (some(whole - before)) {
    const on = await putOn()
    if (some(before + on - whole)) await takenOut()
  }
  if (!parts.length) throw refuse(t('These change nothing of the body.'))
  // What puts on goes first, so that a hole in a boss is cut from the boss.
  for (const part of parts) {
    const tools = []
    for (const [n, { first, count }] of runs.entries()) {
      const move = first.by ? { translate: first.by } : { pivot: how.axis.origin, translate: [0, 0, 0], rotate: turnsXYZ(how.axis.dir, first.deg) }
      // The last run takes the bodies themselves along, so that none is left over.
      const last = n === runs.length - 1
      const copies = await add({ kind: 'moveBody', name: t('{name}, copy {n}', { name, n: first.k + 1 }), bodies: part.bodies, ...move, copy: !last })
      const moved = last ? part.bodies : copies
      tools.push(...moved)
      if (count > 1) for (const b of moved) tools.push(...(await add({ kind: 'pattern', name: t('{name}, {n} copies', { name, n: count }), body: b, mode: how.mode === 'round' ? 'circular' : 'linear', axis: how.axis.ref, count, step: how.mode === 'round' ? pitchOf(how) * (count - 1) : how.step })))
    }
    await add({ kind: 'boolean', name: part.op === 'cut' ? t('{name}, cut {n} times', { name, n: wanted.size }) : t('{name}, joined {n} times', { name, n: wanted.size }), op: part.op, body, tool: tools })
  }
  if (later) await bar({ to: null })
  return { ids: made }
}

/** What "Repeats round an axis" leads to (commands.js goOn): the pattern of the features picked, with the count it read, a button each. */
export function patternOn(json, held) {
  const { axis } = json ?? {}
  if (!axis || !(json.heights ?? []).some((h) => h.count > 1)) return []
  // The engine's pattern turns about an axis of the part or an element, not one typed.
  const ref = typeof held?.axis === 'number' ? held.axis : /^[XYZ]$/.test(axis.name ?? '') ? axis.name.toLowerCase() : null
  return ref === null ? [] : [{ id: 'repeat-features', label: t('Make the pattern'), preset: { reading: { ref, axis, heights: json.heights } } }]
}
