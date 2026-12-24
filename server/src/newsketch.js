// SPDX-License-Identifier: AGPL-3.0-only
// A sketch on a new plane, drawn by hand in the sketch editor (ROADMAP C4), and
// what is made of it: a boss added to the part or a cut taken out of it. The
// plane is one of the part's own at a height, or a flat face of the scan. The
// engine keeps no empty sketch, so it starts with two construction lines
// crossing where the plane is looked at, or, where asked, with the scan's
// outline there. Played from the part as saved it comes out the same each time,
// its pieces' numbers with it, so the steps drawn on it can be played again.

import { isGone, orElse } from './afresh.js'
import { checkOps, opsWords, playOps } from './sketchedit.js'

const num3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5)
const AXES = ['x', 'y', 'z']
const ACROSS = ['yz', 'xz', 'xy']
const r4 = (v) => Number(v.toFixed(4)) + 0
/** A face this near square to an axis is on that axis' plane, degrees. */
const SQUARE_DEG = 0.5
/** The scan's outline under a face is read this far into the part, mm: on the face itself the cut runs along its scatter. */
export const UNDER = 0.4
/** A boss starts this far in the part, and a cut this far out of it, mm: a face read a hair off the part's would leave a gap or a skin. */
const ROOT = 0.3
export const MAX_NEW = 20
export const EXTRUDES = ['join', 'cut']

/** Where a new sketch lies, checked: { normal, point, scan } — normal the way out of the part — or a reason. */
export function checkPlane(p) {
  if (!num3(p?.normal) || !num3(p?.point)) return 'A new sketch needs its plane.'
  const l = Math.hypot(...p.normal)
  if (!(l > 0.5)) return 'A new sketch needs its plane.'
  const n = p.normal.map((v) => v / l)
  const k = n.findIndex((v) => Math.abs(v) >= Math.cos((SQUARE_DEG * Math.PI) / 180))
  return { normal: k < 0 ? n : [0, 1, 2].map((j) => (j === k ? Math.sign(n[k]) : 0)), point: p.point.map(Number), scan: p.scan === true }
}

/** A new sketch as the page sends it, checked: { plane, ops, extrude } or a reason. */
export function checkNewSketch(e) {
  const plane = checkPlane(e?.plane)
  if (typeof plane === 'string') return plane
  let ops
  try {
    ops = checkOps(e.ops ?? [])
  } catch (err) {
    return err.message
  }
  if (!ops.length && !plane.scan) return 'Draw something on the new sketch first.'
  const x = e.extrude
  if (!EXTRUDES.includes(x?.op) || !(x.depth > 0) || x.depth > 5000) return 'Say whether the new sketch adds or cuts, and how far.'
  return { plane, ops, extrude: { op: x.op, depth: Number(x.depth) } }
}

/** The plane as the engine takes it, and which way its normal runs against the plane's own (1 or −1). */
export function enginePlane({ normal, point }) {
  const k = normal.findIndex((v) => Math.abs(v) === 1)
  if (k < 0) return { plane: { kind: 'oriented', point: point.map(r4), normal }, way: 1, axis: -1 }
  return { plane: { kind: 'world', axis: AXES[k], offset: r4(point[k]) }, way: normal[k], axis: k }
}

/** The new sketch made, last in the tree: { id, name }. call: (tool, args) → { json }, throwing what the engine refuses. */
export async function makeNewSketch(call, spec, name) {
  const { plane, way, axis } = enginePlane(spec)
  const refused = (r) => (r?.json?.status ?? 'ok') !== 'ok' || !Number.isFinite(r?.json?.id)
  if (spec.scan && axis >= 0) {
    // The scan's outline, read a little way in and drawn on the plane itself.
    const at = r4(spec.point[axis] - way * UNDER)
    const sec = (await call('section_cut', { across: ACROSS[axis], offset: at, name: `${name} cut` }).catch(orElse(null)))?.json?.section
    const fit = { chains: 'all', closeGaps: 0.5, accept: { sigmas: 2, kinds: ['tangent', 'horizontal', 'vertical'] } }
    const made = sec?.id ? await call('reverse_feature_add', { feature: { kind: 'sketch', name, plane: { kind: 'section', id: sec.id, offset: r4(spec.point[axis] - at) }, sketch: { fit } }, detail: 'none' }).catch(orElse(null)) : null
    if (made && !refused(made)) return { id: made.json.id, name }
    if (Number.isFinite(made?.json?.id)) await call('reverse_feature_remove', { feature: name, detail: 'none' }).catch(orElse(null))
  }
  const frame = (await call('reverse_plane_describe', { plane })).json
  const uv = (b) => b && frame?.origin && b.reduce((s, v, j) => s + v * (spec.point[j] - frame.origin[j]), 0)
  const [u, v] = [r4(uv(frame?.basisU) ?? 0), r4(uv(frame?.basisV) ?? 0)]
  const cross = [
    { kind: 'line', a: [u - 10, v], b: [u + 10, v], construction: true },
    { kind: 'line', a: [u, v - 10], b: [u, v + 10], construction: true },
  ]
  const r = await call('reverse_feature_add', { feature: { kind: 'sketch', name, plane, sketch: { entities: cross } }, detail: 'none' })
  if (refused(r)) throw new Error(`${name} could not be made there.`)
  return { id: r.json.id, name }
}

/** A name of its own for what is added by hand: "Sketch (by hand 2)". */
export function freeName(word, taken) {
  for (let k = 1; ; k++) {
    const name = `${word} (by hand${k > 1 ? ` ${k}` : ''})`
    if (!taken.has(name)) return name
  }
}

/**
 * A new sketch and what is made of it, on the part's body; taken off again, and said, where it cannot be built. a: { plane,
 * ops, extrude, sketch (its name), name (the feature's) }. Returns a line for the part's history.
 */
export async function addNewSketch(call, a, body) {
  const made = []
  try {
    const { id } = await makeNewSketch(call, a.plane, a.sketch)
    made.push(a.sketch)
    if (a.ops.length) await playOps(call, id, a.ops)
    const { way } = enginePlane(a.plane)
    // Added, away from the part; cut, into it: along the way the plane looks, or against it.
    const along = way * (a.extrude.op === 'join' ? 1 : -1)
    const [from, to] = along > 0 ? [-ROOT, a.extrude.depth] : [-a.extrude.depth, ROOT]
    const r = await call('reverse_feature_add', { feature: { kind: 'extrude', name: a.name, sketchId: a.sketch, regions: 'all', extent: { kind: 'distance', from, to }, op: a.extrude.op, target: body }, detail: 'none' })
    made.push(a.name)
    if ((r.json?.status ?? 'ok') !== 'ok') throw new Error(r.json?.failed?.[0]?.message ?? r.json?.error ?? 'the kernel refused it')
  } catch (err) {
    if (isGone(err)) throw err
    for (const feature of made.reverse()) await call('reverse_feature_remove', { feature, detail: 'none' }).catch(orElse(null))
    throw new Error(`${a.name} could not be built: ${err.message.replace(/^[a-z_]+: /, '')}`, { cause: err })
  }
  return `added ${a.name}, ${a.extrude.depth} mm${a.ops.length ? ` (${opsWords(a.ops)})` : ''}`
}
