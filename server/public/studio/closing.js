// SPDX-License-Identifier: AGPL-3.0-only
// Surfaces cut by each other and sewn into a solid, step by step (PARITY.md
// X24): each carried on past its edges until they cross, each cut by all the
// others with the piece that was asked for kept, the pieces sewn, and where no
// edge stays open a solid made of them. Every step is a feature of the engine's
// own, to be changed later. What could not be done is told and the rest gone on
// with: a surface that is not cut stays whole. No page needed: node tests it.
//
// The engine keeps a piece by a rule (on the scan, the largest, the smallest)
// and not by a place. A piece clicked is found by trying the rules and asking
// whether the place clicked still lies on what is left.

import { t, tn } from '../i18n.js'
import { len, lenText, tu, unitWord, volumeNum } from '../lengths.js'
import { plainly } from './plaintext.js'

/** Which piece of a surface stays, as the engine names them; 'whole': it is not cut. */
export const KEEPS = ['scan', 'largest', 'smallest']
/** The pieces of a cut are tried in this order for the place clicked: on the scan is what was there before, most often. */
const TRIED = ['largest', 'smallest', 'scan']
/** How much further than before the place clicked may lie off the piece kept, mm. */
const STILL = 0.02
/** A surface carried on too far folds over itself: tried again by less, so many times. */
const LESS = 3
/** How near the scan a sewn piece has to lie, mm at most, and how much of it, to be taken into the solid. */
const NEAR = 0.9
const SHARE = 0.02
/** The edges round an opening that one patch goes over. */
const SIDES = [3, 6]

const failed = (r) => (r.ok ? (r.json?.result?.status === 'failed' ? r.json.result.message : null) : r.error)

/** How far past their edges surfaces are carried at first, mm: a fifth of the scan's middle extent, enough for neighbours fitted up to their rounds to cross. */
export function carryFor(bounds) {
  if (!bounds) return 5
  const sides = bounds.max.map((v, i) => v - bounds.min[i]).sort((a, b) => a - b)
  return Math.max(1, Number((sides[1] / 5).toPrecision(1)))
}

/**
 * io: call(tool, args) → { ok, json, error }; rims(body) → its open edges (rims.js openEdges); bodies() → the state's.
 * A feature that does not build is taken back at once.
 */
const steps = (io) => {
  const add = async (feature) => {
    const r = await io.call('reverse_feature_add', { feature })
    const why = failed(r)
    if (why && r.ok) await io.call('history_undo', {})
    return why ? { why } : { id: r.json.feature?.id ?? null }
  }
  return {
    add,
    far: async (body, at) => (await io.call('reverse_body_probe', { points: [at], bodies: [body] })).json?.points?.[0]?.distance ?? null,
  }
}

/**
 * A body or a surface cut by others, the piece at a place kept (at, on it or near), or by a rule (keep).
 * Answers { keep, feature } or { why }: 'apart' where they do not cut it, 'unreachable' where no rule keeps that piece, or the engine's words.
 */
export async function cutKeeping({ body, tools, keep = 'scan', at = null, name = null }, io) {
  const { add, far } = steps(io)
  const feature = (rule) => ({ kind: 'split', ...(name ? { name } : {}), body, tools, keep: rule })
  const before = at && (await far(body, at))
  let why = null
  for (const rule of at ? TRIED : [keep]) {
    const r = await add(feature(rule))
    if (r.why) {
      if (/do not cut .* into pieces/.test(r.why)) return { why: 'apart' }
      why ??= r.why
      continue
    }
    if (!at) return { keep: rule, feature: r.id }
    const now = await far(body, at)
    if (now !== null && Math.abs(now) <= Math.abs(before ?? 0) + STILL) return { keep: rule, feature: r.id }
    await io.call('history_undo', {})
    why = 'unreachable'
  }
  return { why }
}

/**
 * list: [{ id, name, keep: one of KEEPS or 'whole', at: a place clicked on the piece to keep, or null }]; carry: mm, 0 for
 * none; sew: whether they are joined. Answers { carried: [{ name, by }] of those by less than asked, cuts: { id: the rule
 * used }, left: [{ name, why }] of those not cut, sewn: the body they are one in, or null, apart: why not, open: the edges
 * left open, [{ body, length … }], solid: { id, volume } or null, why: why no solid came of it }.
 */
export async function closeUp(list, { carry = 0, sew = true, T = 0.1 }, io) {
  const { add } = steps(io)
  const out = { carried: [], cuts: {}, left: [], sewn: null, apart: null, open: [], solid: null, why: null }
  const cut = list.filter((x) => x.keep !== 'whole')
  if (carry > 0)
    for (const x of cut) {
      const edges = (await io.rims(x.id)).map((r) => r.edge)
      if (!edges.length) continue
      let by = carry
      let r = await add({ kind: 'extend', body: x.id, edges, distance: by })
      for (let i = 0; r.why && i < LESS; i++) r = await add({ kind: 'extend', body: x.id, edges, distance: (by /= 2) })
      if (r.why || by < carry) out.carried.push({ name: x.name, by: r.why ? 0 : by })
    }
  for (const x of cut) {
    const r = await cutKeeping({ body: x.id, tools: list.filter((o) => o !== x).map((o) => o.id), keep: x.keep, at: x.at }, io)
    if (r.why) out.left.push({ name: x.name, why: r.why })
    else out.cuts[x.id] = r.keep
  }
  if (sew && list.length > 1) await sewUp(list.map((x) => x.id), T, out, io)
  else for (const x of list) out.open.push(...(await io.rims(x.id)))
  return out
}

/** Surfaces sewn into the first, and a solid made of it where no edge stays open: what came of it into out (closeUp). */
async function sewUp([first, ...rest], T, out, io) {
  const { add } = steps(io)
  const joined = await add({ kind: 'boolean', op: 'join', body: first, tool: rest })
  if (joined.why) out.apart = joined.why
  else out.sewn = first
  for (const id of out.sewn === null ? [first, ...rest] : [first]) out.open.push(...(await io.rims(id)))
  if (out.sewn === null || out.open.length) return
  const had = new Set(io.bodies().map((b) => b.id))
  // All of it is wanted, a piece the scan hardly shows too; the box the engine closes it in stands 1 mm off the scan at least.
  const r = await add({ kind: 'trim', tools: [{ kind: 'body', id: out.sewn }], tolerance: Math.min(5 * T, NEAR), overlap: SHARE })
  const made = r.why ? null : io.bodies().find((b) => !had.has(b.id))
  if (made?.solid) {
    // The surface it was made of is put out of sight by the service (behind.js).
    out.solid = { id: made.id, volume: made.volume }
  } else {
    if (made) await io.call('history_undo', {})
    out.why = r.why ?? 'off'
  }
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
  // The region by a place in its midst: told by the curves alone, the engine looks for paths along the scan, which edges beside it have none of.
  fill: [[0, 1, 2].map((k) => round.reduce((s, e) => s + e.mid[k], 0) / round.length)],
  curves: round.map((e) => ({ points: [e.ends[0], e.mid, e.ends[1]], along: { body, edge: e.edge }, side: { body, face: e.faces[0], mode: meets } })),
})

/** An opening of a surface filled with a patch laid on the scan there, and sewn to it. Answers as closeUp does, or { refused }: why there is no patch. */
export async function fillUp({ body, at, meets = 'contact', T = 0.1 }, io) {
  const out = { carried: [], cuts: {}, left: [], sewn: null, apart: null, open: [], solid: null, why: null }
  const round = openingAt(await io.rims(body), at)
  if (!round) return { refused: t('The open edges there do not come round to an opening.') }
  if (round.length < SIDES[0] || round.length > SIDES[1]) return { refused: t('An opening of {n} edges cannot be filled in one: three to six go.', { n: round.length }) }
  const had = new Set(io.bodies().map((b) => b.id))
  const r = await io.call('reverse_network_create', patchOver(body, round, meets))
  const why = failed(r)
  const made = why ? null : io.bodies().find((b) => !had.has(b.id))
  if (!made) {
    if (r.ok) await io.call('history_undo', {})
    return { refused: why ? plainly(why) : t('No patch came of it: the scan has to show the surface there.') }
  }
  await sewUp([body, made.id], T, out, io)
  return out
}

// ---- what came of it, in words

const names = (list) => list.map((x) => x.name).join(', ')
/** Why a piece was not cut. */
export const cutSaid = (why) => (why === 'apart' ? t('It is not cut right across: carry the surfaces on further.') : why === 'unreachable' ? t('That piece cannot be kept by a click yet: the cut leaves more than the largest, the smallest and those on the scan.') : plainly(why))

/** What closeUp did, a sentence each; good: whether a solid came of it. */
export function closedSaid(r, sew = true) {
  const said = []
  const short = r.carried.filter((x) => x.by > 0)
  if (short.length) said.push(t('Carried on by less, or it would fold over itself: {names}.', { names: short.map((x) => `${x.name} (${lenText(x.by, 1)})`).join(', ') }))
  if (r.carried.length > short.length) said.push(t('Not carried on: {names}.', { names: names(r.carried.filter((x) => !x.by)) }))
  for (const why of new Set(r.left.map((x) => x.why))) said.push(t('Left whole: {names}. {why}', { names: names(r.left.filter((x) => x.why === why)), why: cutSaid(why) }))
  if (r.solid) said.unshift(t('Closed: a solid of {volume}.', { volume: `${volumeNum(r.solid.volume, 0)} ${unitWord('mm³')}` }))
  else {
    if (r.apart) said.push(t('They do not all meet edge to edge, so they were not sewn.'))
    else if (r.sewn !== null) said.push(t('Sewn into one surface.'))
    if (r.open.length) said.push(`${tn(r.open.length, '{n} edge is still open', '{n} edges are still open')}: ${tu('{mm} mm in all, in red in the view.', { mm: len(r.open.reduce((s, e) => s + (e.length ?? 0), 0), 1) })}`)
    else if (r.why) said.push(t('No edge is open, but no solid came of it: a part of it lies off the scan.'))
  }
  return { good: Boolean(r.solid) || (!sew && !r.left.length), text: said.join(' ') }
}
