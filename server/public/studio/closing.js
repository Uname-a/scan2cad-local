// SPDX-License-Identifier: AGPL-3.0-only
// Surfaces cut by each other and sewn into a solid, step by step (PARITY.md
// X24): each carried on past its edges until they cross, each cut by all the
// others with the pieces that were asked for kept, and the pieces sewn, a solid
// where no edge stays open. Every step is a feature of the engine's own, to be
// changed later. What could not be done is told and the rest gone on with: a
// surface that is not cut stays whole. And an opening filled, with a patch laid
// on the scan or from the edges round it alone. No page needed: node tests it.

import { t, tn } from '../i18n.js'
import { len, lenText, tu, unitWord, volumeNum } from '../lengths.js'
import { plainly } from './plaintext.js'

/** Which piece of a surface stays, as the engine names them. */
export const KEEPS = ['scan', 'largest', 'smallest']
/** And those that are not cut: 'whole' is sewn as it is, 'knife' cuts the others and is left where it stands. */
const UNCUT = ['whole', 'knife']
/** Whether a surface is one to cut. */
export const isCut = ({ keep, pieces }) => (pieces ? pieces.at.length > 0 : !UNCUT.includes(keep))
/** A surface carried on too far folds over itself: tried again by less, so many times. */
const LESS = 3
/** The edges round an opening that one patch laid on the scan goes over; from the edges alone any number does. */
const SIDES = [3, 6]
/** A gap under this is none, mm. */
const NO_GAP = 5e-4
/** A piece dropped lies on what is left of its surface, mm. */
const ON = 1e-3

const failed = (r) => (r.ok ? (r.json?.result?.status === 'failed' ? r.json.result.message : null) : r.error)

/** How far past their edges surfaces are carried at first, mm: a fifth of the scan's middle extent, enough for neighbours fitted up to their rounds to cross. */
export function carryFor(bounds) {
  if (!bounds) return 5
  const sides = bounds.max.map((v, i) => v - bounds.min[i]).sort((a, b) => a - b)
  return Math.max(1, Number((sides[1] / 5).toPrecision(1)))
}

/**
 * Adds a feature, one that does not build taken back at once: { id, result } or { why }. io: { call(tool, args) → { ok, json,
 * error }, rims(body) → its open edges (rims.js openEdges), bodies() → the state's }.
 */
async function add(feature, io) {
  const r = await io.call('reverse_feature_add', { feature })
  const why = failed(r)
  if (why && r.ok) await io.call('history_undo', {})
  return why ? { why } : { id: r.json?.feature?.id ?? null, result: r.json?.result ?? {} }
}

/** Why a cut makes no pieces: 'apart' where the others do not go across it, or the engine's words. */
export const cutWhy = (why) => (/do not cut .* into pieces/.test(why) ? 'apart' : why)

/** A body or a surface cut by others; keep: one of KEEPS, or { at: a place on each piece that stays }. { id } or { why }. */
export async function cutKeeping({ body, tools, keep = 'scan' }, io) {
  const r = await add({ kind: 'split', body, tools, keep }, io)
  return r.why ? { why: cutWhy(r.why) } : r
}

/**
 * What cutting a body, or a surface, by others would make of it: { list: [{ at, size, solid, positions, indices, ends }], on: the
 * places in it of those that stay at first }, for pieces.js to draw, or { why } (cutWhy). Nothing is added. call: io's.
 */
export async function piecesOf({ body, tools, keep = 'scan' }, call) {
  const r = await call('reverse_feature_add', { feature: { kind: 'split', body, tools, keep }, preview: true })
  if (!r.ok) return { why: cutWhy(r.error) }
  const list = r.json.pieces.map((p) => ({
    at: p.at, size: p.volume ?? p.area, solid: p.volume !== undefined,
    positions: Float32Array.from(p.triangles.positions), indices: Uint32Array.from(p.triangles.indices),
    ends: Float32Array.from(p.openEdges.flatMap((e) => e.line.slice(1).flatMap((q, i) => [...e.line[i], ...q]))),
  }))
  if (list.length < 2) return { why: 'apart' }
  const kept = r.json.pieces.flatMap((p, i) => (p.kept ? [i] : []))
  // Largest first: that one, where the rule keeps none or all.
  return { list, on: new Set(kept.length && kept.length < list.length ? kept : [0]) }
}

/** Surfaces carried on past their edges, by less where they would fold over themselves: those not carried on as asked, [{ name, by }]. */
export async function carryOn(list, carry, io) {
  const short = []
  if (!(carry > 0)) return short
  for (const x of list) {
    const rims = await io.rims(x.id)
    if (!rims.length) continue
    let by = carry
    let edges = [{ open: true }]
    const on = () => add({ kind: 'extend', body: x.id, edges, distance: by }, io)
    let r = await on()
    // By that query the engine takes a tube's seam for an edge of its rim: its rims by their numbers then.
    if (/is not open/.test(r.why)) (edges = rims.map((e) => e.edge)), (r = await on())
    for (let i = 0; r.why && i < LESS; i++) (by /= 2), (r = await on())
    if (r.why || by < carry) short.push({ name: x.name, by: r.why ? 0 : by })
  }
  return short
}

/**
 * list: [{ id, name, keep: one of KEEPS, 'whole' or 'knife', pieces: { at: a place on each piece that stays, none: a knife, off: on
 * each that goes }, in keep's place, or null }]; carry: mm, 0 for none; sew: whether they are joined, over gaps of gap mm (null: the engine's own).
 * Answers { carried: as carryOn, left: [{ name, why }] of those not cut, more: the names of those a dropped piece is still on,
 * sewn: sewUp's, or null, apart: why they were not sewn, open: { n, length } of the edges left open, solid: { id, volume } or null }.
 */
export async function closeUp(list, { carry = 0, sew = true, gap = null }, io) {
  const cut = list.filter(isCut)
  const stay = list.filter((x) => isCut(x) || (!x.pieces && x.keep === 'whole'))
  const out = { carried: await carryOn(list.filter((x) => x.keep !== 'whole' || x.pieces), carry, io), left: [], more: [], sewn: null, apart: null, open: { n: 0, length: 0 }, solid: null }
  for (const x of cut) {
    const r = await cutKeeping({ body: x.id, tools: list.filter((o) => o !== x).map((o) => o.id), keep: x.pieces ? { at: x.pieces.at } : x.keep }, io)
    if (r.why) out.left.push({ name: x.name, why: r.why })
    else if (x.pieces?.off.length) {
      // The others are cut by now: where one is gone, it no longer parts the pieces there.
      const there = (await io.call('reverse_body_probe', { points: x.pieces.off, bodies: [x.id] })).json?.points ?? []
      if (there.some((p) => Math.abs(p.distance ?? Infinity) < ON)) out.more.push(x.name)
    }
  }
  if (sew && stay.length > 1) await sewUp(stay.map((x) => x.id), gap, out, io)
  else await openOf(stay.map((x) => x.id), out, io)
  return out
}

async function openOf(ids, out, io) {
  for (const id of ids) for (const e of await io.rims(id)) (out.open.n++, (out.open.length += e.length ?? 0))
}

/** Surfaces sewn into the first, a solid where no edge stays open: what came of it into out (closeUp). */
async function sewUp([first, ...rest], gap, out, io) {
  const r = await add({ kind: 'boolean', op: 'join', body: first, tool: rest, solid: true, ...(gap ? { tolerance: gap } : {}) }, io)
  if (r.why) {
    out.apart = r.why
    return openOf([first, ...rest], out, io)
  }
  sewnInto(first, r.result.sewn, out, io)
}
/** The engine's own account of a sewing taken in: { joined, widestGap, closed, solid, openEdges, openLength }. */
function sewnInto(body, sewn, out, io) {
  out.sewn = { id: body, n: sewn?.joined?.length ?? 0, gap: sewn?.widestGap ?? 0, closed: Boolean(sewn?.closed) }
  out.open = { n: sewn?.openEdges ?? 0, length: sewn?.openLength ?? 0 }
  const made = sewn?.solid && io.bodies().find((b) => b.id === body)
  if (made) out.solid = { id: body, volume: made.volume }
}

const key = (p) => p.map((v) => Math.round(v * 1e3)).join(',')
/** The open edges round the opening that the one nearest to a place is on, or null where they do not come round. */
export function openingAt(edges, at) {
  const far = (e) => Math.min(...[e.mid, ...e.ends].map((p) => Math.hypot(...p.map((v, i) => v - at[i]))))
  const start = edges.filter((e) => e.ends && e.mid).sort((a, b) => far(a) - far(b))[0]
  if (!start) return null
  const round = [start]
  let tip = key(start.ends[1])
  while (tip !== key(start.ends[0])) {
    const next = edges.find((e) => e.ends && !round.includes(e) && e.ends.some((p) => key(p) === tip))
    if (!next) return null
    round.push(next)
    tip = key(next.ends[key(next.ends[0]) === tip ? 1 : 0])
  }
  return round
}

/** What an opening's patch is asked for with (reverse_network_create): a curve along each edge, touching the face there or tangent to it. */
export const patchOver = (body, round, meets) => ({
  // The region by a place in its midst: this one, whatever else the curves close.
  fill: [[0, 1, 2].map((k) => round.reduce((s, e) => s + e.mid[k], 0) / round.length)],
  curves: round.map((e) => ({ points: [e.ends[0], e.mid, e.ends[1]], along: { body, edge: e.edge }, side: { body, face: e.faces[0], mode: meets } })),
})

/**
 * An opening of a surface filled and sewn to it. over: 'scan', the patch laid on the scan there, or 'edges', from the edges
 * round it alone, as it is too where the scan's cannot be laid. Answers as closeUp does, with filled: { angle: how far off
 * tangent, degrees, or null }, and fell: why it is not on the scan; or { refused }: why there is no patch.
 */
export async function fillUp({ body, at, meets = 'contact', over = 'scan' }, io) {
  const out = { carried: [], left: [], more: [], sewn: null, apart: null, open: { n: 0, length: 0 }, solid: null, filled: null, fell: null }
  const round = openingAt(await io.rims(body), at)
  if (!round) return { refused: t('The open edges there do not come round to an opening.') }
  if (over === 'scan') {
    out.fell = await onTheScan({ body, round, meets }, out, io)
    if (!out.fell) return out
  }
  const r = await add({ kind: 'fill', body, edges: round.map((e) => e.edge), hold: meets }, io)
  if (r.why) return { refused: plainly(r.why) }
  out.filled = { angle: r.result.filled?.offTangentDeg ?? null }
  sewnInto(body, r.result.sewn, out, io)
  return out
}

/** The patch laid on the scan over an opening and sewn: null, or why there is none. */
async function onTheScan({ body, round, meets }, out, io) {
  if (round.length < SIDES[0] || round.length > SIDES[1]) return t('a patch on the scan takes three to six edges, here are {n}', { n: round.length })
  const had = new Set(io.bodies().map((b) => b.id))
  const r = await io.call('reverse_network_create', patchOver(body, round, meets))
  const made = failed(r) ? null : io.bodies().find((b) => !had.has(b.id))
  if (!made) {
    if (r.ok) await io.call('history_undo', {})
    return t('the scan does not show the surface there')
  }
  await sewUp([body, made.id], null, out, io)
  return null
}

// ---- what came of it, in words

const names = (list) => list.map((x) => x.name).join(', ')
/** Why a piece was not cut. */
export const cutSaid = (why) => (why === 'apart' ? t('It is not cut right across: carry the surfaces on further.') : plainly(why))

/** What closeUp or fillUp did, a sentence each; good: whether a solid came of it. */
export function closedSaid(r, sew = true) {
  const said = []
  const short = r.carried.filter((x) => x.by > 0)
  if (r.fell) said.push(t('Filled from its edges alone: {why}.', { why: r.fell }))
  if (r.filled?.angle != null) said.push(t('It meets the faces round it to within {deg}°.', { deg: Number(r.filled.angle.toFixed(2)) }))
  if (short.length) said.push(t('Carried on by less, or it would fold over itself: {names}.', { names: short.map((x) => `${x.name} (${lenText(x.by, 1)})`).join(', ') }))
  if (r.carried.length > short.length) said.push(t('Not carried on: {names}.', { names: names(r.carried.filter((x) => !x.by)) }))
  for (const why of new Set(r.left.map((x) => x.why))) said.push(t('Left whole: {names}. {why}', { names: names(r.left.filter((x) => x.why === why)), why: cutSaid(why) }))
  if (r.more.length) said.push(t('More stays than was chosen of {names}: the others are cut away where they would part it.', { names: r.more.join(', ') }))
  if (r.solid) said.unshift(t('Closed: a solid of {volume}.', { volume: `${volumeNum(r.solid.volume, 0)} ${unitWord('mm³')}` }))
  else {
    if (r.apart) said.push(t('They do not all meet edge to edge, so they were not sewn.'))
    else if (r.sewn) said.push(r.sewn.n > 1 ? tn(r.sewn.n, '{n} surface is sewn into one.', '{n} surfaces are sewn into one.') : t('Sewn into one surface.'))
    if (r.open.n) said.push(`${tn(r.open.n, '{n} edge is still open', '{n} edges are still open')}: ${tu('{mm} mm in all, in red in the view.', { mm: len(r.open.length, 1) })}`)
    else if (r.sewn?.closed) said.push(t('No edge is open, but no solid came of it.'))
  }
  if (r.sewn?.gap > NO_GAP) said.push(t('The widest gap sewn over is {gap}.', { gap: lenText(r.sewn.gap, 3) }))
  return { good: Boolean(r.solid) || (!sew && !r.left.length), text: said.join(' ') }
}
