// SPDX-License-Identifier: AGPL-3.0-only
// How many copies of a body the engine can hold: the one rule, for a tool's
// box in Studio (studio/slips.js), and for the service before a change goes
// to the engine from anywhere else (server manycopies.js). No page needed.

import { num } from './format.js'
import { tn } from './i18n.js'

/**
 * Faces of all the copies together, measured on this app's test part (43 faces, Banana Scan 0.15.11): 25 copies were
 * built and shown in 17 s, 50 in 50 s, 200 (8600 faces) in four minutes. 800 still built, with no time left to show them.
 */
export const ASK = 1500
export const MOST = 10000
/** Faces a body is taken to have where the part does not say. */
export const FACES = 50

/** To a figure easily read: 465 → 460. */
const roundDown = (v) => {
  const ten = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1)
  return Math.max(2, Math.floor(v / ten) * ten)
}

/** Why so many copies of a body with so many faces are not to be made, or null. */
export function tooMany(copies, faces) {
  if (!(copies * faces > MOST)) return null
  const most = roundDown(MOST / faces)
  return tn(most, 'That makes {copies} copies. The engine could run out of memory and build nothing more: {n} copy of this body at most.', 'That makes {copies} copies. The engine could run out of memory and build nothing more: {n} copies of this body at most.', { copies: num(copies), n: num(most) })
}
