// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Places marked on the part with the numbers of a list beside it: the angles
// that are off, the regions the model assumed. One list at a time, by its own
// button; the marks go with the part they belong to.

import { detail, viewer } from './core.js'
import { t } from '../i18n.js'

/** Each list's buttons (a selector), its colour, and its places on the part shown: [{ at: [x, y, z], text }]. */
const lists = {}
/** The list marked, and the part it is marked on ('' for none). */
let shown = { list: '', job: '' }

export const marked = (list) => shown.list === list && shown.job !== '' && shown.job === detail?.job?.id

/** Marks a list's places on the part, or takes them off (on: false); the list is given once with addMarks. */
export function showMarks(list, on = true) {
  if (on) shown = { list, job: detail?.job?.id ?? '' }
  else if (shown.list === list) shown = { list: '', job: '' }
  syncMarks()
}

/** The marks and the buttons as they are for the part shown: after its model is loaded, and its lists filled. */
export function syncMarks() {
  let places = []
  let colour
  for (const [name, l] of Object.entries(lists)) {
    const own = l.places()
    const on = marked(name) && own.length > 0
    for (const b of document.querySelectorAll(l.button)) {
      b.hidden = !own.length
      b.setAttribute('aria-pressed', String(on))
      b.textContent = on ? t('Take the marks off the part') : t('Show them on the part')
    }
    if (on) [places, colour] = [own, l.colour]
  }
  // Two numbers at one place are one mark.
  const at = new Map()
  for (const p of places) {
    const key = p.at.join()
    at.set(key, { at: p.at, text: at.has(key) ? `${at.get(key).text}, ${p.text}` : p.text })
  }
  viewer?.setFlags([...at.values()], colour)
}

export function addMarks(name, { button, colour, places }) {
  lists[name] = { button, colour, places }
  for (const b of document.querySelectorAll(button)) b.onclick = () => showMarks(name, !marked(name))
}
document.addEventListener('part-loaded', syncMarks)
