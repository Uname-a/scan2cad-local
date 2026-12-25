// SPDX-License-Identifier: AGPL-3.0-only
// The scan laid on the reference beside the part (PARITY.md X9, studiobeside.js), or the reference on the scan.
//
// The engine moves the scan and fits it closely (deviation_align { onto: "beside" }): from pairs of places it lies within
// thousandths of a mm where the app's own fit left hundredths, in a tenth of the time. Which way round, with nothing said,
// the app looks for first (studioref.js layOnReference): on a scan of a part seen in part, or nearly the same turned
// about, the engine's own search was wrong more often. Where the app finds nothing sure, the engine looks too, and what
// more of the scan lies on is taken. Three faces as datums, and pairs with no fit after them, are the app's.

import { after, back, placed } from '../public/studio/rigid.js'
import { datumsFor } from './inspect.js'
import { besideFaces, besideLaid, besideTold, entryOf, openCopy, standsAt } from './studiobeside.js'
import { FEWEST_NEAR } from './studioref.js'
import { poseOf } from './studioscan.js'

/** Less of the scan than this near the reference, %, or half of what is near out of the tolerance, and the engine looks as well. */
const UNSURE = 60
/** What the engine finds is taken where so much more of the scan lies within the tolerance, %. */
const BETTER = 2

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const isGone = (err) => err.code === 'cancelled' || err.code === 'page_lost'

/** Four corners of the scan's box, and where a move puts them: a fit begun exactly there. */
function cornersBy(bounds, move) {
  const { min, max } = bounds
  return [min, [max[0], min[1], min[2]], [min[0], max[1], min[2]], [min[0], min[1], max[2]]].map((p) => ({ scan: p, reference: placed(move, p) }))
}

/**
 * want: { how: 'best' | 'points' | 'datums', pairs: [{ scan, reference }] as they are seen, faces: three numbers, close:
 * false leaves the pairs' own fit, moves: 'scan' | 'reference' }. lay, lie: studioref.js layOnReference and
 * lieOnReference, off the service's thread; places(pose): the scan's, where it lies then; modelled: whether there is a
 * part, which goes with the scan; tol: ± mm. Answers how it lies: { near, within, rms (readLie), mirrored, either, ambiguous,
 * unsure (only the engine found it), pairs: how far each is left apart, moved }. Steps of the engine's history: at the
 * most three; one that fails leaves them made, for the caller to take back.
 */
export async function layOnBeside({ how = 'best', pairs = [], faces = [], close = true, moves = 'scan' }, { dir, tmp, call, signal, lay, lie, places, modelled, tol }) {
  const session = async () => (await call('session_state')).json
  let now = await session()
  const from = poseOf(now.scan)
  const carry = modelled ? { carry: true } : {}
  let e = entryOf(dir, now.deviation?.beside)
  // Gone along with the part, never laid on: the scan goes where the file has it.
  const told = besideTold(dir, now.deviation?.beside, from)
  if (moves === 'scan' && told.pose && !told.laid) {
    e = await openCopy({ dir, tmp, e, call })
    now = await session()
  }
  const { own, whole } = standsAt(e, now.deviation.beside)
  const file = besideFaces(dir, e.seq)
  const lies = (move, mirror = false) => lie({ file, scan: places(after(move, from)), pose: whole, tol, mirror }, { signal })
  const worked = (args) => lay({ file, scan: places(from), pose: whole, ...args }, { signal })

  // ---- by the engine
  const start = (await call('history_checkpoint')).json.checkpoint
  const undo = () => call('history_restore', { checkpoint: start })
  const fit = async (args) => {
    const r = (await call('deviation_align', { onto: 'beside', ...args, ...carry })).json
    return { args, move: { r: r.applied.rotation, t: r.applied.translation }, ambiguous: Boolean(r.beside?.fit?.ambiguous) }
  }
  const byPairs = (list) => fit({ mode: 'points', pairs: list.map((p) => ({ scan: p.scan, reference: placed(back(own), p.reference) })) })
  async function best() {
    const rough = await worked({ how: 'rough' })
    let first = null
    if (rough) {
      first = { ...(await byPairs(cornersBy(now.scan.bounds, rough.move))), ambiguous: rough.ambiguous }
      first.lie = await lies(first.move)
      if (!first.ambiguous && first.lie.near >= UNSURE && first.lie.within >= first.lie.near / 2) return first
      await undo()
    }
    const other = await fit({ mode: 'auto' }).catch((err) => {
      if (isGone(err)) throw err
      return null
    })
    if (other) other.lie = await lies(other.move)
    if (other && (!first || other.lie.within > first.lie.within + BETTER)) return { ...other, unsure: !first }
    if (other) await undo()
    return first && { ...first, ...(await fit(first.args)), ambiguous: first.ambiguous }
  }
  const engines = how === 'best' || (how === 'points' && close)
  const got = how === 'best' ? await best() : engines ? await byPairs(pairs) : await worked({ how, pairs, faces })
  if (!got || got.lie?.near < FEWEST_NEAR) throw bad('The scan was not found on that reference: is it the same part, in the same unit? Three pairs of places lay it by hand.')
  const { move } = got

  // ---- what moves
  if (moves === 'reference') {
    if (engines) await undo()
    e = await openCopy({ dir, tmp, e, base: after(back(move), whole), call })
  } else if (!engines) {
    await call('align_datum', { ...datumsFor({ rotation: move.r, translation: move.t }), ...carry })
    // Carried with the part, it is put back where it stood.
    if (modelled) e = await openCopy({ dir, tmp, e, base: whole, call })
  }
  now = await session()
  besideLaid(dir, e.seq, standsAt(e, now.deviation.beside).whole, poseOf(now.scan))
  return {
    // Whether it is the part of the other hand is asked once, of the way it stays.
    ...(await lies(move, how === 'best')),
    ambiguous: Boolean(got.ambiguous),
    unsure: Boolean(got.unsure),
    ...(how === 'points' ? { pairs: pairs.map((p) => +Math.hypot(...placed(move, p.scan).map((v, i) => v - p.reference[i])).toFixed(3)) } : {}),
    moved: moves,
  }
}

/** The views of a comparison, side by side: from the front and from behind. */
const VIEWS = ['iso', 'iso-rear-left']
/**
 * The scan (of: 'scan') or the part read against the reference where they stand, by the engine and in its colours, and its own
 * comparison of the part put back (back: a call no Stop of this one ends): { of, near (% of it read, the rest too far off), within (% within ±tolerance), tolerance,
 * rms, mean, min, max, range: { low, high } the colours go over, image: { mime, data } }. No step of the history.
 */
export async function compareBeside({ of = 'scan', call, back = call }) {
  const { workspace = 'reverse' } = (await call('session_state')).json
  try {
    const { stats, range, withinTolerancePct } = (await call('deviation_measure', { against: 'beside', of, show: true })).json
    const share = (n) => +((100 * n) / Math.max(stats.total, 1)).toFixed(1)
    const [image = null] = (await call('view_render', { views: VIEWS, width: 1200, height: 600, show: { planes: false, scan: of === 'scan' } })).images ?? []
    const { tolerance, rms, mean, min, max } = stats
    return { of, near: share(stats.measured), within: withinTolerancePct ?? share(stats.withinTolerance), tolerance, rms, mean, min, max, range, image }
  } finally {
    await back('deviation_measure', { against: 'beside', show: false }).catch(() => {})
    await back('workspace_set', { workspace }).catch(() => {})
  }
}
