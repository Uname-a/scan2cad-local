// SPDX-License-Identifier: AGPL-3.0-only
// A part for the person's own AI agent (server external.js, ROADMAP D10), at
// its head while it waits or is worked on: whose agent is at it and its step,
// how long it is waited for, a button that opens the agent in a terminal
// window with the request in it, the request to copy, and "Go on without it".

import { $, api, detail, esc } from './core.js'
import { AGENT_PAST } from './parts.js'
import { timeText } from '../format.js'
import { t, tn } from '../i18n.js'
import { fail, notify } from '../ui.js'

/** How often the agent's work is asked after while its part is on screen, ms. */
const LOOK_MS = 2000

/** What GET /api/agent last said: { sessions, openers }. */
let seen = { sessions: [], openers: [] }
/** What a person asks their agent for one job; the service's own words for it once it is prepared. */
const requestOf = (job) => seen.sessions.find((a) => a.job === job.id)?.request ?? t('Take up the job waiting in Scan2CAD Local.')
let timer = null

const waits = (job) => job?.llm?.provider === 'external' && ['queued', 'running'].includes(job.status) && !AGENT_PAST.has(job.stage)

/** What the head says of a part's session: who is at it and at what, or how long it is waited for. s: null while its scan is prepared. */
export function agentWords(s, now = Date.now()) {
  if (!s) return { text: t('The scan is being got ready for your AI agent.'), waiting: true }
  const left = s.until ? Math.max(0, Math.ceil((new Date(s.until) - now) / 60000)) : null
  if (!s.calls) return { text: left === null ? t('Ready for your AI agent.') : tn(left, 'Ready for your AI agent. It is waited for {n} more minute, then the part is built without it.', 'Ready for your AI agent. It is waited for {n} more minutes, then the part is built without it.'), waiting: true }
  const vars = { who: s.by ?? t('Your AI agent'), step: s.doing ?? '…', time: timeText(s.lastCall, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }
  const text = tn(s.calls, '{who} is modelling this part: {n} step so far, the last {step} at {time}.', '{who} is modelling this part: {n} steps so far, the last {step} at {time}.', vars)
  // Quiet for a while: until when it is waited for, as before its first call.
  const quiet = now - new Date(s.lastCall) > 60000
  return { text: quiet && left !== null ? `${text} ${tn(left, 'With nothing from it for {n} more minute, the part goes on without it.', 'With nothing from it for {n} more minutes, the part goes on without it.')}` : text, waiting: false, quiet }
}

function draw() {
  const job = detail?.job
  const box = $('#d-agent')
  box.hidden = !waits(job)
  if (box.hidden) return
  const s = seen.sessions.find((a) => a.job === job.id) ?? null
  const w = agentWords(s)
  $('#d-agent-now').textContent = w.text
  $('#d-agent-ask').hidden = !w.waiting
  const acts = [
    ...(w.waiting ? seen.openers.map((a, i) => `<button type="button"${i ? '' : ' class="primary"'} data-open="${esc(a.id)}">${esc(t('Open in {name}', { name: a.name }))}</button>`) : []),
    ...(w.waiting ? [`<button type="button" class="${seen.openers.length ? 'ghost' : 'primary'}" data-agent-copy>${esc(t('Copy the request'))}</button>`] : []),
    ...(s && (w.waiting || w.quiet) ? [`<button type="button" class="ghost" data-agent-leave>${esc(t('Go on without it'))}</button>`] : []),
  ].join('')
  // Drawn again only where it says something else: a button keeps the keyboard's place.
  if ($('#d-agent-acts').dataset.now !== acts) {
    $('#d-agent-acts').dataset.now = acts
    $('#d-agent-acts').innerHTML = acts
  }
}

async function look() {
  seen = await api('/api/agent').catch(() => seen)
  draw()
}

/** The head's box for the part shown; asked after while it waits. */
export function showAgent() {
  draw()
  if ($('#d-agent').hidden) {
    clearInterval(timer)
    timer = null
  } else if (!timer) {
    look()
    timer = setInterval(() => (waits(detail?.job) ? document.hidden || look() : showAgent()), LOOK_MS)
  }
}

$('#d-agent').addEventListener('click', async (e) => {
  const b = e.target.closest('button')
  const job = detail?.job
  if (!b || !job) return
  try {
    if (b.dataset.open) {
      b.disabled = true
      await api(`/api/agents/${b.dataset.open}/open`, { method: 'POST', body: JSON.stringify({ job: job.id }) })
      notify(t('It opens in a window of its own, with the request in it. What it asks you, you answer there.'))
    } else if ('agentCopy' in b.dataset) {
      await navigator.clipboard.writeText(requestOf(job))
      notify(t('Copied: paste it to your agent.'))
    } else if ('agentLeave' in b.dataset) {
      await api(`/api/jobs/${job.id}/agent/leave`, { method: 'POST', body: '{}' })
    }
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
    look()
  }
})
