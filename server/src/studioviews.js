// SPDX-License-Identifier: AGPL-3.0-only
// How Studio's window was left with a part, and the views kept with it by a
// name (PARITY.md X41): what is shown, how it looks and where from. Beside the
// part and no part of it: kept as it is sent, whether the part is updated or
// not. The window says what is in it (public/studio/wearing.js, looks.js) and
// reads it back carefully; here only its size and its shape are looked at.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'

export const VIEWS_FILE = 'studio-views.json'
const MOST_BYTES = 400e3
const MOST_NAMED = 50

const bad = (message) => Object.assign(new Error(message), { code: 'bad' })
const isView = (v) => v && typeof v === 'object' && Array.isArray(v.views) && v.views.length >= 1 && v.views.length <= 2

/** { last, named: [{ name, views, chosen, camera }] }, or null where nothing was kept. */
export function readViews(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, VIEWS_FILE), 'utf8'))
  } catch {
    return null
  }
}
export function keepViews(dir, doc) {
  const { last = null, named = [] } = doc ?? {}
  if ((last !== null && !isView(last)) || !Array.isArray(named) || !named.every((v) => isView(v) && typeof v.name === 'string' && v.name.trim() && v.name.length <= 60)) throw bad('The views are { last, named: [{ name, views, chosen, camera }] }, each of one or two.')
  if (named.length > MOST_NAMED) throw bad(`No more than ${MOST_NAMED} views are kept with a part.`)
  const text = JSON.stringify({ last, named })
  if (text.length > MOST_BYTES) throw bad('That is more than a window’s views come to.')
  writeFileAtomic(path.join(dir, VIEWS_FILE), text)
}
