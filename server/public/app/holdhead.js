// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view kept where it stands while a change to the part on screen is
// tried or made (../headroom.js): the lines over it that go leave their room. On
// the workbench only: stacked, the run's steps come over the view, and push it.

import { holdOn } from '../headroom.js'
import { bench } from './bench.js'
import { $ } from './core.js'

let state = {}
const work = $('#d-work')
const topNow = () => work.getBoundingClientRect().top - $('#detail').getBoundingClientRect().top

/** The head of a job drawn by draw(), the view left in its place where the job is a finished part being changed. */
export function keepingRoom(job, draw) {
  const changing = bench() && Boolean(job.result) && ['running', 'queued'].includes(job.status)
  const now = { id: job.id, width: innerWidth, top: topNow() }
  const seen = bench() && Boolean(work.offsetParent)
  $('#d-progress').classList.toggle('over', changing)
  draw()
  state = seen ? holdOn(state, now, changing) : {}
  work.style.marginTop = ''
  const off = state.held ? state.held.top - topNow() : 0
  if (off) work.style.marginTop = `${off}px`
}
