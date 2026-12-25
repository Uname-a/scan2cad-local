// SPDX-License-Identifier: AGPL-3.0-only
// A part's sketches changed piece by piece (ROADMAP C4; public/sketcher.js is
// the sheet): lines, arcs and circles moved, drawn and taken out, relations
// and dimensions given and let go, over the scan's cut. Banana Scan solves
// them (reverse_sketch_edit); here the steps are checked, played and read back.
//
// A change is a list of steps, not the sketch it comes to: a fitted piece
// moved by hand lets its scan points go, and a sketch handed back whole has
// them again and pulls it back. Played from the part as saved, the same steps
// come to the same sketch. They are played in one go, so that nothing is built
// but once, after the last.

import { refusedOf } from './studiogroups.js'

// Shared with the page: Studio's window plays the steps itself, in its own session (public/studio/sketch-edit.js).
export { followed, nearOf, openingCut, playOp, scanCut, sheetOf, vanished } from '../public/sketchmath.js'

/** A step's parts, and what each may hold. */
const OP_KEYS = new Set(['set', 'add', 'remove', 'trim'])
const ADD_KEYS = new Set(['entities', 'shapes', 'constraints', 'patterns', 'rounds', 'fit', 'infer'])
const PIECES = new Set(['line', 'arc', 'circle', 'point', 'spline'])
/** What of the scan's cut a step fits a piece to: a stretch a stroke was drawn along (public/sketchtools.js stretchStep). */
const FIT_KEYS = new Set(['chains', 'within', 'share', 'joinCorners', 'detail', 'arcs', 'spline', 'level'])
const SHAPES = new Set(['rectangle', 'slot', 'polygon', 'polyline', 'ellipse', 'circle'])
export const RELATIONS = ['coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'tangent', 'concentric', 'equal', 'pointOn', 'collinear', 'symmetric', 'length', 'distance', 'radius', 'diameter', 'angle']
export const MAX_OPS = 300
/** The engine takes so many calls in one go. */
const BATCH = 200
const MAX_CHARS = 200000

/** Every number in it a number, and nothing deeper than a step is. */
function sound(v, depth = 0) {
  if (depth > 8) return false
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) < 1e6
  if (v === null || typeof v === 'boolean') return true
  if (typeof v === 'string') return v.length <= 200
  if (Array.isArray(v)) return v.every((x) => sound(x, depth + 1))
  if (typeof v === 'object') return Object.values(v).every((x) => sound(x, depth + 1))
  return false
}

const plain = (o) => Boolean(o) && typeof o === 'object' && !Array.isArray(o)

/** The steps of a change, checked; throws with the one that cannot be. Banana Scan refuses the rest by what the sketch holds. */
export function checkOps(ops) {
  if (!Array.isArray(ops)) throw new Error('A sketch changes by a list of steps.')
  if (ops.length > MAX_OPS) throw new Error(`A sketch takes at most ${MAX_OPS} steps at once.`)
  if (JSON.stringify(ops).length > MAX_CHARS) throw new Error('The steps of the sketch are too long.')
  ops.forEach((op, i) => {
    const bad = (why) => {
      throw new Error(`Step ${i + 1} of the sketch: ${why}.`)
    }
    if (!plain(op) || !Object.keys(op).length) bad('it changes nothing')
    for (const k of Object.keys(op)) if (!OP_KEYS.has(k)) bad(`“${k}” is not a change`)
    if (!sound(op)) bad('a number in it is none')
    if (op.set !== undefined && (!plain(op.set) || !Object.keys(op.set).length || !Object.values(op.set).every(plain))) bad('set names pieces and where they go')
    if (op.trim !== undefined && (!Array.isArray(op.trim) || !op.trim.every((x) => Number.isInteger(x?.piece) && Array.isArray(x.at) && x.at.length === 2))) bad('trim names a piece and a point on it')
    if (op.remove !== undefined) {
      const r = op.remove
      if (!plain(r) || Object.keys(r).some((k) => !['pieces', 'constraints'].includes(k)) || !Object.values(r).every((a) => Array.isArray(a) && a.every(Number.isInteger))) bad('remove names pieces and relations')
    }
    if (op.add !== undefined) {
      const a = op.add
      if (!plain(a)) bad('add lists what is new')
      for (const k of Object.keys(a)) if (!ADD_KEYS.has(k)) bad(`“${k}” cannot be added`)
      for (const k of ['entities', 'shapes', 'constraints', 'patterns', 'rounds']) if (a[k] !== undefined && (!Array.isArray(a[k]) || !a[k].every(plain))) bad(`${k} is a list`)
      if (a.entities?.some((e) => !PIECES.has(e.kind) || 'source' in e || 'projected' in e)) bad('a line, an arc, a circle, a point or a curve')
      if (a.shapes?.some((s) => !SHAPES.has(s.kind))) bad('a rectangle, a slot, a polygon or an ellipse')
      if (a.fit !== undefined && !(plain(a.fit) && plain(a.fit.within) && Object.keys(a.fit).every((k) => FIT_KEYS.has(k)))) bad('fit names a stretch of the scan’s cut')
      if (a.constraints?.some((c) => !RELATIONS.includes(c.kind))) bad('a relation or a dimension')
    }
  })
  return ops
}

/** What the steps come to, in words: "2 pieces moved, 1 drawn, 1 relation added". */
export function opsWords(ops) {
  const moved = new Set()
  let drawn = 0
  let gone = 0
  let held = 0
  let freed = 0
  let trimmed = 0
  for (const op of ops) {
    for (const id of Object.keys(op.set ?? {})) moved.add(id)
    drawn += (op.add?.entities?.length ?? 0) + (op.add?.shapes?.length ?? 0) + (op.add?.rounds?.length ?? 0) + (op.add?.patterns?.length ?? 0) + (op.add?.fit ? 1 : 0)
    gone += op.remove?.pieces?.length ?? 0
    // A dimension given another value is taken out and put back: one change.
    const back = new Set((op.add?.constraints ?? []).map((c) => c.id).filter((id) => id !== undefined))
    held += op.add?.constraints?.length ?? 0
    freed += (op.remove?.constraints ?? []).filter((id) => !back.has(id)).length
    trimmed += op.trim?.length ?? 0
  }
  const n = (k, one, many) => (k ? [`${k} ${k === 1 ? one : many}`] : [])
  return [...n(moved.size, 'piece moved', 'pieces moved'), ...n(drawn, 'drawn', 'drawn'), ...n(gone, 'piece taken out', 'pieces taken out'), ...n(trimmed, 'trimmed', 'trimmed'), ...n(held, 'relation or dimension set', 'relations or dimensions set'), ...n(freed, 'relation let go', 'relations let go')].join(', ')
}

/**
 * The steps played on a sketch in one go, the part built once, after the last. The features above it are not held back by
 * the rollback bar for it: those it holds back the engine passes over when a sketch changes, and a body made of a region
 * that a step cuts in two would be made of one part of it alone.
 */
export async function playOps(call, sketch, ops) {
  const calls = ops.map((op) => ({ tool: 'reverse_sketch_edit', arguments: { sketch, ...op, detail: 'brief' } }))
  for (let i = 0; i < calls.length; i += BATCH) {
    const no = refusedOf((await call('bananascan_batch', { calls: calls.slice(i, i + BATCH), build: 'end' }))?.json)
    if (no) throw new Error(no.error)
  }
}
