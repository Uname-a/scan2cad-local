// SPDX-License-Identifier: AGPL-3.0-only
// A part's versions (ROADMAP C5; server versions.js): the list, newest first,
// with a picture, how each came to be and how well it fits; back to any; any
// two side by side, in pictures and figures.

import { dateTimeText } from './format.js'
import { t, tn } from './i18n.js'
import { lenAsIs, tu } from './lengths.js'
import { liveLetGo } from './live.js'
import { ask, notify, fail } from './ui.js'
import { compareTable } from './choices.js'
import { wentBack } from './app/versionbefore.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
let app = null
let list = null
let picked = []

export function initVersions(given) {
  app = given
  $('#d-versions').onclick = () => open().catch(fail)
  $('#d-forward').onclick = () => app.forward()
  $('#ver-list').onclick = onList
  $('#ver-list').onchange = onPick
  $('#ver-live').onclick = () => openLive().catch(fail)
}

/** The ⋯ menu's item, for a part with a version to go back to. */
export function renderVersions(job) {
  $('#d-versions').hidden = !job.versions || ['running', 'queued'].includes(job.status)
  $('#d-forward').hidden = $('#d-versions').hidden || aheadOf(job.id)?.at !== app.detail()?.result?.finished
  if (!$('#ver-dlg').open) return
  if (job.id !== list?.id) $('#ver-dlg').close()
  // Opened in Studio, or done there, with the list open: its buttons follow.
  else holdBack()
}

/** While the part is open in Studio no version is gone back to: what is done there would be of another part (the service refuses it too). */
function holdBack() {
  const held = app.state().studio?.job === list.id
  for (const b of document.querySelectorAll('#ver-list button[data-back]')) {
    b.disabled = held
    b.title = held ? t('This part is open in Studio: update it or discard its changes there first.') : ''
  }
}

const nameOf = (n) => (n === 'now' ? t('Now') : t('Version {n}', { n }))
/** How a version came to be, in words. */
export function howWords(how) {
  if (how.kind === 'built') return t('as built')
  if (how.kind === 'scan') return t('with the scan {file} added', { file: how.file })
  const what = how.changes.join('; ')
  return how.kind === 'asked' ? `${t('asked “{instruction}”', { instruction: how.instruction })}${what ? `: ${what}` : ''}` : what
}

async function open() {
  const job = app.detail()?.job
  if (!job) return
  const r = await app.api(`/api/jobs/${job.id}/versions`)
  list = { id: job.id, ...r }
  picked = []
  $('#ver-compare').hidden = true
  $('#ver-about').textContent = tn(r.max, 'A version is kept each time the part is changed or built again: the first, and the last ones up to {n}.', 'A version is kept each time the part is changed or built again: the first, and the last ones up to {n}.')
  render()
  if (!$('#ver-dlg').open) $('#ver-dlg').showModal()
}

function render() {
  const rows = [...(list.now ? [{ n: 'now', ...list.now }] : []), ...list.versions]
  $('#ver-list').innerHTML = rows
    .map((v) => {
      const same = v.n !== 'now' && v.finished === list.now?.finished
      const at = `/api/jobs/${list.id}/versions/${v.n}`
      const score = Number.isFinite(v.withinT) ? tu('{pct} % within ±{T} mm', { pct: v.withinT, T: lenAsIs(v.T) }) : ''
      return `<li data-n="${v.n}">
        <img src="${at}/picture?t=${encodeURIComponent(v.finished)}" alt="" loading="lazy">
        <div><b>${esc(nameOf(v.n))}</b>${same ? ` <span class="pill">${esc(t('the same as now'))}</span>` : ''} <time class="dim small">${esc(dateTimeText(v.finished))}</time>
          <div class="small">${esc(howWords(v.how))}</div>
          <div class="dim small">${esc(score)}</div>
          <div class="row small">
            ${v.n === 'now' ? '' : `<button type="button" class="small" data-back="${v.n}">${esc(t('Back to this version'))}</button>`}
            <a class="btn small ghost" href="${at}/step" download>${esc(t('Save STEP'))}</a>
            <label class="row check small"><input type="checkbox" data-pick="${v.n}" ${picked.includes(String(v.n)) ? 'checked' : ''}> <span>${esc(t('Compare'))}</span></label>
          </div>
        </div></li>`
    })
    .join('')
  holdBack()
  for (const img of document.querySelectorAll('#ver-list img')) img.onerror = () => (img.style.visibility = 'hidden')
}

async function onList(e) {
  const n = e.target.closest('button[data-back]')?.dataset.back
  if (!n) return
  if (!(await ask(t('Go back to version {n}? The part as it is now is kept as a version.', { n }), { ok: t('Back to this version') }))) return
  await backTo(list.id, n).catch(fail)
}

/** The versions ahead of a part gone back (app/versionbefore.js wentBack), by the part; kept over a reload of the page. */
let trails = null
function allTrails() {
  try {
    trails ??= JSON.parse(localStorage.getItem('aheadOf')) ?? {}
  } catch {
    trails ??= {}
  }
  return trails
}
export const aheadOf = (id) => allTrails()[id] ?? null
function keepTrail(id, trail) {
  // The last parts gone back only.
  const { [id]: _was, ...others } = allTrails()
  trails = Object.fromEntries([...Object.entries(others), ...(trail ? [[id, trail]] : [])].slice(-20))
  try {
    localStorage.setItem('aheadOf', JSON.stringify(trails))
  } catch {
    /* for this window only */
  }
}

/** To a version of a part, asked already: here, and from Ctrl + Z and Ctrl + Y (app/undo.js). */
export async function backTo(id, n) {
  const all = await app.api(`/api/jobs/${id}/versions`)
  const to = all.versions.find((v) => v.n === Number(n))
  await liveLetGo()
  await app.api(`/api/jobs/${id}/versions/${n}/back`, { method: 'POST' })
  $('#ver-dlg').close()
  keepTrail(id, all.now && to ? wentBack(aheadOf(id), all.now.finished, to.finished) : null)
  notify(t('The part is as it was in version {n}.', { n }), aheadOf(id) ? { action: { label: t('Forward again'), run: () => app.forward() } } : {})
  await app.refresh()
  app.select(id)
}

/** The two picked, the older first. */
const inAge = () => {
  const age = (x) => (x === 'now' ? Infinity : Number(x))
  return [...picked].sort((x, y) => age(x) - age(y))
}

/** The two picked in two live views (app/twoviews.js), its code fetched when first asked for. */
async function openLive() {
  if (picked.length < 2) return
  const sides = inAge().map((n) => ({ job: list.id, n, title: nameOf(n) }))
  const { openTwo } = await import('./app/twoviews.js')
  await openTwo(sides)
}

/** Two picked: side by side. A third picked takes the place of the first. */
async function onPick(e) {
  const n = e.target.dataset.pick
  if (!n) return
  picked = e.target.checked ? [...picked, n].slice(-2) : picked.filter((x) => x !== n)
  for (const box of document.querySelectorAll('#ver-list [data-pick]')) box.checked = picked.includes(box.dataset.pick)
  if (picked.length < 2) return ($('#ver-compare').hidden = true)
  try {
    // The older on the left, now on the right.
    const [a, b] = inAge()
    const c = await app.api(`/api/jobs/${list.id}/versions/compare?a=${a}&b=${b}`)
    const pic = (x) => `<figure><img src="/api/jobs/${list.id}/versions/${x}/picture" alt="${esc(nameOf(x))}"><figcaption class="small">${esc(nameOf(x))}</figcaption></figure>`
    $('#ver-pics').innerHTML = pic(a) + pic(b)
    $('#ver-table').innerHTML = compareTable(c, [nameOf(a), nameOf(b)])
    $('#ver-compare').hidden = false
    $('#ver-compare').scrollIntoView({ block: 'nearest' })
  } catch (err) {
    fail(err)
  }
}
