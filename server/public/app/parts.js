// SPDX-License-Identifier: AGPL-3.0-only
// The list of parts: searched, filtered, sorted and selected; and a narrow
// window's side.

import { $, api, desktop, detail, esc, level, selected, setDetail, setSelected, state } from './core.js'
import { dateText, num } from '../format.js'
import { language, t, tn } from '../i18n.js'
import { lenAsIs, tu } from '../lengths.js'
import { foundBy, foundIn, foundWords } from '../partsearch.js'
import { ask, fail, notify } from '../ui.js'
import { paidModels } from '../whichmodel.js'
import { askRow } from './askpaid.js'
import { select } from './detail.js'
import { refresh } from './header.js'
import { rowsOf } from './listrows.js'
import { askGroup, folded, headRow, pinButton } from './partgroups.js'
import { renderQueue } from './queue.js'
import { uploads } from './upload.js'
import { badgeOf, failureOf, stageWord } from './words.js'

// The jobs list: searched by name, filtered by how each went, put in
// order; each with a small picture of its part; several picked to delete.
const listView = { q: '', filter: '', sort: 'new' }
export let chosen = null // a Set of job ids while picking several, else null
export let searchAsked = false // "/" pressed: the search shown however short the list
export const setSearchAsked = (v) => (searchAsked = v)
/** What built a part, short: the AI model's own name (gpt-6.1-sol, not its provider's), or the built-in route; '' before it ran. */
function madeWith(j) {
  if (j.result?.clean || j.purpose === 'clean') return ''
  if (j.llm?.provider === 'none' || /^profile$/.test(j.result?.route ?? '')) return t('built-in route')
  // Modelled by the person's own AI agent over the app's MCP server (external.js).
  if (j.llm?.provider === 'external') return t('your own AI agent')
  // By the person, in Studio (server byhand.js).
  if (j.llm?.provider === 'hand') return t('by hand')
  const label = Object.keys(j.usage?.byModel ?? {}).pop() ?? (j.llm?.model || '')
  return label.split('·').pop().trim().split('/').pop()
}
/** Stages past the modelling step's start: a part for the person's own agent no longer waits for it there. */
export const AGENT_PAST = new Set(['edit', 'instruction', 'revert', 'add', 'place', 'review', 'export', 'verify', 'report'])
/** Pictures asked for and not there (a part whose view showed nothing): not asked for again. */
const noPicture = new Set()
/** A job's part as a picture, the part alone (server listpicture.js): a CAD part's by its sheet of views, a cleanup's by its points. */
export const thumbOf = (j) => {
  if (!j.result?.clean && !(j.outputs ?? []).some((f) => /_model\.png$/i.test(f))) return null
  const url = `/api/jobs/${j.id}/picture?t=${encodeURIComponent([j.finished, j.pictured].filter(Boolean).join('_'))}`
  return noPicture.has(url) ? null : url
}
/** The list as a grid of pictures, kept in Settings. */
const asPictures = () => state.settings?.ui?.list === 'pictures'
export function listed() {
  const list = state.jobs.filter((j) => foundBy(j, listView.q) && (!listView.filter || badgeOf(j).cls === listView.filter))
  if (listView.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  else if (listView.sort === 'best') list.sort((a, b) => (b.result?.withinT ?? -1) - (a.result?.withinT ?? -1))
  return list
}

/** The list in rows: pinned parts, groups and the others; while it is searched or filtered no group is folded. */
export const rowsNow = () => rowsOf(listed(), { folded, open: Boolean(listView.q.trim() || listView.filter) })
/** The parts to be seen in the list, down it: those the keys go through. */
export const walked = () => rowsNow().flatMap((r) => (r.kind === 'part' ? [r.job.id] : []))

/** Parts drawn at once: the list is made anew on every event, and 2,000 of them take half a second (PLAN BUG-7). */
export const LIST_PAGE = 200
export let listShown = LIST_PAGE
export const setListShown = (v) => (listShown = v)
export function renderJobs() {
  const ul = $('#jobs')
  // The list is made anew: the part the keyboard was on keeps it.
  const at = ul.contains(document.activeElement) ? document.activeElement : null
  const held = at && { id: at.closest('li')?.dataset.id, group: at.closest('li')?.dataset.group, was: ['pick', 'pin', 'gpick', 'gfold', 'gact'].find((c) => at.classList.contains(c)) ?? 'job' }
  ul.innerHTML = ''
  // The tools once the list is long enough to need them, or while they are in use.
  $('#jobs-tools').hidden = state.jobs.length < 5 && !listView.q && !listView.filter && !searchAsked
  $('#j-select').hidden = !state.jobs.length || Boolean(chosen)
  renderQueue()
  ul.classList.toggle('picking', Boolean(chosen))
  ul.classList.toggle('grid', asPictures())
  $('#j-pictures').hidden = !state.jobs.length
  $('#j-pictures').setAttribute('aria-pressed', String(asPictures()))
  const list = listed()
  const rows = rowsNow()
  // The part shown is always among those drawn, however far down the keys took it.
  const down = rows.findIndex((r) => r.job?.id === selected)
  while (down >= listShown) listShown += LIST_PAGE
  let after = false
  for (const row of rows.slice(0, listShown)) {
    if (row.kind !== 'part') {
      ul.append(headRow(row, { chosen, selected, still: Boolean(listView.q.trim() || listView.filter), redraw: renderJobs }))
      after = true
      continue
    }
    const j = row.job
    const li = document.createElement('li')
    li.dataset.id = j.id
    if (row.group) li.classList.add('grouped')
    // The first under no head, after those that are: on a line of its own among pictures.
    else if (after && !j.pinned) {
      li.classList.add('after')
      after = false
    }
    if (j.pinned) li.classList.add('pinned')
    const b = badgeOf(j)
    const up = uploads.get(j.id)
    const sub = j.asks
      ? t('Costs money, waits for your OK: {model}', { model: j.asks.join(' + ') })
      : up
      ? t('Uploading: {pct} %', { pct: Math.floor((100 * up.loaded) / Math.max(1, up.total)) })
      : j.status === 'running'
        ? `${stageWord(j.stage)}${j.usage && level() === 'engineer' ? ` · ${tn(j.usage.turns, '{n} turn', '{n} turns')}` : ''}`
        : j.status === 'waiting'
          ? j.waitFor === 'cleaned'
            ? t('Look at what the cleanup took')
            : t('Check the axes, then build')
          : j.status === 'byhand'
          ? t('Ready to model in Studio')
          : j.status === 'draft' && j.splitInto
          ? tn(j.splitInto.length, '{n} part of it modelled by itself', '{n} parts of it, each modelled by itself')
          : j.status === 'draft' && j.look
          ? t('Look it over, then start')
          : j.result?.clean
            ? tn(j.result.clean.kept, '{n} point now', '{n} points now', { n: j.result.clean.kept.toLocaleString() })
            : j.result
            ? tu('{pct} % within ±{T} mm', { pct: num(j.result.inspect?.withinT ?? j.result.withinT ?? '?'), T: lenAsIs(j.result.T) })
            : j.error
              ? level() === 'engineer'
                ? j.error
                : failureOf(j).title
              : ''
    // When, and with what: three runs of one scan told apart (PLAN UX-4).
    const meta = [j.pinned ? j.group : '', sub, dateText(j.finished ?? j.created, { day: 'numeric', month: 'short' }), madeWith(j)].filter(Boolean).join(' · ')
    const thumb = thumbOf(j)
    // Under its group's name already, that is not said again.
    const where = row.group && foundIn(j, listView.q)?.key === 'group' ? '' : foundWords(j, listView.q)
    const picked = chosen?.has(j.id)
    li.innerHTML = `${chosen ? `<input type="checkbox" class="pick" ${picked ? 'checked' : ''} aria-label="${esc(j.name)}">` : ''}<button type="button" data-cls="${b.cls}" class="job${j.id === selected && !chosen ? ' sel' : ''}${picked ? ' picked' : ''}${thumb ? ' thumbed' : ''}" title="${esc(j.name)}" ${j.id === selected ? 'aria-current="true"' : ''}>${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" loading="lazy" draggable="false">` : `<span class="ini" aria-hidden="true">${esc(j.name.slice(0, 2))}</span>`}<span class="jn">${esc(j.name)}</span>
      <span class="jmeta"><span class="badge ${b.cls}">${esc(b.text)}</span><span class="js">${esc(meta)}</span></span>${where ? `<span class="jfound" title="${esc(where)}">${esc(where)}</span>` : ''}
      ${j.status === 'running' || (j.status === 'queued' && !j.asks) || up ? `<span class="jbar"><i style="width:${up ? Math.floor((100 * up.loaded) / Math.max(1, up.total)) : j.progress || 2}%"></i></span>` : ''}</button>`
    const toggle = () => {
      if (chosen.has(j.id)) chosen.delete(j.id)
      else chosen.add(j.id)
      renderJobs()
    }
    li.querySelector('.thumb')?.addEventListener('error', () => {
      noPicture.add(thumb)
      renderJobs()
    })
    li.querySelector('.job').onclick = () => (chosen ? toggle() : select(j.id))
    if (chosen) li.querySelector('.pick').onchange = toggle
    if (!chosen) li.append(pinButton(j), ...[askRow(j)].filter(Boolean))
    ul.appendChild(li)
  }
  if (rows.length > listShown) {
    const li = document.createElement('li')
    const more = document.createElement('button')
    more.type = 'button'
    more.className = 'link'
    more.textContent = t('Show more ({n})', { n: rows.slice(listShown).filter((r) => r.kind === 'part').length.toLocaleString(language()) })
    more.onclick = () => {
      listShown += LIST_PAGE
      renderJobs()
      ul.children[listShown - LIST_PAGE]?.querySelector('.job')?.focus({ preventScroll: true })
    }
    li.appendChild(more)
    ul.appendChild(li)
  }
  if (held) {
    const li = [...ul.children].find((x) => (held.group ? x.dataset.group === held.group : x.dataset.id === held.id))
    ;(li?.querySelector(`.${held.was}`) ?? ul.querySelector('.job.sel'))?.focus({ preventScroll: true })
  }
  $('#jobs-none').hidden = list.length > 0 || !state.jobs.length
  $('#side-count').textContent = state.jobs.length ? String(state.jobs.length) : ''
  if (chosen) {
    $('#j-sel-n').textContent = tn(chosen.size, '{n} picked', '{n} picked')
    for (const id of ['steps', 'again', 'csv', 'group', 'delete']) $(`#j-sel-${id}`).disabled = !chosen.size
  }
  $('#jobs-sel').hidden = !chosen
}
$('#j-search').addEventListener('input', (e) => {
  listView.q = e.target.value
  renderJobs()
})
$('#j-filter').onchange = (e) => {
  listView.filter = e.target.value
  renderJobs()
}
$('#j-sort').onchange = (e) => {
  listView.sort = e.target.value
  renderJobs()
}
$('#j-pictures').onclick = async () => {
  const list = asPictures() ? 'rows' : 'pictures'
  state.settings.ui = { ...state.settings.ui, list }
  renderJobs()
  await api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { list } }) }).catch(fail)
}
$('#j-select').onclick = () => {
  chosen = new Set()
  renderJobs()
}
$('#j-sel-done').onclick = () => {
  chosen = null
  renderJobs()
}
$('#j-sel-all').onclick = () => {
  chosen = new Set(listed().map((j) => j.id))
  renderJobs()
}
$('#j-sel-group').onclick = async () => {
  if (!(await askGroup([...(chosen ?? [])]))) return
  chosen = null
  renderJobs()
}
document.addEventListener('parts-placed', renderJobs)
$('#j-sel-delete').onclick = async () => {
  const ids = [...(chosen ?? [])]
  if (!ids.length) return
  if (!(await ask(tn(ids.length, 'Delete {n} part? It is kept in the trash for a week.', 'Delete {n} parts? They are kept in the trash for a week.'), { ok: t('Delete'), danger: true }))) return
  const done = []
  let refused = 0
  for (const id of ids) {
    try {
      await api(`/api/jobs/${id}`, { method: 'DELETE' })
      done.push(id)
    } catch {
      refused++
    }
  }
  chosen = null
  if (done.includes(selected)) clearDetail()
  await refresh()
  notify(
    refused ? `${tn(done.length, 'Deleted {n} part.', 'Deleted {n} parts.')} ${tn(refused, '{n} is running: cancel it first.', '{n} are running: cancel them first.')}` : tn(done.length, 'Deleted {n} part.', 'Deleted {n} parts.'),
    { action: done.length ? { label: t('Undo'), run: () => restoreJobs(done) } : null },
  )
}

/** A file the service makes, saved as a download is. */
async function saveMade(url, ids, name) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })
  if (r.status === 404) throw new Error(t('None of these parts has a STEP.'))
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? t('It could not be saved.'))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await r.blob())
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return r
}
// The cleanups picked go in a table of their own: they have no fit, and the parts no points (CLEANUP.md K93).
$('#j-sel-csv').onclick = async () => {
  const ids = [...(chosen ?? [])]
  const cleanups = ids.filter((id) => state.jobs.find((j) => j.id === id)?.purpose === 'clean')
  const parts = ids.filter((id) => !cleanups.includes(id))
  try {
    if (parts.length) await saveMade('/api/parts/csv', parts, 'Scan2CAD-parts.csv')
    if (cleanups.length) await saveMade('/api/parts/cleanups', cleanups, 'Scan2CAD-cleanups.csv')
  } catch (err) {
    fail(err)
  }
}
$('#j-sel-steps').onclick = async () => {
  const ids = [...(chosen ?? [])]
  try {
    if (desktop && window.scan2cad.saveSteps) {
      const r = await window.scan2cad.saveSteps(ids)
      if (!r) return
      if (r.error) throw new Error(r.error)
      const none = r.without.length ? ` ${tn(r.without.length, '{n} has no STEP.', '{n} have no STEP.')}` : ''
      notify(`${tn(r.saved.length, 'Saved {n} STEP in {folder}.', 'Saved {n} STEPs in {folder}.', { folder: r.folder })}${none}`)
    } else {
      const r = await saveMade('/api/parts/steps', ids, 'Scan2CAD-steps.zip')
      const without = Number(r.headers.get('X-Parts-Without')) || 0
      if (without) notify(tn(without, '{n} has no STEP.', '{n} have no STEP.'))
    }
  } catch (err) {
    fail(err)
  }
}
$('#j-sel-again').onclick = async () => {
  const ids = [...(chosen ?? [])].filter((id) => !['running', 'queued'].includes(state.jobs.find((j) => j.id === id)?.status))
  if (!ids.length) return notify(t('These are building already.'))
  const paid = ids.map((id) => paidModels(state.jobs.find((j) => j.id === id), state)).filter((m) => m.length)
  const model = [...new Set(paid.flat())].join(' + ')
  const asked = tn(ids.length, 'Build {n} part again, with the settings as they are now? It is kept as a version first.', 'Build {n} parts again, with the settings as they are now? They are kept as versions first.')
  if (!(await ask([asked, paid.length ? ids.length === 1 ? t('This uses {model}, which costs money.', { model }) : tn(paid.length, '{n} of them uses {model}, which costs money.', '{n} of them use {model}, which costs money.', { model }) : ''].filter(Boolean).join(' '), { ok: t('Build again') }))) return
  let started = 0
  let why = null
  for (const id of ids) {
    try {
      await api(`/api/jobs/${id}/start`, { method: 'POST' })
      started++
    } catch (err) {
      why = err
    }
  }
  chosen = null
  await refresh()
  if (detail && ids.includes(detail.job.id)) select(detail.job.id)
  const failed = ids.length - started
  notify(`${tn(started, '{n} part is in line to be built.', '{n} parts are in line to be built.')}${failed ? ` ${tn(failed, '{n} could not be started: {why}', '{n} could not be started: {why}', { why: why?.message ?? '' })}` : ''}`)
}

/** Deleted jobs brought back from the trash; the first one shown. */
export async function restoreJobs(ids) {
  for (const id of ids) await api(`/api/jobs/${id}/restore`, { method: 'POST' }).catch(fail)
  await refresh()
  if (ids[0]) select(ids[0])
}
export function clearDetail() {
  setSelected(null)
  setDetail(null)
  $('#detail').hidden = true
  $('#empty').hidden = false
}

// A narrow window's side (PLAN UX-1): one row, New scan and Parts; Parts opens the rest over the page, and
// picking a part, Esc or a click beside it closes it again.
export const sideOpen = () => document.body.classList.contains('side-open')
export function setSideOpen(open) {
  document.body.classList.toggle('side-open', open)
  $('#side-toggle').setAttribute('aria-expanded', String(open))
  $('#side-shade').hidden = !open
  if (open) ($('#jobs .job.sel') ?? $('#jobs .job'))?.focus({ preventScroll: true })
}
$('#side-toggle').onclick = () => setSideOpen(!sideOpen())
$('#side-shade').onclick = () => setSideOpen(false)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !sideOpen()) return
  setSideOpen(false)
  $('#side-toggle').focus()
})
$('#j-search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !listView.q) {
    searchAsked = false
    renderJobs()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    $('#jobs .job')?.focus()
  }
})
