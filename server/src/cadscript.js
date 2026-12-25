// SPDX-License-Identifier: AGPL-3.0-only
// The part's feature tree as a script a CAD program runs to build the part
// again, editable there: a FreeCAD macro (<part>_freecad.FCMacro) and a
// Fusion script (<part>_fusion.py). A STEP carries the solid alone; these
// carry its history — the sketches, the extrusions and revolves made from
// them, the booleans, rounds, chamfers, holes, drafts, shells, the cut by a
// plane and the mirror, and the parameters that drive their numbers.
//
// A body kept beside its own a little smaller, to cut what goes inside its wall
// off (moulded.js), is a copy of it (copyOf).
//
// A part cut by a surface fitted to the scan (a moulded roof) is cut by the same
// surface, read off the engine as heights (heightgrid.js).
//
// What a script cannot build (a thread, a sweep, other surfaces …) comes into
// FreeCAD and Fusion as the body it left, from a STEP at that point of the tree
// (broughtin.js, PARITY.md X38); into SOLIDWORKS it does not, and is named at
// the macro's top and when it runs. The STEP beside them holds the part whole.
// A pattern of a body extruded from a sketch (details.js's hole patterns) is
// drawn as its copies in that sketch: the same part, its count a number there.
//
// Read from Banana Scan once the part is finished (pipeline.js finishPart):
// each feature as reverse.feature.list stores it (detail full), the
// parameters, and the measured elements a hole's or revolve's axis names.

import fs from 'node:fs'
import path from 'node:path'
import { orElse } from './afresh.js'
import { CANNOT, broughtWords, drawable, settle } from './broughtin.js'
import { angleCorner, angleEnds, sketchTies, TIE_WORDS } from './cadties.js'
import { gearSections, gearTooth } from './gearoutline.js'
import { wholeAnswer } from './spilled.js'
import { heightSurface, readHeights, surfaceAt } from './heightgrid.js'
import { back, placed, pointed, rigidOf } from '../public/studio/rigid.js'

/** The Fusion add-in (ROADMAP D2), whose runner the Fusion script carries too. */
export const FUSION_DIR = path.resolve(import.meta.dirname, '..', 'integrations', 'fusion', 'Scan2CAD')

/** The feature kinds the scripts rebuild. */
export const SCRIPTED = new Set(['sketch', 'extrude', 'revolve', 'boolean', 'fillet', 'chamfer', 'hole', 'pattern', 'draft', 'shell', 'cutPlane', 'mirror'])

/** A kind no script builds, in words; one not here by its own name. */
const KIND_WORDS = { network: 'a surface of patches laid over the scan', surface: 'a surface fitted to the scan', import: 'a body brought in from a STEP', replaceFace: 'a face put in another’s place', splitFace: 'a face split in two', extend: 'a surface carried on past its edges', untrim: 'a face as a surface of its own', refitBody: 'a body’s faces moved onto the scan', moveFace: 'faces moved', fill: 'an opening filled', sheet: 'a sheet', rib: 'a rib filled in from one line' }

/** The curves in 3D a feature is led by, by name (PARITY.md X15): a sweep's path, a loft's guides, what a pattern stands along. */
function curvesOf(f, features) {
  const refs = { sweep: [f.path, ...(f.guides ?? [])], loft: f.guides ?? [], pattern: f.mode === 'curve' ? [f.path] : [], split: f.tools ?? [], splitFace: [f.sheet] }[f.kind] ?? []
  return features.filter((x) => x.kind === 'curve' && refs.some((r) => r === x.id || r === x.name)).map((x) => x.name)
}
/** A kind no script builds, in words, with the curves that lead it. */
function unscripted(f, features) {
  const led = curvesOf(f, features)
  return `${KIND_WORDS[f.kind] ?? `a ${f.kind}`}${led.length ? ` led by ${led.join(' and ')}, ${led.length > 1 ? 'curves' : 'a curve'} read off the scan` : ''}`
}

/** What is of a kind the scripts build, but made in a way they have no step for (PARITY.md X18, X19, X22), in words; null where it is not. */
const WHOLE = {
  extrude: (f) => (f.thin ? 'a thin wall along the lines of its sketch' : null),
  fillet: (f) => (f.full?.length ? 'a whole face rounded from side to side' : f.between?.length ? 'a round between two sets of faces' : null),
  shell: (f) => (f.walls?.length ? 'a shell with walls of their own thickness' : null),
}

/** What the scripts are built from, read off the engine: { features, parameters, elements }. */
export async function readTree(call) {
  // A long tree is written to a file past the engine's answer limit (spilled.js).
  const features = wholeAnswer((await call('reverse_feature_list', { detail: 'full' })).json)?.features ?? []
  // A round that runs along its edge has a radius for each end, and the tree not which end is which: read off the part as it stood before the round.
  for (const f of features) {
    if (f.kind !== 'fillet' || !f.variable?.length) continue
    const was = wholeAnswer((await call('reverse_body_describe', { before: f.id }).catch(orElse(null)))?.json)
    const edges = (was?.bodies ?? []).flatMap((b) => b.edgeList ?? [])
    // The nearest by its middle: a sketch changed since moved it by a hair, and the tree keeps the edge as it was picked.
    const off = (e, v) => Math.hypot(...e.mid.map((x, i) => x - v.edge.mid[i]))
    const given = edges.filter((e) => Array.isArray(e.ends) && e.ends.length === 2 && Array.isArray(e.mid))
    for (const v of f.variable) {
      const e = Array.isArray(v.edge?.mid) && given.length ? given.reduce((p, q) => (off(q, v) < off(p, v) ? q : p)) : null
      v.ends = e && off(e, v) < 0.5 ? e.ends : null
    }
  }
  // A body cut by a surface fitted over it: the surface's heights (heightgrid.js), and the side taken away.
  for (const f of features) {
    const t = f.kind === 'split' && !f.suppressed && f.tools?.length === 1 ? features.find((x) => x.id === f.tools[0] || x.name === f.tools[0]) : null
    const n = t?.kind === 'surface' && !f.within && ['largest', 'scan'].includes(f.keep ?? 'scan') ? t.fit?.normal : null
    const axis = Array.isArray(n) ? n.findIndex((v) => Math.abs(v) / Math.hypot(...n) > 0.9999) : -1
    // The scan's points under it look out of the part: what is cut away lies that way.
    const out = axis >= 0 ? (t.regionBox?.normal?.dir?.[axis] ?? 0) : 0
    if (Math.abs(out) < 1e-6) continue
    const was = wholeAnswer((await call('reverse_body_describe', { before: f.id, edges: false }).catch(orElse(null)))?.json)?.bodies?.find((b) => b.id === f.body || b.name === f.body)
    const heights = was?.bounds ? await readHeights(call, { sheet: t.id, axis, box: was.bounds }).catch(orElse(null)) : null
    if (heights) f.heights = { ...heights, away: Math.sign(out) }
  }
  // An extrude up to a body or from one: where it met the body at the last build, which the tree does not keep — read off
  // the edges it made, on the body as it stood just after it (SCANRULER-0.15.md SR5).
  for (const f of features) {
    if (f.kind !== 'extrude' || f.suppressed || f.rolledBack || !['toBody', 'fromBody'].includes(f.extent?.kind)) continue
    const fr = sketchOf(features, f.sketchId)?.frame
    const ids = f.result?.status === 'ok' && Array.isArray(f.result.bodies) ? f.result.bodies : []
    if (!fr?.origin || !ids.length) continue
    const later = features.slice(features.indexOf(f) + 1).filter((g) => !g.suppressed && !g.rolledBack)
    const edges = []
    for (const id of ids) {
      // Before the next feature that works on the body; the engine keeps the part as it stood before each such feature.
      let got = null
      for (const g of later.filter((x) => worksOn(x, id, features)).slice(0, 4)) {
        got = wholeAnswer((await call('reverse_body_describe', { body: id, before: g.id }).catch(orElse(null)))?.json)
        if (got?.bodies?.length) break
      }
      if (!got?.bodies?.length) got = wholeAnswer((await call('reverse_body_describe', { body: id }).catch(orElse(null)))?.json)
      edges.push(...(got?.bodies ?? []).flatMap((b) => b.edgeList ?? []))
    }
    f.found = foundEnd(f, fr, edges)
  }
  const parameters = (await call('reverse_parameter_list', {}).catch(orElse(null)))?.json?.parameters ?? []
  const state = (await call('session_state', {}).catch(orElse(null)))?.json
  const elements = state?.elements ?? []
  // The sections a plane may name (a plane cut, a mirror, an extrude's end): each with its plane in the world.
  const sections = (state?.sections ?? []).filter((s) => Array.isArray(s?.plane?.normal)).map((s) => ({ id: s.id, name: s.name, plane: s.plane }))
  return { features, parameters, elements, sections }
}

const num = (v) => (Number.isFinite(v) ? Number(v.toFixed(10)) : 0)
const py = (v) => JSON.stringify(v)
// A name or note on a comment line, on that line alone: Python ends a comment at a line break (\n or a lone \r), VBA
// too, so a feature named "Boss\nimport os ..." would run as code on the client's machine (AUDIT-2026-11-30 S1).
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g, ' ')
const vec = (p) => `[${p.map(num).join(', ')}]`
const add = (a, b) => a.map((v, i) => v + b[i])
const mul = (a, s) => a.map((v) => v * s)

/** A point on a face as the tree names it (its fingerprint): a round wall's middle lies on its axis, or between that and the wall. */
export function onFace(q) {
  const { centroid: c, center, dir, radius } = q ?? {}
  if (q?.kind !== 'cylinder' || !(radius > 0) || ![c, center, dir].every(Array.isArray)) return c
  const along = c.reduce((s, v, i) => s + (v - center[i]) * dir[i], 0)
  const foot = add(center, mul(dir, along))
  let out = c.map((v, i) => v - foot[i])
  // A whole round: any way out from its axis does.
  if (Math.hypot(...out) < 1e-3 * radius) {
    const k = dir.map(Math.abs).indexOf(Math.min(...dir.map(Math.abs)))
    out = dir.map((v, i) => (i === k ? 1 : 0) - v * dir[k])
  }
  return add(foot, mul(out, radius / Math.hypot(...out)))
}

/** A sketch piece's points in the part's frame. */
const world = (frame, [u, v]) => add(add(frame.origin, mul(frame.basisU, u)), mul(frame.basisV, v))

/** The sketch feature an extrude or revolve names: by id or by name. */
function sketchOf(features, ref) {
  return features.find((f) => f.kind === 'sketch' && (f.id === ref || f.name === ref)) ?? null
}

/** Whether a feature may work on a body (its number): names it as its body, target, tool or the body an extrude reaches,
 *  or is a join or a cut that meets every body it touches. */
function worksOn(g, id, features) {
  const named = (r) => r === id || (typeof r === 'number' && Math.floor(r) === Math.floor(id)) || (typeof r === 'string' && features.some((x) => x.name === r && x.id === Math.floor(id)))
  const refs = [g.body, g.target, g.extent?.body, ...(Array.isArray(g.tool) ? g.tool : [g.tool]), ...(Array.isArray(g.tools) ? g.tools : [])]
  return refs.some((r) => r != null && named(r)) || ((g.kind === 'extrude' || g.kind === 'revolve') && g.op && g.op !== 'new' && g.target == null)
}

const NOT_READ = 'where it met the body at the last build is not known'

/**
 * Where an extrude up to a body, or from one, met the body at the last build, mm along its sketch's normal from the
 * sketch: { at }, or { why } it is not one number (SCANRULER-0.15.md SR5). The tree keeps only the end that was typed;
 * the other is read off the edges the extrude made (edges: reverse.body.describe's edgeList), each side running from the
 * typed end to the body's skin. Up to a body the far ends have to be one: on a curved or slanted skin the extrude ends
 * on the skin itself, which no distance makes. From a body the deepest, as the engine starts there — on a skin that
 * dips under the middle of the profile deeper than at its sides that leaves a gap, which the sides do not show.
 */
export function foundEnd(f, frame, edges) {
  const x = f.extent ?? {}
  const n = unit3(frame.normal ?? cross3(frame.basisU, frame.basisV))
  if (!n) return { why: NOT_READ }
  const typed = x.kind === 'toBody' ? (Number.isFinite(x.from) ? x.from : 0) : Number.isFinite(x.to) ? x.to : 0
  const t = (p) => dot3(sub3(p, frame.origin), n)
  const sides = []
  const rest = []
  for (const e of edges) {
    if (e?.madeBy?.id !== f.id || !Array.isArray(e.ends) || e.ends.length !== 2) continue
    const [a, b] = e.ends.map(t)
    const d = unit3(sub3(e.ends[1], e.ends[0]))
    if (e.kind === 'line' && d && Math.abs(dot3(d, n)) > 1 - 1e-6) sides.push(Math.abs(a - typed) >= Math.abs(b - typed) ? a : b)
    else rest.push(...[...e.ends, ...(Array.isArray(e.mid) ? [e.mid] : [])].map(t).filter((v) => Math.abs(v - typed) > 1e-6))
  }
  const ends = sides.length ? sides : rest
  if (!ends.length) return { why: NOT_READ }
  const far = ends.reduce((p, q) => (Math.abs(q - typed) > Math.abs(p - typed) ? q : p))
  if (x.kind === 'toBody' && Math.max(...ends) - Math.min(...ends) > 1e-3) return { why: 'it ends on the body at more than one distance (a curved or slanted skin)' }
  if (Math.abs(far - typed) < 1e-6) return { why: NOT_READ }
  return { at: Number(far.toFixed(6)) }
}

/** An edge pick as a point on the edge: a query's point, or a fingerprint's middle. */
function edgePoints(f) {
  const picks = [...(f.edgesWhere ?? []), ...(f.edges ?? [])]
  const pts = []
  let unread = 0
  for (const e of picks) {
    const at = e?.through?.at ?? e?.where?.through?.at ?? e?.mid ?? null
    if (Array.isArray(at) && at.length === 3) pts.push(at)
    else unread++
  }
  // The fingerprints repeat what the queries found: each place once.
  const seen = new Set()
  return { points: pts.filter((p) => (seen.has(p.join()) ? false : seen.add(p.join()))), unread: f.edgesWhere?.length ? 0 : unread }
}

/** A measured element's axis: { at, dir, length } for a line or a cylinder, else null. */
function elementAxis(elements, ref) {
  const el = elements.find((e) => e.id === ref?.id || (ref?.name && e.name === ref.name))
  const fit = el?.fit
  if (!fit) return null
  if (fit.kind === 'line' || el.kind === 'line') return { at: fit.center, dir: fit.dir, length: fit.length ?? null }
  if (fit.kind === 'cylinder' || el.kind === 'cylinder') return { at: fit.center, dir: fit.axis, length: fit.length ?? null }
  return null
}

/** The numbers of a feature an expression drives, as an identifier list for the script: { key: expr }. */
const exprsOf = (f) => f.exprs ?? {}
/** The parameter an angle is driven by, itself or turned round, as a step has it: { expr }, or nothing. */
const turned = (e) => (/^-?[A-Za-z_]\w*$/.test(e ?? '') ? { expr: e } : {})

/**
 * A body named by number (its id: the feature that made it) or by name, as the
 * key the scripts keep it under: a boolean's result is the body it was made
 * on, so its name stands for that body.
 */
export function bodyKeys(features) {
  const byName = new Map(features.map((f) => [f.name, f]))
  const key = (ref, seen = 0) => {
    if (Array.isArray(ref)) return key(ref[0], seen)
    if (typeof ref === 'number') return `b${ref}`
    const f = byName.get(ref)
    if (!f || seen > 20) return String(ref)
    // A pattern drawn in its body's sketch (patternCopies) is that body.
    return f.kind === 'boolean' || f.kind === 'pattern' ? key(f.body, seen + 1) : `b${f.id}`
  }
  return key
}

/** The bodies a cut, join or intersection with no target worked on, by the features they are numbered by: the engine took every one it met. */
function metBodies(f) {
  if (!f.op || f.op === 'new' || f.target != null || !Array.isArray(f.result?.bodies)) return []
  return [...new Set(f.result.bodies.map(Math.floor))].filter((n) => n !== f.id)
}

/** An extrude's or revolve's target body: the key, or null for a new body. */
function targetKey(f, bodyKey) {
  if (!f.op || f.op === 'new') return null
  const met = f.target ?? metBodies(f)[0]
  return met != null ? bodyKey(met) : null
}

/**
 * The sketch pieces each sketch's solids are made of (by sketch id: a Set of
 * piece ids): the loops of the regions its extrudes and revolves pick — a
 * region's key names its loop's pieces, "2.3.4.5@u,v" — and the loops of the
 * regions inside them, their holes. A sketch nothing picks from keeps every
 * piece of a region. null where its regions are not known.
 */
export function loopsUsed(features) {
  const out = new Map()
  const piecesOf = (key) => String(key).split('@')[0].split('.').map(Number).filter(Number.isFinite)
  const inside = (a, b) => a.min[0] >= b.min[0] - 1e-6 && a.min[1] >= b.min[1] - 1e-6 && a.max[0] <= b.max[0] + 1e-6 && a.max[1] <= b.max[1] + 1e-6
  for (const sk of features.filter((f) => f.kind === 'sketch' && Array.isArray(f.regions) && f.regions.length)) {
    const regions = sk.regions.filter((r) => r?.key && Array.isArray(r.min) && Array.isArray(r.max))
    const users = features.filter((f) => (f.kind === 'extrude' || f.kind === 'revolve') && (f.sketchId === sk.id || f.sketchId === sk.name))
    const picked = new Set()
    for (const u of users) {
      const keys = u.regionPick?.keys ?? (Array.isArray(u.regions) ? u.regions.filter((r) => typeof r === 'string') : null)
      if (!keys || u.regions === 'all' || u.regions === 'largest') {
        for (const r of regions) picked.add(r.key)
        continue
      }
      for (const k of keys) picked.add(k)
    }
    if (!users.length) for (const r of regions) picked.add(r.key)
    const keep = new Set()
    for (const r of regions) {
      if (!picked.has(r.key)) continue
      for (const id of piecesOf(r.key)) keep.add(id)
      // Its holes: the regions inside it.
      for (const h of regions) if (h !== r && inside(h, r)) for (const id of piecesOf(h.key)) keep.add(id)
    }
    if (keep.size) out.set(sk.id, keep)
  }
  return out
}

const sub3 = (a, b) => a.map((v, i) => v - b[i])
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit3 = (a) => {
  const l = Math.hypot(...a)
  return l > 0 ? mul(a, 1 / l) : null
}

/** The coordinate axis a sketch's X is taken from: the one next round from the axis n lies nearest (the engine's sketchXAxis). */
const sketchX = (n) => {
  const a = n.map(Math.abs)
  const nearest = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2
  return [0, 1, 2].map((k) => (k === (nearest + 1) % 3 ? 1 : 0))
}
/** want laid flat in the plane square to the unit n (the engine's inPlaneX). */
const inPlane = (n, want) => unit3(sub3(want, mul(n, dot3(want, n))))
const WORLD = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

/**
 * A plane as the feature tree names it (the engine's PlaneRef: a plane cut's, a mirror's, an extrude's end), found as
 * the engine finds it (plugins/reverse/core/resolve.ts resolvePlaneFrame): { origin, normal, basisU, basisV }, the normal
 * the engine's own, so a plane cut keeps the same side. A coordinate plane at its offset; a plane element or a section
 * by its fit, moved along its normal by the offset; a plane through an axis turned about it; a fitted plane or a body's
 * face by the frame it carries. null where what it names is not here, or is a face to find on the body.
 * (A plane cut's plane was read only where it carried a frame, so a cut across a coordinate plane was left out of every
 * script: AUDIT-2026-11-30 R4.)
 */
export function planeFrame(ref, { elements = [], sections = [] } = {}) {
  if (!ref || typeof ref !== 'object') return null
  const framed = (o, normal) => {
    const n = Array.isArray(normal) ? unit3(normal) : null
    if (!n || !Array.isArray(o) || o.length !== 3) return null
    const u = inPlane(n, sketchX(n))
    return u ? { origin: [...o], normal: n, basisU: u, basisV: cross3(n, u) } : null
  }
  // A fitted plane, a body's face: the frame it was given, as it was given.
  if ((ref.kind === 'fitted' || ref.kind === 'bodyFace' || !ref.kind) && ref.frame?.normal) {
    const fr = ref.frame
    return fr.basisU && fr.basisV ? fr : framed(fr.origin, fr.normal)
  }
  const off = Number.isFinite(ref.offset) ? ref.offset : 0
  const along = (fr) => (fr && off ? { ...fr, origin: add(fr.origin, mul(fr.normal, off)) } : fr)
  // Told on the axes it was made on, which the part has been turned from since.
  const was = rigidOf(ref.pose)
  const turned = (fr) => (fr && was ? { origin: placed(was, fr.origin), normal: pointed(was, fr.normal), basisU: pointed(was, fr.basisU), basisV: pointed(was, fr.basisV) } : fr)
  if (ref.kind === 'world') {
    const n = WORLD[ref.axis]
    return n ? turned(framed(mul(n, off), n)) : null
  }
  if (ref.kind === 'plane') {
    const fit = elements.find((e) => e.id === ref.id)?.fit
    return fit?.kind === 'plane' ? along(framed(fit.center, fit.normal)) : null
  }
  if (ref.kind === 'section') {
    const p = sections.find((s) => s.id === ref.id)?.plane
    return p ? along(framed(p.origin, p.normal)) : null
  }
  if (ref.kind === 'radial') {
    // u out along the radius, v up the axis, turned angleDeg about it; the sheet's zero the origin's foot on the axis (the engine's radialFrame).
    const a = ref.axis
    const fit = a?.kind === 'element' ? elements.find((e) => e.id === a.id)?.fit : null
    const on = was && back(was)
    const there = a?.kind === 'world' ? worldAxis(a) : fit?.kind === 'line' ? { at: fit.center, dir: fit.dir } : fit?.kind === 'cylinder' || fit?.kind === 'cone' ? { at: fit.center, dir: fit.axis } : fit?.kind === 'circle' ? { at: fit.center, dir: fit.normal } : null
    const line = there && Array.isArray(there.dir) && Array.isArray(there.at) ? { at: placed(on, there.at), dir: pointed(on, there.dir) } : null
    let up = line && Array.isArray(line.dir) ? unit3(line.dir) : null
    if (!up || !Array.isArray(line.at) || !Number.isFinite(ref.angleDeg)) return null
    const k = [0, 1, 2].reduce((best, i) => (Math.abs(up[i]) > Math.abs(up[best]) ? i : best), 0)
    if (up[k] < 0) up = mul(up, -1)
    const zero = inPlane(up, sketchX(up))
    const t = (ref.angleDeg * Math.PI) / 180
    const u = unit3(add(mul(zero, Math.cos(t)), mul(cross3(up, zero), Math.sin(t))))
    const origin = sub3(line.at, mul(up, dot3(line.at, up)))
    return turned(along({ origin, normal: cross3(u, up), basisU: u, basisV: up }))
  }
  return null
}

/** A coordinate axis of the part, or of the axes it had when it was named: { at, dir }. */
function worldAxis({ axis, pose }) {
  const was = rigidOf(pose)
  return WORLD[axis] ? { at: placed(was, [0, 0, 0]), dir: pointed(was, WORLD[axis]) } : null
}

/**
 * Where a plane ends an extrude, mm along its sketch's normal from the sketch: { at } or { why } — a plane the
 * extrusion runs along never ends it, and one at a slant to the sketch ends it in a slanted face the scripts do not make.
 */
function endOn(plane, sketchFrame) {
  if (!plane) return { why: 'is not here' }
  const n = unit3(sketchFrame.normal ?? cross3(sketchFrame.basisU, sketchFrame.basisV))
  const c = n ? dot3(n, plane.normal) : 0
  if (Math.abs(c) < 1 - 1e-6) return { why: 'is not parallel to its sketch' }
  return { at: dot3(sub3(plane.origin, sketchFrame.origin), plane.normal) / c }
}

/** p turned by t radians about the line through at along the unit dir (Rodrigues). */
const turnAbout = (p, at, dir, t) => {
  const v = sub3(p, at)
  const c = Math.cos(t)
  const s = Math.sin(t)
  return add(at, add(add(mul(v, c), mul(cross3(dir, v), s)), mul(dir, dot3(dir, v) * (1 - c))))
}

/**
 * A pattern's copies as moves of a point (the original and those skipped left out): linear, along
 * its axis by its step and along its second by step2; circular, turned about
 * its axis — a full turn shared out among its count, an open span among one
 * fewer. axis, axis2: { at, dir }. Returns [{ move(p), turn (radians) }].
 */
export function patternMoves(f, axis, axis2) {
  const out = []
  const d = unit3(axis.dir)
  if (!d) return out
  const n = Math.max(1, Math.round(f.count))
  // Left out by number: a row's 1, 2, …, the next row's from n on.
  const gone = new Set(f.skip ?? [])
  if (f.mode === 'circular') {
    const full = Math.abs(Math.abs(f.step) - 360) < 1e-6
    const pitch = ((f.step / (full ? n : n - 1)) * Math.PI) / 180
    for (let k = 1; k < n; k++) if (!gone.has(k)) out.push({ move: (p) => turnAbout(p, axis.at, d, k * pitch), turn: k * pitch, about: d })
    return out
  }
  const d2 = axis2 ? unit3(axis2.dir) : null
  const n2 = d2 ? Math.max(1, Math.round(f.count2 ?? 1)) : 1
  for (let j = 0; j < n2; j++) {
    for (let i = 0; i < n; i++) {
      if ((!i && !j) || gone.has(j * n + i)) continue
      const by = add(mul(d, i * f.step), d2 ? mul(d2, j * (f.step2 ?? 0)) : [0, 0, 0])
      out.push({ move: (p) => add(p, by), turn: 0 })
    }
  }
  return out
}

/**
 * A pattern's copies drawn into the sketch step its body was extruded from:
 * each piece moved, kept where it stays on the sketch's plane. Returns why
 * not, or null once drawn.
 */
function patternCopies(f, { features, steps, elements }) {
  // Of features, not of the body: what each took and put on, which no copy of a sketch is.
  if (f.features?.length) return `of ${f.features.map((id) => features.find((x) => x.id === id || x.name === id)?.name ?? id).join(', ')}, ${f.count * (f.axis2 ? (f.count2 ?? 1) : 1) - (f.skip?.length ?? 0)} in all${curvesOf(f, features).map((name) => ` along ${name}`).join('')}`
  if (f.mode === 'curve') return `its copies stand along ${features.find((x) => x.id === f.path || x.name === f.path)?.name ?? 'a curve'}`
  const src = features.find((x) => x.id === f.body || x.name === f.body)
  if (src?.kind !== 'extrude') return 'its body is not extruded from a sketch'
  const sk = sketchOf(features, src.sketchId)
  const step = steps.find((s) => s.kind === 'sketch' && s.name === sk?.name)
  if (!step) return 'its sketch is not drawn'
  const axisOf = (a) => (a?.kind === 'element' ? elementAxis(elements, a) : a?.kind === 'world' ? worldAxis(a) : null)
  const axis = axisOf(f.axis)
  const axis2 = f.axis2 ? axisOf(f.axis2) : null
  if (!axis || (f.axis2 && !axis2)) return 'its axis is not a measured line'
  const fr = step.frame
  const n = unit3(fr.normal ?? cross3(fr.basisU, fr.basisV))
  const uv = (p) => [dot3(sub3(p, fr.origin), fr.basisU), dot3(sub3(p, fr.origin), fr.basisV)]
  const off = (p) => Math.abs(dot3(sub3(p, fr.origin), n))
  const pieces = []
  for (const m of patternMoves(f, axis, axis2)) {
    // A turn about an axis square to the sketch moves arcs round with it; any other turn leaves the plane.
    const spin = m.turn ? Math.sign(dot3(m.about, n)) * m.turn : 0
    if (m.turn && Math.abs(Math.abs(dot3(m.about, n)) - 1) > 1e-6) return 'its copies leave the sketch’s plane'
    for (const q of step.pieces) {
      const w = (p) => m.move(p)
      let c
      if (q.kind === 'line') c = { kind: 'line', a: w(q.a), b: w(q.b) }
      else if (q.kind === 'circle') c = { kind: 'circle', c: w(q.c), r: q.r }
      else if (q.kind === 'arc') c = { kind: 'arc', c: w(q.c), r: q.r, start: q.start + spin, end: q.end + spin, a: w(q.a), m: w(q.m), b: w(q.b) }
      else return `a ${q.kind} piece`
      const pts = [c.a, c.b, c.c, c.m].filter(Boolean)
      if (pts.some((p) => off(p) > 1e-6)) return 'its copies leave the sketch’s plane'
      c.uv = c.kind === 'line' ? [uv(c.a), uv(c.b)] : [uv(c.c)]
      pieces.push(c)
    }
  }
  step.pieces.push(...pieces)
  return null
}

/** A gear feature as a drawing names it: beside the gear a script draws, and for the CAD program's own gear tool where
 *  it draws none. "an involute gear, 34 teeth, module 2.25,
 *  14.5°, helix 29.32° right hand, shift 1.364, tip Ø97.43, root Ø84.41, 13.13
 *  mm wide along [0, 0, 1] from [0.03, 0, 9.31]". */
export function gearLine(f) {
  const r = (v, d = 4) => Number(Number(v).toFixed(d))
  const helix = Math.abs(f.helixDeg) < 0.005 ? 'spur' : `helix ${r(Math.abs(f.helixDeg), 2)}° ${f.helixDeg > 0 ? 'right' : 'left'} hand`
  const start = add(f.origin, mul(f.dir, f.from))
  return `an involute gear, ${f.teeth} teeth, module ${r(f.module)}, ${r(f.pressureDeg, 2)}°, ${helix}, shift ${r(f.shift, 3)}, tip Ø${r(f.tipDiameter, 3)}, root Ø${r(f.rootDiameter, 3)}${f.rootFillet ? `, root fillet R${r(f.rootFillet, 3)}` : ''}${f.bore ? `, a ring from Ø${r(f.bore, 3)} out` : ''}, ${r(f.to - f.from, 3)} mm wide along ${vec(f.dir)} from ${vec(start.map((v) => r(v, 3)))}`
}

/**
 * A gear as a step: its outline a tooth at a time (gearoutline.js), turned to its places about the axis and, for a helical
 * one, from section to section along it. Null for numbers that make no gear.
 */
function gearStep(f, bodyKey) {
  if (f.kind !== 'gear' || !(f.to > f.from) || !Array.isArray(f.dir) || !Array.isArray(f.zeroDir)) return null
  const n = unit3(f.dir)
  const u = unit3(sub3(f.zeroDir, mul(n, dot3(f.zeroDir, n))))
  const tooth = gearTooth(f)
  if (!tooth || ![...n, ...u].every(Number.isFinite)) return null
  const phase = ((f.phaseDeg ?? 0) * Math.PI) / 180
  const sections = gearSections(f, f.from, f.to).map((s) => ({ h: s.h, turn: phase + s.turn }))
  return { kind: 'gear', name: f.name, key: `b${f.id}`, op: f.op ?? 'new', target: bodyKey ? targetKey(f, bodyKey) : null, frame: { origin: f.origin, normal: n, basisU: u, basisV: cross3(n, u) }, from: f.from, to: f.to, teeth: f.teeth, tooth, sections, helical: sections[0].turn !== sections.at(-1).turn, tip: f.tipDiameter / 2, bore: f.bore > 0 ? f.bore / 2 : 0, line: gearLine(f) }
}

/**
 * The steps for a program that builds them from sketches (Fusion, SOLIDWORKS): a spur gear as a sketch of its outline and
 * an extrude of that. A helical one it does not build: named, and what joins it goes on without it.
 * → { steps, missed }: what these leave out besides.
 */
export function gearsAsSketches(steps) {
  const missed = []
  const lost = new Set()
  const out = steps.flatMap((s) => {
    if (s.kind === 'boolean' && s.tools.some((t) => lost.has(t))) {
      const tools = s.tools.filter((t) => !lost.has(t))
      if (s.op === 'join' && tools.length) return [{ ...s, tools }]
      missed.push(`${s.name}: ${s.op === 'join' ? 'what it joins' : 'the body it works with'} is not here`)
      return []
    }
    if (s.kind !== 'gear') return [s]
    if (s.helical) {
      missed.push(`${s.name}: ${s.line} — make it with the CAD program's own gear tool and join it to the part`)
      lost.add(s.key)
      return []
    }
    const { origin, basisU, basisV } = s.frame
    const [c, w] = [Math.cos(s.sections[0].turn), Math.sin(s.sections[0].turn)]
    // Its first tooth's middle along the sketch's u.
    const frame = { ...s.frame, basisU: add(mul(basisU, c), mul(basisV, w)), basisV: add(mul(basisU, -w), mul(basisV, c)) }
    const sketch = `${s.name} outline`
    return [
      { kind: 'sketch', name: sketch, frame, pieces: s.bore ? [{ kind: 'circle', c: origin, r: s.bore, uv: [[0, 0]] }] : [], teeth: { n: s.teeth, tooth: s.tooth } },
      { kind: 'extrude', name: s.name, key: s.key, sketch, op: s.op, target: s.target, symmetric: false, from: s.from, to: s.to, exprs: {} },
    ]
  })
  return { steps: out, missed }
}

/** Whether a body is one no script makes: by the feature it is named by, or whose number it has. made: those made all the same (copyOf). */
function unmade(features, ref, made = new Set()) {
  const f = features.find((x) => x.name === ref) ?? features.find((x) => x.id === Math.floor(Number(ref)))
  return Boolean(f) && !SCRIPTED.has(f.kind) && !made.has(f.id)
}

/** A hole goes this far each way from its axis' middle where it goes through, mm; and an axis this near square to the part's is one of them. */
const THROUGH = 1000
const COS_SQUARE = Math.cos((0.02 * Math.PI) / 180)

/**
 * A hole along a measured axis as a circle and a cut both ways from the axis' middle: every program draws one, where
 * Fusion has no hole without a face to start on. null: an axis of no sketch plane the scripts can make.
 */
function axisHole(name, body, { at, dir }, r, depth) {
  const l = Math.hypot(...dir)
  const k = dir.findIndex((v) => Math.abs(v) / l >= COS_SQUARE)
  if (k < 0) return null
  const unit = (i) => [0, 1, 2].map((j) => (j === i ? 1 : 0))
  const frame = { origin: [...at], normal: unit(k), basisU: unit((k + 1) % 3), basisV: unit((k + 2) % 3) }
  const sketch = `${name} circle`
  return [
    { kind: 'sketch', name: sketch, frame, pieces: [{ kind: 'circle', c: [...at], r, uv: [[0, 0]] }] },
    { kind: 'extrude', name, key: null, sketch, op: 'cut', target: body, symmetric: true, total: 2 * (depth || THROUGH), exprs: {} },
  ]
}

/**
 * Whether a body offset in and kept beside its own is there only to cut off what goes inside its wall (moulded.js): it is
 * the tool of intersections alone, and its body is hollowed to a wall no thinner than the offset after. The body itself
 * cuts them off as well: what is past the offset lies in the wall, and is joined to it.
 */
function copyOf(f, features) {
  if (f.kind !== 'offsetBody' || f.keep === false || !(f.distance < 0)) return false
  const names = (x) => (Array.isArray(x) ? x : [x])
  const uses = features.filter((g) => g !== f && (names(g.tool).some((t) => t === f.id || t === f.name) || g.body === f.id || g.body === f.name))
  return uses.length > 0 && uses.every((g) => g.kind === 'boolean' && g.op === 'intersect' && g.body !== f.id && g.body !== f.name) && features.some((g) => g.kind === 'shell' && g.body === f.body && g.thickness >= -f.distance)
}

/** A sketch's piece as the scripts draw one: in the part's frame, and on its sheet (uv). null: of a kind they do not draw. */
function drawnPiece(e, frame) {
  if (e.kind === 'line') return { kind: 'line', a: world(frame, e.a), b: world(frame, e.b), uv: [e.a, e.b] }
  if (e.kind === 'point') return { kind: 'point', c: world(frame, e.p), uv: [e.p] }
  if (e.kind === 'circle') return { kind: 'circle', c: world(frame, e.c), r: e.r, uv: [e.c] }
  if (e.kind !== 'arc') return null
  const at = (t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
  const a0 = e.start
  const a1 = e.start + e.sweep
  return { kind: 'arc', c: world(frame, e.c), r: e.r, start: Math.min(a0, a1), end: Math.max(a0, a1), ...(a1 < a0 ? { back: true } : {}), a: world(frame, at(a0)), m: world(frame, at((a0 + a1) / 2)), b: world(frame, at(a1)), uv: [e.c] }
}

/**
 * What a sketch stands on, where that can move (PARITY.md X37): a flat face of a body — a point of it and its normal —
 * or a coordinate plane so far along its axis as a parameter says. null: a plane that stays where it is.
 */
function sketchStand(f, bodyKey, lost) {
  const p = f.plane
  const n = unit3(f.frame.normal ?? cross3(f.frame.basisU, f.frame.basisV))
  const expr = exprsOf(f).offset
  const off = Number.isFinite(p?.offset) ? p.offset : 0
  if (p?.kind === 'bodyFace' && p.body !== undefined && !lost(p.body)) return { face: bodyKey(typeof p.body === 'number' ? Math.floor(p.body) : p.body), at: add(f.frame.origin, mul(n, -off)), normal: n, offset: off, ...(expr ? { expr } : {}) }
  return p?.kind === 'world' && !p.pose && expr ? { offset: off, expr } : null
}

/** The kinds left out, with how many of each: "a thread, 2 drafts". */
export function leftOutWords(features) {
  const n = new Map()
  for (const f of features) if (!SCRIPTED.has(f.kind) && f.kind !== 'curve' && !gearStep(f, null)) n.set(f.kind, (n.get(f.kind) ?? 0) + 1)
  return [...n].map(([k, c]) => `${c} ${k}${c === 1 ? '' : 's'}`).join(', ')
}

/**
 * The steps both scripts take, in the tree's order: sketches with their pieces
 * in the part's frame, extrudes and revolves of them, booleans, rounds,
 * chamfers and holes; each step what it needs and no more.
 *
 * bring(f), for a tree whose missing bodies are brought in (wholePlan): what the engine had after a feature no script
 * builds ({ bodies, there }, broughtin.js), or null. cannot(step, steps): why the program asked for cannot build a step.
 */
export function scriptPlan({ features = [], parameters = [], elements = [], sections = [] }, { bring = null, cannot = () => null } = {}) {
  const planes = { elements, sections }
  const steps = []
  const missed = []
  const bodyKey = bodyKeys(features)
  const used = loopsUsed(features)
  const made = new Set()
  // The surfaces that only cut the part: nothing of it themselves.
  const cutters = new Set(features.filter((f) => f.kind === 'split' && f.heights).map((f) => f.tools[0]))
  // Past anything of the part, mm.
  const reach = () => {
    let far = 0
    for (const s of steps) {
      if (s.kind === 'sketch') for (const q of s.pieces) for (const p of [q.a, q.b, q.m, q.c].filter(Boolean)) far = Math.max(far, ...p.map((v) => Math.abs(v) + (q.r ?? 0)))
      if (s.kind === 'gear') far = Math.max(far, ...s.frame.origin.map((v) => Math.abs(v) + s.tip + Math.max(Math.abs(s.from), Math.abs(s.to))))
      if (s.kind === 'extrude' && s.op !== 'cut') far = Math.max(far, Math.abs(s.total ?? 0), Math.abs(s.from ?? 0), Math.abs(s.to ?? 0))
    }
    return Math.ceil(2 * far + 20)
  }
  // Sketches with a piece no script draws, by number: what is made of one is another part.
  const short = new Map()
  const one = (f) => {
    if (['extrude', 'revolve', 'gear'].includes(f.kind) && metBodies(f).length > 1) {
      missed.push(`${f.name}: made on ${metBodies(f).length} bodies at once`)
      return
    }
    // Made on a body no script makes (surfaces sewn into a solid, a sheet trimmed): there is nothing to make it on.
    if (SCRIPTED.has(f.kind) && [f.body, f.op && f.op !== 'new' ? f.target : null].some((ref) => ref != null && unmade(features, ref, made))) {
      missed.push(`${f.name}: ${f.kind === 'boolean' && f.solid ? 'surfaces sewn into a solid' : `the body it ${f.kind === 'cutPlane' ? 'cuts' : 'is made on'} is not here`}`)
      return
    }
    if (f.kind === 'sketch') {
      if (!f.frame?.basisU) {
        missed.push(`${f.name}: its plane is not given`)
        short.set(f.id, 'its sketch’s plane is not given')
        return
      }
      const pieces = []
      const drawn = []
      const keep = used.get(f.id)
      for (const e of f.sketch?.entities ?? []) {
        if (e.construction) continue
        // Only the loops the part is made of: a fitted piece that closes no loop would leave the profile open.
        if (keep && !keep.has(e.id)) continue
        const p = drawnPiece(e, f.frame)
        if (!p) (missed.push(`${f.name}: a ${e.kind} piece`), short.set(f.id, `its sketch has a ${e.kind} piece`))
        else (pieces.push(p), drawn.push(e.id))
      }
      const held = sketchTies({ entities: f.sketch?.entities, constraints: f.sketch?.constraints, drawn, frame: f.frame })
      const on = sketchStand(f, bodyKey, (ref) => unmade(features, ref, made))
      steps.push({ kind: 'sketch', name: f.name, id: f.id, frame: f.frame, pieces, ties: held.ties, helpers: held.helpers.map((e) => ({ ...drawnPiece(e, f.frame), con: true })), loose: held.loose, ...(on ? { stand: on } : {}) })
    } else if (WHOLE[f.kind]?.(f)) missed.push(`${f.name}: ${WHOLE[f.kind](f)}`)
    else if (f.kind === 'extrude') {
      const sk = sketchOf(features, f.sketchId)
      const x = f.extent ?? {}
      const e = exprsOf(f)
      // Up to a plane, or between two, where the plane lies square to the extrusion: the same extrude, its ends at the
      // planes' distances from the sketch (AUDIT-2026-11-30 R4). As the engine builds them since ScanRuler 0.12
      // (SCANRULER-0.15.md SR3): between two planes it keeps what lies between them wherever the sketch is; up to a plane
      // it runs from its start towards the plane, on whichever side that lies, and takes away what is past the plane as
      // seen from the sketch — so a plane between the sketch and the start leaves it without an end, and one through
      // the sketch itself has no side to see it from.
      if (sk && sk.frame?.origin && (x.kind === 'betweenPlanes' || x.kind === 'toPlane')) {
        const ends = (x.kind === 'betweenPlanes' ? [x.a, x.b] : [x.plane]).map((p) => endOn(planeFrame(p, planes), sk.frame))
        const bad = ends.findIndex((q) => q.why)
        let span = null
        let why = bad >= 0 ? `${x.kind === 'betweenPlanes' ? `its plane ${bad ? 'b' : 'a'}` : 'the plane it reaches to'} ${ends[bad].why}` : null
        if (!why && x.kind === 'betweenPlanes') {
          const [lo, hi] = [Math.min(ends[0].at, ends[1].at), Math.max(ends[0].at, ends[1].at)]
          if (hi - lo < 1e-6) why = 'its two planes are one'
          else span = { from: lo, to: hi, exprs: {} }
        } else if (!why) {
          const from = Number.isFinite(x.from) ? x.from : 0
          const at = ends[0].at
          if (Math.abs(at) <= 1e-9) why = 'the plane it reaches to is its sketch\'s own'
          else if (Math.abs(at - from) <= 1e-6) why = 'it starts on the plane it reaches to'
          else if (at > 0 ? from > at : from < at) why = 'the plane it reaches to lies between its sketch and where it starts'
          // Before the sketch, from the start up to the plane; behind it, from the plane up to the start.
          else span = at > 0 ? { from, to: at, exprs: { from: e['extent.from'] } } : { from: at, to: from, exprs: { to: e['extent.from'] } }
        }
        if (why) missed.push(`${f.name}: ${why}`)
        else steps.push({ kind: 'extrude', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), symmetric: false, from: span.from, to: span.to, exprs: span.exprs })
        return
      }
      // Up to a body, or from one (SCANRULER-0.15.md SR5): Fusion's and SOLIDWORKS' own extrude up to a body, which finds
      // it again as the part changes; one from a body as the same extrude turned round, from its typed end back up to the
      // body. FreeCAD's extrusion has neither: it takes the distance the engine found at the last build (readTree), where
      // that is one number, and leaves the step out where it is not.
      if (sk?.frame?.origin && (x.kind === 'toBody' || x.kind === 'fromBody')) {
        const up = x.kind === 'toBody'
        if (unmade(features, x.body, made) || !features.some((g) => g.id === Math.floor(Number(x.body)) || g.name === x.body)) {
          missed.push(`${f.name}: the body it ${up ? 'reaches to' : 'starts from'} is not here`)
          return
        }
        const n = unit3(sk.frame.normal ?? cross3(sk.frame.basisU, sk.frame.basisV))
        const at = up ? (Number.isFinite(x.from) ? x.from : 0) : Number.isFinite(x.to) ? x.to : 0
        const expr = e[up ? 'extent.from' : 'extent.to']
        // The way the engine looks for the body where it lies both ways: along the normal up to it, back past the sketch
        // from it (against the normal from the sketch itself); the other way with reverse.
        const back = at < 0 ? 1 : -1
        const ways = up ? (x.reverse ? -1 : 1) : x.reverse ? -back : back
        const end = Number.isFinite(f.found?.at) && Math.abs(f.found.at - at) > 1e-6 ? f.found.at : null
        const span = end === null ? null : at < end ? { from: at, to: end, exprs: { from: expr } } : { from: end, to: at, exprs: { to: expr } }
        const upTo = { kind: x.kind, body: bodyKey(typeof x.body === 'number' ? Math.floor(x.body) : x.body), at, start: add(sk.frame.origin, mul(n, at)), dir: n, toward: end === null ? 0 : Math.sign(end - at), ways, ...(expr ? { expr } : {}), ...(span ? {} : { why: f.found?.why ?? NOT_READ }) }
        steps.push({ kind: 'extrude', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), symmetric: false, ...(span ?? { exprs: {} }), upTo })
        return
      }
      if (!sk || !['distance', 'symmetric'].includes(x.kind)) {
        missed.push(`${f.name}: ${sk ? `an extent ${x.kind ?? 'not given'}` : 'from a face, not a sketch'}`)
        return
      }
      steps.push({ kind: 'extrude', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), symmetric: x.kind === 'symmetric', total: x.total, from: x.from, to: x.to, exprs: { total: e['extent.total'], from: e['extent.from'], to: e['extent.to'] } })
    } else if (f.kind === 'revolve') {
      const sk = sketchOf(features, f.sketchId)
      const axis = f.axis?.kind === 'element' ? elementAxis(elements, f.axis) : null
      if (!sk || !axis) {
        missed.push(`${f.name}: ${sk ? 'its axis is not a measured line' : 'no sketch'}`)
        return
      }
      steps.push({ kind: 'revolve', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), at: axis.at, dir: axis.dir, angle: f.angleDeg ?? 360 })
    } else if (f.kind === 'boolean') {
      const asked = Array.isArray(f.tool) ? f.tool : [f.tool]
      // A tool no script makes (a freeform body, a sweep): joined, the part stands without it and the steps after
      // it too; cut or intersected, the step would be another.
      const lost = asked.filter((t) => unmade(features, t, made))
      if (lost.length && (f.op !== 'join' || lost.length === asked.length)) {
        missed.push(`${f.name}: ${f.op === 'join' ? 'what it joins' : 'the body it works with'} is not here`)
        return
      }
      const tools = asked.filter((t) => !lost.includes(t))
      steps.push({ kind: 'boolean', name: f.name, op: f.op, body: bodyKey(f.body), tools: tools.map(bodyKey), ...(f.keep ? { keep: true } : {}) })
    } else if (f.kind === 'fillet' || f.kind === 'chamfer') {
      // The edges a radius runs along: each with its radius at either end, and where that end is.
      const runs = (f.variable ?? []).filter((v) => Array.isArray(v.ends) && Array.isArray(v.edge?.mid)).map((v, i) => ({ at: v.edge.mid, from: v.ends[0], to: v.ends[1], r: v.radius, exprs: [exprsOf(f)[`variable.${i}.start`], exprsOf(f)[`variable.${i}.end`]] }))
      if (runs.length < (f.variable?.length ?? 0)) missed.push(`${f.name}: ${f.variable.length - runs.length} of the edges its radius runs along are not given by place`)
      if (runs.length) steps.push({ kind: 'fillet', name: f.edges?.length || f.edgesWhere?.length ? `${f.name} (running)` : f.name, body: bodyKey(f.body), points: [], runs })
      const { points, unread } = edgePoints(f)
      if (!points.length && f.variable?.length) return
      if (!points.length) {
        missed.push(`${f.name}: its edges are not given by place`)
        return
      }
      if (unread) missed.push(`${f.name}: ${unread} of its edges are not given by place`)
      if (f.kind === 'chamfer' && f.mode && f.mode !== 'equal') {
        missed.push(`${f.name}: a chamfer of two distances`)
        return
      }
      const size = f.kind === 'fillet' ? f.radius : f.distance
      if (!(size > 0)) {
        missed.push(`${f.name}: its size is read off the scan as it builds`)
        return
      }
      steps.push({ kind: f.kind, name: f.name, body: bodyKey(f.body), points, size, expr: exprsOf(f)[f.kind === 'fillet' ? 'radius' : 'distance'] })
    } else if (f.kind === 'hole') {
      const r = f.radius
      const depth = f.depth ?? null
      if (!(r > 0)) {
        missed.push(`${f.name}: its size follows a face or element`)
        return
      }
      if (f.axis?.kind === 'point' && Array.isArray(f.axis.at)) steps.push({ kind: 'hole', name: f.name, body: bodyKey(f.body), from: 'face', at: f.axis.at, r, depth })
      else {
        const axis = f.axis?.kind === 'element' ? elementAxis(elements, f.axis) : null
        if (!axis) {
          missed.push(`${f.name}: its axis is a face of the body`)
          return
        }
        steps.push(...(axisHole(f.name, bodyKey(f.body), axis, r, depth) ?? [{ kind: 'hole', name: f.name, body: bodyKey(f.body), from: 'axis', at: axis.at, dir: axis.dir, r, depth }]))
      }
    } else if (f.kind === 'pattern') {
      const why = patternCopies(f, { features, steps, elements })
      if (why) missed.push(`${f.name}: a pattern — ${why}`)
    } else if (f.kind === 'draft') {
      // Faces by a point on each, about a plane; an angle is positive where a face leans in going along its normal.
      const frame = f.neutral?.frame
      const groups = [{ faces: f.faces, angleDeg: f.angleDeg }, ...(f.groups ?? [])].map((g, k) => ({ points: (g.faces ?? []).map(onFace), deg: g.angleDeg, ...(k ? {} : turned(exprsOf(f).angleDeg)) }))
      if (!frame?.normal || groups.some((g) => !Number.isFinite(g.deg) || !g.points.length || g.points.some((q) => !Array.isArray(q)))) missed.push(`${f.name}: its ${frame?.normal ? 'faces are not given by place' : 'neutral plane is not given'}`)
      else steps.push({ kind: 'draft', name: f.name, body: bodyKey(f.body), at: frame.origin, normal: frame.normal, u: frame.basisU, v: frame.basisV, groups })
    } else if (copyOf(f, features)) {
      made.add(f.id)
      steps.push({ kind: 'copy', name: f.name, key: `b${f.id}`, body: bodyKey(f.body) })
    } else if (f.kind === 'shell') {
      const faces = (f.faces ?? []).filter((q) => Array.isArray(q.centroid))
      if (!(f.thickness > 0) || !faces.length || faces.length < (f.faces ?? []).length) missed.push(`${f.name}: ${f.thickness > 0 ? 'the faces it opens are not given by place' : 'its wall is not given'}`)
      else steps.push({ kind: 'shell', name: f.name, body: bodyKey(f.body), points: faces.map(onFace), thickness: f.thickness, expr: exprsOf(f).thickness })
    } else if (f.kind === 'cutPlane') {
      // The half not kept, cut away by a block past the part.
      const fr = planeFrame(f.plane, planes)
      if (!fr?.basisU || ![1, -1].includes(f.keep)) {
        missed.push(`${f.name}: its plane is not given`)
        return
      }
      const R = reach()
      const c = [[-R, -R], [R, -R], [R, R], [-R, R]]
      const sketch = `${f.name} side`
      steps.push({ kind: 'sketch', name: sketch, frame: fr, pieces: c.map((p, k) => ({ kind: 'line', a: world(fr, p), b: world(fr, c[(k + 1) % 4]), uv: [p, c[(k + 1) % 4]] })) })
      steps.push({ kind: 'extrude', name: f.name, key: null, sketch, op: 'cut', target: bodyKey(f.body), symmetric: false, from: f.keep > 0 ? -R : 0, to: f.keep > 0 ? 0 : R, exprs: {} })
    } else if (f.kind === 'mirror') {
      // A mirror across a face of the body (kind 'face') is found on the body as it builds: not given here.
      const fr = planeFrame(f.plane, planes)
      if (!fr?.normal) missed.push(`${f.name}: its plane is not given`)
      else steps.push({ kind: 'mirror', name: f.name, body: bodyKey(f.body), key: f.join === false ? `b${f.id}` : null, at: fr.origin, normal: fr.normal })
    } else if (f.kind === 'surface' && (cutters.has(f.id) || cutters.has(f.name))) return
    else if (f.kind === 'split' && f.heights) steps.push({ kind: 'trim', name: f.name, body: bodyKey(f.body), away: f.heights.away, surface: heightSurface(f.heights) })
    else if (f.kind === 'split') missed.push(`${f.name}: a split — the body is not cut there`)
    // Nothing of the part by itself, in the STEP no more than here: what it leads names it.
    else if (f.kind === 'curve') return
    else if (f.kind === 'gear') {
      const gear = gearStep(f, bodyKey)
      if (gear) (steps.push(gear), made.add(f.id))
      else missed.push(`${f.name}: ${gearLine(f)} — make it with the CAD program's own gear tool and join it to the part`)
    }
    else missed.push(`${f.name}: ${unscripted(f, features)}`)
  }
  // Of no solid by themselves: said as missing only where nothing brought in after them holds them.
  let waiting = []
  for (const f of features) {
    // One the engine could not build made nothing of the part.
    if (f.suppressed || (bring && (f.rolledBack || f.result?.status === 'failed'))) continue
    const [had, named] = [steps.length, missed.length]
    one(f)
    if (!bring) continue
    if (f.kind === 'sketch') {
      if (short.has(f.id)) waiting.push(...missed.splice(named))
      continue
    }
    const sk = f.sketchId != null ? sketchOf(features, f.sketchId) : null
    const why = missed.slice(named).map((m) => m.replace(`${f.name}: `, '')).join('; ') || short.get(sk?.id) || steps.slice(had).map((s) => cannot(s, steps)).find(Boolean)
    const got = why ? bring(f) : null
    if (!got?.bodies) continue
    missed.length = named
    if (!got.bodies.length) {
      waiting.push(`${f.name}: ${why}`)
      continue
    }
    steps.length = had
    steps.push({ kind: 'body', name: f.name, why, after: f.id, there: got.there ?? null, bodies: got.bodies.map((b) => ({ key: `b${b.id}`, name: b.name, step: b.step })), ...(waiting.length ? { also: waiting.map((m) => ({ name: m.split(': ')[0], why: m.split(': ').slice(1).join(': ') })) } : {}) })
    waiting = []
    for (const b of got.bodies) made.add(Math.floor(b.id))
  }
  missed.push(...waiting)
  return { steps: bring ? settle(steps) : steps, missed, parameters: parameters.map((p) => ({ name: p.name, expression: String(p.expression ?? p.value), value: p.value, ...(p.kind === 'angle' ? { angle: true } : {}) })) }
}

const IDENT = /^[A-Za-z_]\w*$/

/** The plan for a program that takes a body where a step cannot be built ('freecad', 'fusion'), of a tree with its bodies (bringbodies.js). */
export function wholePlan(tree, program, bring = null) {
  const had = new Map((tree.brought ?? []).map((b) => [b.feature, b]))
  const plan = scriptPlan(tree, { cannot: CANNOT[program], bring: bring ?? ((f) => had.get(f.id) ?? null) })
  if (program !== 'fusion') return { ...plan, steps: drawable(plan.steps, program) }
  // Its gears after its bodies: a helical one with no body to bring in is named as missing.
  const { steps, missed } = gearsAsSketches(plan.steps)
  return { ...plan, steps: drawable(steps, program), missed: [...plan.missed, ...missed] }
}

/** Names FreeCAD's spreadsheet refuses as an alias: a unit's (h is the hour), a constant's or a cell's (z1). Any of three letters or fewer is taken for one. */
const NO_ALIAS = /^([A-Za-z\d]{1,3}|[A-Za-z]{1,2}\d{1,5}|kipf|thou|sqft|mmol|[munkM]?[Oo]hm|[mk]?VA[Rr]?)$/

/** The parameters' names as the sheet's aliases, Map name → alias: the same but where FreeCAD would refuse it, an underscore after. */
export function fcAliases(parameters) {
  const names = parameters.map((p) => p.name).filter((n) => IDENT.test(n))
  const taken = new Set(names)
  return new Map(names.map((n) => {
    let alias = n
    if (NO_ALIAS.test(n)) do alias += '_'
    while (taken.has(alias))
    taken.add(alias)
    return [n, alias]
  }))
}

/** A parameter expression for FreeCAD's spreadsheet: names as the sheet's aliases. */
const fcExpr = (e, names) => String(e).replace(/[A-Za-z_]\w*/g, (w) => (names.has(w) ? `Parameters.${names.get(w)}` : w))

/** An extrude up to a body or from one that FreeCAD cannot build: no distance found at the last build. */
const freecadCannot = (s) => Boolean(CANNOT.freecad(s))

/** What the FreeCAD macro alone leaves out, said as the others are. */
export function freecadMissed(steps) {
  return steps.filter(freecadCannot).map((s) => `${s.name}: ${s.upTo.kind === 'toBody' ? 'up to' : 'from'} a body in Fusion and SOLIDWORKS alone — ${s.upTo.why}`)
}

// A sketch's relations and sizes in FreeCAD: each kept where the sketch solves with it and nothing moves; one that only
// says again what others say is let go without a word, one refused is named.
/** The relations and sizes of the sketches that no script can say, in words: their pieces are held where they lie. */
const looseOf = (steps) => steps.flatMap((s) => (s.loose ?? []).map((x) => `${s.name}: ${x}`))

const FREECAD_TIES = String.raw`loose = []
def moved(was, sk):
    most = 0
    for a, b in zip(was, sk.Geometry):
        for k in ('StartPoint', 'EndPoint', 'Center'):
            if hasattr(a, k): most = max(most, getattr(a, k).distanceToPoint(getattr(b, k)))
        if hasattr(a, 'Radius'): most = max(most, abs(a.Radius - b.Radius))
    return most
def tie(sk, what, args, expr=None):
    was = sk.Geometry
    i = sk.addConstraint(Sketcher.Constraint(*args))
    ok = sk.solve() == 0
    said = not ok and i + 1 in sk.RedundantConstraints and not sk.ConflictingConstraints
    off = moved(was, sk) > 0.01
    if ok and not off:
        if expr:
            sk.renameConstraint(i, 'd%d' % i)
            sk.setExpression('Constraints.d%d' % i, expr)
        return True
    sk.delConstraint(i)
    if off: sk.Geometry = was
    sk.solve()
    if what and not said: loose.append(sk.Label + ': ' + what)
    return False
def hold(sk):
    # What is still free, by its size and its distances from the sketch's zero.
    sk.solve()
    for size in (True, False):
        for g, e in enumerate(sk.Geometry):
            if sk.FullyConstrained: return
            if size:
                if hasattr(e, 'Radius'): tie(sk, None, ('Radius', g, e.Radius))
                continue
            for p in (3, 1, 2) if hasattr(e, 'StartPoint') and hasattr(e, 'Center') else (3,) if hasattr(e, 'Center') else (1, 2) if hasattr(e, 'StartPoint') else (1,):
                at = sk.getPoint(g, p)
                for way, x in (('DistanceX', at.x), ('DistanceY', at.y)):
                    if sk.FullyConstrained: return
                    tie(sk, None, (way, -1, 1, g, p, x) if x >= 0 else (way, g, p, -1, 1, -x))
def stand(sk, obj, at, n, there, expr=None):
    # On the flat face of the part lying in its plane, nearest the sketch: moved with it.
    if obj is None: return
    doc.recompute()
    best = None
    mid = sk.Shape.BoundBox.Center if sk.Shape.Edges else V(*at)
    for i, f in enumerate(obj.Shape.Faces):
        if not isinstance(f.Surface, Part.Plane) or abs(abs(f.Surface.Axis.dot(V(*n))) - 1) > 1e-6 or abs((f.Surface.Position - V(*at)).dot(V(*n))) > 0.001: continue
        d = f.distToShape(Part.Vertex(mid))[0]
        if best is None or d < best[0]: best = (d, i + 1)
    if best is None:
        loose.append(sk.Label + ': the face it stands on')
        return
    sk.AttachmentSupport = [(obj, 'Face%d' % best[1])]
    sk.MapMode = 'FlatFace'
    doc.recompute()
    base = sk.Placement
    sk.AttachmentOffset = base.inverse().multiply(there)
    if expr and base.Rotation.multVec(V(0, 0, 1)).dot(V(*n)) > 0.999: sk.setExpression('.AttachmentOffset.Base.z', '(' + expr + ') * 1 mm')
    doc.recompute()`

const FREECAD_GEAR = String.raw`import math
def gear_outline(label, tooth, teeth, h, turn, o, n, u, v):
    # A gear's outline square to its axis, so far up it and turned so far: one tooth's pieces, at every tooth's place.
    pieces = []
    for k in range(teeth):
        a = turn + 2 * math.pi * k / teeth
        c, s = math.cos(a), math.sin(a)
        for kind, pts in tooth:
            on = [(c * x - s * y, s * x + c * y) for x, y in pts]
            at = [V(*[o[j] + h * n[j] + x * u[j] + y * v[j] for j in range(3)]) for x, y in on]
            if kind == 'line': pieces.append(Part.LineSegment(*at).toShape())
            elif kind == 'arc': pieces.append(Part.Arc(*at).toShape())
            else:
                m = (len(at) - 1) // 3
                curve = Part.BSplineCurve()
                curve.buildFromPolesMultsKnots(at, [4] + [3] * (m - 1) + [4], [float(i) for i in range(m + 1)], False, 3)
                pieces.append(curve.toShape())
    obj = doc.addObject('Part::Feature', 'Outline')
    obj.Label = label
    obj.Shape = Part.Wire(pieces)
    obj.Visibility = False
    return obj`

/** A sketch's ties as calls of the macro's own tie(), its pieces numbered as they are drawn. */
function freecadTies(s, v, plainly) {
  const all = [...s.pieces, ...(s.helpers ?? [])]
  const g = (i) => (i < -1 ? s.pieces.length - 2 - i : i)
  const geo = ([i, k]) => (i === -1 ? (k === 'v' ? -2 : -1) : g(i))
  const pos = ([i, k]) => {
    if (i === -1) return [-1, 1]
    const e = all[g(i)]
    if (e.kind === 'point') return [g(i), 1]
    return [g(i), k === 'c' ? 3 : (k === 'a') !== Boolean(e.back) ? 1 : 2]
  }
  // An end that runs on smoothly into the next is one relation here, not two.
  const smooth = new Map()
  for (const x of s.ties) {
    if (x.kind !== 'tangent') continue
    const meet = s.ties.find((y) => y.kind === 'coincident' && !smooth.has(y) && y.on.every(([, k]) => k !== 'c') && [[0, 1], [1, 0]].some(([p, q]) => y.on[p][0] === x.on[0][0] && y.on[q][0] === x.on[1][0]))
    if (meet) smooth.set(meet, x)
  }
  const taken = new Set(smooth.values())
  return s.ties.flatMap((x) => {
    if (taken.has(x)) return []
    const [p, q, r] = x.on
    const expr = plainly(x.expr)
    const put = (args, what = TIE_WORDS[x.kind], e = expr) => `tie(${v}, ${what ? py(what) : 'None'}, (${args.map((y) => (typeof y === 'string' ? py(y) : num(y))).join(', ')})${e ? `, ${py(e)}` : ''})`
    if (x.kind === 'coincident') {
      const at = [...pos(p), ...pos(q)]
      return smooth.has(x) ? [`${put(['Tangent', ...at], null)} or (${put(['Coincident', ...at])}, ${put(['Tangent', geo([p[0], '']), geo([q[0], ''])], TIE_WORDS.tangent)})`] : [put(['Coincident', ...at])]
    }
    if (x.kind === 'middle') return [put(['Symmetric', geo(q), 1, geo(q), 2, ...pos(p)])]
    if (x.kind === 'horizontal' || x.kind === 'vertical') return [put([x.kind === 'horizontal' ? 'Horizontal' : 'Vertical', geo(p)])]
    if (x.kind === 'concentric') return [put(['Coincident', geo(p), 3, geo(q), 3])]
    // Two lines tangent to each other are one line.
    if (x.kind === 'collinear') return [put(['Tangent', geo(p), geo(q)])]
    if (['parallel', 'perpendicular', 'tangent', 'equal'].includes(x.kind)) return [put([x.kind[0].toUpperCase() + x.kind.slice(1), geo(p), geo(q)])]
    if (x.kind === 'on') return [put(['PointOnObject', ...pos(p), geo(q)])]
    if (x.kind === 'symmetric') return [put(['Symmetric', ...pos(p), ...pos(q), geo(r)])]
    if (x.kind === 'length') return [put(['Distance', geo(p), x.value])]
    if (x.kind === 'radius' || x.kind === 'diameter') return [put([x.kind === 'radius' ? 'Radius' : 'Diameter', geo(p), x.value])]
    if (x.kind === 'apart') return [put(['Distance', ...pos(p), geo(q), x.value])]
    if (x.kind === 'distance') return [put(['Distance', ...pos(p), ...pos(q), x.value])]
    if (x.kind === 'distanceU' || x.kind === 'distanceV') return [put([x.kind === 'distanceU' ? 'DistanceX' : 'DistanceY', ...pos(p), ...pos(q), x.value])]
    if (x.kind !== 'angle') return []
    const uv = ([i]) => ({ a: all[g(i)].uv[0], b: all[g(i)].uv[1] })
    const turn = angleEnds(uv(p), uv(q), x.value)
    if (!turn) return [`loose.append(${py(`${s.name}: ${TIE_WORDS.angle}`)})`]
    const at = [[geo(p), turn.ends[0] === 'a' ? 1 : 2], [geo(q), turn.ends[1] === 'a' ? 1 : 2]]
    if (turn.first) at.reverse()
    return [put(['Angle', ...at.flat(), (Math.abs(x.value) * Math.PI) / 180], undefined, expr && `(${expr}) * 1 deg`)]
  })
}

/** A body brought in, as the program's tree calls it. */
const broughtLabel = (s, k = 0) => `${s.name} (its body, from a STEP)${k ? ` ${k + 1}` : ''}`

/** Of a script's steps, those that are the program's own and those that are bodies: comment lines at its top. */
function broughtLines(steps) {
  const said = broughtWords(steps)
  const own = steps.filter((s) => s.kind !== 'body').length
  return said.length ? [`# ${own} of its steps are built here; brought in as the body the part had just after, from a STEP in this file: ${oneLine(said.join('; '))}.`] : []
}

const FREECAD_BROUGHT = String.raw`def leave(there, new):
    # What the part no longer has once a body is brought in, out of sight.
    for k in list(bodies):
        try: n = int(float(k[1:]))
        except ValueError: continue
        if k in new or n in [int(float(x[1:])) for x in new] or (there is not None and n not in there): bodies.pop(k).Visibility = False
def brought(name, label, packed):
    import base64, os, tempfile, zlib
    fd, file = tempfile.mkstemp('.step')
    try:
        with os.fdopen(fd, 'wb') as f: f.write(zlib.decompress(base64.b64decode(packed)))
        shape = Part.read(file)
    finally: os.remove(file)
    solids = shape.Solids
    if not solids: raise RuntimeError('no solid in its STEP')
    o = doc.addObject('Part::Feature', name)
    o.Label = label
    o.Shape = solids[0] if len(solids) == 1 else Part.makeCompound(solids)
    return o`

/** Said at a script's top where the part's STEP is written in the axes of the scan file (pipeline.js exportFrame) and not in the part's own. */
const LIES = "It lies where the scan file has the part; this script makes it in the part's own axes."
/** The FreeCAD macro: Part workbench objects, each parametric, the parameters in a spreadsheet. */
export function freecadMacro({ name, steps, missed: all, parameters, asScanned = false }) {
  const missed = [...all, ...freecadMissed(steps)]
  const names = fcAliases(parameters)
  const L = []
  L.push('# -*- coding: utf-8 -*-')
  L.push(`# ${oneLine(name)}: the part's feature tree, written by Scan2CAD Local for FreeCAD 1.0 or later.`)
  L.push('# Run it (Macro > Macros... > Execute): a new document is made with the sketches, extrusions, revolves,')
  L.push('# booleans, rounds, chamfers, holes, drafts, shells and mirrors as objects you can edit, and the parameters in the')
  L.push('# "Parameters" spreadsheet. The STEP beside this file holds the part whole.')
  if (asScanned) L.push(`# ${LIES}`)
  L.push(...broughtLines(steps))
  if (missed.length) L.push(`# Not rebuilt here (the STEP has them): ${oneLine(missed.join('; '))}.`)
  L.push('import FreeCAD as App')
  L.push('import Part')
  L.push('import Sketcher')
  L.push('V = App.Vector')
  L.push(`doc = App.newDocument(${py(name.replace(/[^\w]/g, '_') || 'Part')})`)
  L.push(`missed = ${py(missed)}`)
  L.push('def place(o, n, u, v):')
  L.push('    return App.Placement(App.Matrix(u[0], v[0], n[0], o[0], u[1], v[1], n[1], o[1], u[2], v[2], n[2], o[2], 0, 0, 0, 1))')
  L.push('def edges_near(obj, pts, within=1.0):')
  L.push('    doc.recompute()')
  L.push('    out = []')
  L.push('    for p in pts:')
  L.push('        best = None')
  L.push('        for i, e in enumerate(obj.Shape.Edges):')
  L.push('            d = e.distToShape(Part.Vertex(V(*p)))[0]')
  L.push('            if best is None or d < best[0]:')
  L.push('                best = (d, i + 1)')
  L.push('        if best and best[0] <= within and best[1] not in out:')
  L.push('            out.append(best[1])')
  L.push('    return out')
  // An edge by a point on it and the radius at its end nearest another: (its number, the radius at its first vertex, at its last).
  L.push('def run_edge(obj, p, start, r1, r2):')
  L.push('    found = edges_near(obj, [p])')
  L.push('    if not found:')
  L.push('        return None')
  L.push('    e = obj.Shape.Edges[found[0] - 1]')
  L.push('    a, b = e.valueAt(e.FirstParameter), e.valueAt(e.LastParameter)')
  L.push('    same = a.distanceToPoint(V(*start)) <= b.distanceToPoint(V(*start))')
  L.push('    return (found[0], r1, r2) if same else (found[0], r2, r1)')
  L.push('def face_normal(obj, p):')
  L.push('    doc.recompute()')
  L.push('    best = None')
  L.push('    for f in obj.Shape.Faces:')
  L.push('        d = f.distToShape(Part.Vertex(V(*p)))[0]')
  L.push('        if best is None or d < best[0]:')
  L.push('            best = (d, f)')
  L.push('    f = best[1]')
  L.push('    u, v = f.Surface.parameter(V(*p))')
  L.push('    n = f.normalAt(u, v)')
  L.push('    return n if f.Orientation != "Reversed" else n')
  // The flat face of a part lying at a point.
  L.push('def face_at(obj, p, within=0.1):')
  L.push('    doc.recompute()')
  L.push('    best = None')
  L.push('    for i, f in enumerate(obj.Shape.Faces):')
  L.push('        d = f.distToShape(Part.Vertex(V(*p)))[0]')
  L.push('        if best is None or d < best[0]:')
  L.push('            best = (d, i + 1)')
  L.push('    if best is None or best[0] > within:')
  L.push("        raise RuntimeError('no face of the part where it was')")
  L.push("    return 'Face%d' % best[1]")
  // What a step made, or the step refused: a shape FreeCAD could not make is an object with none.
  L.push('def made(obj):')
  L.push('    doc.recompute()')
  L.push('    if obj.Shape.isNull() or not obj.Shape.isValid():')
  L.push('        doc.removeObject(obj.Name)')
  L.push("        raise RuntimeError('FreeCAD did not make it')")
  L.push('    return obj')
  L.push(FREECAD_TIES)
  if (steps.some((s) => s.kind === 'body')) L.push(FREECAD_BROUGHT)
  if (steps.some((s) => s.kind === 'gear')) L.push(FREECAD_GEAR)
  const unsaid = looseOf(steps)
  if (unsaid.length) L.push(`loose += ${py(unsaid)}`)
  L.push('bodies = {}')
  L.push('sketches = {}')
  if (parameters.length) {
    L.push("sheet = doc.addObject('Spreadsheet::Sheet', 'Parameters')")
    parameters.forEach((p, i) => {
      L.push(`sheet.set('A${i + 1}', ${py(p.name)})`)
      const plain = Number.isFinite(Number(p.expression))
      L.push(`sheet.set('B${i + 1}', ${py(plain ? String(Number(p.expression)) : `=${fcExpr(p.expression, names).replace(/Parameters\./g, '')}`)})`)
      if (names.has(p.name)) L.push(`sheet.setAlias('B${i + 1}', ${py(names.get(p.name))})`)
    })
  }
  const bind = (obj, prop, e) => (e && /^[\w\s.+\-*/()]+$/.test(e) ? [`${obj}.setExpression(${py(prop)}, ${py(fcExpr(e, names))})`] : [])
  steps.forEach((s, i) => {
    if (freecadCannot(s)) return
    const v = `o${i}`
    L.push(`# ${oneLine(s.name)}`)
    // Up to a body or from one: the distance the engine found at the last build, which stays as it is when the body moves.
    if (s.upTo) L.push(`# ${s.upTo.kind === 'toBody' ? 'Up to' : 'From'} body ${oneLine(s.upTo.body)} in the engine: here the distance it found at the last build.`)
    L.push('try:')
    const B = []
    if (s.kind === 'sketch') {
      B.push(`${v} = doc.addObject('Sketcher::SketchObject', 'Sketch${i}')`, `${v}.Label = ${py(s.name)}`)
      const at = `place(${vec(s.frame.origin)}, ${vec(s.frame.normal)}, ${vec(s.frame.basisU)}, ${vec(s.frame.basisV)})`
      B.push(`${v}.Placement = ${at}`)
      for (const p of [...s.pieces, ...(s.helpers ?? [])]) {
        // A sketch's own coordinates: [u, v] on its plane.
        const con = p.con ? 'True' : 'False'
        if (p.kind === 'line') B.push(`${v}.addGeometry(Part.LineSegment(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(${num(p.uv[1][0])}, ${num(p.uv[1][1])}, 0)), ${con})`)
        else if (p.kind === 'point') B.push(`${v}.addGeometry(Part.Point(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0)), True)`)
        else if (p.kind === 'circle') B.push(`${v}.addGeometry(Part.Circle(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(0, 0, 1), ${num(p.r)}), ${con})`)
        else B.push(`${v}.addGeometry(Part.ArcOfCircle(Part.Circle(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(0, 0, 1), ${num(p.r)}), ${num(p.start)}, ${num(p.end)}), ${con})`)
      }
      B.push(`sketches[${py(s.name)}] = ${v}`)
      // Its relations and sizes, then what is still free held where it lies; the plane last, tied to what it stands on.
      const plainly = (e) => (e && /^[\w\s.+\-*/()]+$/.test(e) ? fcExpr(e, names) : null)
      if (s.ties) B.push(...freecadTies(s, v, plainly), `hold(${v})`)
      if (s.stand?.face) B.push(`stand(${v}, bodies.get(${py(s.stand.face)}), ${vec(s.stand.at)}, ${vec(s.stand.normal)}, ${at}${plainly(s.stand.expr) ? `, ${py(plainly(s.stand.expr))}` : ''})`)
      else if (plainly(s.stand?.expr)) {
        const k = s.frame.normal.findIndex((x) => Math.abs(Math.abs(x) - 1) < 1e-6)
        if (k >= 0) B.push(`${v}.setExpression('.Placement.Base.${'xyz'[k]}', ${py(`${s.frame.normal[k] < 0 ? '-1 * ' : ''}(${plainly(s.stand.expr)}) * 1 mm`)})`)
      }
    } else if (s.kind === 'extrude' || s.kind === 'revolve') {
      if (s.kind === 'extrude') {
        B.push(`${v} = doc.addObject('Part::Extrusion', 'Extrude${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = sketches[${py(s.sketch)}]`, `${v}.DirMode = 'Normal'`, `${v}.Solid = True`)
        if (s.symmetric) B.push(`${v}.Symmetric = True`, `${v}.LengthFwd = ${num(s.total)}`, ...bind(v, 'LengthFwd', s.exprs.total))
        else {
          B.push(`${v}.LengthFwd = ${num(s.to)}`, `${v}.LengthRev = ${num(-s.from)}`)
          B.push(...bind(v, 'LengthFwd', s.exprs.to), ...(s.exprs.from ? bind(v, 'LengthRev', `-(${s.exprs.from})`) : []))
        }
      } else {
        B.push(`${v} = doc.addObject('Part::Revolution', 'Revolve${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Source = sketches[${py(s.sketch)}]`, `${v}.Base = V(*${vec(s.at)})`, `${v}.Axis = V(*${vec(s.dir)})`, `${v}.Angle = ${num(s.angle)}`, `${v}.Solid = True`)
      }
      B.push(`sketches[${py(s.sketch)}].Visibility = False`)
      B.push(...opLines(v, i, s))
    } else if (s.kind === 'boolean') {
      const type = s.op === 'cut' ? 'Part::Cut' : s.op === 'intersect' ? 'Part::MultiCommon' : 'Part::MultiFuse'
      B.push(`${v} = doc.addObject(${py(type)}, 'Boolean${i}')`, `${v}.Label = ${py(s.name)}`)
      if (s.op === 'cut') {
        B.push(`tools = [bodies${s.keep ? '[t]' : '.pop(t)'} for t in ${py(s.tools)}]`)
        B.push(`tool = tools[0] if len(tools) == 1 else doc.addObject('Part::MultiFuse', 'Tools${i}')`)
        B.push(`if len(tools) > 1: tool.Shapes = tools`)
        B.push(`${v}.Base = bodies.pop(${py(s.body)})`, `${v}.Tool = tool`)
      } else B.push(`${v}.Shapes = [bodies.pop(${py(s.body)})] + [bodies${s.keep ? '[t]' : '.pop(t)'} for t in ${py(s.tools)}]`)
      B.push(`bodies[${py(s.body)}] = ${v}`)
    } else if (s.kind === 'fillet' || s.kind === 'chamfer') {
      if (s.runs) {
        B.push(`base = bodies[${py(s.body)}]`, `found = [run_edge(base, *r) for r in ${py(s.runs.map((r) => [r.at.map(num), r.from.map(num), num(r.r[0]), num(r.r[1])]))}]`)
        B.push(`if not all(found): raise RuntimeError('no edge of the part where it was')`)
        B.push(`${v} = doc.addObject('Part::Fillet', 'Fillet${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = base`, `${v}.Edges = found`, `made(${v})`, `base.Visibility = False`, `bodies[${py(s.body)}] = ${v}`)
      } else {
      B.push(`base = bodies[${py(s.body)}]`, `found = edges_near(base, ${py(s.points.map((p) => p.map(num)))})`)
      B.push(`if not found: raise RuntimeError('no edge of the part where it was')`)
      B.push(`${v} = doc.addObject(${py(s.kind === 'fillet' ? 'Part::Fillet' : 'Part::Chamfer')}, ${py(`${s.kind === 'fillet' ? 'Fillet' : 'Chamfer'}${i}`)})`, `${v}.Label = ${py(s.name)}`, `${v}.Base = base`)
      B.push(`${v}.Edges = [(k, ${num(s.size)}, ${num(s.size)}) for k in found]`, `made(${v})`, `base.Visibility = False`, `bodies[${py(s.body)}] = ${v}`)
      }
    } else if (s.kind === 'hole') {
      B.push(`base = bodies[${py(s.body)}]`)
      if (s.from === 'face') {
        B.push(`n = face_normal(base, ${vec(s.at)})`, `d = V(*${vec(s.at)})`, `axis = n * -1`)
        B.push(`start = d + n * 0.01`, `length = ${s.depth ? num(s.depth) + 0.01 : 10000}`)
      } else {
        B.push(`axis = V(*${vec(s.dir)}).normalize()`, `length = ${s.depth ? num(2 * s.depth) : 20000}`, `start = V(*${vec(s.at)}) - axis * (length / 2)`)
      }
      B.push(`cyl = doc.addObject('Part::Cylinder', 'HoleTool${i}')`, `cyl.Radius = ${num(s.r)}`, `cyl.Height = length`, `cyl.Placement = App.Placement(start, App.Rotation(V(0, 0, 1), axis))`)
      B.push(`${v} = doc.addObject('Part::Cut', 'Hole${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = base`, `${v}.Tool = cyl`, `bodies[${py(s.body)}] = ${v}`)
    }
    else if (s.kind === 'body') B.push(`came = {${s.bodies.map((b, k) => `${py(b.key)}: brought(${py(`Brought${i}${k ? `_${k}` : ''}`)}, ${py(broughtLabel(s, k))}, ${py(b.step)})`).join(', ')}}`, `leave(${s.there ? py(s.there) : 'None'}, came)`, 'bodies.update(came)')
    else if (s.kind === 'gear') {
      B.push(`# ${oneLine(s.line)}`)
      B.push(`tooth = ${py(s.tooth.map((p) => [p.kind, (p.poles ?? [p.a, p.m, p.b].filter(Boolean)).map((q) => q.map(num))]))}`)
      B.push(`cuts = [gear_outline(${py(`${s.name} outline`)}, tooth, ${s.teeth}, h, turn, ${vec(s.frame.origin)}, ${vec(s.frame.normal)}, ${vec(s.frame.basisU)}, ${vec(s.frame.basisV)}) for h, turn in ${py((s.helical ? s.sections : s.sections.slice(0, 1)).map((q) => [num(q.h), num(q.turn)]))}]`)
      if (s.helical) B.push(`${v} = doc.addObject('Part::Loft', 'Gear${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Sections = cuts`, `${v}.Solid = True`, `${v}.Ruled = ${s.sections.length > 2 ? 'False' : 'True'}`)
      else B.push(`${v} = doc.addObject('Part::Extrusion', 'Gear${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = cuts[0]`, `${v}.DirMode = 'Custom'`, `${v}.Dir = V(*${vec(s.frame.normal)})`, `${v}.LengthFwd = ${num(s.to - s.from)}`, `${v}.Solid = True`)
      B.push(`made(${v})`)
      if (s.bore) {
        B.push(`cyl = doc.addObject('Part::Cylinder', 'Bore${i}')`, `cyl.Radius = ${num(s.bore)}`, `cyl.Height = ${num(s.to - s.from + 2)}`, `cyl.Placement = App.Placement(V(*${vec(add(s.frame.origin, mul(s.frame.normal, s.from - 1)))}), App.Rotation(V(0, 0, 1), V(*${vec(s.frame.normal)})))`)
        B.push(`solid = ${v}`, `${v} = doc.addObject('Part::Cut', 'Ring${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = solid`, `${v}.Tool = cyl`)
      }
      B.push(...opLines(v, i, s))
    }
    // The same solid under another name: nothing in FreeCAD's tree is used up by what is made of it.
    else if (s.kind === 'copy') B.push(`bodies[${py(s.key)}] = bodies[${py(s.body)}]`)
    else if (s.kind === 'mirror') {
      B.push(`base = bodies[${py(s.body)}]`, `m = doc.addObject('Part::Mirroring', 'Mirror${i}')`, `m.Source = base`, `m.Base = V(*${vec(s.at)})`, `m.Normal = V(*${vec(s.normal)})`)
      if (s.key) B.push(`m.Label = ${py(s.name)}`, `bodies[${py(s.key)}] = m`)
      else B.push(`${v} = doc.addObject('Part::MultiFuse', 'Mirrored${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Shapes = [base, m]`, `${v}.Refine = True`, `made(${v})`, `bodies[${py(s.body)}] = ${v}`)
    } else if (s.kind === 'trim') {
      const q = s.surface
      const multi = (knots) => [...new Set(knots)].map((k) => [k, knots.filter((x) => x === k).length])
      const [ku, kv] = [multi(q.knotsU), multi(q.knotsV)]
      B.push(`poles = [[V(*p) for p in row] for row in ${py(q.poles)}]`, `sheet = Part.BSplineSurface()`)
      B.push(`sheet.buildFromPolesMultsKnots(poles, ${py(ku.map((k) => k[1]))}, ${py(kv.map((k) => k[1]))}, ${py(ku.map((k) => k[0]))}, ${py(kv.map((k) => k[0]))}, False, False, 3, 3)`)
      B.push(`base = bodies[${py(s.body)}]`, `doc.recompute()`, `far = 2 * base.Shape.BoundBox.DiagonalLength + 10`)
      B.push(`tool = doc.addObject('Part::Feature', 'Away${i}')`, `tool.Label = ${py(`${s.name} away`)}`, `tool.Shape = sheet.toShape().extrude(V(${[0, 1, 2].map((k) => (k === q.axis ? `${s.away} * far` : '0')).join(', ')}))`, `tool.Visibility = False`)
      B.push(`${v} = doc.addObject('Part::Cut', 'Trim${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Base = base`, `${v}.Tool = tool`, `made(${v})`, `bodies[${py(s.body)}] = ${v}`)
    } else if (s.kind === 'draft') {
      B.push(`base = bodies[${py(s.body)}]`, `doc.recompute()`, `${v} = doc.addObject('PartDesign::Body', 'Draft${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.BaseFeature = base`)
      B.push(`doc.recompute()`, `plane${i} = ${v}.newObject('PartDesign::Plane', 'Neutral${i}')`, `plane${i}.Placement = place(${vec(s.at)}, ${vec(s.normal)}, ${vec(s.u)}, ${vec(s.v)})`, `plane${i}.Visibility = False`, `tip = ${v}.Group[0]`)
      for (const g of s.groups) {
        B.push(`faces = [face_at(tip, p) for p in ${py(g.points.map((q) => q.map(num)))}]`, `d = ${v}.newObject('PartDesign::Draft', 'Lean')`, `d.Base = (tip, list(dict.fromkeys(faces)))`, `d.NeutralPlane = (plane${i}, [''])`, `d.Angle = ${num(Math.abs(g.deg))}`, `d.Reversed = ${g.deg < 0 ? 'True' : 'False'}`, ...bind('d', 'Angle', g.expr && `(${g.deg < 0 ? `-(${g.expr})` : g.expr}) * 1 deg`), `tip = made(d)`)
      }
      B.push(`${v}.Tip = tip`, `made(${v})`, `base.Visibility = False`, `bodies[${py(s.body)}] = ${v}`)
    } else if (s.kind === 'shell') {
      B.push(`base = bodies[${py(s.body)}]`, `faces = [face_at(base, p) for p in ${py(s.points.map((p) => p.map(num)))}]`)
      B.push(`${v} = doc.addObject('Part::Thickness', 'Shell${i}')`, `${v}.Label = ${py(s.name)}`, `${v}.Faces = (base, faces)`, `${v}.Value = ${num(-s.thickness)}`, `${v}.Join = 0`)
      B.push(...bind(v, 'Value', s.expr && `-(${s.expr})`), `made(${v})`, `base.Visibility = False`, `bodies[${py(s.body)}] = ${v}`)
    }
    for (const l of B) L.push(`    ${l}`)
    L.push('except Exception as err:')
    L.push(`    missed.append(${py(s.name)} + ': ' + str(err))`)
  })
  L.push('doc.recompute()')
  L.push('if App.GuiUp:')
  L.push('    import FreeCADGui')
  L.push("    FreeCADGui.SendMsgToActiveView('ViewFit')")
  L.push(`print(${py(`${name}: built from its feature tree.`)})`)
  if (broughtWords(steps).length) L.push(`print(${py(`Brought in as bodies: ${broughtWords(steps).join('; ')}`)})`)
  L.push("for m in missed: print('Not rebuilt: ' + m)")
  L.push("for m in loose: print('Left out of a sketch, its pieces held where they lie: ' + m)")
  return `${L.join('\n')}\n`

  // An extrude's or revolve's operation: a new body, or joined to, cut from or intersected with its target.
  function opLines(v, i, s) {
    if (s.op === 'new' || !s.target) return [`bodies[${py(s.key)}] = ${v}`]
    const t = s.target
    const type = s.op === 'cut' ? 'Part::Cut' : s.op === 'intersect' ? 'Part::MultiCommon' : 'Part::MultiFuse'
    const r = `r${i}`
    return [`${r} = doc.addObject(${py(type)}, 'Op${i}')`, ...(s.op === 'cut' ? [`${r}.Base = bodies[${py(t)}]`, `${r}.Tool = ${v}`] : [`${r}.Shapes = [bodies[${py(t)}], ${v}]`]), `bodies[${py(t)}] = ${r}`]
  }
}

/** The Fusion script: a parametric design, lengths in mm, the parameters as user parameters. */
export function fusionScript({ name, steps: all, missed: left, parameters, asScanned = false }) {
  const { steps, missed: gears } = gearsAsSketches(all)
  const missed = [...left, ...gears]
  const L = []
  L.push(`# ${oneLine(name)}: the part's feature tree, written by Scan2CAD Local for Autodesk Fusion.`)
  L.push('# Run it from Utilities > Add-Ins > Scripts and Add-Ins (+, then this file\'s folder): a new design is made')
  L.push('# with the sketches, extrusions, revolves, booleans, rounds, chamfers, holes, drafts, shells and mirrors in its timeline, and the')
  L.push('# parameters as user parameters. The STEP beside this file holds the part whole.')
  if (asScanned) L.push(`# ${LIES}`)
  L.push(...broughtLines(steps))
  if (missed.length) L.push(`# Not rebuilt here (the STEP has them): ${oneLine(missed.join('; '))}.`)
  L.push('import json')
  L.push(`NAME = ${py(name)}`)
  L.push(`MISSED = ${py(missed)}`)
  L.push(`BROUGHT = ${py(broughtWords(steps))}`)
  L.push(`PARAMS = json.loads(${py(JSON.stringify(parameters.map(fusionParameter)))})`)
  // As JSON text in the script: its true, false and null are no Python.
  L.push(`STEPS = json.loads(${py(JSON.stringify(fusionSteps(steps)))})`)
  L.push(fusionRunner())
  L.push(FUSION_MAIN)
  return `${L.join('\n')}\n`
}

/** A parameter as the Fusion runner makes it, [name, expression, value]: an angle's expression says so, `2 deg`; any other is a length. */
export const fusionParameter = (p) => [p.name, p.angle && Number.isFinite(p.value) ? `${num(p.value)} deg` : p.expression, Number.isFinite(p.value) ? p.value : null]

/** The steps as the Fusion runner reads them: lengths stay in mm, the runner turns them to Fusion's cm. */
export const fusionSteps = (steps) => gearsAsSketches(steps).steps.map(fusionStep)

function fusionStep(s) {
  if (s.kind === 'body') return { kind: 'body', name: s.name, label: broughtLabel(s), there: s.there, bodies: s.bodies.map(({ key, step }) => ({ key, step })) }
  if (s.kind !== 'sketch') return s
  if (s.teeth) return { kind: 'sketch', name: s.name, origin: s.frame.origin, normal: s.frame.normal, u: s.frame.basisU, v: s.frame.basisV, pieces: s.pieces.map(({ uv: _uv, ...p }) => p), teeth: s.teeth }
  const plain = (list) => list.map(({ uv: _uv, con: _con, back: _back, ...p }) => p)
  if (!s.ties) return { kind: 'sketch', name: s.name, origin: s.frame.origin, normal: s.frame.normal, pieces: plain(s.pieces) }
  const all = (i) => (i < 0 ? s.helpers[-2 - i] : s.pieces[i])
  // An angle is read inside the corner that measures it: the corner, and a way along each of its legs.
  const ties = s.ties.map((x) => {
    if (x.kind !== 'angle') return x
    const [e, f] = x.on.map(([i]) => ({ a: all(i).uv[0], b: all(i).uv[1] }))
    const corner = angleCorner(e, f, x.value)
    return corner ? { ...x, corner: world(s.frame, corner.at), legs: corner.legs.map((d) => add(mul(s.frame.basisU, d[0]), mul(s.frame.basisV, d[1]))) } : { ...x, corner: null }
  })
  return { kind: 'sketch', name: s.name, origin: s.frame.origin, normal: s.frame.normal, u: s.frame.basisU, v: s.frame.basisV, pieces: plain(s.pieces), helpers: plain(s.helpers), ties, ...(s.loose?.length ? { loose: s.loose } : {}), ...(s.stand ? { stand: s.stand } : {}) }
}

/** What builds the steps in Fusion: the add-in's runner.py, below its marker line. */
function fusionRunner() {
  const text = fs.readFileSync(path.join(FUSION_DIR, 'runner.py'), 'utf8').replace(/\r\n/g, '\n')
  return text.slice(text.indexOf('# ---- runner\n') + '# ---- runner\n'.length)
}

const FUSION_MAIN = String.raw`
def run(context):
    import traceback
    app = adsk.core.Application.get()
    ui = app.userInterface
    try:
        app.documents.add(adsk.core.DocumentTypes.FusionDesignDocumentType)
        design = adsk.fusion.Design.cast(app.activeProduct)
        design.designType = adsk.fusion.DesignTypes.ParametricDesignType
        design.fusionUnitsManager.distanceDisplayUnits = adsk.fusion.DistanceUnits.MillimeterDistanceUnits
        known, refused = add_parameters(design, PARAMS)
        missed = list(MISSED) + refused + build_steps(app, design.rootComponent, STEPS, known)
        said = NAME + ': built from its feature tree.'
        if BROUGHT:
            said += '\n\nBrought in as bodies:\n- ' + '\n- '.join(BROUGHT)
        if missed:
            said += '\n\nNot rebuilt here (the STEP has them):\n- ' + '\n- '.join(missed)
        ui.messageBox(said)
    except Exception:
        ui.messageBox('Failed:\n' + traceback.format_exc())
`

// ---- SolidWorks (ROADMAP D1): a VBA module, <part>_solidworks.bas, imported into a new macro and run. Each step is
// a Sub of its own with its error caught there, numbers in mm (the runner turns them to SolidWorks' metres), so a step
// SolidWorks refuses stops at its first refusal, is named at the end, and the rest are built.

/** A number as VBA reads it, whatever the locale: a plain decimal. */
const vb = (v) => {
  const n = num(v)
  return Object.is(n, -0) ? '0' : String(n).includes('e') ? n.toFixed(12) : String(n)
}
/** A string as VBA writes one. */
const vbs = (t) => `"${String(t).replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`
/** A parameter's expression as a SolidWorks equation: names quoted, a bare number in mm. */
const swExpr = (e, names) => {
  const t = String(e).trim()
  if (/^-?\d+(\.\d+)?$/.test(t)) return `${t}mm`
  return t.replace(/[A-Za-z_]\w*/g, (w) => (names.has(w) ? `"${w}"` : w))
}

/** The SolidWorks macro: main, a Sub per step, then the runner. */
export function solidworksMacro({ name, steps: all, missed: left, parameters, asScanned = false }) {
  const { steps, missed: gears } = gearsAsSketches(all)
  const missed = [...left, ...gears]
  const names = new Set(parameters.map((p) => p.name).filter((n) => IDENT.test(n)))
  // The axis a revolve turns about, drawn into its sketch as a centreline: SolidWorks takes a sketch's one centreline as the axis.
  const axisOf = new Map(steps.filter((s) => s.kind === 'revolve').map((s) => [s.sketch, s]))
  const L = []
  L.push(`' ${oneLine(name)}: the part's feature tree, written by Scan2CAD Local for SOLIDWORKS.`)
  L.push("' In SOLIDWORKS: Tools > Macro > New, save the macro anywhere, then in the editor File > Import File... this")
  L.push("' file, and run main (F5). A new part is made with the sketches, extrusions, cuts, revolves, combines, fillets, drafts, shells")
  L.push("' and chamfers in its FeatureManager tree, and the parameters as global variables. The STEP beside this file")
  L.push("' holds the part whole. Not yet run in SOLIDWORKS by Scan2CAD Local's own checks: what it refuses is listed when it ends.")
  if (asScanned) L.push(`' ${LIES}`)
  if (missed.length) L.push(`' Not rebuilt here (the STEP has them): ${oneLine(missed.join('; '))}.`)
  L.push('Option Explicit', ...SW_DECLS, '')
  const subs = []
  const main = ['Sub main()', '    If Not StartPart() Then Exit Sub']
  for (const m of missed) main.push(`    Note ${vbs(m)}`)
  for (const m of looseOf(steps)) main.push(`    Note ${vbs(`${m}, left out: its pieces are held where they lie`)}`)
  for (const p of parameters) {
    if (!IDENT.test(p.name)) main.push(`    Note ${vbs(`parameter ${p.name}: not a name SOLIDWORKS takes`)}`)
    else main.push(`    AddGlobal ${vbs(p.name)}, ${vbs(p.angle && Number.isFinite(p.value) ? `${num(p.value)}deg` : swExpr(p.expression, names))}`)
  }
  const frames = new Map(steps.filter((s) => s.kind === 'sketch').map((s) => [s.name, s.frame]))
  steps.forEach((s, i) => {
    const lines = swLines(s, axisOf.get(s.name), frames.get(s.sketch), names)
    if (!lines) {
      main.push(`    Note ${vbs(`${s.name}: ${s.kind === 'hole' ? 'a hole (the STEP has it)' : `a ${s.kind} step`}`)}`)
      return
    }
    main.push(`    StepErr = "": Step${i + 1}: Check ${vbs(s.name)}`)
    subs.push(`Sub Step${i + 1}()`, '    On Error GoTo Refused', ...lines.map((l) => `    ${l}`), '    Exit Sub', 'Refused:', '    StepErr = Err.Description', 'End Sub', '')
  })
  main.push(`    Finish ${vbs(name)}`, 'End Sub', '')
  // CRLF throughout, as the VBA editor writes a module.
  L.push(...main, ...subs, SW_RUNNER.trimEnd().replace(/\r?\n/g, '\r\n'))
  return `${L.join('\r\n')}\r\n`
}

/** Points along a cubic spline, three to each of its pieces, for a program that draws one through points. */
function along(poles) {
  const at = (p, t) => [0, 1].map((i) => (1 - t) ** 3 * p[0][i] + 3 * t * (1 - t) ** 2 * p[1][i] + 3 * t * t * (1 - t) * p[2][i] + t ** 3 * p[3][i])
  const out = [poles[0]]
  for (let i = 0; i + 3 < poles.length; i += 3) out.push(at(poles.slice(i, i + 4), 1 / 3), at(poles.slice(i, i + 4), 2 / 3), poles[i + 3])
  return out
}

/** One step as the runner's statements, one a line. A sketch's pieces in the part's frame, mm. Null: not built here. */
function swLines(s, revolve, frame, names = new Set()) {
  if (s.kind === 'sketch') {
    const n = s.frame.normal.map(Number)
    const axis = n.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
    const out = [`BeginSketch ${vbs(s.name)}, ${axis}, ${axis >= 0 ? vb(s.frame.origin[axis]) : 0}`]
    for (const q of s.pieces) {
      if (q.kind === 'line') out.push(`Ln ${[...q.a, ...q.b].map(vb).join(', ')}`)
      else if (q.kind === 'circle') out.push(`Ci ${[...q.c, q.r].map(vb).join(', ')}`)
      else out.push(`Ar ${[...q.a, ...q.b, ...q.m].map(vb).join(', ')}`)
    }
    // A gear's outline: one tooth's pieces, each drawn at every tooth's place by the runner.
    for (const p of s.teeth?.tooth ?? []) out.push(`Around ${s.teeth.n}, ${[...s.frame.origin, ...s.frame.basisU, ...s.frame.basisV].map(vb).join(', ')}, "${p.kind}", ${vbs((p.poles ? along(p.poles) : [p.a, p.m, p.b].filter(Boolean)).map((q) => q.map((v) => Number(v.toFixed(7))).join(' ')).join('|'))}`)
    if (s.ties) out.push(...swTies(s, revolve, names))
    if (revolve) out.push(`Axis ${[...revolve.at.map((v, i) => v - 50 * revolve.dir[i]), ...revolve.at.map((v, i) => v + 50 * revolve.dir[i])].map(vb).join(', ')}`)
    out.push(`EndSketch ${vbs(s.name)}`)
    return out
  }
  if (s.kind === 'extrude') {
    if (!['new', 'join', 'cut'].includes(s.op)) return null
    // Along the sketch's own normal, which SOLIDWORKS has up its axis whichever way the frame's runs.
    const down = frame?.normal.some((v) => v < -0.5)
    if (s.upTo) {
      // Up to a body, SOLIDWORKS' own: from the typed end, the way the body lies (0: read off its box there).
      const k = down ? -1 : 1
      const u = s.upTo
      return [`ExtrudeTo ${vbs(s.name)}, ${vbs(s.sketch)}, ${vbs(s.op)}, ${vbs(u.body)}, ${vb(k * u.at)}, ${vb(k * u.toward)}, ${vb(k * u.ways)}, ${[...u.start, ...u.dir.map((v) => k * v)].map(vb).join(', ')}, ${vbs(s.key)}`]
    }
    const [from, to] = down ? [-(s.to ?? 0), -(s.from ?? 0)] : [s.from ?? 0, s.to ?? 0]
    return [`Extrude ${vbs(s.name)}, ${vbs(s.sketch)}, ${vbs(s.op)}, ${s.symmetric ? 'True' : 'False'}, ${vb(s.total ?? 0)}, ${vb(from)}, ${vb(to)}, ${vbs(s.key)}`]
  }
  if (s.kind === 'copy') return [`CopyBody ${vbs(s.name)}, ${vbs(s.body)}, ${vbs(s.key)}`]
  if (s.kind === 'mirror') {
    const axis = s.normal.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
    return [`MirrorBody ${vbs(s.name)}, ${axis}, ${axis >= 0 ? vb(s.at[axis]) : 0}, ${vbs(s.body)}, ${vbs(s.key ?? '')}`]
  }
  if (s.kind === 'trim') {
    // Sections across the surface, a spline each, lofted.
    const q = s.surface
    const at = (n, k) => k / (n - 1)
    const a = (q.axis + 1) % 3
    const out = []
    const names = []
    const [nu, nv] = [Math.min(q.nu, SW_SECTIONS), Math.min(q.nv, SW_POINTS)]
    for (let i = 0; i < nu; i++) {
      const pts = Array.from({ length: nv }, (_, j) => surfaceAt(q, at(nu, i), at(nv, j)))
      const name = `${s.name} section ${i + 1}`
      names.push(name)
      out.push(`BeginSketch ${vbs(name)}, ${a}, ${vb(pts[0][a])}`, `Spl ${vbs(pts.map((p) => p.map((v) => Number(v.toFixed(5))).join(' ')).join('|'))}`, `EndSketch ${vbs(name)}`)
    }
    out.push(`TrimBy ${vbs(s.name)}, ${vbs(s.body)}, ${vbs(s.name)} & " section ", ${names.length}, ${q.axis}, ${s.away}`)
    return out
  }
  if (s.kind === 'draft') {
    const axis = s.normal.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
    return s.groups.map((g, k) => `Lean ${vbs(k ? `${s.name} ${k + 1}` : s.name)}, ${axis}, ${axis >= 0 ? vb(s.at[axis]) : 0}, ${vb(g.deg * (axis >= 0 ? Math.sign(s.normal[axis]) : 1))}, ${vbs(s.body)}, ${vbs(g.points.map((p) => p.map(vb).join(' ')).join('|'))}`)
  }
  if (s.kind === 'shell') return [`HollowOut ${vbs(s.name)}, ${vb(s.thickness)}, ${vbs(s.body)}, ${vbs(s.points.map((p) => p.map(vb).join(' ')).join('|'))}`]
  if (s.kind === 'revolve') {
    if (!['new', 'join', 'cut'].includes(s.op)) return null
    return [`Revolve ${vbs(s.name)}, ${vbs(s.sketch)}, ${vbs(s.op)}, ${vb(s.angle)}, ${vbs(s.key)}`]
  }
  if (s.kind === 'boolean') {
    if (!['join', 'cut', 'intersect'].includes(s.op)) return null
    return [`Combine ${vbs(s.name)}, ${vbs(s.op)}, ${vbs(s.body)}, ${vbs(s.tools.join('|'))}, ${s.keep ? 'True' : 'False'}`]
  }
  if (s.kind === 'fillet' || s.kind === 'chamfer') {
    // A radius that runs along its edge: no call recorded by SOLIDWORKS to write it to.
    if (s.runs) return null
    return [`${s.kind === 'fillet' ? 'RoundEdges' : 'BevelEdges'} ${vbs(s.name)}, ${vb(s.size)}, ${vbs(s.points.map((p) => p.map(vb).join(' ')).join('|'))}`]
  }
  return null
}

/**
 * A sketch's relations and sizes (cadties.js) as the runner's Tie, each piece by its place in the order drawn; what they
 * leave free is fixed where it lies. A sketch that is turned about an axis has no construction line but that one, which is how
 * SOLIDWORKS knows it: what is held by another is fixed with the rest.
 */
function swTies(s, revolve, names) {
  const at = ([i, k]) => `${i === -1 ? '-1' : i < -1 ? s.pieces.length - 2 - i : i}:${k}`
  const axis = (k) => `Guide ${[...s.frame.origin, ...s.frame.origin.map((o, i) => o + 10 * (k === 'u' ? s.frame.basisU : s.frame.basisV)[i])].map(vb).join(', ')}, "${k}"`
  const ties = revolve ? s.ties.filter((x) => x.on.every(([i]) => i >= 0)) : s.ties
  const out = [`Relate ${s.frame.basisU.map(vb).join(', ')}`]
  if (!revolve) {
    for (const q of s.helpers) {
      if (q.kind === 'line') out.push(`Guide ${[...q.a, ...q.b].map(vb).join(', ')}, ""`)
      else if (q.kind === 'point') out.push(`Pt ${q.c.map(vb).join(', ')}`)
      else out.push(q.kind === 'circle' ? `Ci ${[...q.c, q.r].map(vb).join(', ')}` : `Ar ${[...q.a, ...q.b, ...q.m].map(vb).join(', ')}`, 'AsGuide')
    }
    for (const k of ['u', 'v']) if (ties.some((x) => x.on.some(([i, w]) => i === -1 && w === k))) out.push(axis(k))
  }
  for (const x of ties) {
    // An angle's size is put where it reads between the two lines; it is left to the lines being fixed.
    if (x.kind === 'angle') continue
    const [a, b = '', c = ''] = x.on.map(at)
    out.push(`Tie ${vbs(x.kind)}, ${vbs(a)}, ${vbs(b)}, ${vbs(c)}, ${vb(x.value ?? 0)}, ${vbs(x.expr ? swExpr(x.expr, names) : '')}, ${vbs(`${s.name}: ${TIE_WORDS[x.kind]}`)}`)
  }
  out.push('HoldRest')
  return out
}

/** A surface in SOLIDWORKS is lofted through so many splines at most, so many points each at most (a line of VBA holds 1023 characters). */
const SW_SECTIONS = 15
const SW_POINTS = 25

// The module's declarations: VBA takes them only at its top, before any Sub.
const SW_DECLS = [
  "' SOLIDWORKS' API works in metres; every number below is in mm, turned to metres by the runner at the end.",
  'Const MM As Double = 0.001',
  'Dim swApp As Object',
  'Dim Part As Object',
  'Dim MathU As Object',
  'Dim Planes(2) As Object',
  'Dim Bodies As Object',
  'Dim Missed As String',
  'Dim Sk As Object',
  'Dim Segs As Collection',
  'Dim Guides(1) As Object',
  'Dim Level As Integer',
  'Dim StepErr As String',
]

const SW_RUNNER = String.raw`' ---- The runner.
Function StartPart() As Boolean
    Set swApp = Application.SldWorks
    Dim tpl As String
    tpl = swApp.GetUserPreferenceStringValue(8) ' swDefaultTemplatePart
    Set Part = swApp.NewDocument(tpl, 0, 0, 0)
    If Part Is Nothing Then
        MsgBox "No new part could be made: set a default part template in Tools > Options > Default Templates."
        Exit Function
    End If
    Set MathU = swApp.GetMathUtility
    Set Bodies = CreateObject("Scripting.Dictionary")
    ' The three default planes, Front (XY), Top (XZ) and Right (YZ), in the tree's order, whatever their names in this language.
    Dim f As Object, k As Integer
    Set f = Part.FirstFeature
    Do While Not f Is Nothing
        If k > 2 Then Exit Do
        If f.GetTypeName2 = "RefPlane" Then
            Set Planes(k) = f
            k = k + 1
        End If
        Set f = f.GetNextFeature
    Loop
    StartPart = True
End Function

Sub Note(t As String)
    Missed = Missed & vbLf & "- " & t
End Sub

' After a step: what it was refused, said at the end; a sketch it left open closed.
Sub Check(what As String)
    If Len(StepErr) = 0 Then Exit Sub
    Note what & ": " & StepErr
    On Error Resume Next
    Part.SketchManager.AddToDB = False
    Part.SketchManager.DisplayWhenAdded = True
    If Not Part.SketchManager.ActiveSketch Is Nothing Then Part.SketchManager.InsertSketch True
    Set Sk = Nothing
End Sub

Sub Fail(t As String)
    Err.Raise vbObjectError + 513, , t
End Sub

Sub AddGlobal(nm As String, expr As String)
    On Error GoTo Refused
    If Part.GetEquationMgr.Add2(-1, """" & nm & """ = " & expr, True) >= 0 Then Exit Sub
Refused:
    Note "parameter " & nm & ": SOLIDWORKS refused " & expr
End Sub

' A sketch on the plane square to an axis (0 X, 1 Y, 2 Z), off it by offset mm.
Sub BeginSketch(nm As String, axis As Integer, offset As Double)
    If axis < 0 Then Fail "its plane is not square to an axis"
    Dim base As Object, plane As Object
    Set base = Planes(Array(2, 1, 0)(axis))
    If base Is Nothing Then Fail "the default planes were not found"
    Part.ClearSelection2 True
    base.Select2 False, 0
    If Abs(offset) > 0.000000001 Then
        ' swRefPlaneReferenceConstraint_Distance (8), flipped (256) for the far side.
        Set plane = Part.FeatureManager.InsertRefPlane(IIf(offset < 0, 8 Or 256, 8), Abs(offset) * MM, 0, 0, 0, 0)
        If plane Is Nothing Then Fail "the plane could not be made"
        Part.ClearSelection2 True
        plane.Select2 False, 0
    End If
    Part.SketchManager.InsertSketch True
    Set Sk = Part.SketchManager.ActiveSketch
    If Sk Is Nothing Then Fail "the sketch could not be opened"
    Part.SketchManager.AddToDB = True
    Part.SketchManager.DisplayWhenAdded = False
    Set Segs = New Collection
    Set Guides(0) = Nothing: Set Guides(1) = Nothing
End Sub

' A point of the part's frame (mm) on the open sketch, metres.
Function At(x As Double, y As Double, z As Double) As Variant
    Dim d(2) As Double, p As Object
    d(0) = x * MM: d(1) = y * MM: d(2) = z * MM
    Set p = MathU.CreatePoint(d)
    Set p = p.MultiplyTransform(Sk.ModelToSketchTransform)
    At = p.ArrayData
End Function

Sub Ln(x1 As Double, y1 As Double, z1 As Double, x2 As Double, y2 As Double, z2 As Double)
    Dim a As Variant, b As Variant
    a = At(x1, y1, z1): b = At(x2, y2, z2)
    Drawn Part.SketchManager.CreateLine(a(0), a(1), 0, b(0), b(1), 0), "a line could not be drawn"
End Sub

Sub Ci(x As Double, y As Double, z As Double, r As Double)
    Dim c As Variant
    c = At(x, y, z)
    Drawn Part.SketchManager.CreateCircleByRadius(c(0), c(1), 0, r * MM), "a circle could not be drawn"
End Sub

' An arc from a to b through m.
Sub Ar(ax As Double, ay As Double, az As Double, bx As Double, by As Double, bz As Double, mx As Double, my As Double, mz As Double)
    Dim a As Variant, b As Variant, m As Variant
    a = At(ax, ay, az): b = At(bx, by, bz): m = At(mx, my, mz)
    Drawn Part.SketchManager.Create3PointArc(a(0), a(1), 0, b(0), b(1), 0, m(0), m(1), 0), "an arc could not be drawn"
End Sub

Sub Drawn(seg As Object, why As String)
    If seg Is Nothing Then Fail why
    Segs.Add seg
End Sub

' ---- A sketch's relations and sizes. Whatever of them is refused is noted, and the pieces are fixed where they lie.

' Its pieces are drawn: whether its level is the part's (1), a quarter turn off it (-1) or neither (0).
Sub Relate(ux As Double, uy As Double, uz As Double)
    Dim o As Variant, u As Variant
    o = At(0, 0, 0): u = At(ux, uy, uz)
    Level = 0
    If Abs(Abs(u(0) - o(0)) - MM) < 0.000000001 Then Level = 1
    If Abs(Abs(u(1) - o(1)) - MM) < 0.000000001 Then Level = -1
End Sub

' A construction line: one of the sketch's own, or the axis u or v of its sheet.
Sub Guide(x1 As Double, y1 As Double, z1 As Double, x2 As Double, y2 As Double, z2 As Double, which As String)
    Dim a As Variant, b As Variant, seg As Object
    a = At(x1, y1, z1): b = At(x2, y2, z2)
    Set seg = Part.SketchManager.CreateCenterLine(a(0), a(1), 0, b(0), b(1), 0)
    If seg Is Nothing Then Fail "a construction line could not be drawn"
    If which = "" Then
        Segs.Add seg
    Else
        Set Guides(IIf(which = "u", 0, 1)) = seg
        Part.ClearSelection2 True
        seg.Select4 False, Nothing
        Part.SketchAddConstraints "sgFIXED"
    End If
End Sub

Sub Pt(x As Double, y As Double, z As Double)
    Dim p As Variant
    p = At(x, y, z)
    Drawn Part.SketchManager.CreatePoint(p(0), p(1), 0), "a point could not be drawn"
End Sub

' The piece drawn last: construction.
Sub AsGuide()
    Segs(Segs.Count).ConstructionGeometry = True
End Sub

' What "3:a" names picked: a piece ("3:"), its end a or b, its centre c; "-1:u" and "-1:v" the sheet's axes, "-1:o" its zero.
Function PickRef(ref As String) As Boolean
    Dim k As Integer, i As Long, w As String, x As Object
    If ref = "" Then PickRef = True: Exit Function
    k = InStr(ref, ":")
    i = CLng(Left(ref, k - 1)): w = Mid(ref, k + 1)
    If i = -1 And w = "o" Then
        PickRef = Part.Extension.SelectByID2("Point1@Origin", "EXTSKETCHPOINT", 0, 0, 0, True, 0, Nothing, 0)
        Exit Function
    End If
    If i = -1 Then
        Set x = Guides(IIf(w = "u", 0, 1))
    Else
        Set x = Segs(i + 1)
        If w = "a" Then
            Set x = x.GetStartPoint2
        ElseIf w = "b" Then
            Set x = x.GetEndPoint2
        ElseIf w = "c" Then
            If TypeName(x) <> "ISketchPoint" And TypeName(x) <> "SketchPoint" Then Set x = x.GetCenterPoint2
        End If
    End If
    PickRef = x.Select4(True, Nothing)
End Function

Sub Tie(kind As String, a As String, b As String, c As String, value As Double, expr As String, what As String)
    On Error GoTo Refused
    Dim rel As String, dd As Object, d As Object, ask As Boolean
    Part.SketchManager.AddToDB = False
    Part.ClearSelection2 True
    If Not (PickRef(a) And PickRef(b) And PickRef(c)) Then GoTo Refused
    Select Case kind
        Case "coincident", "on": rel = "sgCOINCIDENT"
        Case "middle": rel = "sgATMIDDLE"
        Case "horizontal": rel = IIf(Level = 1, "sgHORIZONTAL2D", IIf(Level = -1, "sgVERTICAL2D", ""))
        Case "vertical": rel = IIf(Level = 1, "sgVERTICAL2D", IIf(Level = -1, "sgHORIZONTAL2D", ""))
        Case "parallel": rel = "sgPARALLEL"
        Case "perpendicular": rel = "sgPERPENDICULAR"
        Case "tangent": rel = "sgTANGENT"
        Case "concentric": rel = "sgCONCENTRIC"
        Case "equal": rel = "sgSAMELENGTH"
        Case "collinear": rel = "sgCOLINEAR"
        Case "symmetric": rel = "sgSYMMETRIC"
        Case Else
            If Sk.GetConstrainedStatus = 3 And expr = "" Then Exit Sub ' swFullyConstrained: said already.
            ' No box asking for the value of each (swInputDimValOnCreate).
            ask = swApp.GetUserPreferenceToggle(10)
            swApp.SetUserPreferenceToggle 10, False
            If (kind = "distanceU" And Level = 1) Or (kind = "distanceV" And Level = -1) Then
                Set dd = Part.AddHorizontalDimension2(0, 0, 0)
            ElseIf kind = "distanceU" Or kind = "distanceV" Then
                If Level <> 0 Then Set dd = Part.AddVerticalDimension2(0, 0, 0)
            ElseIf kind = "radius" Then
                Set dd = Part.AddRadialDimension2(0, 0, 0)
            ElseIf kind = "diameter" Then
                Set dd = Part.AddDiameterDimension2(0, 0, 0)
            Else
                Set dd = Part.AddDimension2(0, 0, 0)
            End If
            swApp.SetUserPreferenceToggle 10, ask
            If dd Is Nothing Then GoTo Refused
            Set d = dd.GetDimension2(0)
            d.SetSystemValue3 value * MM, 1, Nothing
            If expr <> "" Then Part.GetEquationMgr.Add2 -1, """" & d.GetNameForSelection & """ = " & expr, True
            Exit Sub
    End Select
    If rel = "" Then GoTo Refused
    Part.SketchAddConstraints rel
    Exit Sub
Refused:
    If ask Then swApp.SetUserPreferenceToggle 10, True
    Note what & " refused in its sketch, its pieces held where they lie"
End Sub

' What the relations and sizes leave free: fixed where it is.
Sub HoldRest()
    On Error Resume Next
    Dim i As Long
    Part.SketchManager.AddToDB = False
    For i = 1 To Segs.Count
        If Sk.GetConstrainedStatus = 3 Then Exit For
        Part.ClearSelection2 True
        Segs(i).Select4 False, Nothing
        Part.SketchAddConstraints "sgFIXED"
    Next
    Part.ClearSelection2 True
End Sub

' A revolve's axis, as the sketch's one centreline.
Sub Axis(x1 As Double, y1 As Double, z1 As Double, x2 As Double, y2 As Double, z2 As Double)
    Dim a As Variant, b As Variant
    a = At(x1, y1, z1): b = At(x2, y2, z2)
    If Part.SketchManager.CreateCenterLine(a(0), a(1), 0, b(0), b(1), 0) Is Nothing Then Fail "the axis could not be drawn"
End Sub

Sub EndSketch(nm As String)
    Part.SketchManager.AddToDB = False
    Part.SketchManager.DisplayWhenAdded = True
    Part.SketchManager.InsertSketch True
    Set Sk = Nothing
    Part.FeatureByPositionReverse(0).Name = nm
End Sub

Sub SelectSketch(nm As String)
    Part.ClearSelection2 True
    If Not Part.Extension.SelectByID2(nm, "SKETCH", 0, 0, 0, False, 0, Nothing, 0) Then Fail "its sketch " & nm & " is not there"
End Sub

' The body a feature made, named, for the steps after it.
Sub Keep(f As Object, nm As String, key As String)
    Dim faces As Variant, b As Object
    faces = f.GetFaces
    If IsEmpty(faces) Then Exit Sub
    Set b = faces(0).GetBody
    If b Is Nothing Then Exit Sub
    b.Name = nm
    If Bodies.Exists(key) Then Bodies.Remove key
    Bodies.Add key, nm
End Sub

Function BodyNamed(key As String) As Object
    If Not Bodies.Exists(key) Then Fail "its body is not there"
    Dim all As Variant, i As Integer
    all = Part.GetBodies2(0, False)
    For i = 0 To UBound(all)
        If all(i).Name = Bodies(key) Then
            Set BodyNamed = all(i)
            Exit Function
        End If
    Next
    Fail "its body is not there"
End Function

' An extrusion of a sketch along its normal, from..upto mm off its plane (or total, both ways); op new, join or cut.
Sub Extrude(nm As String, sketch As String, op As String, symmetric As Boolean, total As Double, from As Double, upto As Double, key As String)
    SelectSketch sketch
    Dim t1 As Long, d1 As Double, d2 As Double, t0 As Long, off As Double, back As Boolean, f As Object
    If symmetric Then
        t1 = 6: d1 = total * MM ' swEndCondMidPlane
    Else
        t1 = 0: d1 = (upto - from) * MM ' swEndCondBlind
        If from < -0.000000001 And upto > -0.000000001 Then
            ' Both ways from its sketch.
            d1 = upto * MM: d2 = -from * MM
            If d1 < 0.000000000001 Then ' Against the normal alone.
                d1 = d2: d2 = 0: back = True
            End If
        ElseIf Abs(from) > 0.000000001 Then
            t0 = 3: off = Abs(from) * MM ' swStartOffset
        End If
    End If
    If d1 <= 0 Then Fail "its depth is not above 0"
    If op = "cut" Then
        ' A cut runs against the sketch's normal unless it is turned round, a boss along it.
        Set f = Part.FeatureManager.FeatureCut4(d2 = 0, False, Not back, t1, 0, d1, d2, False, False, False, False, 0, 0, False, False, False, False, False, True, True, False, False, False, t0, off, from < 0, False)
    Else
        Set f = Part.FeatureManager.FeatureExtrusion3(d2 = 0, False, back, t1, 0, d1, d2, False, False, False, False, 0, 0, False, False, False, False, op = "join", True, True, t0, off, from < 0)
    End If
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If op = "new" Then Keep f, nm, key
End Sub

' An extrusion of a sketch up to a body (swEndCondUpToBody, 7), starting startAt mm off its plane along its normal: one from
' a body is the same turned round, from its typed end back to the body. way: 1 along the normal, -1 against it, 0 to read
' it off the body's box from where it starts (px, py, pz along nx, ny, nz), and ways where the body lies both sides.
Sub ExtrudeTo(nm As String, sketch As String, op As String, body As String, startAt As Double, way As Double, ways As Double, px As Double, py As Double, pz As Double, nx As Double, ny As Double, nz As Double, key As String)
    Dim reach As Object, sel As Object, f As Object, t0 As Long, back As Boolean, w As Double
    Set reach = BodyNamed(body)
    w = way
    If w = 0 Then w = Lies(reach, px, py, pz, nx, ny, nz)
    If w = 0 Then w = ways
    back = w < 0
    SelectSketch sketch
    ' The body the end condition reaches to, marked 1 as its reference.
    Set sel = Part.SelectionManager.CreateSelectData
    sel.Mark = 1
    If Not reach.Select2(True, sel) Then Fail "the body it reaches to could not be picked"
    If Abs(startAt) > 0.000000001 Then t0 = 3 ' swStartOffset
    If op = "cut" Then
        Set f = Part.FeatureManager.FeatureCut4(True, False, Not back, 7, 0, 0, 0, False, False, False, False, 0, 0, False, False, False, False, False, True, True, False, False, False, t0, Abs(startAt) * MM, startAt < 0, False)
    Else
        Set f = Part.FeatureManager.FeatureExtrusion3(True, False, back, 7, 0, 0, 0, False, False, False, False, 0, 0, False, False, False, False, op = "join", True, True, t0, Abs(startAt) * MM, startAt < 0)
    End If
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If op = "new" Then Keep f, nm, key
End Sub

' The way a body lies from a point (mm) along a direction, read off its box: 1 along it, -1 against it, 0 both ways.
Function Lies(b As Object, px As Double, py As Double, pz As Double, nx As Double, ny As Double, nz As Double) As Double
    Dim bx As Variant, i As Integer, t As Double, lo As Double, hi As Double
    bx = b.GetBodyBox
    lo = 1E+30: hi = -1E+30
    For i = 0 To 7
        t = (bx(IIf(i And 1, 3, 0)) / MM - px) * nx + (bx(IIf(i And 2, 4, 1)) / MM - py) * ny + (bx(IIf(i And 4, 5, 2)) / MM - pz) * nz
        If t < lo Then lo = t
        If t > hi Then hi = t
    Next
    If hi <= 0.000001 Then
        Lies = -1
    ElseIf lo >= -0.000001 Then
        Lies = 1
    End If
End Function

Sub Revolve(nm As String, sketch As String, op As String, angleDeg As Double, key As String)
    SelectSketch sketch
    Dim f As Object
    Set f = Part.FeatureManager.FeatureRevolve2(True, True, False, op = "cut", False, False, 0, 0, angleDeg * 3.14159265358979 / 180, 0, False, False, 0, 0, 0, 0, 0, op = "join", True, True)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If op = "new" Then Keep f, nm, key
End Sub

' Bodies combined: the first kept, the tools taken into it (swBodyOperationType: add 15903, cut 15902, common 15901).
Sub Combine(nm As String, op As String, body As String, tools As String, keepTools As Boolean)
    Dim target As Object, parts() As String, list() As Object, i As Integer, f As Object
    parts = Split(tools, "|")
    ' Tools kept: copies of them are taken into it.
    If keepTools Then
        For i = 0 To UBound(parts)
            CopyBody nm & " tool " & (i + 1), parts(i), parts(i) & " copy"
            parts(i) = parts(i) & " copy"
        Next
    End If
    ' A cut has a main body; a join and what is common have all theirs in the list.
    If op = "cut" Then
        Set target = BodyNamed(body)
        ReDim list(UBound(parts))
        For i = 0 To UBound(parts)
            Set list(i) = BodyNamed(parts(i))
        Next
    Else
        ReDim list(UBound(parts) + 1)
        Set list(0) = BodyNamed(body)
        For i = 0 To UBound(parts)
            Set list(i + 1) = BodyNamed(parts(i))
        Next
    End If
    Set f = Part.FeatureManager.InsertCombineFeature(IIf(op = "join", 15903, IIf(op = "cut", 15902, 15901)), target, list)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    ' The body it left, whatever SOLIDWORKS called it.
    Keep f, Bodies(body), body
    For i = 0 To UBound(parts)
        If Bodies.Exists(parts(i)) Then Bodies.Remove parts(i)
    Next
End Sub

' A plane square to an axis (0 X, 1 Y, 2 Z), off it by offset mm.
Function PlaneAt(axis As Integer, offset As Double) As Object
    If axis < 0 Then Fail "its plane is not square to an axis"
    Dim base As Object
    Set base = Planes(Array(2, 1, 0)(axis))
    If base Is Nothing Then Fail "the default planes were not found"
    Set PlaneAt = base
    If Abs(offset) <= 0.000000001 Then Exit Function
    Part.ClearSelection2 True
    base.Select2 False, 0
    Set PlaneAt = Part.FeatureManager.InsertRefPlane(IIf(offset < 0, 8 Or 256, 8), Abs(offset) * MM, 0, 0, 0, 0)
    If PlaneAt Is Nothing Then Fail "the plane could not be made"
End Function

' A body mirrored about a plane: with its mirror image one body, or where key is given a body of its own.
Sub MirrorBody(nm As String, axis As Integer, offset As Double, body As String, key As String)
    Dim plane As Object, b As Object, sel As Object, f As Object
    Set plane = PlaneAt(axis, offset)
    Set b = BodyNamed(body)
    Part.ClearSelection2 True
    plane.Select2 False, 2
    Set sel = Part.SelectionManager.CreateSelectData
    sel.Mark = 256
    If Not b.Select2(True, sel) Then Fail "its body could not be picked"
    Set f = Part.FeatureManager.InsertMirrorFeature2(True, False, Len(key) = 0, False, 0)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If Len(key) = 0 Then Keep f, Bodies(body), body Else Keep f, nm, key
End Sub

' A spline through points of the part's frame (mm) in the open sketch.
Sub Spl(points As String)
    Dim pts() As String, xyz() As String, i As Integer, a As Variant, d() As Double
    pts = Split(points, "|")
    ReDim d(3 * UBound(pts) + 2)
    For i = 0 To UBound(pts)
        xyz = Split(pts(i), " ")
        a = At(Val(xyz(0)), Val(xyz(1)), Val(xyz(2)))
        d(3 * i) = a(0): d(3 * i + 1) = a(1): d(3 * i + 2) = 0
    Next
    If Part.SketchManager.CreateSpline2(d, True) Is Nothing Then Fail "a spline could not be drawn"
End Sub

' A piece of a gear's outline in the open sketch, drawn at each of n teeth: its points (mm) from the gear's middle o, along u and v.
Sub Around(n As Integer, ox As Double, oy As Double, oz As Double, ux As Double, uy As Double, uz As Double, vx As Double, vy As Double, vz As Double, kind As String, points As String)
    Dim pts() As String, xy() As String, i As Integer, k As Integer, t As Double, x As Double, y As Double, p() As Double, a As Variant
    pts = Split(points, "|")
    For k = 0 To n - 1
        t = 8 * Atn(1) * k / n
        ReDim p(3 * UBound(pts) + 2)
        For i = 0 To UBound(pts)
            xy = Split(pts(i), " ")
            x = Cos(t) * Val(xy(0)) - Sin(t) * Val(xy(1)): y = Sin(t) * Val(xy(0)) + Cos(t) * Val(xy(1))
            a = At(ox + x * ux + y * vx, oy + x * uy + y * vy, oz + x * uz + y * vz)
            p(3 * i) = a(0): p(3 * i + 1) = a(1): p(3 * i + 2) = 0
        Next
        If kind = "line" Then
            Drawn Part.SketchManager.CreateLine(p(0), p(1), 0, p(3), p(4), 0), "a line of the gear could not be drawn"
        ElseIf kind = "arc" Then
            Drawn Part.SketchManager.Create3PointArc(p(0), p(1), 0, p(6), p(7), 0, p(3), p(4), 0), "an arc of the gear could not be drawn"
        Else
            Drawn Part.SketchManager.CreateSpline2(p, True), "a flank of the gear could not be drawn"
        End If
    Next
End Sub

' A body cut by the surface lofted through the sections, what lies beyond it up the axis (away 1) or down it (-1) taken off.
Sub TrimBy(nm As String, body As String, section As String, n As Integer, axis As Integer, away As Integer)
    Dim i As Integer, t As Integer, sheets As Variant, sheet As Object, f As Object, er As Long, list(0) As Object
    Dim was As Variant, after As Variant, name0 As String, far As Integer
    Part.ClearSelection2 True
    For i = 1 To n
        If Not Part.Extension.SelectByID2(section & i, "SKETCH", 0, 0, 0, i > 1, 1, Nothing, 0) Then Fail "its section " & i & " is not there"
    Next
    Part.InsertLoftRefSurface2 False, True, False, 1, 0, 0
    sheets = Part.GetBodies2(1, False) ' swSheetBody
    If IsEmpty(sheets) Then Fail "its surface could not be made"
    Set sheet = sheets(UBound(sheets))
    was = BodyNamed(body).GetBodyBox
    name0 = Bodies(body)
    ' The end of the part that stays: its low end along the axis where the high one is cut off.
    far = axis + IIf(away > 0, 0, 3)
    For t = 0 To 1
        Set list(0) = BodyNamed(body)
        Part.ClearSelection2 True
        sheet.Select2 False, Nothing
        Set f = Part.FeatureManager.InsertCutSurface(t = 1, -1, True, False, list, er)
        If Not f Is Nothing Then
            Keep f, name0, body
            after = BodyNamed(body).GetBodyBox
            If Abs(after(far) - was(far)) < 0.00001 Then Exit For
            Part.EditUndo2 1
            Set f = Nothing
        End If
    Next
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    sheet.HideBody True
End Sub

' A copy of a body where it stands, under a key of its own.
Sub CopyBody(nm As String, body As String, key As String)
    Dim b As Object, f As Object, sel As Object
    Set b = BodyNamed(body)
    Part.ClearSelection2 True
    Set sel = Part.SelectionManager.CreateSelectData
    sel.Mark = 1
    If Not b.Select2(False, sel) Then Fail "its body could not be picked"
    Set f = Part.FeatureManager.InsertMoveCopyBody2(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, True, 1)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    Keep f, nm, key
End Sub

' The face of a body lying at a point (mm), within 0.1 mm.
Function FaceAt(b As Object, x As Double, y As Double, z As Double) As Object
    Dim faces As Variant, j As Integer, c As Variant, d As Double, bestD As Double
    faces = b.GetFaces
    bestD = 1E+30
    For j = 0 To UBound(faces)
        c = faces(j).GetClosestPointOn(x * MM, y * MM, z * MM)
        d = Sqr((c(0) - x * MM) ^ 2 + (c(1) - y * MM) ^ 2 + (c(2) - z * MM) ^ 2)
        If d < bestD Then bestD = d: Set FaceAt = faces(j)
    Next
    If bestD > 0.0001 Then Fail "no face of the part where it was"
End Function

' A body's faces at the points (mm) leaned about the plane square to an axis at offset mm: in going up the axis by deg, out
' where it is below 0. Which way SOLIDWORKS leans them is read off the first, and turned round where it is the other.
Sub Lean(nm As String, axis As Integer, offset As Double, deg As Double, body As String, points As String)
    Dim pts() As String, xyz() As String, i As Integer, t As Integer, flip As Boolean, b As Object, f As Object, sel As Object
    Dim plane As Object, n As Variant, v As Variant, was As String, face As Object
    Set plane = PlaneAt(axis, offset)
    pts = Split(points, "|")
    For t = 1 To 2
        Set b = BodyNamed(body)
        Part.ClearSelection2 True
        plane.Select2 False, 1
        Set sel = Part.SelectionManager.CreateSelectData
        sel.Mark = 2
        For i = 0 To UBound(pts)
            xyz = Split(pts(i), " ")
            FaceAt(b, Val(xyz(0)), Val(xyz(1)), Val(xyz(2))).Select4 True, sel
        Next
        Set f = Part.FeatureManager.InsertMultiFaceDraft(Abs(deg) * 3.14159265358979 / 180, flip, False, 1, False, False)
        If f Is Nothing Then Fail "SOLIDWORKS did not make it"
        If t = 2 Then Exit For
        n = Empty
        For Each face In f.GetFaces
            If face.GetSurface.IsPlane Then
                v = face.Normal
                If Abs(v(axis)) > 0.000001 And Abs(v(axis)) < 0.5 Then n = v(axis): Exit For
            End If
        Next
        If IsEmpty(n) Then Exit For
        If (n > 0) = (deg > 0) Then Exit For
        Part.EditUndo2 1
        flip = Not flip
    Next
    f.Name = nm
    was = Bodies(body)
    Keep f, was, body
End Sub

' A body hollowed to a wall (mm), open at its faces lying at the points (mm).
Sub HollowOut(nm As String, wall As Double, body As String, points As String)
    Dim b As Object, pts() As String, xyz() As String, i As Integer, sel As Object, f As Object, was As String
    Set b = BodyNamed(body)
    pts = Split(points, "|")
    Part.ClearSelection2 True
    Set sel = Part.SelectionManager.CreateSelectData
    sel.Mark = 1
    For i = 0 To UBound(pts)
        xyz = Split(pts(i), " ")
        If Not FaceAt(b, Val(xyz(0)), Val(xyz(1)), Val(xyz(2))).Select4(i > 0, sel) Then Fail "the face it opens could not be picked"
    Next
    Part.InsertFeatureShell wall * MM, False
    Set f = Part.FeatureByPositionReverse(0)
    If f.GetTypeName2 <> "Shell" Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    ' The body is the same one, whatever it is called after.
    was = Bodies(body)
    Keep f, was, body
End Sub

' The edges of the part nearest each point (mm), within 0.1 mm, selected for a fillet or chamfer.
Sub PickEdges(points As String)
    Part.ClearSelection2 True
    Dim pts() As String, xyz() As String, i As Integer, j As Integer, b As Integer, n As Integer
    Dim all As Variant, edges As Variant, best As Object, bestD As Double, c As Variant, d As Double, p(2) As Double
    Dim sel As Object
    Set sel = Part.SelectionManager.CreateSelectData
    all = Part.GetBodies2(0, False)
    pts = Split(points, "|")
    For i = 0 To UBound(pts)
        xyz = Split(pts(i), " ")
        For j = 0 To 2
            p(j) = Val(xyz(j)) * MM
        Next
        Set best = Nothing: bestD = 1E+30
        For b = 0 To UBound(all)
            edges = all(b).GetEdges
            If Not IsEmpty(edges) Then
                For j = 0 To UBound(edges)
                    c = edges(j).GetClosestPointOn(p(0), p(1), p(2))
                    d = Sqr((c(0) - p(0)) ^ 2 + (c(1) - p(1)) ^ 2 + (c(2) - p(2)) ^ 2)
                    If d < bestD Then bestD = d: Set best = edges(j)
                Next
            End If
        Next
        If Not best Is Nothing Then
            If bestD <= 0.0001 Then
                If best.Select4(True, sel) Then n = n + 1
            End If
        End If
    Next
    If n = 0 Then Fail "no edge of the part where it was"
End Sub

Sub RoundEdges(nm As String, r As Double, points As String)
    PickEdges points
    Dim f As Object, radii As Variant, dist2 As Variant, rho As Variant, setBack As Variant, pts As Variant, ptDist2 As Variant, ptRho As Variant
    ' A constant radius, tangent edges taken with them (195), as SOLIDWORKS records a fillet.
    Set f = Part.FeatureManager.FeatureFillet3(195, r * MM, 0, 0, 0, 0, 0, radii, dist2, rho, setBack, pts, ptDist2, ptRho)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
End Sub

Sub BevelEdges(nm As String, d As Double, points As String)
    PickEdges points
    Dim f As Object
    ' This distance at 45° (swChamferAngleDistance), tangent edges taken with it, as SOLIDWORKS records a chamfer.
    Set f = Part.FeatureManager.InsertFeatureChamfer(4, 1, d * MM, 3.14159265358979 / 4, 0, 0, 0, 0)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
End Sub

Sub Finish(nm As String)
    Part.ClearSelection2 True
    Part.ForceRebuild3 False
    Part.ViewZoomtofit2
    Dim said As String
    said = nm & ": built from its feature tree."
    If Len(Missed) > 0 Then said = said & vbLf & vbLf & "Not rebuilt here (the STEP has them):" & Missed
    MsgBox said
End Sub
`

/**
 * The scripts for a part, from its tree as read off the engine: { freecad, fusion, solidworks, missed, steps, brought }.
 * brought: what FreeCAD and Fusion have as a body, said where it is one of them alone, and solidworksMissed what the SOLIDWORKS macro leaves out with it.
 */
export function cadScripts(name, tree, { asScanned = false } = {}) {
  const plan = scriptPlan(tree)
  const fc = wholePlan(tree, 'freecad')
  const fu = wholePlan(tree, 'fusion')
  const missed = [...new Set([...fc.missed, ...freecadMissed(fc.steps), ...fu.missed])]
  const [inFc, inFu] = [broughtWords(fc.steps), broughtWords(fu.steps)]
  const brought = [...inFc.map((w) => (inFu.includes(w) ? w : `${w} (FreeCAD alone)`)), ...inFu.filter((w) => !inFc.includes(w)).map((w) => `${w} (Fusion alone)`)]
  return { freecad: freecadMacro({ name, asScanned, ...fc }), fusion: fusionScript({ name, asScanned, ...fu }), solidworks: solidworksMacro({ name, asScanned, ...plan }), missed, steps: fc.steps.filter((s) => s.kind !== 'body').length, brought, solidworksMissed: [...plan.missed, ...gearsAsSketches(plan.steps).missed] }
}
