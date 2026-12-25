// SPDX-License-Identifier: AGPL-3.0-only
// The part's feature tree as the results page edits it: the features in
// order with each one's key number (an extrude's depth, a fillet's radius, a
// hole's diameter …), the sketches' dimensions, and the model's parameters —
// read from Banana Scan, and edits turned into its commands.
//
// A number driven by an expression (a parameter by name) is shown with the
// expression and edited through the parameter, never overwritten.

import { isGone, orElse } from './afresh.js'
import { checkFaceEdit, faceEditWord, makeFaceEdit } from './faceedits.js'
import { checkFace, faceFeatures, faceWord } from './facefeature.js'
import { moreNumbers, moreRefused, moreSet } from './featurenumbers.js'
import { looseEnds } from './looseends.js'
import { madeFrom } from './makers.js'
import { parametersRefused, patternOf } from './manycopies.js'
import { addNewSketch, checkNewSketch, freeName, MAX_NEW } from './newsketch.js'
import { checkOps, opsWords, playOps } from './sketchedit.js'
import { wholeAnswer } from './spilled.js'
import { applyStates, brokenHere, isStateEdit, planStates, reason } from './treestate.js'

/** The dimensions a sketch can carry, and their units. */
const DIMENSION_KINDS = { length: 'mm', distance: 'mm', radius: 'mm', diameter: 'mm', angle: '°' }

/** The field a feature's key number lives in (its expression's key), per kind. */
export function keyField(f) {
  switch (f.kind) {
    case 'extrude':
      return f.extent?.kind === 'distance' ? 'extent.to' : f.extent?.kind === 'symmetric' ? 'extent.total' : null
    case 'revolve':
    case 'draft':
      return 'angleDeg'
    case 'shell':
    case 'thicken':
    case 'extract':
    case 'rib':
      return 'thickness'
    case 'fillet':
      // A whole face's round has its radius from the face's own width.
      return f.full?.length ? null : 'radius'
    case 'chamfer':
    case 'offsetBody':
    case 'extend':
      return 'distance'
    case 'hole':
      return 'radius'
    case 'moveFace':
      return 'offset'
    // How far a curve lies beside another; one read off the scan by its places has no number.
    case 'curve':
      return f.source?.by === 'offset' ? 'source.distance' : null
    case 'sweep':
      return Number.isFinite(f.twistDeg) ? 'twistDeg' : null
    default:
      return null
  }
}

/** The key number of a kind the engine gives none for beside its name: { value, unit }, or null. */
function ownNumber(f) {
  if (f.kind === 'curve' && f.source?.by === 'offset') return { value: f.source.distance, unit: 'mm' }
  if (f.kind === 'rib') return { value: f.thickness, unit: 'mm' }
  if (f.kind === 'fillet' && f.between && Number.isFinite(f.radius)) return { value: f.radius, unit: 'mm' }
  return f.kind === 'sweep' && Number.isFinite(f.twistDeg) ? { value: f.twistDeg, unit: '°' } : null
}

/** What a feature's key number is called, for the page. */
export function keyLabel(f) {
  switch (f.kind) {
    case 'extrude':
      return f.extent?.kind === 'symmetric' ? 'depth (both ways)' : 'depth'
    case 'revolve':
      return 'angle'
    case 'draft':
      return 'draft angle'
    case 'shell':
    case 'thicken':
    case 'extract':
    case 'rib':
      return 'thickness'
    case 'fillet':
      return 'radius'
    case 'chamfer':
    case 'extend':
      return 'distance'
    case 'hole':
      return 'diameter'
    case 'moveFace':
      return 'offset'
    case 'offsetBody':
      return 'offset'
    case 'curve':
      return 'distance'
    case 'sweep':
      return 'twist angle'
    default:
      return null
  }
}

/** Kinds whose key number must be above zero. */
const POSITIVE = new Set(['extrude', 'revolve', 'shell', 'thicken', 'extract', 'fillet', 'chamfer', 'hole', 'extend', 'rib'])

/**
 * The `set` that gives a feature (as reverse.feature.list gives it whole) a
 * new key number — as Banana Scan's panel does: a distance extrude keeps its
 * start and moves its end, a symmetric one changes its whole; a hole's number
 * is its diameter. Throws on a number that cannot be.
 */
export function keySet(f, value) {
  const v = Number(value)
  if (!Number.isFinite(v)) throw new Error(`${f.name}: not a number.`)
  if (POSITIVE.has(f.kind) && !(v > 0)) throw new Error(`${f.name}: the ${keyLabel(f)} must be above 0.`)
  switch (f.kind) {
    case 'extrude': {
      const e = f.extent
      if (e?.kind === 'distance') return { extent: { ...e, to: e.from + Math.sign(e.to - e.from || 1) * v } }
      if (e?.kind === 'symmetric') return { extent: { ...e, total: v } }
      break
    }
    case 'revolve':
      if (v > 360) throw new Error(`${f.name}: an angle of at most 360°.`)
      return { angleDeg: v }
    case 'draft':
      return { angleDeg: v }
    case 'shell':
    case 'thicken':
    case 'extract':
    case 'rib':
      return { thickness: v }
    case 'fillet':
      if (f.full?.length) break
      return { radius: v }
    case 'chamfer':
    case 'offsetBody':
    case 'extend':
      return { distance: v }
    case 'hole':
      return { radius: v / 2 }
    case 'moveFace':
      return { offset: v }
    case 'curve':
      if (f.source?.by !== 'offset') break
      if (!v) throw new Error(`${f.name}: a distance above 0, or below it for the other side.`)
      return { source: { ...f.source, distance: v } }
    case 'sweep':
      return { twistDeg: v }
  }
  throw new Error(`${f.name}: its ${f.kind} has no number to set here.`)
}

/** What a sketch dimension measures, in words. */
function dimensionLabel(c, entities) {
  const piece = (id) => {
    const e = entities.find((x) => x.id === id)
    return e ? `${e.kind} ${id}` : `piece ${id}`
  }
  switch (c.kind) {
    case 'length':
      return `length of ${piece(c.entity)}`
    case 'radius':
      return `radius of ${piece(c.entity)}`
    case 'diameter':
      return `diameter of ${piece(c.entity)}`
    case 'angle':
      return `angle between ${piece(c.a)} and ${piece(c.b)}`
    case 'distance':
      return c.axis === 'x' ? 'horizontal distance' : c.axis === 'y' ? 'vertical distance' : 'distance'
    default:
      return c.kind
  }
}

const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)

/**
 * The tree for the page, from reverse.feature.list (brief and full) and
 * reverse.parameter.list: each feature with its status, its key number and
 * whether it can be edited here, each sketch with its dimensions and each
 * feature with the numbers it has beside its key one (featurenumbers.js), what
 * each is made from (from: ids of sketches, of surfaces it cuts with), and
 * how many copies a pattern makes of what (pattern: manycopies.js).
 */
export function summarizeModel(brief, full, parameters) {
  const whole = new Map((full?.features ?? []).map((f) => [f.id, f]))
  const features = (brief?.features ?? []).map((b) => {
    const f = whole.get(b.id) ?? b
    const field = keyField(f)
    const own = b.value === undefined ? ownNumber(f) : null
    const expr = field ? (b.exprs ?? f.exprs ?? {})[field] : undefined
    const row = {
      id: b.id,
      name: b.name,
      kind: b.kind,
      status: b.status,
      ...(b.message ? { message: b.message } : {}),
      ...(madeFrom(f).length ? { from: madeFrom(f) } : {}),
      ...(patternOf(f) ? { pattern: patternOf(f) } : {}),
    }
    if ((b.value !== undefined || own) && field) {
      Object.assign(row, { value: round(own?.value ?? b.value), unit: own?.unit ?? b.unit, label: keyLabel(f), ...(expr ? { expr } : {}), editable: !expr && b.status !== 'rolled back' })
    }
    if (f.kind === 'sketch' && f.sketch) {
      const entities = f.sketch.entities ?? []
      row.dimensions = (f.sketch.constraints ?? [])
        .filter((c) => DIMENSION_KINDS[c.kind])
        .map((c) => ({ id: c.id, kind: c.kind, label: dimensionLabel(c, entities), value: round(c.value), unit: DIMENSION_KINDS[c.kind], relation: c, ...(c.expr ? { expr: c.expr } : {}), editable: !c.expr }))
    } else if (moreNumbers(f).length) row.dimensions = moreNumbers(f).map((x) => ({ ...x, value: round(x.value), editable: !x.expr && b.status !== 'rolled back' }))
    return row
  })
  return {
    features,
    parameters: (parameters?.parameters ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      expression: p.expression,
      value: round(p.value),
      unit: p.unit,
      ...(p.pinned ? { pinned: true } : {}),
      ...(p.comment ? { comment: p.comment } : {}),
      drives: (p.usedBy ?? []).map((u) => u.feature ?? u.parameter).filter(Boolean),
    })),
    build: brief?.build ?? null,
    read: new Date().toISOString(),
  }
}

/** The tree as Banana Scan holds it now. call: (tool, args) → { json }. */
export async function readModel(call) {
  const brief = (await call('reverse_feature_list', { detail: 'brief' })).json
  const full = wholeAnswer((await call('reverse_feature_list', { detail: 'full' })).json)
  const parameters = (await call('reverse_parameter_list', {})).json
  const tree = summarizeModel(brief, full, parameters)
  const loose = await looseEnds(call, full?.features).catch(orElse({}))
  for (const f of tree.features) if (loose[f.id]) f.loose = loose[f.id]
  // How many copies a pattern may make goes by the faces of what it copies.
  if (tree.features.some((f) => f.pattern)) tree.bodies = ((await call('session_state', {})).json?.plugins?.reverse?.bodies ?? []).map(({ id, name, faces }) => ({ id, name, faces }))
  return tree
}

/**
 * The features that built before a change and do not after it, with the engine's reason: [{ name, message }]. The part may
 * be a closed solid all the same — without them. tree: readModel's, from before; plan: the change's (planEdits), whose
 * features left out on purpose are not broken. call: (tool, args) → { json }.
 */
export async function brokenBy(call, tree, plan = null) {
  const was = new Map(tree.features.map((f) => [f.id, f.status]))
  const now = wholeAnswer((await call('reverse_feature_list', { detail: 'brief' })).json)?.features ?? []
  return now.filter((f) => brokenHere(f, was.get(f.id), plan?.states)).map((f) => ({ name: f.name, message: reason(f.message ?? f.status) }))
}

/** Those features in words: "Gear (The teeth come to a point…)". */
export const brokenWords = (broken) => broken.map((b) => `${b.name} (${b.message})`).join('; ')

/**
 * Edits checked against the tree before anything is sent: each one names
 * something there, editable, with a number. Returns them in the order they
 * are made — parameters, then features, then sketch dimensions, one update
 * per sketch — or throws with every problem.
 */
/** The features a person can add by hand, and what their size is. */
export const ADD_KINDS = { fillet: { label: 'A round', word: 'Round', size: 'radius' }, chamfer: { label: 'A chamfer', word: 'Chamfer', size: 'distance' }, hole: { label: 'A hole', word: 'Hole', size: 'diameter' } }

/** A free name for a feature added by hand: "Round R1 (by hand)", "Hole Ø6 (by hand 2)". */
export function addName(tree, kind, size, also = []) {
  const n = Number(size.toFixed(3))
  const base = `${ADD_KINDS[kind].word} ${kind === 'fillet' ? 'R' : kind === 'chamfer' ? 'C' : 'Ø'}${n}`
  const taken = new Set([...(tree?.features ?? []).map((f) => f.name), ...also.map((a) => a.name)])
  for (let k = 1; ; k++) {
    const name = `${base} (by hand${k > 1 ? ` ${k}` : ''})`
    if (!taken.has(name)) return name
  }
}

/** The flat face of a body a point lies on (within 0.05 mm of its plane), the nearest by centroid: its index, or null. */
export function planeFaceAt(faces, at) {
  let best = null
  for (const f of faces ?? []) {
    if (f.kind !== 'plane' || !Array.isArray(f.normal) || !Array.isArray(f.centroid ?? f.center)) continue
    const c = f.centroid ?? f.center
    const d = [0, 1, 2].map((k) => at[k] - c[k])
    const len = Math.hypot(...f.normal) || 1
    const off = Math.abs((d[0] * f.normal[0] + d[1] * f.normal[1] + d[2] * f.normal[2]) / len)
    if (off > 0.05) continue
    const far = Math.hypot(...d)
    if (!best || far < best.far) best = { index: f.index ?? f.face, far }
  }
  return best && Number.isInteger(best.index) ? best.index : null
}

export function planEdits(tree, edits) {
  if (!Array.isArray(edits) || edits.length === 0) throw new Error('No changes to make.')
  if (edits.length > 200) throw new Error('Too many changes at once.')
  const problems = []
  const params = []
  const features = []
  const sketches = new Map()
  const more = new Map()
  const sheets = []
  const adds = []
  const states = planStates(tree, edits, problems)
  for (const e of edits.filter((x) => !isStateEdit(x))) {
    if (e?.type === 'parameter') {
      const p = tree.parameters.find((x) => x.id === e.id)
      const expression = String(e.expression ?? '').trim()
      if (!p) problems.push(`No parameter ${e.id}.`)
      else if (!expression || expression.length > 200) problems.push(`${p.name}: give a value or an expression.`)
      else params.push({ id: p.id, name: p.name, expression, ...(p.unit ? { unit: p.unit } : {}) })
    } else if (e?.type === 'feature') {
      const f = tree.features.find((x) => x.id === e.id)
      const value = Number(e.value)
      if (!f || f.value === undefined) problems.push(`No feature ${e.id} with a number to set.`)
      else if (!f.editable) problems.push(`${f.name}: its ${f.label} follows ${f.expr ? `the expression ${f.expr}` : 'the build'} — change that instead.`)
      else if (!Number.isFinite(value)) problems.push(`${f.name}: not a number.`)
      else features.push({ id: f.id, name: f.name, value })
    } else if (e?.type === 'dimension') {
      const f = tree.features.find((x) => x.id === e.sketch)
      const d = f?.dimensions?.find((x) => x.id === e.id)
      const value = Number(e.value)
      const wrong = d && f.kind !== 'sketch' ? moreRefused(f.kind, d, value) : null
      if (!d) problems.push(`No dimension ${e.id} in sketch ${e.sketch}.`)
      else if (!d.editable) problems.push(`${f.name}, ${d.label}: it follows the expression ${d.expr} — change that instead.`)
      else if (wrong) problems.push(`${f.name}, ${d.label}: ${wrong}.`)
      else if (f.kind !== 'sketch') {
        if (!more.has(f.id)) more.set(f.id, { id: f.id, name: f.name, numbers: [] })
        more.get(f.id).numbers.push({ id: d.id, label: d.label, value, unit: d.unit })
      } else if (!Number.isFinite(value) || value <= 0 || (d.unit === '°' && value >= 180)) problems.push(`${f.name}, ${d.label}: ${d.unit === '°' ? 'an angle between 0 and 180°' : 'a length above 0'}.`)
      else {
        if (!sketches.has(f.id)) sketches.set(f.id, { id: f.id, name: f.name, dimensions: [] })
        sketches.get(f.id).dimensions.push({ id: d.id, label: d.label, value })
      }
    } else if (e?.type === 'sketch') {
      // A sketch changed piece by piece (sketchedit.js): its steps, played in order.
      const f = tree.features.find((x) => x.id === e.sketch && x.kind === 'sketch')
      if (!f) problems.push(`No sketch ${e.sketch}.`)
      else if (sheets.some((s) => s.id === f.id)) problems.push(`${f.name}: changed twice.`)
      else if (f.status === 'rolled back') problems.push(`${f.name}: it is rolled back.`)
      else {
        try {
          if (checkOps(e.ops).length) sheets.push({ id: f.id, name: f.name, ops: e.ops })
          else problems.push(`${f.name}: nothing changed.`)
        } catch (err) {
          problems.push(`${f.name}: ${err.message}`)
        }
      }
    } else if (e?.type === 'newsketch') {
      // A sketch on a new plane, drawn by hand, and what is made of it (newsketch.js).
      const n = checkNewSketch(e)
      if (typeof n === 'string') problems.push(n)
      else if (adds.filter((a) => a.kind === 'newsketch').length >= MAX_NEW) problems.push(`At most ${MAX_NEW} new sketches at once.`)
      else {
        const taken = new Set([...(tree.features ?? []).map((f) => f.name), ...adds.flatMap((a) => [a.name, a.sketch])])
        adds.push({ kind: 'newsketch', ...n, sketch: freeName('Sketch', taken), name: freeName(n.extrude.op === 'join' ? 'Boss' : 'Cut', taken) })
      }
    } else if (e?.type === 'faces') {
      // Faces of the part itself deleted, or combined into one (faceedits.js).
      const f = checkFaceEdit(e)
      if (typeof f === 'string') problems.push(f)
      else adds.push({ kind: 'faces', ...f, name: freeName(faceEditWord(f), new Set([...(tree.features ?? []).map((x) => x.name), ...adds.flatMap((a) => [a.name, a.sketch])])) })
    } else if (e?.type === 'add' && e.kind === 'face') {
      // A feature off one of the scan's faces (facefeature.js).
      const face = checkFace(e.face)
      if (typeof face === 'string') problems.push(face)
      else {
        const taken = new Set([...(tree.features ?? []).map((f) => f.name), ...adds.map((a) => a.name)])
        let name = faceWord(face)
        for (let k = 2; taken.has(name); k++) name = `${faceWord(face)} (${k})`
        adds.push({ kind: 'face', face, name })
      }
    } else if (e?.type === 'add') {
      // A feature added by hand (the results page's Add a feature): a round or chamfer on the edge through a point, a hole into the face at it.
      const at = Array.isArray(e.at) && e.at.length === 3 && e.at.every(Number.isFinite) ? e.at.map(Number) : null
      const size = Number(e.size)
      const depth = e.depth == null ? null : Number(e.depth)
      if (!ADD_KINDS[e.kind]) problems.push('Add a round, a chamfer or a hole.')
      else if (!at) problems.push('Pick where it goes on the part.')
      else if (!(size > 0) || size > 500) problems.push(`${ADD_KINDS[e.kind].label}: a size above 0 mm.`)
      else if (depth !== null && !(depth > 0)) problems.push('A hole: a depth above 0 mm, or none to drill through.')
      else adds.push({ kind: e.kind, at, size, depth, name: addName(tree, e.kind, size, adds) })
    } else problems.push('An unknown kind of change.')
  }
  const many = parametersRefused(tree, params)
  if (many) problems.push(many)
  for (const s of sheets) if (sketches.has(s.id)) problems.push(`${s.name}: change its dimensions in the sketch or in the list, not in both.`)
  if (problems.length) throw new Error(problems.join(' '))
  return { params, features, ...(more.size ? { more: [...more.values()] } : {}), sketches: [...sketches.values()], sheets, states, adds }
}

/**
 * Make the planned edits in Banana Scan. Each is its own command, so a refusal
 * names the one refused and the rest are not made. Returns a line per edit.
 */
export async function applyEdits(call, plan) {
  const done = []
  /** A number with its unit, where it is a number: an expression is said as it is. */
  const said = (value, unit) => (unit === 'mm' && String(value).trim() !== '' && Number.isFinite(Number(value)) ? `${value} mm` : unit === '°' ? `${value}°` : String(value))
  for (const p of plan.params) {
    await call('reverse_parameter_set', { parameter: p.id, expression: p.expression })
    done.push(`parameter ${p.name} = ${p.unit === 'mm' ? said(p.expression, 'mm') : p.expression}`)
  }
  for (const e of plan.features) {
    const f = (await call('reverse_feature_list', { feature: e.id, detail: 'full' })).json
    await call('reverse_feature_update', { feature: e.id, set: keySet(f, e.value) })
    done.push(`${f.name}: ${keyLabel(f)} ${said(e.value, /angle/.test(keyLabel(f)) ? '°' : 'mm')}`)
  }
  for (const e of plan.more ?? []) {
    const f = (await call('reverse_feature_list', { feature: e.id, detail: 'full' })).json
    await call('reverse_feature_update', { feature: e.id, set: moreSet(f, e.numbers) })
    for (const n of e.numbers) done.push(`${f.name}: ${n.label} ${said(n.value, n.unit)}`)
  }
  for (const s of plan.sketches) {
    const f = (await call('reverse_feature_list', { feature: s.id, detail: 'full' })).json
    const sketch = structuredClone(f.sketch)
    for (const d of s.dimensions) {
      const c = sketch.constraints.find((x) => x.id === d.id)
      if (!c) throw new Error(`${f.name}: its dimension ${d.id} is gone.`)
      c.value = d.value
      done.push(`${f.name}: ${d.label} ${said(d.value, DIMENSION_KINDS[c.kind])}`)
    }
    await call('reverse_feature_update', { feature: s.id, set: { sketch } })
  }
  for (const s of plan.sheets ?? []) {
    try {
      await playOps(call, s.id, s.ops)
    } catch (err) {
      if (isGone(err)) throw err
      throw new Error(`${s.name}: ${err.message}`, { cause: err })
    }
    done.push(`${s.name}: ${opsWords(s.ops)}`)
  }
  // Before what is added: that was picked on the part as these leave it.
  if (plan.states) done.push(...(await applyStates(call, plan.states)))
  // Features added by hand, on the part's one closed body: a round or chamfer on the edge passing within 1 mm of the
  // point, a hole square into the flat face the point is on. One the kernel will not build is taken off and said.
  if (plan.adds?.length) {
    const bodies = (await call('reverse_body_check', {})).json?.bodies ?? []
    const body = bodies.find((b) => b.closed && (Number(b.solids) || 1) >= 1)?.name
    if (!body) throw new Error('The part has no closed body to add a feature to.')
    for (const a of plan.adds) {
      if (a.kind === 'newsketch') {
        done.push(await addNewSketch(call, a, body))
        continue
      }
      if (a.kind === 'faces') {
        done.push(await makeFaceEdit(call, a, bodies.filter((b) => b.closed).map((b) => b.name)))
        continue
      }
      if (a.kind === 'face') {
        const bounds = (await call('reverse_body_describe', { body, edges: false })).json?.bodies?.[0]?.bounds
        const inside = async (points) => (await call('reverse_body_probe', { points, bodies: [body] }).catch(orElse(null)))?.json?.points?.map((p) => p.side === 'inside') ?? null
        const made = []
        try {
          for (const feature of await faceFeatures(a.face, { body, bounds, name: a.name, inside, frameOf: async (plane) => (await call('reverse_plane_describe', { plane })).json, bores: async () => (await call('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }).catch(orElse(null)))?.json?.bodies?.flatMap((b) => b.faceList ?? []) ?? [] })) {
            const r = await call('reverse_feature_add', { feature, detail: 'none' })
            made.push(feature.name)
            if ((r.json?.status ?? 'ok') !== 'ok') throw new Error(r.json?.error ?? 'the kernel refused it')
          }
        } catch (err) {
          if (isGone(err)) throw err
          for (const feature of made.reverse()) await call('reverse_feature_remove', { feature, detail: 'none' }).catch(orElse(null))
          throw new Error(`${a.name} could not be built there: ${err.message}`, { cause: err })
        }
        done.push(`added ${a.name}`)
        continue
      }
      let feature
      if (a.kind === 'hole') {
        const faces = (await call('reverse_body_describe', { body, edges: false, where: { kind: 'plane' } })).json?.bodies?.flatMap((b) => b.faceList ?? [])
        const face = planeFaceAt(faces, a.at)
        if (face === null) throw new Error(`${a.name}: the point picked is not on a flat face of the part — pick the face to drill into.`)
        feature = { kind: 'hole', name: a.name, body, axis: { kind: 'point', face, at: a.at }, radius: a.size / 2, ...(a.depth ? { depth: a.depth } : {}) }
      } else {
        feature = { kind: a.kind, name: a.name, body, edges: [{ through: { at: a.at, within: 1 } }], [ADD_KINDS[a.kind].size]: a.size }
      }
      const r = await call('reverse_feature_add', { feature, detail: 'none' })
      if ((r.json?.status ?? 'ok') !== 'ok') {
        await call('reverse_feature_remove', { feature: a.name, detail: 'none' }).catch(orElse(null))
        throw new Error(`${a.name} could not be built there${r.json?.error ? `: ${r.json.error}` : ''} — ${a.kind === 'hole' ? 'pick a flat face' : 'pick nearer the edge'}, or a smaller size.`)
      }
      done.push(`added ${a.name}${a.kind === 'hole' ? (a.depth ? `, ${a.depth} mm deep` : ', through') : ''}`)
    }
  }
  return done
}
