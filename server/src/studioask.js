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
// its limit, what was done up to then stays. Each step is saved as it is made:
// should the engine freeze (pagewatch.js), it is started afresh and the change
// goes on from there, once, whoever makes it told what stands; a second freeze
// ends it with the part as it stood before.
//
// Or the person's own AI agent does it, over the app's MCP server (external.js):
// the same words, the same guarded way into the session, each step seen as it
// comes. The person says yes to it each time. Not taken up in COME_MS, gone
// quiet for AWAY_MS, or with nobody at Studio's window for UNWATCHED_MS, it is
// over, and the part the person's again; Stop does that at any moment.
//
//   GET  /api/jobs/:id/studio/ask?seq=&shape=      view()
//   POST /api/jobs/:id/studio/ask { text, about?, by?, agreed? }   start(), answered at once
//
// docs/api/http.md says each field.

import fs from 'node:fs'
import path from 'node:path'
import { instructionPrompt, languageNote, runAgent } from './agent.js'
import { costSource, modelLabel } from './cost.js'
import { agentSession, agentSessions, runExternalAgent } from './external.js'
import { runsHere } from './llm.js'
import { languageName, languageOf } from './locale.js'
import { photosBrief, photosFor } from './photos.js'
import { photosToSend } from './photopage.js'
import { configureLlm, INSTRUCTION_STEPS, instructionMessage, keyProblem, tokenLimit } from './pipeline.js'
import { inTime } from './steplimit.js'
import { BY_MODEL, StudioError } from './studio.js'

/** How long a request may be, as the main window's. */
export const ASK_CHARS = 2000
/** Requests of a session kept to be shown. */
const RUNS = 20
/** What stands before a step's line, by who made it: the app's model, or the person's own agent. */
const BY = { model: BY_MODEL, agent: 'Your AI agent' }
/** How long the person's own agent has to take a change up, and may then go without a call; and may work with nobody watching. */
export const COME_MS = 10 * 60 * 1000
export const AWAY_MS = 10 * 60 * 1000
export const UNWATCHED_MS = 3 * 60 * 1000
const minutes = (ms) => Math.max(1, Math.round(ms / 60000))

/** What the agent is told when its change is over: by finish, and by any call after it. */
const DONE = 'Recorded: the change is over. What you did stands in the part as it is open in Studio; the app does not check, export or keep it now. The person looks at it there, and keeps it with "Update the part" or undoes it. There is nothing to wait for and no more to call: tell them what you changed.'
const OVER = {
  finished: 'This change in Studio is over: you finished it. The person decides in Studio what becomes of it. Make no more calls for it.',
  stopped: 'The person pressed Stop in Studio: this change is over, and the part is theirs again. What you had done stays there for them to keep or undo. Make no more calls for it; ask them what they want next.',
  away: 'This change in Studio was given up: no call came from you for too long. What you had done stays there for the person to keep or undo. Make no more calls for it; if they still want it, they ask for it again in Studio.',
  unwatched: 'Studio\'s window was closed, so this change is over: you work there only while the person can watch. Make no more calls for it; if they still want it, they open the part in Studio and ask again.',
  frozen: 'This change is over. Make no more calls for it; tell the person, who can ask for it again in Studio.',
  closed: 'The part is not open in Studio any more: it was closed there, or its changes discarded, and this change ended with it. Make no more calls for it; ask the person what they want next.',
}

/** A change that was over when the engine froze: what of it is gone, by the steps' lines. */
const lostAtEnd = (lines) => `The engine stopped answering as the change ended, and was started afresh. Not in the part any more: ${lines.join('; ')}. Ask for it again.`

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
 * the model cannot undo past them. by: what stands before each step's line. Calls made at once are taken in turn.
 * onLost({ state, over }): the engine froze and was started afresh, the part as last saved; over, for the second
 * time, and the change with it.
 */
export function sessionEngine(studio, id, { onCall = () => {}, onDone = async () => {}, onLost = () => {}, by = BY.model } = {}) {
  const tools = studio.engine.tools
  let floor = studio.depth(id)
  let life = studio.life(id)
  const marks = new Set()
  let undone = 0
  let before = Promise.resolve()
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
      r = await studio.call(id, tool, args, { by, life })
    } catch (err) {
      // The session is over, or its page lost: nothing more can be done on the part.
      throw Object.assign(err, { code: signal?.aborted ? 'cancelled' : 'page_lost' })
    }
    onCall({ tool: null })
    if (r.stopped || signal?.aborted) throw cancelled()
    if (r.lost) {
      // A history of its own begins with the fresh page: nothing of the person's in it, and no checkpoint of before.
      life = studio.life(id)
      floor = undone = 0
      marks.clear()
      onLost({ state: r.state, over: r.over === true })
      if (r.over) throw Object.assign(new Error(r.error), { code: 'page_lost', frozen: true })
      throw Object.assign(refused(`${r.error} Your checkpoints and the undo history went with it. Read what stands (reverse_feature_list), and go on from there.`), { afresh: true })
    }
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
        // The engine started afresh under it: what the batch had done, and its mark, may be gone. Said as one answer.
        if (err.code !== 'refused' || err.afresh) throw err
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
    call: (tool, args = {}, { signal } = {}) => {
      const run = before.then(() => (tool === 'bananascan_batch' ? batch(args, signal) : one(tool, args, signal)))
      before = run.catch(() => {})
      return run
    },
  }
}

export class StudioAsk {
  /** configure: the model made ready to be called (pipeline.js configureLlm); a test's own. */
  constructor({ studio, jobs, settings, log = () => {}, configure = configureLlm, comeMs = COME_MS, awayMs = AWAY_MS, unwatchedMs = UNWATCHED_MS }) {
    Object.assign(this, { studio, jobs, settings, log, configure, comeMs, awayMs, unwatchedMs })
    /** What each session was asked, gone with it: { agreed, runs, now, seen: when its window last asked }. */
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
    return { on: true, why: null, problem: null, model: modelLabel(provider, model), local: runsHere(this.settings, provider, model), cost: costSource(this.settings, provider, model).source }
  }

  /** What is agreed to: this model at this address, no other put in its place in Settings since. */
  #key() {
    const { provider, model } = this.settings.get().llm
    return JSON.stringify([provider, model, this.settings.baseUrlFor(provider)])
  }

  #session(id) {
    const s = this.studio.session
    if (!s || s.id !== id || s.over || !s.state) throw conflict('ended', 'This part is not open in Studio any more.')
    if (!this.sessions.has(s)) this.sessions.set(s, { agreed: null, runs: [], now: null, seen: Date.now() })
    return { s, asked: this.sessions.get(s) }
  }

  /** The window is still there: the person can see what their agent does. */
  seen(id) {
    const s = this.studio.session
    const asked = s?.id === id ? this.sessions.get(s) : null
    if (asked) asked.seen = Date.now()
  }

  /** How far the person's own agent is with the change it was given: { taken, calls, lastCall, until: when it is given up }, until null while a call runs. */
  #agentAt(id) {
    const x = agentSession(id)
    if (!x?.studio) return null
    const at = (ms) => (ms ? new Date(ms).toISOString() : null)
    return { taken: Boolean(x.taken), calls: x.calls, lastCall: x.calls ? at(x.last) : null, until: x.busy ? null : at(x.until) }
  }

  /** What the window shows; seq: the State's it has already, which is not sent again. */
  view(id, { seq = null } = {}) {
    const { s, asked } = this.#session(id)
    asked.seen = Date.now()
    const m = this.model()
    const room = m.on ? this.jobs.spendRoom() : { refused: null, limit: 0 }
    return {
      ...m,
      // Whether it is set up to look at pictures: the photos given with a change (photos.js).
      sees: this.settings.get().llm?.vision !== false,
      refused: room.refused,
      limit: room.limit,
      tokens: tokenLimit(this.settings.get()),
      agreed: m.on && asked.agreed === this.#key(),
      running: Boolean(asked.now),
      // Your own agent: how it is getting on, and the minutes it has to take a change up and between its calls.
      agent: asked.now?.run.by === 'agent' ? this.#agentAt(id) : null,
      agentWaits: { come: minutes(this.comeMs), away: minutes(this.awayMs) },
      // undone: since, by the person: the session's step at its place is another, or none.
      runs: asked.runs.map(({ steps, ...r }) => ({ ...r, steps: steps.map(({ at, place, life, ...x }) => ({ ...x, undone: (life === s.life ? s.steps[at - 1] : s.earlier[place - 1]) !== `${BY[r.by]}: ${x.line}` })) })),
      seq: s.state.seq,
      shape: s.shape?.answer.seq ?? null,
      ...(seq === s.state.seq ? {} : { state: s.state }),
    }
  }

  /** Whether the model, or the person's agent, is at work on the part, and the person's own changes wait for it. */
  working(id) {
    const s = this.studio.session
    return Boolean(s && s.id === id && this.sessions.get(s)?.now)
  }

  /** Refuse a change of the person's, or the end of the session, while the model works. */
  hold(id) {
    if (!this.working(id)) return
    const { run } = this.sessions.get(this.studio.session).now
    throw conflict('asking', run.by !== 'agent' ? 'The AI model is working on the part: wait for it, or press Stop.' : run.taken ? 'Your AI agent is working on the part: wait for it, or press Stop.' : 'The part is waiting for your AI agent: wait for it, or press Stop to take it back.')
  }

  /**
   * Ask for a change: text, the person's words; about: what they have picked, in words; by: 'model', the app's, or
   * 'agent', their own; agreed: they said yes to it; photos: those given with it, by their ids (photos.js). The view, its run begun.
   */
  start(id, { text, about = '', by = 'model', agreed = false, photos = [] } = {}) {
    const { s, asked } = this.#session(id)
    const words = clean(text, Infinity)
    if (!words) throw new StudioError('bad', 'Say what to change.')
    if (words.length > ASK_CHARS) throw new StudioError('bad', `Keep the instruction under ${ASK_CHARS} characters.`)
    this.hold(id)
    if (s.sketch) throw conflict('sketch', 'A sketch is open: press Done or Cancel there first.')
    if (!Object.hasOwn(BY, by)) throw new StudioError('bad', 'Say who is to do it: model or agent.')
    const given = photosFor(this.jobs.get(id)?.photos, Array.isArray(photos) ? photos.map(String) : [])
    if (by === 'agent') return this.#lend(s, asked, words, clean(about, 400), agreed, given)
    const m = this.model()
    if (!m.on) throw conflict('model', m.why === 'external' ? 'The AI model is set to your own agent: choose one the app can call in Settings → AI model.' : (m.problem ?? 'No AI model is set up: choose one in Settings → AI model.'))
    const room = this.jobs.spendRoom()
    if (room.refused) throw conflict('limit', room.refused)
    if (agreed === true) asked.agreed = this.#key()
    if (asked.agreed !== this.#key()) throw conflict('agree', `Say yes first to ${m.model} being used.`)
    this.#begin(s, asked, { text: words, by, model: m.model, limit: room.limit, ...(given.length ? { photos: given.map((p) => p.id) } : {}) }, (run, signal) => this.#work(s, run, signal, clean(about, 400)))
    return this.view(id)
  }

  /** A request begun: work(run, signal) is all of it. */
  #begin(s, asked, more, work) {
    const run = { id: (asked.runs.at(-1)?.id ?? 0) + 1, at: new Date().toISOString(), status: 'running', doing: null, said: '', error: null, assumptions: [], before: s.fit, fit: s.fit, turns: 0, cost: 0, costKnown: true, limit: 0, steps: [], ...more }
    asked.runs = [...asked.runs, run].slice(-RUNS)
    const ac = new AbortController()
    asked.now = { run, ac }
    asked.now.done = work(run, AbortSignal.any([ac.signal, s.abort.signal])).finally(() => {
      this.studio.askOver(s)
      asked.now = null
    })
  }

  /** The part lent to the person's own agent for one change. Their yes is asked for each time: agreed counts for this one. */
  #lend(s, asked, text, about, agreed, given = []) {
    const other = agentSessions()[0]
    if (other) throw conflict('agent', `Your AI agent has a job already (${other.name}): one at a time.`)
    if (agreed !== true) throw conflict('agree', 'Say yes first to your own AI agent working on the part.')
    this.#begin(s, asked, { text, by: 'agent', model: null, ...(given.length ? { photos: given.map((p) => p.id) } : {}) }, (run, signal) => this.#lent(s, asked, run, signal, about))
    return this.view(s.id)
  }

  /** The model or the agent stopped, whatever it was at; the engine's own step is Studio's to stop. */
  stop(id) {
    const s = this.studio.session
    const now = s?.id === id ? this.sessions.get(s)?.now : null
    // The reason is the agent's to be told (external.js).
    if (now?.run.by === 'agent') now.ac.abort('stopped')
    else now?.ac.abort()
    return Boolean(now)
  }

  /** The photos given with a change, as who makes it is shown them (photopage.js photosToSend); null without any. */
  #photos(s, run, log, { small = false, sees = true } = {}) {
    return photosToSend({ jobDir: s.dir, photos: photosFor(this.jobs.get(s.id)?.photos, run.photos ?? []), small, sees, log })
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
      state.reference ? `Beside the part stands ${JSON.stringify(state.reference.name)}, which the person opened as a reference to model against (deviation.beside in session_state): nothing of it is part of what is built. The part is still judged against the scan; read it against that reference (deviation_measure with against: "beside") only where the request speaks of it.` : '',
      about ? `The person has picked in the view: ${about}. "This" and "here" mean that.` : '',
      '',
      instructionMessage({ job, result: now, tree: state.tree, instruction: run.text, maxSteps }),
    ]
      .filter((l, i) => l || i === 4)
      .join('\n')
  }

  /**
   * The session made ready for who does it: { engine, look, looked, missing }, each step written into the run with the
   * fit after it. missing(): the steps that went with a frozen engine and nobody was told of, by their lines.
   */
  #bench(s, run) {
    const { id } = s
    const by = BY[run.by]
    // The part shown and measured after a step: beside the model's thinking, its next call waiting behind it.
    let looking = Promise.resolve()
    const look = (step = null) => {
      // Saved first: a freeze as the part is built and measured then costs none of it.
      const saved = step ? this.studio.save(id).catch(() => {}) : Promise.resolve()
      looking = saved.then(() => this.studio.shape(id)).then(
        ({ fit, solid }) => {
          run.fit = fit
          if (step) Object.assign(step, { fit, solid })
        },
        () => {},
      )
    }
    // Taken back by who made them, to be there again where they are made again.
    let back = []
    // Those that stand, by the part's own record of what was done to it.
    const stands = (x) => (x.life === s.life ? s.steps[x.at - 1] : s.earlier[x.place - 1]) === `${by}: ${x.line}`
    const engine = sessionEngine(this.studio, id, {
      by,
      onLost: ({ over }) => {
        const was = run.steps.length
        // The history begins anew: those that stand lie before it, and nothing undone in it reaches them.
        run.steps = over ? [] : run.steps.filter(stands).map((x) => Object.assign(x, { at: 0 }))
        back = []
        run.doing = null
        const n = was - run.steps.length
        this.jobs.log(id, over ? `The engine stopped answering a second time in this change, during ${s.froze}: the change stops here.` : `The engine stopped answering during ${s.froze}. It was closed and is started afresh. The change goes on from its last save${run.steps.length ? `, ${run.steps.length} step${run.steps.length === 1 ? '' : 's'} of it made` : ''}${n ? `; ${n} lost` : ''}.`)
        look()
      },
      onCall: ({ tool }) => (run.doing = tool?.startsWith('history_') ? null : tool),
      onDone: async ({ tool, steps, was, state, json }) => {
        // Taken back by the model itself: not among what it did.
        back = [...run.steps.filter((x) => x.at > steps), ...back]
        run.steps = run.steps.filter((x) => x.at <= steps)
        if (tool === 'history_redo') {
          run.steps.push(...back.filter((x) => x.at <= steps))
          back = back.filter((x) => x.at > steps)
        }
        if (!/^history_/.test(tool)) {
          back = []
          const step = { at: steps, place: state.did.length, life: s.life, tool, line: state.did.at(-1)?.replace(`${by}: `, '') ?? tool, features: touched(was, state, Array.isArray(json?.changed) ? json.changed : []), fit: null, solid: null }
          run.steps.push(step)
          look(step)
        } else look(run.steps.at(-1))
      },
    })
    return { engine, look: () => look(run.steps.at(-1)), looked: () => looking, missing: () => run.steps.filter((x) => !stands(x)).map((x) => x.line) }
  }

  async #lent(s, asked, run, signal, about) {
    const { id } = s
    const job = this.jobs.get(id)
    const log = (text, extra) => this.jobs.log(id, text, extra)
    const { engine, look, looked, missing } = this.#bench(s, run)
    const st = this.settings.get()
    const maxSteps = Math.max(5, Math.min(INSTRUCTION_STEPS, st.llm.maxSteps || INSTRUCTION_STEPS))
    const mine = asked.now
    // Watched, or not at all: the window gone, the agent's own calls would keep the session open for ever.
    const eye = setInterval(() => {
      if (Date.now() - asked.seen > this.unwatchedMs) (mine ?? asked.now)?.ac.abort('unwatched')
    }, Math.min(5000, Math.ceil(this.unwatchedMs / 4)))
    eye.unref?.()
    const end = (status, more = {}) => Object.assign(run, { status, doing: null, ...more })
    let calls = 0
    let begun = null
    try {
      log(`Your AI agent asked in Studio: "${run.text}"`)
      const photos = run.photos ? await this.#photos(s, run, log) : null
      const out = await runExternalAgent({
        engine,
        photos,
        job: { id, dir: s.dir, name: job.name },
        hideNames: job.hideNames ?? st.privacy?.hideNames === true,
        signal,
        log,
        idleMs: this.awayMs,
        comeMs: this.comeMs,
        onEvent: (e) => {
          if (e.type !== 'tool') return
          calls++
          log(`→ ${e.name}`, { kind: 'tool' })
        },
        // The part saved as it stands before the agent's first call, not while it is waited for.
        onCall: async () => {
          begun ??= this.studio.askBegun(id)
          await begun.catch((err) => {
            begun = null
            // Frozen in the save itself: the call is told so by the session (studio.js call).
            if (err.code !== 'lost') throw Object.assign(err, { code: signal.aborted ? 'cancelled' : 'page_lost' })
          })
        },
        studio: { change: run.text, done: DONE, farewell: (how) => OVER[how] ?? OVER.closed, onTaken: () => (run.taken = true) },
        brief: [
          `${instructionPrompt({ maxSteps })}${languageNote(languageName(languageOf(st)))}`,
          '---',
          'You are the person’s own AI agent, lent the part for this one change through Scan2CAD Local’s MCP tools: banana, banana_batch, banana_tools and finish, as above. The app’s other tools (scan2cad_start, scan2cad_build, scan2cad_change, scan2cad_set) are not for this change. The person sees each step as you make it and can stop you at any moment: a call answered with "this change is over" means that, so stop there. finish ends the change; nothing is checked or exported after it.',
          this.#context(s, run, about, maxSteps),
          photosBrief(photos?.list, { seen: photos?.pictures.filter(Boolean).length ?? 0, change: true }),
        ].filter(Boolean).join('\n\n'),
      })
      await looked()
      const fin = out.finish
      const gone = missing()
      if (gone.length) return end('error', { error: lostAtEnd(gone) })
      if (!fin) return end(run.taken ? 'away' : 'never')
      return end(fin.status === 'met' ? 'done' : 'not_done', { said: String(fin.summary ?? '').slice(0, 1500), assumptions: (Array.isArray(fin.assumptions) ? fin.assumptions : []).map(String).slice(0, 12) })
    } catch (err) {
      if (err.code !== 'cancelled' && !signal.aborted) return end('error', { error: err.message || String(err) })
      // As with the model: the part as it was left is shown and measured, a step cut short in it or not.
      if (!s.over) look()
      await looked()
      return end(signal.reason === 'unwatched' ? 'unwatched' : 'stopped')
    } finally {
      clearInterval(eye)
      log(`Your AI agent in Studio: ${run.status}, ${run.steps.length} step${run.steps.length === 1 ? '' : 's'}, ${calls} call${calls === 1 ? '' : 's'}${run.error ? ` (${run.error})` : ''}`)
    }
  }

  async #work(s, run, signal, about) {
    const { id } = s
    const job = this.jobs.get(id)
    const log = (text, extra) => this.jobs.log(id, text, extra)
    let usage = null
    const { engine, look, looked, missing } = this.#bench(s, run)
    const end = (status, more = {}) => Object.assign(run, { status, doing: null, ...more })
    try {
      const st = this.settings.get()
      const maxSteps = Math.max(5, Math.min(INSTRUCTION_STEPS, st.llm.maxSteps || INSTRUCTION_STEPS))
      await this.studio.askBegun(id)
      log(`Asking ${run.model} in Studio: "${run.text}"`)
      const chosen = await inTime(this.configure(this.settings, { log, warn: log }), { signal })
      if (!chosen) return end('error', { error: 'The AI model could not be started: see Settings → AI model.' })
      const photos = run.photos && await this.#photos(s, run, log, { small: Boolean(chosen.contextTokens && chosen.contextTokens < 128000), sees: chosen.llm.vision })
      if (photos && !photos.pictures.some(Boolean)) log('The photos given with the change are not shown to the model: it is set up without vision, or they could not be read')
      const out = await runAgent({
        engine,
        llm: chosen.llm,
        photos,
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
      await looked()
      const fin = out.finish
      if (signal.aborted) return end('stopped')
      if (out.keyRefused) return end('error', { error: `The AI provider refused the key for ${run.model}: set a new one in Settings → AI model.` })
      if (out.error) return end('error', { error: out.error })
      const gone = missing()
      if (gone.length) return end('error', { error: lostAtEnd(gone) })
      // 'spend', 'tokens' or 'turns': a limit reached before it was done.
      if (!fin) return end(out.stoppedBy ?? 'turns')
      return end(fin.status === 'met' ? 'done' : 'not_done', { said: String(fin.summary ?? '').slice(0, 1500), assumptions: (Array.isArray(fin.assumptions) ? fin.assumptions : []).map(String).slice(0, 12) })
    } catch (err) {
      if (err.code === 'cancelled' || signal.aborted) {
        // The part as it was left is shown and measured too: a build cut short may have changed it.
        if (!s.over) look()
        await looked()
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
