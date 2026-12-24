// SPDX-License-Identifier: AGPL-3.0-only
// What the cleanup of a raw capture took before the part was modelled
// (CLEANUP.md K80, server/src/cloud/wholeclean.js): one line on the part, with
// a door to the cleanup to change it, after which the part is built again; and
// where the cleanup is unsure of a place, the banner of the part that waits.

import { $, FINISHED, api, esc, shownJob, state } from './core.js'
import { num } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { fail } from '../ui.js'
import { unsureText } from '../clean/unsure.js'
import { paidWords } from '../whichmodel.js'

/** What each step took, as the line lists it. */
const TOOK = { base: mark('the table'), isolate: mark('what stood apart from the part'), delete: mark('a clamp'), overlap: mark('doubled layers'), markers: mark('marker dots'), strays: mark('stray points') }

/** The line: how much was taken, and what. w: the result's whole (pipeline.js). */
function lineOf(w) {
  const took = [...new Set((w.steps ?? []).filter((s) => s.removed > 0 && TOOK[s.op]).map((s) => t(TOOK[s.op])))]
  const vars = { pct: num(w.points ? Number(((100 * (w.points - w.kept)) / w.points).toFixed(1)) : 0), list: took.join(', ') }
  const said = took.length ? t('Cleaned first: {pct} % of the points taken away ({list}).', vars) : t('Cleaned first: {pct} % of the points taken away.', vars)
  const merged = w.scans > 1 ? ` ${tn(w.scans, '{placed} of {n} scan placed and merged.', '{placed} of {n} scans placed and merged.', { placed: num(w.placed ?? w.scans) })}` : ''
  return `${said}${merged}${w.by === 'person' ? ` ${t('As you changed it.')}` : ''}`
}

/** The line and the banner, for the part shown. */
export function showWhole(job, result) {
  const w = result?.whole ?? null
  const waits = job.status === 'waiting' && job.waitFor === 'cleaned'
  $('#d-unsure').hidden = !waits
  if (waits) {
    const list = (w?.unsure ?? []).map((u) => `<li>${esc(unsureText(u, t))}</li>`).join('')
    $('#d-unsure-say').innerHTML = `<b>${esc(t('Your turn.'))}</b> ${esc(t('The scan was cleaned first, and the app is not sure of what is listed here. Open the cleanup to settle each with a click, and the part is then built. Or go on as it is.'))} ${esc(paidWords(job, state))}${list ? `<ul>${list}</ul>` : ''}`
  }
  $('#d-whole').hidden = !w || !(FINISHED.includes(job.status) || waits)
  if (!$('#d-whole').hidden) $('#d-whole-say').textContent = lineOf(w)
  // Where it waits the banner has the door: one of each on the screen.
  $('#d-whole-open').hidden = waits
}

async function open(e) {
  const job = shownJob()
  if (!job) return
  const b = e.currentTarget
  b.disabled = true
  try {
    const made = await api(`/api/jobs/${job.id}/cleanup`, { method: 'POST' })
    const [{ setMode }, { select }] = await Promise.all([import('./upload.js'), import('./detail.js')])
    setMode('clean')
    select(made.id)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}
$('#d-whole-open').onclick = open
$('#d-unsure-open').onclick = open
