// SPDX-License-Identifier: AGPL-3.0-only
// A run gone on with after the engine's page froze under it (pagewatch.js,
// STUDIO.md W68, W88): from its checkpoint, on a fresh page, up to three times;
// the next freeze in the same run ends it, said plainly, its checkpoint kept to
// pick up from. After the first, the page runs without the script compiler's
// top tier, which is what froze it (engine.js afterFreeze).
// A change to a finished part goes on the same way, once, from what its model
// had done (pipeline.js runEdit); one of numbers is made again. A cleanup's
// mesh (cloud/meshing.js) is made again up to three times.
//
// What a model was paid before the freeze is not asked for again where the
// checkpoint holds it: the turns since the last one are (pipeline.js
// CHECKPOINT_EVERY), and what they cost stays counted, in the run's own limit,
// in the month's and in the report.

/**
 * How often each is gone on with after a freeze: the owner's word for a run (24 December 2026), each time costing it at
 * most the turns since its last save (pipeline.js CHECKPOINT_EVERY). A mesh costs time alone.
 */
export const GOES_ON = { run: 3, change: 1, mesh: 3 }

const isFrozen = (err) => err?.frozen === true

/**
 * Whether a call is known to freeze the page in this run (froze: throughFreeze's), so that one the work can do without is
 * left out and not made again: at work until its time ran out, it is too much for the engine and would be again; standing
 * still, the page hung, which a fresh one may not, until it did so twice.
 */
export const stallsIn = (froze, tool) => {
  const same = (froze ?? []).filter((f) => f.tool === tool)
  return same.some((f) => f.atWork) || same.length > 1
}

/**
 * Whether an engine call's error ends the work it was part of, whatever that call was for: cancelled, or the engine's
 * page gone. No refusal of the engine's: a step the work can do without is not to be taken for refused on it.
 */
export const isGone = (err) => err?.code === 'cancelled' || err?.code === 'page_lost'

/** For .catch() on a call the work can do without: value where the engine refused it, the error where isGone. */
export const orElse = (value) => (err) => {
  if (isGone(err)) throw err
  return value
}

/** What the person reads of a freeze, by what it was in: a run, a change to a finished part, or a cleanup's mesh. */
const WORDS = {
  run: {
    last: (tool, at) => `The engine stopped answering a fourth time in this run, during ${tool}: the run stops here.${at ? ' Its last save is kept: pick it up from there.' : ' Start it again.'}`,
    again: 'The run had not come to its first save: it starts over.',
    modelled: 'The run goes on from its last save, the modelling done.',
    turns: (n) => `The run goes on from its last save, ${n ? `after ${n} turns of modelling` : 'before modelling'}.`,
  },
  change: {
    last: (tool) => `The engine stopped answering a second time in this change, during ${tool}: the change stops here. The part is as it was.`,
    again: 'The change is made again.',
    modelled: 'The change goes on from its last save, the model’s work done.',
    turns: (n) => (n ? `The change goes on from its last save, after ${n} turns of the model’s.` : 'The model had come to no save yet: it is asked again.'),
  },
  mesh: {
    last: (tool) => `The engine stopped answering a fourth time while the mesh was made, during ${tool}: it is not made. The cleaned points are kept.`,
    again: 'The mesh is made again.',
  },
}

/**
 * attempt(ctx) with ctx as given, and again after a freeze, as often as GOES_ON says: job.resume says whether from its checkpoint or, where
 * it had not come to one, from the start. steps: the checkpoint's { read(dir), write(dir, state) }, and added(a, b),
 * two uses of a model as one. what: 'run', 'change' or 'mesh', in the words said. Each attempt is given froze: what the
 * ones before it froze in, for a step the work can do without (stallsIn).
 */
export async function throughFreeze(job, ctx, attempt, steps, what = 'run') {
  const words = WORDS[what]
  // What the model was paid: before this run, where it picks one up, and in it.
  const before = job.resume ? (steps.read(job.dir)?.usage ?? null) : null
  let used = null
  let asked = false
  const froze = []
  const note = (e, usage) => ctx.event?.(usage ? { ...e, usage } : e)
  for (let n = 1; ; n++) {
    const was = used
    try {
      return await attempt({
        ...ctx,
        // Spent in this run and no earlier: what the month's limit does not know of yet.
        spent: was?.cost ?? 0,
        froze: [...froze],
        event: (e) => {
          if (e.usage) used = was ? steps.added(was, e.usage) : e.usage
          if (e.type === 'agent') asked = true
          note(e, e.usage ? used : null)
        },
      })
    } catch (err) {
      if (!isFrozen(err) || ctx.signal?.aborted) throw err
      froze.push({ tool: err.tool, atWork: err.atWork === true })
      const at = steps.read(job.dir)
      if (n > GOES_ON[what]) throw ended(words.last(err.tool, at))
      // Without a checkpoint nothing was modelled, and the scan is prepared again; never a model asked from the start again.
      if (!at && (asked || job.handed)) throw ended(`The engine stopped answering during ${err.tool}, and this run has no save to go on from: start it again.`)
      if (at && used) steps.write(job.dir, { ...at, project: undefined, usage: steps.added(before, used) })
      job.resume = Boolean(at)
      const from = !at ? words.again : at.modelled ? words.modelled : words.turns(at.turns)
      ctx.log?.(`The engine stopped answering during ${err.tool}. It was closed and is started afresh. ${from}`)
    }
  }
}

const ended = (message) => Object.assign(new Error(message), { code: 'page_lost', frozen: true })
