// SPDX-License-Identifier: AGPL-3.0-only
// The feature tree: the part's numbers, changed here or asked for in words, and
// built again from them.

import { $, FINISHED, api, detail, esc, state } from './core.js'
import { dateTimeText, num, usd } from '../format.js'
import { mark, t, tn } from '../i18n.js'
import { inches, len, lenAsIs, saySizes, tu, unitWord } from '../lengths.js'
import { liveChanged, liveEnded, liveShown } from '../live.js'
import { openSketch } from '../sketcher.js'
import { dimensionStep } from '../sketchmath.js'
import { ask, notify } from '../ui.js'
import { showFaceEdits } from '../tools/faces.js'
import { isDeleted, setAsked, showFeatureStates, stateEdits } from './featureacts.js'
import { forgetFeature, syncFeature } from './featurelink.js'
import { forgetEdits, noteEdits } from './featureundo.js'
import { keepEdits, mayLetGo, offerKept } from './keptedits.js'
import { askPhotos } from './photos.js'
import { showAddFeature } from './pointing.js'
import { headGone, sayRefusal } from './refusals.js'
import { openSettings } from './settings.js'
import { setAvail } from '../tools/bar.js'
import { syncTabs, tabAvail } from './tabs.js'
import { triedWords } from '../tried.js'
import { modelNext } from '../whichmodel.js'
import { partKey } from '../unsent.js'

/** The part's features are there to change, or not: their tab, and the tools that add to them. */
function offerFeatures(on) {
  tabAvail.features = on
  setAvail('feature', on)
  setAvail('sketch', on)
}

// The feature tree: the part's numbers — parameters, each feature's
// key number, the sketches' dimensions — changed here and rebuilt by the job.
export let tree = null // { key, jobId, data }
// A feature's kind, status and key number's name, as the engine and the service (model.js) give them in English:
// said in the page's language, every kind the engine has (reverse/app/reSchemas.ts FEATURE_KINDS), not only the few
// whose code is no word (AUDIT-2026-11-30 U13). One not listed is shown as it comes.
const KIND_WORDS = {
  sketch: mark('sketch'),
  extrude: mark('extrude'),
  revolve: mark('revolve'),
  thread: mark('thread'),
  shell: mark('shell'),
  fillet: mark('round'),
  chamfer: mark('chamfer'),
  hole: mark('hole'),
  extract: mark('block'),
  gear: mark('gear'),
  cutPlane: mark('cut'),
  mirror: mark('mirror'),
  boolean: mark('combine'),
  // A sketch's lines pulled into a surface, not sheet metal.
  sheet: mark('sheet'),
  split: mark('split'),
  loft: mark('loft'),
  sweep: mark('sweep'),
  wrap: mark('wrap'),
  thicken: mark('thicken'),
  pattern: mark('pattern'),
  // Not "draft", which is a part not yet started (words.js STATUS) and translated so.
  draft: mark('face draft'),
  offsetBody: mark('offset'),
  deleteFace: mark('delete face'),
  moveFace: mark('move face'),
  moveBody: mark('move body'),
  import: mark('import'),
  surface: mark('surface'),
  extend: mark('extend'),
  fill: mark('fill'),
  replaceFace: mark('replace face'),
  splitFace: mark('split face'),
  curve: mark('curve'),
  rib: mark('rib'),
  refitBody: mark('refit body'),
  untrim: mark('untrim'),
  network: mark('freeform'),
  trim: mark('trim'),
}
const STATUS_WORDS = { failed: mark('failed'), 'rolled back': mark('rolled back'), suppressed: mark('suppressed'), 'not built': mark('not built') }
// model.js keyLabel and dimensionLabel's plain ones; "length of line 3" and the like come as they are.
const LABEL_WORDS = {
  depth: mark('depth'),
  'depth (both ways)': mark('depth (both ways)'),
  angle: mark('angle'),
  'draft angle': mark('draft angle'),
  'twist angle': mark('twist angle'),
  thickness: mark('thickness'),
  'wall thickness': mark('wall thickness'),
  radius: mark('radius'),
  distance: mark('distance'),
  diameter: mark('diameter'),
  offset: mark('offset'),
  'horizontal distance': mark('horizontal distance'),
  'vertical distance': mark('vertical distance'),
}
const wordOf = (words, s) => (words[s] ? t(words[s]) : (s ?? ''))
export const kindWord = (kind) => wordOf(KIND_WORDS, kind)
export const stateWord = (state) => wordOf(STATUS_WORDS, state)
/** The sketches changed in the sketch editor and not yet made: their steps, by the sketch's id. */
export const sketchEdits = new Map()
/** Sketches on new planes, drawn and not yet made: [{ id, plane, ops, extrude: { op, depth }, words }] (newsketch.js). */
export const newSketches = []
/** Faces deleted or combined on the part and not yet made (tools/faces.js), in the order they were: each on the part the ones before it left. */
export const faceEdits = []
const newSketchEdit = ({ plane, ops, extrude }) => ({ type: 'newsketch', plane, ops, extrude })
/** Studio has the engine, so no sketch can be opened here: said, and true. Without it the editor came up empty, the reason a line at its foot. */
export function heldByStudio() {
  if (!state.studio) return false
  const name = state.jobs.find((j) => j.id === state.studio.job)?.name ?? '?'
  notify(state.studio.job === tree?.jobId ? t('This part is open in Studio: update it or discard its changes there first.') : t('“{name}” is open in Studio: update it or discard its changes there first.', { name }), { bad: true })
  return true
}

/** A new sketch opened in the editor: one drawn already, or on a plane. had: its steps under Features, where it opens with others (keptedits.js). */
export function drawNew(of, { had } = {}) {
  if (!tree?.data || tree.busy || heldByStudio()) return
  const n = of.id ? of : { id: Math.max(0, ...newSketches.map((x) => x.id)) + 1, ops: [], extrude: { op: 'join', depth: 5 }, ...of }
  openSketch({ job: tree.jobId, sketch: { new: n.plane, id: n.id }, name: n.words, T: detail?.result?.tolerance?.T ?? 0.1, ops: n.ops, had, about: n })
}
/** What the editor leaves with: kept with the part's other changes, or let go where nothing was drawn. */
export function keepNew(n, ops) {
  const at = newSketches.findIndex((x) => x.id === n.id)
  if (!ops.length && !n.plane.scan) {
    if (at >= 0) newSketches.splice(at, 1)
    return
  }
  const kept = { ...n, ops }
  if (at >= 0) newSketches[at] = kept
  else newSketches.push(kept)
}
/** The edits with a new sketch as it stands in the editor. */
export const editsWithNew = (n, ops) => [...treeEdits().filter((e) => !(e.type === 'newsketch' && e.plane === n.plane)), newSketchEdit({ ...n, ops })]
function renderNew() {
  const busy = Boolean(tree?.busy)
  $('#tn-draw').disabled = busy
  $('#tn-list').innerHTML = newSketches
    .map(
      (n) => `<li data-new="${n.id}"><span class="fname">${esc(n.words)}</span> <select data-new-op aria-label="${esc(t('What is made of it'))}"${busy ? ' disabled' : ''}><option value="join"${n.extrude.op === 'join' ? ' selected' : ''}>${esc(t('Add'))}</option><option value="cut"${n.extrude.op === 'cut' ? ' selected' : ''}>${esc(t('Cut'))}</option></select> <input type="number" class="num" min="0.05" step="0.5" data-mm data-new-depth value="${n.extrude.depth}" aria-label="${esc(t('Depth'))}"${busy ? ' disabled' : ''}> ${unitWord()} <span class="pill">${esc(tn(n.ops.length, '{n} change in the sketch', '{n} changes in the sketch'))}</span> <button type="button" class="small ghost" data-new-open${busy ? ' disabled' : ''}>${esc(t('Edit the sketch'))}</button><button type="button" class="link" data-new-gone${busy ? ' disabled' : ''}>${esc(t('Take out'))}</button></li>`,
    )
    .join('')
}

function fieldInput({ type, id, sketch, value, number, name, unit }) {
  const attrs = `${unit === 'mm' ? 'data-mm ' : ''}data-type="${type}" data-id="${id}"${sketch !== undefined ? ` data-sketch="${sketch}"` : ''} data-orig="${esc(value)}" value="${esc(value)}"`
  return number
    ? `<input type="number" step="any" class="num" ${attrs} aria-label="${esc(number)}">`
    : `<input type="text" class="expr" spellcheck="false"${inches() ? ` data-said title="${esc(t('In inches: 0.25, 1/4 or 6.35 mm. A number inside a formula is in millimetres.'))}"` : ''} ${attrs} aria-label="${esc(name ? t('Expression of {name}', { name }) : t('expression'))}">`
}

/** A feature's number as it reads: a length in the unit chosen, an angle or a count as it is. */
const shown = (v, unit) => (unit === 'mm' ? len(v) : num(v))

function renderTree(job, data) {
  const tr = data.tree
  const provenanceOf = new Map((detail?.result?.provenance?.byFeature ?? []).map((g) => [g.feature, g]))
  $('#t-error').hidden = true
  $('#t-params').innerHTML = tr.parameters.length
    ? `<div class="params"><b class="small">${esc(t('Parameters'))}</b><ul class="params-list" aria-label="${esc(t('Parameters'))}">${tr.parameters
        .map(
          (p) =>
            `<li><span>${p.pinned ? '★ ' : ''}<b>${esc(p.name)}</b></span><span class="dim small">${esc(p.drives.length ? t('drives {what}', { what: p.drives.join(', ') }) : t('drives nothing'))}</span><span class="fval">${fieldInput({ type: 'parameter', id: p.id, value: p.expression, name: p.name, unit: p.unit })}<span class="dim small">= ${esc(shown(p.value ?? '?', p.unit))} ${esc(unitWord(p.unit ?? ''))}</span></span></li>`,
        )
        .join('')}</ul></div>`
    : ''
  const number = (f, label) =>
    f.editable
      ? `${fieldInput({ ...f, value: f.value, number: label })} ${esc(unitWord(f.unit))}`
      : `<span class="driven" title="${esc(t('Follows this expression: change its parameter'))}">= ${esc(f.expr ?? '')}</span> ${esc(shown(f.value, f.unit))} ${esc(unitWord(f.unit))}`
  $('#t-features').innerHTML = tr.features
    .map((f) => {
      // How it stands, or will: filled in by showFeatureStates, with what is asked for and not made yet.
      const status = `<span class="f-state pill" hidden></span><button type="button" class="f-back link" hidden>${esc(t('Undo'))}</button>`
      const more = `<button type="button" class="f-more ghost small eng" aria-haspopup="menu" aria-label="${esc(t('What to do with {name}', { name: f.name }))}" title="${esc(t('Suppress, delete or roll back'))}">⋯</button>`
      // Where its faces come from (provenance.js): measured, partial, inferred.
      const pv = provenanceOf.get(f.name)
      const prov = pv
        ? `<span class="prov ${pv.inferredPct >= 50 ? 'inf' : pv.backedPct >= 80 ? 'meas' : 'part'}" title="${esc(tn(pv.faces, '{n} face: {measured} measured, {partial} partial, {inferred} inferred', '{n} faces: {measured} measured, {partial} partial, {inferred} inferred', { measured: pv.measured, partial: pv.partial, inferred: pv.inferred }))}">${esc(
            pv.backedPct >= 80 && pv.inferredPct < 20
              ? t('measured {pct} %', { pct: Math.round(pv.backedPct) })
              : pv.inferredPct >= 50
                ? t('inferred {pct} %', { pct: Math.round(pv.inferredPct) })
                : t('partly measured: {backed} % within ±T, {inferred} % no scan', { backed: Math.round(pv.backedPct), inferred: Math.round(pv.inferredPct) }),
          )}</span>`
        : ''
      const label = wordOf(LABEL_WORDS, f.label)
      const value = f.value !== undefined ? `<span class="fval"><span class="dim small">${esc(label)}</span> ${number({ type: 'feature', id: f.id, ...f }, `${f.name} ${label}`)}${more}</span>` : ''
      const dims = f.dimensions?.length
        ? `<ul class="dims">${f.dimensions
            .map((d) => `<li><span>${esc(wordOf(LABEL_WORDS, d.label))}</span><span class="fval">${number({ type: 'dimension', sketch: f.id, ...d, id: d.id }, `${f.name} ${wordOf(LABEL_WORDS, d.label)}`)}</span></li>`)
            .join('')}</ul>`
        : ''
      const draw = f.kind === 'sketch' && f.status !== 'rolled back' ? `<span class="sk-row eng" data-sk-row="${esc(f.id)}"><span class="pill" hidden></span><button type="button" class="link" data-sk-back="${esc(f.id)}" hidden>${esc(t('Undo'))}</button><button type="button" class="small ghost" data-sk-open="${esc(f.id)}" aria-label="${esc(`${t('Edit the sketch')}: ${f.name}`)}">${esc(t('Edit the sketch'))}</button>${value ? '' : more}</span>` : ''
      return `<li data-feature="${esc(f.id)}"><div class="feat"><button type="button" class="fname" aria-pressed="false" title="${esc(t('Show its faces on the part'))}">${esc(f.name)}</button><span class="fkind">${esc(kindWord(f.kind))}</span>${status}${prov}${value}${draw}${value || draw ? '' : more}</div>${f.message ? `<div class="msg">${esc(saySizes(f.message))}</div>` : ''}${f.loose ? `<div class="msg warn">${esc(tn(f.loose, '{n} end of the wall no longer reaches the part: open the part in Studio, and there the wall, to carry it on anew.', '{n} ends of the wall no longer reach the part: open the part in Studio, and there the wall, to carry them on anew.'))}</div>` : ''}${dims}</li>`
    })
    .join('')
  const edits = data.edits ?? []
  $('#t-history-wrap').hidden = !edits.length && !data.canRevert
  $('#t-history').innerHTML = edits
    .map((e) => {
      const when = `<time class="dim">${esc(dateTimeText(e.at))}</time>`
      if (!e.instruction) return `<li>${when} — ${esc(saySizes(e.changes.join('; ')))}</li>`
      const turns = e.usage ? ` · ${tn(e.usage.turns, '{n} turn', '{n} turns')}${e.usage.costKnown && e.usage.cost ? ` · ${usd(e.usage.cost)}` : ''}` : ''
      return `<li>${when} — ${esc(t('asked “{instruction}”', { instruction: e.instruction }))}: ${esc(saySizes(e.changes.join('; ')))}${e.status !== 'met' ? ` <span class="pill warn">${esc(t('not fully made'))}</span>` : ''} <span class="dim">(${esc(e.model ?? '')}${esc(turns)})</span></li>`
    })
    .join('')
  $('#t-revert').hidden = !data.canRevert
  const fields = tr.parameters.length + tr.features.filter((f) => f.editable).length + tr.features.reduce((n, f) => n + (f.dimensions?.filter((d) => d.editable).length ?? 0), 0)
  tree.fields = fields
  offerFeatures((tr.features.length > 0 || tr.parameters.length > 0) && !detail?.job?.result?.inspect)
  syncTabs()
  trackChanges()
  forgetEdits()
  syncFeature()
}

/** The fields changed from what the part was built with, as edits. */
export function treeEdits() {
  const numbers = [...document.querySelectorAll('#d-tree input[data-type]')]
    // A sketch changed in the editor has its dimensions there.
    // A field emptied is no number to build with (Number('') is 0): it is not a change until something is typed in it.
    .filter((i) => i.value.trim() !== '' && i.value.trim() !== i.dataset.orig && !(i.dataset.type === 'dimension' && sketchEdits.has(Number(i.dataset.sketch))))
    // Nor one of a feature to be deleted.
    .filter((i) => i.dataset.type === 'parameter' || !isDeleted(Number(i.dataset.sketch ?? i.dataset.id)))
    .map((i) => {
      const id = Number(i.dataset.id)
      if (i.dataset.type === 'parameter') return { type: 'parameter', id, expression: i.value.trim() }
      if (i.dataset.type === 'feature') return { type: 'feature', id, value: Number(i.value) }
      // A sketch's has a number, a feature's further one its field (featurenumbers.js).
      return { type: 'dimension', sketch: Number(i.dataset.sketch), id: Number.isNaN(id) ? i.dataset.id : id, value: Number(i.value) }
    })
  return [...numbers, ...[...sketchEdits].filter(([sketch]) => !isDeleted(sketch)).map(([sketch, ops]) => ({ type: 'sketch', sketch, ops })), ...stateEdits(), ...newSketches.map(newSketchEdit), ...faceEdits]
}

export function trackChanges() {
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.classList.toggle('changed', i.value.trim() !== '' && i.value.trim() !== i.dataset.orig)
  const n = treeEdits().length
  const busy = tree?.busy
  showFaceEdits()
  $('#t-apply').disabled = busy || n === 0
  $('#t-try').disabled = busy || n === 0
  $('#t-try').hidden = $('#t-live').checked
  $('#t-discard').hidden = busy || n === 0
  $('#t-revert').disabled = busy
  for (const i of document.querySelectorAll('#d-tree input, #t-add input, #t-new input')) i.disabled = busy || (i.dataset.type === 'dimension' && sketchEdits.has(Number(i.dataset.sketch)))
  for (const row of document.querySelectorAll('[data-sk-row]')) {
    const steps = sketchEdits.get(Number(row.dataset.skRow))?.length ?? 0
    const [pill, back, open] = row.children
    pill.hidden = back.hidden = !steps
    pill.textContent = steps ? tn(steps, '{n} change in the sketch', '{n} changes in the sketch') : ''
    back.disabled = open.disabled = Boolean(busy)
  }
  showFeatureStates()
  showAddFeature()
  renderNew()
  showAskWith(busy)
  keepEdits()
  $('#t-note').textContent = busy
    ? tree?.again
      ? t('The part is being built again…')
      : tree?.asking
      ? t('The AI model is making your change…')
      : tree?.trying
        ? t('Trying your change against the scan: nothing is kept…')
        : t('Rebuilding the part with your changes…')
    : n
      ? tn(n, '{n} change: rebuilding exports the STEP and STL again and measures the part against the scan.', '{n} changes: rebuilding exports the STEP and STL again and measures the part against the scan.')
      : tree?.fields
        ? t('Change a number, then rebuild.')
        : t('Nothing here has a number to change.')
}

/** Asking for a change in words: only with an AI model set up; without one, the way to set one up. */
function showAskWith(busy) {
  const llm = state?.settings?.llm
  const hasModel = Boolean(state?.settings?.pipeline?.useLlm && llm?.model)
  // Open in Studio, a change is asked for there (studio/ask.js).
  const there = Boolean(tree && state?.studio?.job === tree.jobId)
  $('#t-ask-studio').hidden = !there
  $('#t-ask-point').hidden = there
  $('#t-ask').disabled = busy || !hasModel || there
  if (inches()) $('#t-ask').placeholder = t('Make the two mounting holes Ø1/4 in, through. Add a 1/16 in fillet on the top edges.')
  $('#t-ask-go').hidden = !hasModel || there
  $('#t-ask-go').disabled = busy || !$('#t-ask').value.trim()
  $('#t-ask-setup').hidden = hasModel || there
  $('#t-photos').hidden = !hasModel || there
  $('#t-ask-model').textContent = !hasModel || there
    ? ''
    : detail?.job?.asks
      ? ''
      : busy && tree?.asking
      ? t('The AI model is making your change…')
      : t('The AI model ({model}) makes it, checks it against the scan and exports the part again. Back to the part as built undoes it.', { model: modelNext(null, state, { change: true })?.label ?? llm.model })
}

export async function showTree(job) {
  const busy = (job.status === 'running' || job.status === 'queued') && ['edit', 'try', 'revert', 'instruction', 'model', 'review', 'export', 'verify', 'report', 'engine', 'open'].includes(job.stage) && tree?.jobId === job.id
  if (busy) {
    tree.busy = true
    // Built again, the part has no result meanwhile: a model at work then makes no change.
    tree.again = !job.result
    if (job.result && ['instruction', 'model'].includes(job.stage)) tree.asking = true
    headGone()
    trackChanges()
    return
  }
  // A cleanup (CLEANUP.md K1) has no part, so no features to ask for.
  if (!FINISHED.includes(job.status) || job.purpose === 'clean') {
    offerFeatures(false)
    tree = null
    headGone()
    forgetFeature()
    syncTabs()
    liveShown(null)
    return
  }
  const key = partKey(job, detail?.result)
  if (tree?.key === key) {
    // The same part as it was, and no longer under way: a change sent was tried only, cancelled or could not be made
    // (the part is put back as it stood, jobs.cancel). What was changed stands in its fields, to be put right.
    if (tree.busy) {
      tree.busy = false
      tree.asking = false
      tree.trying = false
      trackChanges()
      liveShown(job.id)
      sayRefusal(job, tree.errorBox ?? '#t-error')
      tree.errorBox = null
    }
    return
  }
  // Another part, or this one as changed: what was drawn on the last is made, or let go. A change refused keeps it, to be put right.
  if (tree?.jobId !== job.id || !job.error) {
    setAsked({})
    sketchEdits.clear()
    newSketches.length = 0
    faceEdits.length = 0
  }
  if (tree?.jobId !== job.id) {
    liveShown(null)
    forgetFeature()
    // What was refused while another part was shown.
    sayRefusal(job)
  } else headGone()
  // What the tools said was of the part before, or of a change made since.
  toolsSaidGone()
  tree = { key, jobId: job.id, busy: false }
  // Its lines are there before the part's features are read: they stand under the 3D view in Simple, and take their room from it.
  showAskWith(false)
  let data
  try {
    data = await api(`/api/jobs/${job.id}/model`)
  } catch (err) {
    if (tree?.key !== key) return
    $('#t-params').innerHTML = ''
    $('#t-features').innerHTML = ''
    $('#t-history-wrap').hidden = true
    $('#t-revert').hidden = true
    tree.fields = 0
    offerFeatures(false)
    syncTabs()
    trackChanges()
    $('#t-note').textContent = err.message
    return
  }
  if (tree?.key !== key) return
  tree.data = data
  renderTree(job, data)
  liveShown(job.id)
  offerKept()
}

$('#d-tree').addEventListener('input', (e) => {
  if (!e.target.matches('input[data-type]')) return
  trackChanges()
  liveChanged()
})
$('#t-discard').onclick = () => {
  $('#t-error').hidden = true
  headGone()
  for (const i of document.querySelectorAll('#d-tree input[data-type]')) i.value = i.dataset.orig
  setAsked({})
  sketchEdits.clear()
  newSketches.length = 0
  faceEdits.length = 0
  noteEdits()
  trackChanges()
  liveChanged()
}
// A sketch on a new plane (newsketch.js): on one of the part's own at a height, or on a face of the scan (tools/regions.js).
$('#tn-draw').onclick = () => {
  const axis = Number($('#tn-plane').value)
  const at = Number($('#tn-at').value) || 0
  const point = [0, 0, 0]
  point[axis] = at
  drawNew({ plane: { normal: [0, 1, 2].map((k) => (k === axis ? 1 : 0)), point, scan: $('#tn-scan').checked }, words: tu('New sketch at {axis} {at} mm', { axis: 'XYZ'[axis], at: lenAsIs(at) }) })
}
$('#tn-list').addEventListener('click', (e) => {
  const n = newSketches.find((x) => x.id === Number(e.target.closest('[data-new]')?.dataset.new))
  if (!n) return
  if (e.target.closest('[data-new-open]')) drawNew(n)
  else if (e.target.closest('[data-new-gone]')) {
    newSketches.splice(newSketches.indexOf(n), 1)
    noteEdits()
    trackChanges()
    liveChanged()
  }
})
$('#tn-list').addEventListener('change', (e) => {
  const n = newSketches.find((x) => x.id === Number(e.target.closest('[data-new]')?.dataset.new))
  if (!n) return
  if (e.target.matches('[data-new-op]')) n.extrude.op = e.target.value
  else if (Number(e.target.value) > 0) n.extrude.depth = Number(e.target.value)
  noteEdits()
  trackChanges()
  liveChanged()
})
// A sketch drawn on (ROADMAP C4; sketcher.js): its steps kept here with the numbers changed, until Update the part.
$('#t-features').addEventListener('click', (e) => {
  const open = e.target.closest('[data-sk-open]')
  const back = e.target.closest('[data-sk-back]')
  if (back) {
    sketchEdits.delete(Number(back.dataset.skBack))
    noteEdits()
    trackChanges()
    liveChanged()
  }
  if (!open || !tree?.data || heldByStudio()) return
  const id = Number(open.dataset.skOpen)
  const f = tree.data.tree.features.find((x) => x.id === id)
  const ops = sketchEdits.get(id) ?? []
  // Dimensions typed in the list go in with it, as its first steps.
  const typed = ops.length ? [] : [...document.querySelectorAll(`#d-tree input[data-type="dimension"][data-sketch="${id}"]`)].filter((i) => i.value.trim() !== i.dataset.orig && Number(i.value) > 0)
  openSketch({ job: tree.jobId, sketch: id, name: f.name, T: detail?.result?.tolerance?.T ?? 0.1, ops, first: typed.flatMap((i) => (f.dimensions.find((d) => d.id === Number(i.dataset.id))?.relation ? [dimensionStep(f.dimensions.find((d) => d.id === Number(i.dataset.id)).relation, Number(i.value))] : [])) })
})
/** The reasons beside the tools a change is asked with, gone. */
const toolsSaidGone = () => {
  for (const box of ['#t-ask-error', '#ta-error', '#f-error', '#r-error']) $(box).hidden = true
}
export async function sendTree(body, errorBox = '#t-error') {
  const jobId = tree?.jobId
  if (!jobId) return
  $(errorBox).hidden = true
  toolsSaidGone()
  headGone()
  if (!body.preview && !(await mayLetGo())) return
  tree.errorBox = errorBox
  try {
    await api(`/api/jobs/${jobId}/model`, { method: 'POST', body: JSON.stringify(body) })
    // Another part picked while it was sent: its tree is not the one being rebuilt.
    if (tree?.jobId !== jobId) return
    tree.busy = true
    tree.trying = body.preview === true
    // The change takes the engine: the live view ends with it, and comes back with the part as changed.
    liveEnded()
    trackChanges()
  } catch (err) {
    $(errorBox).textContent = err.message
    $(errorBox).hidden = false
  }
}
$('#t-apply').onclick = () => sendTree({ edits: treeEdits() })
// Tried first (ROADMAP C2; server pipeline.js runEdit preview): the change made on the saved part, measured against the
// scan, and nothing kept — its effect said, then made or left.
$('#t-try').onclick = () => sendTree({ edits: treeEdits(), preview: true })
let triedLeft = null
export function showTried(job) {
  const p = job?.preview
  const running = ['running', 'queued'].includes(job?.status)
  // A try ends with the part as it was: the tree, busy while it ran, is free again.
  if (p && !running && tree?.busy && tree.jobId === job.id) {
    tree.busy = false
    tree.trying = false
    trackChanges()
  }
  const show = Boolean(p) && !running && triedLeft !== p.at
  $('#t-tried').hidden = !show
  if (!show) return
  const { text, make } = triedWords(p)
  $('#t-tried-text').textContent = text
  $('#t-tried-make').hidden = !make
}
$('#t-tried-make').onclick = () => {
  const p = detail?.job?.preview
  if (p?.edits) sendTree({ edits: p.edits })
}
$('#t-tried-leave').onclick = () => {
  triedLeft = detail?.job?.preview?.at ?? null
  $('#t-tried').hidden = true
}
$('#t-ask').addEventListener('input', () => trackChanges())
$('#t-ask-go').onclick = async () => {
  const instruction = $('#t-ask').value.trim()
  if (!instruction) return
  tree.asking = true
  const jobId = tree.jobId
  // Its photos first (photos.js): the change names them; one refused is taken away again with them.
  let photos
  try {
    photos = await askPhotos.send(jobId, undefined, { change: true })
  } catch (err) {
    if (tree) tree.asking = false
    $('#t-ask-error').hidden = false
    return ($('#t-ask-error').textContent = err.message)
  }
  await sendTree({ instruction, ...(photos.length ? { photos } : {}) }, '#t-ask-error')
  if (tree?.busy) {
    $('#t-ask').value = ''
    askPhotos.clear()
  } else {
    if (tree) tree.asking = false
    askPhotos.unsend(jobId, photos)
  }
}
$('#t-ask-choose').onclick = () => openSettings('model')
$('#t-revert').onclick = async () => {
  if (await ask(t('Go back to the part as it was first built? Your changes to it are undone, and the STEP and STL are exported again.'))) sendTree({ revert: true }, '#t-ask-error')
}
