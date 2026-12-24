// SPDX-License-Identifier: AGPL-3.0-only
// The numbers under Features tried live (ROADMAP C3; server live.js): with
// Live on, the part is kept open in the engine, and each change shows in the
// 3D view as it is made, in its colours against the scan, with the fit before
// and after said. Nothing is kept until "Update the part".
//
// A number is tried a moment after the last key, the latest always winning: an
// answer to an earlier try is let go. Another part shown, or a change made,
// ends the session; made, it comes back with the part as changed.

import { t } from './i18n.js'
import { lenAsIs, saySizes, tu } from './lengths.js'

const $ = (s) => document.querySelector(s)
/** How long after the last key a change is tried, ms. */
const SETTLE_MS = 450

let app = null
/** The part whose session is asked for or open, and whether it is open. */
let jobId = null
let ready = false
/** The part the tree shows, and the one Live was switched on for. */
let shown = null
let livePart = null
let seq = 0
let timer = null
let said = null
/** The session being opened, for whoever waits for it, and why the last one ended. */
let opening = null
let why = null

export function initLive(given) {
  app = given
  $('#t-live').onchange = () => {
    app.changed()
    if ($('#t-live').checked) {
      livePart = shown
      start()
    } else end()
  }
}

const post = (id, body) => app.api(`/api/jobs/${id}/live`, { method: 'POST', body: JSON.stringify(body) })
const bytes = async (id, n, what) => {
  const r = await fetch(`/api/jobs/${id}/live/${n}/${what}`)
  if (!r.ok) throw new Error(t('The live view has ended.'))
  return r.arrayBuffer()
}

/** The view kept in sight over the numbers while they are tried. */
const stay = (on) => document.body.classList.toggle('live-on', on)

function say(text, { busy = false } = {}) {
  $('#t-live-box').hidden = !text
  // Beside the switch, and under the view while that is kept in sight.
  for (const el of [$('#t-live-box'), $('#v-live')]) {
    el.querySelector('span:last-child').textContent = text ?? ''
    el.querySelector('.spin').hidden = !busy
  }
}

const pct = (x) => (x?.withinT == null ? '?' : x.withinT)
const now = () => tu('Live: {pct} % of the scan is within ±{T} mm. Change a number and the part follows; nothing is kept until you update it.', { pct: pct(said?.before), T: lenAsIs(said?.T) })

const start = () => (opening = open())

async function open() {
  if (!shown) return
  const id = shown
  jobId = id
  ready = false
  say(t('Opening the part…'), { busy: true })
  try {
    const r = await post(id, { action: 'start' })
    if (jobId !== id) return
    said = r
    ready = true
    stay(true)
    say(now())
    liveChanged(0)
  } catch (err) {
    if (jobId === id) stopped(err.message)
  }
}

/** The session is over, for a reason to say: the switch off, the kept part back. */
function stopped(because) {
  why = because
  forget()
  $('#t-live').checked = false
  app.changed()
  say(because)
}

function forget() {
  clearTimeout(timer)
  jobId = null
  ready = false
  seq++
  stay(false)
  if (app.viewer()?.showKept()) app.show(app.viewer().deviation())
}

/** Switched off, or another part picked: the server lets the part go. */
function end() {
  const id = jobId
  forget()
  say(null)
  if (id) post(id, { action: 'stop' }).catch(() => {})
}

/** A number changed (or set back): tried a moment after the last one. */
export function liveChanged(wait = SETTLE_MS) {
  if (!ready) return
  clearTimeout(timer)
  timer = setTimeout(() => tryNow(), wait)
}

/** The part open in the engine, Live switched on for it: for the sketch editor (sketcher.js). Throws with why it cannot be. */
export async function liveOpen() {
  if (ready) return
  why = null
  if (!jobId) {
    $('#t-live').checked = true
    livePart = shown
    app.changed()
    start()
  }
  await opening
  if (!ready) throw new Error(why ?? t('The live view has ended.'))
}

/** The session given up by the service, a step of the sketch editor's never answered: liveOpen opens the part again. */
export function liveLost() {
  clearTimeout(timer)
  jobId = null
  ready = false
  seq++
}

/** Whether a part is open live, or being opened. */
export const liveOn = () => Boolean(jobId)

/** The changes as they stand tried and shown at once: the server's answer, { error } where it was refused (the last one that could be made then stays shown), null where a later try or part took over. */
export function liveNow() {
  clearTimeout(timer)
  return ready ? tryNow({ keepShown: true }) : Promise.resolve(null)
}

/** Live switched off, as by its box. */
export function liveOff() {
  $('#t-live').checked = false
  livePart = null
  end()
  app.changed()
}

/** Edits measured against the scan, nothing shown: the server's answer. */
export function liveFit(edits) {
  clearTimeout(timer)
  return post(jobId, { action: 'try', edits, seq: ++seq })
}

async function tryNow({ keepShown = false } = {}) {
  const id = jobId
  const edits = app.edits()
  const n = ++seq
  const mine = () => jobId === id && seq === n
  if (!edits.length) {
    if (app.viewer()?.showKept()) app.show(app.viewer().deviation())
    say(now())
    return {}
  }
  const line = $('#v-live').querySelector('span:last-child').textContent
  say(t('Rebuilding…'), { busy: true })
  // The part shown by its STEP's faces: the try too.
  const asFaces = app.viewer()?.hasFaces() && app.viewer().look() === 'faces'
  try {
    const r = await post(id, { action: 'try', edits, seq: n, ...(asFaces ? { faces: true } : {}) })
    if (!mine() || r.superseded) return null
    if (r.error || !r.solid) {
      if (!keepShown && app.viewer()?.showKept()) app.show(app.viewer().deviation())
      const because = r.error ? t('This change cannot be made: {why}', { why: saySizes(r.error) }) : t('After this change the part is no closed solid.')
      say(keepShown ? line : because)
      return { error: because }
    }
    const fit = tu('{before} % → {after} % of the scan within ±{T} mm.', { before: pct(r.before), after: pct(r.after), T: lenAsIs(said.T) })
    const [stl, reference, scan, faces] = await Promise.all([bytes(id, n, 'stl'), r.colours ? bytes(id, n, 'reference') : null, r.colours ? bytes(id, n, 'scan') : null, r.faces ? bytes(id, n, 'faces') : null])
    if (!mine()) return null
    const d = app.viewer()?.showTried(stl, r.colours ? { reference, scan } : null, faces)
    if (d) app.show(d)
    say(`${fit} ${t('Nothing is kept until you update the part.')}`)
    return r
  } catch (err) {
    if (!mine()) return null
    stopped(err.message)
    return { error: err.message }
  }
}

/** The service's state: the session gone there (another part took the engine) is said, not found at the next change. */
export function liveState(state) {
  if (ready && state.live?.job !== jobId) stopped(t('Another part needed the engine: the live view has ended. Your numbers are still here.'))
}

/** A change being made takes the engine: the live view waits, the switch left on, for the part as changed. */
export function liveEnded() {
  if (!jobId) return
  forget()
  say(null)
}

/** Another version of the part is taken up: the one held open is let go there too, or the next try would be of it. The switch stays as it is. */
export async function liveLetGo() {
  const id = jobId
  if (!id) return
  liveEnded()
  await post(id, { action: 'stop' }).catch(() => {})
}

/** The tree shows a part (or none: another one, or one being built): its session opened where Live is on. */
export function liveShown(id) {
  shown = id
  if (jobId && jobId !== id) end()
  if (!id) return say(null)
  // Live is for the part it was switched on for: another one starts without.
  if (livePart !== id) {
    $('#t-live').checked = false
    app.changed()
    return say(null)
  }
  if ($('#t-live').checked && !jobId) start()
}
