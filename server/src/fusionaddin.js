// SPDX-License-Identifier: AGPL-3.0-only
// What the Fusion add-in (ROADMAP D2, server/integrations/fusion/Scan2CAD) asks
// for: the finished parts with a feature tree, one part's steps, and the
// add-in itself as a zip. All read-only, behind the API's token like the rest.
//
// The steps are the ones the part's Fusion script is written from (cadscript.js
// scriptPlan), sent as data: the add-in runs them with the runner it was
// shipped with, never code it was handed.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { broughtWords } from './broughtin.js'
import { FUSION_DIR, fusionSteps, wholePlan } from './cadscript.js'
import { zipFiles } from './zip.js'

/**
 * The plan's format, as the add-in's client.py (FORMATS) takes it: up when an older runner could not read it. A part with
 * a gear's outline in it is of the second (ROADMAP A5), one with a body brought in from a STEP, gear or not, of the third
 * (PARITY.md X38); any other an add-in put in before those still builds.
 */
export const PLAN_FORMAT = 1
export const GEAR_FORMAT = 2
export const PLAN_WITH_BODIES = 3

const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])

/** { name, rev, steps, missed, brought, parameters } of a part from its folder (cad-tree.json, beside which its script was written), or null. */
export function readPlan(dir, name) {
  try {
    // Its script in out/: the tree is this part's as it stands, and it has steps.
    if (!fs.readdirSync(path.join(dir, 'out')).some((f) => f.endsWith('_fusion.py'))) return null
    const plan = wholePlan(JSON.parse(fs.readFileSync(path.join(dir, 'cad-tree.json'), 'utf8')), 'fusion')
    if (!plan.steps.length) return null
    const built = {
      steps: fusionSteps(plan.steps),
      parameters: plan.parameters.map((p) => [p.name, p.expression, Number.isFinite(p.value) ? p.value : null]),
    }
    // The version: what is built, so a part exported again unchanged, or renamed, is not called changed.
    const rev = crypto.createHash('sha256').update(JSON.stringify(built)).digest('hex').slice(0, 16)
    const format = built.steps.some((s) => s.kind === 'body') ? PLAN_WITH_BODIES : built.steps.some((s) => s.teeth) ? GEAR_FORMAT : PLAN_FORMAT
    return { format, name, rev, missed: plan.missed, brought: broughtWords(plan.steps), ...built }
  } catch {
    return null
  }
}

/** The parts Fusion can build, newest first. Each part's tree is read again only when its file has changed. */
export function fusionParts(jobs, cache = new Map()) {
  const out = []
  for (const j of jobs.list()) {
    if (!FINISHED.has(j.status)) continue
    const dir = jobs.dirOf(j.id)
    let seen
    try {
      const st = fs.statSync(path.join(dir, 'cad-tree.json'))
      seen = `${st.mtimeMs}:${st.size}`
    } catch {
      continue
    }
    if (cache.get(j.id)?.seen !== seen) {
      const p = readPlan(dir, j.name)
      cache.set(j.id, { seen, known: p && { rev: p.rev, steps: p.steps.length, missed: p.missed.length, brought: p.brought.length } })
    }
    const { known } = cache.get(j.id)
    if (known) out.push({ id: j.id, name: j.name, status: j.status, finished: j.finished ?? null, withinT: j.result?.withinT ?? null, T: j.result?.T ?? null, ...known })
  }
  return out.sort((a, b) => String(b.finished ?? '').localeCompare(String(a.finished ?? '')))
}

/** One part's steps for the add-in, or null where there are none. */
export function fusionPart(jobs, id) {
  const j = jobs.get(id)
  return j && FINISHED.has(j.status) ? readPlan(jobs.dirOf(j.id), j.name) : null
}

/** The add-in as a zip with its folder in it (Scan2CAD/), to unpack and add in Fusion. */
export function addinZip(dir = FUSION_DIR) {
  const files = []
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === '__pycache__' || e.name.startsWith('.')) continue
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f, `${rel}/${e.name}`)
      else files.push({ name: `${rel}/${e.name}`, data: fs.readFileSync(f), mtime: fs.statSync(f).mtime })
    }
  }
  walk(dir, path.basename(dir))
  return zipFiles(files)
}
