// SPDX-License-Identifier: AGPL-3.0-only
// A scan that could not be placed on the part by itself (server addscan.js
// refusedScan, ROADMAP.md B8), placed by hand: what calipers read across a flat
// part turned over, typed; or the same places clicked on both, the new scan and
// the part side by side. The line under the part says why it was not placed and
// leads here; nothing is asked unless it is pressed.

import { $, api, detail, esc } from './core.js'
import { rebuildPaid } from './nextstep.js'
import { select } from './detail.js'
import { mouseStyle, toRunMatrix } from './view.js'
import { t, tn } from '../i18n.js'
import { len, saySizes, tu } from '../lengths.js'
import { fail } from '../ui.js'
import { createViewer } from '../viewer.js'
import { apartness } from '../samepoints.js'

const LEAST = 3
const MOST = 20
/** The window as it is open: { job, scan, look, a: the scan's view, b: the part's, on: [[x, y, z] on the scan, mm from the look's origin], at: [on the part] }. */
let now = null

const reads = (el) => {
  const v = Number(String(el.value).replace(',', '.'))
  return el.value !== '' && Number.isFinite(v) && v > 0 ? v : null
}

/** The scan of the part on screen that waits to be placed: why, and the ways on. */
export function showRefused(job) {
  const box = $('#d-unplaced')
  const r = job.refusedScan
  box.hidden = !r || !job.result || ['queued', 'running'].includes(job.status)
  if (box.hidden) {
    box.dataset.drawn = ''
    return
  }
  const key = `${r.id} ${r.words}`
  if (box.dataset.drawn === key) return
  box.dataset.drawn = key
  box.innerHTML = `<span><b>${esc(t('{file} was not added.', { file: r.file }))}</b> ${esc(saySizes(r.words.replace(/^./, (c) => c.toUpperCase())))} ${esc(rebuildPaid(job))}</span>
    <span class="ask-acts">${r.along ? `<label class="row">${esc(tu('Calipers read, along {axis}, mm', { axis: r.along }))} <input type="number" id="d-unplaced-across" data-mm min="0" step="0.01"></label> <button type="button" class="primary" data-refused="across">${esc(t('Add it so'))}</button>` : ''}<button type="button" data-refused="points">${esc(t('Pick the same places on both…'))}</button><button type="button" class="link" data-refused="leave">${esc(t('Leave it out'))}</button></span>`
}

/** Sent as it was, with what places it now. */
async function send(job, scan, more) {
  await api(`/api/jobs/${job}/scans`, { method: 'POST', body: JSON.stringify({ id: scan.id, file: scan.file, units: scan.units, shows: scan.shows, rebuild: scan.rebuild, ...more }) })
  select(job)
}

$('#d-unplaced').addEventListener('click', async (e) => {
  const what = e.target.closest('button[data-refused]')?.dataset.refused
  const job = detail?.job
  if (!what || !job?.refusedScan) return
  const scan = job.refusedScan
  try {
    if (what === 'points') return await open(job, scan)
    if (what === 'leave') {
      await api(`/api/jobs/${job.id}/scans/${scan.id}`, { method: 'DELETE' })
      return select(job.id)
    }
    const across = reads($('#d-unplaced-across'))
    if (!across) return $('#d-unplaced-across').focus()
    await send(job.id, scan, { across })
  } catch (err) {
    fail(err)
  }
})
$('#d-unplaced').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'd-unplaced-across') $('[data-refused="across"]').click()
})

function close() {
  now?.a?.dispose()
  now?.b?.dispose()
  now = null
}

/** The points as they are, in both views, the list and what is still to do. */
function draw() {
  if (!now) return
  const marks = (list) => list.map((p, i) => ({ kind: 'point', pts: [p], text: String(i + 1), at: p }))
  now.a?.setMeasures(marks(now.on))
  now.b?.setMeasures(marks(now.at))
  const n = Math.min(now.on.length, now.at.length)
  const uneven = now.on.length !== now.at.length
  const off = n >= 2 ? apartness(now.on.slice(0, n), now.at.slice(0, n)) : null
  $('#ab-say').textContent = [
    uneven ? (now.on.length > now.at.length ? t('Now place {n} on the part.', { n: now.on.length }) : t('Now place {n} on the new scan.', { n: now.at.length })) : n < LEAST ? tn(LEAST - n, '{n} place more, on both.', '{n} places more, on both.') : t('Enough. More, far apart, make it surer.'),
    off === null ? '' : tu('The same distances differ by {mm} mm at most between the two.', { mm: len(off, 2) }),
  ].filter(Boolean).join(' ')
  $('#ab-list').innerHTML = Array.from({ length: Math.max(now.on.length, now.at.length) }, (_, i) => `<li>${i + 1}<button type="button" class="ghost small" data-ab-drop="${i}" aria-label="${esc(t('Take place {n} away', { n: i + 1 }))}">✕</button></li>`).join('')
  $('#ab-go').disabled = uneven || n < LEAST
}

function pick(list, point) {
  if (!point || !now) return
  // One waits for its other half: clicked again on the same side, it is moved there.
  const other = list === now.on ? now.at : now.on
  if (list.length > other.length) list[list.length - 1] = point
  else if (list.length < MOST) list.push(point)
  draw()
}

async function open(job, scan) {
  close()
  const mine = (now = { job: job.id, scan, look: null, a: null, b: null, on: [], at: [] })
  const dlg = $('#ab-dlg')
  $('#ab-scan-name').textContent = scan.file
  $('#ab-across-wrap').hidden = !scan.along
  $('#ab-across').value = $('#d-unplaced-across')?.value ?? ''
  $('#ab-across-axis').textContent = scan.along ? tu('What calipers read across it along {axis}, mm (optional: that size is then theirs, not the picking’s)', { axis: scan.along }) : ''
  $('#ab-say').textContent = t('Loading…')
  $('#ab-list').textContent = ''
  $('#ab-go').disabled = true
  if (!dlg.open) dlg.showModal()
  try {
    const at = `/api/jobs/${job.id}/scans/${scan.id}`
    const look = await api(`${at}/look`)
    if (!look.shown) throw new Error(t('This scan cannot be drawn here. Leave marker dots on the part in both scans, or give its points over the API.'))
    const r = await fetch(`${at}/shape`)
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? r.statusText)
    const shape = new Float32Array(await r.arrayBuffer())
    if (now !== mine) return
    mine.look = look
    mine.a = createViewer($('#ab-scan'))
    mine.b = createViewer($('#ab-part'))
    for (const v of [mine.a, mine.b]) {
      v.setMouseStyle(mouseStyle())
      v.canvas.addEventListener('webglcontextlost', () => now === mine && ($('#ab-say').textContent = t('The graphics driver stopped this view. Close it and open it again.')))
    }
    mine.a.showLook(scan.id, scan.id, { kind: look.shown.kind, shape, mmPer: look.mmPer })
    mine.a.onPick(({ point }) => pick(mine.on, point))
    const res = detail?.result
    const files = detail?.files ?? []
    const whole = res?.broken?.files?.stl
    const stl = (whole && files.find((f) => f.name === whole)) || files.find((f) => /\.stl$/i.test(f.name))
    await mine.b.show(job.id, stl?.name ?? null, `by-hand-${job.finished ?? ''}`, null, null, res?.exportFrame === 'scan' && res?.frame ? toRunMatrix(res.frame) : null)
    if (now !== mine) return
    mine.b.onPick(({ point }) => pick(mine.at, point))
    draw()
  } catch (err) {
    if (now === mine) $('#ab-say').textContent = err.message
  }
}

$('#ab-list').addEventListener('click', (e) => {
  const i = e.target.closest('[data-ab-drop]')?.dataset.abDrop
  if (i === undefined || !now) return
  now.on.splice(Number(i), 1)
  now.at.splice(Number(i), 1)
  draw()
})
$('#ab-dlg').addEventListener('close', close)
$('#ab-go').onclick = async () => {
  const w = now
  if (!w?.look) return
  const file = (p) => p.map((v, k) => v / w.look.mmPer + w.look.origin[k])
  const across = $('#ab-across-wrap').hidden ? null : reads($('#ab-across'))
  try {
    await send(w.job, w.scan, { pairs: w.on.map((p, i) => ({ scan: file(p), part: w.at[i] })), ...(across ? { across } : {}) })
    $('#ab-dlg').close()
  } catch (err) {
    $('#ab-say').textContent = err.message
  }
}
