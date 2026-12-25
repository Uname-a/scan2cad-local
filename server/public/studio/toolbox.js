// SPDX-License-Identifier: AGPL-3.0-only
// The box a tool opens in, over the view's top-left corner (STUDIO.md W21,
// W23): its name, one line on what it does, the form of its schema, and
// Preview, Cancel, OK, OK and again. A ribbon entry, any tool of the engine's
// and a feature opened again all open here; one box at a time.
//
// A preview is the feature itself, added to the part (or changed) so that it is
// built and seen; pressed again it is changed. Cancel goes back to the mark
// taken before it. A feature the engine could not build stands the same way:
// the box stays open with what was typed and why it failed, and OK tries again.

import { studioHelp } from '../guidetopics.js'
import { mark, t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { tell } from '../say.js'
import { ask, fail, notify } from '../ui.js'
import { alignForm } from './align.js'
import { referenceForm } from './referenceform.js'
import { drawAnswer } from './answer.js'
import { jobId } from './api.js'
import { COMMANDS, commandOf } from './commands.js'
import { measureForm } from './measure.js'
import { brushForm, meshForm, MESH_FORMS } from './meshform.js'
import { networkForm } from './networkform.js'
import { closeForm, fillForm, sideForm } from './closeform.js'
import { patchForm } from './patchform.js'
import { roundForm } from './roundform.js'
import { folded } from './plaintext.js'
import { variantsForm } from './variantsform.js'
import { pickTaken, schemaForm } from './form.js'
import { wantsBody } from './needsbody.js'
import { pickResolver, sharedDefs } from './formmodel.js'
import { asMeantForm } from './asmeant.js'
import { showDock } from './dock.js'
import { showShape } from './shapepanel.js'
import { aidsFor } from './formaids.js'
import { showHandle } from './handle.js'
import { holeForm, holesMade } from './holeform.js'
import { longText } from './longtext.js'
import { noteUsed } from './keys.js'
import { call, emit, featureFull, featureSchema, joinSteps, lists, on, refreshShape, session, stop, toolDef } from './session.js'
import { holdFor, sameNow } from './keyplace.js'
import { afterTool } from './another.js'
import { badlyLed } from './ledwell.js'
import { drawPlaces, leavePlaces } from './places.js'
import { $, make, picture } from './shell-ui.js'
import { kindMenu } from './regionbar.js'
import { regionLine, withRegions } from './overregions.js'
import { TAKEN, takeRegions } from './regionpick.js'
import { fitChosen, regionCommand } from './regions.js'
import { referMenu } from './refer.js'
import { hold } from './regiontools.js'
import { crossOn, cutForm } from './sketch-cut.js'
import { editSketch, initSketchEdit } from './sketch-edit.js'
import { sketchRefitForm } from './sketchrefit.js'
import { allOrNone, argsFor, changesFor, changesScan, failureOf, fieldSpokenOf, hintsFor, keepFor, nothingRead, plainly, refusalOf, schemaFor, startFor, titleOf, warningsOf } from './tool-run.js'
import { endPick, facesOf, pick, picking, viewer } from './view.js'
import { everyForm } from './everyregion.js'
import { WIZARDS, wizardForm } from './wizards.js'
import { dragPanel, standsButton } from './arrange.js'
import { focusBy, focused } from '../windows.js'
import { autoForm } from './autoform.js'
import { toolButton } from './ribbonfold.js'
import { copyForm } from './copyform.js'
import { refitForm } from './refitform.js'
import { curveForm } from './curveform.js'
import { runOf } from './curveline.js'
import { repeatForm } from './repeatform.js'
import { howOf } from './repeatmaths.js'
import { stepBox } from './stepbox.js'
import { holding, waitWith, waitingFor } from './waiting.js'

/**
 * The box open now, or null: { id?, name?, title, tip, entry, kind?, def?, editing (a feature's id) or null, schema, form,
 * mark, made, running, done (it ran, and only shows what came of it), el: its elements, own: the form of an entry that draws its own (sketch-cut.js) }. made: the feature as it stands on the part for this box, { id, sent, seq,
 * added, failed }, null while there is none. stood: the ids that failed before the change under way; others: features
 * further down the box says it broke (saysFailed).
 */
let box = null
/** Counts the boxes opened: what was awaited for one closed since is let go. */
let turn = 0
/** Where the box was put, for as long as the window is open. */
let place = null
/** When a pick last ended: the Enter that ended it is not the box's OK. */
let pickEnded = -Infinity
/** The button the keyboard went back to as the box closed, until it goes elsewhere. */
let returned = null

const host = () => $('#st-toolbox')
const quietly = (tool, args) => call(tool, args, { quiet: true })
const schemaPart = async (args) => (await quietly('reverse_feature_schema', args)).json

/** What came of an edit of the mesh, in numbers. */
const told = (r) => r.said && notify(r.said)
/**
 * The boxes that draw a form of their own, by their entry's action: form (el, { say, sync, picked }) → { ready(): whether OK
 * can be pressed, enter(): Enter with it not, make(): the engine's answer, focus(), handle?(): its handle in the view,
 * undo?(): true once what it tried on the part is taken back, for Cancel, dispose() }; ok and wait: the button's words, and why it waits; then(answer, { before }): what comes after.
 */
const OWN = {
  cut: { form: cutForm, ok: mark('Make the sketch'), wait: mark('There is no cut of the scan there yet'), then: (r, { before }) => editSketch(r.json.feature?.id ?? r.json.id, { before }) },
  ...Object.fromEntries(Object.keys(WIZARDS).map((k) => [`wizard-${k}`, { form: wizardForm(k), ok: mark('OK'), wait: mark('Nothing is built yet: pick on the scan first'), then: (r) => joinSteps(r.from, session.state.steps) }])),
  ...Object.fromEntries(MESH_FORMS.map((k) => [`mesh-${k}`, { form: meshForm(k), ok: mark('OK'), wait: mark('Something it needs is missing: a selection on the scan, a place or a size'), then: told }])),
  'sketch-refit': { form: sketchRefitForm, ok: mark('OK'), wait: mark('There is nothing here to trace again'), then: told },
  'mesh-brush': { form: brushForm, ok: mark('Done'), wait: mark('Nothing is painted yet'), then: (r) => (told(r), refreshShape()) },
  'wizard-all': { form: everyForm, ok: mark('Keep'), wait: mark('Nothing is made yet'), then: (r) => joinSteps(r.from, session.state.steps) },
  'as-meant': { form: asMeantForm, ok: mark('OK'), wait: mark('Pick faces of the scan first'), then: (r) => joinSteps(r.from, session.state.steps) },
  round: { form: roundForm, ok: mark('OK'), wait: mark('Give its numbers first'), then: () => {} },
  network: { form: networkForm, ok: mark('Keep'), wait: mark('No region is closed yet'), then: (r) => joinSteps(r.from, session.state.steps) },
  auto: { form: autoForm, ok: mark('Keep'), wait: mark('Nothing is laid out yet'), then: (r) => joinSteps(r.from, session.state.steps) },
  close: { form: closeForm, ok: mark('Keep'), wait: mark('Nothing is cut yet'), then: (r) => joinSteps(r.from, session.state.steps) },
  fill: { form: fillForm, ok: mark('Keep'), wait: mark('Click an open edge first'), then: (r) => joinSteps(r.from, session.state.steps) },
  side: { form: sideForm, ok: mark('OK'), wait: mark('Choose the pieces to keep first'), then: (r) => joinSteps(r.from, session.state.steps) },
  patch: { form: patchForm, ok: mark('OK'), wait: mark('Pick a region of the scan first'), then: () => {} },
  measure: { form: measureForm, ok: mark('Pin it'), wait: mark('Click what to measure first'), then: () => {} },
  reference: { form: referenceForm, ok: mark('OK'), wait: mark('Choose a file first'), then: (r) => (joinSteps(r.from, session.state.steps), refreshShape()) },
  copy: { form: copyForm, ok: mark('Keep'), wait: mark('Click where it goes first'), then: (r) => joinSteps(r.from, session.state.steps) },
  'refit-body': { form: refitForm, ok: mark('Keep'), wait: mark('Move it first'), then: (r) => joinSteps(r.from, session.state.steps) },
  curve: { form: curveForm, ok: mark('Keep'), wait: mark('There is no curve yet'), then: () => refreshShape() },
  repeat: { form: repeatForm, ok: mark('Make the pattern'), wait: mark('Say how many there are first'), then: () => refreshShape() },
  step: { form: stepBox, ok: mark('Save STEP'), wait: mark('Choose a body first'), then: () => {} },
  'screw-hole': { form: holeForm, ok: mark('OK'), wait: mark('Say where a hole goes first'), then: (r) => (joinSteps(r.from, session.state.steps), holesMade(r), refreshShape()) },
  variants: { form: variantsForm, ok: mark('Done'), wait: mark('The files are being made'), then: () => {} },
  align: { form: alignForm, ok: mark('OK'), wait: mark('Nothing turns the scan yet'), then: () => refreshShape() },
}

let planeDefs = null
/** A plane's shapes, which the engine leaves out of the tools that take one "as a sketch does". */
const planes = () => (planeDefs ??= sharedDefs(schemaPart, ['plane']).catch(() => ((planeDefs = null), {})))

// ---- open and close

/** The tool open now: { id | name, title, done: it ran and only shows what came of it, bare: with nothing left in it to fill in } or null. */
export const openNow = () => (box ? { ...(box.id ? { id: box.id } : { name: box.name }), title: box.title, done: Boolean(box.done), bare: Boolean(box.done) && !box.form } : null)

/** Whether the box itself says, or is about to, that this feature does not build: then nothing else in the window does. */
export function saysFailed(id) {
  if (!box) return false
  if (box.running) return Boolean(box.kind) && (box.made?.id === id || !box.stood?.has(id))
  return (box.made?.id === id && Boolean(box.made.failed)) || Boolean(box.others?.includes(id))
}

/** What the Reference tab's buttons fit, which regions and a selection on the scan can be given to whole. */
const SHAPES = { 'fit-plane': 'plane', 'fit-cylinder': 'cylinder', 'fit-cone': 'cone', 'fit-sphere': 'sphere' }
const regionButton = async (what) => (what === 'kind' ? kindMenu(toolButton('region-kind')) : regionCommand(what))

/** Open a ribbon tool's box by its id in COMMANDS; preset: fields from what is picked; from: that itself, as the view has it; seen: its faces and edges, each with its value in the form. */
export async function openCommand(id, preset = {}, from = null, seen = []) {
  let entry = commandOf(id)
  if (!entry) return
  const { over = null, ...given } = preset
  if (over && entry.over) entry = withRegions(entry, over)
  if (entry.action === 'select') return hold(entry.do)
  if (entry.action === 'refer') return (noteUsed(`c:${id}`), referMenu(entry.do, (method) => openCommand('construct', { method })))
  if (entry.action === 'region') return regionButton(entry.do).catch(fail)
  // A shape to be fitted, with triangles selected or a region picked: to those, at once.
  if (SHAPES[id] && !Object.keys(preset).length && (await fitChosen(SHAPES[id]))) return noteUsed(`c:${id}`)
  if (entry.action === 'cutaway') return (noteUsed(`c:${id}`), openCutaway())
  if (entry.action === 'dock') return (noteUsed(`c:${id}`), showDock())
  if (entry.action === 'shape') return (noteUsed(`c:${id}`), showShape(true, preset.look))
  if (entry.action === 'sketch') return (await settle()) ? (noteUsed(`c:${id}`), editSketch(preset.id)) : undefined
  await openBox({ id, entry, over, given, seen, edge: from?.type === 'edge' ? edgeOf(from) : null, title: t(entry.label), tip: t(entry.tip), icon: entry.icon, kind: entry.kind, def: entry.tool ? toolDef(entry.tool) : null, wants: wantsBody(entry) }, given)
}

/** The face an extrude opened again was pulled from, off the end of what it made; null where that is not there to see. */
function pulledFace(id, { face: { face }, extent }) {
  const by = extent.kind === 'symmetric' ? [extent.total / 2, -extent.total / 2] : [extent.to, extent.from].filter(Number.isFinite)
  return face?.dir ? (viewer()?.faceFrame(facesOf(id), { pulled: { at: face.centroid, dir: face.dir, by } }) ?? null) : null
}

/** Where an edge was picked, for the handle on it: read now, for the part may be another by the time it is asked. */
const edgeOf = (p) => viewer()?.edgeFrame(p) ?? null

/** Open any engine tool's box by its name (All tools, the search). */
export async function openTool(name, preset = {}) {
  const def = toolDef(name)
  if (def) await openBox({ name, title: titleOf(def, name), tip: def.description, icon: 'tool', def }, preset)
}

/** Open a feature again to change it: its form filled, OK changes it. */
export async function editFeature(id) {
  const row = session.state?.features.find((f) => f.id === id)
  if (!row) return
  // Changing what stands is no tool used: not among the last.
  if (row.kind === 'sketch') return (await settle()) ? editSketch(id) : undefined
  // A pattern of features: its copies on the part, to be left out by a click, as it was made.
  if (row.kind === 'pattern') {
    const full = await featureFull(id).catch(() => null)
    if (full && howOf(full)) return openBox({ name: `edit:${id}`, title: t('Edit {name}', { name: row.name }), tip: '', icon: 'repeatFeature', entry: { ...commandOf('repeat-features'), ok: mark('OK') } }, { editing: full })
  }
  // A body moved onto the scan: its faces' rows, as it was made.
  if (row.kind === 'refitBody') {
    const full = await featureFull(id).catch(() => null)
    if (full) return openBox({ name: `edit:${id}`, title: t('Edit {name}', { name: row.name }), tip: '', icon: 'refitBody', entry: { ...commandOf('refit-body'), ok: mark('OK') } }, { editing: full })
  }
  // A curve: its places on the scan, to be dragged.
  if (row.kind === 'curve') {
    const full = await featureFull(id).catch(() => null)
    if (full?.source) return openBox({ name: `edit:${id}`, title: t('Edit {name}', { name: row.name }), tip: '', icon: 'curve', entry: { ...commandOf('curve'), ok: mark('OK') } }, { editing: full })
  }
  // A network laid out by itself has no curves to change: read again, and laid out anew.
  if (row.kind === 'network') {
    const full = await featureFull(id).catch(() => null)
    const laid = full?.region?.laid
    if (laid) return openBox({ name: `edit:${id}`, title: t('Edit {name}', { name: row.name }), tip: '', icon: 'network', entry: { ...commandOf('network-auto'), ok: mark('OK') } }, { feature: id, name: row.name, way: laid.even, patches: laid.patches })
  }
  // The words and the picture of the ribbon's tool for its kind; every field is shown, for each may be what is to change.
  // An extrude along a line is Thin wall's; that is known once it is read whole.
  const thin = row.kind === 'extrude' && Boolean((await featureFull(id).catch(() => null))?.thin)
  const like = thin ? commandOf('thin-wall') : COMMANDS.find((c) => c.kind === row.kind)
  // Its edges are clicked in the box that fits one: here they are fields.
  const tip = row.kind === 'surface' ? t('Its net, how it is turned and the edges held to the faces beside them are changed here in their fields: an edge under Sides, by its number and the face it is held to. To drag and click them in the view, delete this surface and lay it anew with Fit a surface.') : ''
  await openBox({ name: `edit:${id}`, title: t('Edit {name}', { name: row.name }), tip, icon: like?.icon ?? null, like: like && { id: like.id, tab: like.tab, labels: like.labels, picks: like.picks, lists: like.lists, oneOf: like.oneOf, oneOfWhen: like.oneOfWhen, choose: like.choose, rows: like.rows, off: like.off, anew: like.prepare }, kind: row.kind, editing: id })
}

/** The view's own cutaway, by the button that opens its controls. */
function openCutaway() {
  const b = $('#st-cut')
  if (b?.getAttribute('aria-pressed') !== 'true') b?.click()
  $('#st-cut-at')?.focus()
}

/** The Review run at once, for its list of the worst places (the fit at the window's foot). */
export async function showPlaces() {
  await openCommand('review', { places: 8, picture: false })
  if (box?.entry?.id === 'review' && box.form && !box.running) await run('ok')
}

export async function closeTool() {
  if (box) await cancel()
}

/** What is previewed kept or dropped, before another tool takes its place. False: the box stays as it is. */
async function settle() {
  if (!box) return true
  if (box.running) return false
  const now = box
  if (now.made && !now.made.untouched && !now.made.failed && (await ask(t('“{name}” is only previewed. Keep it?', { name: now.title }), { ok: t('Keep it'), cancel: t('Take it back') }))) {
    if (box === now) shut()
    return true
  }
  if (box !== now) return !box
  return cancel()
}

async function openBox(spec, preset = {}) {
  if (!(await settle())) return
  const mine = ++turn
  box = { editing: null, made: null, mark: null, running: false, form: null, ...spec, back: focused() }
  const now = box
  if (!now.editing) noteUsed(now.id ? `c:${now.id}` : `t:${now.name}`)
  drawBox()
  emit('tool')
  if (OWN[spec.entry?.action]) return drawOwn(preset)
  if (spec.wants) {
    say(spec.wants)
    return now.el.foot.querySelector('button')?.focus()
  }
  say(t('Opening…'))
  try {
    let schema = now.def?.inputSchema
    let full
    if (now.kind) schema = (await featureSchema(now.kind)).schema
    if (now.editing) full = await featureFull(now.editing)
    // Pulled from a face, the engine says a sketch 0 with no regions.
    if (full?.face && !full.sketchId) for (const k of ['sketchId', 'regions']) delete full[k]
    // What is not this use's (Thin wall's outlines) is not shown, where the feature has none of it.
    if (now.like?.off) now.like.hide = now.like.off
    if (now.editing && !full) throw new Error(t('The engine does not know this feature any more.'))
    if (!now.kind && /"[^"]*plane[^"]*"/.test(JSON.stringify(Object.keys(schema?.properties ?? {})))) now.defs = await planes()
    if (mine !== turn) return
    now.schema = schemaFor(now.entry, schema ?? { type: 'object', properties: {} })
    say('')
    const wait = now.editing && waitingFor({ feature: now.editing })?.set
    drawForm(now.editing ? { value: wait ? { ...full, ...wait } : full } : { start: startFor(now.entry, preset) })
    if (now.editing) saysWhy(now, full)
    if (now.editing && now.kind === 'fillet') now.edge = viewer()?.roundFrame(facesOf(now.editing), full.radius) ?? null
    if (now.editing && now.kind === 'extrude' && full.face) now.faces = { face: pulledFace(now.editing, full) }
    if (now.editing) now.made = { id: now.editing, sent: now.form.value(), seq: session.state.seq, added: false, untouched: true }
    const waits = now.entry?.start && !Object.keys(preset).length
    if (waits) startPick()
    else focusForm()
  } catch (err) {
    if (mine === turn) complain([{ text: err.message }])
  }
  buttons()
  handle()
}

/** A feature opened that does not build: why, and at the field that is about. */
function saysWhy(now, full) {
  const row = session.state.features.find((f) => f.id === now.editing)
  if (row?.status !== 'failed' || !row.message) return
  const message = plainly(row.message)
  const path = fieldSpokenOf(message, full)
  complain([{ text: message }, ...(path ? [{ path, text: t('It does not build with this.'), bare: true }] : [])], { onIt: true })
}

/** The box away; the part as it stands stays. */
function shut() {
  if (!box) return
  const { back } = box
  const at = focusBy(host())
  const held = host().contains(at) || at === at.ownerDocument.body
  turn++
  if (picking()) endPick(null)
  leavePlaces()
  box.form?.dispose()
  box.aids?.dispose()
  box.own?.dispose()
  box = null
  handle()
  host().replaceChildren()
  emit('tool')
  const to = sameNow(back)
  if (held && to?.isConnected && to.tagName !== 'BODY') {
    to.focus({ preventScroll: true })
    // It waits while the part is built: given to it after.
    if (focusBy(to) !== to) return holdFor(to)
    returned = to
    to.addEventListener('blur', () => (returned = null), { once: true })
  }
}
/** Whether the keyboard is on a button only because a box that closed put it back there: nobody went to it. */
export const putBack = (el) => el !== null && el === returned

/** Close without keeping: a preview is taken back. False where that could not be done. */
async function cancel() {
  const now = box
  if (!now || now.running) return false
  if (picking()) endPick(null)
  if (now.made && !now.made.untouched && !session.ended) {
    if (!(await running(now, t('Taking the preview back…'), () => takeBack(now)))) return false
  }
  if (now.own?.undo && !session.ended && !(await running(now, t('Taking the preview back…'), () => now.own.undo()))) return false
  if (box === now) shut()
  return true
}

/**
 * The part as before the box's own steps. Where nothing else was done since, the engine goes back to the mark;
 * else the feature alone is taken out, or set back to what it was.
 */
async function takeBack(now, { quiet = false } = {}) {
  const { made } = now
  let r
  if (session.state.seq === made.seq && now.mark) r = await call('history_restore', { checkpoint: now.mark }, { quiet })
  else if (!session.state.features.some((f) => f.id === made.id)) r = { ok: true }
  else if (made.added) r = await call('reverse_feature_remove', { feature: made.id }, { quiet })
  else r = await call('reverse_feature_update', { feature: made.id, set: changesFor(now.entry ?? now.like, made.sent, made.first, now.schema.names?.field) }, { quiet })
  if (!r.ok) {
    complain([{ text: plainly(r.error) }])
    return false
  }
  now.made = null
  return true
}

/** The preview gone and the box still open, as it was before the first one. */
async function unpreview(now) {
  if (box !== now || now.running || !now.made || now.made.untouched) return
  const first = now.made.first ?? now.made.sent
  if (!(await running(now, t('Taking the preview back…'), () => takeBack(now))) || box !== now) return
  if (now.editing) now.made = { id: now.editing, sent: first, seq: session.state.seq, added: false, untouched: true }
  complain([])
  buttons()
  handle()
}

/** For what is read of the part as it is without the feature: a preview made or under way taken back. Whether the part is so now; that of a feature opened again never is. */
async function untouch(now) {
  if (now.editing) return false
  while (now.running && box === now) await new Promise((done) => setTimeout(done, 100))
  await unpreview(now)
  return box === now && !now.made
}

// ---- the box drawn

function drawBox() {
  const now = box
  const head = make('div', { class: 'tb-head' }, now.icon ? picture(now.icon, 18) : null, make('h2', { id: 'tb-title', text: now.title }), make('button', { class: 'ghost tb-x', 'data-help': studioHelp((now.entry ?? now.like)?.tab), 'aria-label': t('Help with this tool'), title: t('Help with this tool, in the guide') }, picture('help', 14)), standsButton('tool', 'tb-x'), make('button', { class: 'ghost tb-x', 'aria-label': t('Close'), title: t('Close (Esc)'), click: () => closeTool() }, picture('close', 14)))
  const tip = make('p', { class: 'tb-tip dim', id: 'tb-tip' })
  drawTip(tip, now.tip)
  const warn = changesScan(now.def) ? make('p', { class: 'tb-warn' }, picture('warning', 14), make('span', { text: t('This changes the scan as the tools read it. The scan as opened is kept, and is what the report measures against.') })) : null
  const form = make('div', { class: 'tb-form' })
  const said = make('div', { class: 'tb-say', role: 'status' })
  const answer = make('div', { class: 'tb-answer', hidden: true })
  const foot = make('div', { class: 'tb-foot' })
  const el = make('section', { class: 'tbox', role: 'dialog', 'aria-labelledby': 'tb-title', 'aria-describedby': now.tip ? 'tb-tip' : null }, head, make('div', { class: 'tb-body' }, now.tip ? tip : null, warn, form, said, answer), foot)
  now.el = { root: el, form, said, answer, foot }
  host().replaceChildren(el)
  drag(head)
  setPlace()
  buttons()
}

/** A long description by its first sentence, the rest on asking. */
function drawTip(p, tip = '') {
  p.append(...longText(tip))
}

/** A form of the entry's own in the box (OWN). */
function drawOwn(preset = {}) {
  const now = box
  now.own = OWN[now.entry.action].form(now.el.form, {
    preset,
    ok: () => box === now && run('ok'),
    say: (text, how) => box === now && say(text, how),
    sync: () => box === now && buttons(),
    shape: () => box === now && refreshShape(),
    picked: () => (pickEnded = performance.now()),
  })
  buttons()
  now.own.focus()
}
async function makeOwn(now) {
  if (!now.own.ready()) return now.own.enter()
  say('')
  const r = await running(now, t('Working…'), async () => {
    await setMark(now)
    return allOrNone(() => now.own.make(), { seq: () => session.state.seq, back: () => now.mark && call('history_restore', { checkpoint: now.mark }) })
  })
  if (!r || box !== now) return
  if (r.why) return say(plainly(r.why), { bad: true })
  const { mark: before } = now
  if (r.warn) {
    // Worth reading before the box goes, as for the engine's own tools (run).
    now.own.dispose()
    now.own = null
    now.done = true
    now.el.form.replaceChildren()
    say([t('Done.'), r.warn].join(' '), { warn: true })
    buttons()
    now.el.foot.querySelector('button')?.focus()
  } else shut()
  OWN[now.entry.action].then?.(r, { before })
}

function drawForm(from) {
  const now = box
  now.form?.dispose()
  now.aids?.dispose()
  now.el.form.replaceChildren()
  now.lists = lists()
  if (now.entry?.file) now.el.form.append(fileField(now))
  if (now.entry?.over && !now.editing && !now.made) {
    const held = () => Object.fromEntries(Object.entries(now.form?.value() ?? {}).filter(([k]) => k !== now.entry.over.field))
    const line = regionLine(now.over, (over) => box === now && openCommand(now.id, { ...held(), ...(over ? { over } : {}) }))
    if (line) now.el.form.append(line)
  }
  now.aids = aidsFor(now.entry ?? now.like, { kind: now.kind, anew: () => box === now && !now.running && (now.anew = true, run('preview')), editing: now.editing, form: () => now.form, stands: () => Boolean(now.made || now.running), back: () => untouch(now), edge: (e) => (now.edge = e ?? (now.made ? now.edge : null)) })
  for (const x of now.seen ?? []) now.aids?.keep?.(x.type, x)?.(x.value)
  now.seen = null
  now.form = schemaForm(now.el.form, now.schema, {
    ...from,
    ...(now.defs ? { defs: now.defs } : {}),
    hints: hintsFor(now.entry ?? now.like, t),
    lists: now.lists,
    below: now.aids?.below,
    pick: async (kind, opts) => {
      try {
        const regions = TAKEN.has(opts.wants)
        const got = await takeRegions(await pick(kind, { ...opts, regions }), opts.wants)
        now.picked = got
        if (kind === 'edge' && got) now.edge = edgeOf([got].flat().at(-1))
        return got
      } finally {
        pickEnded = performance.now()
      }
    },
    // The faces and edges of a feature that stands already are named as they were before it: by what they are like, not by their number.
    resolve: async (kind, picked) => {
      // As the view has it now: by the time the engine has answered it may have drawn another part.
      const keep = now.aids?.keep?.(kind, picked)
      const got = await pickResolver(quietly, { fingerprint: Boolean(now.made) })(kind, picked)
      if (got) keep?.(got.value)
      return got
    },
    onChange: () => changed(now),
  })
  now.at = now.form.value()
  now.aids?.changed?.()
  // As they are before this box's own step: a pattern's copies are counted on the body it copies.
  now.bodies = session.state?.bodies ?? []
  offered(now)
}

/** What the feature chosen offers the form's other fields (commands.js offers), read as it is chosen, and its places numbered in the view. */
async function offered(now) {
  if (!now.entry?.offers) return
  const held = now.form.value()
  // Read again once the part has changed: a point moved lies elsewhere.
  const of = JSON.stringify([held.feature, session.state?.seq])
  if (now.offeredOf === of) return
  now.offeredOf = of
  const got = await now.entry.offers(quietly, held).catch(() => null)
  if (!got || box !== now || !now.form || now.offeredOf !== of) return
  Object.assign(now.lists, got.lists)
  const was = focusBy(host())?.id
  now.form.redraw()
  if (was && !focusBy(host())?.closest?.('#st-toolbox')) now.form.focus()
  viewer()?.setMarks(got.marks)
}

/** A hole is drilled where its face was clicked, not in the face's middle: the place goes with the face. */
function changed(now) {
  if (box !== now || !now.form) return
  const held = now.form.value()
  const p = now.picked
  now.picked = null
  if (now.kind === 'hole' && p?.at && held.axis?.kind === 'point' && held.axis.face !== undefined && JSON.stringify(held.axis.face) !== JSON.stringify(now.at?.axis?.face)) {
    now.at = held
    now.form.set('axis.at', p.at.map((x) => Math.round(x * 1000) / 1000))
    return
  }
  if (now.kind === 'extrude') now.faces = facesKept(now, held, p)
  now.at = held
  now.done = false
  offered(now)
  if (!now.running) {
    say('')
    if (now.others?.length) (now.others = null), emit('said')
  }
  now.aids?.changed?.()
  handle()
}

/** The faces the handle stands by, as the view had them where they were picked, by the field that holds each: one let go or typed over is no longer known. */
function facesKept(now, held, p) {
  const out = {}
  for (const [path, of] of [['face', (v) => v?.face?.face], ['extent.plane', (v) => v?.extent?.plane?.face]]) {
    const is = of(held)
    if (is === undefined) continue
    if (JSON.stringify(is) === JSON.stringify(of(now.at))) out[path] = now.faces?.[path]
    else if (p?.at && p.normal && Number.isInteger(p.face)) out[path] = viewer()?.faceFrame(p.face, p)
  }
  return out
}

/** The handle in the view for the number of the box open now (handle.js), brought up to what the form holds. */
function handle() {
  const now = box
  if (now?.own) return now.own.handle?.()
  if (!now?.form || !now.kind) return showHandle(null)
  showHandle({
    kind: now.kind,
    value: now.form.value(),
    given: now.editing ? (now.made?.first ?? now.made?.sent) : null,
    built: now.made && !now.made.failed ? now.made.sent : null,
    previewed: Boolean(now.made && !now.made.untouched),
    edge: now.edge,
    faces: now.faces,
    running: () => Boolean(now.running),
    set: (path, v) => box === now && now.form?.set(path, v),
    preview: () => box === now && !now.form?.problems().length && run('preview'),
    takeBack: () => unpreview(now),
    ok: () => run('ok'),
  })
}

function fileField(now) {
  const input = make('input', { type: 'file', id: 'tb-file', accept: now.entry.file.accept })
  input.onchange = () => {
    now.file = input.files[0] ?? null
    complain([])
  }
  return make('div', { class: 'tb-file' }, make('label', { for: 'tb-file', text: t('File') }), input)
}

/** The first Pick begun, so that the next click in the view is it. */
function startPick() {
  const b = box?.el.form.querySelector('button.sf-pick')
  if (b) b.click()
  else focusForm()
}
function focusForm() {
  if (box?.entry?.file) $('#tb-file')?.focus()
  else box?.form?.focus()
  if (!host().contains(focusBy(host()))) box?.el.foot.querySelector('button.primary')?.focus()
}

/** One line under the form; bad: something is wrong. */
function say(text, { bad = false, warn = false } = {}) {
  if (!box) return
  const { said } = box.el
  said.replaceChildren(...(text ? longText(text) : []))
  said.className = `tb-say${bad ? ' bad' : warn ? ' warn' : ''}`
  // Under a long form it would be out of sight: brought up once the form has settled.
  if (text && bad) requestAnimationFrame(() => said.scrollIntoView({ block: 'nearest' }))
}
/** What is wrong, by the fields it names; what names none under the form. */
function complain(problems, { onIt = false } = {}) {
  if (!box) return
  if (box.form) {
    const told = box.form.show(problems)
    // One said at its field, where the keyboard is not: under the form they are said as they come. What was wrong before sending has the keyboard put on it.
    if (!onIt) tell(saySizes(told.map((x) => folded(x).head).join(' ')))
    if (problems.length) box.el.form.querySelector('.sf-wrong:not([hidden])')?.scrollIntoView({ block: 'nearest' })
    say('')
  } else say(problems.map((p) => p.text).join(' '), { bad: true })
}

const WORDS = { ok: mark('OK'), again: mark('OK and again'), preview: mark('Preview'), run: mark('Run') }

function buttons() {
  const now = box
  if (!now) return
  const foot = now.el.foot
  const had = foot.contains(focusBy(foot)) ? focusBy(foot).dataset.do : null
  const add = (what, words, click, more = {}) => {
    const b = make('button', { class: `small${more.primary ? ' primary' : ''}`, 'data-do': what, text: words, click, disabled: Boolean(more.off), title: more.title })
    foot.append(b)
  }
  foot.replaceChildren()
  if (now.running) {
    foot.append(make('span', { class: 'tb-busy dim' }, make('i', { class: 'tb-spin', 'aria-hidden': 'true' }), make('span', { text: now.running })))
    if (now.running !== t('Stopping…')) add('stop', t('Stop'), () => stopIt(now))
  } else if (now.own) {
    foot.append(make('span', { class: 'tb-gap' }))
    add('cancel', t('Cancel'), () => closeTool())
    const { ok, wait } = OWN[now.entry.action]
    add('ok', t(now.entry.ok ?? ok), () => run('ok'), { off: session.busy || Boolean(session.ended) || !now.own.ready(), primary: true, title: now.own.ready() ? undefined : t(wait) })
  } else if (now.entry?.action || !now.form) add('cancel', t('Close'), () => closeTool())
  else {
    // Something else is being built (an undo, a feature suppressed in the History): the box waits for it.
    const off = session.busy || Boolean(session.ended)
    const changes = now.kind || now.def?.changes
    if (now.kind && !now.entry?.draws) add('preview', t(WORDS.preview), () => run('preview'), { off, title: t('Build it and look, before keeping it') })
    foot.append(make('span', { class: 'tb-gap' }))
    add('cancel', changes ? t('Cancel') : t('Close'), () => closeTool(), { off: off && Boolean(now.made) && !now.made.untouched })
    if (now.entry?.again && changes) add('again', t(WORDS.again), () => run('again'), { off, title: t('Do it, and keep the box open for the next one') })
    add('ok', changes ? t(WORDS.ok) : t(WORDS.run), () => run('ok'), { off, primary: true })
  }
  if (had) (foot.querySelector(`[data-do="${had}"]:not(:disabled)`) ?? foot.querySelector('button:not(:disabled)'))?.focus()
}

// ---- run

/** Stop, said at once: an engine deep in a step hears it only at the step's end, or is started afresh after 20 s. */
async function stopIt(now) {
  const was = now.running
  now.running = t('Stopping…')
  buttons()
  await stop().catch((err) => {
    if (box !== now || !now.running) return
    now.running = was
    buttons()
    say(err.message, { bad: true })
  })
}

/** fn while the box waits, with a Stop. What fn answers, or false where it threw: that is said in the box. */
async function running(now, words, fn) {
  now.stood = new Set(session.state?.features.filter((f) => f.status === 'failed').map((f) => f.id))
  now.others = null
  now.running = words
  buttons()
  try {
    return await fn()
  } catch (err) {
    // The end of the session has a page of its own.
    if (box === now && err.code !== 'ended') complain([{ text: err.message }])
    return false
  } finally {
    now.running = false
    if (box === now) (buttons(), handle())
    emit('said')
  }
}

/** What is hardly meant and was not said to be, each with what goes on with it all the same. */
function slips(now, how) {
  const about = { size: partSize(), bodies: now.bodies, parameters: session.state?.parameters, was: now.editing ? (now.made?.first ?? now.made?.sent) : null, fused: !now.bodies.some((b) => Math.floor(b.id) === now.editing) }
  now.meant ??= new Set()
  return now.form.slips(about).filter((x) => x.stop || !now.meant.has(x.key)).map(({ path, text, key, stop: no }) => ({
    path,
    text,
    bare: true,
    go: no ? null : () => {
      now.meant.add(key)
      now.el.foot.querySelector(`[data-do="${how}"]`)?.focus()
      run(how)
    },
  }))
}
/** The part's largest side, mm: the scan's, which no slip made; without one the bodies'. */
function partSize() {
  const { scan, bodies } = session.state ?? {}
  const sides = scan?.bounds ? [scan.bounds] : (bodies ?? []).map((b) => b.bounds).filter(Boolean)
  return Math.max(0, ...sides.flatMap((b) => b.max.map((v, i) => v - b.min[i])))
}

async function run(how) {
  const now = box
  if (!(now?.form || now?.own) || now.running) return
  if (session.busy) return
  if (now.own) {
    if (picking()) endPick(null)
    return makeOwn(now)
  }
  // What is picked already counts, though the pick was not ended first.
  if (!(await pickTaken(now.form, { picking, endPick }))) return
  if (box !== now || now.running || !now.form || session.busy) return
  if (now.entry?.file && !now.file) return complain([{ text: t('Choose the file first.') }])
  now.form.putRight()
  const problems = now.form.problems()
  const wrong = problems.length ? problems : slips(now, how)
  complain(wrong, { onIt: true })
  if (wrong.length) {
    now.el.form.querySelector('[aria-invalid="true"]')?.focus()
    return
  }
  // With the rebuild held, a change to what stands waits for the others.
  if (holding() && now.editing && now.made?.untouched) {
    if (how === 'preview') return say(t('The rebuild is held: OK puts this with the changes that wait.'), { warn: true })
    const set = changesFor(now.like, now.made.sent, now.form.value(), now.schema.names?.field)
    if (Object.keys(set).length) waitWith('reverse_feature_update', { feature: now.editing, set })
    return shut()
  }
  drawResult(now, null)
  now.done = false
  const r = await running(now, how === 'preview' ? t('Building…') : t('Working…'), async () => {
    const got = await (now.kind ? build(now) : runTool(now))
    now.others = (got?.json?.failed ?? []).map((f) => f.id).filter((id) => id !== now.made?.id)
    return got
  })
  if (!r || box !== now) return
  if (r.stopped) return say(t('Stopped.'), { warn: true })
  if (!r.ok) return complain(refusalOf(r.error, now.kind ? { ...now.entry, kind: now.kind } : now.entry, Object.keys(now.schema.properties)))
  if (now.made?.failed) {
    const message = plainly(now.made.failed)
    const path = fieldSpokenOf(message, now.form.value())
    // Sections out of order come out as "not a closed solid" as well: why, where it can be told.
    const led = await badlyLed(now.kind, now.form.value(), { featureFull, runOf })
    if (box !== now) return
    return complain([{ text: message }, ...led.map((text) => ({ text })), ...(path ? [{ path, text: t('It does not build with this.'), bare: true }] : [])])
  }
  if (now.entry?.draws) {
    const { made, mark: before } = now
    shut()
    return editSketch(made.id, { before })
  }
  const warnings = [...warningsOf(r.json), ...(await badlyLed(now.kind, now.form.value(), { featureFull, runOf })), ...othersFailed(now, r.json), ...(now.note ? [now.note] : [])]
  if (box !== now) return
  // Its previews are steps of the engine's; to the person all of it is one, for one Undo.
  if (how !== 'preview' && now.kind && now.mark && now.made?.seq === session.state.seq) joinSteps(now.from, session.state.steps)
  if (how === 'preview') now.aids?.stood?.()
  if (how === 'preview') return say([t('A preview: OK keeps it, Cancel takes it back.'), now.entry?.told?.(r.json), ...warnings].filter(Boolean).join(' '), { warn: warnings.length > 0 })
  const changes = now.kind || now.def?.changes
  if (how !== 'again' || !changes) now.done = true
  if (!changes) {
    drawResult(now, r)
    return say(nothingRead(r.json, now.form.value()), { warn: true })
  }
  if (how === 'again') return next(now, r, warnings)
  if (now.entry?.answer || (!now.entry && !now.kind && hasMore(r))) {
    drawResult(now, r)
    // Something more stands on the part: the box shows what, and an OK pressed to put it away does not make another.
    if (now.another) {
      now.made = null
      noForm(now)
      buttons()
      now.el.foot.querySelector('button')?.focus()
    }
    return say([t('Done.'), ...warnings].join(' '), { warn: warnings.length > 0 })
  }
  now.made = null
  if (warnings.length) {
    // Worth reading before the box goes: it stays with that alone, and nothing left to take back.
    noForm(now)
    say([t('Done.'), ...warnings].join(' '), { warn: true })
    buttons()
    now.el.foot.querySelector('button')?.focus()
    return
  }
  shut()
}

/** The form gone from the box, which stays with what it says. */
function noForm(now) {
  now.form.dispose()
  now.form = null
  now.aids?.dispose()
  now.aids = null
  now.el.form.replaceChildren()
}

/** An answer that holds more than what was made: worth showing under a tool opened by its engine name. */
const hasMore = (r) => Boolean(r.images?.length || r.text || (r.json && typeof r.json === 'object' && Object.keys(r.json).length))

/** Features further down that this change broke, named with the engine's words. */
const othersFailed = (now, json) => (json?.failed ?? []).filter((f) => f.id !== now.made?.id).map((f) => t('“{name}” no longer builds: {why}', { name: f.name, why: plainly(f.message) }))

async function runTool(now) {
  // One that did not build stands on the part yet: gone before the next try.
  if (now.made && !(await takeBack(now, { quiet: true }))) return null
  const args = argsFor(now.entry, now.form.value())
  if (now.entry?.file) {
    args[now.entry.file.field] = await sendFile(now.file)
    args.name ??= now.file.name.replace(/\.[^.]+$/, '')
  }
  if (!now.def.changes) return call(now.def.name, args)
  const before = new Set(session.state?.features.map((f) => f.id))
  await setMark(now)
  const r = await call(now.def.name, args)
  const { another, back, held } = afterTool(r, { tool: now.def.name, before, count: session.state?.features.length ?? 0, mark: now.mark, failure: r.ok ? failureOf(r.json) : null })
  now.another = another
  // What it made and could not build is not left on the part: the box stays, to try it otherwise.
  if (back) {
    await call('history_restore', { checkpoint: now.mark })
    return { ...r, ok: false, error: back }
  }
  // Where it cannot be taken back so, it is this box’s to try again or take back, as one of its own kind is.
  if (held) now.made = { ...now.another, sent: null, seq: session.state.seq, added: true }
  return r
}

/** A file for the tool to read, put where only Studio's tools look: never among the part's scans. Its name there. */
async function sendFile(file) {
  const res = await fetch(`/api/jobs/${jobId}/studio/files/${encodeURIComponent(file.name)}`, { method: 'PUT', body: file })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? res.statusText)
  return body.name
}

/** The feature added, or changed where the box has it on the part already; an update sends only what differs. */
async function build(now) {
  const held = now.editing ? now.form.value() : argsFor({ ...now.entry, kind: now.kind }, now.form.value())
  if (now.entry?.draws) held.sketch = await crossOn(held.plane)
  const names = now.schema.names?.field
  if (now.made && !session.state.features.some((f) => f.id === now.made.id)) {
    // Undone or deleted since, from the History or with Undo.
    if (now.editing) return { ok: false, error: t('This feature is gone from the part.') }
    now.made = null
  }
  if (now.made) {
    let was = now.made.sent
    // Something else was done since (an undo, a feature suppressed): the mark would take that back too, and what the
    // feature is now is not what was sent.
    const elsewhere = now.made.seq !== session.state.seq
    if (elsewhere) {
      if (!now.made.untouched) now.mark = null
      const full = now.made.added ? null : await featureFull(now.made.id)
      if (full) was = Object.fromEntries(Object.keys({ ...was, ...held }).filter((k) => full[k] !== undefined).map((k) => [k, full[k]]))
    }
    const set = changesFor(now.entry ?? now.like, was, held, names)
    const same = !Object.keys(set).length && !now.anew
    // One that did not build before still does not: said, not called a preview.
    const asItStands = () => {
      now.made = { ...now.made, failed: failureOf({ feature: session.state.features.find((f) => f.id === now.made.id) }) }
      return { ok: true, json: null }
    }
    if (!elsewhere && same && (!now.entry?.prepare || now.made.form === JSON.stringify(now.form.value()))) return asItStands()
    // A field emptied: the engine takes no "none" for most, so a feature of this box's own is made anew.
    // So is one with something done before it (Thin wall's ends): that is done again too, by what the form holds now.
    if (now.made.added && (elsewhere || now.entry?.prepare || Object.values(set).includes(null))) {
      if (!(await takeBack(now, { quiet: true }))) return null
    } else if (same) return asItStands()
    else {
      const asked = now.anew
      now.anew = false
      await setMark(now)
      const first = now.made.first ?? now.made.sent
      const { seq } = session.state
      // What was done on the part for it before (Thin wall's ends) is done anew by what it is now; refused, neither is left.
      const back = now.like?.anew ? (await call('history_checkpoint', {})).json?.checkpoint : null
      const got = now.like?.anew ? await now.like.anew(now.form.value(), { wall: now.made.id, asked }) : null
      now.note = got?.said ?? ''
      if (got?.error) return { ok: false, error: got.error }
      if (!Object.keys(set).length) {
        // The sketch alone was changed, and that quietly: the view does not show it yet.
        if (got?.drawn) await refreshShape()
        if (session.state.seq !== seq) now.made = { ...now.made, first, seq: session.state.seq, untouched: false, failed: failureOf({ result: session.state.features.find((f) => f.id === now.made.id) }) }
        return { ok: true, json: null }
      }
      const r = await call('reverse_feature_update', { feature: now.made.id, set })
      if (!r.ok && got?.drawn) {
        await call('history_restore', { checkpoint: back }, { quiet: true })
        now.made = { ...now.made, seq: session.state.seq }
        return r
      }
      if (session.state.seq !== seq) now.made = { ...now.made, first, sent: r.ok ? held : now.made.sent, seq: session.state.seq, untouched: false, failed: r.ok ? failureOf(r.json) : now.made.failed }
      return r
    }
  }
  await setMark(now)
  now.note = ''
  if (now.entry?.prepare) {
    const got = await now.entry.prepare(now.form.value())
    if (got.error) return { ok: false, error: got.error }
    now.note = got.said ?? ''
  }
  const before = new Set(session.state.features.map((f) => f.id))
  const r = await call('reverse_feature_add', { feature: held })
  // Stopped, it may stand on the part all the same: it is this box's to change or to take back.
  const id = r.json?.feature?.id ?? session.state.features.find((f) => !before.has(f.id) && f.kind === now.kind)?.id
  // Refused, what was done before it is not left on the part.
  if (id === undefined && now.entry?.prepare) await call('history_restore', { checkpoint: now.mark }, { quiet: true })
  if (id !== undefined) now.made = { id, sent: held, first: held, form: JSON.stringify(now.form.value()), seq: session.state.seq, added: true, failed: failureOf(r.json) }
  return r
}


/** The place in the engine's history to go back to, taken before the box's first step. */
async function setMark(now) {
  if (now.made && !now.made.untouched) return
  now.from = session.state.steps
  now.mark = (await call('history_checkpoint', {})).json?.checkpoint ?? null
}

/** The form for the next one of the same: what was picked let go, the sizes kept. */
function again(now, preset) {
  const kept = keepFor(now.schema, hintsFor(now.entry, t), now.form.value())
  now.made = null
  now.mark = null
  now.file = null
  now.edge = null
  now.faces = null
  drawForm({ start: { ...startFor(now.entry, preset), ...kept } })
}
function next(now, r, warnings) {
  const name = r.json?.element?.name ?? r.json?.feature?.name ?? r.json?.dimension?.name ?? now.made?.name
  again(now, {})
  if (now.entry?.answer) drawResult(now, r)
  say([name ? t('{name} is made. Now the next one.', { name }) : t('Done. Now the next one.'), ...warnings].join(' '), { warn: warnings.length > 0 })
  buttons()
  handle()
  if (now.entry?.start) startPick()
  else focusForm()
}

/** What a review says to a program that works towards a target: only the copy has it. */
const FOR_PROGRAMS = ['next', 'trend', 'target']

function drawResult(now, r) {
  const { answer, root } = now.el
  answer.hidden = !r
  root.classList.toggle('has-answer', Boolean(r))
  answer.replaceChildren()
  leavePlaces()
  if (!r) return
  // The engine holds the edited mesh alone: what it says of the part there is not against the scan as opened.
  const edited = session.state?.mesh && COMPARES.test(now.def?.name ?? '')
  const review = now.entry?.id === 'review' && r.ok !== false
  const places = review && drawPlaces(answer, r.json)
  const rest = places ? answer.appendChild(make('div')) : answer
  // A change's warnings are said under its form.
  drawAnswer(rest, r, { title: now.title, leave: [...(places ? ['places', 'thisSide'] : []), ...(review ? FOR_PROGRAMS : []), ...(now.def?.changes ? ['warning', 'warnings'] : [])], lead: r.ok === false ? [] : now.entry?.lead?.(r.json, r), alone: now.entry?.alone })
  // What the answer leads to stands above it.
  const on = r.ok === false ? [] : (now.entry?.goOn?.(r.json, now.form?.value()) ?? [])
  if (on.length) rest.prepend(make('div', { class: 'cut-line' }, ...on.map((x) => make('button', { class: 'small', text: x.label, click: () => openCommand(x.id, x.preset) }))))
  if (edited && r.ok !== false) answer.prepend(make('p', { class: 'small', id: 'tb-edited', text: t('Read against the edited mesh of the scan. The report measures the part against the scan as opened.') }))
  answer.scrollIntoView({ block: 'nearest' })
}
/** Tools of the engine's that say how far the part lies from the scan. */
const COMPARES = /^(reverse_body_(review|compare|volume_compare|compare_in_deviation)|deviation_(measure|hotspots|volume))$/

// ---- where it stands

/** The box where it was dragged, held in the view; its body scrolls where it is long. */
function setPlace() {
  const el = host()
  // In a column or in the other window it stands where that has it (arrange.js).
  const room = el.closest('.st-view') && el.offsetParent
  if (!place || !room) {
    el.style.left = el.style.top = el.style.maxHeight = ''
    return
  }
  // Where the box stands over the lists (studio.css, a narrow window with the accuracy panel open), it goes no further left than they do.
  const least = getComputedStyle(room).overflowX === 'visible' ? 8 - room.offsetLeft : 0
  const left = Math.max(least, Math.min(place.left, room.clientWidth - 120))
  const top = Math.max(0, Math.min(place.top, room.clientHeight - 120))
  Object.assign(el.style, { left: `${left}px`, top: `${top}px`, maxHeight: `${room.clientHeight - top - 8}px` })
}

const drag = (head) =>
  dragPanel(head, 'tool', {
    free: (e) => {
      const el = host()
      const from = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop }
      return (m) => {
        place = { left: m.clientX - from.x, top: m.clientY - from.y }
        setPlace()
      }
    },
    // Let go over the view, it hangs by its head there; taken to a side, it is next over the view where it usually is.
    dropped: (at) => {
      const r = $('#st-view').getBoundingClientRect()
      place = at && { left: at.x - r.left - 90, top: at.y - r.top - 16 }
      setPlace()
    },
  })

// ---- keys, and what happens elsewhere

/** Binds the box to #st-toolbox. */
export function initToolbox() {
  initSketchEdit()
  addEventListener('resize', () => box && setPlace())
  // The form keeps Enter from the page; the box takes it as OK. On its way up, before the page's own keys.
  host().addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'file' || e.isComposing) return
    if (!box || picking() || performance.now() - pickEnded < 150) return
    e.preventDefault()
    e.stopPropagation()
    run('ok')
  })
  on('busy', () => box && !box.running && (buttons(), handle()))
  on('ended', () => {
    if (!box) return
    box.made = null
    shut()
  })
}
