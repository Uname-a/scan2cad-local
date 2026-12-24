// SPDX-License-Identifier: AGPL-3.0-only
// The lists of steps kept by name (CLEANUP.md K94): in Engineer kept, used, deleted, and one of them put left of the
// line in "Compare" in place of the scan as read; in Simple one button, "Go back to…", where there are any.

import { $, esc } from '../app/core.js'
import { t } from '../i18n.js'
import { popMenu } from '../popmenu.js'

/** What the cleanup lends (initKept), and the lists there are. */
let work = null
let lists = []

/** The kept list "Compare" sets the result against; null for the scan as read. */
export const comparedWith = () => (document.body.dataset.level === 'engineer' && $('#cl-compare-with').value) || null

/** The lists as they are now shown. */
export function showKept(saved) {
  lists = saved
  const names = lists.map((s) => s.name)
  const fill = (el, first = '') => {
    const was = el.value
    el.innerHTML = first + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')
    if (names.includes(was)) el.value = was
    return el.value !== was
  }
  fill($('#cl-lists'))
  for (const id of ['#cl-use-list', '#cl-forget-list']) $(id).disabled = !names.length
  $('#cl-compare-with-row').hidden = !names.length
  $('#cl-goback').hidden = !names.length
  // Gone, or kept again as something else: what was compared with is not that any more.
  const at = lists.find((s) => s.name === shown.name)?.at ?? null
  if (fill($('#cl-compare-with'), `<option value="">${esc(t('the scan as read'))}</option>`) || (shown.name && at !== shown.at)) work.compared()
}

/** The list the view was given last: its name, and when it was kept. */
const shown = { name: null, at: null }
/** Said by the view as it loads what it compares with: the query that asks for it. */
export function comparing() {
  shown.name = comparedWith()
  shown.at = lists.find((s) => s.name === shown.name)?.at ?? null
  return shown.name ? `&list=${encodeURIComponent(shown.name)}` : ''
}

/** Whether what the view was given is not what is to be compared with now. */
export const comparedOther = () => comparedWith() !== shown.name

/** lent: { post(part), remove(part), changed(promise), compared() (what is compared with is another now) }. */
export function initKept(lent) {
  work = lent
  const part = (name) => `lists/${encodeURIComponent(name)}`
  const use = (name) => work.changed(work.post(part(name)))
  $('#cl-use-list').onclick = () => $('#cl-lists').value && use($('#cl-lists').value)
  $('#cl-forget-list').onclick = () => $('#cl-lists').value && work.changed(work.remove(part($('#cl-lists').value)))
  $('#cl-goback').onclick = (e) => popMenu(e.currentTarget, lists.map((s) => ({ label: s.name, run: () => use(s.name) })), { label: t('Go back to…') })
  $('#cl-compare-with').onchange = () => work.compared()
}
