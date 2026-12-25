// SPDX-License-Identifier: AGPL-3.0-only
// The line of a curve that stands on the part (PARITY.md X15): asked of the
// engine by the planes square to it at stations along it, and kept until the
// part changes. The view draws it as it draws a sketch, the pattern along a
// curve stands its copies by it.

import { t } from '../i18n.js'
import { lenText } from '../lengths.js'
import { endsOf, lineThrough, stationNear, standsAt } from './curvemaths.js'
import { plainly } from './plaintext.js'
import { call, featureFull, session } from './session.js'

/** So many stations are asked for at once: the most the engine gives. */
const STATIONS = 200
const quietly = (tool, args) => call(tool, args, { quiet: true })

/** The line of a curve, or of a sketch (kind), as places along it ([x, y, z] each), or null where it does not build. */
export async function runOf(id, by = quietly, kind = 'curve') {
  const r = await by('reverse_plane_along_path', { path: { [kind]: id }, stations: { count: STATIONS }, create: false })
  return r.ok && r.json?.planes?.length > 1 ? lineThrough(r.json.planes, Boolean(r.json.closed)) : null
}

/**
 * Where the copies of a pattern stand along a curve or a sketch's line, as the engine stands them: from where what is
 * repeated lies nearest it, the way more of it is left. on: its row; middle: of what is repeated; step: mm from one to
 * the next, 0 evenly to its end. { frames: the plane across it at each, step }; thrown in words where they do not fit.
 */
export async function standsAlong(on, middle, count, step) {
  const path = { [on.kind]: on.id, from: middle }
  const read = async (stations) => {
    const r = await quietly('reverse_plane_along_path', { path, stations, create: false })
    if (!r.ok) throw new Error(plainly(r.error))
    return r.json
  }
  const all = await read({ count: STATIONS })
  // The length is told rounded: a hair short of it, for the last one not to lie past the end.
  const length = all.closed ? all.length : Math.min(all.length, all.planes.at(-1).s) - 0.002
  const s = standsAt({ near: stationNear(all.planes, length, all.closed, middle), length, closed: all.closed }, count, step)
  if (s.most) throw new Error(t('{length} of “{name}” is left from where the first lies: at most {most} that far apart, or {far} from one to the next.', { length: lenText(s.left, 1), name: on.name, most: s.most, far: lenText(s.left / (all.closed ? count : count - 1), 2) }))
  const frames = []
  for (let i = 0; i < s.at.length; i += STATIONS) frames.push(...(await read({ at: s.at.slice(i, i + STATIONS) })).planes)
  return { frames, step: s.step }
}

/** A curve as the view draws a sketch: { id, name, ends }, or null. Read once a state of the part. */
let kept = { seq: -1, by: new Map() }
export async function curveDrawn(id) {
  if (kept.seq !== session.state?.seq) kept = { seq: session.state?.seq ?? -1, by: new Map() }
  const { by } = kept
  if (!by.has(id)) by.set(id, readLine(id))
  // One that could not be read is asked for again the next time.
  return by.get(id).catch(() => (by.delete(id), null))
}
async function readLine(id) {
  const [full, run] = await Promise.all([featureFull(id), runOf(id)])
  return full && run ? { id, name: full.name, ends: endsOf(run) } : null
}
