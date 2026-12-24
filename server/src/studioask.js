// SPDX-License-Identifier: AGPL-3.0-only
// A change asked for in words, in Studio (STUDIO.md W61). The AI model named
// in Settings works in the session Studio holds: on the part as it stands
// there, the person's own unsaved steps in it. Each of its calls goes the way
// a tool pressed in the window goes (studio.js call), so each change it makes
// is a step of the session's history like any other, and none reaches the
// part's files before "Update the part".
//
// One request at a time, held to the spend limit of a change, and the person
// asked before the first of a session: the service refuses it (code 'agree')
// until they have said yes to the model as it is set up. Stopped, failed or at
// its limit, what was done up to then stays.
//
//   GET  /api/jobs/:id/studio/ask?seq=&shape=      view()
//   POST /api/jobs/:id/studio/ask { text, about?, agreed? }   start(), answered at once
//
// docs/api/http.md says each field.

import fs from 'node:fs'
import path from 'node:path'
import { runAgent } from './agent.js'
import { costSource, modelLabel } from './cost.js'
import { runsHere } from './llm.js'
import { languageName, languageOf } from './locale.js'
import { configureLlm, INSTRUCTION_STEPS, instructionMessage, keyProblem, tokenLimit } from './pipeline.js'
import { inTime } from './steplimit.js'
import { StudioError } from './studio.js'

/** How long a request may be, as the main window's. */
export const ASK_CHARS = 2000
/** Requests of a session kept to be shown. */
const RUNS = 20
/** What stands before a step's line where the model made it. */
const BY = 'AI model'

/** A refusal answered with 409. */
const conflict = (code, message) => Object.assign(new StudioError(code, message), { status: 409 })
/** A person's text, without what no text holds. */
const clean = (text, most) => String(text ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, most)

/** The ids of the features a step made; where it made none, of those it changed: by the list, or as the engine names them (a parameter's). */
export function touched(was, now, named = []) {
  const before = new Map((was?.features ?? []).map((f) => [f.id, JSON.stringify(f)]))
  const list = now?.features ?? []
  const made = list.filter((f) => !before.has(f.id))
  return (made.length ? made : list.filter((f) => before.get(f.id) !== JSON.stringify(f) || named.includes(f.name))).map((f) => f.id)
}

/**
 * The session as an engine for the model's tools (agent.js engineTool): each call one of the session's own, a batch run
 * call by call, since the session takes one at a time. onCall({ tool }) before one (tool null: over), onDone({ tool, steps, was, state, json })
 * after one that changed the part: steps, how many the session then has. The steps there were before are the person's:
 * the model cannot undo past them.
 */
export function sessionEngine(studio, id, { onCall = () => {}, onDone = async () => {} } = {}) {
  const tools = studio.engine.tools
  const floor = studio.depth(id)
  const marks = new Set()
  let undone = 0
  const refused = (message) => Object.assign(new Error(message), { code: 'refused' })
  const cancelled = () => Object.assign(new Error('Cancelled'), { code: 'cancelled' })
  const changes = (tool) => studio.changes(tool)

  /** Why a step of the history is not the model's to make, or null. */
  function notYours(tool, args) {
    if (tool === 'history_undo' && studio.depth(id) <= floor) return 'There is nothing of yours to undo: the steps before are the person’s own.'
    if (tool === 'history_redo' && !undone) return 'There is nothing of yours to redo.'
    if (tool === 'history_restore' && !marks.has(args?.checkpoint)) return 'Go back only to a checkpoint you made in this change: the steps before it are the person’s own.'
    return null
  }

  async function one(tool, args, signal) {
    if (signal?.aborted) throw cancelled()
    const no = notYours(tool, args)
    if (no) throw refused(no)
    onCall({ tool })
    const was = studio.session?.state
    const at = studio.depth(id)
    let r
    try {
      r = await studio.call(id, tool, args, { by: BY })
    } catch (err) {
      // The session is over, or its page lost: nothing more can be done on the part.
      throw Object.assign(err, { code: signal?.aborted ? 'cancelled' : 'page_lost' })
    }
    onCall({ tool: null })
    if (r.stopped || signal?.aborted) throw cancelled()
    const steps = studio.depth(id)
    if (r.state && steps !== at) {
      if (tool === 'history_redo') undone = Math.max(0, undone - (steps - at))
      else undone = steps < at ? undone + (at - steps) : 0
      await onDone({ tool, steps, was, state: r.state, json: r.json })
    }
    if (!r.ok) throw refused(r.error)
    if (tool === 'history_checkpoint' && r.json?.checkpoint) marks.add(r.json.checkpoint)
    return { json: r.json, text: r.text, images: r.images }
  }

  /** As the engine's own batch answers (bananascan_batch): stopped at the first refused, a refused change taking back those before it. */
  async function batch({ calls, stopOnError = true, rollback = true }, signal) {
    const results = []
    const images = []
    let failed = null
    const mark = stopOnError && rollback && calls.some((c) => changes(c.tool)) ? (await one('history_checkpoint', {}, signal)).json?.checkpoint : null
    for (const [index, { tool, arguments: args }] of calls.entries()) {
      try {
        const r = await one(tool, args ?? {}, signal)
        results.push({ tool, ok: true, result: r.json ?? r.text })
        images.push(...(r.images ?? []))
      } catch (err) {
        if (err.code !== 'refused') throw err
        const error = { code: err.code, message: err.message }
        results.push({ tool, ok: false, error })
        if (!stopOnError) continue
        failed = { index, tool, error }
        break
      }
    }
    const out = { results, ran: results.length, of: calls.length, ...(failed ? { stopped: failed.index, failed } : {}) }
    if (failed && mark && changes(failed.tool)) {
      out.undone = (await one('history_restore', { checkpoint: mark }, signal)).json?.undone ?? []
      out.results = results.map((r) => (r.ok && changes(r.tool) ? { ...r, ok: false, undone: true } : r))
    }
    return { json: out, text: JSON.stringify(out), images }
  }

  return {
    tools,
    hasTool: (name) => tools.has(name),
    call: (tool, args = {}, { signal } = {}) => (tool === 'bananascan_batch' ? batch(args, signal) : one(tool, args, signal)),
  }
}

export class StudioAsk {
  /** configure: the model made ready to be called (pipeline.js configureLlm); a test's own. */
  constructor({ studio, jobs, settings, log = () => {}, configure = configureLlm }) {
    Object.assign(this, { studio, jobs, settings, log, configure })
    /** What each session was asked, gone with it: { agreed, runs, now }. */
    this.sessions = new WeakMap()
  }

  /**
   * The model a change would use, as Settings names it: { on, why: 'off' | 'external' | 'key' | null, problem, model, local,
   * cost: where its price comes from (cost.js costSource) }. Nothing is asked of it.
   */
  model() {
    const s = this.settings.get()
    const { provider, model } = s.llm
    const no = (why, problem = null) => ({ on: false, why, problem, model: null, local: false, cost: null })
    if (!s.pipeline.useLlm || (!model && provider !== 'external')) return no('off')
    if (provider === 'external') return no('external')
    const problem = keyProblem(this.settings, { provider, model, vision: s.llm.vision })
    if (problem) return no('key', problem)
    return { on: true, why: null, problem: null, model: modelLabel(provider, model), local: runsHere(this.settings, provider), cost: costSource(this.settings, provider, model).source }
  }

  /** What is agreed to: this model at this address, no other put in its place in Settings since. */
  #key() {
    const { provider, model } = this.settings.get().llm
    return JSON.stringify([provider, model, this.settings.baseUrlFor(provider)])
  }

  #session(id) {
    const s = this.studio.session
    if (!s || s.id !== id || s.over || !s.state) throw conflict('ended', 'This part is not open in Studio any more.')
    if (!this.sessions.has(s)) this.sessions.set(s, { agreed: null, runs: [], now: null })
    return { s, asked: this.sessions.get(s) }
  }

  /** What the window shows; seq: the State's it has already, which is not sent again. */
  view(id, { seq = null } = {}) {
    const { s, asked } = this.#session(id)
    const m = this.model()
    const room = m.on ? this.jobs.spendRoom() : { refused: null, limit: 0 }
    return {
      ...m,
      refused: room.refused,
      limit: room.limit,
      tokens: tokenLimit(this.settings.get()),
      agreed: m.on && asked.agreed === this.#key(),
      running: Boolean(asked.now),
      // undone: since, by the person: the session's step at its place is another, or none.
      runs: asked.runs.map(({ steps, ...r }) => ({ ...r, steps: steps.map(({ at, ...x }) => ({ ...x, undone: s.steps[at - 1] !== `${BY}: ${x.line}` })) })),
      seq: s.state.seq,
      shape: s.shape?.answer.seq ?? null,
      ...(seq === s.state.seq ? {} : { state: s.state }),
    }
  }

  /** Whether the model is at work on the part, and the person's own changes wait for it. */
  working(id) {
    const s = this.studio.session
    return Boolean(s && s.id === id && this.sessions.get(s)?.now)
  }

  /** Refuse a change of the person's, or the end of the session, while the model works. */
  hold(id) {
    if (this.working(id)) throw conflict('asking', 'The AI model is working on the part: wait for it, or press Stop.')
  }

  /** Ask for a change: text, the person's words; about: what they have picked, in words; agreed: they said yes to the model being used. The view, its run begun. */
  start(id, { text, about = '', agreed = false } = {}) {
    const { s, asked } = this.#session(id)
    const words = clean(text, Infinity)
    if (!words) throw new StudioError('bad', 'Say what to change.')
    if (words.length > ASK_CHARS) throw new StudioError('bad', `Keep the instruction under ${ASK_CHARS} characters.`)
    this.hold(id)
    if (s.sketch) throw conflict('sketch', 'A sketch is open: press Done or Cancel there first.')
    const m = this.model()
    if (!m.on) throw conflict('model', m.why === 'external' ? 'The AI model is set to your own agent: choose one the app can call in Settings → AI model.' : (m.problem ?? 'No AI model is set up: choose one in Settings → AI model.'))
    const room = this.jobs.spendRoom()
    if (room.refused) throw conflict('limit', room.refused)
    if (agreed === true) asked.agreed = this.#key()
    if (asked.agreed !== this.#key()) throw conflict('agree', `Say yes first to ${m.model} being used.`)
    const run = { id: (asked.runs.at(-1)?.id ?? 0) + 1, text: words, model: m.model, at: new Date().toISOString(), status: 'running', doing: null, said: '', error: null, assumptions: [], before: s.fit, fit: s.fit, turns: 0, cost: 0, costKnown: true, limit: room.limit, steps: [] }
    asked.runs = [...asked.runs, run].slice(-RUNS)
    const ac = new AbortController()
    asked.now = { run, ac }
    asked.now.done = this.#work(s, run, AbortSignal.any([ac.signal, s.abort.signal]), clean(about, 400)).finally(() => (asked.now = null))
    return this.view(id)
  }

  /** The model stopped, whatever it was at; the engine's own step is Studio's to stop. */
  stop(id) {
    const s = this.studio.session
    const now = s?.id === id ? this.sessions.get(s)?.now : null
    now?.ac.abort()
    return Boolean(now)
  }

  /** What the model is told: the change as asked of any finished part, on the part as it stands in Studio. */
  #context(s, run, about, maxSteps) {
    const job = this.jobs.get(s.id)
    let result = {}
    try {
      result = JSON.parse(fs.readFileSync(path.join(s.dir, 'result.json'), 'utf8'))
    } catch {
      /* a scan with no part yet may have none */
    }
    const { state } = s
    const { target: _target, ...review } = result.review ?? {}
    const now = { ...result, tolerance: { ...result.tolerance, T: s.T }, review: { ...review, withinT: s.fit?.withinT, rms: s.fit?.rms }, edits: [...(result.edits ?? []), ...(state.did.length ? [{ changes: state.did }] : [])] }
    return [
      'The part is open in Studio, the person’s own window for editing it, and they are watching. You work on it as it stands there, their unsaved steps in it. Each change you make is a step they see, and can edit, suppress or undo afterwards; nothing is exported or kept when you finish, they decide that. Never undo what was there before you.',
      s.byHand ? 'This is a scan the person is modelling by hand from the start: there may be no body yet. Then do the one thing asked, and skip the checks that need a solid.' : '',
      about ? `The person has picked in the view: ${about}. "This" and "here" mean that.` : '',
      '',
      instructionMessage({ job, result: now, tree: state.tree, instruction: run.text, maxSteps }),
    ]
      .filter((l, i) => l || i === 3)
      .join('\n')
  }

  async #work(s, run, signal, about) {
    const { id } = s
    const job = this.jobs.get(id)
    const log = (text, extra) => this.jobs.log(id, text, extra)
    let usage = null
    // The part shown and measured after a step: beside the model's thinking, its next call waiting behind it.
    let looking = Promise.resolve()
    const look = (step = null) => {
      looking = this.studio.shape(id).then(
        ({ fit, solid }) => {
          run.fit = fit
          if (step) Object.assign(step, { fit, solid })
        },
        () => {},
      )
    }
    const engine = sessionEngine(this.studio, id, {
      onCall: ({ tool }) => (run.doing = tool?.startsWith('history_') ? null : tool),
      onDone: async ({ tool, steps, was, state, json }) => {
        // Taken back by the model itself: not among what it did.
        run.steps = run.steps.filter((x) => x.at <= steps)
        if (!/^history_/.test(tool)) {
          const step = { at: steps, tool, line: state.did.at(-1)?.replace(`${BY}: `, '') ?? tool, features: touched(was, state, Array.isArray(json?.changed) ? json.changed : []), fit: null, solid: null }
          run.steps.push(step)
          look(step)
        } else look(run.steps.at(-1))
      },
    })
    const end = (status, more = {}) => Object.assign(run, { status, doing: null, ...more })
    try {
      const st = this.settings.get()
      const maxSteps = Math.max(5, Math.min(INSTRUCTION_STEPS, st.llm.maxSteps || INSTRUCTION_STEPS))
      log(`Asking ${run.model} in Studio: "${run.text}"`)
      const chosen = await inTime(this.configure(this.settings, { log, warn: log }), { signal })
      if (!chosen) return end('error', { error: 'The AI model could not be started: see Settings → AI model.' })
      const out = await runAgent({
        engine,
        llm: chosen.llm,
        job: { id, dir: s.dir, name: job.name },
        hideNames: job.hideNames ?? st.privacy?.hideNames === true,
        maxSteps,
        maxCost: run.limit,
        maxTokens: tokenLimit(st),
        language: languageName(languageOf(st)),
        contextTokens: chosen.contextTokens,
        signal,
        log,
        instruction: true,
        onEvent: (e) => {
          if (e.type === 'usage') {
            usage = e.usage
            Object.assign(run, { turns: usage.turns, cost: usage.cost, costKnown: usage.costKnown, doing: null })
            this.jobs.holdSpend(id, usage)
          } else if (e.type === 'thought') log(e.text, { kind: 'thought' })
          else if (e.type === 'tool') log(`→ ${e.name}`, { kind: 'tool' })
          else if (e.type === 'tool_error') log(`✗ ${e.name}: ${e.text}`, { kind: 'tool-error' })
          else if (e.type === 'image') log('(picture)', { kind: 'image', ...(e.file ? { file: e.file } : {}) })
        },
        context: this.#context(s, run, about, maxSteps),
      })
      await looking
      const fin = out.finish
      if (signal.aborted) return end('stopped')
      if (out.keyRefused) return end('error', { error: `The AI provider refused the key for ${run.model}: set a new one in Settings → AI model.` })
      if (out.error) return end('error', { error: out.error })
      // 'spend', 'tokens' or 'turns': a limit reached before it was done.
      if (!fin) return end(out.stoppedBy ?? 'turns')
      return end(fin.status === 'met' ? 'done' : 'not_done', { said: String(fin.summary ?? '').slice(0, 1500), assumptions: (Array.isArray(fin.assumptions) ? fin.assumptions : []).map(String).slice(0, 12) })
    } catch (err) {
      if (err.code === 'cancelled' || signal.aborted) {
        // The part as it was left is shown and measured too: a build cut short may have changed it.
        if (!s.over) look(run.steps.at(-1))
        await looking
        return end('stopped')
      }
      return end('error', { error: err.message || String(err) })
    } finally {
      // Paid whether or not anything of it is kept.
      if (usage) this.jobs.addSpend(id, usage)
      log(`${run.model} in Studio: ${run.status}, ${run.steps.length} step${run.steps.length === 1 ? '' : 's'}, ${run.turns} turn${run.turns === 1 ? '' : 's'}, $${run.cost.toFixed(3)}${run.error ? ` (${run.error})` : ''}`)
    }
  }
}
