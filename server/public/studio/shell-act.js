// SPDX-License-Identifier: AGPL-3.0-only
// A change asked for from a list or a menu of Studio's shell: one engine tool
// run, and what goes wrong with it said — a refusal in the engine's words, a
// feature that did not build. The tool's box says its own (toolbox.js).

import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { plainly } from './plaintext.js'
import { call } from './session.js'
import { waitWith } from './waiting.js'

/** Its answer, or null where the session ended or nothing answered. quiet: a refusal is left to the caller to show. */
export async function run(tool, args, { quiet = false } = {}) {
  // With the rebuild held it waits for the others.
  if (waitWith(tool, args)) return { ok: true, waits: true, json: null }
  let r
  try {
    r = await call(tool, args)
  } catch (err) {
    // The end of the session has a page of its own.
    if (err.code !== 'ended') fail(err)
    return null
  }
  if (!r.ok && !r.stopped && !quiet) notify(saySizes(plainly(r.error)), { bad: true })
  return r
}

/** A step of the session's own (undo, keep, …), a refusal said. True where it was done. */
export async function step(fn) {
  try {
    await fn()
    return true
  } catch (err) {
    if (err.code === 'stopped') notify(t('Stopped.'))
    else if (err.code !== 'ended') fail(err)
    return false
  }
}
