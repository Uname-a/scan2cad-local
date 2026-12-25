// SPDX-License-Identifier: AGPL-3.0-only
// What is open in Studio's window (STUDIO.md W18, W25): the session the server
// keeps on the engine, its state as last read, the shape in the view, and the
// calls that change them. The rest of the window reads `session` and listens
// with on(); nothing here draws.
//
// One change at a time: while one runs, and until the part is built and shown
// again, session.busy is true and another change is refused. Calls that only
// read are let through; the server takes them in turn.

import { t } from '../i18n.js'
import { api, jobId } from './api.js'
import { wholeSchema } from './formmodel.js'

/**
 * What is open: live values, read them when needed.
 * state: the server's State; shape: the last /shape answer or null; busy: a change runs, or the part is being built;
 * doing: which ('open', 'undo', 'redo', 'reset', 'keep', 'shape', or a tool's name) or null; reading: calls under way
 * that only read; fitWas: the fit before the last change; shapeError: why the view could not be brought up to date, or
 * null; ended: { why, code } or null; byAi: the features the AI model or the person's agent made or changed here, by id,
 * 'model' or 'agent' (ask.js); asker: who is at it now: 'model', 'agent', 'waiting' (for the agent) or null.
 */
export const session = { job: null, name: '', T: null, state: null, tools: [], kinds: [], shape: null, busy: false, doing: null, reading: 0, fitWas: null, shapeError: null, ended: null, byAi: new Map(), asker: null, stops: 0 }

const listeners = new Map()
/**
 * Listen: 'state' (the State changed), 'shape' (a new shape is in the view), 'busy' (a call began or ended), 'ended' (the
 * session is over: { why, code }), 'picked' (what is picked changed), 'tool' (a tool's box opened or closed), 'said' (the box says that something does not build, or no longer), 'trust' (an element's ± came: trust.js). Returns a
 * function that stops listening.
 */
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event).add(fn)
  return () => listeners.get(event).delete(fn)
}

/** Tell the listeners. One that fails does not keep the others from hearing. */
export function emit(event, detail) {
  for (const fn of [...(listeners.get(event) ?? [])]) {
    try {
      fn(detail)
    } catch (err) {
      console.error(err)
    }
  }
}

/** Who shows a shape (view.js): an async function given the /shape answer. */
let show = async () => {}
export const showWith = (fn) => (show = fn)

// ---- one change at a time

const BUSY = () => t('The part is still being rebuilt: wait for it, or press Stop.')

async function changing(what, fn) {
  if (session.busy) throw Object.assign(new Error(BUSY()), { code: 'waiting' })
  session.busy = true
  session.doing = what
  emit('busy')
  try {
    return await fn()
  } catch (err) {
    throw noteEnd(err)
  } finally {
    session.busy = false
    session.doing = null
    emit('busy')
  }
}

/** The session over: said once. how: 'kept' or 'discarded' where this window ended it itself. */
function over(why, code, how = null) {
  if (session.ended) return
  session.ended = { why, code, how }
  emit('ended', session.ended)
}
/** Discard under way: { heard: the end a call still running answered meanwhile, or null }; null otherwise. */
let leaving = null
/** An error that says the session is over is taken as that, and so is the state of one that says the part was opened afresh ('lost'); it is given back to be thrown on. During Discard an end is the discard's own doing, and no loss. */
function noteEnd(err) {
  if (err.code === 'ended' && leaving) {
    leaving.heard = err
    return err
  }
  if (err.code === 'lost') take(err.state)
  if (err.code === 'ended' && session.state) over(err.message, 'ended')
  return err
}

/** A state another route of this session's answered with (regions.js). */
export const taken = (state) => take(state)

/** Steps made in the window beside the engine's (regions.js): { turn(way): whether the next step 'undo' or 'redo' is one of them, word(), step(way) }. */
let beside = null
export const stepsBeside = (steps) => (beside = steps)
/** Whether there is a step to undo or redo, and what it is. */
export const canStep = (way) => Boolean(beside?.turn(way) || session.state?.[way === 'undo' ? 'canUndo' : 'canRedo'])
export const stepWord = (way) => (beside?.turn(way) ? beside.word() : (session.state?.[way] ?? ''))

/** Several steps of the engine's that are one to the person, a wizard's: { from, to } by how many stood before and after. */
let joined = []
export function joinSteps(from, to) {
  joined = joined.filter((g) => g.to <= from)
  if (to - from > 1) joined.push({ from, to })
}
/** How far one press of undo or redo goes, or null: a step. */
const reachFrom = (way, steps) => (way === 'undo' ? joined.find((g) => g.to === steps)?.from : joined.find((g) => g.from === steps)?.to) ?? null

const failedIds = (features) => new Set(features.filter((f) => f.status === 'failed').map((f) => f.id))

function take(state) {
  if (!state) return
  session.state = state
  session.T = state.T ?? session.T
  emit('state')
}

const NOT_BUILT = 'not built'
/** The state as the last shape found it: the features it says failed, and its fit. */
function takeShape(shape) {
  const failed = new Map(shape.failed.map((f) => [f.id, f.message]))
  const was = failedIds(session.state.features)
  const features = session.state.features.map((f) => {
    if (failed.has(f.id)) return { ...f, status: 'failed', message: failed.get(f.id) || f.message }
    // Waiting to be built when the state was read (a sketch the part was turned with), and built since.
    return was.has(f.id) || (f.status === NOT_BUILT && shape.unbuilt && !shape.unbuilt.includes(f.id)) ? { ...f, status: 'ok', message: undefined } : f
  })
  session.state = { ...session.state, features, bodies: shape.bodies ?? session.state.bodies, fit: shape.fit, before: shape.before ?? session.state.before, building: false }
}

/** What the part is built from, as the state says it: the same twice, the same part. Names, elements, dimensions and sections are not of it. */
const madeOf = (s) =>
  JSON.stringify([
    s.features.map(({ name: _n, plane: _p, visible: _v, ...f }) => f),
    s.rollback,
    s.parameters.map((p) => p.value),
    s.bodies.map(({ name: _n, visible: _v, ...b }) => b),
    s.scan,
    s.mesh?.against,
  ])
/** Tools that write only beside the part: names, notes, reference geometry, dimensions. The part is not built again for them. */
const BESIDE = /^(align_system_|element_|dimension_|section_|thickness_|deviation_|flat_|view_|workspace_|reverse_(note|plan|feature_rename)|reverse_parameter_(add|rename|remove))/

/** A feature or a body given another name, and nothing else. */
const onlyNamed = (tool, args) => (tool === 'reverse_feature_update' && args.set && Object.keys(args.set).join() === 'name') || (tool === 'reverse_body_set' && !('color' in args))

/** After a change: the shape again, where the part may be another. was: the state before it. */
async function follow(was, tool = null, args = {}) {
  if (!session.state || session.ended) return
  if (was && was.seq === session.state.seq && !session.state.building && !session.shapeError) return
  const same = was && !session.state.building && madeOf(was) === madeOf(session.state)
  const named = (s) => JSON.stringify([s.features.map((f) => f.name), s.elements, s.dimensions, s.sections, s.systems, s.reference])
  // Undone or redone: beside the part only where something beside it is what changed.
  if (same && !session.shapeError && (tool ? BESIDE.test(tool) || onlyNamed(tool, args) : named(was) !== named(session.state))) return
  await shapeNow()
}

/** What a shape was measured against: 'opened' or 'edited' (measureAgainst). */
const againstOf = (shape) => shape.against ?? 'opened'
async function shapeNow() {
  session.doing = 'shape'
  emit('busy')
  try {
    const shape = await api('studio/shape', { body: {} })
    // Against the other of the scan and its edited mesh the figure is no better or worse than the last: it is another's.
    if (session.shape?.seq !== shape.seq) session.fitWas = session.shape && againstOf(session.shape) === againstOf(shape) ? (session.shape.fit ?? session.fitWas) : null
    session.shapeError = null
    takeShape(shape)
    await show(shape)
    session.shape = shape
    emit('state')
    emit('shape', shape)
    return shape
  } catch (err) {
    noteEnd(err)
    session.shapeError = err.code === 'stopped' ? t('Stopped: the view shows the part as it was before.') : err.message
    emit('state')
    return null
  }
}

// ---- open and close

/** Open the part (from: 'autosave' for the session left earlier), or take up the session open already; then the tools, then its shape. Resolves to the name of the sketch that was being edited when its window went away, or null. */
export async function open({ from } = {}) {
  Object.assign(session, { job: jobId, ended: null, state: null, shape: null, fitWas: null, shapeError: null })
  return changing('open', async () => {
    const r = await api('studio', { body: { action: 'open', ...(from ? { from } : {}) } })
    const list = await api('studio/tools')
    Object.assign(session, { tools: list.tools, kinds: list.kinds, T: r.T })
    byName.clear()
    for (const x of list.tools) byName.set(x.name, x)
    schemas.clear()
    emit('opened')
    take(r.state)
    await shapeNow()
    return r.left ?? null
  })
}

/** Update the part: the job's summary. A refusal (codes 'unchanged', 'no_solid') leaves the session open. */
export async function keep() {
  return changing('keep', async () => {
    const job = await api('studio', { body: { action: 'keep' } })
    over(null, null, 'kept')
    return job
  })
}

/** Nothing kept, the session over. Goes before a change under way, which it ends. */
export async function discard() {
  const mine = (leaving = { heard: null })
  try {
    await api('studio', { body: { action: 'discard' } }).catch((err) => {
      if (err.code !== 'ended') throw err
    })
    over(null, null, 'discarded')
  } catch (err) {
    leaving = null
    // Over all the same, though nothing said that the discard was done.
    if (mine.heard) noteEnd(mine.heard)
    throw err
  } finally {
    leaving = null
  }
}

const historyStep = (action) =>
  changing(action, async () => {
    if (beside?.turn(action)) return void (await beside.step(action))
    const was = session.state
    try {
      const to = reachFrom(action, was?.steps)
      // By the count of steps alone: read while the engine still builds, whether one can be undone is not always told.
      const more = () => to !== null && (action === 'undo' ? session.state.steps > to : session.state.steps < to)
      for (let n = 0; !n || more(); n++) {
        try {
          take((await api('studio', { body: { action } })).state)
        } catch (err) {
          // The history may reach no further back: what was undone of it stands.
          if (!n || err.code !== 'refused') throw err
          break
        }
      }
    } catch (err) {
      if (err.code === 'lost') {
        take(err.state)
        await follow(was)
      }
      throw err
    }
    await follow(was)
  })
export async function undo() {
  await historyStep('undo')
}
export async function redo() {
  await historyStep('redo')
}
export async function reset() {
  await historyStep('reset')
}

/** Stop the step under way and those behind it. What was stopped answers for itself. */
export async function stop() {
  // Work of several calls (tries.js) hears it between two of them too.
  session.stops++
  await api('studio', { body: { action: 'stop' } }).catch((err) => {
    throw noteEnd(err)
  })
}

/** The session as it stands saved beside the part, where it is not already: what the engine started afresh opens. */
export async function save() {
  await api('studio', { body: { action: 'save' } }).catch((err) => {
    throw noteEnd(err)
  })
}

/** The window is still there. Resolves to false where the session is over. */
export async function beat() {
  if (!session.state || session.ended) return false
  try {
    await api('studio', { body: { action: 'beat' } })
    return true
  } catch (err) {
    noteEnd(err)
    if (err.code !== 'ended') throw err
    return false
  }
}

/** What the AI model does here (ask.js), one change for all of it: fn is given what takes a State in, and what shows the part as it then stands. */
export const asked = (fn) =>
  changing('ask', () =>
    fn({
      taken: take,
      shown: async () => {
        await shapeNow()
        session.doing = 'ask'
        emit('busy')
      },
    }),
  )

// ---- the engine's tools

/**
 * One engine tool run: the route's answer { ok, json, text, images, error, state }. The State is taken in, and unless
 * quiet the shape is asked for again when the part changed: it is shown by the time this resolves. Never throws for an
 * engine refusal (ok false); throws when the session has ended, or nothing answers. step: one of the sketch editor's,
 * given up where the engine does not answer it in a time of its own (lost: true, the part as last saved).
 */
export async function call(tool, args = {}, { quiet = false, step = false } = {}) {
  const run = () => api('studio/call', { body: { tool, args, ...(step ? { step } : {}) } })
  // The planes along a curve with none made only tell where it runs: read, as the view does each curve it draws.
  if (toolDef(tool)?.changes === false || (tool === 'reverse_plane_along_path' && args.create === false)) {
    session.reading++
    emit('busy')
    try {
      const r = await run()
      if (r.lost) {
        take(r.state)
        // Started afresh, the engine holds the part as it was last saved: the view follows, unless a change does that.
        if (!quiet && !session.busy) refreshShape()
      }
      return r
    } catch (err) {
      throw noteEnd(err)
    } finally {
      session.reading--
      emit('busy')
    }
  }
  if (session.busy) return { ok: false, json: null, text: '', images: [], error: BUSY() }
  return changing(tool, async () => {
    const was = session.state
    const r = await run()
    take(r.state)
    // A step made after some were undone: those are gone.
    if (r.state?.steps > was?.steps) joined = joined.filter((g) => g.to <= was.steps)
    if (!quiet) await follow(was, tool, args)
    return r
  })
}

/** Changes that waited (waiting.js), sent as one and built once: { ok, error, index } as the server answers. */
export const together = (calls) =>
  changing('together', async () => {
    const was = session.state
    const r = await api('studio/together', { body: { calls } })
    take(r.state)
    if (r.state?.steps > was?.steps) joined = joined.filter((g) => g.to <= was.steps)
    await follow(was)
    return r
  })

/**
 * One edit of the scan's mesh (meshform.js): { edit, given, of, preview } as src/studiomesh.js takes them; the server's { ok,
 * json, error }. The engine's steps of it are one to undo. quiet: the shape is asked for later, by who sends it.
 */
export const meshEdit = (body, { quiet = false } = {}) =>
  changing('mesh', async () => {
    const was = session.state
    const r = await api('studio/mesh', { body })
    if (body.preview) return r
    take(r.state)
    if (r.state?.steps > was?.steps) joined = joined.filter((g) => g.to <= was.steps)
    if (!quiet) await follow(was)
    return r
  })
/** What the part is measured against from now on: 'opened', the scan as it was opened, or 'edited', its mesh as edited here. */
export const measureAgainst = (against) =>
  changing('shape', async () => {
    const was = session.state
    take((await api('studio/mesh', { body: { against } })).state)
    await follow(was)
  })

/** One variant built and written out, the part put back as it was (variantsform.js): { name, files, volume, size } or { name, error }. */
export const buildVariant = (variant) =>
  changing('variant', async () => {
    const r = await api('studio/variant', { body: variant })
    take(r.state)
    return r
  })

/** What is asked of the reference beside the part (reference.js): ask's answer, its steps one to the person; the part built again only where it went along. */
export const ofReference = (ask) =>
  changing('reference', async () => {
    const was = session.state
    const r = await ask()
    take(r.state)
    if (r.state?.steps > was?.steps) joinSteps(was.steps, r.state.steps)
    if (session.state?.features.length) await follow(was, 'deviation_reference')
    return r
  })

/** Read on the part as it stood before one of its features, and the part put back: { feature, round: { body, between } } → { read }, { feature, rays } → { hits }; or { error }. */
export const readBefore = (what) =>
  changing('before', async () => {
    const r = await api('studio/before', { body: what })
    take(r.state)
    return r
  })

/** The part as it stands, built, read and shown in the view: the /shape answer, or null where it could not be (session.shapeError says why). */
export async function refreshShape() {
  if (session.busy) return null
  return changing('shape', shapeNow)
}

const byName = new Map()
/** A tool's catalogue entry { name, group, title, description, inputSchema, changes }, or null. */
export const toolDef = (name) => byName.get(name) ?? null

const schemas = new Map()
/** What reverse_feature_add takes for a kind: { schema, example, about, what }, the definitions the engine leaves out joined in (formmodel.js wholeSchema); kept once asked. */
export async function featureSchema(kind) {
  if (!schemas.has(kind)) {
    const ask = async (args) => {
      const r = await call('reverse_feature_schema', args, { quiet: true })
      if (!r.ok) throw new Error(r.error)
      return r.json
    }
    schemas.set(kind, await wholeSchema(ask, kind))
  }
  return schemas.get(kind)
}

/** The part's things by name, for a form's choices: { sketches, bodies, features, rounds, networks, elements, parameters, sections, dimensions, systems }, each [{ id, name, kind? }]. */
export function lists() {
  const s = session.state
  const rows = (list) => (list ?? []).map(({ id, name, kind }) => ({ id, name, ...(kind ? { kind } : {}) }))
  return {
    sketches: rows(s?.features.filter((f) => f.kind === 'sketch')),
    curves: rows(s?.features.filter((f) => f.kind === 'curve')),
    // What leads a sweep, a loft or a pattern; and what cuts a body or a surface, and a face: a curve cuts a surface it lies on.
    paths: rows(s?.features.filter((f) => f.kind === 'curve' || f.kind === 'sketch')),
    cutters: rows([...(s?.bodies ?? []), ...(s?.features.filter((f) => f.kind === 'curve') ?? [])]),
    sheets: rows([...(s?.bodies.filter((b) => !b.solid) ?? []), ...(s?.features.filter((f) => f.kind === 'curve') ?? [])]),
    bodies: rows(s?.bodies),
    surfaces: rows(s?.bodies.filter((b) => !b.solid)),
    features: rows(s?.features),
    rounds: rows(s?.features.filter((f) => ['fillet', 'chamfer'].includes(f.kind))),
    networks: rows(s?.features.filter((f) => f.kind === 'network')),
    elements: rows(s?.elements),
    parameters: rows(s?.parameters),
    sections: rows(s?.sections),
    dimensions: rows(s?.dimensions),
    // By name alone, as the engine takes them; the scanner's own is always there.
    systems: [...(s?.systems ?? []).map(({ name }) => ({ id: name, name })), { id: 'scanner', name: t('The scanner’s') }],
  }
}

/** A feature whole, as reverse_feature_add takes one, with its id: reverse_feature_list { feature: id, detail: 'full' }. */
export async function featureFull(id) {
  const r = await call('reverse_feature_list', { feature: id, detail: 'full' })
  if (!r.ok) throw new Error(r.error)
  return r.json?.id === id ? r.json : (r.json?.features?.find((f) => f.id === id) ?? null)
}
