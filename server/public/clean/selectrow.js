// SPDX-License-Identifier: AGPL-3.0-only
// A selection made in very many steps, one on another (STUDIO.md W80). Each shape added or taken away, Grow, Shrink and
// Invert holds the selection before it, and one inside another a thousand deep can no longer be sent, kept or read: the
// browser's and Node's own readers give up. So past a number of them it is written as a row: { kind: 'row', of: the
// first, then: [each step in turn, as it would be but for the selection it is made on] }. Either way it takes the same
// points (cloud/select.js) and the same triangles (mesh/meshpick.js).

import { MOST_TIMES } from './resized.js'

/** So many inside one another before a row is made of them. */
export const FOLD_AT = 60
/** The most steps one row holds; the next are a row on that one. */
export const MOST_ROW = 1000

/** The selection one is made on, and the steps on it; or null for one made on none. */
function apart(sel) {
  if (!sel || typeof sel !== 'object') return null
  if (sel.of && (sel.kind === 'grow' || sel.kind === 'shrink')) {
    const { of, ...step } = sel
    return { of, steps: [step] }
  }
  if (sel.kind === 'many' && Array.isArray(sel.parts) && sel.parts.length) {
    const [of, ...parts] = sel.parts
    return { of, steps: [{ ...sel, parts }] }
  }
  if (sel.kind === 'row' && Array.isArray(sel.then)) {
    // Turned round, or made while some was hidden: a step of its own on the row.
    const own = sel.invert || sel.shown ? [{ kind: 'many', op: 'or', parts: [], invert: sel.invert === true, ...(sel.shown ? { shown: sel.shown } : {}) }] : []
    return { of: sel.of, steps: [...sel.then, ...own] }
  }
  return null
}

/** Whether a step is a Grow or a Shrink that the next one alike can be counted into (resized.js). */
const plain = (s) => (s?.kind === 'grow' || s?.kind === 'shrink') && !s.invert && !s.shown
export const alike = (a, b) => plain(a) && plain(b) && a.kind === b.kind && a.by === b.by && a.rings === b.rings

/** One step on a selection: the selection it was before it was put in a row. */
export const stepOn = (of, step) => (step.kind === 'many' ? { ...step, parts: [of, ...step.parts] } : { kind: step.kind, of, ...step })

/** A selection as its first and every step on it, however it is written: { of, then }, then empty for one made on none. */
export function stepsOf(sel) {
  const back = []
  let of = sel
  for (let a = apart(of); a; a = apart(of)) {
    back.push(a.steps)
    of = a.of
  }
  const then = []
  for (const step of back.reverse().flat()) {
    const times = (then.at(-1)?.times ?? 1) + (step?.times ?? 1)
    if (alike(then.at(-1), step) && times <= MOST_TIMES) then[then.length - 1] = { ...step, times }
    else then.push(step)
  }
  return { of, then }
}

/** The selection as it is to be sent and kept: as a row where very many are inside one another or it has one already, else as it is. */
export function folded(sel) {
  let deep = 0
  for (let a = apart(sel); a && deep <= FOLD_AT; a = apart(a.of)) deep += a.of?.kind === 'row' ? FOLD_AT + 1 : 1
  if (deep <= FOLD_AT) return sel
  const { of, then } = stepsOf(sel)
  let row = of
  for (let k = 0; k < then.length; k += MOST_ROW) row = { kind: 'row', of: row, then: then.slice(k, k + MOST_ROW) }
  return row
}
