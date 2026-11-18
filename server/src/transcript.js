// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// What was sent to the AI model (AUDIT F9): the job's agent/transcript.jsonl,
// written by agent.js, read back in order for the viewer — each run's system
// prompt and opening message, every tool answer and picture that went to the
// model, the notes the app added, and the sizes of each — for a client who
// must know what left the building.
//
// A transcript written before the app recorded all of this (no "start"
// lines) is shown for what it has, and said to be partial.

import fs from 'node:fs'
import path from 'node:path'

/** The most of a transcript read: past it, the start is left out and said so. */
export const TRANSCRIPT_MAX_BYTES = 24 * 1024 * 1024

/** How the model's call is named in the viewer: the Banana Scan tool it ran, a batch's tools, or its own. */
export function callLabel(name, args) {
  if (name === 'banana') return String(args?.tool || 'banana')
  if (name === 'banana_batch') return `batch(${(Array.isArray(args?.calls) ? args.calls : []).map((c) => c?.tool).join(', ')})`
  return String(name)
}

const len = (s) => (typeof s === 'string' ? s.length : 0)

/**
 * The transcript as the viewer shows it: { runs: [{ start, items }], totals, partial, cut, found }.
 * start: { t, model, instruction, hiddenNames, vision, toolsChars, tools } or null (written before F9).
 * items, in order — each with t and its size (chars, or bytes for a picture):
 *   system and opening (what each run began with), request (each call to the model: its whole size, the history
 *   included), reply (the model's answer and its calls), result (a tool's answer as sent: its first 4000 characters
 *   kept), pictures (each with sent: whether it went to the model), note (a message the app added), handover,
 *   reviewer (what went to the second-opinion model) and its reply, fallback, overflow.
 */
export function readTranscript(jobDir, { maxBytes = TRANSCRIPT_MAX_BYTES } = {}) {
  const file = path.join(jobDir, 'agent', 'transcript.jsonl')
  let text
  let cut = false
  try {
    const size = fs.statSync(file).size
    if (size > maxBytes) {
      const fd = fs.openSync(file, 'r')
      try {
        const buf = Buffer.alloc(maxBytes)
        fs.readSync(fd, buf, 0, maxBytes, size - maxBytes)
        text = buf.toString('utf8')
        text = text.slice(text.indexOf('\n') + 1)
      } finally {
        fs.closeSync(fd)
      }
      cut = true
    } else text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return { runs: [], totals: totalsOf([]), partial: false, cut: false, found: false }
    throw err
  }
  const runs = []
  let run = null
  const open = (start) => {
    run = { start, items: [] }
    runs.push(run)
    return run
  }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let o
    try {
      o = JSON.parse(line)
    } catch {
      continue // a line cut short (the app stopped mid-write)
    }
    const t = o.t ?? null
    if (o.start) {
      const s = o.start
      open({ t, model: s.model ?? null, instruction: Boolean(s.instruction), hiddenNames: Boolean(s.hiddenNames), vision: Boolean(s.vision), tools: s.tools ?? [], toolsChars: s.toolsChars ?? null })
      run.items.push({ kind: 'system', t, text: s.system ?? '', chars: len(s.system) })
      run.items.push({ kind: 'opening', t, text: s.context ?? '', chars: len(s.context) })
      continue
    }
    if (!run) open(null)
    const items = run.items
    if (o.assistant !== undefined || o.toolCalls) {
      if (o.sent) items.push({ kind: 'request', t, chars: o.sent.chars ?? null, images: o.sent.images ?? 0, model: o.model ?? null })
      items.push({ kind: 'reply', t, text: o.assistant ?? '', chars: len(o.assistant), calls: (o.toolCalls ?? []).map((c) => ({ label: callLabel(c.name, c.args), args: c.args ?? null })), usage: o.usage ?? null, model: o.model ?? null })
    } else if (o.tool) {
      // chars: the answer's whole size as sent; an older line has only its first 4000 kept (atLeast).
      items.push({ kind: 'result', t, tool: callLabel(o.tool, o.args), text: o.result ?? '', chars: o.chars ?? len(o.result), atLeast: o.chars === undefined && len(o.result) >= 4000, isError: Boolean(o.isError), ms: o.ms ?? null, images: o.images ?? 0 })
    } else if (o.pictures) {
      items.push({ kind: 'pictures', t, pictures: o.pictures.map((p) => ({ file: /^view-[\w-]+\.\w+$/.test(p.file ?? '') ? p.file : null, mime: p.mime ?? null, bytes: p.bytes ?? null, sent: p.sent === true })) })
    } else if (o.user !== undefined) {
      items.push({ kind: 'note', t, text: o.user, chars: len(o.user), handoverAsk: o.handoverAsk === true })
    } else if (o.handover !== undefined) {
      items.push({ kind: 'handover', t, text: o.handover, chars: len(o.handover) })
    } else if (o.reviewerAsked) {
      const r = o.reviewerAsked
      items.push({ kind: 'reviewer', t, model: r.model ?? null, system: r.system ?? '', text: r.text ?? '', chars: len(r.system) + len(r.text), pictures: (r.pictures ?? []).map((p) => ({ mime: p.mime ?? null, bytes: p.bytes ?? null, sent: true })) })
    } else if (o.reviewer !== undefined) {
      items.push({ kind: 'reviewerReply', t, text: o.reviewer, chars: len(o.reviewer) })
    } else if (o.fallback) {
      items.push({ kind: 'fallback', t, ...o.fallback })
    } else if (o.overflow !== undefined) {
      items.push({ kind: 'overflow', t, handover: o.handover === true })
    }
  }
  return { runs, totals: totalsOf(runs), partial: runs.some((r) => !r.start), cut, found: true }
}

/**
 * What went to the model in all, each piece counted once: the text the app sent (system prompts, openings,
 * notes, tool answers, what the second model was shown), the pictures and their bytes, the calls made, and,
 * where the transcript says, the sum of every request's size (each carries the conversation so far).
 */
function totalsOf(runs) {
  const t = { runs: runs.length, requests: 0, sentChars: 0, requestChars: 0, requestKnown: true, pictures: 0, pictureBytes: 0, picturesKept: 0, hiddenNames: runs.length > 0 && runs.every((r) => r.start?.hiddenNames) }
  for (const run of runs) {
    for (const [i, it] of run.items.entries()) {
      if (['system', 'opening', 'note', 'result', 'reviewer'].includes(it.kind)) t.sentChars += it.chars ?? 0
      if (it.kind === 'reply') {
        t.requests++
        const req = run.items[i - 1]
        if (req?.kind === 'request' && req.chars != null) t.requestChars += req.chars
        else t.requestKnown = false
      }
      for (const p of it.kind === 'pictures' || it.kind === 'reviewer' ? it.pictures : []) {
        if (p.sent) {
          t.pictures++
          t.pictureBytes += p.bytes ?? 0
        } else t.picturesKept++
      }
    }
  }
  return t
}
