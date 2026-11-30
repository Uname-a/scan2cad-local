// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Live updates from the service (server-sent events).

import { detail, isStale, selected, shownJob, stale, staleError, state } from './core.js'
import { renderDetailHead, select } from './detail.js'
import { refresh } from './header.js'
import { onLocalProgress } from './localmodels.js'
import { addLogLine } from './log.js'
import { renderJobs } from './parts.js'
import { renderQueue } from './queue.js'
import { renderSteps } from './run.js'
import { showEngine } from './updates.js'

export function connect() {
  const es = new EventSource('/api/events')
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
    } else if (msg.type === 'removed') refresh()
    else if (msg.type === 'local-progress') onLocalProgress(msg)
    else if (msg.type === 'engine-log' && /connected|closed|exited/i.test(msg.line)) refresh()
    else if (msg.type === 'engine-update') showEngine(msg.state)
  }
  es.onerror = async () => {
    es.close()
    if (stale) return
    // Refused for the token (the service started again, R11): said, and no more tries; else try again shortly.
    const r = await fetch('/api/state').catch(() => null)
    if (r?.status === 401 && isStale(401, await r.json().catch(() => null))) return staleError()
    setTimeout(connect, 2000)
  }
}
