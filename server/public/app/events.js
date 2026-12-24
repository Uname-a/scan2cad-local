// SPDX-License-Identifier: AGPL-3.0-only
// Live updates from the service (server-sent events).

import { detail, isStale, selected, shownJob, stale, staleError, state } from './core.js'
import { renderDetailHead, select } from './detail.js'
import { refresh } from './header.js'
import { onLocalProgress } from './localmodels.js'
import { addLogLine } from './log.js'
import { renderJobs } from './parts.js'
import { onPlans } from './plans.js'
import { renderQueue } from './queue.js'
import { onButton, onLive } from './scannerlive.js'
import { loadScans, onFusing, onScanLanded, onScanSeen } from './scanners.js'
import { renderSteps } from './run.js'
import { onStudio, syncStudio } from './studio.js'
import { showEngine } from './updates.js'

// The live connection lost: what came while it was down is read again once it is back (below).
let dropped = false

/**
 * Back after a drop: the state read again, and the part on screen with it, as nothing said while the connection was
 * down comes again; a part that finished in the gap stayed "Building…" until it was clicked (AUDIT-2026-11-30 U11).
 * A part that was or is now under way is loaded again whole (its steps and log); else only its head, so changes under
 * Features not yet made are left as they are.
 */
async function caughtUp() {
  await refresh()
  renderQueue()
  const job = shownJob()
  const now = job && state.jobs.find((j) => j.id === job.id)
  if (!now) return
  const busy = (s) => ['running', 'queued'].includes(s)
  if (busy(job.status) || busy(now.status) || now.status !== job.status) return select(selected)
  detail.job = now
  renderDetailHead()
}

export function connect() {
  const es = new EventSource('/api/events')
  es.onopen = () => {
    if (!dropped) return
    dropped = false
    caughtUp().catch(() => {})
  }
  es.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.type === 'job') {
      const i = state.jobs.findIndex((j) => j.id === msg.job.id)
      if (i >= 0) state.jobs[i] = msg.job
      else state.jobs.unshift(msg.job)
      renderJobs()
      // Only into the detail on screen: a new job is selected before its detail is loaded (submitFiles).
      if (msg.job.id === selected && detail?.job?.id === msg.job.id) {
        const before = detail.job
        detail.job = msg.job
        const wasBusy = ['running', 'queued'].includes(before.status)
        // A run ending, or reaching the stage where its scan can be shown: the whole detail again.
        if ((wasBusy && !['running', 'queued'].includes(msg.job.status)) || (msg.job.status === 'running' && before.stage !== msg.job.stage && msg.job.stage === 'model')) select(selected)
        else if (!wasBusy && msg.job.status === 'running') select(selected)
        else renderDetailHead()
      }
      // Another part starting or ending: whether the one shown can be opened in Studio changes with it.
      syncStudio()
    } else if (msg.type === 'log' && msg.id === selected) {
      if (detail?.job?.id === msg.id) {
        detail.log.push(msg.line)
        renderSteps()
      }
      addLogLine(msg.line)
    } else if (msg.type === 'queue') {
      state.queue = msg.queue
      renderQueue()
      // Not while the next part picked loads: the head would be the part before's again (AUDIT-2026-11-30 U3).
      if (shownJob() && ['queued', 'running'].includes(detail.job.status)) renderDetailHead()
    } else if (['removed', 'placed'].includes(msg.type)) refresh()
    else if (msg.type === 'local-progress') onLocalProgress(msg)
    else if (msg.type === 'engine-log' && /connected|closed|exited/i.test(msg.line)) refresh()
    else if (msg.type === 'studio') onStudio(msg)
    else if (msg.type === 'plans') onPlans(msg)
    else if (msg.type === 'engine-update') showEngine(msg.state)
    else if (msg.type === 'scan-landed') onScanLanded(msg)
    else if (msg.type === 'scan-seen') onScanSeen(msg)
    else if (msg.type === 'scanner-waiting') loadScans()
    else if (msg.type === 'scan-fusing') onFusing(msg)
    else if (msg.type === 'scanner-live') onLive(msg)
    else if (msg.type === 'scanner-button') onButton(msg)
  }
  es.onerror = async () => {
    es.close()
    dropped = true
    if (stale) return
    // Refused for the token (the service started again, R11): said, and no more tries; else try again shortly.
    const r = await fetch('/api/state').catch(() => null)
    if (r?.status === 401 && isStale(401, await r.json().catch(() => null))) return staleError()
    setTimeout(connect, 2000)
  }
}
