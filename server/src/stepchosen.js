// SPDX-License-Identifier: AGPL-3.0-only
// A STEP with what was chosen in it (PARITY.md X39): which bodies, as solids or
// as their surfaces alone, AP214 or AP242, with names and colours or without,
// in millimetres or inches. Made from a STEP the engine wrote, whose geometry
// is taken as it stands: only what is chosen is changed, in the file's own
// words, so what the engine mended in it (a round's hair closed, a ring's loops
// the right way round) holds in the copy too.
//
// In inches every length is divided by 25.4 and the unit said; the curves drawn
// a second time in each face's own (u, v), part length and part angle, are left
// out, which a STEP need not have. That file, and one of surfaces, is read back
// and held against the one it was made from before it is given.
//
// In another coordinate system (X8) every place and every direction of its
// shapes is moved into it. IGES and Parasolid are not written (ROADMAP.md D3).

import fs from 'node:fs'
import path from 'node:path'
import { stepSchema } from './exportnames.js'
import { refsOf, statementsOf, stepNumber, stepText, typeOf } from './stepassembly.js'
import { after, back, placed, pointed, systemMove } from '../public/studio/rigid.js'

export const STEP_SCHEMAS = ['AP214', 'AP242']
export const STEP_UNITS = ['mm', 'in']
export const STEP_WHAT = ['solids', 'surfaces']
const INCH = 25.4

/** What the CAD kernel writes for each protocol, and nothing else of the file differs. */
const SCHEMA = {
  AP214: { file: 'AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }', protocol: ["'automotive_design'", '2000'], context: 'core data for automotive mechanical design processes' },
  AP242: { file: 'AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF {1 0 10303 442 1 1 4 }', protocol: ["'ap242_managed_model_based_3d_engineering'", '2013'], context: 'Managed model based 3d engineering' },
}

/** Which of a statement's values are lengths; a type of shape in none of these lists is not written in inches. */
const LENGTHS = { CARTESIAN_POINT: [1], CIRCLE: [2], ELLIPSE: [2, 3], HYPERBOLA: [2, 3], PARABOLA: [2], CYLINDRICAL_SURFACE: [2], CONICAL_SURFACE: [2], SPHERICAL_SURFACE: [2], TOROIDAL_SURFACE: [2, 3], DEGENERATE_TOROIDAL_SURFACE: [2, 3], OFFSET_SURFACE: [2], OFFSET_CURVE_3D: [2], UNCERTAINTY_MEASURE_WITH_UNIT: [0] }
const UNSCALED = new Set(['DIRECTION', 'VECTOR', 'LINE', 'AXIS1_PLACEMENT', 'AXIS2_PLACEMENT_3D', 'PLANE', 'SURFACE_OF_REVOLUTION', 'SURFACE_OF_LINEAR_EXTRUSION', 'B_SPLINE_CURVE_WITH_KNOTS', 'B_SPLINE_SURFACE_WITH_KNOTS', 'BEZIER_CURVE', 'BEZIER_SURFACE', 'QUASI_UNIFORM_CURVE', 'QUASI_UNIFORM_SURFACE', 'UNIFORM_CURVE', 'UNIFORM_SURFACE', 'B_SPLINE_CURVE', 'B_SPLINE_SURFACE', 'RATIONAL_B_SPLINE_CURVE', 'RATIONAL_B_SPLINE_SURFACE', 'POLYLINE', 'BOUNDED_CURVE', 'BOUNDED_SURFACE'])
/** The shapes whose sizes are read at all: a curve, a surface or a placement by its name. */
const SHAPES = /(CURVE|SURFACE|LINE|CIRCLE|ELLIPSE|HYPERBOLA|PARABOLA|PLANE|PLACEMENT|VECTOR|DIRECTION|POINT)(_3D|_WITH_KNOTS|_OF_REVOLUTION|_OF_LINEAR_EXTRUSION)?$/
/** Named like one, and no size of their own. */
const NO_SIZE = new Set(['EDGE_CURVE', 'SURFACE_CURVE', 'SEAM_CURVE', 'VERTEX_POINT', 'SHELL_BASED_SURFACE_MODEL'])

/** A text of a STEP file as it is read: its codes for letters past ASCII, and letters written as they are. */
export function readText(s) {
  const wide = (hex, n) => String.fromCodePoint(...(hex.match(new RegExp(`.{${n}}`, 'g')) ?? []).map((h) => parseInt(h, 16)))
  const raw = Buffer.from(s, 'latin1').toString('utf8')
  return (raw.includes('\ufffd') ? s : raw)
    .replace(/''/g, "'")
    .replace(/\\X2\\([0-9A-F]*)\\X0\\/gi, (_, h) => wide(h, 4))
    .replace(/\\X4\\([0-9A-F]*)\\X0\\/gi, (_, h) => wide(h, 8))
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h) => wide(h, 2))
    .replace(/\\\\/g, '\\')
}

/** A statement's values, each as it is written: "CIRCLE('',#3,5.)" gives ["''", '#3', '5.']. */
function valuesOf(body) {
  const out = []
  let depth = 0
  let quoted = false
  let from = body.indexOf('(') + 1
  for (let i = from; i < body.length; i++) {
    const c = body[i]
    if (c === "'") quoted = !quoted
    if (quoted) continue
    if (c === '(') depth++
    else if (c === ')' && depth) depth--
    else if (c === ')' || (c === ',' && !depth)) {
      out.push(body.slice(from, i).trim())
      from = i + 1
      if (c === ')') break
    }
  }
  return out
}
const written = (type, values) => `${type}(${values.join(',')})`

/** A STEP's statements by their number, and its bodies: [{ n, name, colour ('#rrggbb') or null, surface, product, rep, root }]. */
function opened(text) {
  const by = new Map(statementsOf(text).map((s) => [s.id, s.body.trim()]))
  const all = [...by].map(([id, body]) => ({ id, body, type: typeOf(body) }))
  const of = (type) => all.filter((s) => s.type === type)
  if (of('NEXT_ASSEMBLY_USAGE_OCCURRENCE').length) throw new Error('This STEP is an assembly: its parts are taken from their own files.')
  const styles = new Map(of('STYLED_ITEM').map((s) => [refsOf(s.body).at(-1), s.id]))
  const bodies = []
  for (const s of of('SHAPE_DEFINITION_REPRESENTATION')) {
    const [shape, rep] = refsOf(s.body)
    const definition = refsOf(by.get(shape) ?? '').at(-1)
    if (typeOf(by.get(definition) ?? '') !== 'PRODUCT_DEFINITION') continue
    const product = refsOf(by.get(refsOf(by.get(definition))[0]) ?? '')[0]
    const items = refsOf(by.get(rep) ?? '')
    const styled = [rep, ...items].find((i) => styles.has(i))
    bodies.push({ n: bodies.length + 1, name: readText(valuesOf(by.get(product) ?? "('')")[0].slice(1, -1)), colour: styled ? colourOf(by, styles.get(styled)) : null, surface: !items.some((i) => /^(MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP)$/.test(typeOf(by.get(i) ?? ''))), product, rep, root: s.id })
  }
  if (!bodies.length) throw new Error('This STEP holds no body.')
  return { by, all, bodies }
}

const NAMED = { red: '#ff0000', green: '#00ff00', blue: '#0000ff', yellow: '#ffff00', magenta: '#ff00ff', cyan: '#00ffff', black: '#000000', white: '#ffffff' }
/** The colour a style gives, the first found under it. */
function colourOf(by, id, seen = new Set()) {
  if (seen.has(id)) return null
  seen.add(id)
  const body = by.get(id) ?? ''
  const type = typeOf(body)
  if (type === 'COLOUR_RGB') return `#${valuesOf(body).slice(1, 4).map((v) => Math.round(255 * Number(v)).toString(16).padStart(2, '0')).join('')}`
  if (type === 'DRAUGHTING_PRE_DEFINED_COLOUR') return NAMED[valuesOf(body)[0].slice(1, -1)] ?? null
  for (const r of type === 'STYLED_ITEM' ? refsOf(body).slice(0, -1) : refsOf(body)) {
    const c = colourOf(by, r, seen)
    if (c) return c
  }
  return null
}

/** The bodies a STEP holds, in its order: [{ n, name, colour, surface }]. */
export const stepBodies = (text) => opened(text).bodies.map(({ n, name, colour, surface }) => ({ n, name, colour, surface }))

/** What was chosen, checked; what is not said is as the engine writes it. */
export function stepChoice({ bodies = null, what = 'solids', schema = 'AP214', names = true, colours = true, units = 'mm', title = null, system = null } = {}) {
  const one = (v, list, name) => {
    if (!list.includes(v)) throw Object.assign(new Error(`${name}: ${list.join(' or ')}.`), { status: 400 })
    return v
  }
  if (bodies !== null && (!Array.isArray(bodies) || !bodies.length || !bodies.every((b) => Number.isFinite(b) && b > 0))) throw Object.assign(new Error('Choose at least one body.'), { status: 400 })
  if (system !== null && (typeof system !== 'string' || !system.trim())) throw Object.assign(new Error('Name the coordinate system.'), { status: 400 })
  return { bodies: bodies && [...new Set(bodies)], what: one(what, STEP_WHAT, 'what'), schema: one(schema, STEP_SCHEMAS, 'schema'), names: names !== false, colours: colours !== false, units: one(units, STEP_UNITS, 'units'), title: typeof title === 'string' && title.trim() ? title.trim() : null, system }
}

/** The name every part's scan has its own axes by, as the engine has it. */
export const SCANNER = 'scanner'

/**
 * The move into a coordinate system of the part's (null: none asked for): result, the finished part's, with its frame, the
 * systems named beside its own ({ name, origin, x, y, z }), and whether its files are in the scanner's axes already.
 */
export function intoSystem(name, result) {
  if (!name) return null
  const { rotation, translation } = result?.frame ?? {}
  const scanner = rotation && translation ? { r: rotation, t: translation } : null
  const one = result?.systems?.find((s) => s.name === name)
  const there = name === SCANNER ? scanner && back(scanner) : one && back(square(systemMove(one)))
  if (!there) throw Object.assign(new Error(`This part has no coordinate system “${name}”.`), { status: 400 })
  const { r, t } = square(result.exportFrame === 'scan' && scanner ? after(there, scanner) : there)
  return r.concat(t).every((v, i) => Math.abs(v - (i < 9 && i % 4 === 0 ? 1 : 0)) < 1e-9) ? null : { r, t }
}
/** A turn read off rounded numbers made one that neither bends nor stretches: its third row off the first two. */
function square({ r, t }) {
  const unit = (v) => v.map((x) => x / Math.hypot(...v))
  const x = unit(r.slice(0, 3))
  const k = x.reduce((sum, v, i) => sum + v * r[3 + i], 0)
  const y = unit(r.slice(3, 6).map((v, i) => v - k * x[i]))
  return { r: [...x, ...y, x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], t }
}

/**
 * The STEP with what was chosen in it: { text, bodies: [{ name, surface }] }. choice as stepChoice takes it: bodies, by
 * their place in the file from 1 on (null: all), what, schema, names, colours, units, title (the file's name in its head, and its
 * body's where it holds one). move: where its shapes go (rigid.js), mm.
 */
export function chosenStep(text, choice = {}, move = null) {
  const c = stepChoice(choice)
  const { by, all, bodies } = opened(text)
  const missing = c.bodies?.find((n) => !bodies.some((b) => b.n === n))
  if (missing) throw Object.assign(new Error(`There is no body ${missing} in this STEP.`), { status: 400 })
  const taken = bodies.filter((b) => !c.bodies || c.bodies.includes(b.n))
  const products = new Set(taken.map((b) => b.product))
  // What stands in the file for what is taken: all that these name, and all that those name.
  const keep = new Set()
  const reach = (id) => {
    const todo = [id]
    while (todo.length) {
      const at = todo.pop()
      if (keep.has(at)) continue
      if (!by.has(at)) throw new Error(`#${at} is not in this STEP.`)
      keep.add(at)
      // A curve with its (u, v) twins: the curve alone.
      if (c.units !== 'mm' && /^(SURFACE_CURVE|SEAM_CURVE)$/.test(typeOf(by.get(at)))) {
        keep.delete(at)
        todo.push(refsOf(by.get(at))[0])
      } else todo.push(...refsOf(by.get(at)))
    }
  }
  /** A list in a statement with only what passes. */
  const only = (body, k, pass) => {
    const v = valuesOf(body)
    const left = refsOf(v[k]).filter(pass)
    v[k] = `(${left.map((i) => `#${i}`).join(',')})`
    return left.length ? written(typeOf(body), v) : null
  }
  for (const b of taken) reach(b.root)
  for (const s of all) {
    if (s.type === 'APPLICATION_PROTOCOL_DEFINITION') reach(s.id)
    else if (s.type === 'PRODUCT_RELATED_PRODUCT_CATEGORY') {
      const left = only(s.body, 2, (p) => products.has(p))
      if (left) (by.set(s.id, left), keep.add(s.id))
    } else if (s.type === 'MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION' && c.colours) {
      const left = only(s.body, 1, (i) => typeOf(by.get(i) ?? '') === 'STYLED_ITEM' && keep.has(refsOf(by.get(i)).at(-1)))
      if (left) (by.set(s.id, left), reach(s.id))
    }
  }
  taken.forEach((b, i) => {
    const v = valuesOf(by.get(b.product))
    const name = c.title && taken.length === 1 ? c.title : c.names ? null : `Body ${i + 1}`
    if (name !== null) {
      b.name = name
      v[0] = v[1] = `'${stepText(name)}'`
      by.set(b.product, written('PRODUCT', v))
    }
  })
  if (c.what === 'surfaces') for (const b of taken) asSurfaces(by, b)
  const more = []
  if (move) movedBy(by, keep, taken, move)
  if (c.units !== 'mm') inInches(by, keep, more)
  const { file, protocol, context } = SCHEMA[c.schema]
  for (const id of keep) {
    const type = typeOf(by.get(id))
    if (type === 'APPLICATION_CONTEXT') by.set(id, `APPLICATION_CONTEXT('${context}')`)
    else if (type === 'APPLICATION_PROTOCOL_DEFINITION') by.set(id, written(type, [valuesOf(by.get(id))[0], ...protocol, valuesOf(by.get(id))[3]]))
  }
  const lines = [...[...by].filter(([id]) => keep.has(id)), ...more].map(([id, body]) => `#${id}=${body};`)
  let head = text.slice(0, text.search(/\bDATA\s*;/)).replace(/FILE_SCHEMA\s*\(\s*\((?:'(?:[^']|'')*'|[^)])*\)\s*\)/, () => `FILE_SCHEMA(('${file}'))`)
  if (c.title) head = head.replace(/FILE_NAME\s*\(\s*'(?:[^']|'')*'/, () => `FILE_NAME('${stepText(c.title)}'`)
  return { text: `${head}DATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`, bodies: taken.map(({ name, surface }) => ({ name, surface: surface || c.what === 'surfaces' })) }
}

/** A body's solids as the skins they are closed by, its colour kept: the same faces, under a surface model of the same number. */
function asSurfaces(by, b) {
  let some = false
  for (const id of refsOf(by.get(b.rep))) {
    const type = typeOf(by.get(id))
    if (type !== 'MANIFOLD_SOLID_BREP' && type !== 'BREP_WITH_VOIDS') continue
    some = true
    // A hollow inside is a shell named turned round: the shell itself.
    const shells = refsOf(by.get(id)).map((s) => (typeOf(by.get(s)) === 'ORIENTED_CLOSED_SHELL' ? refsOf(by.get(s))[0] : s))
    by.set(id, `SHELL_BASED_SURFACE_MODEL('',(${shells.map((s) => `#${s}`).join(',')}))`)
  }
  if (some) by.set(b.rep, by.get(b.rep).replace(/^\w+/, 'MANIFOLD_SURFACE_SHAPE_REPRESENTATION'))
}

/**
 * Every shape of what is kept moved: its points and directions of three numbers; those of two are places on a face. The
 * origin a body's representation itself names stays: it is the file's.
 */
function movedBy(by, keep, taken, move) {
  const own = new Set()
  for (const b of taken) for (const i of refsOf(by.get(b.rep))) if (typeOf(by.get(i)) === 'AXIS2_PLACEMENT_3D') for (const j of refsOf(by.get(i))) own.add(j)
  for (const id of keep) {
    const type = typeOf(by.get(id))
    if ((type !== 'CARTESIAN_POINT' && type !== 'DIRECTION') || own.has(id)) continue
    const v = valuesOf(by.get(id).replace(/\s*\n\s*/g, ' '))
    const p = v[1].slice(1, -1).split(',').map(Number)
    if (p.length !== 3) continue
    if (!p.every(Number.isFinite)) throw new Error('A place in this STEP cannot be read.')
    by.set(id, written(type, [v[0], `(${(type === 'DIRECTION' ? pointed : placed)(move, p).map((x) => stepNumber(x, 15)).join(',')})`]))
  }
}

/** Every length of what is kept in inches, and the unit said so; more: the statements that takes besides, [number, body]. */
function inInches(by, keep, more) {
  const inch = (v) => {
    const n = Number(v)
    if (!Number.isFinite(n)) throw new Error('A length in this STEP cannot be read.')
    return stepNumber(n / INCH, 15)
  }
  let next = Math.max(...by.keys()) + 1
  const add = (body) => (more.push([next, body]), next++)
  let mm = null
  for (const id of keep) {
    let body = by.get(id).replace(/\s*\n\s*/g, ' ')
    const type = typeOf(body)
    if (type === 'SI_UNIT' || (!type && /\bLENGTH_UNIT\s*\(/.test(body))) {
      if (!/SI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\.\s*\)/.test(body)) throw new Error('This STEP is not in millimetres.')
      mm ??= add(body)
      by.set(id, `( CONVERSION_BASED_UNIT('INCH',#${add(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(${stepNumber(INCH)}),#${mm})`)}) LENGTH_UNIT() NAMED_UNIT(#${add('DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)')}) )`)
      continue
    }
    if (type === 'EDGE_CURVE') {
      const v = valuesOf(body)
      const twin = by.get(Number(v[3].slice(1)))
      if (/^(SURFACE_CURVE|SEAM_CURVE)$/.test(typeOf(twin))) body = written(type, [...v.slice(0, 3), `#${refsOf(twin)[0]}`, ...v.slice(4)])
    } else if (LENGTHS[type]) {
      const v = valuesOf(body)
      for (const k of LENGTHS[type]) v[k] = v[k].replace(/[-+]?\d+\.?\d*(?:E[-+]?\d+)?/gi, inch)
      body = written(type, v)
    } else {
      // A spline with weights is a sentence of several names.
      const odd = (type ? [type] : [...body.matchAll(/([A-Z][A-Z0-9_]*)\s*\(/g)].map((m) => m[1])).find((w) => SHAPES.test(w) && !UNSCALED.has(w) && !NO_SIZE.has(w))
      if (odd) throw Object.assign(new Error(`This part has a shape that is not written in inches here (${odd.toLowerCase().replaceAll('_', ' ')}): take millimetres. A STEP says its unit, so it opens at its true size either way.`), { status: 422 })
    }
    by.set(id, body)
  }
}

let kernel = null
const theKernel = () => (kernel ??= import('occt-wasm').then(({ OcctKernel }) => OcctKernel.init()))

/** What a CAD reader makes of a STEP: how many faces, their area in mm², where they lie (at: the middle of that area, and corners, each [x, y, z]), and whether the shape is sound. */
export async function readBack(text) {
  const k = await theKernel()
  try {
    const shape = k.importStep(text)
    const place = ({ x, y, z }) => [x, y, z]
    return { at: place(k.getSurfaceCenterOfMass(shape)), corners: k.getSubShapes(shape, 'vertex').map((v) => place(k.vertexPosition(v))), solids: k.subShapeCount(shape, 'solid'), faces: k.subShapeCount(shape, 'face'), area: k.getSurfaceArea(shape), volume: k.subShapeCount(shape, 'solid') ? k.getVolume(shape) : 0, valid: k.isValid(shape) }
  } finally {
    k.releaseAll()
  }
}

/** Whether what was read back lies where the move takes it, all of it: area, faces and volume are the same wherever a shape lies, or turned otherwise. */
export function liesThere(was, now, move, off = 1e-4) {
  const near = (p, q) => Math.hypot(...p.map((v, i) => v - q[i])) <= off
  const want = was.corners.map((p) => placed(move, p))
  return near(placed(move, was.at), now.at) && want.length === now.corners.length && want.every((p, i) => near(p, now.corners[i]) || now.corners.some((q) => near(p, q)))
}

/**
 * from's STEP written to a file as chosen (chosenStep): { bodies, checked }. Where its shapes were written anew (inches,
 * surfaces, another coordinate system) it is read back and held against the same bodies as they were: every face there, the same area, where the move takes it, no less sound.
 * Runs off the service's thread (scanwork.js stepChosenApart).
 */
export async function writeChosenStep({ from, to, choice = {}, move = null }) {
  const c = stepChoice(choice)
  const text = fs.readFileSync(from, 'latin1')
  const made = chosenStep(text, c, move)
  const anew = Boolean(move) || c.units !== 'mm' || c.what === 'surfaces'
  if (anew) {
    const was = await readBack(chosenStep(text, { bodies: c.bodies }).text)
    const now = await readBack(made.text)
    const off = Math.abs(now.area - was.area) / Math.max(was.area, 1e-9)
    if (now.faces !== was.faces || off > 1e-6 || !liesThere(was, now, move) || (was.valid && !now.valid) || (c.what === 'surfaces' ? now.solids : now.solids !== was.solids)) throw new Error(move ? 'The file was read back and is not the same part in that coordinate system, so it was not kept. Take the part’s own.' : 'The file was read back and is not the same part, so it was not kept. Take solids in millimetres.')
  }
  fs.writeFileSync(to, made.text, 'latin1')
  return { bodies: made.bodies, checked: anew }
}

/**
 * The bodies of the part open in the engine written as one STEP, as chosen: call is the engine's (a run's, Studio's),
 * bodies their numbers or names there (null: those shown), name the file's own without its ending. What the engine writes by
 * itself (whole solids in millimetres, named and coloured, of either protocol) is its own file, untouched; anything else is
 * written from that by write (writeChosenStep, off the service's thread). Returns { file }, and then { bodies, checked } too.
 */
export async function exportChosen({ call, write, dir, name, bodies = null, what, schema, names, colours, units, title, system = null }) {
  const c = stepChoice({ what, schema, names, colours, units, title, system })
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${name}.step`)
  const of = { ...(bodies ? { bodies } : {}), ...(c.system ? { system: c.system } : {}) }
  if (c.what === 'solids' && c.units === 'mm' && c.names && c.colours && !c.title) {
    await call('reverse_export_step', { path: file, ...of, ...stepSchema(c.schema) })
    return { file }
  }
  const raw = `${file}.engine.step`
  try {
    await call('reverse_export_step', { path: raw, ...of })
    return { file, ...(await write({ from: raw, to: file, choice: c })) }
  } finally {
    fs.rmSync(raw, { force: true })
  }
}
