// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scanner's camera read live (CAPTURE.md Y108, Y109, Y34), under the
// scanner add-ons' "Scan with …": the scanner's own pictures as its program
// left it, how many frames a second come and how many were missed, the kinds of
// line lit, the buttons pressed on the scanner, and a few seconds recorded
// whole. Nothing is sent to the scanner (server capture/live.js).
//
// The laser is on while the view runs, so it is asked for only while it is
// shown: hidden, or the window closed, the service stops it within 10 s.
// Pressing the scanner's start button records, as the window's Record does.

import { $, api, esc } from './core.js'
import { t } from '../i18n.js'
import { fail, notify } from '../ui.js'

const PREVIEW_MS = 250
const STATE_MS = 1000
const RECORD_S = 3

/** Each add-on's stream as the service told it last: id → its state, or null. */
const lives = new Map()
/** The last button pressed on each scanner: id → { button, at }. */
const pressed = new Map()
/** The add-ons with a camera, as last drawn. */
let shown = []
let previewTimer = null
let stateTimer = null
let recording = false

const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)
const running = (l) => l && !l.ended
const LINE_WORDS = { cross: () => t('cross'), parallel: () => t('parallel'), single: () => t('single') }
const BUTTON_WORDS = { start: () => t('Start'), plus: () => '+', minus: () => '−', mode: () => 'M' }

/** Why a stream ended, in words; nothing when it was stopped on purpose. */
function endWords(why = '', software) {
  if (/^(quit|exit 0|exit null)/.test(why)) return ''
  if (/^stalled/.test(why)) return t('The scanner stopped sending pictures.')
  if (/^(none|gone)/.test(why)) return t('The scanner is not plugged in, or was unplugged.')
  if (/^busy/.test(why)) return t('Another program has the scanner\'s camera: close {software} first.', { software })
  if (/^denied/.test(why)) return t('This computer did not let the scanner\'s camera be opened.')
  if (/^notype/.test(why)) return t('The scanner did not offer the picture type for this mode.')
  return t('The scanner\'s camera could not be read ({why}).', { why })
}

/** The add-ons on that read their scanner's camera: drawn under "Scan with …". */
export function renderLive(addons) {
  shown = addons.filter((a) => a.camera)
  // The service's word, read just now, is the stream's state.
  for (const a of shown) lives.set(a.id, a.camera.live)
  redraw()
}

/** Drawn from the streams as last told, without reading the add-ons again. */
function redraw() {
  const box = $('#scanners-live')
  box.hidden = !shown.length
  // Drawn again only when a stream starts or ends, so the picture and the mode chosen are not wiped by the list's
  // own refreshes.
  const key = JSON.stringify(shown.map((a) => [a.id, running(lives.get(a.id)), lives.get(a.id)?.ended ?? null]))
  if (box.dataset.key !== key) {
    box.dataset.key = key
    box.innerHTML = shown.map(panel).join('')
  }
  draw()
  pace()
}

function panel(a) {
  const l = lives.get(a.id)
  if (!running(l)) {
    const why = l?.ended ? endWords(l.ended, a.software) : ''
    return `<div class="live-box" data-addon="${esc(a.id)}">
      <span class="live-row">
        <button type="button" class="small ghost" data-live-start="${esc(a.id)}" title="${esc(t('The scanner\'s own pictures, as {software} left it: nothing is sent to the scanner. Close {software} first. The laser is on while the view runs.', { software: a.software }))}">${esc(t('Live view'))}</button>
        <select class="small" data-live-mode="${esc(a.id)}" aria-label="${esc(t('Mode'))}">
          <option value="">${esc(t('As {software} left it', { software: a.software }))}</option>
          ${a.camera.modes.map((m) => `<option value="${esc(m.id)}">${esc(t(m.name))}</option>`).join('')}
        </select>
      </span>
      ${why ? `<p class="dim small live-why bad">${esc(why)}</p>` : ''}
    </div>`
  }
  return `<div class="live-box on" data-addon="${esc(a.id)}">
    <canvas class="live-pic" data-live-pic="${esc(a.id)}" width="1" height="1" aria-label="${esc(t('The scanner\'s picture, live'))}"></canvas>
    <p class="small live-warn" role="status">${esc(t('The laser is on while the live view runs. It stops when the view is stopped, hidden or closed.'))}</p>
    <p class="dim small live-state" data-live-state="${esc(a.id)}"></p>
    <span class="live-row">
      <button type="button" class="small" data-live-record="${esc(a.id)}" title="${esc(t('Every frame of the next {n} seconds written whole into the recordings folder, with its picture type beside it. The scanner\'s start button does the same.', { n: RECORD_S }))}">${esc(t('Record {n} s', { n: RECORD_S }))}</button>
      <button type="button" class="small ghost" data-live-stop="${esc(a.id)}">${esc(t('Stop the live view'))}</button>
    </span>
  </div>`
}

/** The counts under the picture: rate, frames missed, the lines lit, the last button, the reset if there was one. */
function draw() {
  for (const a of shown) {
    const l = lives.get(a.id)
    const p = document.querySelector(`[data-live-state="${CSS.escape(a.id)}"]`)
    if (!p || !running(l)) continue
    if (l.phase !== 'streaming') {
      p.textContent = t('Opening the scanner\'s camera…')
      continue
    }
    const parts = [t('{mode}: {rate} frames a second, {dropped} missed', { mode: l.name ? t(l.name) : l.mode, rate: number(l.rate), dropped: number(l.dropped) })]
    if (l.unsaid) parts.push(t('{n} not taken in time by this computer', { n: number(l.unsaid) }))
    const lines = Object.entries(l.lines ?? {}).filter(([k]) => LINE_WORDS[k])
    if (lines.length) parts.push(t('lines: {list}', { list: lines.map(([k, n]) => `${LINE_WORDS[k]()} ${number(n)}`).join(', ') }))
    const b = pressed.get(a.id)
    if (b) parts.push(t('button pressed: {button}', { button: BUTTON_WORDS[b.button]?.() ?? b.button }))
    p.textContent = parts.join(' · ')
    if (l.reset) p.textContent += ` · ${t('The scanner went back to its start-up mode (a plain cross) as it was opened: set the mode again in {software} if you need another.', { software: a.software })}`
  }
}

/** The polling: the picture a few times a second and the counts each second, only while one runs and is shown. */
function pace() {
  const want = shown.some((a) => running(lives.get(a.id))) && !document.hidden && !$('#scanners').hidden
  if (want && !previewTimer) {
    previewTimer = setInterval(pictures, PREVIEW_MS)
    stateTimer = setInterval(states, STATE_MS)
  } else if (!want && previewTimer) {
    clearInterval(previewTimer)
    clearInterval(stateTimer)
    previewTimer = stateTimer = null
  }
}
document.addEventListener('visibilitychange', pace)

let fetching = false
async function pictures() {
  if (fetching) return
  fetching = true
  try {
    for (const a of shown) {
      if (!running(lives.get(a.id))) continue
      const r = await fetch(`/api/scanners/${encodeURIComponent(a.id)}/live/preview`, { cache: 'no-store' })
      if (!r.ok) continue
      const w = Number(r.headers.get('X-Width'))
      const h = Number(r.headers.get('X-Height'))
      const grey = new Uint8Array(await r.arrayBuffer())
      const c = document.querySelector(`[data-live-pic="${CSS.escape(a.id)}"]`)
      if (!c || !w || !h || grey.length < w * h) continue
      if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h })
      const img = new ImageData(w, h)
      for (let i = 0; i < w * h; i++) {
        const v = grey[i]
        img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
        img.data[i * 4 + 3] = 255
      }
      c.getContext('2d').putImageData(img, 0, 0)
    }
  } catch {
    /* the next one */
  } finally {
    fetching = false
  }
}

async function states() {
  for (const a of shown) {
    if (!running(lives.get(a.id))) continue
    try {
      lives.set(a.id, await api(`/api/scanners/${encodeURIComponent(a.id)}/live`))
    } catch {
      /* the next one */
    }
  }
  draw()
}

/** A stream started or ended (the service's { type: 'scanner-live' }). */
export function onLive({ addon, live }) {
  const was = running(lives.get(addon))
  lives.set(addon, live)
  if (was !== running(live)) redraw()
  else draw()
}

/** A button pressed on the scanner (the service's { type: 'scanner-button' }): shown; start records. */
export function onButton({ addon, button }) {
  pressed.set(addon, { button, at: Date.now() })
  draw()
  if (button === 'start' && running(lives.get(addon))) record(addon)
}

async function record(id) {
  if (recording) return
  recording = true
  const b = document.querySelector(`[data-live-record="${CSS.escape(id)}"]`)
  if (b) b.disabled = true
  try {
    const r = await api(`/api/scanners/${encodeURIComponent(id)}/live/record`, { method: 'POST', body: JSON.stringify({ seconds: RECORD_S }) })
    notify(r.skipped ? t('{n} frames recorded into {file}; {skipped} left out as the disk fell behind.', { n: number(r.frames), file: r.file, skipped: number(r.skipped) }) : t('{n} frames recorded into {file}.', { n: number(r.frames), file: r.file }))
  } catch (err) {
    fail(err)
  } finally {
    recording = false
    if (b) b.disabled = false
  }
}

$('#scanners-live').onclick = async (e) => {
  const start = e.target.closest('button[data-live-start]')
  const stop = e.target.closest('button[data-live-stop]')
  const rec = e.target.closest('button[data-live-record]')
  if (rec) return record(rec.dataset.liveRecord)
  if (stop) {
    stop.disabled = true
    try {
      // Ended once the reader has let go; the service tells it (scanner-live).
      await api(`/api/scanners/${encodeURIComponent(stop.dataset.liveStop)}/live/stop`, { method: 'POST' })
    } catch (err) {
      stop.disabled = false
      fail(err)
    }
    return
  }
  if (!start) return
  const id = start.dataset.liveStart
  const mode = document.querySelector(`select[data-live-mode="${CSS.escape(id)}"]`)?.value || undefined
  start.disabled = true
  try {
    lives.set(id, await api(`/api/scanners/${encodeURIComponent(id)}/live`, { method: 'POST', body: JSON.stringify(mode ? { mode } : {}) }))
    pressed.delete(id)
  } catch (err) {
    start.disabled = false
    return fail(err)
  }
  redraw()
}
