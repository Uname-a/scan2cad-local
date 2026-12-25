// SPDX-License-Identifier: AGPL-3.0-only
// Scans dropped or picked: what they are for, their details, the uploads.

import { $, api, detail, esc, isStale, level, selected, staleError, state } from './core.js'
import { nextDetails, resetDetails } from '../choices.js'
import { cameBack, dragOutEnded } from '../dragout.js'
import { mark, t, tn } from '../i18n.js'
import { isPhotoName, mayBeTextured, withScan } from '../photos.js'
import { tu } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { select } from './detail.js'
import { refresh } from './header.js'
import { takeFiles } from './newscan.js'
import { offerGroup } from './partgroups.js'
import { nextPhotos } from './photos.js'
import { clearDetail, renderJobs } from './parts.js'
import { clearPlan, planNow } from './plans.js'

$('#next-broken').onchange = () => ($('#next-clearance-wrap').hidden = $('#next-broken').value !== 'piece')

// Uploads: each scan's progress in its line and over its detail; one
// that breaks off leaves nothing behind (its draft deleted for good).
export const uploads = new Map() // job id → { name, loaded, total }
function upload(jobId, file, onProgress, to = 'files') {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', `/api/jobs/${jobId}/${to}/${encodeURIComponent(file.name)}`)
    x.setRequestHeader('Content-Type', 'application/octet-stream')
    x.upload.onprogress = (e) => onProgress(e.loaded)
    x.onload = () => {
      if (x.status < 300) return resolve(JSON.parse(x.responseText || '{}'))
      let msg = x.statusText
      let body = null
      try {
        body = JSON.parse(x.responseText)
        msg = body.error || msg
      } catch {
        /* not JSON */
      }
      reject(isStale(x.status, body) ? staleError() : new Error(msg))
    }
    x.onerror = () => reject(new Error(t('The upload broke off.')))
    x.send(file)
  })
}
/** A scan sent to be added to a part (addscan.js) or, to 'files', to a cleanup (clean/scanslist.js), its progress over it: { id, file } as the service keeps it. */
export async function sendScan(jobId, file, to = 'scans') {
  uploads.set(jobId, { name: file.name, loaded: 0, total: file.size })
  try {
    showUpload()
    return await upload(jobId, file, (loaded) => {
      uploads.set(jobId, { name: file.name, loaded, total: file.size })
      showUpload()
    }, to)
  } finally {
    uploads.delete(jobId)
    showUpload()
  }
}
let uploadDrawn = 0
export function showUpload() {
  const u = detail && uploads.get(detail.job.id)
  $('#d-upload').hidden = !u
  if (!u) return
  const pct = Math.floor((100 * u.loaded) / Math.max(1, u.total))
  $('#d-upload-text').textContent = t('Uploading {name}: {pct} %', { name: u.name, pct })
  $('#d-upload-bar').style.width = `${pct}%`
}

// A scan dropped before the engine was started: kept, and taken in once it is.
export let heldFiles = null
export const setHeldFiles = (v) => (heldFiles = v)

const nameBase = (n) => n.replace(/\.[^.]+$/, '').toLowerCase()
/** A marker list (CSV, TXT, ASC with "marker" in its name) is not a scan (CLEANUP.md K61). */
export const isMarkerList = (f) => /\.(txt|asc|csv)$/i.test(f.name) && /marker/i.test(f.name)

/**
 * What each file is taken for, as the next scans' purpose has it: scans; cads, the STEP a scan is checked against;
 * lists of named points for that check; sidecars (MTL, textures, a glTF's .bin, marker lists when cleaning); and unused.
 * photos: pictures beside scans that carry no textures, for the AI model (photos.js); none where no model makes the part.
 * wrong: why nothing can start with them, in words, or ''.
 */
export async function sortFiles(files) {
  const purpose = purposeNow()
  // Lists of named points and marker lists are not scans.
  const named = await pointsLists(files)
  const all = files.filter((f) => /\.(stl|ply|obj|3mf|step|stp|asc|xyz|pts|pcd|ptx|las|laz|e57|gltf|glb|fbx|csv)$/i.test(f.name) && !named.includes(f) && !isMarkerList(f))
  // A STEP beside scans is the CAD part to check them against (server inspect.js): it goes with the scan of its
  // name, or with every scan when it is the only one. A STEP alone is a scan, as before.
  const isCad = (f) => /\.(step|stp)$/i.test(f.name)
  // Cleaning, a STEP beside the scans is not a part to check them against: it is left out.
  const cads = purpose !== 'clean' && all.some((f) => !isCad(f)) ? all.filter(isCad) : []
  const scans = cads.length ? all.filter((f) => !isCad(f)) : all
  const cadFor = (scan) => cads.find((c) => nameBase(c.name) === nameBase(scan.name)) ?? (cads.length === 1 ? cads[0] : null)
  // A list of named points (CAPTURE.md Y48): a CSV or TXT whose header names a point and x, y, z, read off each scan
  // checked against a STEP; of the scan's name, or the only one.
  const lists = cads.length ? named : []
  const photos = scans.length && !cads.length && !planNow() && !['clean', 'inspect'].includes(purpose) && !mayBeTextured(files.map((f) => f.name)) ? files.filter((f) => isPhotoName(f.name)) : []
  // Sidecars only: a folder dropped whole may hold notes or other files the service would refuse.
  // A glTF's .bin goes with it. Cleaning, the marker lists (Revo Scan's .mkf, Shining's .p3, a text list) go too, for
  // marker alignment (server cloud/markerfile.js).
  const sidecars = files.filter((f) => !scans.includes(f) && !photos.includes(f) && (/\.(mtl|png|jpe?g|bmp|webp|bin)$/i.test(f.name) || (purpose === 'clean' && (/\.(mkf|p3)$/i.test(f.name) || isMarkerList(f)))))
  const wrong = !scans.length
    ? t('No scan among these files. Drop an STL, PLY, OBJ or 3MF.')
    : planNow()
      ? scans.every(isCad)
        ? t('A plan measures a scan: drop one, an STL, PLY, OBJ or 3MF.')
        : ''
      : purpose === 'inspect' && !scans.some(cadFor)
        ? t('To check a scan against its CAD part, drop the STEP of the part with the scan.')
        : ''
  return { scans, cads, lists, sidecars, photos, cadFor, wrong, unused: files.filter((f) => ![...scans, ...cads, ...lists, ...sidecars, ...photos].includes(f)) }
}

/**
 * Whether a scan is shown before it runs (app/look.js: in the view, what it is to be, a button to start it), unless
 * that is turned off. A cleanup done by hand has nothing to wait for: starting it opens its workspace, its scan shown there.
 */
export const looksFirst = (purpose, preset) => state.settings?.pipeline?.lookFirst !== false && !(purpose === 'clean' && !preset)
/** The jobs whose questions were answered in New scan just before: shown with their settings folded (look.js). */
export const answeredFor = new Set()
export async function submitFiles(fileList, { answered = false } = {}) {
  const files = [...fileList]
  if (!files.length) return
  if (!state.settings.engine.consent) {
    heldFiles = files
    const step = $('#setup-consent')
    step.scrollIntoView({ block: 'center', behavior: 'smooth' })
    step.classList.remove('attention')
    void step.offsetWidth
    step.classList.add('attention')
    notify(t('Start the engine first: your scan is kept, and goes in as soon as the engine starts.'))
    return
  }
  const { scans, lists, sidecars, photos, cadFor, wrong } = await sortFiles(files)
  if (wrong) return notify(wrong, { bad: true })
  // Dropped past the window with its scan: held as the window would have (one that is no photo is said there).
  if (photos.length) await nextPhotos.add(photos)
  // One job per scan; sidecars go with the scan that shares their base name, or with the only one.
  const listFor = (scan) => lists.find((l) => nameBase(l.name) === nameBase(scan.name)) ?? (lists.length === 1 ? lists[0] : null)
  const purpose = purposeNow()
  const desc = $('#next-desc').value.trim()
  const tol = $('#next-tol').value
  const spray = Number($('#next-spray').value) || 0
  const units = $('#next-units').value || null
  const checkAxes = $('#next-axes').checked
  const scanFrame = $('#next-frame').checked
  const hideNames = $('#next-hide').checked
  const mode = $('#next-broken').value
  const broken = mode ? { mode, clearanceMm: Number($('#next-clearance').value) } : null
  // Pieces of one part (its top and its underside, say): one job with every file, merged before modelling (server pieces.js).
  const pieces = $('#next-pieces').checked && scans.length > 1 && !planNow()
  // Measured by a plan (app/plans.js), which has the CAD part and says what is asked; one dropped too is held against it.
  const plan = planNow() || null
  // Modelled by the person's own AI agent over the app's MCP server (external.js), in place of Settings' model.
  const agent = $('#next-agent').checked ? 'external' : null
  // Modelled by the person in Studio, once prepared (server byhand.js).
  const route = handNow() ? 'hand' : null
  // One scan that fails does not stop the others: each is tried, and those that failed are said together at the end
  // (AUDIT-2026-11-30 U6).
  const failed = []
  // Those in, offered as one group (STUDIO.md W58).
  const came = []
  // Those left to be looked at before they run.
  const waiting = []
  for (const scan of pieces ? scans.slice(0, 1) : scans) {
    const group = pieces ? files.filter((f) => scans.includes(f) || sidecars.includes(f)) : [scan, ...sidecars.filter((f) => nameBase(f.name) === nameBase(scan.name) || scans.length === 1)]
    const cad = cadFor(scan)
    if (cad) group.push(cad)
    const list = cad ? listFor(scan) : null
    if (list) group.push(list)
    const name = pieces ? tn(scans.length - 1, '{name} and {n} more piece', '{name} and {n} more pieces', { name: scan.name }) : scan.name
    let job
    try {
      // A serial number is one part's, not several scans'.
      job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ ...nextDetails(), ...(scans.length > 1 && !pieces ? { serial: '' } : {}), name, description: desc, tolerance: tol || null, sprayMm: spray || null, units, checkAxes, broken, scanFrame, hideNames, pieces, agent, route, ...(plan ? { plan } : {}), purpose: cad || plan ? 'inspect' : purpose === 'inspect' ? null : purpose, ...(purpose === 'clean' && !cad && $('#next-clean').value ? { cleanPreset: $('#next-clean').value } : {}) }) })
    } catch (err) {
      // The app restarted (a stale token): every other scan would be refused the same way, and the page says so once.
      if (err?.quiet) throw err
      failed.push(t('{name} was not uploaded: {error}', { name: scan.name, error: err.message }))
      continue
    }
    const u = { name: scan.name, loaded: 0, total: group.reduce((s, f) => s + f.size, 0) }
    uploads.set(job.id, u)
    await refresh()
    select(job.id)
    try {
      let before = 0
      for (const f of group) {
        await upload(job.id, f, (loaded) => {
          u.loaded = before + loaded
          // Redrawn a few times a second, not on every chunk.
          if (performance.now() - uploadDrawn > 250) {
            uploadDrawn = performance.now()
            showUpload()
            renderJobs()
          }
        })
        before += f.size
      }
      // Each scan's photos: all of them with the only one, else those its name begins.
      if (!cad && !plan && !['clean', 'inspect'].includes(purpose)) await nextPhotos.send(job.id, nextPhotos.list().filter((p) => withScan(p.file.name, scan.name, pieces ? [scan.name] : scans.map((s) => s.name))))
      uploads.delete(job.id)
      came.push(job)
      if (!plan && looksFirst(job.purpose, job.cleanPreset)) {
        if (answered) answeredFor.add(job.id)
        waiting.push(job)
      }
      else await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
    } catch (err) {
      uploads.delete(job.id)
      await api(`/api/jobs/${job.id}?forever`, { method: 'DELETE' }).catch(() => {})
      if (selected === job.id) clearDetail()
      await refresh()
      if (err?.quiet) throw err
      failed.push(t('{name} was not uploaded: {error}', { name: scan.name, error: err.message }))
    }
  }
  // Every scan failed: the details stay as they were, for the scans to be dropped again.
  if (failed.length && failed.length === (pieces ? 1 : scans.length)) throw Object.assign(new Error(failed.join(' · ')), { noneIn: true })
  $('#next-desc').value = ''
  nextPhotos.clear()
  $('#next-tol').value = ''
  clearPlan()
  resetDetails()
  $('#next-spray').value = ''
  $('#next-units').value = ''
  $('#next-broken').value = ''
  $('#next-clearance-wrap').hidden = true
  $('#next-axes').checked = false
  $('#next-pieces').checked = false
  $('#next-frame').checked = state.settings?.pipeline?.keepScanFrame === true
  $('#next-hide').checked = state.settings?.privacy?.hideNames === true
  $('#next-agent').checked = state.settings?.pipeline?.ownAgent === true
  $('#next-hand').checked = false
  $('#next-details').open = false
  await refresh()
  // Several dropped together: the first is the one to look at first, the others waiting under it in the list.
  if (waiting.length > 1) select(waiting[0].id)
  else if (selected) select(selected)
  const said = waiting.length > 1 ? t('{n} scans are in: look each over and start it, or start them all from the first.', { n: waiting.length }) : t('{n} scans are in.', { n: came.length })
  if (came.length > 1) offerGroup(came, said)
  if (failed.length) throw new Error(failed.join(' · '))
}

// What the scans are for (ROADMAP C1; server settings pipeline.purpose): one question with the scan, remembered.
const PURPOSE_NOTES = {
  cad: mark('A STEP to open in your CAD program, and scripts that build it again with its history in FreeCAD and Fusion.'),
  print: mark('A 3MF to open in your slicer first, threads loosened to print, with the STEP beside it.'),
  inspect: mark('Drop the STEP of the part with its scan: the scan is checked against it, pass or fail, with a deviation map and a report.'),
  sheet: mark('The outline to cut, as a DXF of lines and arcs for a laser or waterjet, from a part of one thickness; a bent sheet’s blank, its bend lines marked.'),
}

const POINTS_NOTE = mark('With a CSV of named points beside them (a header of name, x, y, z, and nx, ny, nz and tol if wanted), each point is read off the scan too, against its own tolerance.')

// The app's two modes (the tiles in New scan): Scan to CAD, its purpose chosen under it, or Clean a scan
// (purpose 'clean'). Switching back to CAD takes up the CAD purpose last chosen.
let mode = 'cad'
/** Whether the next scan is to be modelled by hand: asked in Engineer only, so a tick left there does not count in Simple. */
export const handNow = () => level() === 'engineer' && $('#next-hand').checked
/** What the next scans are for: 'clean' in the cleaning mode, else the CAD purpose chosen. */
export const purposeNow = () => (mode === 'clean' ? 'clean' : $('#next-purpose').value)
const DROP_WORDS = {
  cad: {
    title: mark('Drop a scan here'),
    what: mark('A mesh (STL, PLY, OBJ with its MTL and textures, 3MF, STEP) or a point cloud (PLY, ASC, XYZ, PTS, PTX, LAS, LAZ, E57), from Revo Scan or any scanner; or click to pick'),
    more: mark('With a STEP of the part beside it, the scan is checked against the CAD part instead'),
  },
  clean: {
    title: mark('Drop a scan to clean'),
    what: mark('A point cloud (PLY, ASC, XYZ, PTS, PCD, PTX, LAS, LAZ, E57) or a mesh (STL, OBJ, 3MF), raw or already processed; or click to pick'),
    more: mark('The table, loose bits, marker dots and stray points are taken, and it is meshed. Several dropped at once are each cleaned.'),
  },
}

/**
 * The page as the mode has it: the tiles, the drop's words, and under it the CAD purpose or the cleanup preset.
 * initial: the purpose Settings hold, at the page's start.
 */
export function showPurpose(initial) {
  if (initial !== undefined) {
    mode = initial === 'clean' ? 'clean' : 'cad'
    if (initial !== 'clean' && [...$('#next-purpose').options].some((o) => o.value === initial)) $('#next-purpose').value = initial
  }
  for (const b of document.querySelectorAll('#mode [data-mode]')) {
    const on = b.dataset.mode === mode
    b.setAttribute('aria-checked', String(on))
    b.tabIndex = on ? 0 : -1
  }
  const w = DROP_WORDS[mode]
  $('#drop-title').textContent = t(w.title)
  $('#drop-what').textContent = t(w.what)
  $('#drop-more').textContent = t(w.more)
  $('#drop').setAttribute('aria-label', mode === 'clean' ? t('Add a scan to clean') : t('Add a scan'))
  document.body.dataset.mode = mode
  const p = purposeNow()
  $('#purpose-row').hidden = mode === 'clean'
  $('#purpose-note').hidden = mode === 'clean'
  // Checking against a part, the named points a CSV beside it can bring (CAPTURE.md Y48).
  $('#purpose-note').textContent = mode === 'clean' ? '' : PURPOSE_NOTES[p] ? `${t(PURPOSE_NOTES[p])}${p === 'inspect' ? ` ${t(POINTS_NOTE)}` : ''}` : ''
  $('#next-clean-row').hidden = mode !== 'clean'
  showCleanPresets()
  document.dispatchEvent(new Event('purpose-shown'))
}

/** The purpose kept in Settings, as the next scans take it. */
function savePurpose() {
  const purpose = purposeNow()
  api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { purpose } }) })
    .then((v) => {
      if (state.settings) state.settings.pipeline = { ...state.settings.pipeline, purpose }
      return v
    })
    .catch(fail)
}

/** The app turned to Scan to CAD or Clean a scan, and kept so in Settings. */
export function setMode(m) {
  if (m === mode) return
  mode = m
  showPurpose()
  savePurpose()
}
$('#mode').onclick = (e) => {
  const b = e.target.closest('[data-mode]')
  if (b) setMode(b.dataset.mode)
}
// A radio group's keys: the arrows move between the two, and take the one moved to.
$('#mode').onkeydown = (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  setMode(mode === 'cad' ? 'clean' : 'cad')
  $(`#mode [data-mode="${mode}"]`).focus()
}

// Cleaned unattended with a preset (CLEANUP.md K38, K39; server cloud/cleanpresets.js): the built-in ones and yours,
// the one last used with the scanner chosen (its calibration's name) offered again.
// Standard's label is its own text: "Standard" alone is already the app's word for a norm.
const CLEAN_BUILT_IN = [
  ['draft', mark('Draft'), 'Draft'],
  ['standard', mark('Standard cleanup'), 'Standard'],
  ['fine', mark('Fine detail'), 'Fine detail'],
  ['measuring', mark('Measuring: no point moved'), 'Measuring'],
]
let cleanKey = null
/** The scanner the next scan is from: its calibration's name, or '' for none chosen. */
function scannerNow() {
  const id = $('#next-cal').value
  return state.settings?.calibration?.list?.find((c) => c.id === id)?.name ?? ''
}
/** A preset's name as the select has it: a built-in one's id, yours by its name, '' for none there. */
function cleanValue(name) {
  const n = String(name ?? '').trim().toLowerCase()
  if (!n) return ''
  const b = CLEAN_BUILT_IN.find(([id, , name]) => id === n || name.toLowerCase() === n)
  if (b) return b[0]
  return (state.settings?.cleaning?.presets ?? []).find((p) => p.name.toLowerCase() === n)?.name ?? ''
}
const CLEAN_NOTES = {
  '': mark('Nothing is done until you choose: Tidy it up, or select and delete.'),
  draft: mark('Each scan tidied, thinned to points 0.4 mm apart and meshed quickly, as it comes in: for a look.'),
  standard: mark('Each scan tidied and meshed as it comes in: the base, loose bits, doubled layers, marker dots and stray points taken, the mesh mended.'),
  fine: mark('Each scan tidied and meshed as it comes in, keeping the most detail: a light stray filter, the dots cut close, a fine mesh.'),
}
export function showCleanPresets() {
  const c = state.settings?.cleaning ?? {}
  const own = c.presets ?? []
  const key = JSON.stringify(own.map((p) => [p.name, p.scanner]))
  if (key !== cleanKey) {
    cleanKey = key
    $('#next-clean').innerHTML = `<option value="">${esc(t('Myself, step by step'))}</option>${CLEAN_BUILT_IN.map(([id, label]) => `<option value="${id}">${esc(t(label))}</option>`).join('')}${own.map((p) => `<option value="${esc(p.name)}">${esc(p.scanner ? `${p.name} (${p.scanner})` : p.name)}</option>`).join('')}`
  }
  const s = scannerNow().toLowerCase()
  const last = (c.lastFor ?? []).find((x) => x.scanner.toLowerCase() === s)?.preset
  $('#next-clean').value = cleanValue(last) || cleanValue(c.preset)
  const v = $('#next-clean').value
  $('#next-clean-note').hidden = $('#next-clean-row').hidden
  $('#next-clean-note').textContent = CLEAN_NOTES[v] ? tu(CLEAN_NOTES[v]) : t('Each scan tidied and meshed as it comes in, as your preset says.')
}
$('#next-clean').onchange = () => {
  const preset = $('#next-clean').value
  const scanner = scannerNow()
  const c = state.settings?.cleaning ?? {}
  // Kept for the scanner, the latest last, and as the preset scans dropped for cleaning (and the inbox's Clean folder) take.
  const lastFor = preset ? [...(c.lastFor ?? []).filter((x) => x.scanner.toLowerCase() !== scanner.toLowerCase()), { scanner, preset }] : (c.lastFor ?? []).filter((x) => x.scanner.toLowerCase() !== scanner.toLowerCase())
  if (state.settings) state.settings.cleaning = { ...c, preset, lastFor }
  showCleanPresets()
  api('/api/settings', { method: 'POST', body: JSON.stringify({ cleaning: { preset, lastFor } }) }).catch(fail)
}
$('#next-cal').addEventListener('change', showCleanPresets)
// A preset kept or deleted in a cleanup (clean/workspace.js): the list here follows.
document.addEventListener('clean-presets', () => {
  cleanKey = null
  showCleanPresets()
})
$('#next-purpose').onchange = () => {
  showPurpose()
  savePurpose()
}

const drop = $('#drop')
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('over')
})
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
/** A drop's files in as scans; a part's own file dragged out and let go over the window again is not one (dragout.js). */
const takeDrop = (dt) =>
  droppedFiles(dt)
    .then((files) => (cameBack(files) ? undefined : takeFiles(files)))
    .catch(fail)
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  document.body.classList.remove('dragging')
  takeDrop(e.dataTransfer)
})
// Enter or Space on the drop area picks files, as a click does.
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    $('#file').click()
  }
})
// Dropping anywhere on the window works too; the drop area shows it will.
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  if ([...(e.dataTransfer?.types ?? [])].includes('Files')) document.body.classList.add('dragging')
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dragging')
})
window.addEventListener('drop', (e) => {
  document.body.classList.remove('dragging')
  if (e.target.closest?.('#drop')) return
  e.preventDefault()
  takeDrop(e.dataTransfer)
})
// A click in the window: a part's file dragged out earlier has been let go somewhere (dragout.js).
window.addEventListener('pointerdown', dragOutEnded, true)

/**
 * The files of a drop, a folder's own among them (PLAN UX-9): an OBJ dropped as the folder Revo Scan wrote, with
 * its MTL and textures, comes in whole. A folder's files one level down only; anything else as dropped.
 */
export async function droppedFiles(dt) {
  const entries = [...(dt?.items ?? [])].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null))
  if (!entries.some((e) => e?.isDirectory)) return [...(dt?.files ?? [])]
  const fileOf = (entry) => new Promise((resolve) => entry.file(resolve, () => resolve(null)))
  const out = []
  for (const e of entries) {
    if (!e) continue
    if (e.isFile) out.push(await fileOf(e))
    else if (e.isDirectory) {
      const reader = e.createReader()
      for (;;) {
        const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])))
        if (!batch.length) break
        for (const f of batch) if (f.isFile) out.push(await fileOf(f))
      }
    }
  }
  return out.filter(Boolean)
}

// A reload or a close while a scan uploads would break it off: asked first (the desktop app asks in its own box).
window.addEventListener('beforeunload', (e) => {
  if (!uploads.size) return
  e.preventDefault()
  e.returnValue = ''
})
$('#file').addEventListener('change', (e) => {
  takeFiles(e.target.files)
    .catch(fail)
    .finally(() => (e.target.value = ''))
})
// "Try it with a sample part" (server sample.js): the made-up plate, built as any scan is.
$('#try-sample').onclick = async (e) => {
  const b = e.currentTarget
  b.disabled = true
  try {
    const job = await api('/api/sample', { method: 'POST' })
    await refresh()
    select(job.id)
  } catch (err) {
    fail(err)
  } finally {
    b.disabled = false
  }
}

/** The files among those dropped that are lists of named points: a small CSV or TXT whose header names a point and x, y, z (server points.js). */
async function pointsLists(files) {
  const out = []
  for (const f of files) {
    if (!/\.(csv|txt)$/i.test(f.name) || f.size > 1024 * 1024) continue
    const first = (await f.slice(0, 4096).text()).split(/\r?\n/)[0].toLowerCase()
    const sep = [';', '\t', ','].find((c) => first.includes(c))
    const cols = sep ? first.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')) : []
    if (['x', 'y', 'z'].every((c) => cols.includes(c)) && cols.some((c) => /^(name|label|id|point|point ?name)$/.test(c))) out.push(f)
  }
  return out
}
