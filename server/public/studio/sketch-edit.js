// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor in Studio (STUDIO.md W27): the main window's own
// (../sketcher.js) over the view, the rest of the window held. Its steps are
// made in the open session at once, as the live view's server makes them
// (src/live.js): the features above the sketch held back by the rollback bar,
// a mark taken after each step, an undo being a mark gone back to.
//
// Done makes the edit one step of the part's history, so that one Undo takes it
// back, the bar where it was, and has the part built. Cancel goes back
// to the mark taken before all this, so that nothing of the edit is left, in
// the part or in its history.

import { t } from '../i18n.js'
import { dropSketch, initSketcher, openSketch, sketchKey } from '../sketcher.js'
import { edgesOnSheet } from '../sketchpart.js'
import { liesAsDrawn, nearOf, openingCut, playOp, scanCut, sheetOf, vanished } from '../sketchmath.js'
import { ask, fail, notify } from '../ui.js'
import { findAll } from '../windows.js'
import { api } from './api.js'
import { toolButton } from './ribbonfold.js'
import { call, emit, featureFull, joinSteps, on, refreshShape, save, session, together } from './session.js'
import { $, popMenu } from './shell-ui.js'
import { plainly } from './tool-run.js'
import { picked, seeThrough, setPicked, viewer } from './view.js'

/** So many steps are made one of: the engine's history holds 64, and the mark before the edit is to stay in it. */
const FOLD = 40
/** And after so many marks: the engine keeps the last 100. */
const MARKS = 80
/** The engine calls a step is made of: quick ones, given up where they never come back. */
const STEP = /^(reverse_sketch_(edit|candidates)|reverse_section_(stack|outline)|reverse_body_(section|describe))$/
/** In place of the mark before a sketch made just now, once the engine it was taken in is gone: no such mark, so Cancel takes the sketch out by hand. */
const GONE = 'gone'

/**
 * The edit open, or null: { id, name, fresh (made just now), start (the mark before all of it), bar (what puts the
 * rollback bar back), whole (the sketch as it was), mark (before the first step), done: [{ op, answer, mark }], plane,
 * pieces, none, opened, unfolded (the steps since the last fold), marks (those taken since the start's) }.
 */
let e = null
let latest = 0
/** The editor's work on the engine, one step after another. */
let work = Promise.resolve()

/** Whether the editor is open. */
export const sketching = () => Boolean(e)

/** An engine tool, nothing built after it; a refusal thrown in the engine's words, less the field it names ("add.rounds[0]: …"). */
async function tool(name, args = {}) {
  const r = await call(name, args, { quiet: true, step: STEP.test(name) })
  if (r.lost) {
    // The engine is a fresh one, with the part as it was before the edit: start() begins again, and the steps are played again.
    if (e) Object.assign(e, { start: e.fresh ? GONE : null, mark: null, done: [], unfolded: 0, marks: 0, opened: false })
    throw Object.assign(new Error(r.error), { code: 'stuck' })
  }
  if (!r.ok) throw Object.assign(new Error(plainly(r.error).replace(/^(?=\S*[.[])[\w.[\]]+: /, '')), { code: r.stopped ? 'stopped' : 'refused' })
  return r
}
const markNow = async () => {
  const mark = (await tool('history_checkpoint')).json?.checkpoint
  if (!mark) throw new Error(t('The engine has no saved point to go back to.'))
  return mark
}
const back = async (mark) => (await call('history_restore', { checkpoint: mark }, { quiet: true })).ok
const wholeNow = async (now) => (await tool('reverse_feature_list', { feature: now.id, detail: 'full' })).json

// ---- open

/**
 * Open a sketch in the editor; without its id, the one picked, the only one there is, or one chosen from a list.
 * before: the mark taken before the sketch was made, where it was made just now: Cancel then takes the sketch too.
 */
export function editSketch(id = null, { before = null } = {}) {
  if (e || session.busy || session.ended || !session.state) return
  const all = session.state.features.filter((f) => f.kind === 'sketch')
  const p = picked()
  const f = all.find((x) => x.id === (id ?? p?.id) && (id !== null || ['sketch', 'feature'].includes(p?.type))) ?? (id === null && all.length === 1 ? all[0] : null)
  if (!f && id !== null) return
  if (!f && !all.length) return notify(t('No sketch yet.'))
  if (!f) {
    const button = toolButton('sketch-edit')
    return popMenu(button ?? { x: innerWidth / 2, y: 140 }, all.map((x) => ({ label: x.name, icon: 'sketch', run: () => editSketch(x.id) })), { label: t('Edit the sketch') })
  }
  if (f.rolledBack) return notify(t('“{name}” is rolled back: bring it back first.', { name: f.name }))
  const { at, of } = session.state.rollback ?? {}
  setPicked(null)
  latest = 0
  work = Promise.resolve()
  e = { id: f.id, name: f.name, fresh: Boolean(before), start: before, bar: { to: at < of ? at : null, detail: 'none' }, done: [], unfolded: 0, marks: 0, opened: false }
  openSketch({ job: session.job, sketch: f.id, name: f.name, T: session.T, fresh: e.fresh })
}

/** The bar put just under the sketch, and what is needed to come back. saying(text): what is under way, in the editor. */
async function start(saying = () => {}) {
  const now = e
  saying(t('Saving the part as it stands, to come back to…'))
  // One that cannot be written costs what a step given up goes back to, not the edit.
  await save().catch((err) => {
    if (err.code === 'ended') throw err
  })
  saying(t('Opening the sketch…'))
  now.start ??= await markNow()
  now.whole = await featureFull(now.id)
  if (!now.whole?.sketch) throw new Error(t('The engine does not know this feature any more.'))
  // The window gone from here on, the service puts the bar back (src/studio.js sketch).
  await api('studio', { body: { action: 'sketch', sketch: { id: now.id, bar: now.bar } } })
  await tool('reverse_feature_rollback', { after: now.id, detail: 'none' })
  Object.assign(now, { mark: await markNow(), plane: now.whole.plane, pieces: now.whole.sketch.entities ?? [], none: vanished(now.whole.sketch), opened: true })
}

/** Back to the start of the edit, its two marks taken afresh, so that they stay among those the engine keeps; false where it is out of reach. A sketch made just now is not there yet at the first of them. */
async function restart(now) {
  if (!(await back(now.fresh ? now.mark : now.start))) return false
  if (!now.fresh) {
    now.start = await markNow()
    await tool('reverse_feature_rollback', { after: now.id, detail: 'none' })
  }
  now.mark = await markNow()
  Object.assign(now, { unfolded: 0, marks: 0 })
  return true
}

// ---- the steps

/** As the live session's: what of the list stands is kept, a shorter list is an undo, and of several asked for the latest is made. */
function solve({ ops, seq, cut }) {
  latest = seq
  const now = e
  const run = work.then(async () => {
    if (e !== now || seq !== latest) return { superseded: true }
    const same = (i) => JSON.stringify(now.done[i].op) === JSON.stringify(ops[i])
    let keep = 0
    while (keep < now.done.length && keep < ops.length && same(keep)) keep++
    if (keep < now.done.length) await backTo(now, keep)
    let refused = null
    for (let i = keep; i < ops.length && !refused; i++) {
      const seqWas = session.state.seq
      try {
        await step(now, ops[i])
        await fold(now)
      } catch (err) {
        if (session.ended || !['refused', 'stopped'].includes(err.code)) throw err
        refused = { at: i, why: err.message }
        // Stopped or refused half way, some of it may stand.
        if (session.state.seq !== seqWas) await backTo(now, i)
      }
    }
    const f = await wholeNow(now)
    return { sheet: sheetOf(f, now.done.at(-1)?.answer, await nearOf(tool, f)), ...(refused ? { refused } : {}), ...(cut ? { cut: await cutAt(now, cut.offset) } : {}) }
  })
  work = run.catch(() => {})
  return run
}

async function step(now, op) {
  const answer = await playOp(tool, now.id, op)
  const gone = vanished((await wholeNow(now))?.sketch).filter((id) => !now.none.includes(id))
  if (gone.length) throw Object.assign(new Error(t('This would leave a piece with no size: a line with no length, or a circle with no radius.')), { code: 'refused' })
  now.done.push({ op, answer, mark: await markNow() })
  now.unfolded++
  now.marks++
}

/** Not taken as a whole: the steps played again as they were made, from the start. */
async function replay(now) {
  const ops = now.done.map((d) => d.op)
  now.done = []
  for (const op of ops) await step(now, op)
}

/** A sketch set whole with the relations it has and no more: the engine would else hold ends that lie near each other, and move what is drawn. */
const asItIs = (sketch) => ({ ...sketch, infer: false })
/** The sketch set whole as it stands; refused where it would not lie as it was drawn. */
async function setWhole(now, sketch) {
  await tool('reverse_feature_update', { feature: now.id, set: { sketch: asItIs(sketch) } })
  if (!liesAsDrawn(sketch, (await wholeNow(now)).sketch)) throw Object.assign(new Error('the sketch would lie elsewhere'), { code: 'refused' })
}

/** The steps so far made one step of the engine's history, the sketch set as it stands. An undo past here plays them again. */
async function fold(now) {
  if (now.unfolded < FOLD && now.marks < MARKS) return
  const { sketch } = await wholeNow(now)
  if (!(await restart(now))) return
  try {
    await setWhole(now, sketch)
  } catch (err) {
    if (!(await restart(now))) throw err
    await replay(now)
    // Tried again once as many more are made, not at each.
    now.unfolded = now.marks = 0
    return
  }
  for (const d of now.done) d.mark = null
  now.done.at(-1).mark = await markNow()
}

/** The first n steps only: by the mark after them, or from the start again where that mark is folded away. Where the engine's history no longer reaches back so far, the sketch is set as it was and they are played again. */
async function backTo(now, n) {
  const kept = now.done.slice(0, n)
  const mark = kept.length ? kept.at(-1).mark : now.mark
  if (mark && (await back(mark))) {
    now.unfolded = Math.max(0, now.unfolded - (now.done.length - n))
    now.done = kept
    return
  }
  now.done = []
  if (!(await restart(now))) {
    await tool('reverse_feature_update', { feature: now.id, set: { sketch: asItIs(now.whole.sketch) } })
    now.mark = await markNow()
  }
  for (const { op } of kept) {
    await step(now, op)
    await fold(now)
  }
}

/** The scan cut on the sketch's plane, or offset mm along its normal; null: where it follows the sketch, on the plane or a little off it. */
async function cutAt(now, offset) {
  const cut = async (at) => ({ offset: at, chains: await scanCut(tool, now.plane, at) })
  if (offset !== null) return cut(offset)
  return openingCut(cut, now.plane, now.pieces, () => session.state.elements)
}

/** The part's edges as they lie on the sheet, and the part cut there (sketchpart.js): as it stood when the sketch was made. */
const partPieces = () => {
  const now = e
  const run = work.then(async () => edgesOnSheet(tool, now.plane, sheetOf(await wholeNow(now)).frame))
  work = run.catch(() => {})
  return run
}

// ---- the end

/** The part built with the sketch, and shown: its failures are said as any other's (status.js). */
const rebuild = () => refreshShape().catch((err) => err.code !== 'ended' && fail(err))

async function done(ops) {
  await work
  const now = e
  if (!ops.length && !now.fresh) return cancel()
  // A sketch made just now stays above the mark its steps begin at, the bar still down.
  if (!(await asOne(now, now.fresh ? now.mark : now.start)) || now.fresh) await tool('reverse_feature_rollback', now.bar)
  after = () => {
    // Its buttons, Extrude among them, are what comes next.
    setPicked({ type: 'sketch', id: now.id })
    rebuild()
  }
}

/** The whole edit made one step from the mark on; false where the engine would not, the steps then standing as they were made. */
async function asOne(now, from) {
  if (!now.done.length) return false
  const { sketch } = await wholeNow(now)
  if (!(await back(from))) return false
  try {
    await setWhole(now, sketch)
    return true
  } catch (err) {
    // Set whole it would lie elsewhere: its steps then, in one go and with nothing held back, as a feature held back keeps the regions it had (src/sketchedit.js).
    const calls = now.done.map(({ op }) => ({ tool: 'reverse_sketch_edit', args: { sketch: now.id, ...op, detail: 'brief' } }))
    if (!session.ended && (await back(from))) {
      const { steps } = session.state
      if ((await together(calls).catch(() => null))?.ok) return joinSteps(steps, session.state.steps), true
    }
    if (session.ended || !(await restart(now))) throw err
    await replay(now)
    return false
  }
}

async function cancel() {
  await work
  const now = e
  if (now.start && !(await back(now.start))) {
    // Past what the engine's history holds: put back by hand.
    if (now.fresh) await tool('reverse_feature_remove', { feature: now.id })
    else if (now.opened) await tool('reverse_feature_update', { feature: now.id, set: { sketch: asItIs(now.whole.sketch) } })
    await tool('reverse_feature_rollback', now.bar)
  }
  after = rebuild
}

/** What follows once the editor is away. */
let after = null

// ---- where it stands

/** What is held while the editor is open: the ribbon, the lists, and what else would change the part or lies under the editor. */
const HELD = '#st-tabs, #st-tools, #st-side, #st-grip, .st-undo, #st-search, #st-reset, #st-keep, #st-canvas, #st-cube, #st-toolbox, #st-context, .st-low, .st-top, #st-bar'
function hold(on) {
  for (const el of findAll('body')) el.classList.toggle('sketching', on)
  for (const el of findAll(HELD)) el.inert = on
  $('#sk-dlg').hidden = !on
}

/** The window's keys are the editor's while it is open: a dialog over it, a menu and the browser's own keep theirs. */
function keys(ev) {
  if (!e || document.querySelector('dialog[open]') || ev.target.closest?.('.st-pop')) return
  const inside = $('#sk-dlg').contains(ev.target)
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') ev.preventDefault()
  else if (inside) return
  else if (ev.key !== 'Tab' && !(['Enter', ' '].includes(ev.key) && ev.target.closest?.('button, a'))) sketchKey(ev)
  ev.stopPropagation()
}

export function initSketchEdit() {
  initSketcher({
    ask: (text, how) => ask(text, how),
    open: start,
    solve,
    done,
    cancel,
    partPieces,
    // Not waited for: a report without them is still right about the part.
    chosen: (sketch, chosen) => chosen.length && api('chosen', { body: { sketch, chosen } }).catch(() => {}),
    show: () => {
      hold(true)
      $('#sk-sheet').focus({ preventScroll: true })
      emit('tool')
    },
    hide: () => hold(false),
    closed: () => {
      e = null
      if (!session.ended) api('studio', { body: { action: 'sketch', sketch: null } }).catch(() => {})
      const then = after
      after = null
      viewer()?.canvas.focus?.()
      emit('tool')
      if (!session.ended) then?.()
    },
    scan: {
      ui: async () => (await api('/api/state')).settings?.ui,
      keep: (ui) => api('/api/settings', { body: { ui } }),
      through: seeThrough,
    },
  })
  document.addEventListener('keydown', keys, true)
  // What the editor does not take of the keys pressed in it is not the window's either.
  $('#sk-dlg').addEventListener('keydown', (ev) => ev.stopPropagation())
  on('ended', () => e && dropSketch())
}
