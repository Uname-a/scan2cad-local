// SPDX-License-Identifier: AGPL-3.0-only
// A run under way: its steps, each ticked when done, with the time it took.

import { $, detail, esc, level, state } from './core.js'
import { num } from '../format.js'
import { t } from '../i18n.js'
import { verdictOf } from './detail.js'
import { heardOf, howLongFor, usualWords } from './howlong.js'
import { fmtDur, stageWord, statusWord } from './words.js'

const RUN_ORDER = ['ingest', 'cleanfirst', 'merge', 'open', 'wrap', 'inspect', 'repair', 'align', 'model', 'review', 'export', 'verify', 'report']
/** A part modelled by hand (server byhand.js) runs twice: until it is the person's turn, and from what they made in Studio to its report. */
const HAND_FIRST = ['ingest', 'cleanfirst', 'merge', 'open', 'wrap', 'inspect', 'repair', 'align', 'byhand']
const HAND_THEN = ['engine', 'review', 'export', 'verify', 'report']
/** A cleanup's run (cloud/cleanjobs.js, meshing.js): its stages, those it reaches shown. */
const CLEAN_ORDER = ['clean', 'scans', 'steps', 'mesh', 'mend', 'meshread']
export const EDIT_STAGES = ['edit', 'instruction', 'revert', 'add']
export const stageOf = (l) => (l.kind === 'stage' ? (l.msg.match(/^▸\s*(\w+)/)?.[1] ?? null) : null)
/** The stage lines of the current run: from the last start of a run on. */
function currentRun(log) {
  const stages = []
  for (const l of log) {
    const s = stageOf(l)
    if (!s) continue
    if (s === 'ingest' || s === 'clean' || EDIT_STAGES.includes(s)) stages.length = 0
    stages.push({ stage: s === 'engine' ? 'ingest' : s, at: new Date(l.t).getTime() })
  }
  // One entry per stage: the first time it was reached.
  return stages.filter((x, i) => stages.findIndex((y) => y.stage === x.stage) === i)
}
/** The stage lines of a hand-made part's second run: from its last start of the engine on, not from the scan's reading, hours before. */
function secondRun(log) {
  const from = log.findLastIndex((l) => stageOf(l) === 'engine')
  const stages = from < 0 ? [] : log.slice(from).map((l) => ({ stage: stageOf(l), at: new Date(l.t).getTime() })).filter((x) => HAND_THEN.includes(x.stage))
  return stages.filter((x, i) => stages.findIndex((y) => y.stage === x.stage) === i)
}
const wordFor = (s) => (s === 'byhand' ? statusWord(s) : stageWord(s))
let stageSeen = ''
export function renderSteps() {
  const box = $('#d-steps')
  const job = detail?.job
  const busy = job && (job.status === 'running' || job.status === 'queued')
  box.hidden = !busy
  if (!busy) return
  // A part waiting in line has not begun: its log is an earlier run's, not this one's (no steps, no time so far).
  const hand = job.llm?.provider === 'hand' && job.purpose !== 'clean'
  const run = job.status === 'queued' ? [] : hand && job.handed ? secondRun(detail.log ?? []) : currentRun(detail.log ?? [])
  const seen = run.map((x) => x.stage)
  const edit = seen.length && EDIT_STAGES.includes(seen[0])
  const now0 = job.status === 'running' ? job.stage : null
  let order =
    job.purpose === 'clean'
      ? CLEAN_ORDER.filter((s) => seen.includes(s) || s === now0)
      : edit
        ? [seen[0], ...(seen[0] === 'add' ? ['place', 'merge'] : []), 'export', 'verify', 'report']
        : hand && job.handed
          ? HAND_THEN
          : (hand ? HAND_FIRST : RUN_ORDER).filter((s) => !['cleanfirst', 'merge', 'wrap', 'review'].includes(s) || seen.includes(s) || (s === 'cleanfirst' && (job.cleanFirst || state?.settings?.cleaning?.beforeRuns)) || (s === 'merge' && job.pieces))
  for (const s of seen) if (!order.includes(s)) order = [...order, s]
  const now = job.status !== 'running' ? null : hand && job.handed ? (job.stage === 'model' ? 'engine' : job.stage) : job.stage === 'engine' ? 'ingest' : job.stage
  const at = Object.fromEntries(run.map((x) => [x.stage, x.at]))
  const nowIdx = order.indexOf(now)
  box.innerHTML =
    order
      .map((s, i) => {
        const done = nowIdx > i || (nowIdx < 0 && seen.includes(s) && s !== now)
        const cls = s === now ? 'now' : done ? 'done' : ''
        const next = order.slice(i + 1).map((x) => at[x]).find(Boolean)
        const took = s === now && at[s] ? fmtDur(Date.now() - at[s]) : done && at[s] && next ? fmtDur(next - at[s]) : ''
        return `<li class="${cls}"><span>${esc(wordFor(s))}</span>${took ? `<span class="took">${esc(took)}</span>` : ''}</li>`
      })
      .join('') + (run.length ? `<li class="run-time">${esc(runSoFar(job, run[0].at, usual(job, edit)))}</li>` : `<li class="run-time">${esc([verdictOf(job, detail.result).text, usual(job, edit)].filter(Boolean).join(' · '))}</li>`)
  // Where the list is shorter than its steps (the view's corner), the one under way is brought into sight as it begins.
  const at0 = `${job.id} ${now}`
  if (at0 === stageSeen) return
  stageSeen = at0
  const one = box.querySelector('.now')
  if (one) box.scrollTop = one.offsetTop - box.clientHeight / 2
}
/** What a run like this one usually takes (howlong.js), asked once as it is shown; '' for a change to a part, and until it is known. */
function usual(job, edit = false) {
  if (edit || job.purpose === 'clean') return ''
  const about = heardOf(job)
  if (about === undefined) howLongFor(job).then((x) => x && detail?.job?.id === job.id && renderSteps()).catch(() => {})
  return about ? usualWords(about) : ''
}
/** A run's time so far, and, live, what the AI model has spent of its limit and (for the engineer) its turns of the budget. */
function runSoFar(job, since, usually) {
  const bits = [t('{time} so far', { time: fmtDur(Date.now() - since) })]
  if (usually) bits.push(usually)
  // This run's own: a change by numbers asks no AI model, and the first build's turns are not its.
  const u = job.runUsage
  const llm = state?.settings?.llm ?? {}
  if (u?.turns && level() === 'engineer') bits.push(t('turn {n} of {max}', { n: u.turns, max: llm.maxSteps ?? '?' }))
  if (u?.costKnown && u.cost > 0) bits.push(llm.maxCostUsd > 0 ? t('${cost} of ${limit} spent', { cost: num(u.cost, 2), limit: num(llm.maxCostUsd, 2) }) : t('${cost} spent', { cost: num(u.cost, 2) }))
  return bits.join(' · ')
}
setInterval(() => {
  if (detail?.job?.status === 'running' && !document.hidden) renderSteps()
}, 1000)
