// SPDX-License-Identifier: AGPL-3.0-only
// A part modelled by the person's own AI agent — Claude Code, Claude
// Desktop, Codex or any MCP client, on their own subscription or key — in
// place of the app's model. The agent connects through the app's MCP server
// (bin/scan2cad-mcp.mjs), which starts the job and calls the service; the
// pipeline prepares the scan as for any run, then holds at the modelling step
// with a session here: the same brief the app's model gets (agent.js
// systemPrompt and the opening message), and the same four tools — banana,
// banana_batch, banana_tools, finish — run on the engine for the job, its
// files kept to the job's folder. finish hands the part back to the pipeline,
// which checks, reviews and exports it as it does the app's model's. A change
// asked for in Studio is handed over the same way (studioask.js): its calls
// then go through the session there, and finish ends the change, no more.
//
// Nothing here talks to an AI provider: the agent's own client does, on the
// person's account. The app never holds their Claude login — Anthropic does
// not allow a product to offer claude.ai login or its rate limits (its Agent
// SDK terms) — it only answers the calls of the client they run.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { callLabel, engineTool, nameHider, photoAnswer, plainArgs } from './agent.js'
import { pathKeys } from './enginetools.js'
import { finishWithPhotos } from './photos.js'

/** Sessions open, by job id: a job waiting for, or worked on by, an outside agent. */
const sessions = new Map()
/** What an agent that calls again is told of a change in Studio that has ended, by job id, until the job's next session. */
const farewells = new Map()

/** A job's open session, or null. */
export function agentSession(jobId) {
  return sessions.get(jobId) ?? null
}

/** What a call for a change in Studio that has ended is answered with, or null. */
export function agentFarewell(jobId) {
  return sessions.has(jobId) ? null : (farewells.get(jobId) ?? null)
}

/** The sessions open, as the MCP server lists them; studio and change: a change asked for in Studio, and its words. */
export function agentSessions() {
  return [...sessions.values()].map((s) => ({ job: s.jobId, name: s.name, since: new Date(s.since).toISOString(), calls: s.calls, lastCall: s.calls ? new Date(s.last).toISOString() : null, by: s.by, doing: s.doing, until: s.until ? new Date(s.until).toISOString() : null, ...(s.studio ? { studio: true, change: s.change } : {}) }))
}

/**
 * How to add the app's MCP server to an agent, as Settings shows it: the
 * launcher beside the installed app (scan2cad-mcp.cmd on Windows,
 * scan2cad-mcp on Linux), else, run from source, Node and bin/scan2cad-mcp.mjs.
 * Paths are written out whole: %LOCALAPPDATA% is filled in only by the classic
 * Command Prompt. Returns { command, args, claudeCode, codex, desktop }.
 */
export function mcpSetup({ execPath = process.execPath, electron = Boolean(process.versions.electron), platform = process.platform, exists = fs.existsSync, binFile = path.resolve(import.meta.dirname, '..', 'bin', 'scan2cad-mcp.mjs') } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix
  const launcher = electron ? p.join(p.dirname(execPath), platform === 'win32' ? 'scan2cad-mcp.cmd' : 'scan2cad-mcp') : null
  const [command, args] = launcher && exists(launcher) ? [launcher, []] : ['node', [binFile]]
  const q = (s) => (/[\s"]/.test(s) ? `"${s}"` : s)
  return {
    command,
    args,
    claudeCode: `claude mcp add --scope user scan2cad -- ${[command, ...args].map(q).join(' ')}`,
    codex: `codex mcp add scan2cad -- ${[command, ...args].map(q).join(' ')}`,
    desktop: JSON.stringify({ mcpServers: { scan2cad: { command, ...(args.length ? { args } : {}) } } }, null, 2),
  }
}

/** An answer longer than this goes to a file the agent reads on from: an MCP client takes some 25,000 tokens a call. */
export const ANSWER_CHARS = 40000

/** No call for this long and the agent has gone: the run carries on without it. */
export const IDLE_MS = 30 * 60 * 1000

/**
 * The job modelled by an outside agent. Resolves { finish, calls, error? }
 * when the agent calls finish, or when it has made no call for idleMs (error
 * says so); rejects (code cancelled) when the run is cancelled. onCall(n) is
 * awaited before each engine call (the pipeline's pause point); onEvent sees
 * each tool called.
 *
 * hideNames: "Keep names out of what the AI model reads" covers an outside
 * agent as it does the app's model (AUDIT-2026-11-30 S13): the brief and every
 * answer through the same hider (agent.js nameHider), the part "part", its
 * folder "<job>", the home folder "~", and the files the agent names put back
 * as they are. The job's own choice when the caller gives none.
 *
 * photos: the person's reference photos (photopage.js photosToSend), given with the brief and by the photo tool.
 *
 * studio: a change asked for in Studio instead of a part to model (studioask.js): { change: its words, done: what finish
 * is answered with, farewell(how): what a call after its end is told, onTaken() }. how: 'finished', 'away' (no call for
 * idleMs, or not taken up for comeMs), 'frozen' (the engine; in Studio, a second time), or the reason the signal was aborted with, 'closed' where it says none.
 */
export function runExternalAgent({ engine, job, brief, signal, hideNames = job?.hideNames === true, log = () => {}, onEvent = () => {}, onCall = async () => {}, idleMs = IDLE_MS, comeMs = idleMs, studio = null, photos = null }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    const overflowDir = path.join(job.dir, 'input', 'banana-scan-work', 'answers')
    const hider = hideNames ? nameHider(job, os.homedir(), pathKeys(engine.tools)) : null
    const hide = hider?.hide ?? ((text) => text)
    // The session's name is the person's, for the page's list; the brief is the agent's, so hidden.
    const s = { jobId: job.id, name: job.name, brief: hide(brief), pictures: (photos?.pictures ?? []).flatMap((p, k) => (p ? [{ photo: k + 1, mime: p.mime, data: p.data }] : [])), since: Date.now(), last: Date.now(), calls: 0, busy: 0, cut: 0, by: null, doing: null, until: null, ...(studio ? { studio: true, change: hide(studio.change), taken: null } : {}) }
    let timer = null
    let over = false
    const close = (how) => {
      over = true
      if (studio) farewells.set(job.id, studio.farewell(how))
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (sessions.get(job.id) === s) sessions.delete(job.id)
    }
    const end = (out, how = 'finished') => {
      if (over) return
      close(how)
      resolve(out)
    }
    const arm = () => {
      clearTimeout(timer)
      const ms = studio && !s.taken ? comeMs : idleMs
      s.until = Date.now() + ms
      timer = setTimeout(() => {
        // A call still being answered is the agent at work, not gone.
        if (s.busy) return arm()
        const minutes = Math.round(ms / 60000)
        log(`Your AI agent made no call for ${minutes} minutes: ${studio ? 'the change is given up' : 'carrying on without it'}`)
        end({ finish: null, calls: s.calls, error: `Your AI agent made no call for ${minutes} minutes and was left` }, 'away')
      }, ms)
    }
    /** The person's own word, on the page: no longer waited for, the run goes on without it. Not in Studio, which has Stop. */
    s.leave = () => {
      // A call of its still running would work on the part beside the run that goes on.
      if (studio || over || s.busy) return false
      log('Your AI agent is waited for no longer, as you asked: carrying on without it')
      end({ finish: null, calls: s.calls, error: 'Your AI agent was left, as you asked' }, 'left')
      return true
    }
    /** A change in Studio taken up: its brief was read, or a call made. */
    s.take = () => {
      if (!studio || over || s.taken) return
      s.taken = Date.now()
      arm()
      studio.onTaken?.()
    }
    function onAbort() {
      if (over) return
      close(typeof signal.reason === 'string' ? signal.reason : 'closed')
      reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    /** An answer cut at ANSWER_CHARS, the whole of it saved to a file read on with bananascan_read. */
    const clip = (text, tool) => {
      text = String(text ?? '')
      if (text.length <= ANSWER_CHARS) return text
      fs.mkdirSync(overflowDir, { recursive: true })
      const name = `agent-${String(++s.cut).padStart(4, '0')}-${String(tool).replace(/[^\w-]/g, '_')}.json`
      fs.writeFileSync(path.join(overflowDir, name), text)
      const rel = `banana-scan-work/answers/${name}`
      return `${text.slice(0, ANSWER_CHARS)}\n…[cut at ${ANSWER_CHARS} of ${text.length} characters; the full answer is in ${rel} — read on with banana { tool: "bananascan_read", arguments: { path: "${rel}", offset: ${ANSWER_CHARS} } }]`
    }
    /** One of the agent's calls, by the agent of that name where it said one: { content, isError?, images?, finished? }. */
    s.call = async (name, args = {}, by = null) => {
      if (over) return { content: agentFarewell(job.id) ?? 'This job is no longer waiting for an agent.', isError: true }
      s.take()
      if (by) s.by = by
      s.calls++
      s.last = Date.now()
      s.busy++
      arm()
      try {
        if (name === 'finish') {
          if (!['met', 'not_done'].includes(args?.status) || typeof args?.summary !== 'string' || !args.summary.trim()) return { content: 'finish takes status ("met" or "not_done") and summary, at least.', isError: true }
          if (studio && s.busy > 1) return { content: 'Another call of yours is still running on the part: wait for its answer, then call finish.', isError: true }
          log(`Your AI agent finished: ${args.status}`)
          onEvent({ type: 'finish', status: args.status })
          end({ finish: finishWithPhotos(args, photos?.list), calls: s.calls })
          if (studio) return { content: studio.done, finished: true, studio: true }
          return { content: 'Recorded. The app now checks the part, reviews it against the scan and exports it.', finished: true }
        }
        if (name === 'photo') {
          if (!photos?.list?.length) return { content: 'The person gave no photos with this part.', isError: true }
          onEvent({ type: 'tool', name })
          return await photoAnswer(photos, args)
        }
        if (!['banana', 'banana_batch', 'banana_tools'].includes(name)) return { content: `Unknown tool ${name}: banana, banana_batch, banana_tools or finish.`, isError: true }
        await onCall(s.calls)
        // A batch's calls as JSON text, or holding a null, named without throwing (AUDIT-2026-11-30 L4).
        const label = callLabel({ name, args })
        s.doing = label
        onEvent({ type: 'tool', name: label })
        // The names the agent was given put back in the files it names; its answer hidden again, as the app's model's.
        const r = await engineTool({ engine, job, signal, name, args: hider ? hider.reveal(plainArgs(name, args)) : args })
        return { ...r, content: clip(hide(r.content), r.clipAs ?? name) }
      } catch (err) {
        // The engine's page is gone, and the part with it: the run takes it from here, not an agent calling an empty page.
        if (err.code !== 'page_lost') throw err
        if (!over) {
          close(err.frozen ? 'frozen' : undefined)
          reject(err)
        }
        // A change in Studio is not gone on with by a run: it ends here (studioask.js).
        if (studio) return { content: `${err.message} ${agentFarewell(job.id) ?? ''}`.trim(), isError: true }
        return { content: `${err.message} The app goes on from the part as it last saved it, on a fresh engine: call scan2cad_join with job "${job.id}" for the brief again, then read what stands (reverse_feature_list) before you go on. If the job is no longer waiting for you, the run has ended: tell the person.`, isError: true }
      } finally {
        s.busy--
        s.last = Date.now()
        if (!over) arm()
      }
    }
    farewells.delete(job.id)
    sessions.set(job.id, s)
    arm()
    log(studio ? 'Waiting for your AI agent to take up the change: ask it to take up the job waiting in Scan2CAD Local (scan2cad_jobs, then scan2cad_join)' : 'Waiting for your AI agent: in Claude Code, Claude Desktop or another MCP client, Scan2CAD Local\'s tools (scan2cad_start, then banana, banana_batch, banana_tools and finish)')
  })
}
