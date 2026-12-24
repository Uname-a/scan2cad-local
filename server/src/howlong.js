// SPDX-License-Identifier: AGPL-3.0-only
// About how long a run takes (STUDIO.md W46): from the clocks of past runs
// here (runclock.js, result.clock) by the same route and the same AI model.
// Not said until three such runs are known.
//
// Scaled by the scan's size, stage by stage. Timed on three parts of 135,000
// to 1,365,000 triangles (GPU.md GP2), the stages that read the scan took
// about as many times longer as it was larger; the modelling, the review and
// the measuring followed the part's shape instead, not the scan's size. So
// the first are scaled, the rest taken as they were. The size is the scan
// file's bytes, the one measure known before a scan is sent, and compared
// only between files of one format.

import fs from 'node:fs'
import path from 'node:path'
import { modelLabel } from './cost.js'
import { madeByRun } from './pipeline.js'

/** Fewer past runs than this say nothing. */
export const MIN_RUNS = 3
/** The newest runs that count. */
const MOST_RUNS = 10
/** The most results read from the disk for one answer. */
const MOST_READ = 60
/** The stages that go through the whole scan. */
const SCAN_STAGES = new Set(['ingest', 'cleanfirst', 'merge', 'open', 'wrap', 'inspect', 'repair', 'align'])
/** What comes in with a scan and is none: pictures, materials, marker lists, named points. */
const BESIDE = /\.(mtl|png|jpe?g|bmp|webp|gif|bin|mkf|p3|csv|json)$/i
const FINISHED = ['done', 'target_reached', 'not_done', 'changed']

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/** The scan's size among a job's files, [{ name, bytes }]: { format, bytes }, the pieces of one part added up. Null with no scan. */
export function scanSize(files) {
  const scans = files.filter((f) => f.bytes > 0 && !BESIDE.test(f.name)).map((f) => ({ bytes: f.bytes, format: path.extname(f.name).slice(1).toLowerCase() }))
  // A STEP beside a scan is the part it is checked against.
  const meshes = scans.filter((f) => !/^(step|stp)$/.test(f.format))
  const own = (meshes.length ? meshes : scans).sort((a, b) => b.bytes - a.bytes)
  if (!own.length) return null
  const { format } = own[0]
  return { format, bytes: own.filter((f) => f.format === format).reduce((n, f) => n + f.bytes, 0) }
}

/**
 * How a run would be made: { route: 'inspect' | 'profile' | 'agent', model } (the model by its label, null where none
 * works), or null for the person's own AI agent, whose pace is not the app's to tell. settings as get() gives them;
 * llm: the job's own choice of a model ({ provider, model }) in place of Settings'.
 */
export function routeFor(settings, { purpose = null, llm = null } = {}) {
  if (purpose === 'clean') return null
  if (purpose === 'inspect') return { route: 'inspect', model: null }
  const provider = llm?.provider ?? (settings.pipeline?.useLlm ? settings.llm?.provider : 'none')
  if (provider === 'external') return null
  if (!provider || provider === 'none') return { route: 'profile', model: null }
  return { route: 'agent', model: modelLabel(provider, llm ? llm.model : settings.llm?.model) }
}

/** A finished run from its result.json: { route, model, clock, size }, or null where its clock does not tell a whole run of one route. */
export function pastRun(result, size = null) {
  const clock = result?.clock
  if (!clock?.stages || !(Object.values(clock.stages).reduce((n, s) => n + s, 0) > 0)) return null
  if (result.route === 'inspect') return { route: 'inspect', model: null, clock, size }
  const a = result.agent
  if (!a) return result.route === 'profile' ? { route: 'profile', model: null, clock, size } : null
  // Not one model's run from end to end: another carried on, it broke off, or it came later to a part already built.
  if (a.external || a.error || a.fallback || !clock.modelling) return null
  return { route: 'agent', model: a.model, clock, size }
}

/**
 * About how many seconds a run takes: { seconds, runs }, the middle of what the past runs like it say, or null with
 * fewer than three of them. like: { route, model } (routeFor); size: the scan's (scanSize), or null where not known;
 * runs: pastRun's, newest first.
 */
export function aboutHowLong({ like, size = null, runs }) {
  if (!like) return null
  const same = runs.filter((r) => r && r.route === like.route && r.model === like.model).slice(0, MOST_RUNS)
  if (same.length < MIN_RUNS) return null
  const said = same.map((r) => {
    const times = size && r.size?.bytes > 0 && r.size.format === size.format ? size.bytes / r.size.bytes : 1
    return Object.entries(r.clock.stages).reduce((n, [stage, s]) => n + s * (SCAN_STAGES.has(stage) ? times : 1), 0)
  })
  return { seconds: Math.round(median(said)), runs: same.length }
}

/** The scan's size in a job's folder, or null. */
export function sizeIn(dir) {
  try {
    const input = path.join(dir, 'input')
    const files = fs.readdirSync(input, { withFileTypes: true }).filter((f) => f.isFile() && !madeByRun(f.name))
    return scanSize(files.map(({ name }) => ({ name, bytes: fs.statSync(path.join(input, name)).size })))
  } catch {
    return null
  }
}

/** The past runs of a store of jobs, newest first, each result read once: a function taking what they are to be like. */
export function runsOf(jobs) {
  const read = new Map() // job id → { finished, run }
  return (like) => {
    const out = []
    let left = MOST_READ
    const done = [...jobs.jobs.values()].filter((j) => FINISHED.includes(j.status) && j.result?.route && (j.result.route === 'inspect') === (like?.route === 'inspect'))
    for (const j of done.sort((a, b) => String(b.finished).localeCompare(String(a.finished)))) {
      let kept = read.get(j.id)
      if (kept?.finished !== j.finished) {
        if (left-- <= 0) break
        const dir = jobs.dirOf(j.id)
        let result = null
        try {
          result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
        } catch {
          /* cleaned up, or cut short: it tells nothing */
        }
        kept = { finished: j.finished, run: result && pastRun(result, sizeIn(dir)) }
        read.set(j.id, kept)
      }
      if (kept.run && kept.run.route === like?.route && kept.run.model === like.model) out.push(kept.run)
      if (out.length >= MOST_RUNS) break
    }
    return out
  }
}
