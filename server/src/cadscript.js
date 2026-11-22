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
//
// Read from Banana Scan once the part is finished (pipeline.js finishPart):
// each feature as reverse.feature.list stores it (detail full), the
// parameters, and the measured elements a hole's or revolve's axis names.

/** The feature kinds the scripts rebuild. */
export const SCRIPTED = new Set(['sketch', 'extrude', 'revolve', 'boolean', 'fillet', 'chamfer', 'hole'])

/** What the scripts are built from, read off the engine: { features, parameters, elements }. */
export async function readTree(call) {
  const features = (await call('reverse_feature_list', { detail: 'full' })).json?.features ?? []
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
    return f.kind === 'boolean' ? key(f.body, seen + 1) : `b${f.id}`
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

/** Both scripts for a part, from its tree as read off the engine: { freecad, fusion, missed, steps }. */
export function cadScripts(name, tree) {
  const plan = scriptPlan(tree)
  return { freecad: freecadMacro({ name, ...plan }), fusion: fusionScript({ name, ...plan }), missed: plan.missed, steps: plan.steps.length }
}
