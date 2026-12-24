// SPDX-License-Identifier: AGPL-3.0-only
// The axes choice under the 3D view: up and the long side as seen on screen,
// previewed by turning the view; applied by building the job with them. A job
// waiting at its axes check opens this tool, at either level. A scan that lies a
// few degrees askew is laid by its own faces (STUDIO.md W44): one picked to lie
// flat, a second for the front; or, from the line that says it leans, as the
// service read the whole of it (server askew.js).

import { $, FINISHED, api, shownJob, state, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { goesWithIt } from '../app/keptedits.js'
import { addMarks, showMarks } from '../app/marks.js'
import { setAskPointing } from '../app/pointing.js'
import { flatFaceAt, isIdentity, layAxes, onLaid, rows, turnDeg } from '../axes.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { ask, fail } from '../ui.js'
import { paidWords } from '../whichmodel.js'
import { openToolNamed, setAvail } from './bar.js'
import { setPlacing } from './hints.js'

let axesKey = null
/** The axes laid by the scan's own faces ({ up, x }, axes.js), or null; the faces picked, each { normal, at }; what was wrong with the last click. */
let laid = null
let faces = { flat: null, front: null }
let wrong = ''
/** Which face the next click picks: 'flat', 'front' or ''. */
export let axesPicking = ''
/** Shows the choice as it stands, for the part the fields were last filled for. */
let redraw = () => {}
/** The choice made: the axes laid by faces, with up and the long side turned on them. */
const chosen = () => {
  const c = { up: $('#v-up').value, x: $('#v-x').value }
  return laid ? onLaid(laid, c) : c
}
const unchanged = () => !laid && isIdentity(chosen())
addMarks('axes', {
  button: '#v-axes-marks',
  colour: '#22863a',
  places: () => [faces.flat && { at: faces.flat.at, text: t('Flat') }, faces.front && { at: faces.front.at, text: t('Front') }].filter(Boolean),
})
/** The axes as aligned again: no face picked, nothing laid. */
function forgetLaid() {
  laid = null
  faces = { flat: null, front: null }
  wrong = ''
  setAxesPicking('')
  showMarks('axes', false)
}

export async function showAxes(job) {
  const { DIRS, LABEL, sides } = await import('../axes.js')
  const waiting = job.status === 'waiting'
  document.querySelector('[data-tool="axes"]').classList.toggle('eng', !waiting)
  // A scan checked against the person's CAD part lies in that part's axes.
  setAvail('axes', waiting || (FINISHED.includes(job.status) && !job.result?.inspect))
  const key = `${job.id}/${job.finished}`
  if (axesKey !== key) {
    axesKey = key
    $('#v-up').innerHTML = DIRS.map((d) => `<option value="${d}">${t(LABEL[d])}</option>`).join('')
    $('#v-up').value = '+z'
    // Another part, or another run of it: the long side as aligned too. Left as the part before had it, the view of
    // this one was turned by a choice nobody made for it.
    $('#v-x').innerHTML = ''
    forgetLaid()
    if (waiting) openToolNamed('axes')
  }
  const fillSides = () => {
    const keep = $('#v-x').value
    const opts = sides($('#v-up').value)
    $('#v-x').innerHTML = opts.map((d) => `<option value="${d}">${t(LABEL[d])}</option>`).join('')
    $('#v-x').value = opts.includes(keep) ? keep : opts[0]
  }
  if (!$('#v-x').options.length || !sides($('#v-up').value).includes($('#v-x').value)) fillSides()
  const update = () => {
    previewing = !unchanged()
    viewer?.setPreview(previewing ? rows(chosen()) : null)
    // Waiting: the banner over the view holds the one button that builds.
    $('#v-axes-go').hidden = waiting
    $('#v-axes-go').disabled = unchanged()
    sayLaid()
    const note = waiting
      ? t('Waiting: the scan as aligned, X red · Y green · Z blue. Turn it with Up and Long side if they are wrong, then model.')
      : t('X red · Y green · Z blue. A choice turns the view to show it; running again rebuilds the part with those axes.')
    $('#v-axes-note').textContent = [note, paidWords(job, state)].filter(Boolean).join(' ')
  }
  $('#v-up').onchange = () => {
    fillSides()
    update()
  }
  $('#v-x').onchange = update
  redraw = update
  update()
}
export let previewing = false

/** What the faces picked, or the scan read as a whole, turn the part by. */
function sayLaid() {
  const deg = laid ? num(turnDeg(laid), 2) : ''
  $('#v-axes-laid').textContent = wrong
    ? wrong
    : axesPicking === 'flat'
      ? t('Click a flat face of the scan: the one that is to lie flat (Esc to stop).')
      : axesPicking === 'front'
        ? t('Click a flat face that stands up: the one that is to look to the front (Esc to stop).')
        : !laid
          ? ''
          : !faces.flat
            ? t('Turned by {deg}°, so that the scan stands square.', { deg })
            : faces.front
              ? t('Turned by {deg}°: the first face lies flat, the second looks to the front.', { deg })
              : t('Turned by {deg}°: the face picked lies flat.', { deg })
  $('#v-axes-laid').hidden = !$('#v-axes-laid').textContent
  $('#v-axes-none').hidden = !laid
  $('#v-axes-front').disabled = !faces.flat
  $('#v-axes-flat').setAttribute('aria-pressed', String(axesPicking === 'flat'))
  $('#v-axes-front').setAttribute('aria-pressed', String(axesPicking === 'front'))
}
/** The next click on the scan picks a face for the axes ('flat' or 'front'), or no longer (''). */
export function setAxesPicking(which) {
  if (which === axesPicking) return
  if (which) {
    setPlacing(false)
    setAskPointing(false)
  }
  axesPicking = which
  $('#d-viewer').classList.toggle('placing', Boolean(which))
  sayLaid()
}
/** A place clicked while a face is being picked: the scan's flat face there, and the axes laid by it. */
export async function pickAxesFace(point) {
  const which = axesPicking
  const key = axesKey
  let list = null
  try {
    list = (await api(`/api/jobs/${shownJob().id}/regions`)).faces
  } catch {
    /* built before the faces were read */
  }
  if (axesKey !== key || axesPicking !== which) return
  const f = flatFaceAt(point, list)
  const next = f && layAxes(which === 'flat' ? f.normal : faces.flat.normal, which === 'front' ? f.normal : null)
  wrong = !list
    ? t('No faces were read for this part: it was built before this version. Run it again to see them.')
    : !f
      ? t('No flat face of the scan was read there. Click the middle of a flat face.')
      : !next
        ? t('That face looks the same way as the one that lies flat. Click one that stands up.')
        : ''
  if (wrong) return sayLaid()
  // Another face laid flat: the front is picked anew.
  faces = which === 'flat' ? { flat: { normal: f.normal, at: point }, front: null } : { ...faces, front: { normal: f.normal, at: point } }
  laid = next
  setAxesPicking('')
  showMarks('axes')
  redraw()
}
/** The scan leans as a whole, as the line under the part says: the tool shows it stood square, for the person to build. */
export function standSquare(askew) {
  forgetLaid()
  if (askew?.up && askew.x) laid = { up: askew.up, x: askew.x }
  redraw()
}
for (const which of ['flat', 'front']) {
  $(`#v-axes-${which}`).onclick = () => {
    wrong = ''
    setAxesPicking(axesPicking === which ? '' : which)
    sayLaid()
  }
}
$('#v-axes-none').onclick = () => {
  forgetLaid()
  redraw()
}
// Before the tools' own Esc, which would close the tool with it.
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !axesPicking || document.querySelector('dialog[open]')) return
    e.preventDefault()
    wrong = ''
    setAxesPicking('')
  },
  true,
)

// "Build with these axes", over the view and in the banner of a job waiting: for the part on screen, whichever part
// the fields were last filled for. Where the 3D view could not start, or has not filled them for this part yet, the
// axes are as aligned.
async function go() {
  const job = shownJob()
  if (!job) return
  const lost = goesWithIt(job)
  if (lost && !(await ask([t('Build this part again? Its STEP, STL and report are replaced.'), lost].join(' '), { ok: t('Build again') }))) return
  const mine = axesKey === `${job.id}/${job.finished}` && $('#v-up').value && $('#v-x').value
  api(`/api/jobs/${job.id}/axes`, { method: 'POST', body: JSON.stringify(mine ? chosen() : { up: '+z', x: '+x' }) })
    .then(() => select(job.id))
    .catch(fail)
}
$('#v-axes-go').onclick = go
$('#d-wait-go').onclick = go
// The part that waits where its cleanup is unsure (app/whole.js): gone on with, in the axes shown.
$('#d-unsure-go').onclick = go
