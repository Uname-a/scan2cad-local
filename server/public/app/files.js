// SPDX-License-Identifier: AGPL-3.0-only
// A part's files: the one to save first, the rest in the menu, dragged out, opened
// in a CAD program, a slicer or Banana Scan.

import { $, api, desktop, detail, esc, shownJob } from './core.js'
import { draggedOut } from '../dragout.js'
import { mark, t } from '../i18n.js'
import { offerPrint } from '../printers.js'
import { fail, menu, notify } from '../ui.js'
import { select } from './detail.js'
import { copyLine, copyPress } from './sendcopy.js'
import { stepLine, stepPress } from './stepfile.js'
import { assemblyLine } from './severalparts.js'
import { refresh } from './header.js'
import { fmtSize } from './words.js'

/** The files: the STEP as the one button, the rest in a menu with what each is for; the app's working files only in Engineer. */
const FILE_RANK = (f) =>
  /\.(step|stp)$/i.test(f.name)
    ? 0
    : /\.stl$/i.test(f.name)
      ? 1
      : /\.3mf$/i.test(f.name)
        ? 2
        : /_inspection\.(pdf|html)$/i.test(f.name)
          ? 3
          : /_drawing\.(pdf|html|dxf)$/i.test(f.name)
            ? DRAWING
            : /REPORT/.test(f.name)
            ? 4
            : // The feature tree as scripts for FreeCAD and Fusion (cadscript.js), a flat part's outline to cut (sections.js cutterDxf), a bent sheet's blank (flatpattern.js).
              /_freecad\.FCMacro$/i.test(f.name)
              ? 5
              : /_fusion\.py$/i.test(f.name)
                ? 6
                : /_(cut|flat)\.dxf$/i.test(f.name)
                  ? 7
                  : /_solidworks\.bas$/i.test(f.name)
                    ? 8
                    : WORKING
/** The drawing of the part (drawing.js), after the inspection report; its DXF in Engineer only. */
const DRAWING = 3.5
const forEngineer = (f) => FILE_RANK(f) === WORKING || /_drawing\.dxf$/i.test(f.name)
/** The rank of the app's own working files, shown in Engineer only. */
const WORKING = 9
const FILE_KIND = [mark('CAD model'), mark('for 3D printing'), mark('for slicers, in millimetres'), mark('inspection report'), mark('report, as text'), mark('editable in FreeCAD: run as a macro'), mark('editable in Fusion: run as a script'), mark('outline to cut, for laser or waterjet'), mark('editable in SOLIDWORKS: import as a macro'), mark('working file')]
/** The report as data (server inspectiondata.js). */
const DATA = { json: mark('inspection report, for a program'), csv: mark('inspection report, for a spreadsheet') }
/** A file's kind in words: a bent sheet's blank is a DXF to cut like the outline, and folded on its bend lines. */
const kindOf = (f) => DATA[f.name.match(/_inspection\.(json|csv)$/i)?.[1].toLowerCase()] ?? (/_flat\.dxf$/i.test(f.name) ? mark('blank to cut and fold, its bend lines marked') : FILE_RANK(f) === DRAWING ? (/\.dxf$/i.test(f.name) ? mark('the drawing, for CAD') : mark('drawing with its sizes, on one sheet')) : FILE_KIND[FILE_RANK(f)])
/** What the part is for (server settings pipeline.purpose) puts its file first, on the Save button: the 3MF to print, the DXF to cut, the report of a check. */
const LEAD = { print: 2, sheet: 7, inspect: 3 }
const SAVE_WORDS = { 0: mark('Save STEP'), 2: mark('Save 3MF'), 3: mark('Save the report'), 7: mark('Save DXF') }
const purposeOf = (job) => (job.result?.inspect ? 'inspect' : job.purpose)
export function renderFiles(job, files) {
  const fl = [...files].filter((f) => !/\.png$/i.test(f.name)).sort((a, b) => FILE_RANK(a) - FILE_RANK(b))
  const main = fl.find((f) => FILE_RANK(f) === 0) ?? null
  // The file the part is for leads (LEAD), the STEP when there is none of it.
  const want = LEAD[purposeOf(job)]
  const lead = (want !== undefined && fl.find((f) => FILE_RANK(f) === want && !/_whole\./i.test(f.name))) || main
  const save = $('#d-save')
  save.hidden = !lead
  if (lead) {
    save.href = `/api/jobs/${job.id}/out/${encodeURIComponent(lead.name)}?download`
    save.textContent = t(SAVE_WORDS[FILE_RANK(lead)] ?? SAVE_WORDS[0])
    save.title = `${lead.name} · ${fmtSize(lead.size)}`
  }
  const rest = fl.filter((f) => f !== lead)
  // Two files of a kind (a broken part's piece and whole): named, not described.
  const same = (f) => rest.filter((g) => FILE_RANK(g) === FILE_RANK(f)).length > 1
  // The type, short: the engine's project file (.bananascan) is a "Project", whose full name shows beside it (AUDIT U16).
  const ext = (n) => (/\.bananascan$/i.test(n) ? t('Project') : /\.FCMacro$/i.test(n) ? 'FreeCAD' : /_fusion\.py$/i.test(n) ? 'Fusion' : /_solidworks\.bas$/i.test(n) ? 'SOLIDWORKS' : (n.match(/\.(\w+)$/)?.[1] ?? '').toUpperCase())
  const items = rest.map(
    (f) =>
      `<a href="/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}?download" class="${forEngineer(f) ? 'eng' : ''}" title="${esc(f.name)}" data-file="${esc(f.name)}"><span class="ext">${esc(ext(f.name))}</span><span>${esc((same(f) && FILE_RANK(f) !== DRAWING) || FILE_RANK(f) === WORKING ? f.name : t(kindOf(f)))}</span><span class="size">${fmtSize(f.size)}</span></a>`,
  )
  // Every file the part has, in one zip, first.
  const zip = fl.length ? `<a href="/api/jobs/${job.id}/zip" title="${esc(t('Every file of this part, in one zip'))}"><span class="ext">ZIP</span><span>${esc(t('every file, in one zip'))}</span></a>${rest.length ? '<hr>' : ''}` : ''
  $('#d-files').innerHTML = zip + copyLine(job, main) + stepLine(job, main) + assemblyLine(job) + items.join('')
  copyPress()
  stepPress(job)
  fileDrags(job, main)
  offerCad(job, main)
  // While a run is under way its files are half made: offered once it ends.
  $('#d-more').hidden = !fl.length || ['running', 'queued'].includes(job.status)
  $('#d-more').classList.remove('eng')
  // Open the part in a slicer on this computer: its 3MF (in mm, said in the file), else its STL.
  const printable = fl.find((f) => /\.3mf$/i.test(f.name) && !/_whole\./i.test(f.name)) || fl.find((f) => /\.stl$/i.test(f.name) && !/_whole\./i.test(f.name))
  // Sliced here and sent to a printer on the network, or the sliced file saved (printers.js, ROADMAP D7).
  if (!['running', 'queued'].includes(job.status)) offerPrint(job, $('#d-files'), printable)
  if (desktop && printable && window.scan2cad.slicers) {
    window.scan2cad.slicers().then((list) => {
      if (!list?.length || detail?.job?.id !== job.id) return
      $('#d-files').insertAdjacentHTML('beforeend', `<hr>${list.map((s) => `<a href="#" class="slicer" data-slicer="${esc(s.id)}"><span>${esc(t('Open in {app}', { app: s.name }))}</span></a>`).join('')}`)
      $('#d-more').hidden = false
      $('#d-more').classList.remove('eng')
      for (const a of document.querySelectorAll('#d-files a.slicer')) {
        a.onclick = (e) => {
          e.preventDefault()
          window.scan2cad.openInSlicer(job.id, printable.name, a.dataset.slicer)
        }
      }
    })
  }
}

/** On the desktop a file dragged out of the window is the file itself: into a CAD program, a folder or an e-mail (AUDIT U14). */
function fileDrags(job, main) {
  if (!desktop || !window.scan2cad.startDrag) return
  const save = $('#d-save')
  if (main) {
    save.dataset.file = main.name
    save.title += ` · ${t('or drag it into your CAD program')}`
  }
  for (const a of [...document.querySelectorAll('#d-files a[data-file]'), ...(main ? [save] : [])]) {
    a.draggable = true
    a.ondragstart = (e) => {
      e.preventDefault()
      // Let go over the window again, it is not taken for a new scan (dragout.js, AUDIT-2026-11-30 U8).
      draggedOut(a.dataset.file)
      window.scan2cad.startDrag(job.id, a.dataset.file)
    }
  }
}

/** The part's STEP opened in a CAD program on this computer (desktop/cadapps.cjs: FreeCAD, Fusion, SolidWorks), first in More files (AUDIT U14). */
function offerCad(job, main) {
  if (!desktop || !main || !window.scan2cad.cadApps) return
  window.scan2cad.cadApps().then((list) => {
    if (!list?.length || detail?.job?.id !== job.id) return
    $('#d-files').insertAdjacentHTML('afterbegin', `${list.map((c) => `<a href="#" class="cad" data-cad="${esc(c.id)}"><span>${esc(t('Open the STEP in {app}', { app: c.name }))}</span></a>`).join('')}<hr>`)
    for (const a of document.querySelectorAll('#d-files a.cad')) {
      a.onclick = (e) => {
        e.preventDefault()
        window.scan2cad.openInCad(job.id, main.name, a.dataset.cad).then((ok) => ok === false && notify(t('That program could not be started.'), { bad: true }))
      }
    }
  })
}

/** The job's diagnostics bundle (service.js, AUDIT F8), in its ⋯ actions: with the AI model's pictures, or without (AUDIT U15). */
export function diagLinks(job) {
  $('#d-diag').href = `/api/jobs/${job.id}/diagnostics`
  $('#d-diag-nopics').href = `/api/jobs/${job.id}/diagnostics?pictures=0`
  $('#d-diag-photos').href = `/api/jobs/${job.id}/diagnostics?photos=1`
  $('#d-diag-photos').hidden = !job.photos?.length
}
$('#d-folder').hidden = !desktop
menu($('#d-more'))
// Edit in Banana Scan (desktop): the engine's window shown with the part's project; the queue held until the changes
// are brought back (measured and exported again as a change) or discarded (service.js /banana).
$('#d-banana').onclick = async () => {
  if (!shownJob()) return
  const id = shownJob().id
  try {
    await window.scan2cad?.showEngine?.()
    await api(`/api/jobs/${id}/banana`, { method: 'POST', body: JSON.stringify({ action: 'open' }) })
    await refresh()
    select(id)
  } catch (err) {
    fail(err)
  }
}
async function bananaDone(action) {
  if (!detail) return
  const id = detail.job.id
  try {
    await api(`/api/jobs/${id}/banana`, { method: 'POST', body: JSON.stringify({ action }) })
    await window.scan2cad?.hideEngine?.()
    await refresh()
    select(id)
  } catch (err) {
    fail(err)
  }
}
$('#d-banana-take').onclick = () => bananaDone('take')
$('#d-banana-discard').onclick = () => bananaDone('discard')
