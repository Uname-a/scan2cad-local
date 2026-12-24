// SPDX-License-Identifier: AGPL-3.0-only
// The changes under Features taken back one at a time (STUDIO.md W50): the
// numbers typed, the sketches changed or drawn, the faces edited, the features
// suppressed, deleted or rolled back, as they stood after each step.

import { liveChanged } from '../live.js'
import { asked, setAsked } from './featureacts.js'
import { faceEdits, newSketches, sketchEdits, trackChanges, tree } from './tree.js'
import { undoFor } from './undotools.js'

const fields = () => [...document.querySelectorAll('#d-tree input[data-type]')]
const nameOf = (i) => `${i.dataset.type}/${i.dataset.sketch ?? ''}/${i.dataset.id}`

/** All that is changed and not made yet, as it stands. */
export const now = () =>
  structuredClone({
    numbers: Object.fromEntries(fields().filter((i) => i.value !== i.dataset.orig).map((i) => [nameOf(i), i.value])),
    asked,
    sketches: [...sketchEdits],
    drawn: newSketches,
    faces: faceEdits,
  })

/** Things put as a state has them. */
export function put(state) {
  const s = structuredClone(state)
  for (const i of fields()) i.value = s.numbers[nameOf(i)] ?? i.dataset.orig
  setAsked(s.asked)
  sketchEdits.clear()
  for (const [id, ops] of s.sketches) sketchEdits.set(id, ops)
  newSketches.splice(0, Infinity, ...s.drawn)
  faceEdits.splice(0, Infinity, ...s.faces)
  trackChanges()
  liveChanged(0)
}

const stack = undoFor('features', put, { free: () => Boolean(tree?.data) && !tree.busy })
/** A step done under Features. */
export const noteEdits = () => stack.note(now())
/** The tree of another part, or of this one as changed: nothing to take back yet. */
export const forgetEdits = () => stack.reset(now())

// A number once it is typed (the field left, or Enter): while it is, the field's own undo takes back the typing.
document.querySelector('#d-tree').addEventListener('change', (e) => {
  if (e.target.matches('input[data-type]')) noteEdits()
})
