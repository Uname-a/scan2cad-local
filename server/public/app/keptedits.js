// SPDX-License-Identifier: AGPL-3.0-only
// The edits not yet sent kept beside the part (Engineer, STUDIO.md W54): what
// is changed under Features, and the sketch open in the editor with its
// steps, written a moment after each change (server unsent.js), so a reload,
// a window closed or a crash loses none of it. When the part is shown again a
// line under Features says what is kept, to take up or let go; in the sketch
// editor too, opened on a sketch that has steps kept.
//
// Each showing of the part writes a slot of its own: what was kept before
// stays as it is until it is answered, whatever is changed meanwhile, here or
// in another window.

import { letGoWords } from '../beforeit.js'
import { dateTimeText } from '../format.js'
import { t, tn } from '../i18n.js'
import { liveOpen } from '../live.js'
import { dropSketch, openSketch, sketchNow } from '../sketcher.js'
import { ask } from '../ui.js'
import { changesIn, fieldKey, holdsSketch, takenUp, toKeep } from '../unsent.js'
import { $, api, detail, level } from './core.js'
import { noteEdits, now, put } from './featureundo.js'
import { headGone, sayRefused } from './refusals.js'
import { drawNew, heldByStudio, newSketches, sketchEdits, tree, treeEdits } from './tree.js'

/** How long after a change it is written, ms. */
const SETTLE_MS = 400

/** The part shown: { key: the tree's, job, finished, slot, kept: what is offered, newest first, last: as written, note } or null. */
let part = null
/** A writing waiting for its moment, and the ones under way, one after another. */
let pending = null
let timer = null
let writing = Promise.resolve()

const url = (job) => `/api/jobs/${job}/unsent`

/** What is unsent as it stands now, as it is kept; null for nothing. */
function unsent() {
  const rows = tree.data.tree.features
  const names = Object.fromEntries(rows.map((f) => [f.id, f.name]))
  for (const p of tree.data.tree.parameters) names[fieldKey({ type: 'parameter', id: p.id })] = p.name
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) names[fieldKey(i.dataset)] ??= i.getAttribute('aria-label')
  const on = sketchNow()
  const open = on && (on.changed || on.about?.plane.scan) ? { sketch: on.sketch, about: on.about, ops: on.ops } : null
  return toKeep({ ...now(), names, editor: open, live: $('#t-live').checked })
}

/** Something under Features or in the sketch editor may have changed: kept, a moment after the last change. */
export function keepEdits() {
  if (!part || part.key !== tree?.key) return
  showKept()
  if (tree.busy) return
  const state = unsent()
  const text = JSON.stringify(state)
  if (text === part.last) return
  part.last = text
  part.note = null
  write(state)
  showKept()
}

function write(state, instead = null) {
  clearTimeout(timer)
  pending = { of: part, body: { slot: part.slot, finished: part.finished, state, instead } }
  timer = setTimeout(flush, SETTLE_MS)
}

/** What waits written now. */
function flush({ keepalive = false } = {}) {
  clearTimeout(timer)
  const w = pending
  pending = null
  if (!w) return writing
  const send = async () => {
    try {
      const body = JSON.stringify(w.body)
      // The browser lets a page that is closing send no more than 64 kB.
      await api(url(w.of.job), { method: 'PUT', body, keepalive: keepalive && body.length < 60000 })
      w.of.trouble = null
    } catch (err) {
      // The part made anew meanwhile: these are sent, or no edits of it any more.
      if (err.code === 'changed') return
      w.of.trouble = err.message
      w.of.last = undefined
    }
    if (part === w.of) showKept()
  }
  // The page is closing: nothing waits any more.
  return (writing = keepalive ? send() : writing.then(send))
}
addEventListener('pagehide', () => flush({ keepalive: true }))

/** The part's tree is shown: what is kept of it offered, and what is changed from now on kept. */
export async function offerKept() {
  const { key, jobId } = tree
  part = null
  showKept()
  await flush()
  let r
  try {
    r = await api(url(jobId))
  } catch {
    return
  }
  if (tree?.key !== key || !r.finished) return
  part = { key, job: jobId, finished: r.finished, slot: crypto.randomUUID(), kept: r.kept, last: 'null', note: null, trouble: null }
  keepEdits()
  // The last change could not be made, and is among these: why, too.
  if (r.kept.length && detail?.job?.id === jobId) sayRefused(detail.job)
}

/** Whether what is changed on the part shown is kept beside it, or is a moment from it. */
export const editsKept = () => Boolean(part && part.key === tree?.key && !part.trouble)

/** What is kept, in words. */
function wordsOf({ at, state }, more) {
  const when = dateTimeText(at, { dateStyle: 'medium', timeStyle: 'short' })
  const n = changesIn(state)
  const said = n ? [tn(n, '{n} change not sent yet is kept from {when}.', '{n} changes not sent yet are kept from {when}.', { when })] : []
  if (state.editor) {
    const name = state.editor.about?.words ?? tree.data?.tree.features.find((f) => f.id === state.editor.sketch)?.name ?? '?'
    const steps = state.editor.ops.length
    said.push(n ? tn(steps, 'The sketch “{name}” was open, with {n} step.', 'The sketch “{name}” was open, with {n} steps.', { name }) : tn(steps, 'The sketch “{name}” was open, with {n} step not sent yet, kept from {when}.', 'The sketch “{name}” was open, with {n} steps not sent yet, kept from {when}.', { name, when }))
  }
  if (more) said.push(tn(more, '{n} more like this comes after it.', '{n} more like this come after it.'))
  return said.join(' ')
}

/** The line, under Features; over the editor's foot while a sketch with steps kept is open and not changed yet. */
function showKept() {
  const box = $('#t-kept')
  const first = part?.key === tree?.key ? part?.kept[0] : null
  const on = sketchNow()
  const inEditor = Boolean(first && on && !on.changed && !on.about && holdsSketch(first.state, on.sketch))
  if (inEditor !== Boolean(box.closest('#sk-dlg'))) {
    if (inEditor) $('#sk-dlg .sk-foot').before(box)
    else $('#t-live-box').after(box)
  }
  const text = [part?.note, first && wordsOf(first, part.kept.length - 1), part?.trouble && t('What you change now could not be kept: {why}', { why: part.trouble })].filter(Boolean).join(' ')
  box.hidden = !text
  if ($('#t-kept-text').textContent !== text) $('#t-kept-text').textContent = text
  $('#t-kept-take').hidden = $('#t-kept-leave').hidden = !first
  $('#t-kept-take').disabled = $('#t-kept-leave').disabled = Boolean(tree?.busy)
}

$('#t-kept-take').onclick = () => {
  if (!part?.kept.length || !tree?.data || tree.busy) return
  // With a sketch under work, they wait for the editor to open.
  if (part.kept[0].state.editor && heldByStudio()) return
  // Offered in the editor: opened again with the steps.
  if (sketchNow()) dropSketch()
  const { slot, state } = part.kept.shift()
  const { state: to, editor, left } = takenUp(state, now(), tree.data.tree)
  put(to)
  noteEdits()
  if (editor) reopen(editor)
  // Kept as this showing's from here on, the old slot gone with the same writing.
  const mine = unsent()
  part.last = JSON.stringify(mine)
  write(mine, slot)
  flush()
  part.note = left.length ? t('The part no longer has these, so what was changed of them is left out: {names}.', { names: left.join(', ') }) : null
  showKept()
  // Tried live, they are again. Where the part cannot be opened now, the line beside the switch says why.
  if (state.live && !editor) liveOpen().catch(() => {})
}

/** The editor as it stood: its steps are played again as the ones it had when a step was given up are (sketcher.js). */
function reopen({ sketch, about, ops }) {
  if (about) return drawNew({ ...about, ops }, { had: newSketches.find((n) => n.id === about.id)?.ops ?? [] })
  const f = tree.data.tree.features.find((x) => x.id === sketch)
  return openSketch({ job: tree.jobId, sketch, name: f.name, T: detail?.result?.tolerance?.T ?? 0.1, ops, had: sketchEdits.get(sketch) ?? [] })
}

$('#t-kept-leave').onclick = () => {
  if (!part?.kept.length) return
  $('#t-error').hidden = true
  headGone()
  const { slot } = part.kept.shift()
  write(unsent(), slot)
  flush()
  showKept()
}

/** Before the part is built anew, which has no place for what is changed under Features or kept: the words that say so, or ''. */
export const goesWithIt = (job) => (tree?.jobId === job.id && tree.data ? letGoWords({ edits: treeEdits().length, kept: part?.key === tree.key ? part.kept.length : 0 }) : '')

/** Before the part is changed: what is offered and not answered goes with the change, so it is asked. */
export async function mayLetGo() {
  if (level() !== 'engineer' || !part?.kept.length || part.key !== tree?.key) return true
  return ask(t('The changes kept from {when} are not taken up. Updating the part lets them go.', { when: dateTimeText(part.kept[0].at, { dateStyle: 'medium', timeStyle: 'short' }) }), { ok: t('Update the part'), cancel: t('Cancel') })
}
