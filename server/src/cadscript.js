// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's feature tree as a script a CAD program runs to build the part
// again, editable there: a FreeCAD macro (<part>_freecad.FCMacro) and a
// Fusion script (<part>_fusion.py). A STEP carries the solid alone; these
// carry its history — the sketches, the extrusions and revolves made from
// them, the booleans, rounds, chamfers and holes, and the parameters that
// drive their numbers.
//
// What a script cannot build (a thread, a draft, a sweep, surfaces …) is
// named at its top and when it runs; the STEP beside it holds the part whole.
// A pattern of a body extruded from a sketch (details.js's hole patterns) is
// drawn as its copies in that sketch: the same part, its count a number there.
//
// Read from Banana Scan once the part is finished (pipeline.js finishPart):
// each feature as reverse.feature.list stores it (detail full), the
// parameters, and the measured elements a hole's or revolve's axis names.

import { wholeAnswer } from './spilled.js'

/** The feature kinds the scripts rebuild. */
export const SCRIPTED = new Set(['sketch', 'extrude', 'revolve', 'boolean', 'fillet', 'chamfer', 'hole', 'pattern'])

/** What the scripts are built from, read off the engine: { features, parameters, elements }. */
export async function readTree(call) {
  // A long tree is written to a file past the engine's answer limit (spilled.js).
  const features = wholeAnswer((await call('reverse_feature_list', { detail: 'full' })).json)?.features ?? []
  const parameters = (await call('reverse_parameter_list', {}).catch(() => null))?.json?.parameters ?? []
  const elements = (await call('session_state', {}).catch(() => null))?.json?.elements ?? []
  return { features, parameters, elements }
}

const num = (v) => (Number.isFinite(v) ? Number(v.toFixed(10)) : 0)
const py = (v) => JSON.stringify(v)
const vec = (p) => `[${p.map(num).join(', ')}]`
const add = (a, b) => a.map((v, i) => v + b[i])
const mul = (a, s) => a.map((v) => v * s)

/** A sketch piece's points in the part's frame. */
const world = (frame, [u, v]) => add(add(frame.origin, mul(frame.basisU, u)), mul(frame.basisV, v))

/** The sketch feature an extrude or revolve names: by id or by name. */
function sketchOf(features, ref) {
  return features.find((f) => f.kind === 'sketch' && (f.id === ref || f.name === ref)) ?? null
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

/** An extrude's or revolve's target body: the key, or null for a new body. */
function targetKey(f, bodyKey) {
  return f.op && f.op !== 'new' && f.target != null ? bodyKey(f.target) : null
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

/** p turned by t radians about the line through at along the unit dir (Rodrigues). */
const turnAbout = (p, at, dir, t) => {
  const v = sub3(p, at)
  const c = Math.cos(t)
  const s = Math.sin(t)
  return add(at, add(add(mul(v, c), mul(cross3(dir, v), s)), mul(dir, dot3(dir, v) * (1 - c))))
}

/**
 * A pattern's copies as moves of a point (the original left out): linear, along
 * its axis by its step and along its second by step2; circular, turned about
 * its axis — a full turn shared out among its count, an open span among one
 * fewer. axis, axis2: { at, dir }. Returns [{ move(p), turn (radians) }].
 */
export function patternMoves(f, axis, axis2) {
  const out = []
  const d = unit3(axis.dir)
  if (!d) return out
  const n = Math.max(1, Math.round(f.count))
  if (f.mode === 'circular') {
    const full = Math.abs(Math.abs(f.step) - 360) < 1e-6
    const pitch = ((f.step / (full ? n : n - 1)) * Math.PI) / 180
    for (let k = 1; k < n; k++) out.push({ move: (p) => turnAbout(p, axis.at, d, k * pitch), turn: k * pitch, about: d })
    return out
  }
  const d2 = axis2 ? unit3(axis2.dir) : null
  const n2 = d2 ? Math.max(1, Math.round(f.count2 ?? 1)) : 1
  for (let j = 0; j < n2; j++) {
    for (let i = 0; i < n; i++) {
      if (!i && !j) continue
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
  const src = features.find((x) => x.id === f.body || x.name === f.body)
  if (src?.kind !== 'extrude') return 'its body is not extruded from a sketch'
  const sk = sketchOf(features, src.sketchId)
  const step = steps.find((s) => s.kind === 'sketch' && s.name === sk?.name)
  if (!step) return 'its sketch is not drawn'
  const axisOf = (a) => (a?.kind === 'element' ? elementAxis(elements, a) : a?.kind === 'world' ? { at: [0, 0, 0], dir: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[a.axis] } : null)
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

/** The kinds left out, with how many of each: "a thread, 2 drafts". */
export function leftOutWords(features) {
  const n = new Map()
  for (const f of features) if (!SCRIPTED.has(f.kind)) n.set(f.kind, (n.get(f.kind) ?? 0) + 1)
  return [...n].map(([k, c]) => `${c} ${k}${c === 1 ? '' : 's'}`).join(', ')
}

/**
 * The steps both scripts take, in the tree's order: sketches with their pieces
 * in the part's frame, extrudes and revolves of them, booleans, rounds,
 * chamfers and holes; each step what it needs and no more.
 */
export function scriptPlan({ features = [], parameters = [], elements = [] }) {
  const steps = []
  const missed = []
  const bodyKey = bodyKeys(features)
  const used = loopsUsed(features)
  for (const f of features) {
    if (f.suppressed) continue
    if (f.kind === 'sketch') {
      if (!f.frame?.basisU) {
        missed.push(`${f.name}: its plane is not given`)
        continue
      }
      const pieces = []
      const keep = used.get(f.id)
      for (const e of f.sketch?.entities ?? []) {
        if (e.construction) continue
        // Only the loops the part is made of: a fitted piece that closes no loop would leave the profile open.
        if (keep && !keep.has(e.id)) continue
        if (e.kind === 'line') pieces.push({ kind: 'line', a: world(f.frame, e.a), b: world(f.frame, e.b), uv: [e.a, e.b] })
        else if (e.kind === 'circle') pieces.push({ kind: 'circle', c: world(f.frame, e.c), r: e.r, uv: [e.c] })
        else if (e.kind === 'arc') {
          const at = (t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
          const a0 = e.start
          const a1 = e.start + e.sweep
          pieces.push({ kind: 'arc', c: world(f.frame, e.c), r: e.r, start: Math.min(a0, a1), end: Math.max(a0, a1), a: world(f.frame, at(a0)), m: world(f.frame, at((a0 + a1) / 2)), b: world(f.frame, at(a1)), uv: [e.c] })
        } else missed.push(`${f.name}: a ${e.kind} piece`)
      }
      steps.push({ kind: 'sketch', name: f.name, id: f.id, frame: f.frame, pieces })
    } else if (f.kind === 'extrude') {
      const sk = sketchOf(features, f.sketchId)
      const x = f.extent ?? {}
      if (!sk || !['distance', 'symmetric'].includes(x.kind)) {
        missed.push(`${f.name}: ${sk ? `an extent ${x.kind ?? 'not given'}` : 'from a face, not a sketch'}`)
        continue
      }
      const e = exprsOf(f)
      steps.push({ kind: 'extrude', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), symmetric: x.kind === 'symmetric', total: x.total, from: x.from, to: x.to, exprs: { total: e['extent.total'], from: e['extent.from'], to: e['extent.to'] } })
    } else if (f.kind === 'revolve') {
      const sk = sketchOf(features, f.sketchId)
      const axis = f.axis?.kind === 'element' ? elementAxis(elements, f.axis) : null
      if (!sk || !axis) {
        missed.push(`${f.name}: ${sk ? 'its axis is not a measured line' : 'no sketch'}`)
        continue
      }
      steps.push({ kind: 'revolve', name: f.name, key: `b${f.id}`, sketch: sk.name, op: f.op ?? 'new', target: targetKey(f, bodyKey), at: axis.at, dir: axis.dir, angle: f.angleDeg ?? 360 })
    } else if (f.kind === 'boolean') {
      const tools = Array.isArray(f.tool) ? f.tool : [f.tool]
      steps.push({ kind: 'boolean', name: f.name, op: f.op, body: bodyKey(f.body), tools: tools.map(bodyKey) })
    } else if (f.kind === 'fillet' || f.kind === 'chamfer') {
      const { points, unread } = edgePoints(f)
      if (!points.length) {
        missed.push(`${f.name}: its edges are not given by place`)
        continue
      }
      if (unread) missed.push(`${f.name}: ${unread} of its edges are not given by place`)
      const size = f.kind === 'fillet' ? f.radius : f.distance
      if (!(size > 0)) {
        missed.push(`${f.name}: its size is read off the scan as it builds`)
        continue
      }
      steps.push({ kind: f.kind, name: f.name, body: bodyKey(f.body), points, size, expr: exprsOf(f)[f.kind === 'fillet' ? 'radius' : 'distance'] })
    } else if (f.kind === 'hole') {
      const r = f.radius
      const depth = f.depth ?? null
      if (!(r > 0)) {
        missed.push(`${f.name}: its size follows a face or element`)
        continue
      }
      if (f.axis?.kind === 'point' && Array.isArray(f.axis.at)) steps.push({ kind: 'hole', name: f.name, body: bodyKey(f.body), from: 'face', at: f.axis.at, r, depth })
      else {
        const axis = f.axis?.kind === 'element' ? elementAxis(elements, f.axis) : null
        if (!axis) {
          missed.push(`${f.name}: its axis is a face of the body`)
          continue
        }
        steps.push({ kind: 'hole', name: f.name, body: bodyKey(f.body), from: 'axis', at: axis.at, dir: axis.dir, r, depth })
      }
    } else if (f.kind === 'pattern') {
      const why = patternCopies(f, { features, steps, elements })
      if (why) missed.push(`${f.name}: a pattern — ${why}`)
    } else missed.push(`${f.name}: a ${f.kind}`)
  }
  return { steps, missed, parameters: parameters.map((p) => ({ name: p.name, expression: String(p.expression ?? p.value), value: p.value })) }
}

const IDENT = /^[A-Za-z_]\w*$/

/** A parameter expression for FreeCAD's spreadsheet: names as the sheet's aliases. */
const fcExpr = (e, names) => String(e).replace(/[A-Za-z_]\w*/g, (w) => (names.has(w) ? `Parameters.${w}` : w))

/** The FreeCAD macro: Part workbench objects, each parametric, the parameters in a spreadsheet. */
export function freecadMacro({ name, steps, missed, parameters }) {
  const names = new Set(parameters.map((p) => p.name).filter((n) => IDENT.test(n)))
  const L = []
  L.push('# -*- coding: utf-8 -*-')
  L.push(`# ${name}: the part's feature tree, written by Scan2CAD Local for FreeCAD 1.0 or later.`)
  L.push('# Run it (Macro > Macros... > Execute): a new document is made with the sketches, extrusions, revolves,')
  L.push('# booleans, rounds, chamfers and holes as Part workbench objects you can edit, and the parameters in the')
  L.push('# "Parameters" spreadsheet. The STEP beside this file holds the part whole.')
  if (missed.length) L.push(`# Not rebuilt here (the STEP has them): ${missed.join('; ')}.`)
  L.push('import FreeCAD as App')
  L.push('import Part')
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
  L.push('bodies = {}')
  L.push('sketches = {}')
  if (parameters.length) {
    L.push("sheet = doc.addObject('Spreadsheet::Sheet', 'Parameters')")
    parameters.forEach((p, i) => {
      L.push(`sheet.set('A${i + 1}', ${py(p.name)})`)
      const plain = Number.isFinite(Number(p.expression))
      L.push(`sheet.set('B${i + 1}', ${py(plain ? String(Number(p.expression)) : `=${fcExpr(p.expression, names).replace(/Parameters\./g, '')}`)})`)
      if (IDENT.test(p.name)) L.push(`sheet.setAlias('B${i + 1}', ${py(p.name)})`)
    })
  }
  const bind = (obj, prop, e) => (e && /^[\w\s.+\-*/()]+$/.test(e) ? [`${obj}.setExpression(${py(prop)}, ${py(fcExpr(e, names))})`] : [])
  steps.forEach((s, i) => {
    const v = `o${i}`
    L.push(`# ${s.name}`)
    L.push('try:')
    const B = []
    if (s.kind === 'sketch') {
      B.push(`${v} = doc.addObject('Sketcher::SketchObject', 'Sketch${i}')`, `${v}.Label = ${py(s.name)}`)
      B.push(`${v}.Placement = place(${vec(s.frame.origin)}, ${vec(s.frame.normal)}, ${vec(s.frame.basisU)}, ${vec(s.frame.basisV)})`)
      for (const p of s.pieces) {
        // A sketch's own coordinates: [u, v] on its plane.
        if (p.kind === 'line') B.push(`${v}.addGeometry(Part.LineSegment(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(${num(p.uv[1][0])}, ${num(p.uv[1][1])}, 0)), False)`)
        else if (p.kind === 'circle') B.push(`${v}.addGeometry(Part.Circle(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(0, 0, 1), ${num(p.r)}), False)`)
        else B.push(`${v}.addGeometry(Part.ArcOfCircle(Part.Circle(V(${num(p.uv[0][0])}, ${num(p.uv[0][1])}, 0), V(0, 0, 1), ${num(p.r)}), ${num(p.start)}, ${num(p.end)}), False)`)
      }
      B.push(`sketches[${py(s.name)}] = ${v}`)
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
        B.push(`tools = [bodies.pop(t) for t in ${py(s.tools)}]`)
        B.push(`tool = tools[0] if len(tools) == 1 else doc.addObject('Part::MultiFuse', 'Tools${i}')`)
        B.push(`if len(tools) > 1: tool.Shapes = tools`)
        B.push(`${v}.Base = bodies.pop(${py(s.body)})`, `${v}.Tool = tool`)
      } else B.push(`${v}.Shapes = [bodies.pop(${py(s.body)})] + [bodies.pop(t) for t in ${py(s.tools)}]`)
      B.push(`bodies[${py(s.body)}] = ${v}`)
    } else if (s.kind === 'fillet' || s.kind === 'chamfer') {
      B.push(`base = bodies[${py(s.body)}]`, `found = edges_near(base, ${py(s.points.map((p) => p.map(num)))})`)
      B.push(`if not found: raise RuntimeError('no edge of the part where it was')`)
      B.push(`${v} = doc.addObject(${py(s.kind === 'fillet' ? 'Part::Fillet' : 'Part::Chamfer')}, ${py(`${s.kind === 'fillet' ? 'Fillet' : 'Chamfer'}${i}`)})`, `${v}.Label = ${py(s.name)}`, `${v}.Base = base`)
      B.push(`${v}.Edges = [(k, ${num(s.size)}, ${num(s.size)}) for k in found]`, `base.Visibility = False`, `bodies[${py(s.body)}] = ${v}`)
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
    for (const l of B) L.push(`    ${l}`)
    L.push('except Exception as err:')
    L.push(`    missed.append(${py(s.name)} + ': ' + str(err))`)
  })
  L.push('doc.recompute()')
  L.push('if App.GuiUp:')
  L.push('    import FreeCADGui')
  L.push("    FreeCADGui.SendMsgToActiveView('ViewFit')")
  L.push(`print(${py(`${name}: built from its feature tree.`)})`)
  L.push("for m in missed: print('Not rebuilt: ' + m)")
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
export function fusionScript({ name, steps, missed, parameters }) {
  const L = []
  L.push(`# ${name}: the part's feature tree, written by Scan2CAD Local for Autodesk Fusion.`)
  L.push('# Run it from Utilities > Add-Ins > Scripts and Add-Ins (+, then this file\'s folder): a new design is made')
  L.push('# with the sketches, extrusions, revolves, booleans, rounds, chamfers and holes in its timeline, and the')
  L.push('# parameters as user parameters. The STEP beside this file holds the part whole.')
  if (missed.length) L.push(`# Not rebuilt here (the STEP has them): ${missed.join('; ')}.`)
  L.push('import adsk.core, adsk.fusion, traceback')
  L.push(`NAME = ${py(name)}`)
  L.push(`MISSED = ${py(missed)}`)
  L.push(`PARAMS = ${py(parameters.map((p) => [p.name, p.expression]))}`)
  L.push(`STEPS = ${JSON.stringify(steps.map(fusionStep))}`)
  L.push(FUSION_RUNNER)
  return `${L.join('\n')}\n`
}

/** A step as the Fusion runner reads it: lengths stay in mm, the runner turns them to Fusion's cm. */
function fusionStep(s) {
  if (s.kind === 'sketch') return { kind: 'sketch', name: s.name, origin: s.frame.origin, normal: s.frame.normal, pieces: s.pieces.map(({ uv: _uv, ...p }) => p) }
  return s
}

const FUSION_RUNNER = String.raw`
CM = 0.1  # Fusion's API works in cm.

def P(p):
    return adsk.core.Point3D.create(p[0] * CM, p[1] * CM, p[2] * CM)

def length_input(mm, expr=None):
    if expr:
        return adsk.core.ValueInput.createByString(expr if any(c.isalpha() for c in expr) else expr + ' mm')
    return adsk.core.ValueInput.createByReal(mm * CM)

def plane_for(root, origin, normal):
    # A sketch plane square to an axis, offset from the origin plane: Fusion's parametric designs take no other.
    axes = [(root.yZConstructionPlane, 0), (root.xZConstructionPlane, 1), (root.xYConstructionPlane, 2)]
    for base, k in axes:
        if abs(abs(normal[k]) - 1) < 1e-6:
            off = origin[k]
            if abs(off) < 1e-9:
                return base
            inp = root.constructionPlanes.createInput()
            inp.setByOffset(base, adsk.core.ValueInput.createByReal(off * CM))
            return root.constructionPlanes.add(inp)
    return None

def solid_profiles(sketch):
    # The profiles a solid is made of: those inside an even number of others (a ring, not its hole).
    profs = [sketch.profiles.item(i) for i in range(sketch.profiles.count)]
    def box(p):
        b = p.boundingBox
        return (b.minPoint.x, b.minPoint.y, b.maxPoint.x, b.maxPoint.y)
    boxes = [box(p) for p in profs]
    col = adsk.core.ObjectCollection.create()
    for i, b in enumerate(boxes):
        depth = 0
        for j, c in enumerate(boxes):
            if i != j and c[0] <= b[0] + 1e-6 and c[1] <= b[1] + 1e-6 and c[2] >= b[2] - 1e-6 and c[3] >= b[3] - 1e-6 and c != b:
                depth += 1
        if depth % 2 == 0:
            col.add(profs[i])
    return col

OPS = {
    'new': adsk.fusion.FeatureOperations.NewBodyFeatureOperation,
    'join': adsk.fusion.FeatureOperations.JoinFeatureOperation,
    'cut': adsk.fusion.FeatureOperations.CutFeatureOperation,
    'intersect': adsk.fusion.FeatureOperations.IntersectFeatureOperation,
}

def nearest(items, p, measure):
    best = None
    for x in items:
        d = measure.measureMinimumDistance(x, P(p)).value
        if best is None or d < best[0]:
            best = (d, x)
    return best

def run(context):
    app = adsk.core.Application.get()
    ui = app.userInterface
    try:
        app.documents.add(adsk.core.DocumentTypes.FusionDesignDocumentType)
        design = adsk.fusion.Design.cast(app.activeProduct)
        design.designType = adsk.fusion.DesignTypes.ParametricDesignType
        design.fusionUnitsManager.distanceDisplayUnits = adsk.fusion.DistanceUnits.MillimeterDistanceUnits
        root = design.rootComponent
        measure = app.measureManager
        missed = list(MISSED)
        for name, expr in PARAMS:
            try:
                design.userParameters.add(name, adsk.core.ValueInput.createByString(expr if any(c.isalpha() for c in expr) else expr + ' mm'), 'mm', '')
            except Exception as err:
                missed.append('parameter ' + name + ': ' + str(err))
        sketches = {}
        bodies = {}
        for s in STEPS:
            try:
                k = s['kind']
                if k == 'sketch':
                    plane = plane_for(root, s['origin'], s['normal'])
                    if plane is None:
                        raise RuntimeError('its plane is not square to an axis')
                    sk = root.sketches.add(plane)
                    sk.name = s['name']
                    sk.isComputeDeferred = True
                    to = lambda p: sk.modelToSketchSpace(P(p))
                    for q in s['pieces']:
                        if q['kind'] == 'line':
                            sk.sketchCurves.sketchLines.addByTwoPoints(to(q['a']), to(q['b']))
                        elif q['kind'] == 'circle':
                            sk.sketchCurves.sketchCircles.addByCenterRadius(to(q['c']), q['r'] * CM)
                        else:
                            sk.sketchCurves.sketchArcs.addByThreePoints(to(q['a']), to(q['m']), to(q['b']))
                    sk.isComputeDeferred = False
                    sketches[s['name']] = (sk, s['normal'])
                elif k in ('extrude', 'revolve'):
                    sk, n = sketches[s['sketch']]
                    profs = solid_profiles(sk)
                    op = OPS.get(s['op'], OPS['new'])
                    if k == 'extrude':
                        inp = root.features.extrudeFeatures.createInput(profs, op)
                        if s['symmetric']:
                            inp.setSymmetricExtent(length_input(s['total'], s['exprs'].get('total')), True)
                        else:
                            # The sketch's own normal may run against the frame's: the offsets turned round to match.
                            pn = sk.referencePlane.geometry.normal if hasattr(sk.referencePlane, 'geometry') else None
                            flip = pn is not None and (pn.x * n[0] + pn.y * n[1] + pn.z * n[2]) < 0
                            a, b = (-s['to'], -s['from']) if flip else (s['from'], s['to'])
                            if abs(a) > 1e-9:
                                inp.startExtent = adsk.fusion.OffsetStartDefinition.create(adsk.core.ValueInput.createByReal(a * CM))
                            inp.setDistanceExtent(False, adsk.core.ValueInput.createByReal((b - a) * CM))
                        if s.get('target') and op != OPS['new']:
                            inp.participantBodies = [bodies[s['target']]]
                        f = root.features.extrudeFeatures.add(inp)
                    else:
                        d = s['dir']
                        at = s['at']
                        line = sk.sketchCurves.sketchLines.addByTwoPoints(sk.modelToSketchSpace(P([at[i] - 50 * d[i] for i in range(3)])), sk.modelToSketchSpace(P([at[i] + 50 * d[i] for i in range(3)])))
                        line.isConstruction = True
                        inp = root.features.revolveFeatures.createInput(profs, line, op)
                        inp.setAngleExtent(False, adsk.core.ValueInput.createByString(str(s['angle']) + ' deg'))
                        f = root.features.revolveFeatures.add(inp)
                    if s['op'] == 'new' or not s.get('target'):
                        body = f.bodies.item(0)
                        body.name = s['name']
                        bodies[s['key']] = body
                    f.name = s['name']
                elif k == 'boolean':
                    tools = adsk.core.ObjectCollection.create()
                    for t in s['tools']:
                        tools.add(bodies.pop(t))
                    target = bodies.pop(s['body'])
                    inp = root.features.combineFeatures.createInput(target, tools)
                    inp.operation = {'join': adsk.fusion.FeatureOperations.JoinFeatureOperation, 'cut': adsk.fusion.FeatureOperations.CutFeatureOperation, 'intersect': adsk.fusion.FeatureOperations.IntersectFeatureOperation}[s['op']]
                    f = root.features.combineFeatures.add(inp)
                    f.name = s['name']
                    target.name = s['name']
                    bodies[s['body']] = target
                elif k in ('fillet', 'chamfer'):
                    body = bodies[s['body']]
                    edges = adsk.core.ObjectCollection.create()
                    for p in s['points']:
                        best = nearest([body.edges.item(i) for i in range(body.edges.count)], p, measure)
                        if best and best[0] <= 0.1 and not edges.contains(best[1]):
                            edges.add(best[1])
                    if edges.count == 0:
                        raise RuntimeError('no edge of the part where it was')
                    size = length_input(s['size'], s.get('expr'))
                    if k == 'fillet':
                        inp = root.features.filletFeatures.createInput()
                        inp.edgeSetInputs.addConstantRadiusEdgeSet(edges, size, True)
                        f = root.features.filletFeatures.add(inp)
                    else:
                        inp = root.features.chamferFeatures.createInput2()
                        inp.chamferEdgeSets.addEqualDistanceChamferEdgeSet(edges, size, True)
                        f = root.features.chamferFeatures.add(inp)
                    f.name = s['name']
                elif k == 'hole':
                    body = bodies[s['body']]
                    holes = root.features.holeFeatures
                    inp = holes.createSimpleInput(adsk.core.ValueInput.createByReal(2 * s['r'] * CM))
                    if s['from'] == 'face':
                        best = nearest([body.faces.item(i) for i in range(body.faces.count)], s['at'], measure)
                        inp.setPositionByPoint(best[1], P(s['at']))
                        if s['depth']:
                            inp.setDistanceExtent(adsk.core.ValueInput.createByReal(s['depth'] * CM))
                        else:
                            inp.setAllExtent(adsk.fusion.ExtentDirections.PositiveExtentDirection)
                        f = holes.add(inp)
                        f.name = s['name']
                    else:
                        raise RuntimeError('a hole along a measured axis: cut it with a cylinder from the STEP')
            except Exception as err:
                missed.append(s.get('name', '?') + ': ' + str(err))
        said = NAME + ': built from its feature tree.'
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
export function solidworksMacro({ name, steps, missed, parameters }) {
  const names = new Set(parameters.map((p) => p.name).filter((n) => IDENT.test(n)))
  // The axis a revolve turns about, drawn into its sketch as a centreline: SolidWorks takes a sketch's one centreline as the axis.
  const axisOf = new Map(steps.filter((s) => s.kind === 'revolve').map((s) => [s.sketch, s]))
  const L = []
  L.push(`' ${String(name).replace(/[\r\n]+/g, ' ')}: the part's feature tree, written by Scan2CAD Local for SOLIDWORKS.`)
  L.push("' In SOLIDWORKS: Tools > Macro > New, save the macro anywhere, then in the editor File > Import File... this")
  L.push("' file, and run main (F5). A new part is made with the sketches, extrusions, cuts, revolves, combines, fillets")
  L.push("' and chamfers in its FeatureManager tree, and the parameters as global variables. The STEP beside this file")
  L.push("' holds the part whole. Not yet run in SOLIDWORKS by Scan2CAD Local's own checks: what it refuses is listed when it ends.")
  if (missed.length) L.push(`' Not rebuilt here (the STEP has them): ${missed.join('; ').replace(/[\r\n]+/g, ' ')}.`)
  L.push('Option Explicit', ...SW_DECLS, '')
  const subs = []
  const main = ['Sub main()', '    If Not StartPart() Then Exit Sub']
  for (const m of missed) main.push(`    Note ${vbs(m)}`)
  for (const p of parameters) {
    if (!IDENT.test(p.name)) main.push(`    Note ${vbs(`parameter ${p.name}: not a name SOLIDWORKS takes`)}`)
    else main.push(`    AddGlobal ${vbs(p.name)}, ${vbs(swExpr(p.expression, names))}`)
  }
  steps.forEach((s, i) => {
    const lines = swLines(s, axisOf.get(s.name))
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

/** One step as the runner's statements, one a line. A sketch's pieces in the part's frame, mm. Null: not built here. */
function swLines(s, revolve) {
  if (s.kind === 'sketch') {
    const n = s.frame.normal.map(Number)
    const axis = n.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
    const out = [`BeginSketch ${vbs(s.name)}, ${axis}, ${axis >= 0 ? vb(s.frame.origin[axis]) : 0}`]
    for (const q of s.pieces) {
      if (q.kind === 'line') out.push(`Ln ${[...q.a, ...q.b].map(vb).join(', ')}`)
      else if (q.kind === 'circle') out.push(`Ci ${[...q.c, q.r].map(vb).join(', ')}`)
      else out.push(`Ar ${[...q.a, ...q.b, ...q.m].map(vb).join(', ')}`)
    }
    if (revolve) out.push(`Axis ${[...revolve.at.map((v, i) => v - 50 * revolve.dir[i]), ...revolve.at.map((v, i) => v + 50 * revolve.dir[i])].map(vb).join(', ')}`)
    out.push(`EndSketch ${vbs(s.name)}`)
    return out
  }
  if (s.kind === 'extrude') {
    if (!['new', 'join', 'cut'].includes(s.op)) return null
    return [`Extrude ${vbs(s.name)}, ${vbs(s.sketch)}, ${vbs(s.op)}, ${s.symmetric ? 'True' : 'False'}, ${vb(s.total ?? 0)}, ${vb(s.from ?? 0)}, ${vb(s.to ?? 0)}, ${vbs(s.key)}`]
  }
  if (s.kind === 'revolve') {
    if (!['new', 'join', 'cut'].includes(s.op)) return null
    return [`Revolve ${vbs(s.name)}, ${vbs(s.sketch)}, ${vbs(s.op)}, ${vb(s.angle)}, ${vbs(s.key)}`]
  }
  if (s.kind === 'boolean') {
    if (!['join', 'cut', 'intersect'].includes(s.op)) return null
    return [`Combine ${vbs(s.name)}, ${vbs(s.op)}, ${vbs(s.body)}, ${vbs(s.tools.join('|'))}`]
  }
  if (s.kind === 'fillet' || s.kind === 'chamfer') {
    return [`${s.kind === 'fillet' ? 'RoundEdges' : 'BevelEdges'} ${vbs(s.name)}, ${vb(s.size)}, ${vbs(s.points.map((p) => p.map(vb).join(' ')).join('|'))}`]
  }
  return null
}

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
    If Part.SketchManager.CreateLine(a(0), a(1), 0, b(0), b(1), 0) Is Nothing Then Fail "a line could not be drawn"
End Sub

Sub Ci(x As Double, y As Double, z As Double, r As Double)
    Dim c As Variant
    c = At(x, y, z)
    If Part.SketchManager.CreateCircleByRadius(c(0), c(1), 0, r * MM) Is Nothing Then Fail "a circle could not be drawn"
End Sub

' An arc from a to b through m.
Sub Ar(ax As Double, ay As Double, az As Double, bx As Double, by As Double, bz As Double, mx As Double, my As Double, mz As Double)
    Dim a As Variant, b As Variant, m As Variant
    a = At(ax, ay, az): b = At(bx, by, bz): m = At(mx, my, mz)
    If Part.SketchManager.Create3PointArc(a(0), a(1), 0, b(0), b(1), 0, m(0), m(1), 0) Is Nothing Then Fail "an arc could not be drawn"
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
    Dim t1 As Long, d1 As Double, t0 As Long, off As Double, f As Object
    If symmetric Then
        t1 = 6: d1 = total * MM ' swEndCondMidPlane
    Else
        t1 = 0: d1 = (upto - from) * MM ' swEndCondBlind
        If Abs(from) > 0.000000001 Then t0 = 3: off = Abs(from) * MM ' swStartOffset
    End If
    If d1 <= 0 Then Fail "its depth is not above 0"
    If op = "cut" Then
        Set f = Part.FeatureManager.FeatureCut4(True, False, False, t1, 0, d1, 0, False, False, False, False, 0, 0, False, False, False, False, False, True, True, False, False, False, t0, off, from < 0, False)
    Else
        Set f = Part.FeatureManager.FeatureExtrusion3(True, False, False, t1, 0, d1, 0, False, False, False, False, 0, 0, False, False, False, False, op = "join", True, True, t0, off, from < 0)
    End If
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If op = "new" Then Keep f, nm, key
End Sub

Sub Revolve(nm As String, sketch As String, op As String, angleDeg As Double, key As String)
    SelectSketch sketch
    Dim f As Object
    Set f = Part.FeatureManager.FeatureRevolve2(True, True, False, op = "cut", False, False, 0, 0, angleDeg * 3.14159265358979 / 180, 0, False, False, 0, 0, 0, 0, 0, op = "join", True, True)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    If op = "new" Then Keep f, nm, key
End Sub

' Bodies combined: the first kept, the tools taken into it (swBodyOperationType: add 15903, cut 15902, common 15901).
Sub Combine(nm As String, op As String, body As String, tools As String)
    Dim target As Object, parts() As String, list() As Object, i As Integer, f As Object
    Set target = BodyNamed(body)
    parts = Split(tools, "|")
    ReDim list(UBound(parts))
    For i = 0 To UBound(parts)
        Set list(i) = BodyNamed(parts(i))
    Next
    Set f = Part.FeatureManager.InsertCombineFeature(IIf(op = "join", 15903, IIf(op = "cut", 15902, 15901)), target, list)
    If f Is Nothing Then Fail "SOLIDWORKS did not make it"
    f.Name = nm
    For i = 0 To UBound(parts)
        If Bodies.Exists(parts(i)) Then Bodies.Remove parts(i)
    Next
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

/** The scripts for a part, from its tree as read off the engine: { freecad, fusion, solidworks, missed, steps }. */
export function cadScripts(name, tree) {
  const plan = scriptPlan(tree)
  return { freecad: freecadMacro({ name, ...plan }), fusion: fusionScript({ name, ...plan }), solidworks: solidworksMacro({ name, ...plan }), missed: plan.missed, steps: plan.steps.length }
}
