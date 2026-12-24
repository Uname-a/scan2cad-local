// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view of the part shown (viewer.js): made on first use, filled, fitted to
// the window; its mouse, background and pictures; and the cuts through the part.

import { $, FINISHED, api, detail, esc, level, mmText, selected, setViewer, state, viewer } from './core.js'
import { mark, t } from '../i18n.js'
import { inches } from '../lengths.js'
import { MOUSE_STYLES, keyAction, styleName } from '../navstyles.js'
import { axesPicking, pickAxesFace, showAxes } from '../tools/axes.js'
import { cutChanged } from '../tools/cutaway.js'
import { closeTool, measuring, openTool, setAvail, showDeviation } from '../tools/bar.js'
import { forgetMarks } from '../tools/brush.js'
import { placeHint, placing, setPlacing, showHintFields, showHints } from '../tools/hints.js'
import { addMeasurePoint, setMeasures, setPendingPts, showCalipers, showMeasures } from '../tools/measure.js'
import { boxDragged, showPrepare } from '../tools/prepare.js'
import { namePointAt, namingPoint } from '../tools/named.js'
import { showRegions } from '../tools/regions.js'
import { fail, menu } from '../ui.js'
import { liveChanged } from '../live.js'
import { syncInferred } from './assumptions.js'
import { loadCover } from './cover.js'
import { pickFace, syncFeature } from './featurelink.js'
import { headSize, readSize, recordSize } from './headsize.js'
import { lookOf, looking, showLookPanel } from './look.js'
import { askParts } from './severalparts.js'
import { thumbOf } from './parts.js'
import { askPointing, pointing, setAddAt, setAskPointing, showAddFeature, writePoint } from './pointing.js'
import { openSettings } from './settings.js'
import { bench, syncBench } from './bench.js'
import { heldHeight, settleHead } from './holdhead.js'
import { showTried } from './tree.js'

let scanTouched = false
/** The part last shown: another one opens on its STEP's faces, whatever the last was looked at in. */
let lastShown = null

/** The 4×4 (row-major) taking the scanner's coordinates (mm) to the run's axes: p = R·q + t. */
export const toRunMatrix = (f) => [f.rotation[0], f.rotation[1], f.rotation[2], f.translation[0], f.rotation[3], f.rotation[4], f.rotation[5], f.translation[1], f.rotation[6], f.rotation[7], f.rotation[8], f.translation[2], 0, 0, 0, 1]

/** The part's sections over the scan (sections.js): a plane and a level chosen, its picture and its DXF. */
export function showSections(job, result) {
  const list = result?.sections ?? []
  setAvail('section', list.length > 0)
  if (!list.length) return
  const draw = () => {
    const plane = $('#s-plane').value
    const lvl = $('#s-level').value
    const has = list.some((s) => s.plane === plane && String(s.level) === lvl)
    $('#s-big').hidden = !has
    if (has) $('#s-big').href = $('#s-img').src = `/api/jobs/${job.id}/sections/${plane}/${lvl}.svg?t=${encodeURIComponent(job.finished ?? '')}${inches() ? '&in' : ''}`
    $('#s-dxf').href = `/api/jobs/${job.id}/sections/${plane}/${lvl}.dxf`
  }
  $('#s-plane').onchange = draw
  $('#s-level').onchange = draw
  draw()
}

// The 3D view's mouse and keys as a CAD program has them (navstyles.js),
// chosen in Settings, 3D view: Fusion unless chosen.
export const mouseStyle = () => styleName(state?.settings?.ui?.mouseStyle)
export function applyMouseStyle() {
  const name = mouseStyle()
  viewer?.setMouseStyle(name)
  $('#v-mouse').textContent = t('Mouse: {style}', { style: MOUSE_STYLES[name].label })
}
$('#v-mouse').onclick = () => openSettings('view')

// The flat view (flatview.js), chosen under Show and kept in Settings: Engineer's, as Show is. Simple is in perspective.
export function applyFlat() {
  const on = state?.settings?.ui?.flatView === true
  $('#v-flat').checked = on
  viewer?.setFlat(on && level() === 'engineer')
}
$('#v-flat').onchange = () => {
  const flatView = $('#v-flat').checked
  if (state?.settings) state.settings.ui = { ...state.settings.ui, flatView }
  applyFlat()
  api('/api/settings', { method: 'POST', body: JSON.stringify({ ui: { flatView } }) }).catch(fail)
}
new MutationObserver(applyFlat).observe(document.body, { attributes: true, attributeFilter: ['data-level'] })

// The view keys, over the whole page unless something is being typed or a
// dialog is open, as the chosen style's program has them (navstyles.js
// keyAction). FreeCAD's V then F: the V waits a second and a half for the F.
let keyChord = { key: '', at: 0 }
document.addEventListener('keydown', (e) => {
  if (!viewer || $('#d-viewer-wrap').hidden || document.querySelector('dialog[open]')) return
  const tgt = e.target
  // Typing, or moving within a tab list or a menu (their arrow keys are theirs).
  if (tgt && (tgt.isContentEditable || /^(input|textarea|select)$/i.test(tgt.tagName) || tgt.closest?.('[role="tablist"], .menu, .jobs'))) return
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
  const chord = performance.now() - keyChord.at < 1500 ? keyChord.key : ''
  const act = keyAction(mouseStyle(), e, chord)
  keyChord = act?.chord ? { key: act.chord, at: performance.now() } : { key: '', at: 0 }
  if (!act) return
  e.preventDefault()
  if (act.chord) return
  if (act.view) viewer.view(act.view)
  else if (act.fit) viewer.fit()
  else viewer.nudge(act)
})

// The view being made: two parts picked before the first is in wait for the one view, rather than making two, the one on
// screen then left blank until a reload (AUDIT-2026-11-30 U7).
let making = null
function ensureViewer() {
  if (viewer) return Promise.resolve(viewer)
  making ??= makeViewer().finally(() => (making = null))
  return making
}

async function makeViewer() {
  const { createViewer } = await import('../viewer.js')
  // The cube outside the view's own element, which is one picture to a screen reader.
  setViewer(createViewer($('#d-viewer'), { cubeHost: $('#v-cube') }))
  const sync = () => {
    viewer.setVisible({ model: $('#v-model').checked, scan: $('#v-scan').checked })
    syncLook()
  }
  $('#v-model').onchange = sync
  $('#v-scan').onchange = () => {
    scanTouched = true
    sync()
  }
  $('#v-fit').onclick = () => viewer.fit()
  // The mouse as the CAD program the person knows, chosen in Settings (applyMouseStyle).
  applyMouseStyle()
  applyFlat()
  const recolour = () => showDeviation(viewer.setDeviation({ on: $('#v-dev-on').checked, T: Number($('#v-dev-t').value), R: Number($('#v-dev-r').value) }))
  $('#v-dev-on').onchange = recolour
  $('#v-dev-t').onchange = recolour
  $('#v-dev-r').onchange = recolour
  viewer.onClipBox(boxDragged)
  viewer.onFaces(() => {
    syncFeature()
    showSize()
  })
  viewer.onCutaway(cutChanged)
  viewer.onPick(({ point, d, face, on }) => {
    if (on === 'cut') {
      // The cutaway's cut face is what is seen there, but lies inside the part: measured across, and no place for a hint or a feature.
      const wanted = askPointing || placing || axesPicking
      if (!wanted && measuring()) return addMeasurePoint(point)
      $('#v-pick').textContent = wanted ? t('That is the cut, inside the part. Click a face of the part, or move the cut.') : ''
      return
    }
    // A place on the part after all: the word about the cut goes.
    if (askPointing || placing) $('#v-pick').textContent = ''
    if (point && !askPointing && namingPoint()) return void namePointAt(point)
    // Beside the part: nothing there for a tool; a feature picked is let go.
    if (!point) return askPointing || placing || axesPicking || measuring() ? undefined : pickFace()
    if (askPointing) {
      const was = pointing
      setAskPointing(false)
      if (was === 'add') {
        setAddAt(point)
        return showAddFeature()
      }
      return writePoint(point)
    }
    if (axesPicking) return pickAxesFace(point)
    if (!placing && measuring()) return addMeasurePoint(point)
    if (placing && detail) {
      setPlacing(false)
      placeHint(detail.job, point).catch((e) => ($('#h-note').textContent = e.message))
      return
    }
    if (face !== undefined) pickFace(face)
    if (d === undefined) return
    $('#v-pick').textContent = Number.isNaN(d)
      ? t('At the point clicked: no scan near it — this surface was inferred or not scanned.')
      : Math.abs(d) <= viewer.deviation().T
        ? t('At the point clicked: {d} — within tolerance.', { d: mmText(d) })
        : d > 0
          ? t('At the point clicked: {d} — the scan stands outside the part (the part is too small here).', { d: mmText(d) })
          : t('At the point clicked: {d} — the scan lies inside the part (the part is too big here).', { d: mmText(d) })
  })
  // A graphics driver reset takes the view's context: said over it, with a way to start it again.
  viewer.canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    $('#v-lost').hidden = false
  })
  return viewer
}

/** Start the 3D view again after its graphics context was lost: a new one, showing the job as it was. */
$('#v-restart').onclick = () => {
  forgetMarks()
  viewer?.dispose()
  setViewer(null)
  $('#v-lost').hidden = true
  if (detail) showViewer(detail.job, detail.files, detail.result)
}

/** The box beside the part's name (headsize.js), as the view has it: the part's, or the scan's while there is no part yet. */
const showSize = (size = viewer?.size()) => size && readSize(size)
/** That box as the head is drawn, before the view has its model: the record's, or its room where the view is to bring one. */
export function syncSize(job, result, files = []) {
  const scan = job.purpose === 'clean' || Boolean(job.result?.clean) || looking(job) || ['waiting', 'byhand'].includes(job.status) || (job.status === 'running' && AFTER_ALIGN.includes(job.stage))
  // A view is to come: of its STL, else of its STEP, or of the person's own CAD part a scan was checked against.
  const comes = files.some((f) => /\.stl$/i.test(f.name) || f.name === result?.step?.file) || Boolean(result?.inspect && result.deviationMap)
  headSize(job, recordSize(job, result, files), scan || (!['queued', 'running'].includes(job.status) && comes))
}

/** A part's name as a file name: its extension off, anything but letters, digits, dots and dashes one underscore. */
const fileBase = (name) => name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'part'

// A picture of the view as it is, on the view's own background, saved as a PNG.
menu($('#v-show'))
$('#v-shot-simple').onclick = () => $('#v-shot').click()
$('#v-shot').onclick = () => {
  if (!viewer || !detail) return
  const shot = viewer.snapshot()
  const out = document.createElement('canvas')
  out.width = shot.width
  out.height = shot.height
  const g = out.getContext('2d')
  g.fillStyle = getComputedStyle($('#d-viewer')).backgroundColor
  g.fillRect(0, 0, out.width, out.height)
  g.drawImage(shot, 0, 0)
  out.toBlob((blob) => {
    if (!blob) return fail(new Error(t('The picture could not be made.')))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${fileBase(detail.job.name)}_view.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }, 'image/png')
}

// The view's background: as the app (light or dark with the system), light, or dark; kept in this window.
const VIEW_BGS = ['', 'light', 'dark']
const VIEW_BG_WORDS = { '': mark('Background: as the app'), light: mark('Background: light'), dark: mark('Background: dark') }
let viewBg = ''
try {
  viewBg = VIEW_BGS.includes(localStorage.getItem('viewBg')) ? localStorage.getItem('viewBg') : ''
} catch {
  /* as the app */
}
function applyViewBg() {
  $('#d-viewer').classList.toggle('bg-light', viewBg === 'light')
  $('#d-viewer').classList.toggle('bg-dark', viewBg === 'dark')
  $('#v-bg').textContent = t(VIEW_BG_WORDS[viewBg])
}
$('#v-bg').onclick = () => {
  viewBg = VIEW_BGS[(VIEW_BGS.indexOf(viewBg) + 1) % VIEW_BGS.length]
  try {
    localStorage.setItem('viewBg', viewBg)
  } catch {
    /* for this window only */
  }
  applyViewBg()
}
applyViewBg()

/** The stages of a full run from aligning on: the scan's points are written by then, to show while it models. */
const AFTER_ALIGN = ['model', 'review', 'export', 'verify', 'report']

/**
 * The 3D view as tall as the pane leaves it, so what is under it is on screen without scrolling (PLAN UX-2): the tab
 * row, and in Simple the request and the line of what was assumed. What sits above the view (banners, an open tool) and
 * under it (the legend, its notes) is taken off. Never under 280 px: in a small window the tab row, or the request, then
 * sticks to the pane's foot (style.css .dtabs, .ask). In the
 * workbench (bench.js) the page's own grid gives it the room there is.
 */
export function fitViewer() {
  syncBench()
  settleHead()
  if (bench()) return
  const wrap = $('#d-viewer-wrap')
  const box = $('#d-viewer')
  const pane = $('#pane')
  if (wrap.hidden || $('#detail').hidden) return
  const paneBox = pane.getBoundingClientRect()
  const viewBox = box.getBoundingClientRect()
  const top = viewBox.top - paneBox.top + pane.scrollTop
  const under = wrap.getBoundingClientRect().bottom - viewBox.bottom
  const gap = parseFloat(getComputedStyle($('#detail')).rowGap) || 0
  // While a part is built, Simple has its log there, and the request in its place at the end: the view is that tall from the start.
  const ask = $('[data-dpane="ask"]')
  const toCome = level() === 'simple' && ask.hidden && ['running', 'queued'].includes(detail?.job?.status) && !['clean', 'inspect'].includes(detail.job.purpose)
  if (toCome) ask.hidden = false
  const kept = [...(toCome ? [] : [$('#d-tabs')]), ...(level() === 'simple' ? [$('#d-dock .ask'), $('#d-assumed')] : [])]
  const keptH = kept.reduce((h, el) => h + (el.offsetHeight ? el.offsetHeight + gap + (parseFloat(getComputedStyle(el).marginTop) || 0) : 0), 0)
  if (toCome) ask.hidden = true
  const h = heldHeight() ?? Math.max(280, Math.floor(pane.clientHeight - top - under - keptH - (parseFloat(getComputedStyle(pane).paddingBottom) || 0)))
  if (Math.abs(box.offsetHeight - h) > 2) box.style.height = `${h}px`
  // The run's steps in the view's corner are as tall as the view leaves them (style.css).
  wrap.style.setProperty('--view-h', `${h}px`)
}
let fitQueued = false
const fitSoon = () => {
  if (fitQueued) return
  fitQueued = true
  requestAnimationFrame(() => {
    fitQueued = false
    fitViewer()
  })
}
// The window resized, a banner or a tool opened, the legend came: fitted again.
new ResizeObserver(fitSoon).observe($('#pane'))
new ResizeObserver(fitSoon).observe($('#detail'))

/**
 * The part's picture and "Loading the part…" over the view while its model loads (PLAN UX-3); a model already
 * shown, or loaded within a moment, shows nothing (cover.js).
 */
const cover = loadCover({
  show: (shot) => {
    const s = $('#v-load-shot')
    if (shot) s.style.backgroundImage = `url("${shot}")`
    else s.removeAttribute('style')
    $('#v-loading').hidden = false
  },
  hide: () => ($('#v-loading').hidden = true),
})
const coverWhileLoading = (job) => cover.start(job.id, thumbOf(job))

/** The line under the view for each look of the part shown: { faces, deviation }. */
let notes = null
export const writeNote = () => {
  if (notes && viewer) setNote(notes[viewer.look()], true)
}
/** The line's words. look: they only say what the view shows, which the workbench leaves to its buttons (style.css). */
export function setNote(text, look = false) {
  $('#v-note').textContent = text
  $('#v-note').classList.toggle('look', look)
}

/** The scan's points were shown with the part before the scan was looked at alone. */
let scanWith = false
const scanAlone = () => $('#v-scan').checked && !$('#v-model').checked
/** The switch over the view: the looks this part has, the one shown pressed. */
export function syncLook() {
  const d = viewer?.deviation()
  const has = viewer?.has() ?? {}
  const own = d ? viewer.look() : 'faces'
  const now = scanAlone() ? 'scan' : own
  const there = { faces: has.model && !(d && !viewer.hasFaces()), deviation: has.model && Boolean(d), scan: Boolean(has.scan && has.model) }
  for (const b of document.querySelectorAll('[data-look]')) {
    b.hidden = !there[b.dataset.look]
    b.setAttribute('aria-pressed', String(b.dataset.look === now))
  }
  $('#v-look').hidden = Object.values(there).filter(Boolean).length < 2
}
/** The part by its STEP's faces, by its colours against the scan, or the scan's points alone ('scan'). */
export function showLook(look) {
  if (!viewer) return
  if (look === 'scan') {
    if (scanAlone()) return
    if (openTool === 'faces') closeTool()
    scanWith = $('#v-scan').checked && $('#v-model').checked
    $('#v-model').checked = false
    $('#v-scan').checked = true
    viewer.setVisible({ model: false, scan: true })
    return syncLook()
  }
  if (scanAlone()) {
    $('#v-model').checked = true
    $('#v-scan').checked = scanWith
    viewer.setVisible({ model: true, scan: scanWith })
    syncLook()
  }
  if (viewer.look() === look) return
  // Faces are picked on the STEP's faces only.
  if (look !== 'faces' && openTool === 'faces') closeTool()
  viewer.setLook(look)
  if (look === 'faces' && $('#v-inferred').checked) {
    $('#v-inferred').checked = false
    syncInferred(detail?.result)
  }
  showDeviation(viewer.deviation())
  writeNote()
  // A part being tried live has its faces read only when they are shown.
  if (look === 'faces') liveChanged(0)
}
for (const b of document.querySelectorAll('[data-look]')) b.onclick = () => showLook(b.dataset.look)

/** The part this load was for is no longer the one picked: what it brings is not shown (AUDIT-2026-11-30 U2). */
const passedOver = (job) => selected !== job.id

/**
 * A scan looked at before it runs (look.js): drawn as its file has it, in millimetres, with the tools that mark it —
 * Measure, Prepare and Hints — and none of a run's (the axes, the deviation, the faces).
 */
async function showBefore(job) {
  const wrap = $('#d-viewer-wrap')
  setAvail('axes', false)
  showDeviation(null)
  let got
  try {
    got = await lookOf(job)
  } catch (err) {
    if (passedOver(job)) return
    wrap.hidden = true
    wrap.classList.remove('looking')
    ;['hints', 'prepare', 'regions'].forEach((x) => setAvail(x, false))
    $('#lk-facts').textContent = err.message
    return
  }
  if (passedOver(job) || !detail || detail.job.id !== job.id) return
  // The job as the service has it once its scan is read: its tools as the look allows them.
  const now = got.facts.job
  if (looking(now)) detail.job = now
  showLookPanel(detail.job)
  if (!looking(detail.job)) return
  if (!got.shape?.length) {
    wrap.hidden = true
    wrap.classList.remove('looking')
    showHints(detail.job)
    showPrepare(detail.job)
    return
  }
  wrap.hidden = false
  wrap.classList.add('looking')
  fitViewer()
  try {
    await ensureViewer()
    if (passedOver(job)) return
    const drawn = viewer.showLook(job.id, got.facts.key, { kind: got.facts.shown.kind, shape: got.shape, mmPer: got.facts.mmPerUnit })
    if (drawn) viewer.setPreview(null)
    showSize(got.facts.sizeMm ?? undefined)
    showHintFields()
    showHints(detail.job)
    showPrepare(detail.job)
    showCalipers(detail.job)
    askParts(detail.job, `${got.facts.key}/${got.facts.units}`).catch(() => {})
    if (!drawn) return // already shown
    setMeasures([])
    setPendingPts([])
    showMeasures()
    $('#v-pick').textContent = ''
    syncLook()
    setNote(got.facts.shown.kind === 'mesh' ? t('The scan as its file has it, before anything is done to it. Turn it round: is it the right one, and all of it the part?') : t('The scan’s points as its file has them, before anything is done to them. Turn them round: is it the right scan, and all of it the part?'))
  } catch (err) {
    if (passedOver(job)) return
    setNote(t('The 3D view could not start here ({error}). The scan can still be started.', { error: err.message }))
  }
}

export async function showViewer(job, files, result) {
  cover.pick(job.id)
  if (looking(job)) return showBefore(job)
  $('#d-viewer-wrap').classList.remove('looking')
  // A replacement piece (a broken part): the whole part shown with its deviation colours, the piece over it in orange.
  const wholeName = result?.broken?.files?.stl
  const pieceFile = wholeName ? files.find((f) => /\.stl$/i.test(f.name) && f.name !== wholeName) : null
  const stl = (wholeName && files.find((f) => f.name === wholeName)) || files.find((f) => /\.stl$/i.test(f.name))
  const wrap = $('#d-viewer-wrap')
  // Only the scan to show: waiting for its axes, or to be modelled in Studio.
  const waiting = job.status === 'waiting' || job.status === 'byhand'
  const busy = job.status === 'running' || job.status === 'queued'
  notes = null
  const offTools = () => ['axes', 'hints', 'prepare', 'faces'].forEach((x) => setAvail(x, false))
  // A full run past aligning: the scan as aligned, while the part is modelled.
  if (busy) {
    offTools()
    showDeviation(null)
    if (job.status !== 'running' || !AFTER_ALIGN.includes(job.stage)) {
      // Built again or changed: the part as it was stays in the view until there is something newer to show.
      if (!wrap.hidden && lastShown === job.id && job.result && viewer?.has().model) return
      wrap.hidden = true
      return
    }
    wrap.hidden = false
    const uncover = coverWhileLoading(job)
    try {
      await ensureViewer()
      if (passedOver(job)) return uncover()
      const got = await viewer.show(job.id, null, `running-${job.started ?? job.created}`, null, null, null).finally(uncover)
      if (passedOver(job)) return
      if (got && !got.scan) wrap.hidden = true
      showSize()
      if (got) {
        $('#v-scan').checked = true
        viewer.setVisible({ model: true, scan: true })
        // Another part's measurements are not this one's.
        setMeasures([])
        setPendingPts([])
        showMeasures()
        $('#v-pick').textContent = ''
      }
      syncLook()
      setNote(t('The scan, aligned: the part is being modelled on it.'))
    } catch {
      uncover()
      if (!passedOver(job)) wrap.hidden = true
    }
    return
  }
  // A scan checked against the person's own CAD part exports nothing of it: the view shows their STEP.
  const theirs = Boolean(result?.inspect?.reference && result.deviationMap)
  // No STL written (switched off in Settings): the part by its STEP's faces.
  const byStep = !stl && !theirs && files.some((f) => f.name === result?.step?.file)
  if (!stl && !waiting && !theirs && !byStep) {
    wrap.hidden = true
    offTools()
    showDeviation(null)
    return
  }
  wrap.hidden = false
  const uncover = coverWhileLoading(job)
  try {
    await ensureViewer()
    if (passedOver(job)) return uncover()
    // Files in the scanner's coordinates: turned back into the run's axes to sit on the scan here.
    const toRun = result?.exportFrame === 'scan' && result?.frame ? toRunMatrix(result.frame) : null
    const got = await viewer.show(job.id, waiting || !stl ? null : stl.name, `${stl?.size ?? 'scan'}-${job.finished ?? ''}`, waiting ? null : (result?.deviationMap ?? null), waiting ? null : (pieceFile?.name ?? null), toRun, !waiting && (theirs || Boolean(result?.step?.file))).finally(uncover)
    // Another part picked while this one's model loaded: its tools (the axes' Build, the hints) stay the other's, or
    // "Build with these axes" on the part on screen would build this one (AUDIT-2026-11-30 U2).
    if (passedOver(job)) return
    if (got) viewer.setPreview(null)
    showSize()
    await showAxes(job)
    if (passedOver(job)) return
    showHintFields()
    showHints(job)
    showPrepare(job)
    showCalipers(job)
    showTried(job)
    // Its faces deleted or combined: of a part of its own, not a replacement piece, nor the person's own CAD part.
    setAvail('faces', !waiting && viewer.hasFaces() && Boolean(viewer.deviation()) && !result?.broken?.files && !result?.inspect)
    setAvail('named', !waiting && FINISHED.includes(job.status) && viewer.hasFaces() && Boolean(viewer.deviation()) && Boolean(result?.inspect?.verdict))
    if (!got) return // already shown
    if (lastShown !== job.id) {
      lastShown = job.id
      // Checked against the person's own part: where the scan differs from it is what was asked, and it is the scan that is off.
      viewer.setLook(theirs ? 'deviation' : 'faces')
      $('#v-inferred').checked = false
      if (scanAlone() && got.model) {
        $('#v-model').checked = true
        $('#v-scan').checked = scanWith
        viewer.setVisible({ model: true, scan: scanWith })
      }
    }
    document.dispatchEvent(new Event('part-loaded'))
    // Another part: its own measurements.
    setMeasures([])
    setPendingPts([])
    showMeasures()
    $('#v-pick').textContent = ''
    if ((got.deviation || got.faces) && !scanTouched && $('#v-scan').checked) {
      // The part's faces, or its colours, which say where the scan was: the scan's points would hide them.
      $('#v-scan').checked = false
      viewer.setVisible({ model: $('#v-model').checked, scan: false })
    } else if (!got.model && got.scan && !$('#v-scan').checked) {
      // Only the scan to see (a job waiting for its axes): its points shown, whatever the last part left the switch at.
      $('#v-scan').checked = true
      viewer.setVisible({ model: $('#v-model').checked, scan: true })
    }
    showDeviation(got.deviation)
    const ends = theirs ? [t('short of the CAD part'), t('beyond the CAD part')] : [t('scan inside the part: part too big'), t('scan outside the part: part too small')]
    $('#v-legend-ends').querySelectorAll('span').forEach((el, i) => (el.textContent = ends[i]))
    const plain = waiting
      ? t('The scan as aligned, before modelling.')
      : got.deviation
        ? t('The part coloured by its distance from the scan. Click the part to read the deviation at a point; show the scan’s points to see them coloured the same way.')
        : got.scan
          ? t('The model (solid) with the scan’s points over it: turn it round to check every side was modelled.')
          : t('The model. The scan’s points are not available for this job.')
    notes = { deviation: plain, faces: t('The part as in its STEP file: each face has a colour of its own.') }
    // By its STEP's faces alone, and they could not be read.
    if (byStep && !got.model) notes.deviation = notes.faces = t('This part has no STL (it is switched off in Settings), and its STEP could not be drawn here: only the scan’s points are shown.')
    if (pieceFile) notes.deviation = notes.faces = t('In orange, the replacement piece ({piece}), on the whole part rebuilt ({whole}), which is coloured by its distance from the scan.', { piece: pieceFile.name, whole: wholeName })
    writeNote()
    syncInferred(result)
    // The part made anew with Scan faces open: the scan's faces painted again, their buttons for the part as it is now.
    if (openTool === 'regions') showRegions().catch(() => {})
  } catch (err) {
    // A view that could not start never came to its load.
    uncover()
    if (passedOver(job)) return
    showDeviation(null)
    setNote(t('The 3D view could not start here ({error}); the pictures below show the model from every side.', { error: err.message }))
  }
}

// Settings, 3D view: the style picked, its mouse and its keys as that program
// has them (navstyles.js MOUSE_STYLES); in use once saved.
export function showMouseStyle() {
  const m = MOUSE_STYLES[styleName($('#s-mouse').value)]
  $('#s-mouse-help').textContent = t('Mouse: {how}', { how: t(m.help) })
  $('#s-mouse-keys').innerHTML = m.keys.map(([keys, what]) => `<tr><th><kbd>${esc(t(keys))}</kbd></th><td>${esc(t(what))}</td></tr>`).join('')
  $('#s-mouse-note').textContent = m.note ? t(m.note) : ''
}
$('#s-mouse').onchange = showMouseStyle
