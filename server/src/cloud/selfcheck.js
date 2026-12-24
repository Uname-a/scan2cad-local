// SPDX-License-Identifier: AGPL-3.0-only
// The one click checking itself (CLEANUP.md K75). After an unattended
// cleanup's steps are played, the result is read against the scans as they
// were: how much of the part it kept, and what is left beside it. A step that
// took part of the part is tried again a gentler way (the stray step lighter,
// isolation without the pieces it named, the base or the overlap step off),
// and the gentler kept where it keeps more. What it is still unsure of is
// said, each with a place on the scan:
// - which: the part told from another piece nearly its size;
// - lost: part of the part gone, tried again or not;
// - taken: a piece apart from the part, a good share of its size, taken
//   (on 49026064 a sheet floating over the part, on 3aed2317 layers 100 mm
//   off: right both times, but it might have been a part of it);
// - against: a piece against the part kept (a clamp, a stand), or a block standing
//   against it, one piece with it, that the scan does not tell apart (fixture.js), or what the
//   item finder would cut off the part's own piece (item.js: a stand, a sheet of flare; K74);
// - clamp: such a block the scan told apart (its colour, scatter, spacing), taken;
// - apart: a piece apart from the part kept;
// - unplaced (cleanjobs.js, K76): a scan of several not placed for sure, left out.
// Each with what can be answered to it (findanswers.js, K81).
// The measure (K75): every scan the bench says the one click got wrong is one
// it said it was unsure of.

import { scorePieces } from './clusters.js'
import { withAnswers } from './findanswers.js'
import { fixtureMask, joinedFixtures } from './fixture.js'
import { Grid } from './grid.js'
import { itemMask } from './item.js'
import { readCloud } from './store.js'
import { loadScans, resultFile, stepContext } from './clean.js'
import { OPS, checkStep } from './ops.js'
import { playStep } from './scanlist.js'
import { STRAY_SIGMA } from './filters.js'

/** Of the part, this share kept at least; less, its steps are tried again. */
export const PART_KEPT = 0.99
/** A step taking this share of the part at least is tried a gentler way. */
const TOOK = 0.002
/** A gentler step is kept when it keeps this much more of the part. */
const BETTER = 0.001
/** The points judged: the scans' first (an even sample), and of the part an even pick. */
const SAMPLE = 400000
const PART_SAMPLE = 20000
/** A piece left beside the part is said from this share of the part's size; one taken, from this. */
const LEFT_SHARE = 0.01
const TAKEN_SHARE = 0.3
/** Under this, which piece is the part was close. */
const CLOSE_SURE = 0.75
/**
 * What the item finder (item.js) would cut off the part's own piece is said from this share of the piece. On the Revo
 * projects (K74, 9 December): cfd87994's stand 47 %, d7802840's flare 20 %, adf9b15e's and b33f7c38's fixtures 14 % and
 * 11 %, all right; under it 3aed2317's bore ring 6.5 %, the part's own wall, and 28772269's flare 5.5 %.
 */
const HANGS_SHARE = 0.1

/** The first max points of a cloud, as a cloud (views). */
function prefix(c, max) {
  if (c.count <= max) return c
  const out = { count: max }
  for (const [k, per] of [['positions', 3], ['normals', 3], ['colors', 3], ['intensity', 1], ['scan', 1]]) if (c[k]) out[k] = c[k].subarray(0, max * per)
  return out
}

const at3 = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]].map((v) => +v.toFixed(2))

/** Of a piece's points (labels k; not those skip marks), an even pick of at most max: their places, as a Float32Array. */
function pickOf(c, labels, k, count, max, skip = null) {
  const step = Math.max(1, Math.floor(count / max))
  const out = []
  let seen = 0
  for (let i = 0; i < c.count; i++) if (labels[i] === k && !skip?.[i] && seen++ % step === 0) out.push(c.positions[3 * i], c.positions[3 * i + 1], c.positions[3 * i + 2])
  return Float32Array.from(out)
}

/** A point of a piece: the one nearest its middle (the middle itself may be in the air), [x, y, z]. */
function pointOf(c, labels, k, centre = null) {
  let best = -1
  let bd = Infinity
  for (let i = 0; i < c.count; i++) {
    if (labels[i] !== k) continue
    if (!centre) return at3(c.positions, i)
    const d = (c.positions[3 * i] - centre[0]) ** 2 + (c.positions[3 * i + 1] - centre[1]) ** 2 + (c.positions[3 * i + 2] - centre[2]) ** 2
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best < 0 ? null : at3(c.positions, best)
}

/**
 * What the item finder (item.js, K64), clicked at the middle of a cloud's part piece, cuts off that piece, where it is
 * HANGS_SHARE of the piece or more: { share (of the part left, as a piece kept against it is said), at (a point of it,
 * the nearest its middle), click, own (a mask of it) }; else null. pieces: the cloud's (clusters.js scorePieces).
 */
export function hangsOff(c, pieces) {
  const part = pieces.pieces[0]
  if (!part || part.count < 1000) return null
  const click = pointOf(c, pieces.labels, 0, part.centre)
  if (!click) return null
  const mask = itemMask(c, click, { pieces }).mask
  const mid = [0, 0, 0]
  const own = new Uint8Array(c.count)
  let cut = 0
  for (let i = 0; i < c.count; i++) {
    if (pieces.labels[i] !== 0 || mask[i]) continue
    cut++
    own[i] = 1
    for (let a = 0; a < 3; a++) mid[a] += c.positions[3 * i + a]
  }
  if (cut < HANGS_SHARE * part.count) return null
  // The cut's own point nearest its middle (the middle may be in the air).
  const m = mid.map((v) => v / cut)
  let best = -1
  let bd = Infinity
  for (let i = 0; i < c.count; i++) {
    if (pieces.labels[i] !== 0 || mask[i]) continue
    const d = (c.positions[3 * i] - m[0]) ** 2 + (c.positions[3 * i + 1] - m[1]) ** 2 + (c.positions[3 * i + 2] - m[2]) ** 2
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return { share: +(cut / Math.max(1, part.count - cut)).toFixed(3), at: at3(c.positions, best), click, own }
}

/** Which of the points (a Float32Array of places) have a point of the cloud within reach: a byte each. */
export function keptOf(pts, cloud, reach) {
  const n = pts.length / 3
  const kept = new Uint8Array(n)
  if (!cloud.count) return kept
  const g = new Grid(cloud.positions, cloud.count, reach)
  for (let i = 0; i < n; i++) {
    g.near(pts[3 * i], pts[3 * i + 1], pts[3 * i + 2], reach, () => {
      kept[i] = 1
      return false
    })
  }
  return kept
}

/** A step that leaves out one scan whole. */
const leftOut = (s) => s.enabled && s.op === 'delete' && s.params?.selection?.kind === 'scan' && !s.params.selection.invert

const share = (kept) => (kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 1)

/** The steps that are on played on a cloud, in memory: the cloud after each, through fn(step, cloud). */
function play(cloud, steps, ctx, fn = () => {}) {
  let c = cloud
  for (const s of steps) {
    if (!s.enabled) continue
    try {
      c = playStep(c, s, ctx).cloud
    } catch {
      // A step that cannot be applied is left out, as the replay leaves it.
    }
    fn(s, c)
  }
  return c
}

/**
 * The same step a gentler way, or null where there is none: { enabled, params, how } (how: its words, for the log).
 * The stray step without the strands (hair) first, then one strength lighter (light: off); isolation without the
 * pieces it named, then at a third of its rate; the base, the overlap, a keep or delete off; the dots cut out closer.
 */
export function gentler(step) {
  const p = step.params ?? {}
  switch (step.op) {
    case 'strays': {
      if (p.hair) return { enabled: true, params: { ...p, hair: false }, how: 'strays without the strands' }
      const order = ['strong', 'medium', 'light']
      if (p.strength) {
        const i = order.indexOf(p.strength)
        if (i >= 0 && i < order.length - 1) return { enabled: true, params: { ...p, strength: order[i + 1], sigma: STRAY_SIGMA[order[i + 1]] }, how: `strays ${order[i + 1]}` }
        return { enabled: false, params: p, how: 'strays off' }
      }
      return p.sigma < 5 ? { enabled: true, params: { ...p, sigma: Math.min(6, p.sigma + 1) }, how: `strays at ${Math.min(6, p.sigma + 1)} sd` } : { enabled: false, params: p, how: 'strays off' }
    }
    case 'isolate':
      if (p.remove?.length) return { enabled: true, params: { ...p, remove: [] }, how: 'isolation without the pieces it named' }
      return p.rate > 1 ? { enabled: true, params: { ...p, rate: Math.max(1, p.rate / 3) }, how: `isolation at ${+Math.max(1, p.rate / 3).toFixed(1)} %` } : null
    case 'markers':
      return p.offset > 0 ? { enabled: true, params: { ...p, offset: 0 }, how: 'dots cut out closer' } : null
    case 'base':
    case 'overlap':
    case 'keep':
    case 'delete':
    case 'far':
      return { enabled: false, params: p, how: `${step.op} off` }
    default:
      return null
  }
}

/**
 * The cleanup's result read against the scans before any step (the state's steps as played): { partKept (share of the
 * part), tried: [{ id, op, how, was, now, kept }], changes: [{ id, enabled, params }] (the gentler steps to keep), unsure:
 * [{ why, at, share?, sure?, … }] with what can be answered to each (findanswers.js) }. Runs in a worker: it plays the
 * steps again in memory to try another way.
 */
export function selfCheck(jobDir, state, { log = () => {} } = {}) {
  // A scan left out whole (K76: not placed for sure) is not of the scans as they were, and its step not tried again.
  const dropped = state.steps.filter(leftOut)
  let whole = loadScans(jobDir, state.scans)
  for (const s of dropped) whole = OPS.delete.apply(whole, s.params).cloud
  const before = prefix(whole, SAMPLE)
  const pieces = scorePieces(before)
  const part = pieces.pieces[0]
  // What it is unsure of, each with what its answers are worked out from (findanswers.js withAnswers).
  const asks = []
  if (!part) return { partKept: 1, tried: [], changes: [], unsure: [] }
  const sp = pieces.spacing
  const steps = state.steps.filter((s) => s.enabled)
  // Points are judged kept within a spacing, or the thinning's distance where the list thins them; scans merged, within
  // one and a half of a scan's own: the scans together are read twice as close as one, and the merge keeps one where
  // they overlap, the better seen, which side-on is sparser (two made-up views: 98.0 % kept within a scan's spacing,
  // 99.6 % within 1.33 times it, 100 % within twice).
  const thin = Math.max(0, ...steps.filter((s) => s.op === 'simplify').map((s) => Number(s.params?.spacing) || 0))
  const merged = steps.some((s) => s.op === 'merge') ? 1.5 * Math.max(0, ...state.scans.map((x) => Number(x.spacing) || 0)) : 0
  const reach = Math.max(sp, thin, merged, 0.05)
  // A block standing against the part, one piece with it (fixture.js): not the part's, whether taken or kept.
  const blocks = joinedFixtures(before, pieces)
  const partPts = pickOf(before, pieces.labels, 0, part.count, PART_SAMPLE, fixtureMask(before, blocks))
  let result = readCloud(resultFile(jobDir))
  let kept = keptOf(partPts, result, reach)
  let partKept = share(kept)
  let list = steps.map((s) => ({ ...s }))
  const tried = []
  const changes = []
  if (partKept < PART_KEPT) {
    // What each step took of the part, the steps played one by one.
    const ctx = stepContext(jobDir, state)
    let last = 1
    const took = []
    play(whole, steps, ctx, (s, c) => {
      const now = share(keptOf(partPts, c, reach))
      took.push({ step: s, took: last - now })
      last = now
    })
    for (const { step } of took.filter((x) => x.took >= TOOK && !leftOut(x.step)).sort((a, b) => b.took - a.took).slice(0, 3)) {
      const g = gentler(step)
      if (!g) continue
      const trial = list.map((s) => (s.id === step.id ? { ...s, enabled: g.enabled, params: checkStep(s.op, g.params) } : s))
      const c = play(whole, trial, stepContext(jobDir, { ...state, steps: trial }))
      const k = keptOf(partPts, c, reach)
      const now = share(k)
      const better = now > partKept + BETTER
      tried.push({ id: step.id, op: step.op, how: g.how, was: +partKept.toFixed(4), now: +now.toFixed(4), kept: better })
      log(`Tried again: ${g.how}, the part ${(100 * partKept).toFixed(2)} % kept, then ${(100 * now).toFixed(2)} %${better ? ': kept' : ': no better, left as it was'}`)
      if (better) {
        list = trial
        partKept = now
        kept = k
        result = c
        changes.push({ id: step.id, enabled: g.enabled, params: trial.find((s) => s.id === step.id).params })
      }
      if (partKept >= PART_KEPT) break
    }
  }
  if (partKept < PART_KEPT) {
    // Where it went: the middle of the part's points not kept.
    const m = [0, 0, 0]
    const gone = []
    for (let i = 0; i < kept.length; i++) if (!kept[i]) {
      for (let a = 0; a < 3; a++) m[a] += partPts[3 * i + a]
      gone.push(partPts[3 * i], partPts[3 * i + 1], partPts[3 * i + 2])
    }
    const n = gone.length / 3
    const at = n ? m.map((v) => +(v / n).toFixed(2)) : pointOf(before, pieces.labels, 0)
    // The middle may be in the air: the lost point nearest it is what a step is told to keep.
    let on = 0
    for (let i = 1; i < n; i++) if (Math.hypot(...at.map((v, a) => gone[3 * i + a] - v)) < Math.hypot(...at.map((v, a) => gone[3 * on + a] - v))) on = i
    asks.push({ u: { why: 'lost', share: +(1 - partKept).toFixed(4), at }, gone: true, at: n ? at3(gone, on) : at, pts: Float32Array.from(gone), size: (1 - partKept) * part.count })
  }
  if (part.sure < CLOSE_SURE && pieces.pieces.length > 1) {
    const at = pointOf(before, pieces.labels, 0, part.centre)
    const o = pieces.pieces.slice(1).filter((p) => p.kind !== 'marker' && p.kind !== 'base').sort((a, b) => b.count - a.count)[0]
    asks.push({ u: { why: 'which', sure: part.sure, at }, at, pts: partPts, size: part.count, other: { at: pointOf(before, pieces.labels, o.k, o.centre), pts: pickOf(before, pieces.labels, o.k, o.count, 2000) } })
  }
  // Large pieces apart from the part, taken.
  for (const p of pieces.pieces.slice(1, 50)) {
    if (p.kind !== 'unknown' || p.count < TAKEN_SHARE * part.count) continue
    const pts = pickOf(before, pieces.labels, p.k, p.count, 2000)
    if (share(keptOf(pts, result, reach)) >= 0.5) continue
    const at = pointOf(before, pieces.labels, p.k, p.centre)
    asks.push({ u: { why: 'taken', share: +(p.count / part.count).toFixed(3), at }, gone: true, at, pts, size: p.count })
  }
  // Each such block: taken (the scan told it apart, analyse.js) or kept; either is said, with its place.
  for (const f of blocks) {
    const mask = fixtureMask(before, [f])
    let count = 0
    for (let i = 0; i < before.count; i++) if (mask[i] && pieces.labels[i] === 0) count++
    const pts = pickOf(before, pieces.labels, 0, count, 2000, mask.map((x) => x ^ 1))
    const ofPart = +(f.share / Math.max(1e-6, 1 - f.share)).toFixed(3)
    const gone = share(keptOf(pts, result, reach)) < 0.5
    asks.push({ u: { why: gone ? 'clamp' : 'against', share: ofPart, at: f.at }, gone, at: f.at, pts, size: count, own: (c) => fixtureMask(c, [f]), sels: [{ selection: f.selection, fixture: true }] })
  }
  // What is left beside the part.
  const after = prefix(result, SAMPLE)
  const left = scorePieces(after)
  const partAfter = left.pieces[0]?.count ?? 0
  for (const p of left.pieces.slice(1, 50)) {
    if (p.count < LEFT_SHARE * partAfter || !['fixture', 'unknown', 'base'].includes(p.kind)) continue
    const at = pointOf(after, left.labels, p.k, p.centre)
    // As the Piece tool takes it; else by what lies within the reach the pieces were told apart by here.
    const sels = [{ kind: 'piece', point: at }, { kind: 'connected', point: at, gap: Math.min(50, Math.max(4 * left.spacing, 0.5)) }].map((selection) => ({ selection }))
    asks.push({ u: { why: p.kind === 'fixture' ? 'against' : 'apart', share: +(p.count / partAfter).toFixed(3), at }, at, own: () => Uint8Array.from(left.labels, (k) => (k === p.k ? 1 : 0)), sels })
  }
  // What hangs off the part's own piece, one piece with it: a stand, a sheet of flare, a strip of table seen at a
  // slant. Said, not cut: the finder is not sure enough to take it unasked (K64).
  const hang = partAfter ? hangsOff(after, left) : null
  if (hang) {
    // Its piece, less the item: what the item's click leaves of it.
    const selection = { kind: 'many', op: 'and', parts: [{ kind: 'piece', point: hang.click }, { kind: 'item', point: hang.click, invert: true }] }
    asks.push({ u: { why: 'against', share: hang.share, at: hang.at }, at: hang.at, own: () => hang.own, sels: [{ selection }] })
  }
  const unsure = withAnswers(jobDir, asks.slice(0, 20), {
    before,
    result,
    after,
    left,
    partCount: part.count,
    steps: list,
    play: (cloud, played, fn) => play(cloud, played, stepContext(jobDir, { ...state, steps: played }), fn),
    keptShare: (pts, cloud) => share(keptOf(pts, cloud, reach)),
  })
  return { partKept: +partKept.toFixed(4), tried, changes, unsure }
}

/** An unsure finding in words, English (the log; the page and the report say it in their language). */
export function unsureWords(u) {
  const pct = (v) => `${+(100 * v).toFixed(1)} %`
  switch (u.why) {
    case 'lost':
      return `${pct(u.share)} of the part went with the steps`
    case 'which':
      return 'the part told from another piece nearly its size'
    case 'taken':
      return `a piece apart from the part, ${pct(u.share)} of its size, taken`
    case 'against':
      return `a piece against the part kept, ${pct(u.share)} of its size: a clamp or a stand?`
    case 'clamp':
      return `a block against the part, ${pct(u.share)} of its size, taken as a clamp`
    case 'apart':
      return `a piece apart from the part kept, ${pct(u.share)} of its size`
    case 'unplaced':
      return `the scan ${u.name} not placed for sure: left out`
    default:
      return u.why
  }
}
