// SPDX-License-Identifier: AGPL-3.0-only
// A part nobody pressed a button for waits for the person's OK before an AI
// model that costs money builds it (server jobs.js #lookOver, STUDIO.md W77):
// said on its row and in its own pane, each with a button to build with that
// model and one to use the built-in route; over the list, one press for all.

import { $, api, state } from './core.js'
import { t, tn } from '../i18n.js'
import { write } from '../say.js'
import { fail } from '../ui.js'
import { refresh } from './header.js'

/** The parts that wait for an OK, in the order they would be built. */
const waiting = () => (state.queue?.order ?? []).map((id) => state.jobs.find((j) => j.id === id)).filter((j) => j?.asks)
/** A change in words waits, not a run: only an AI model can make it. */
const inWords = (job) => job.stage === 'instruction'
const named = (job) => job.asks.join(' + ')

/** What the parts are to be let go with: the models named on the page (models), or the built-in route for none. */
async function allow(jobs, { builtin = false } = {}) {
  const models = [...new Set(jobs.flatMap((j) => j.asks))]
  try {
    await api('/api/queue/allow', { method: 'POST', body: JSON.stringify({ ids: jobs.map((j) => j.id), ...(builtin ? { route: 'builtin' } : { models }) }) })
  } catch (err) {
    fail(err)
  }
  // Refused, the page may name a model that is no longer the one: read again.
  await refresh().catch(() => {})
}

/** The two buttons of one part: with the model named, or the built-in route where it can do it. */
function buttons(job, small = '') {
  const make = (cls, text, builtin) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: `${small} ${cls}`.trim(), textContent: text })
    b.onclick = async () => {
      b.disabled = true
      await allow([job], { builtin })
      b.disabled = false
    }
    return b
  }
  // On a row plain, as each one has them: the colour is kept for the part's own pane and the one press for all.
  const go = make(small ? '' : 'primary', inWords(job) ? t('Make the change with {model}', { model: named(job) }) : t('Build with {model}', { model: named(job) }), false)
  go.dataset.allow = 'model'
  if (inWords(job)) return [go]
  const free = make('', t('Use the built-in route'), true)
  free.dataset.allow = 'builtin'
  free.title = t('No AI model and nothing to pay: extruded and turned shapes, their rounds and holes.')
  return [go, free]
}

/** The buttons under a part's row in the list, or null where it does not wait. */
export function askRow(job) {
  if (!job.asks) return null
  const box = Object.assign(document.createElement('div'), { className: 'jask' })
  box.append(...buttons(job, 'small'))
  return box
}

/** The banner in the part's own pane. */
export function showAsk(job) {
  const box = $('#d-ask')
  box.hidden = !job.asks
  const say = !job.asks ? '' : `${inWords(job) ? t('This change waits for your OK: it would use {model}, which costs money.', { model: named(job) }) : t('This part waits for your OK: it would use {model}, which costs money.', { model: named(job) })} ${t('Nobody chose that model for it here: it came in by itself, was kept from before the app was started again, or the model was changed since. The other parts go on.')}`
  write($('#d-ask-say'), say)
  // Drawn on every live update: the buttons stay the same ones, and keep the keyboard, while nothing changed.
  if (box.dataset.for === `${job.id} ${job.asks}`) return
  box.dataset.for = `${job.id} ${job.asks}`
  $('#d-ask-acts').replaceChildren(...(job.asks ? buttons(job) : []))
}

/** Over the list, where several wait: one press for them all. */
export function renderAsks(hidden) {
  const jobs = waiting()
  const box = $('#q-asks')
  box.hidden = hidden || jobs.length < 2
  if (box.hidden) return
  const model = [...new Set(jobs.flatMap((j) => j.asks))].join(' + ')
  write($('#q-asks-say'), tn(jobs.length, '{n} part waits for your OK: it would use {model}, which costs money.', '{n} parts wait for your OK: they would use {model}, which costs money.', { model }))
  $('#q-asks-all').textContent = tn(jobs.length, 'Build all {n} with it', 'Build all {n} with it')
  const runs = jobs.filter((j) => !inWords(j))
  $('#q-asks-free').hidden = !runs.length
}
$('#q-asks-all').onclick = () => allow(waiting())
$('#q-asks-free').onclick = () => allow(waiting().filter((j) => !inWords(j)), { builtin: true })
