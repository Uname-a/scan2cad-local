// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The operations a cleanup step can be (CLEANUP.md): each checks its numbers,
// applies itself to the cloud as the steps before it left it, and says what
// it did. Every one is a function of the cloud and its numbers alone, so the
// list of steps can be played again from the scans whenever a step changes.
// Phase 0 has the two the selections need; phase 1 adds the rest here.

import { checkSelection, countSet, selectionMask } from './select.js'
import { pick } from './store.js'

/**
 * name → { words (what the list shows), check(params) → params, apply(cloud, params) → { cloud, did } }. did: what
 * it changed, for the list and the report: { removed, kept, … }.
 */
export const OPS = {
  delete: {
    words: 'Delete the selection',
    check: (p) => ({ selection: checkSelection(p?.selection), note: noteOf(p) }),
    apply(cloud, { selection }) {
      const mask = selectionMask(selection, cloud)
      const removed = countSet(mask)
      for (let i = 0; i < mask.length; i++) mask[i] ^= 1
      return { cloud: removed ? pick(cloud, { mask }) : cloud, did: { removed } }
    },
  },
  keep: {
    words: 'Keep only the selection',
    check: (p) => ({ selection: checkSelection(p?.selection), note: noteOf(p) }),
    apply(cloud, { selection }) {
      const mask = selectionMask(selection, cloud)
      const kept = countSet(mask)
      return { cloud: kept < cloud.count ? pick(cloud, { mask }) : cloud, did: { removed: cloud.count - kept } }
    },
  },
}

/** A step's note, as the person or the AI model wrote it: at most 200 characters. */
function noteOf(p) {
  return typeof p?.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 200) : null
}

/** The operations as the page lists them: [{ op, words }]. */
export const catalogue = () => Object.entries(OPS).map(([op, o]) => ({ op, words: o.words }))

/** A step's numbers checked for its operation; throws where they are not. */
export function checkStep(op, params) {
  const o = OPS[op]
  if (!o) throw new Error(`Not an operation a cleanup step can be: ${op}`)
  return o.check(params ?? {})
}
