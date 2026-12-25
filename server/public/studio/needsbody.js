// SPDX-License-Identifier: AGPL-3.0-only
// The ribbon's tools that work on a body (STUDIO.md W60). On a scan with no
// part yet there is none: such a tool's box opens and says what to do first, in
// place of a form that no answer would make right. Tools that read the scan,
// fit to it, or make the first body are not listed.

import { t } from '../i18n.js'
import { session } from './session.js'

/** By their id in commands.js. */
export const ON_A_BODY = new Set([
  ...['hole', 'thread', 'pattern', 'mirror'],
  ...['round', 'chamfer', 'shell', 'draft', 'thicken', 'offset-body', 'move-face', 'delete-face', 'replace-face', 'split-face', 'move-body', 'boolean', 'split', 'cut-plane', 'extend', 'untrim', 'refit-body', 'close-surfaces', 'fill-opening', 'cut-side'],
  ...['fit-scan', 'volume-error', 'review', 'rounds-read', 'rounds-try', 'body-check', 'body-section', 'clearance'],
])

/** Why this entry has nothing to work on now, or null. A surface is a body too: with one, the engine says itself what fits. */
export function wantsBody(entry) {
  if (!ON_A_BODY.has(entry?.id) || !session.state || session.state.bodies.length) return null
  return t('This works on a body, and there is none yet. Make one first: a sketch, then Extrude or Revolve.')
}
