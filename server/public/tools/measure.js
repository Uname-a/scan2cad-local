// SPDX-License-Identifier: AGPL-3.0-only
// Measuring in the 3D view (measure.js): distance, angle, radius and Ø,
// clicked on the part or the scan while the Measure tool is open; kept while
// the job is shown.

import { $, api, detail, esc, state, viewer } from '../app/core.js'
import { select } from '../app/detail.js'
import { undoFor } from '../app/undotools.js'
import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { inches, len, sizes, tu } from '../lengths.js'
import { POINTS, measure } from '../measure.js'
import { fail } from '../ui.js'
import { matchKept } from '../undostack.js'
import { paidWords } from '../whichmodel.js'
import { measuring } from './bar.js'
import { placing, setPlacing } from './hints.js'

export let measures = []
/** Another part's: none, and nothing to take back. */
export const setMeasures = (v) => {
  measures = v
  stack.reset({ ...now(), pts: [] })
}
export let pendingPts = []
export const setPendingPts = (v) => {
  pendingPts = v
  noted()
}

// Ctrl + Z while the tool is open (STUDIO.md W50): the last point, measurement or caliper reading, one at a time.
const bare = ({ what, a, b, true: reading }) => ({ a, b, true: reading, what })
const now = () => ({ measures: [...measures], pts: [...pendingPts], calipers: (detail?.job?.calipers ?? []).map(bare) })
const stack = undoFor('measure', async (s) => {
  measures = [...s.measures]
  pendingPts = [...s.pts]
  caliperOf = null
  $('#m-cal').hidden = true
  showMeasures()
  const job = detail?.job
  const j = job ? await matchKept(api, `/api/jobs/${job.id}/calipers`, job.calipers ?? [], s.calipers, bare) : null
  if (!j || detail?.job?.id !== j.id) return
  detail.job = j
  showCalipers(j)
})
// A measurement made is one step, its points with it.
const noted = () => stack.note(now(), pendingPts.length ? undefined : (s) => s.pts.length > 0)
const MEASURE_WORDS = { distance: mark('Distance'), angle: mark('Angle'), circle: mark('Circle') }

export function showMeasures(note) {
  viewer?.setMeasures(measures, pendingPts)
  const kind = measuring() ? $('#m-kind').value : ''
  $('#d-viewer').classList.toggle('placing', Boolean(kind) || placing)
  $('#m-list').hidden = !measures.length
  $('#m-list').innerHTML = measures.map((m, i) => `<li>${esc(t(MEASURE_WORDS[m.kind]))}: <b>${esc(m.text)}</b> <span class="dim">${esc(m.detail)}</span><button type="button" class="ghost" data-measure="${i}" aria-label="${esc(t('Remove this measurement'))}">×</button></li>`).join('')
  const left = kind ? POINTS[kind] - pendingPts.length : 0
  $('#m-note').textContent =
    note ??
    (kind
      ? pendingPts.length
        ? tn(left, 'Click {n} more point on the part or the scan (Esc starts again).', 'Click {n} more points on the part or the scan (Esc starts again).')
        : tn(left, 'Click {n} more point on the part or the scan.', 'Click {n} more points on the part or the scan.')
      : t('On the part or on the scan’s points, in the part’s axes.'))
}

export function addMeasurePoint(point) {
  const kind = $('#m-kind').value
  pendingPts.push(point)
  if (pendingPts.length < POINTS[kind]) {
    noted()
    return showMeasures()
  }
  const m = measure(kind, pendingPts)
  pendingPts = []
  if (m) measures.push(m)
  noted()
  showMeasures(m ? undefined : t('Those points lie in a line (or two are the same): pick three apart.'))
  if (m) offerCaliper(m)
}

/** Measure begun at a place, the tool open (app/viewmenus.js): what was half measured is let go. */
export function measureFrom(point) {
  pendingPts = []
  addMeasurePoint(point)
}

// The scan scaled from calipers (server caliper.js): a distance or a rim's Ø just measured, held
// against what the calipers read on the real part. The next run scales the scan to it before anything
// is measured, so a scanner that reads a little long (or a photo scan with no size) comes out true.
export let caliperOf = null
export const setCaliperOf = (v) => (caliperOf = v)
const CAL_WORDS = { distance: mark('Between two points'), x: mark('Across X'), y: mark('Across Y'), z: mark('Across Z'), diameter: mark('Diameter') }

/** The ends of a measurement as a caliper reading takes them: a distance's two points, a circle's diameter across its first point. */
function caliperEnds(m) {
  if (m.kind === 'distance') return { a: m.pts[0], b: m.pts[1] }
  if (m.kind !== 'circle') return null
  const { centre, r } = m.circle
  const u = m.pts[0].map((v, i) => v - centre[i])
  const n = Math.hypot(...u) || 1
  return { a: centre.map((c, i) => c + (r * u[i]) / n), b: centre.map((c, i) => c - (r * u[i]) / n) }
}

function offerCaliper(m) {
  const job = detail?.job
  const ends = job?.canHint ? caliperEnds(m) : null
  caliperOf = ends ? { ...ends, kind: m.kind, value: m.value } : null
  $('#m-cal').hidden = !caliperOf
  if (!caliperOf) return
  $('#m-cal-what').hidden = m.kind === 'circle'
  if (m.kind === 'distance') {
    // Calipers read across two faces, square to them: an axis the points lie almost along is taken as meant.
    const d = m.pts[1].map((v, i) => Math.abs(v - m.pts[0][i]))
    const i = d.indexOf(Math.max(...d))
    $('#m-cal-what').value = d[i] >= 0.97 * m.value ? 'xyz'[i] : 'distance'
  }
  $('#m-cal-true').value = ''
  $('#m-cal-true').placeholder = inches() ? sizes().field(m.value) : m.value.toFixed(2)
}

export function showCalipers(job) {
  const list = job?.calipers ?? []
  const can = Boolean(job?.canHint) && !['running', 'queued'].includes(job?.status)
  if (!can) $('#m-cal').hidden = true
  $('#m-cal-list').hidden = !list.length
  $('#m-cal-list').innerHTML = list
    .map((c) => `<li>${esc(t(CAL_WORDS[c.what] ?? CAL_WORDS.distance))}: ${esc(tu('{scan} mm on the scan, calipers {true} mm', { scan: len(c.measured, 2), true: len(c.true) }))}<button type="button" class="ghost" data-caliper="${esc(c.id)}" aria-label="${esc(t('Remove this caliper reading'))}">×</button></li>`)
    .join('')
  // A scan looked at before it runs (app/look.js): its own button starts it, the readings with it.
  $('#m-cal-run').hidden = !can || !job.calipersChanged || Boolean(job.look)
  // Beside the button at all times it shows: the note above is another's while points are picked.
  $('#m-cal-paid').textContent = $('#m-cal-run').hidden ? '' : paidWords(job, state)
  const s = job?.result?.scaled
  if (can && measuring() && !pendingPts.length && $('#m-cal').hidden) {
    $('#m-note').textContent = job.calipersChanged && !job.look
      ? t('Changed since this part was built: build again to use the readings.')
      : s
        ? t('This part was scaled ×{k} from the calipers.', { k: num(s.factor, 5) })
        : t('Measure a length on the scan, then type what calipers read on the real part: the scan is scaled to it.')
  }
}

$('#m-cal-go').onclick = async () => {
  if (!caliperOf || !detail) return
  const reading = Number($('#m-cal-true').value)
  if (!(reading > 0)) {
    $('#m-cal-true').focus()
    return
  }
  const what = caliperOf.kind === 'circle' ? 'diameter' : $('#m-cal-what').value
  try {
    const j = await api(`/api/jobs/${detail.job.id}/calipers`, { method: 'POST', body: JSON.stringify({ a: caliperOf.a, b: caliperOf.b, true: reading, what }) })
    detail.job = j
    caliperOf = null
    $('#m-cal').hidden = true
    showCalipers(j)
    noted()
    $('#m-note').textContent = j.look ? t('Kept: the run scales the scan to it. Add another length for a better average.') : t('Kept: the next build scales the scan to it. Add another length for a better average, or build again now.')
  } catch (err) {
    $('#m-note').textContent = err.message
  }
}
$('#m-cal-list').onclick = async (e) => {
  const id = e.target.closest('button[data-caliper]')?.dataset.caliper
  if (!id || !detail) return
  try {
    const j = await api(`/api/jobs/${detail.job.id}/calipers/${id}`, { method: 'DELETE' })
    detail.job = j
    showCalipers(j)
    noted()
  } catch (err) {
    fail(err)
  }
}
$('#m-cal-run').onclick = () =>
  api(`/api/jobs/${detail.job.id}/start`, { method: 'POST' })
    .then(() => select(detail.job.id))
    .catch(fail)

$('#m-kind').onchange = () => {
  setPendingPts([])
  if (placing) setPlacing(false)
  showMeasures()
}
$('#m-clear').onclick = () => {
  measures = []
  setPendingPts([])
  showMeasures()
}
$('#m-list').onclick = (e) => {
  const i = e.target.closest('button[data-measure]')?.dataset.measure
  if (i === undefined) return
  measures.splice(Number(i), 1)
  noted()
  showMeasures()
}
