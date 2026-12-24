// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view kept where it stands, and as tall, while a run goes on under it (../headroom.js, STUDIO.md W47, W73).
// On the workbench the lines over it that go leave their room. Stacked, the lines that were there stay, greyed, the
// run's steps stand in the view's corner (bench.js seatSteps), and a first build has the line of the route that
// makes it where the finished part's comes.

import { holdOn, marginFor } from '../headroom.js'
import { t } from '../i18n.js'
import { modelNext } from '../whichmodel.js'
import { bench, seatSteps } from './bench.js'
import { $, detail, level, state as app } from './core.js'

let state = {}
const work = $('#d-work')
const wrap = $('#d-viewer-wrap')
const bar = $('#d-progress')
const BUSY = ['running', 'queued']
const shown = () => !wrap.hidden && !$('#detail').hidden
const fromTop = (el) => el.getBoundingClientRect().top - $('#detail').getBoundingClientRect().top
/** The view's own box where it is stacked: its tools' row and an open tool's strip are over it too. */
const viewTop = () => fromTop(bench() ? work : $('#d-viewer'))
const place = (job) => ({ id: job.id, built: Boolean(job.result), width: innerWidth, tall: innerHeight, level: `${level()}${bench() ? ' bench' : ''}`, top: viewTop(), height: $('#d-viewer').offsetHeight })

/** The head of a job drawn by draw(), the view left in its place where the job is a finished part being changed or built again. */
export function keepingRoom(job, draw) {
  // Built again, the part has no result of its own till the end: that it was a finished one is known from how it stood.
  const stood = state.held ?? state.idle
  const changing = BUSY.includes(job.status) && Boolean(job.result || (stood?.id === job.id && stood.built))
  // Live, the view may be stuck to the pane's top (style.css .live-on): where it stands then is no place to keep.
  const now = shown() && (bench() || !document.body.classList.contains('live-on')) ? { ...place(job), built: changing || Boolean(job.result) } : null
  const lines = changing && !state.held && !bench() ? standing() : null
  draw()
  if (now) state = holdOn(state, now, changing)
  else if (!changing) state = {}
  if (!state.held) greyed([])
  else if (lines) greyed(lines)
  settleHead()
}

/** The lines over the view that a run takes away, copied as they stand: what to do next, and the built-in route's. */
const standing = () => ['#d-next', '#d-route'].map((s) => $(s)).filter((el) => !el.hidden).map((el) => [el, el.cloneNode(true)])
let kept = []
function greyed(lines) {
  for (const el of kept) el.remove()
  kept = lines.map(([el, copy]) => {
    for (const x of [copy, ...copy.querySelectorAll('[id]')]) x.removeAttribute('id')
    copy.classList.add('d-held')
    copy.inert = true
    el.after(copy)
    return copy
  })
}

/** A first build by the built-in route: its line, as tall as the finished part's with its button (choices.js renderJob). */
let making = null
function sayMaking(on) {
  if (Boolean(making) === on) return
  making?.remove()
  making = null
  if (!on) return
  making = Object.assign(document.createElement('div'), { className: 'banner quiet d-making' })
  const room = Object.assign(document.createElement('button'), { type: 'button', textContent: t('Improve with an AI model') })
  room.inert = true
  making.append(Object.assign(document.createElement('span'), { textContent: t('Being made by the built-in route, with no AI model: extruded and turned shapes, their rounds and holes. An AI model can start from the part it makes and add what it lacks.') }), room)
  $('#d-route').after(making)
}
const builtIn = (job) => !['clean', 'inspect'].includes(job.purpose) && !['hand', 'external'].includes(job.llm?.provider) && !modelNext(job, app)

/** All that stands over the view put so that it does not move: after the head is drawn, and once the view is there or its room changes (view.js fitViewer). */
export function settleHead() {
  const job = detail?.job
  if (!job) return
  const busy = BUSY.includes(job.status)
  // The head is first drawn before the view is there: that it stood still with this part is known only now.
  if (!busy && shown()) state = holdOn(state, place(job), false)
  const stacked = !bench()
  seatSteps()
  const over = busy && (stacked ? shown() : Boolean(job.result || state.held))
  sayMaking(over && stacked && !job.result && !state.held && builtIn(job))
  bar.classList.toggle('over', over)
  const [on, off] = stacked ? [wrap, work] : [work, wrap]
  off.style.marginTop = ''
  const had = parseFloat(on.style.marginTop) || 0
  // The bar over the gap takes a line of the page's grid all the same: given back, and no more than that, so nothing is ever covered.
  const gap = stacked && over ? bar.offsetHeight + (parseFloat(getComputedStyle($('#detail')).rowGap) || 0) : 0
  const m = !shown() ? 0 : marginFor({ held: state.held?.top, top: viewTop() - had, gap, stacked })
  if (m !== had) on.style.marginTop = m ? `${m}px` : ''
}

/** The view's height while its place is held, stacked; null: as tall as the pane leaves it. */
export const heldHeight = () => (state.held && !bench() ? state.held.height : null)
