// SPDX-License-Identifier: AGPL-3.0-only
// The scans of a cleanup as a list that grows (CLEANUP.md K82, K88): one added
// to it later, one taken out again, one renamed, one split off another. A scan
// keeps its number (k) for good, and so its file: one taken out, or whose
// addition is undone, is put aside (state.aside), to be had back by an undo.
//
// What was done before a scan was added was done to the scans there were: those
// steps carry them (step.scans), and leave the new one's points alone. A lasso
// drawn on one scan would else take whatever of the next lies behind it.

import { OPS } from './ops.js'
import { concat, interleaved, pick } from './store.js'

const refused = (status, message) => Object.assign(new Error(message), { status })

/** The steps that move every point there is, a scan added after them too. */
const FOR_ALL = new Set(['place', 'scale'])

/** A step played on a cloud, on the points of its scans alone where it has some: { cloud, did }. */
export function playStep(cloud, step, ctx) {
  const op = OPS[step.op]
  if (!step.scans || !cloud.scan) return op.apply(cloud, step.params, ctx)
  const its = new Uint8Array(256)
  for (const k of step.scans) its[k] = 1
  const mask = new Uint8Array(cloud.count)
  let n = 0
  for (let i = 0; i < cloud.count; i++) n += mask[i] = its[cloud.scan[i]]
  if (n === cloud.count) return op.apply(cloud, step.params, ctx)
  if (!n) return { cloud, did: {} }
  const { cloud: done, did } = op.apply(pick(cloud, { mask }), step.params, ctx)
  for (let i = 0; i < mask.length; i++) mask[i] ^= 1
  const rest = pick(cloud, { mask })
  // Each half is in its shuffled order still: laid together in proportion, any first of them are an even sample.
  return { cloud: pick(concat([done, rest]), { order: interleaved([done.count, rest.count]) }), did }
}

/** Every scan the cleanup has read: those in it, and those put aside. */
export const allScans = (state) => [...state.scans, ...(state.aside ?? [])]

/**
 * The scans whose points are played: all but one split off (splitoff.js) whose step is off or gone, as the points it
 * was made of are those of the scans it was split from then.
 */
export function playedScans({ scans, steps }) {
  const split = new Set((steps ?? []).filter((s) => s.enabled && s.split !== undefined).map((s) => s.split))
  return scans.filter((s) => !s.made || split.has(s.k))
}

/** The number of the next scan read: none is used again. */
export const nextK = (state) => 1 + Math.max(-1, ...allScans(state).map((s) => s.k))

/** The state with the scans of a list ([{ k, label }], in order) in it, with these names, the others put aside. */
export function scansAs(state, list) {
  if (!Array.isArray(list)) return state
  const all = new Map(allScans(state).map((s) => [s.k, s]))
  const scans = list.filter((x) => all.has(x.k)).map(({ k, label }) => {
    const { label: _was, ...s } = all.get(k)
    all.delete(k)
    return label ? { ...s, label } : s
  })
  return scans.length ? { ...state, scans, aside: [...all.values()] } : state
}

/** The steps there are, held to the scans they were made for; those that move everything are the new scans' too. */
export const heldTo = (steps, had, added) =>
  steps.map((s) => (FOR_ALL.has(s.op) ? (s.scans ? { ...s, scans: [...s.scans, ...added] } : s) : { ...s, scans: s.scans ?? had }))

/** The steps before the first that moves everything: what stands where the scans were read. */
export function beforeMoved(steps) {
  const i = steps.findIndex((s) => s.enabled && FOR_ALL.has(s.op))
  return i < 0 ? steps : steps.slice(0, i)
}

/** A scan taken out of the cleanup; its file and its points are kept, for an undo. */
export function takeOut(state, k) {
  const s = state.scans.find((x) => x.k === k)
  if (!s) throw refused(404, 'No such scan.')
  if (state.scans.length < 2) throw refused(409, 'The only scan of this cleanup cannot be taken out: delete the cleanup instead.')
  return { ...state, scans: state.scans.filter((x) => x !== s), aside: [...(state.aside ?? []), s] }
}

/** A scan put aside, had back as it was. */
export function putBack(state, k) {
  const s = (state.aside ?? []).find((x) => x.k === k)
  if (!s) throw refused(404, 'No such scan among those taken out.')
  return { ...state, scans: [...state.scans, s], aside: state.aside.filter((x) => x !== s) }
}

/** A scan given a name of its own; none: its file's again. */
export function renameScan(state, k, name) {
  if (!state.scans.some((s) => s.k === k)) throw refused(404, 'No such scan.')
  const label = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  return {
    ...state,
    scans: state.scans.map((s) => {
      if (s.k !== k) return s
      const { label: _was, ...rest } = s
      return label && label !== s.name ? { ...rest, label } : rest
    }),
  }
}
