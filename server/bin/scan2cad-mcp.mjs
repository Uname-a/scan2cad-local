#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// scan2cad-mcp: Scan2CAD Local as an MCP server, for the person's own AI
// agent — Claude Code or Claude Desktop on their Claude subscription, Codex,
// or any MCP client — to model a scan in the app's place (server/src/external.js).
//
// The agent starts this server and calls its tools; this finds Scan2CAD Local
// running (the control file it writes), or starts it without a window, and
// calls its service. scan2cad_start sends a scan to the app for an agent:
// the app prepares it as for any run (repair, alignment, tolerance) and hands
// back the brief its own model would get. The agent models the part with
// banana, banana_batch and banana_tools — Banana Scan's tools on the job's
// engine — and calls finish once; the app then checks it, reviews it against
// the scan, exports it, and the files are copied beside the scan.
//
// The agent's reasoning runs in its own client, on the person's account: the
// app calls no AI provider for it and never holds their login.
//
//   claude mcp add --scope user scan2cad -- "<install folder>\scan2cad-mcp.cmd"
//
// Some clients give a tool call a minute: a call still running after
// ANSWER_MS answers "still working", and scan2cad_wait collects it.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { DONE, connect, expandInputs, pause } from './scan2cad.mjs'
import { filesOf } from '../src/openfiles.js'
import { agentTools } from '../src/agent.js'

/** How long a call is waited for before it answers "still working", ms. */
export const ANSWER_MS = Number(process.env.SCAN2CAD_MCP_ANSWER_MS) || 45000

const WORDS = { done: 'met', target_reached: 'target reached', not_done: 'not done', changed: 'changed', failed: 'failed', cancelled: 'cancelled', waiting: 'waiting for its axes to be checked in the app', interrupted: 'cut short when the app stopped', paused: 'paused in the app' }

const INSTRUCTIONS = `Scan2CAD Local turns a 3D scan (STL, PLY, OBJ, 3MF or a point cloud) into a parametric CAD part, exported as STEP and STL with a report.

You model the part, in the app's own model's place:
1. scan2cad_start { files: ["<path to the scan>"] } — the app prepares the scan (repair, alignment, tolerance) and answers with the brief.
2. Read the brief whole and follow it: it is what the app's own model is told. Model with banana (one Banana Scan tool), banana_batch (several) and banana_tools (the catalogue and schemas).
3. Call finish once, honestly. The app then checks the part, reviews it against the scan, exports it and copies the files beside the scan.

A call still running after ${Math.round(ANSWER_MS / 1000)} s answers "still working": call scan2cad_wait to collect it. One job at a time; scan2cad_jobs lists the jobs waiting for an agent, scan2cad_join takes one up.

A scan can also be dropped in the app with "Model it with your own AI agent" ticked: when the person asks you to take up the job waiting in Scan2CAD Local, call scan2cad_jobs, then scan2cad_join with its id, and go on from step 2.

Or use the app as it is, without modelling yourself:
- scan2cad_build { files } builds the part the app's own way (its AI model as set up in the app, or its built-in route) and answers with the result, the files copied beside the scan.
- scan2cad_change { instruction } has the app's AI model change a finished part in words ("make the two holes Ø8").
- scan2cad_tree reads a finished part's parameters, features and sketch dimensions; scan2cad_set changes them, and the app rebuilds, measures and exports it.
- scan2cad_report reads a finished part's report.
Each takes job (an id from scan2cad_jobs or a start), the last part you worked on by default.`

/** A scan sent to the app: scan2cad_start (for you to model) and scan2cad_build (the app's own way). */
const BUILD_FIELDS = {
  files: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The scan: a file path (STL, PLY, OBJ, 3MF, STEP, or a point cloud: ASC, XYZ, PTS, PCD, PTX, LAS, E57), or a folder holding it.' },
  name: { type: 'string', description: 'The part\'s name; the file\'s by default.' },
  description: { type: 'string', description: 'What the part is, in the person\'s words: material, process, what it fits.' },
  tolerance: { type: 'number', description: 'Hold the part to ± this many mm, instead of what the app decides.' },
  units: { type: 'string', enum: ['mm', 'cm', 'in'], description: 'The file\'s units, where its header does not say.' },
  pieces: { type: 'boolean', description: 'The files are pieces of one part, merged before modelling.' },
  out: { type: 'string', description: 'Where the part\'s files go; a folder beside the scan, "<scan name> CAD", by default.' },
}

/** The tools: the app's own model's four, and the ones that start, follow and collect a job. */
export function toolList() {
  const own = Object.fromEntries(agentTools().map((t) => [t.name, t]))
  const as = (t, description) => ({ name: t.name, description: description ?? t.description, inputSchema: t.parameters })
  return [
    {
      name: 'scan2cad_start',
      description: 'Send a scan to Scan2CAD Local for you to model. The app prepares it (repair, alignment, tolerance) and answers with the brief to follow: read it whole before modelling. Give several files only for the pieces of one part (pieces: true).',
      inputSchema: {
        type: 'object',
        properties: { ...BUILD_FIELDS },
        required: ['files'],
      },
    },
    as(own.banana),
    as(own.banana_batch),
    as(own.banana_tools),
    as(own.finish, 'End the modelling. Call exactly once, after a final reverse_body_review, with status "met" only when its plan verdict says met. The app then checks, reviews and exports the part, and the files are copied beside the scan.'),
    { name: 'scan2cad_wait', description: 'Go on waiting for a call that answered "still working": the scan being prepared, a long Banana Scan call, or the part being exported.', inputSchema: { type: 'object', properties: {} } },
    { name: 'scan2cad_jobs', description: 'The jobs waiting for an AI agent in Scan2CAD Local — a scan dropped in the app for your agent, or one whose agent went — and the one you are on.', inputSchema: { type: 'object', properties: {} } },
    { name: 'scan2cad_join', description: 'Take up a job waiting for an AI agent (scan2cad_jobs lists them): answers with its brief once its scan is prepared.', inputSchema: { type: 'object', properties: { job: { type: 'string' }, out: { type: 'string', description: 'Where its files go when it is finished.' } }, required: ['job'] } },
    { name: 'scan2cad_result', description: 'A job\'s state and result: status, score, warnings and its files. The current job by default.', inputSchema: { type: 'object', properties: { job: { type: 'string' } } } },
    // Using the app as it is, without modelling: its own route, a change in words, numbers changed, the report.
    {
      name: 'scan2cad_build',
      description: 'Build a part from a scan the app\'s own way — its AI model as set up in the app, or its built-in route when none is — and answer with the result once it is finished; the files are copied beside the scan. For when you are not to model it yourself.',
      inputSchema: { type: 'object', properties: { ...BUILD_FIELDS }, required: ['files'] },
    },
    { name: 'scan2cad_change', description: 'Have the app\'s AI model change a finished part, in words ("make the two mounting holes Ø8, through"); a place on the part as "at (x, y, z)" in mm. Answers when it is rebuilt, measured and exported.', inputSchema: { type: 'object', properties: { job: { type: 'string' }, instruction: { type: 'string' } }, required: ['instruction'] } },
    { name: 'scan2cad_tree', description: 'A finished part\'s parameters, features and sketch dimensions, each with its id, for scan2cad_set.', inputSchema: { type: 'object', properties: { job: { type: 'string' } } } },
    {
      name: 'scan2cad_set',
      description: 'Change a finished part\'s numbers and rebuild it: { type: "parameter", id, expression }, { type: "feature", id, value }, { type: "dimension", sketch, id, value }, or a feature added: { type: "add", kind: "fillet" | "chamfer" | "hole", at: [x, y, z] (on the edge, or on the flat face drilled), size (radius, distance or diameter, mm), depth? (a hole; none drills through) }. Answers when it is measured and exported.',
      inputSchema: { type: 'object', properties: { job: { type: 'string' }, edits: { type: 'array', items: { type: 'object' }, minItems: 1 } }, required: ['edits'] },
    },
    { name: 'scan2cad_report', description: 'A finished part\'s report, as Markdown: the verdict and its numbers, how it was built, what was inferred, the warnings.', inputSchema: { type: 'object', properties: { job: { type: 'string' } } } },
  ]
}

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) })

/** A part's feature tree (GET /api/jobs/:id/model) as lines with the ids scan2cad_set takes. */
export function treeWords({ tree, edits = [] } = {}) {
  const lines = []
  for (const p of tree?.parameters ?? []) lines.push(`parameter ${p.id}: ${p.name} = ${p.expression}${p.value !== undefined ? ` (${p.value}${p.unit ? ` ${p.unit}` : ''})` : ''}`)
  for (const f of tree?.features ?? []) {
    lines.push(`feature ${f.id}: ${f.name} (${f.kind}${f.status && f.status !== 'ok' ? `, ${f.status}` : ''})${f.value !== undefined ? ` ${f.label} ${f.value}${f.unit ? ` ${f.unit}` : ''}${f.editable === false ? ' (follows an expression)' : ''}` : ''}`)
    for (const d of f.dimensions ?? []) lines.push(`  dimension ${d.id} of sketch ${f.id}: ${d.label} ${d.value}${d.unit ? ` ${d.unit}` : ''}${d.editable === false ? ` = ${d.expr}` : ''}`)
  }
  if (!lines.length) lines.push('Nothing in this part has a number to change.')
  if (edits.length) lines.push(`Changed so far: ${edits.length}.`)
  return lines.join('\n')
}

/** The MCP server, over a client to the app ({ get, post, putFile } as scan2cad.mjs makes one). */
export function makeServer({ getApp, log = (m) => console.error(m), answerMs = ANSWER_MS }) {
  let current = null // { id, name, out }
  let pending = null // { what, promise }

  /** A promise answered within answerMs, or "still working", kept for scan2cad_wait. */
  async function settle(what, promise) {
    let timer
    const LATE = Symbol('late')
    const r = await Promise.race([promise, new Promise((resolve) => (timer = setTimeout(() => resolve(LATE), answerMs)))])
    clearTimeout(timer)
    if (r === LATE) {
      pending = { what, promise }
      return text(`Still ${what} after ${Math.round(answerMs / 1000)} s. Call scan2cad_wait to go on waiting.`)
    }
    return r
  }

  /** The job's brief once its scan is prepared, or what became of it. */
  async function briefOf(api, id) {
    for (;;) {
      const a = await api.get(`/api/jobs/${id}/agent`)
      if (a.open) return text(`Job ${id}: the scan is prepared. The brief follows; read it whole and follow it.\n\n${a.brief}`)
      if (DONE.has(a.status)) return text(`Job ${id} did not reach modelling: ${WORDS[a.status] ?? a.status}. scan2cad_result says why.`, true)
      if (a.external === false) return text(`Job ${id} is not one started for an AI agent.`, true)
      await pause(1500)
    }
  }

  /** The job finished: its files copied to its folder, and what it came to. */
  async function finished(api, job) {
    let s
    for (;;) {
      s = await api.get(`/api/jobs/${job.id}`)
      if (DONE.has(s.job?.status)) break
      await pause(2000)
    }
    const copied = []
    if (job.out && s.files?.length) {
      fs.mkdirSync(job.out, { recursive: true })
      for (const f of s.files) {
        const to = path.join(job.out, f.name)
        fs.writeFileSync(to, await api.get(`/api/jobs/${job.id}/out/${encodeURIComponent(f.name)}`))
        copied.push(to)
      }
    }
    return text(summary(s, copied))
  }

  function summary(s, copied = null) {
    const r = s.result ?? {}
    const st = s.job?.status
    const lines = [`Job ${s.job?.id} (${s.job?.name}): ${WORDS[st] ?? st}${st === 'failed' && s.job?.error ? ` — ${s.job.error}` : ''}.`]
    // A change that could not be made leaves the part as it stood, and says why.
    if (st !== 'failed' && s.job?.error) lines.push(s.job.error)
    if (r.review?.withinT != null) lines.push(`The part: ${r.review.withinT} % of the scan within ±${r.tolerance?.T} mm.`)
    if (r.bands) lines.push(`Bands: ${JSON.stringify(r.bands)}`)
    for (const w of (r.warnings ?? []).slice(0, 8)) lines.push(`Warning: ${w}`)
    if (copied?.length) lines.push(`Files, copied to ${path.dirname(copied[0])}:`, ...copied.map((f) => `  ${f}`))
    else if (s.files?.length) lines.push(`Files in the app: ${s.files.map((f) => f.name).join(', ')}`)
    return lines.join('\n')
  }

  /** One of the agent's calls, run on the job's engine by the app. */
  async function agentCall(api, name, args) {
    const r = await api.post(`/api/jobs/${current.id}/agent`, { name, args })
    if (r.finished) return { finish: true, result: text(r.content) }
    const content = [{ type: 'text', text: String(r.content ?? '') }]
    for (const im of r.images ?? []) content.push({ type: 'image', data: im.data, mimeType: im.mime || 'image/png' })
    return { result: { content, ...(r.isError ? { isError: true } : {}) } }
  }

  async function call(name, args = {}) {
    const api = await getApp()
    if (name === 'scan2cad_wait') {
      if (!pending) return text('Nothing is being waited for.')
      const { what, promise } = pending
      pending = null
      return settle(what, promise)
    }
    if (pending) return text(`Still ${pending.what}: call scan2cad_wait first.`, true)
    if (name === 'scan2cad_jobs') {
      const { sessions, coming = [] } = await api.get('/api/agent')
      const lines = sessions.map((x) => `${x.job} — ${x.name}: waiting since ${x.since}, ${x.calls} calls`)
      // Started in the app for an agent, the scan still queued or being prepared: scan2cad_join waits for its brief.
      for (const x of coming) lines.push(`${x.job} — ${x.name}: ${x.status === 'queued' ? 'queued in the app' : x.status === 'waiting' ? 'waiting for its axes to be checked in the app' : `its scan being prepared (${x.stage ?? 'starting'})`}; scan2cad_join waits for it`)
      if (!lines.length) lines.push('No job is waiting for an AI agent.')
      if (current) lines.push(`You are on job ${current.id} (${current.name}).`)
      return text(lines.join('\n'))
    }
    if (name === 'scan2cad_result') {
      const id = args.job || current?.id
      if (!id) return text('No job: give job, or start one with scan2cad_start.', true)
      return text(summary(await api.get(`/api/jobs/${id}`)))
    }
    if (name === 'scan2cad_join') {
      const s = await api.get(`/api/jobs/${args.job}`)
      current = { id: args.job, name: s.job?.name, out: args.out ? path.resolve(args.out) : null }
      return settle('waiting for the scan to be prepared', briefOf(api, args.job))
    }
    if (name === 'scan2cad_start' || name === 'scan2cad_build') {
      const state = await api.get('/api/state')
      if (!state.settings?.engine?.consent) return text('Open Scan2CAD Local once and accept the engine\'s note, then try again.', true)
      let scans
      try {
        scans = expandInputs((args.files ?? []).map(String))
      } catch (err) {
        return text(err.message, true)
      }
      if (!scans.length) return text('No scan found in the files given.', true)
      const pieces = args.pieces === true && scans.length > 1
      const scan = scans[0]
      const base = path.basename(scan, path.extname(scan))
      // For you to model (scan2cad_start), or built the app's own way (scan2cad_build).
      const agent = name === 'scan2cad_start' ? 'external' : null
      const job = await api.post('/api/jobs', { name: args.name || path.basename(scan), description: args.description, tolerance: args.tolerance, units: args.units, pieces, ...(agent ? { agent } : {}) })
      for (const f of (pieces ? scans : [scan]).flatMap((one) => filesOf(one))) await api.putFile(`/api/jobs/${job.id}/files/${encodeURIComponent(path.basename(f))}`, f)
      await api.post(`/api/jobs/${job.id}/start`)
      current = { id: job.id, name: job.name, out: path.resolve(args.out || path.join(path.dirname(scan), `${base} CAD`)) }
      log(`Job ${job.id} started for ${scan}${agent ? '' : ', built the app\'s own way'}`)
      if (!agent) return settle('building the part (it may be queued behind other parts)', finished(api, current))
      return settle('waiting for the scan to be prepared (it may be queued behind other parts)', briefOf(api, job.id))
    }
    // A finished part used as it is: its tree read, its numbers or its words changed, its report read.
    if (['scan2cad_change', 'scan2cad_tree', 'scan2cad_set', 'scan2cad_report'].includes(name)) {
      const id = args.job || current?.id
      if (!id) return text('No job: give job (scan2cad_jobs lists what is waiting; the app\'s parts have their ids in scan2cad_result), or start one.', true)
      const job = current?.id === id ? current : { id, name: (await api.get(`/api/jobs/${id}`)).job?.name, out: null }
      if (name === 'scan2cad_tree') return text(treeWords(await api.get(`/api/jobs/${id}/model`)))
      if (name === 'scan2cad_report') {
        const { files = [] } = await api.get(`/api/jobs/${id}`)
        const f = files.find((x) => /_REPORT\.md$/.test(x.name))
        if (!f) return text('This part has no report yet: it has not finished.', true)
        return text(String(await api.get(`/api/jobs/${id}/out/${encodeURIComponent(f.name)}`)))
      }
      const body = name === 'scan2cad_change' ? { instruction: String(args.instruction ?? '') } : { edits: args.edits }
      await api.post(`/api/jobs/${id}/model`, body)
      current = job
      return settle(name === 'scan2cad_change' ? 'making the change' : 'rebuilding the part', finished(api, job))
    }
    if (['banana', 'banana_batch', 'banana_tools', 'finish'].includes(name)) {
      if (!current) return text('No job yet: call scan2cad_start with the scan first.', true)
      const job = current
      const run = agentCall(api, name, args).then(async (r) => {
        if (!r.finish) return r.result
        // finish recorded: the app checks, reviews and exports; the files copied beside the scan.
        return finished(api, job)
      })
      return settle(name === 'finish' ? 'checking, reviewing and exporting the part' : `working on ${name === 'banana' ? args.tool || 'that call' : name}`, run)
    }
    return text(`Unknown tool ${name}.`, true)
  }

  const server = new Server({ name: 'scan2cad', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolList() }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    try {
      return await call(req.params.name, req.params.arguments ?? {})
    } catch (err) {
      return text(err.status === 409 ? err.message : `Scan2CAD Local: ${err.message}`, true)
    }
  })
  return { server, call }
}

export async function main() {
  let app = null
  const getApp = async () => {
    if (!app) app = await connect((m) => console.error(m))
    return app.api
  }
  const { server } = makeServer({ getApp })
  const transport = new StdioServerTransport()
  // The client gone: an app this started without a window is closed again, once no part is running in it.
  transport.onclose = async () => {
    if (app?.started) {
      try {
        const state = await app.api.get('/api/state')
        if (!state.queue?.running && !state.queue?.order?.length) await app.api.quit()
      } catch {
        /* gone */
      }
    }
    process.exit(0)
  }
  await server.connect(transport)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`scan2cad-mcp: ${err.message}`)
    process.exit(1)
  })
}
