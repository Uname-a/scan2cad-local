// SPDX-License-Identifier: AGPL-3.0-only
// The worst places, one click each (STUDIO.md W45): the places over tolerance,
// by the numbers the inspection report has them by (places.js). "Show me where"
// turns the view to the worst and says it over the view's foot, with Next;
// Engineer has them all under Deviation, each with what may be done there. A
// part with no such place but angles off is walked round by those.

import { $, FINISHED, detail, esc, level, shownJob, viewer } from './core.js'
import { t, tn } from '../i18n.js'
import { areaNum, len, tu, volumeNum } from '../lengths.js'
import { placeSentence, placesOf, scanAt, sightOf, skinsOf, wrongAt } from '../places.js'
import { openTool, openToolNamed } from '../tools/bar.js'
import { hintAt } from '../tools/hints.js'
import { anglesOff } from './detail.js'
import { addMarks, showMarks } from './marks.js'
import { writePoint } from './pointing.js'
import { pickTab, tabAvail } from './tabs.js'
import { showLook } from './view.js'

/** The report's own colours of its pins (server inspection.js). */
const COLOURS = { missing: '#c62828', excess: '#1e4fd8', carried: '#8a5a00', angle: '#cf222e', skin: '#8250df' }
/** The place looked at: which part's, its number in the walk (−1: none), what the view showed before, and the level it was opened at. */
const NONE = { key: '', i: -1, look: '', level: '' }
let now = NONE
const keyOf = (job) => `${job?.id}/${job?.finished}`

/** The places over tolerance of the part shown, once it is finished. */
const listed = () => (FINISHED.includes(detail?.job?.status) && !detail.result?.clean ? placesOf(detail.result?.review) : [])
/** What "Show me where" walks through: [{ at, text (its number), colour, place | skin | angle }]: the walls too thin to be any, then the places, else the angles off. */
export function stops() {
  const skins = FINISHED.includes(detail?.job?.status) ? skinsOf(detail.result?.fins).map((x) => ({ at: x.at, text: `T${x.n}`, colour: COLOURS.skin, skin: x })) : []
  // The part carried on past a break is no fault: looked at after those that are, its number kept.
  const places = listed().filter((p) => p.at).sort((a, b) => (a.kind === 'carried') - (b.kind === 'carried'))
  if (places.length) return [...skins, ...places.map((p) => ({ at: p.at, text: String(p.n), colour: COLOURS[p.kind], place: p }))]
  if (!FINISHED.includes(detail?.job?.status)) return []
  return [...skins, ...anglesOff(detail.result).flatMap((a, i) => (a.at.length ? [{ at: a.at[0], text: String(i + 1), colour: COLOURS.angle, angle: a }] : []))]
}
const skinSentence = (x) => tu('The part is {mm} mm thick here, over {long} × {wide} mm: too thin to be made. A cut that stops a hair short leaves that, and a hole under it is closed.', { mm: len(x.mm, 3), long: len(x.size?.[0], 1), wide: len(x.size?.[1], 1) })
/** The Deviation tool's list says it, beside the view: no card over the view then. */
const inList = () => openTool === 'deviation' && level() === 'engineer' && listed().length > 0 && !stops()[now.i]?.skin

// In Engineer every place is numbered on the part, as in the report's picture; in Simple the one spoken of.
addMarks('places', {
  button: '#v-places-show',
  colour: COLOURS.missing,
  places: () => {
    const all = stops()
    return level() === 'engineer' || !all[now.i] ? all : [all[now.i]]
  },
})

const sentenceOf = (stop, sight) => (stop.angle ? stop.angle.plain : stop.skin ? skinSentence(stop.skin) : [placeSentence(stop.place, sight, { t: tu, num: len, inspect: Boolean(detail.result?.inspect) }), scanAt(stop.place, t)].filter(Boolean).join(' '))

/** Turn the view to a stop of the walk, mark it and say it. */
function show(i) {
  const all = stops()
  const stop = all[i]
  if (!viewer || !stop) return
  if (now.i < 0) now = { ...NONE, look: viewer.look() }
  now = { ...now, key: keyOf(detail.job), i, level: level() }
  // The colours say how far off it is; an angle is seen on the part itself.
  if (viewer.deviation() && stop.place) showLook('deviation')
  const sight = sightOf(stop.at, viewer.surface())
  if (sight) viewer.lookAt(sight, Math.max(3, 0.22 * sight.size))
  showMarks('places')
  const card = $('#v-place')
  card.hidden = inList()
  $('#v-place-n').hidden = all.length < 2
  $('#v-place-n').textContent = all.length > 1 ? t('{n} of {all}', { n: i + 1, all: all.length }) : ''
  $('#v-place-say').textContent = sentenceOf(stop, sight)
  $('#v-place-next').hidden = all.length < 2
  $('#v-place-next').textContent = i + 1 < all.length ? t('Next') : t('Back to the first')
  drawList()
}
/** The walk ended: the card and the numbers away, the part shown as it was before. */
export function leavePlaces() {
  if (now.i < 0) return
  const { look } = now
  now = NONE
  $('#v-place').hidden = true
  showMarks('places', false)
  if (look === 'faces' && openTool !== 'deviation' && viewer?.look() === 'deviation' && !$('#v-inferred').checked) showLook('faces')
  drawList()
}

/** "Show me where": the worst place first. Where none stands out, the colours. */
export function showWhere() {
  if (!viewer || !shownJob()) return
  if (level() === 'engineer' && listed().length) openToolNamed('deviation')
  $('#d-viewer-wrap').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  if (stops().length) {
    show(0)
    if (!$('#v-place').hidden) $(`#v-place-${$('#v-place-next').hidden ? 'x' : 'next'}`).focus({ preventScroll: true })
    return
  }
  showLook('deviation')
}

/** The numbers of a place as the report's table has them. */
const figures = (p) =>
  [
    p.mm === null ? '' : tu('{mm} mm deep', { mm: len(p.mm, 2) }),
    p.mm3 === null ? '' : tu('{n} mm³', { n: volumeNum(p.mm3, 1) }),
    p.area === null ? '' : tu('{n} mm²', { n: areaNum(p.area, 1) }),
    p.at ? tu('at ({at}) mm', { at: p.at.map((v) => len(v, 1)).join('; ') }) : '',
    // The person's own CAD part has no features here.
    p.madeBy && !detail.result?.inspect ? t('made by {feature}', { feature: p.madeBy }) : '',
    scanAt(p, t),
  ]
    .filter(Boolean)
    .join(' · ')

/** Under Deviation: every place, the one looked at with what may be done there. */
function drawList() {
  const list = listed()
  $('#v-places').hidden = !list.length
  if (!list.length) return
  const inspect = Boolean(detail.result?.inspect)
  const at = stops()[now.i]?.place?.n
  $('#v-places-h').textContent = tn(list.length, '{n} place over tolerance, numbered as in the inspection report', '{n} places over tolerance, numbered as in the inspection report')
  $('#v-places-list').innerHTML = list
    .map((p) => {
      const on = p.n === at
      const acts = on
        ? `<span class="place-acts">${tabAvail.ask ? `<button type="button" class="small" data-place-do="ask">${esc(t('Ask for a change here'))}</button>` : ''}${document.querySelector('[data-tool="hints"]').hidden ? '' : `<button type="button" class="small" data-place-do="hint">${esc(t('A hint here'))}</button>`}</span>`
        : ''
      return `<li><button type="button" class="place" data-place="${p.n}" aria-pressed="${on}"${p.at ? '' : ' disabled'}><span class="pin ${p.kind}">${esc(p.n)}</span><span><b>${esc(wrongAt(p, t, { inspect }))}</b>${p.region ? ` — ${esc(p.region)}` : ''}<br><span class="dim small">${esc(figures(p))}</span></span></button>${acts}</li>`
    })
    .join('')
}

/** The part shown, or its level, is another, or it was built again: nothing of the last walk is left. Called with the part's head. */
export function syncPlaces() {
  if (now.i >= 0 && (now.key !== keyOf(detail?.job) || now.level !== level())) leavePlaces()
  drawList()
}

$('#v-place-next').onclick = () => show((now.i + 1) % Math.max(1, stops().length))
$('#v-place-x').onclick = () => leavePlaces()
$('#v-place').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  e.preventDefault()
  leavePlaces()
})
$('#v-places-list').onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.place) {
    show(stops().findIndex((s) => s.place?.n === Number(b.dataset.place)))
    return $(`#v-places-list [data-place="${b.dataset.place}"]`)?.focus()
  }
  const at = stops()[now.i]?.at
  if (!at) return
  if (b.dataset.placeDo === 'hint') return hintAt(at)
  pickTab('ask')
  writePoint(at)
}
