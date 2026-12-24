// SPDX-License-Identifier: AGPL-3.0-only
// The cleanup's list of scans (CLEANUP.md K82): each shown or not, locked,
// named, taken out; and one added, by its button or dropped on the cleanup.
// The service reads it, tidies it as the others were, places it on them and
// says where it is not sure (cloud/placescans.js); a drop anywhere else on the
// window begins something new, as ever (app/upload.js).

import { $, api, esc } from '../app/core.js'
import { droppedFiles, isMarkerList, sendScan } from '../app/upload.js'
import { cameBack } from '../dragout.js'
import { t, tn } from '../i18n.js'
import { popMenu } from '../popmenu.js'
import { ask, fail, notify } from '../ui.js'

/** What the workspace lends (initScansList). */
let work = null

const IS_SCAN = /\.(stl|ply|obj|3mf|asc|xyz|txt|csv|pts|pcd|ptx|las|laz|e57|gltf|glb|fbx)$/i
const GOES_ALONG = /\.(mtl|png|jpe?g|bmp|webp|bin|mkf|p3)$/i

/** The list drawn. colour(k): a scan's, as CSS has it (r,g,b). */
export function scanRows(scans, { colour, count }) {
  const several = scans.length > 1
  return scans
    .map((s) => {
      const lock = several ? ` <label class="small check" title="${esc(t('A locked scan stays where it is when aligning'))}"><input type="checkbox" data-lock="${s.k}" ${s.locked ? 'checked' : ''}> ${esc(t('locked'))}</label>` : ''
      const place = several
        ? `<span class="eng clean-scan-acts"><button type="button" class="icon" data-move="${s.k}" title="${esc(t('Move or turn this scan by hand'))}">✥</button><button type="button" class="icon" data-copy="${s.k}" title="${esc(t('Copy where it stands'))}">⧉</button><button type="button" class="icon" data-paste="${s.k}" title="${esc(t('Paste where it stands'))}">⎘</button></span>`
        : ''
      const own = `<span class="clean-scan-own"><button type="button" class="icon" data-rename="${s.k}" title="${esc(t('Rename this scan'))}" aria-label="${esc(`${t('Rename this scan')}: ${s.name}`)}">✎</button>${several ? `<button type="button" class="icon" data-take-out="${s.k}" title="${esc(t('Take this scan out of the cleanup'))}" aria-label="${esc(`${t('Take this scan out of the cleanup')}: ${s.name}`)}">×</button>` : ''}</span>`
      return `<li><label title="${esc(s.file && s.file !== s.name ? s.file : s.name)}"><input type="checkbox" data-scan="${s.k}" ${s.visible !== false ? 'checked' : ''}> <i class="swatch" style="background:rgb(${colour(s.k)})"></i> ${esc(s.name)}</label> <span class="dim small">${esc(tn(s.count, '{n} point', '{n} points', { n: count(s.count) }))}${s.colors ? '' : ` · ${esc(t('no colour'))}`}</span>${lock}${place}${own}</li>`
    })
    .join('')
}

/** A name no file of the cleanup has: the file's own, or with a number. */
export function freeName(name, taken) {
  const has = new Set(taken.map((n) => n.toLowerCase()))
  const [, stem, ext] = /^(.*?)(\.[^.]*)?$/s.exec(name)
  let out = name
  for (let n = 2; has.has(out.toLowerCase()); n++) out = `${stem} (${n})${ext ?? ''}`
  return out
}

/** Files joined to the cleanup shown: its scans, with the pictures and marker lists that go with them. */
export async function addScans(files) {
  const job = work.job()
  const view = work.view()
  if (!job || !view?.ready) return fail(new Error(t('Its scans are still being read: add another once they are.')))
  const scans = files.filter((f) => IS_SCAN.test(f.name) && !isMarkerList(f))
  const along = files.filter((f) => !scans.includes(f) && (GOES_ALONG.test(f.name) || isMarkerList(f)))
  if (!scans.length) return fail(new Error(files.some((f) => /\.(step|stp)$/i.test(f.name)) ? t('A STEP is not a scan: a cleanup takes point clouds and meshes.') : t('No scan among these files. Drop an STL, PLY, OBJ or 3MF.')))
  const gone = work.leaving()
  // The very file there already: said, or had back where it was taken out.
  const there = (f) => view.files?.find((x) => x.name === f.name && x.size === f.size)
  const back = scans.map(there).filter((x) => x?.out)
  const fresh = scans.filter((f) => !there(f))
  if (!fresh.length && !back.length) return notify(t('{name} is in this cleanup already.', { name: scans[0].name }))
  try {
    for (const { k } of back) await work.changed(work.post('scans', { back: k }))
    if (!fresh.length) return
    const taken = (view.files ?? []).map((x) => x.name)
    for (const f of [...along, ...fresh]) {
      const name = fresh.includes(f) ? freeName(f.name, taken) : f.name
      taken.push(name)
      await sendScan(job.id, name === f.name ? f : new File([f], name), 'files')
    }
  } catch (err) {
    return fail(err)
  }
  if (gone()) return
  work.busy(tn(fresh.length, 'Adding the scan: read, then placed on the others…', 'Adding {n} scans: read, then placed on the others…'))
  let added = null
  try {
    await work.changed(work.post('scans').then((v) => ((added = v.added), v)), { told: true })
  } finally {
    work.busy(null)
  }
  if (gone() || !added) return
  const { placed, left } = added
  if (left.length) notify(tn(left.length, '{name} could not be placed for sure, and is left out: see what it asks beside the view.', '{n} scans could not be placed for sure, and are left out: see what is asked beside the view.', { name: left[0].name }))
  else notify(tn(placed.length, 'Placed on the others, and merged with them.', '{n} scans placed on the others, and merged with them.'))
}

/** Each scan of several as it is saved, or cleaned by itself (CLEANUP.md K88): in the files' stage. */
export function scanFiles(job, scans) {
  $('#cl-scan-files').hidden = scans.length < 2
  $('#cl-scan-files').innerHTML =
    scans.length < 2
      ? ''
      : scans
          .map((s) => `<li><span class="clean-step-words">${esc(s.name)}</span> <a class="btn small" download href="/api/jobs/${job.id}/clean/scans/${s.k}" title="${esc(t('What is left of this scan, as a PLY'))}">${esc(t('Save'))}</a> <button type="button" class="small" data-own="${s.k}" title="${esc(t('A new cleanup of this scan alone, where it lies; this one stays as it is'))}">${esc(t('Clean by itself'))}</button></li>`)
          .join('')
}

/** A name for what is split off next: the cleanup's, with the next number. */
function partName() {
  const base = work.job().name.replace(/\.[^.]+$/, '')
  const has = new Set(work.view().scans.map((s) => s.name))
  for (let n = work.view().scans.length + 1; ; n++) {
    const name = t('{name}, part {n}', { name: base, n })
    if (!has.has(name)) return name
  }
}

/** A cleanup of its own made of a selection, and the way to it. */
async function ownCleanup(selection, name) {
  try {
    const made = await work.post('split', { selection, to: 'cleanup', name })
    notify(t('{name} is a cleanup of its own now, where it lay in this one.', { name: made.name }), { action: { label: t('Open it'), run: () => work.open(made.id) } })
  } catch (err) {
    fail(err)
  }
}

/** lent: { job(), view(), leaving(), changed(promise, opts), post(part, body), busy(text, or null), selected() (the selection there is, once it is worked out, or null), open(id) }. */
export function initScansList(lent) {
  work = lent
  $('#cl-split-off').onclick = async (e) => {
    const b = e.currentTarget
    const selection = await work.selected()
    if (!selection) return
    const name = partName()
    popMenu(b, [
      { label: t('As a scan of this cleanup'), icon: 'scan', run: () => work.changed(work.post('split', { selection, name, note: t('Split off: {name}', { name }) })) },
      { label: t('As a cleanup of its own'), icon: 'plus', run: () => ownCleanup(selection, name) },
    ], { label: t('Split off') })
  }
  $('#cl-scan-files').onclick = (e) => {
    const k = Number(e.target.closest('[data-own]')?.dataset.own ?? NaN)
    if (Number.isInteger(k)) ownCleanup({ kind: 'scan', scan: k }, work.view().scans.find((s) => s.k === k).name.replace(/\.[^.]+$/, ''))
  }
  const url = (k) => `/api/jobs/${work.job().id}/clean/scans/${k}`
  $('#cl-scans').addEventListener('click', async (e) => {
    const b = e.target.closest('button')
    if (b?.dataset.takeOut) return work.changed(api(url(b.dataset.takeOut), { method: 'DELETE' }))
    if (!b?.dataset.rename) return
    const k = Number(b.dataset.rename)
    const s = work.view().scans.find((x) => x.k === k)
    const gone = work.leaving()
    const name = await ask(t('A new name for this scan:'), { input: s.name, ok: t('Rename') })
    if (name === null || gone() || name.trim() === s.name) return
    work.changed(api(url(k), { method: 'PATCH', body: JSON.stringify({ name }) }))
  })
  $('#cl-scan-add').onclick = () => $('#cl-scan-file').click()
  $('#cl-scan-file').onchange = (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    if (files.length) addScans(files)
  }
  // Dropped on the cleanup: its own; the window's handlers (app/upload.js), which begin a new part, are not reached.
  const box = $('#d-clean')
  const over = (on) => box.classList.toggle('over', on)
  box.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    document.body.classList.remove('dragging')
    over(true)
  })
  box.addEventListener('dragleave', (e) => !box.contains(e.relatedTarget) && over(false))
  box.addEventListener('drop', (e) => {
    e.preventDefault()
    e.stopPropagation()
    over(false)
    document.body.classList.remove('dragging')
    droppedFiles(e.dataTransfer)
      .then((files) => (cameBack(files) || !files.length ? undefined : addScans(files)))
      .catch(fail)
  })
}
