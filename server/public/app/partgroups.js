// SPDX-License-Identifier: AGPL-3.0-only
// Parts in groups, and pinned (STUDIO.md W58): what the list's group heads,
// its pins and its selection do, and the group offered for scans dropped
// together. The rows themselves are listrows.js; parts.js draws them.

import { $, api, esc, state } from './core.js'
import { dateText } from '../format.js'
import { t, tn } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'
import { commonName, groupKey, groupNames } from './listrows.js'

// ---- The groups folded, kept in this window.
const KEY = 'groupsFolded'
function kept() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
export const folded = new Set(kept())
export function foldGroup(name, on) {
  if (on) folded.add(groupKey(name))
  else folded.delete(groupKey(name))
  try {
    localStorage.setItem(KEY, JSON.stringify([...folded]))
  } catch {
    /* for this window only */
  }
}

// ---- Where parts stand, kept with their records (server jobs.js place).
async function place(ids, what) {
  const { jobs } = await api('/api/parts/place', { method: 'POST', body: JSON.stringify({ ids, ...what }) })
  for (const j of jobs) {
    const i = state.jobs.findIndex((x) => x.id === j.id)
    if (i >= 0) state.jobs[i] = j
  }
  document.dispatchEvent(new Event('parts-placed'))
  return jobs
}
/** Parts at the list's top, or back in their place. */
export const pinParts = (ids, pinned) => place(ids, { pinned }).catch(fail)

const groupOf = (id) => state.jobs.find((j) => j.id === id)?.group ?? ''
/** Parts put back in the groups they were in: { id: name }. */
async function putBack(was) {
  const by = new Map()
  for (const [id, name] of was) by.set(name, [...(by.get(name) ?? []), id])
  for (const [name, ids] of by) await place(ids, { group: name })
}
/** Parts in a group, or with '' out of theirs; said, with a way back. */
export async function groupParts(ids, name) {
  const was = ids.map((id) => [id, groupOf(id)])
  try {
    const jobs = await place(ids, { group: name })
    const now = jobs[0]?.group
    const undo = { label: t('Undo'), run: () => putBack(was).catch(fail) }
    if (now) {
      foldGroup(now, false)
      document.dispatchEvent(new Event('parts-placed'))
    }
    notify(now ? tn(jobs.length, '{n} part is in the group “{name}”.', '{n} parts are in the group “{name}”.', { name: now }) : tn(jobs.length, '{n} part is in no group now.', '{n} parts are in no group now.'), { action: undo })
    return true
  } catch (err) {
    fail(err)
    return false
  }
}

/** A group's name asked for, those there are offered as it is typed. Null when cancelled. */
async function askName(text, input, ok) {
  const box = $('#ask-input')
  $('#group-names').innerHTML = groupNames(state.jobs).map((n) => `<option value="${esc(n)}"></option>`).join('')
  box.setAttribute('list', 'group-names')
  try {
    return await ask(text, { input, ok })
  } finally {
    box.removeAttribute('list')
  }
}
/** The parts picked put in a group of the name typed, or taken out of theirs. Resolves true when it was done. */
export async function askGroup(ids) {
  const names = new Set(ids.map(groupOf))
  const text = tn(ids.length, 'The group for this part: a customer or an assembly, say.', 'The group for these {n} parts: a customer or an assembly, say.')
  const name = await askName([...names].some(Boolean) ? `${text} ${t('Left empty, they are in none.')}` : text, names.size === 1 ? [...names][0] : '', t('Put in the group'))
  if (name === null || (!name.trim() && ![...names].some(Boolean))) return false
  return groupParts(ids, name.trim())
}
/** Every part of a group, whatever the search shows. */
const membersOf = (name) => state.jobs.filter((j) => groupKey(j.group) === groupKey(name)).map((j) => j.id)
export async function renameGroup(name) {
  const to = await askName(t('A new name for the group “{name}”', { name }), name, t('Rename'))
  if (!to?.trim() || to.trim() === name) return
  const shut = folded.has(groupKey(name))
  await place(membersOf(name), { group: to.trim() }).catch(fail)
  foldGroup(name, false)
  foldGroup(to, shut)
  document.dispatchEvent(new Event('parts-placed'))
}
export const ungroup = (name) => groupParts(membersOf(name), '')

/** For scans that came in together: a message with a button that puts them in one group, named by what their names share. */
export function offerGroup(jobs, text) {
  const name = commonName(jobs.map((j) => j.name)) || t('Scans of {date}', { date: dateText(new Date().toISOString(), { day: 'numeric', month: 'short' }) })
  notify(text, { ms: 20000, action: { label: t('Put them in a group'), run: () => groupParts(jobs.map((j) => j.id), name) } })
}

// ---- The rows' own pieces.
const ICONS = {
  fold: '<path d="M6 9l6 6 6-6"/>',
  pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6"/>',
  rename: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
  apart: '<path d="M6 6l12 12M18 6L6 18"/>',
}
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`

/** The head over the pinned parts or over a group's: { chosen: the ids picked, or null; selected; still: not to be folded now; redraw }. */
export function headRow(row, { chosen, selected, still, redraw }) {
  const li = document.createElement('li')
  li.className = `ghead ${row.kind}`
  if (row.kind === 'pinned') {
    li.innerHTML = `<span class="gname">${icon('pin')}<span>${esc(t('Pinned'))}</span></span>`
    return li
  }
  li.dataset.group = groupKey(row.name)
  const ids = row.jobs.map((j) => j.id)
  const picked = chosen ? ids.filter((id) => chosen.has(id)).length : 0
  // A part shown from inside a folded group: its head says so.
  const holds = row.folded && ids.includes(selected)
  li.innerHTML = `${chosen ? `<input type="checkbox" class="gpick" ${picked === ids.length ? 'checked' : ''} aria-label="${esc(t('All of the group {name}', { name: row.name }))}">` : ''}<button type="button" class="gfold${holds ? ' holds' : ''}" aria-expanded="${!row.folded}" title="${esc(row.name)}" ${still ? 'disabled' : ''}>${icon('fold')}<span class="gini" aria-hidden="true">${esc(row.name.slice(0, 2))}</span><span class="gname">${esc(row.name)}</span><span class="gn">${ids.length}</span></button>${chosen ? '' : `<button type="button" class="gact" data-do="rename" title="${esc(t('Rename the group'))}" aria-label="${esc(t('Rename the group {name}', { name: row.name }))}">${icon('rename')}</button><button type="button" class="gact" data-do="apart" title="${esc(t('Take the group apart: its parts stay'))}" aria-label="${esc(t('Take the group {name} apart: its parts stay', { name: row.name }))}">${icon('apart')}</button>`}`
  li.querySelector('.gfold').onclick = () => {
    foldGroup(row.name, !row.folded)
    redraw()
  }
  li.querySelector('[data-do="rename"]')?.addEventListener('click', () => renameGroup(row.name))
  li.querySelector('[data-do="apart"]')?.addEventListener('click', () => ungroup(row.name))
  const box = li.querySelector('.gpick')
  if (box) {
    box.indeterminate = picked > 0 && picked < ids.length
    box.onchange = () => {
      for (const id of ids) {
        if (box.checked) chosen.add(id)
        else chosen.delete(id)
      }
      redraw()
    }
  }
  return li
}

/** A part's own pin, beside its button in its row. */
export function pinButton(job) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'pin'
  b.setAttribute('aria-pressed', String(job.pinned))
  b.title = job.pinned ? t('Take it from the top') : t('Keep it at the top')
  b.setAttribute('aria-label', job.pinned ? t('Take {name} from the top', { name: job.name }) : t('Keep {name} at the top', { name: job.name }))
  b.innerHTML = icon('pin')
  b.onclick = () => pinParts([job.id], !job.pinned)
  return b
}
