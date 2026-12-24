// SPDX-License-Identifier: AGPL-3.0-only
// The queue strip over the list: shown while something builds, waits, or the queue is held. Building, it
// offers Pause (the part under way finishes first) and a menu to run the queue tonight or at a time; held, Resume;
// set for a time, Start now and the time counted down. The service holds and releases it (server jobs.js setQueue).

import { $, api, desktop, shownJob, state } from './core.js'
import { timeText } from '../format.js'
import { t, tn } from '../i18n.js'
import { write } from '../say.js'
import { ask, fail, menu } from '../ui.js'
import { renderAsks } from './askpaid.js'
import { chosen } from './parts.js'

const Q_ICONS = {
  building: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  paused: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  scheduled: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
}
/** The time the queue was last set to start at, "HH:MM" (for "Run tonight"): 22:00 until one is chosen. */
function queueTime() {
  try {
    return /^\d{2}:\d{2}$/.test(localStorage.getItem('queueAt') ?? '') ? localStorage.getItem('queueAt') : '22:00'
  } catch {
    return '22:00'
  }
}
const clockText = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return timeText(d, { hour: '2-digit', minute: '2-digit' })
}
/** How long until a time: "in 5 h 20 min", "in 12 min", "in under a minute". */
function untilText(iso) {
  const min = Math.ceil((Date.parse(iso) - Date.now()) / 60000)
  if (min <= 1) return t('in under a minute')
  return min < 60 ? t('in {m} min', { m: min }) : t('in {h} h {m} min', { h: Math.floor(min / 60), m: min % 60 })
}
/** How long the strip waits for the next part to be told of, ms. */
const BETWEEN_MS = 1500
/** Parts wait and none is said to be building, as between two of them: since when, and the timer that draws it. */
let between = null
export function renderQueue() {
  const q = state.queue
  const strip = $('#q-strip')
  const running = state.jobs.find((j) => j.status === 'running') ?? null
  // Those that wait for the person's OK are said on their own (askpaid.js): nothing starts them.
  const waiting = (q?.order?.length ?? 0) - (q?.asks?.length ?? 0)
  renderAsks(Boolean(chosen))
  // The next one is told of a moment later: what stands there stays until then, and is changed only if none comes.
  if (!running && waiting && !q.paused && !q.runAt && !chosen) {
    between ??= { since: Date.now(), timer: setTimeout(renderQueue, BETWEEN_MS) }
    if (Date.now() - between.since < BETWEEN_MS - 50) return
  } else {
    clearTimeout(between?.timer)
    between = null
  }
  const kind = !q ? null : q.runAt ? 'scheduled' : q.paused ? 'paused' : running || waiting ? 'building' : null
  strip.hidden = !kind || Boolean(chosen)
  if (strip.hidden) return
  strip.className = `q-strip ${kind}`
  $('#q-icon').innerHTML = Q_ICONS[kind]
  const at = q.runAt ? timeText(q.runAt, { hour: '2-digit', minute: '2-digit' }) : ''
  // The part building is the one shown: its own sentence says so, stage by stage, and the strip's is for the eye.
  $('.q-text').setAttribute('aria-live', running && kind === 'building' && running.id === shownJob()?.id ? 'off' : 'polite')
  if (kind === 'building' && !running) {
    write($('#q-title'), tn(waiting, '{n} part waiting', '{n} parts waiting'))
    write($('#q-sub'), '')
  } else if (kind === 'building') {
    write($('#q-title'), t('Building {name}', { name: running.name }))
    write($('#q-sub'), waiting ? tn(waiting, '{n} more waiting', '{n} more waiting') : t('Nothing else waiting'))
  } else if (kind === 'paused') {
    write($('#q-title'), waiting ? tn(waiting, 'Paused · {n} waiting', 'Paused · {n} waiting') : t('Paused'))
    write($('#q-sub'), running ? t('{name} finishes first; nothing new starts until you resume.', { name: running.name }) : t('Nothing new starts until you resume.'))
  } else {
    write($('#q-title'), waiting ? tn(waiting, '{n} part starts at {time}', '{n} parts start at {time}', { time: at }) : t('The queue starts at {time}', { time: at }))
    // The desktop app keeps the computer awake while parts wait (desktop/runstate.cjs PowerHold).
    write($('#q-sub'), [untilText(q.runAt), running ? t('{name} finishes first', { name: running.name }) : '', waiting && desktop ? t('the computer is kept awake') : ''].filter(Boolean).join(' · '))
  }
  const main = $('#q-main')
  main.textContent = kind === 'building' ? t('Pause') : kind === 'paused' ? t('Resume') : t('Start now')
  main.title = kind === 'building' ? (running ? t('The part being built finishes; nothing new starts until you resume') : '') : ''
  main.dataset.act = kind === 'building' ? 'pause' : 'resume'
  const tonight = queueTime()
  const hour = Number(tonight.slice(0, 2))
  $('#q-tonight').textContent = hour >= 17 || hour < 5 ? t('Run tonight at {time}', { time: clockText(tonight) }) : t('Run at {time}', { time: clockText(tonight) })
  $('#q-tonight').hidden = kind === 'scheduled' && q.runAt && at === clockText(tonight)
  $('#q-at').textContent = kind === 'scheduled' ? t('Change the time…') : t('Start at a time…')
  $('#q-pause').hidden = kind !== 'scheduled'
  $('#q-pause').textContent = t('Hold without a time')
  $('#q-resume').hidden = true
}
/** The queue held, released or set for a time; the strip drawn from the answer. */
function setQueue(body) {
  return api('/api/queue', { method: 'POST', body: JSON.stringify(body) })
    .then((q) => ((state.queue = q), renderQueue()))
    .catch(fail)
}
function holdUntil(hhmm) {
  try {
    localStorage.setItem('queueAt', hhmm)
  } catch {
    /* asked again next time */
  }
  return setQueue({ runAt: hhmm })
}
$('#q-main').onclick = () => setQueue($('#q-main').dataset.act === 'pause' ? { paused: true } : { paused: false })
$('#q-pause').onclick = () => setQueue({ paused: true })
$('#q-tonight').onclick = () => holdUntil(queueTime())
$('#q-at').onclick = async () => {
  const hhmm = await ask(t('Start the queue at (today, or tomorrow if that time has passed):'), { input: queueTime(), inputType: 'time', ok: t('Hold until then') })
  if (hhmm && /^\d{1,2}:\d{2}$/.test(hhmm)) holdUntil(hhmm.padStart(5, '0'))
}
menu($('#q-menu'))
// The countdown and "in N min" kept current.
setInterval(() => {
  if (state?.queue?.runAt && !document.hidden) renderQueue()
}, 30_000)
