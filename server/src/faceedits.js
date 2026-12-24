// SPDX-License-Identifier: AGPL-3.0-only
// Faces picked on the finished part (the 3D view's faces of the STEP file,
// stepfaces.js) deleted, or combined into one, as a CAD program's direct edit
// does. Both are Banana Scan's Delete face: the faces taken off, those round
// them run on to close the gap. Combined, faces of one extruded outline become one
// smooth face through its sketch (facecurve.js); of others the largest face
// picked is the one that stays, and runs on over the rest.
//
// A face is known by what it is — its kind, its middle, its area, which way it
// faces — and found by that on the body as it stands when the edit is made:
// the STEP's order of faces is not the engine's. One not found, faces that do
// not touch, or a gap that does not close is refused, and nothing is changed.

import { isGone, orElse } from './afresh.js'
import { combineByCurve } from './facecurve.js'

const KINDS = ['plane', 'cylinder', 'cone', 'sphere', 'torus', 'other']
/** The most faces one edit takes. */
const MOST = 200
const num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** An edit of faces as the page sends it, checked: { op, faces, whole }, or a reason. */
export function checkFaceEdit(e) {
  if (!['delete', 'combine'].includes(e?.op)) return 'Delete the faces, or combine them.'
  const faces = Array.isArray(e.faces) ? e.faces : []
  if (!faces.length) return 'Pick the faces on the part.'
  if (e.op === 'combine' && faces.length < 2) return 'Pick two faces or more to combine.'
  if (faces.length > MOST) return `At most ${MOST} faces at once.`
  if (!faces.every((f) => KINDS.includes(f?.kind) && num3(f.at) && num3(f.way) && f.area > 0)) return 'A face picked has no place.'
  return { op: e.op, whole: e.op === 'delete' && e.whole === true, faces: faces.map(({ kind, at, way, area }) => ({ kind, at, way, area })) }
}

/** What the feature is called: "Delete 2 faces", "Combine 3 faces". */
export const faceEditWord = (e) => `${e.op === 'combine' ? 'Combine' : 'Delete'} ${e.faces.length} ${e.faces.length === 1 ? 'face' : 'faces'}`

/**
 * The face of a body's list (reverse.body.describe) that a picked one is: its index, or null. The page reads a face's
 * area and middle off its triangles, so both are a little off the surface's own: by a few hundredths on a small face,
 * by up to a hundredth of its size on a large round one.
 */
export function findFace(list, f, taken = new Set()) {
  const size = Math.sqrt(f.area)
  const reach = 0.1 + 0.02 * size
  let best = null
  for (const g of list) {
    if (taken.has(g.index) || g.kind !== f.kind || !num3(g.centroid)) continue
    const off = apart(g.centroid, f.at)
    const more = Math.abs(Math.log(Math.max(g.area, 1e-9) / f.area))
    if (off > reach || Math.abs(g.area - f.area) > 0.01 + 0.05 * f.area) continue
    // A thin wall's two sides lie close: told apart by the way they face.
    if (f.kind === 'plane' && num3(g.normal) && dot(g.normal, f.way) < 0.9) continue
    const score = off / reach + more / 0.05
    if (!best || score < best.score) best = { index: g.index, score }
  }
  return best?.index ?? null
}

/** Whether the faces hang together, each reached from the first over an edge two of them share. edges: [{ faces: [i, j] }]. */
export function connected(indices, edges) {
  const want = new Set(indices)
  const seen = new Set([indices[0]])
  for (let grew = true; grew; ) {
    grew = false
    for (const { faces } of edges) {
      const on = (faces ?? []).filter((i) => want.has(i))
      if (on.length < 2 || !on.some((i) => seen.has(i))) continue
      for (const i of on) if (!seen.has(i)) grew = Boolean(seen.add(i))
    }
  }
  return seen.size === want.size
}

/** How large the face kept is after the others were taken off: the largest on its own surface, by its kind and its place. */
export function sizeNow(list, was) {
  const same = list.filter((g) => {
    if (g.kind !== was.kind) return false
    if (was.kind === 'plane') return dot(g.normal, was.normal) > 1 - 1e-6 && Math.abs(dot(g.normal, g.centroid) - dot(was.normal, was.centroid)) < 0.01
    if (was.radius !== undefined) return Math.abs((g.radius ?? Infinity) - was.radius) < 1e-3 && (!was.center || !was.axis || offAxis(g.center, was) < 0.01)
    return true
  })
  return Math.max(0, ...same.map((g) => g.area))
}
function offAxis(p, { center, axis }) {
  if (!num3(p)) return Infinity
  const d = p.map((v, k) => v - center[k])
  const t = dot(d, axis)
  return Math.hypot(...d.map((v, k) => v - t * axis[k]))
}

/** How long the engine may work on closing over the faces, s: most take under three, a large face among many can run on for minutes. */
export const LIMIT_S = 30

/**
 * Make the edit on the part (call: (tool, args) → { json }), and answer with a line about it. a: checkFaceEdit's, with
 * its name. bodies: the closed ones' names. A refusal leaves the part as it was.
 */
export async function makeFaceEdit(call, a, bodies) {
  const describe = async (body) => (await call('reverse_body_describe', { body })).json?.bodies?.[0] ?? {}
  // The body the faces are on: the one that has them all.
  let on = null
  let most = 0
  for (const body of bodies) {
    const { faceList = [], edgeList = [] } = await describe(body)
    const taken = new Set()
    for (const f of a.faces) {
      const i = findFace(faceList, f, taken)
      if (i !== null) taken.add(i)
    }
    if (taken.size === a.faces.length) {
      on = { body, faceList, edgeList, indices: [...taken] }
      break
    }
    most = Math.max(most, taken.size)
  }
  if (!on) throw new Error(`${a.name}: ${most ? `only ${most} of the ${a.faces.length} faces picked` : a.faces.length === 1 ? 'the face picked is not' : 'none of the faces picked'} ${a.faces.length === 1 && !most ? 'on' : 'are on one body of'} the part as it is now. Pick them again.`)
  const { body, faceList, edgeList, indices } = on
  const faceAt = new Map(faceList.map((f) => [f.index, f]))
  let gone = indices
  let kept = null
  if (a.op === 'combine') {
    if (!connected(indices, edgeList)) throw new Error(`${a.name}: the faces picked do not all touch. Pick faces that lie side by side.`)
    const curved = await combineByCurve(call, { faces: indices.map((i, n) => ({ ...faceAt.get(i), way: a.faces[n].way })), body, before: faceList.length, describe })
    if (curved) return `combined ${indices.length} faces into one ${curved.word} face`
    kept = indices.map((i) => faceAt.get(i)).sort((x, y) => y.area - x.area)[0]
    gone = indices.filter((i) => i !== kept.index)
  }
  const back = () => call('reverse_feature_remove', { feature: a.name, detail: 'none' }).catch(orElse(null))
  const t0 = Date.now()
  let r
  try {
    r = await call('reverse_feature_add', { feature: { kind: 'deleteFace', name: a.name, body, faces: gone, ...(a.whole ? { whole: true } : {}) }, detail: 'none', limit: LIMIT_S })
  } catch (err) {
    if (isGone(err) || Date.now() - t0 < LIMIT_S * 1000) throw err
    // Stopped by the engine at the limit: the feature is left there, suppressed.
    await back()
    throw new Error(`${a.name}: closing the gap was given up after ${LIMIT_S} s. Pick fewer faces, or smaller ones.`, { cause: err })
  }
  if ((r.json?.status ?? 'ok') !== 'ok') {
    await back()
    throw new Error(a.op === 'combine' ? `${a.name}: they do not come to one face that closes the part. Pick faces that lie side by side and go on smoothly from one to the next.` : `${a.name}: the faces round them do not run on to close the gap. Pick every face of the hole, boss or round, or fewer faces.`)
  }
  const now = (await describe(body)).faceList ?? []
  if (kept) {
    // One still there, or closed over by other faces: not what was asked.
    const over = gone.reduce((s, i) => s + faceAt.get(i).area, 0)
    if (now.length > faceList.length - gone.length || sizeNow(now, kept) - kept.area < over / 2) {
      await back()
      throw new Error(`${a.name}: they do not come to one face. Pick faces that lie side by side and go on smoothly from one to the next.`)
    }
    return `combined ${indices.length} faces into one`
  }
  const n = Math.max(gone.length, faceList.length - now.length)
  return `deleted ${n} ${n === 1 ? 'face' : 'faces'}`
}
