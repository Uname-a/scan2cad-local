// SPDX-License-Identifier: AGPL-3.0-only
// The places the Review tool finds over tolerance, clicked (STUDIO.md W45): a
// click turns the view to the place and marks it by its number. The list, its
// words and where a place is looked at from are the main window's (places.js).

import { num } from '../format.js'
import { t, tn } from '../i18n.js'
import { len, tu, volumeNum } from '../lengths.js'
import { placeSentence, placesOf, sightOf } from '../places.js'
import { on } from './session.js'
import { make } from './shell-ui.js'
import { setLook, viewer } from './view.js'

/** The inspection report's own colours of its pins (server inspection.js). */
const COLOURS = { missing: '#c62828', excess: '#1e4fd8', carried: '#8a5a00' }

/** The numbers off the part again: the answer they are of is gone, or the part is another. */
export const leavePlaces = () => viewer()?.setMarks([])

/** How far right of the view's middle the part of it is that the tool's box leaves free, px. */
export function freeOf(el) {
  const box = el.closest('#st-toolbox')?.getBoundingClientRect()
  const all = viewer().canvas.getBoundingClientRect()
  if (!box) return 0
  const [left, right] = [box.left - all.left, all.right - box.right]
  return (right >= left ? box.right + right / 2 : all.left + left / 2) - (all.left + all.width / 2)
}

/** The places of a review drawn above the rest of its answer: el, the answer's box; review, the engine's. False without any. */
export function drawPlaces(el, review) {
  // The part carried on past a break is no fault: after those that are, its number kept (as app/places.js has it).
  const list = placesOf(review).sort((a, b) => (a.kind === 'carried') - (b.kind === 'carried'))
  if (!list.length) return false
  const surface = viewer()?.surface() ?? null
  const rows = list.map((p) => {
    const sight = p.at ? sightOf(p.at, surface) : null
    const facts = [p.mm3 === null ? '' : tu('{n} mm³', { n: volumeNum(p.mm3, 1) }), p.madeBy ? t('made by {feature}', { feature: p.madeBy }) : ''].filter(Boolean).join(' · ')
    const row = make('button', { class: 'place', 'aria-pressed': 'false', disabled: !sight }, make('span', { class: `pin ${p.kind}`, text: p.n }), make('span', {}, placeSentence(p, sight, { t: tu, num: len }), facts ? make('br') : null, facts ? make('span', { class: 'dim small', text: facts }) : null))
    row.onclick = () => {
      for (const r of rows) r.setAttribute('aria-pressed', String(r === row))
      setLook('deviation')
      viewer().setMarks(list.filter((x) => x.at).map((x) => ({ at: x.at, text: String(x.n), colour: COLOURS[x.kind] })))
      viewer().lookAt(sight, Math.max(3, 0.22 * sight.size), freeOf(el))
    }
    return row
  })
  const own = review.thisSide
  const side = own ? make('p', { class: 'small', text: tu('This side of the break: {own} % within ±{T} mm, the {pct} % of the scan at the break left out', { own: num(own.withinT, 1), T: len(review.tolerance), pct: num(own.leftOutPct, 1) }) }) : null
  el.prepend(make('section', { class: 'places' }, make('h4', { text: tn(list.length, '{n} place over tolerance: click it to see it', '{n} places over tolerance: click one to see it') }), make('ol', {}, ...rows.map((r) => make('li', {}, r))), side))
  return true
}

// The part changed: the numbers would stand where something was.
on('shape', leavePlaces)
