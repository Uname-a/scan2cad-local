// SPDX-License-Identifier: AGPL-3.0-only
// Several parts' STEP files as one assembly (ROADMAP.md A9): each file's
// entities taken as they are, renumbered one after another, under a product
// that holds them all, every part a component of its own with its name. A CAD
// program opens it as an assembly; nothing of the parts' geometry is read or
// written again, so each is exactly what its own file says.
//
// A part exported in the scan's coordinates (scanframe.js) goes in where it
// is; one its export left in the run's axes is placed by its run's frame.

import path from 'node:path'
import fs from 'node:fs'
import { stepOf } from './partsout.js'

/** A text as a STEP file has it (ISO 10303-21): a quote and a backslash doubled, anything past ASCII by its code. */
export function stepText(s) {
  let out = ''
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0)
    if (ch === "'") out += "''"
    else if (c === 92) out += '\\\\'
    else if (c >= 32 && c < 127) out += ch
    else if (c < 32) out += ' '
    else out += c > 0xffff ? `\\X4\\${c.toString(16).toUpperCase().padStart(8, '0')}\\X0\\` : `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`
  }
  return out
}

/** The statements of a file's DATA section: [{ id, body }] (what stands after "#n ="). Quoted texts may hold ; and #. */
export function statementsOf(text) {
  const from = text.search(/\bDATA\s*;/)
  if (from < 0) throw new Error('no DATA section')
  const out = []
  const one = /\s*#(\d+)\s*=\s*((?:'(?:[^']|'')*'|[^';])*);|\s*ENDSEC\s*;/y
  one.lastIndex = text.indexOf(';', from) + 1
  for (;;) {
    const m = one.exec(text)
    if (!m) throw new Error('a statement that cannot be read')
    if (!m[1]) return out
    out.push({ id: Number(m[1]), body: m[2] })
  }
}

export const REFS = /'(?:[^']|'')*'|#(\d+)/g
export const typeOf = (body) => body.match(/^\s*([A-Z0-9_]+)\s*\(/)?.[1] ?? ''
/** The entities a statement names, in turn. */
export const refsOf = (body) => [...body.matchAll(REFS)].filter((m) => m[1]).map((m) => Number(m[1]))
/** A number as a STEP file has one, with a point in it; to so many digits after it, or so many in all. */
export const stepNumber = (v, digits = null) => {
  const s = Number(digits ? v.toPrecision(digits) : v.toFixed(12)).toString()
  return /[.e]/i.test(s) ? s.replace(/e/i, 'E').replace(/^(-?\d+)E/, '$1.E') : `${s}.`
}
const num = (v) => stepNumber(v)

/**
 * One STEP of several: parts [{ name, text (its STEP file), place: { origin, z, x } — where its axes lie in the
 * assembly, mm —, or null as it is }], under the name given. Throws where a file is not one the engine wrote.
 */
export function assemblyStep(name, parts, { at = new Date() } = {}) {
  const lines = []
  let next = 1
  const add = (body) => {
    lines.push(`#${next}=${body};`)
    return next++
  }
  let schema = null
  let ctx = null
  const kids = []
  for (const p of parts) {
    const own = p.text.match(/FILE_SCHEMA\s*\(([\s\S]*?)\)\s*;/)?.[1]?.replace(/\s+/g, ' ')
    if (!own) throw new Error(`${p.name}: not a STEP file.`)
    if (schema && own !== schema) throw new Error(`${p.name}: written by another STEP standard than the others.`)
    schema = own
    let all
    try {
      all = statementsOf(p.text)
    } catch (err) {
      throw new Error(`${p.name}: ${err.message}.`, { cause: err })
    }
    const by = new Map(all.map((s) => [s.id, s]))
    // One application context for them all: the first file's.
    const to = new Map()
    const skip = new Set()
    for (const s of all) {
      const type = typeOf(s.body)
      if (ctx && (type === 'APPLICATION_CONTEXT' || type === 'APPLICATION_PROTOCOL_DEFINITION')) {
        skip.add(s.id)
        to.set(s.id, ctx)
      } else to.set(s.id, next + to.size - skip.size)
    }
    // The file's own parts: each product definition with a shape, that no other in it holds.
    const held = new Set(all.filter((s) => typeOf(s.body) === 'NEXT_ASSEMBLY_USAGE_OCCURRENCE').map((s) => refsOf(s.body)[1]))
    const tops = []
    for (const s of all.filter((x) => typeOf(x.body) === 'SHAPE_DEFINITION_REPRESENTATION')) {
      const [shape, rep] = refsOf(s.body)
      const of = by.get(shape) ? refsOf(by.get(shape).body).at(-1) : null
      if (typeOf(by.get(of)?.body ?? '') === 'PRODUCT_DEFINITION' && !held.has(of)) tops.push({ definition: of, rep })
    }
    if (!tops.length) throw new Error(`${p.name}: no part in its STEP file.`)
    // Its product by the part's name, in place of the kernel's "Solid 1".
    const names = new Map()
    tops.forEach((t, i) => {
      const formation = refsOf(by.get(t.definition).body)[0]
      const product = refsOf(by.get(formation)?.body ?? '')[0]
      t.name = tops.length > 1 ? `${p.name} ${i + 1}` : p.name
      if (typeOf(by.get(product)?.body ?? '') === 'PRODUCT') names.set(product, t.name)
    })
    for (const s of all) {
      if (skip.has(s.id)) continue
      let body = s.body.trim()
      if (names.has(s.id)) {
        const n = stepText(names.get(s.id))
        body = body.replace(/^PRODUCT\s*\(\s*'(?:[^']|'')*'\s*,\s*'(?:[^']|'')*'/, () => `PRODUCT('${n}','${n}'`)
      }
      body = body.replace(REFS, (m, id) => {
        if (!id) return m
        const n = to.get(Number(id))
        if (n === undefined) throw new Error(`${p.name}: #${id} is not in its file.`)
        return `#${n}`
      })
      const id = add(body)
      if (!ctx && typeOf(body) === 'APPLICATION_CONTEXT') ctx = id
    }
    for (const t of tops) kids.push({ name: t.name, definition: to.get(t.definition), rep: to.get(t.rep), place: p.place ?? null })
  }
  const axes = ({ origin, z, x }) => {
    const [o, dz, dx] = [`CARTESIAN_POINT('',(${origin.map(num).join(',')}))`, `DIRECTION('',(${z.map(num).join(',')}))`, `DIRECTION('',(${x.map(num).join(',')}))`].map(add)
    return add(`AXIS2_PLACEMENT_3D('',#${o},#${dz},#${dx})`)
  }
  const zero = axes({ origin: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0] })
  const placed = kids.map((k) => (k.place ? axes(k.place) : zero))
  const length = add('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )')
  const angle = add('( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )')
  const solid = add('( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )')
  const near = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#${length},'distance_accuracy_value','confusion accuracy')`)
  const space = add(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${near})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${length},#${angle},#${solid})) REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY') )`)
  const title = stepText(name)
  const productCtx = add(`PRODUCT_CONTEXT('',#${ctx},'mechanical')`)
  const product = add(`PRODUCT('${title}','${title}','',(#${productCtx}))`)
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${product}))`)
  const formation = add(`PRODUCT_DEFINITION_FORMATION('','',#${product})`)
  const defCtx = add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${ctx},'design')`)
  const whole = add(`PRODUCT_DEFINITION('design','',#${formation},#${defCtx})`)
  const wholeShape = add(`PRODUCT_DEFINITION_SHAPE('','',#${whole})`)
  const rep = add(`SHAPE_REPRESENTATION('',(${[...new Set([zero, ...placed])].map((x) => `#${x}`).join(',')}),#${space})`)
  add(`SHAPE_DEFINITION_REPRESENTATION(#${wholeShape},#${rep})`)
  kids.forEach((k, i) => {
    const n = stepText(k.name)
    const used = add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${i + 1}','${n}','',#${whole},#${k.definition},$)`)
    const usedShape = add(`PRODUCT_DEFINITION_SHAPE('Placement','Placement of an item',#${used})`)
    const move = add(`ITEM_DEFINED_TRANSFORMATION('','',#${zero},#${placed[i]})`)
    const related = add(`( REPRESENTATION_RELATIONSHIP('','',#${k.rep},#${rep}) REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(#${move}) SHAPE_REPRESENTATION_RELATIONSHIP() )`)
    add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(#${related},#${usedShape})`)
  })
  const head = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('${stepText(`${name}: ${kids.length} parts, in place`)}'),'2;1');`,
    `FILE_NAME('${title}','${at.toISOString().slice(0, 19)}',(''),(''),'Open CASCADE STEP processor','Scan2CAD Local','');`,
    `FILE_SCHEMA(${`(${schema})`.replace(/^\(\((.*)\)\)$/, '($1)')});`,
    'ENDSEC;',
    'DATA;',
  ]
  return `${[...head, ...lines, 'ENDSEC;', 'END-ISO-10303-21;'].join('\n')}\n`
}

/** Where a run's axes lie in the scan (mm), as a STEP placement: p_scan = Rᵀ·(p − t) (scanframe.js). */
export function placeOf(frame) {
  if (!frame?.rotation || !frame?.translation) return null
  const [R, t] = [frame.rotation, frame.translation]
  return { origin: [0, 1, 2].map((i) => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2])), z: [R[6], R[7], R[8]], x: [R[0], R[1], R[2]] }
}

/** The parts one scan was taken apart into, first to last, those still kept: from the scan's own job, or from any of them. */
export function siblingsOf(jobs, job) {
  const id = job.splitFrom?.id ?? (job.splitInto ? job.id : null)
  if (!id) return []
  return [...jobs.jobs.values()].filter((j) => j.splitFrom?.id === id).sort((a, b) => a.splitFrom.k - b.splitFrom.k)
}

/** One STEP of a taken-apart scan's finished parts, in place: { name, text, parts (how many are in it), of }; null with fewer than two finished. */
export function assemblyOf(jobs, job) {
  const all = siblingsOf(jobs, job)
  const parts = []
  for (const j of all) {
    const step = stepOf(j)
    const dir = jobs.dirOf(j.id)
    const file = step && path.join(dir, 'out', step)
    if (!file || !fs.existsSync(file)) continue
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
    parts.push({ name: j.name, text: fs.readFileSync(file, 'latin1'), place: r.exportFrame === 'scan' ? null : placeOf(r.frame) })
  }
  if (parts.length < 2) return null
  const name = all[0].splitFrom.name
  return { name, text: assemblyStep(name, parts), parts: parts.length, of: all.length }
}
