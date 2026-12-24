// SPDX-License-Identifier: AGPL-3.0-only
// What is like the place clicked, selected (CLEANUP.md K86): by what it is
// alike and how much, in a box over the strip. The slider moved, the last
// click's selection is made again; the service finds the points (cloud/alike.js).

import { $ } from '../app/core.js'
import { mark, t } from '../i18n.js'

/** Each way of being alike: the slider's least, most and first value, and what it says. */
const WAYS = {
  colour: { from: 2, to: 60, at: 15, says: (v) => t('{n} apart in colour', { n: v }) },
  intensity: { from: 1, to: 60, at: 10, says: (v) => t('{n} % of the scan’s range', { n: v }) },
  rough: { from: 10, to: 400, at: 60, says: (v) => t('{n} % rougher or smoother', { n: v }) },
  facing: { from: 1, to: 60, at: 15, says: (v) => t('{n}° apart', { n: v }) },
}
const WORDS = [['colour', mark('of like colour')], ['intensity', mark('of like intensity')], ['rough', mark('as rough')], ['facing', mark('facing this way')]]

let work = null
/** What each way's slider was left at. */
const left = Object.fromEntries(Object.entries(WAYS).map(([k, w]) => [k, w.at]))
/** The last click: where, what was selected before it, how it joined that, and what came of it. */
let last = null

const by = () => $('#cl-alike-by').value

function say() {
  const way = WAYS[by()]
  const range = $('#cl-alike-within')
  Object.assign(range, { min: way.from, max: way.to, value: left[by()] })
  $('#cl-alike-says').textContent = way.says(left[by()])
}

/** The box there while the tool is held, with the ways this scan can be told by. has: { colors, intensity }. */
export function alikeHeld(on, has) {
  $('#cl-alike').hidden = !on
  if (!on) return void (last = null)
  const can = { colour: has?.colors, intensity: has?.intensity, rough: true, facing: true }
  const way = $('#cl-alike-by')
  const was = way.value
  way.innerHTML = WORDS.filter(([k]) => can[k]).map(([k, w]) => `<option value="${k}">${t(w)}</option>`).join('')
  if (can[was]) way.value = was
  say()
}

const selection = (point) => ({ kind: 'alike', point, by: by(), within: left[by()], joined: $('#cl-alike-joined').checked })

/** A place clicked with the tool. how: as every selection joins the one before it. */
export function alikeAt(point, how) {
  last = { point, how, before: work.selected() }
  last.made = work.choose(selection(point), how)
}

/** The slider, or what it goes by, changed: the last click made again, where its selection still stands. */
function again() {
  if (!last || work.selected() !== last.made) return
  work.back(last.before)
  last.made = work.choose(selection(last.point), last.how)
}

/** lent: { selected() → the selection, choose(selection, how) → what it is then, back(selection) }. */
export function initAlike(lent) {
  work = lent
  $('#cl-alike-by').onchange = () => {
    say()
    again()
  }
  $('#cl-alike-within').oninput = (e) => {
    left[by()] = Number(e.target.value)
    say()
    again()
  }
  $('#cl-alike-joined').onchange = again
}
