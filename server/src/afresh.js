// SPDX-License-Identifier: AGPL-3.0-only
// A run gone on with after the engine's page froze under it (pagewatch.js,
// STUDIO.md W68): from its checkpoint, on a fresh page, once. A second freeze
// in the same run ends it, said plainly, its checkpoint kept to pick up from.
//
// What a model was paid before the freeze is not asked for again where the
// checkpoint holds it: the turns since the last one are (pipeline.js
// CHECKPOINT_EVERY), and what they cost stays counted, in the run's own limit,
// in the month's and in the report.

/** How often the engine may freeze under a run before it is ended: once gone on with, no more. */
const FREEZES = 2

const isFrozen = (err) => err?.frozen === true

/**
 * attempt(ctx) with ctx as given, and once more after a freeze: job.resume says whether from its checkpoint or, where
 * it had not come to one, from the start. steps: the checkpoint's { read(dir), write(dir, state) }, and added(a, b),
 * two uses of a model as one.
 */
export async function throughFreeze(job, ctx, attempt, steps) {
  // What the model was paid: before this run, where it picks one up, and in it.
  const before = job.resume ? (steps.read(job.dir)?.usage ?? null) : null
  let used = null
  let asked = false
  const note = (e, usage) => ctx.event?.(usage ? { ...e, usage } : e)
  for (let n = 1; ; n++) {
    const was = used
    try {
      return await attempt({
        ...ctx,
        // Spent in this run and no earlier: what the month's limit does not know of yet.
        spent: was?.cost ?? 0,
        event: (e) => {
          if (e.usage) used = was ? steps.added(was, e.usage) : e.usage
          if (e.type === 'agent') asked = true
          note(e, e.usage ? used : null)
        },
      })
    } catch (err) {
      if (!isFrozen(err) || ctx.signal?.aborted) throw err
      const at = steps.read(job.dir)
      if (n >= FREEZES) throw ended(`The engine stopped answering a second time in this run, during ${err.tool}: the run stops here.${at ? ' Its last save is kept: pick it up from there.' : ' Start it again.'}`)
      // Without a checkpoint nothing was modelled, and the scan is prepared again; never a model asked from the start again.
      if (!at && (asked || job.handed)) throw ended(`The engine stopped answering during ${err.tool}, and this run has no save to go on from: start it again.`)
      if (at && used) steps.write(job.dir, { ...at, project: undefined, usage: steps.added(before, used) })
      job.resume = Boolean(at)
      const from = !at ? 'The run had not come to its first save: it starts over.' : at.modelled ? 'The run goes on from its last save, the modelling done.' : `The run goes on from its last save, ${at.turns ? `after ${at.turns} turns of modelling` : 'before modelling'}.`
      ctx.log?.(`The engine stopped answering during ${err.tool}. It was closed and is started afresh. ${from}`)
    }
  }
}

const ended = (message) => Object.assign(new Error(message), { code: 'page_lost', frozen: true })
