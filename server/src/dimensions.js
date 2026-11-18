// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's part made editable as a designer's would be: each
// fitted sketch dimensioned (a line's length, an arc's radius, a circle's
// diameter, as measured to 0.01 mm), and the part's main sizes — each
// extrude's length, each round's radius — named parameters that the features
// follow. Then the Features list on the results page has numbers to change,
// with or without an AI model.
//
// Nothing here moves the part by more than the rounding: a dimension at the
// measured value holds the piece where the scan put it. A sketch the
// dimensions would over-define, or a feature that would not build on its
// parameter, is put back as it was.

const DECIMALS = 2
const MIN_LINE_MM = 0.05
const round = (x) => Number(x.toFixed(DECIMALS))
const DIMENSIONED = new Set(['length', 'radius', 'diameter'])

/**
 * The dimensions a fitted sketch gets: one per piece not dimensioned yet —
 * a line's length, an arc's radius, a circle's diameter — numbered from the
 * sketch's next free id. sketch: { entities, constraints, nextId }.
 */
export function sketchDimensions(sketch) {
  const done = new Set((sketch?.constraints ?? []).filter((c) => DIMENSIONED.has(c.kind)).map((c) => c.entity))
  let id = Number(sketch?.nextId) || 1 + Math.max(0, ...(sketch?.entities ?? []).map((e) => e.id), ...(sketch?.constraints ?? []).map((c) => c.id ?? 0))
  const out = []
  for (const e of sketch?.entities ?? []) {
    if (done.has(e.id) || e.construction) continue
    if (e.kind === 'line') {
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])
      if (L >= MIN_LINE_MM) out.push({ id: id++, kind: 'length', entity: e.id, value: round(L) })
    } else if (e.kind === 'arc' && e.r > 0) out.push({ id: id++, kind: 'radius', entity: e.id, value: round(e.r) })
    else if (e.kind === 'circle' && e.r > 0) out.push({ id: id++, kind: 'diameter', entity: e.id, value: round(2 * e.r) })
  }
  return out
}

/**
 * The parameters for the part's main sizes and the features that follow
 * them: extrudes [{ feature, axis, value }] → len_<axis>; rounds
 * [{ feature, radius, edges }] → r_round (one) or r_round1… (several,
 * smallest first).
 */
export function parameterPlan({ extrudes = [], fillets = [] }) {
  const parameters = []
  const updates = []
  for (const x of extrudes) {
    if (!(x.value > 0)) continue
    const name = `len_${x.axis}`
    parameters.push({ name, expression: String(round(x.value)), comment: `${x.feature}: its profile extruded ${round(x.value)} mm along ${x.axis.toUpperCase()}, the scan's span` })
    updates.push({ feature: x.feature, set: { exprs: { 'extent.total': name } } })
  }
  const rounds = fillets.filter((f) => f.radius > 0).sort((a, b) => a.radius - b.radius)
  rounds.forEach((f, i) => {
    const name = rounds.length === 1 ? 'r_round' : `r_round${i + 1}`
    parameters.push({ name, expression: String(round(f.radius)), comment: `${f.feature}: ${f.edges} edge${f.edges === 1 ? '' : 's'}, the radius read off the scan` })
    updates.push({ feature: f.feature, set: { exprs: { radius: name } } })
  })
  return { parameters, updates }
}

/**
 * Dimension the kept sketches and give the main sizes parameters, on the
 * part open in the engine. Returns { sketches: [{ sketch, dimensions } |
 * { sketch, left: why }], parameters: [names] }.
 */
export async function dimensionPart({ tryCall, log = () => {}, sketches = [], extrudes = [], fillets = [], maxEdits = 12 }) {
  const out = { sketches: [], parameters: [] }
  for (const name of sketches) {
    const sketch = (await tryCall('reverse_feature_list', { feature: name, detail: 'full' }, { quiet: true }))?.json?.sketch
    const dims = sketchDimensions(sketch)
    if (!dims.length) continue
    // All at once, as most sketches take them; where they over-define it (a
    // profile whose every side is held level, upright or at an angle has two
    // lengths too many round each loop), in halves, the ones that would leave
    // it defined twice over left off.
    // At most maxEdits edits a sketch: each rebuilds the part, and a stacked part's tree is long.
    let kept = 0
    let why = null
    let edits = 0
    const add = async (group) => {
      if (edits++ >= maxEdits) return
      const r = (await tryCall('reverse_sketch_edit', { sketch: name, add: { constraints: group }, detail: 'brief' }, { quiet: true }))?.json
      const solve = r?.solve
      if (r && (r.feature?.status ?? r.status) === 'ok' && solve?.ok !== false && !(solve?.redundant > 0)) {
        kept += group.length
        return
      }
      // Over-defined, or the part would not build on it: back as it was.
      if (r) await tryCall('history_undo', {}, { quiet: true })
      why ??= !r ? 'refused' : solve?.redundant > 0 ? 'the dimensions would over-define it' : 'it would not solve'
      if (group.length > 1 && r) {
        const half = Math.ceil(group.length / 2)
        await add(group.slice(0, half))
        await add(group.slice(half))
      }
    }
    await add(dims)
    if (kept) {
      out.sketches.push({ sketch: name, dimensions: kept, ...(kept < dims.length ? { over: dims.length - kept } : {}) })
      continue
    }
    out.sketches.push({ sketch: name, left: why })
    log(`${name}: left without dimensions (${why})`)
  }
  const plan = parameterPlan({ extrudes, fillets })
  if (plan.parameters.length && (await tryCall('reverse_parameter_add', { parameters: plan.parameters }, { quiet: true }))) {
    const u = (await tryCall('reverse_feature_update', { features: plan.updates, detail: 'none' }, { quiet: true }))?.json
    const ok = u && !u.stopped && (u.updated ?? []).every((x) => x.status === 'ok')
    if (ok) out.parameters = plan.parameters.map((p) => p.name)
    else {
      // A feature that would not build on its parameter: the features as they
      // were, and the parameters taken off again — a parameter that drives
      // nothing is clutter. Two undo steps: the update (when it was made), the parameters.
      if (u) await tryCall('history_undo', {}, { quiet: true })
      await tryCall('history_undo', {}, { quiet: true })
      log('The features were left on their own numbers: one would not build on its parameter')
    }
  }
  const dims = out.sketches.reduce((n, s) => n + (s.dimensions ?? 0), 0)
  const said = [dims ? `${dims} sketch dimension${dims === 1 ? '' : 's'}` : '', out.parameters.length ? `parameters ${out.parameters.join(', ')}` : ''].filter(Boolean)
  if (said.length) log(`Dimensioned the profile: ${said.join(', ')}`)
  return out
}
