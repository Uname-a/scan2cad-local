// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Gears (ROADMAP A5): an involute gear read off the scan and built as a gear.
//
// The built-in route draws a gear's teeth as its profiles find them: a
// section's outline stood up, straight, so a helical gear's teeth come out
// as a staircase and a worn or broken tooth as it is. Here the teeth are
// read as the gear they are (Banana Scan's scan.gear: the tooth count, the
// module and pressure angle, the helix, the profile shift, the tip and root
// diameters and the face width) and built as one: each band of teeth
// cleared off the body outside its root circle, and a gear feature joined
// there. The gear's numbers are parameters of the part. A broken tooth on
// the scan is whole on the gear, and the report names it.
//
// Which axis: the coordinate axis the scan repeats round six times or more
// (scan.pattern, cheap), the part being aligned; scan.gear only then, as it
// cuts the scan along its whole length.

/** The coordinate axes a gear is looked for round, the usual first: a part
 *  stands on its flattest side, and a gear's face is that. */
export const GEAR_AXES = ['Z', 'X', 'Y']
/** A repeat round an axis this many times or more, this clearly, may be teeth. */
const TEETH_MIN = 6
const REPEAT_SCORE = 0.6
/** Heights scan.pattern cuts at: its most, so a narrow band is not missed. */
const PATTERN_HEIGHTS = 12
/** How far a gear's flanks may lie from the scan's and still be taken for an
 *  involute gear: twice the tolerance, never under 0.15 mm. A sprocket, a
 *  spline or a ring of bosses reads far over it (0.45 mm for the toothed
 *  ring on the Artec gear's hub, against 0.065 mm for its gear). */
export const gearRmsLimit = (T) => Math.max(2 * T, 0.15)
/** The ring cleared for a gear: from this far inside its root circle (so
 *  the gear and the body overlap there and join) to this far past its tip. */
const CLEAR_IN = 0.05
const CLEAR_OUT = 1
/** The gear built is a ring from this far inside its root circle: joined to
 *  the body there, it fills nothing the body leaves open within (a bore, a
 *  web's recess). */
const RING_UNDER_ROOT = 0.6

/** A gear's end is one of the scan's flat faces square to its axis where
 *  one lies this close to where its teeth were last counted: a chamfer on
 *  the teeth's ends hides them from the count a little before the face. */
const FACE_NEAR = 0.6
/** How far past a gear's ends the band is cleared, so no skin of the body is
 *  left across the tooth spaces (one a micrometre thick stopped the gear from
 *  joining) — at an end where a cut this far beyond it shows next to nothing
 *  outside the root circle, against one as far inside (a larger gear or a
 *  flange standing there is not cut into; a burr, or a tooth's rounded edge,
 *  is not one). */
const CLEAR_ENDS = 0.6
const BEYOND = 1
const BEYOND_SHARE = 0.1

const r4 = (x) => Number(Number(x).toFixed(4)) + 0
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const built = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/**
 * The gears on the scan: the first coordinate axis whose cuts repeat six
 * times or more, read by scan.gear. Returns { axis: 'z' | 'x' | 'y', gears,
 * notInvolute } — gears the ones whose flanks lie within gearRmsLimit(T) of
 * the scan's, notInvolute the bands of teeth that do not — or null.
 */
export async function readGears({ tryCall, T, spans = {}, log = () => {} }) {
  for (const axis of GEAR_AXES) {
    // Cut at PATTERN_HEIGHTS heights over the part's run along the axis
    // (spans.z = [lo, hi]) where it is known; else scan.pattern's own six.
    const span = spans[axis.toLowerCase()]
    const at = span ? Array.from({ length: PATTERN_HEIGHTS }, (_, i) => r4(span[0] + ((i + 0.5) / PATTERN_HEIGHTS) * (span[1] - span[0]))) : undefined
    const p = (await tryCall('scan_pattern', { axis, maxCount: 120, instances: false, ...(at ? { at } : {}) }, { quiet: true }))?.json
    const heights = p?.heights ?? []
    if (!heights.some((h) => h.count >= TEETH_MIN && h.score >= REPEAT_SCORE)) continue
    const g = (await tryCall('scan_gear', { axis }, { quiet: true }))?.json
    const all = g?.gears ?? []
    if (!all.length) continue
    const limit = gearRmsLimit(T)
    const gears = all.filter((x) => x.flankRms <= limit && Math.abs(x.shift) <= SHIFT_MOST)
    // A thread's crests and a hex head can be fitted by flanks of some involute; no gear is cut with such a shift.
    const none = all.filter((x) => x.flankRms <= limit && !(Math.abs(x.shift) <= SHIFT_MOST))
    for (const x of none) log(`What repeats ${x.teeth} times round ${axis}, from ${r4(x.from)} to ${r4(x.to)} mm, is no gear (its profile shift would be ${r4(x.shift)}): left to the profiles`)
    const notInvolute = all.filter((x) => !(x.flankRms <= limit))
    for (const x of notInvolute) log(`Teeth round ${axis}, ${x.teeth} of them from ${r4(x.from)} to ${r4(x.to)} mm: their flanks lie ${x.flankRms} mm from true involutes (over ${limit} mm), left to the profiles`)
    if (gears.length || notInvolute.length) return { axis: axis.toLowerCase(), gears, notInvolute }
  }
  return null
}

/** A profile shift past this is no gear's: cut ones lie within about ±1, read at another pressure angle within 2. */
const SHIFT_MOST = 2

/**
 * A gear's axis as the route's turned axis (profile.js turnedAxis: { axis,
 * center on the next two axes round }): a toothed part's sides are not
 * turned by their normals, but its hub and its web are.
 */
export function gearTurn(read) {
  const axis = 'xyz'.indexOf(read.axis)
  const o = read.gears[0].axis.origin
  return { axis, center: [o[(axis + 1) % 3], o[(axis + 2) % 3]], share: null }
}

/** Whether a point lies on one of the gears' teeth: in its face width, out
 *  past a little inside its root circle. Rounds, chamfers and holes read
 *  there are the teeth's own. */
export const onTeeth = (gears) => (p) =>
  gears.some((g) => {
    const rel = sub(p, g.axis.origin)
    const h = dot(rel, g.axis.dir)
    const out = Math.sqrt(Math.max(0, dot(rel, rel) - h * h))
    return h >= g.from - 0.3 && h <= g.to + 0.3 && out >= g.rootDiameter / 2 - 1
  })

/** The holes that do not lie on a gear's teeth (onTeeth): by the middle of each, its wall seen from `start` to `end`. */
export function holesOffTeeth(holes, gears) {
  const on = onTeeth(gears)
  return holes.filter((h) => !on(h.start.map((v, k) => (v + h.end[k]) / 2)))
}

/** A gear's numbers in words: "34 teeth, module 2.25, 14.5°, 29.32° right hand, shift 1.364". */
export function gearWords(g) {
  const hand = Math.abs(g.helixDeg) < 0.05 ? 'spur' : `${Math.abs(g.helixDeg).toFixed(2)}° ${g.helixDeg > 0 ? 'right' : 'left'} hand`
  const shift = Math.abs(g.shift) >= 0.005 ? `, shift ${g.shift.toFixed(3)}` : ''
  return `${g.teeth} teeth, module ${+g.module.toFixed(4)}${g.standard ? '' : ' (as measured)'}, ${+g.pressureDeg.toFixed(2)}°, ${hand}${shift}`
}

/** What the result and the report keep of a gear read: its numbers, its
 *  face, how close its flanks are, and the teeth found broken (by index,
 *  counted round from tooth 0 at phaseDeg). */
export function gearFields(g) {
  return {
    teeth: g.teeth,
    module: r4(g.module),
    pressureDeg: g.pressureDeg,
    helixDeg: r4(g.helixDeg),
    shift: r4(g.shift),
    tipDiameter: r4(g.tipDiameter),
    rootDiameter: r4(g.rootDiameter),
    width: r4(g.to - g.from),
    flankRms: g.flankRms,
    standard: g.standard?.name ?? null,
    broken: (g.broken ?? []).map((b) => ({ index: b.index, angleDeg: b.angleDeg })),
  }
}

/**
 * The parameters a gear's numbers become, and the gear feature set to
 * follow them: teeth_<tag> (an integer), module_<tag>, pressure_<tag>,
 * helix_<tag> and shift_<tag>. The tip and root diameters stay numbers:
 * they are measured, not named.
 */
export function gearParameterPlan({ name, tag, gear }) {
  const parameters = []
  const exprs = {}
  const add = (field, key, value, what, kind) => {
    const n = `${key}_${tag}`
    parameters.push({ name: n, expression: String(value), kind, comment: `${name}: ${what}` })
    exprs[field] = n
  }
  add('teeth', 'teeth', gear.teeth, 'the tooth count', 'integer')
  add('module', 'module', r4(gear.module), gear.standard ? 'the normal module, mm' : 'the normal module, mm, as measured', 'length')
  add('pressureDeg', 'pressure', r4(gear.pressureDeg), 'the normal pressure angle', 'angle')
  add('helixDeg', 'helix', r4(gear.helixDeg), 'the helix angle, plus a right hand', 'angle')
  add('shift', 'shift', r4(gear.shift), 'the profile shift coefficient', 'number')
  return { parameters, updates: [{ feature: name, set: { exprs } }] }
}

/**
 * A gear with its ends on the scan's flat faces where they lie close
 * (levels: their heights along the axis), and how far past each end its
 * band is to be cleared: { ...gear, clearFrom, clearTo }.
 */
export async function gearFaces({ tryCall, gear, levels = [] }) {
  const near = (h) => levels.reduce((m, x) => (Math.abs(x - h) <= FACE_NEAR && (m === null || Math.abs(x - h) < Math.abs(m - h)) ? x : m), null) ?? h
  const from = r4(near(gear.from))
  const to = r4(near(gear.to))
  const g = to - from > 0.5 ? { ...gear, from, to } : { ...gear }
  // How much outline a cut beyond the end has outside the root circle, against one as far inside.
  // By cuts, not the scan's points: a reduced scan has none along a flat tooth between its ends.
  const open = async (end, out1) => {
    const cuts = (await tryCall('scan_pattern', { axis: { origin: g.axis.origin, dir: g.axis.dir }, at: [r4(end - out1 * BEYOND), r4(end + out1 * BEYOND)], radius: { min: r4(g.rootDiameter / 2 + 0.3) }, instances: false }, { quiet: true }))?.json?.heights
    const [teeth, beyond] = (cuts ?? []).map((c) => c.length)
    return teeth > 0 && beyond < BEYOND_SHARE * teeth
  }
  return {
    ...g,
    clearFrom: (await open(g.from, -1)) ? CLEAR_ENDS : 0,
    clearTo: (await open(g.to, 1)) ? CLEAR_ENDS : 0,
  }
}

/**
 * One gear put on the body: the band of teeth the profiles drew cleared off
 * it outside the root circle (a ring of two circles on the plane square to
 * the axis at the face's start, stood up over the face width — and past its
 * ends by clearFrom and clearTo — and cut), and
 * the gear joined there. Features are named after `name`: "<name> ring"
 * (the sketch), "<name> clear" (the ring stood up), "<name> cleared" (the
 * cut) and name (the gear). Returns { features }, or { refused } with
 * what the engine said — the caller takes the part back to its checkpoint.
 */
export async function gearOnto({ tryCall, body, axis, gear, name }) {
  const plane = { kind: 'world', axis, offset: r4(gear.from) }
  const frame = (await tryCall('reverse_plane_describe', { plane }, { quiet: true }))?.json
  if (!frame?.basisU || !frame?.basisV || !Array.isArray(frame.origin)) return { refused: 'its plane could not be read' }
  // A step that did not build, and why.
  let refused = null
  const step = async (feature) => {
    const r = await tryCall('reverse_feature_add', { feature, detail: 'none' }, { quiet: true })
    if (!built(r)) refused = `${feature.name}: ${r?.json?.failed?.[0]?.message ?? r?.json?.message ?? 'refused'}`
    return !refused
  }
  const rel = sub(gear.axis.origin, frame.origin)
  const c = [r4(dot(rel, frame.basisU)), r4(dot(rel, frame.basisV))]
  const inner = r4(gear.rootDiameter / 2 - CLEAR_IN)
  const outer = r4(gear.tipDiameter / 2 + CLEAR_OUT)
  // The plane's normal may face against the axis: the width turned with it.
  const width = r4(gear.to - gear.from)
  const along = Array.isArray(frame.normal) && dot(frame.normal, gear.axis.dir) < 0 ? -1 : 1
  const features = [`${name} ring`, `${name} clear`, `${name} cleared`, name]
  const ring = { entities: [{ kind: 'circle', c, r: inner }, { kind: 'circle', c, r: outer }], infer: false }
  if (!(await step({ kind: 'sketch', name: features[0], plane, sketch: ring }))) return { refused }
  const mid = (inner + outer) / 2
  const clear = { kind: 'extrude', name: features[1], sketchId: features[0], regions: [{ at: [r4(c[0] + mid), c[1]] }], extent: { kind: 'distance', from: r4(-along * (gear.clearFrom ?? 0)), to: r4(along * (width + (gear.clearTo ?? 0))) }, op: 'new' }
  if (!(await step(clear))) return { refused }
  if (!(await step({ kind: 'boolean', name: features[2], op: 'cut', body, tool: features[1] }))) return { refused }
  const feature = {
    kind: 'gear',
    name,
    teeth: gear.teeth,
    module: gear.module,
    pressureDeg: gear.pressureDeg,
    helixDeg: gear.helixDeg,
    shift: gear.shift,
    tipDiameter: gear.tipDiameter,
    rootDiameter: gear.rootDiameter,
    origin: gear.axis.origin,
    dir: gear.axis.dir,
    zeroDir: gear.axis.zeroDir,
    from: gear.from,
    to: gear.to,
    phaseDeg: gear.phaseDeg,
    bore: r4(gear.rootDiameter - 2 * RING_UNDER_ROOT),
    op: 'join',
    target: body,
  }
  if (!(await step(feature))) return { refused }
  return { features }
}

/**
 * Each gear read put on the body (gearOnto), its numbers made parameters
 * (gearParameterPlan), and kept only where the part fits the scan as well as
 * it did, within half a point — the teeth as built against the teeth as the
 * profiles drew them; otherwise taken back from a checkpoint. Returns
 * { made: [{ name, features, words, gear, withinT, parameters }], withinT }.
 */
export async function gearsOnto({ tryCall, body, read, T, withinT, score, log = () => {} }) {
  const made = []
  let now = withinT
  for (let i = 0; i < read.gears.length; i++) {
    const gear = read.gears[i]
    const n = read.gears.length > 1 ? ` ${i + 1}` : ''
    const name = `Gear${n}`
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) break
    const put = await gearOnto({ tryCall, body, axis: read.axis, gear, name })
    const after = put.features ? await score() : -1
    if (!put.features || after < now - 0.5) {
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      log(put.features ? `${name} taken back: the part would fit the scan less well, ${after}% within ±${T} mm against ${now}%` : `${name} would not build on the part, left to the profiles: ${put.refused}`)
      continue
    }
    const plan = gearParameterPlan({ name, tag: `gear${n.trim()}`, gear })
    let parameters = []
    if (await tryCall('reverse_parameter_add', { parameters: plan.parameters }, { quiet: true })) {
      const u = (await tryCall('reverse_feature_update', { features: plan.updates, detail: 'none' }, { quiet: true }))?.json
      if (u && !u.stopped && (u.updated ?? []).every((x) => x.status === 'ok')) parameters = plan.parameters.map((p) => p.name)
      else {
        log(`${name} left on its numbers: ${JSON.stringify(u ?? 'refused').slice(0, 300)}`)
        if (u) await tryCall('history_undo', {}, { quiet: true })
        await tryCall('history_undo', {}, { quiet: true })
      }
    }
    log(`${name}: ${gearWords(gear)}; tip Ø${r4(gear.tipDiameter)}, root Ø${r4(gear.rootDiameter)}, ${r4(gear.to - gear.from)} mm wide; its flanks ${gear.flankRms} mm from the scan's (rms); the part ${now}% → ${after}% within ±${T} mm`)
    made.push({ name, features: put.features, words: gearWords(gear), gear, withinT: after, parameters })
    now = after
  }
  return { made, withinT: now }
}

/**
 * The gears on the body the part comes out best on, of hosts ([{ axis,
 * withinT }], the turned body first): put on each in turn, the part taken
 * back between from a checkpoint (the features and parameters keep one set
 * of names), and on the best again where that was not the last. scoreOf(body)
 * gives the share within T. Returns { host, made, withinT } or null.
 */
export async function gearsOnBest({ tryCall, hosts, read, T, scoreOf, log = () => {} }) {
  const put = (host, say) => gearsOnto({ tryCall, body: `Body ${host.axis}`, read, T, withinT: host.withinT, score: () => scoreOf(`Body ${host.axis}`), log: say })
  if (hosts.length === 1) {
    const g = await put(hosts[0], log)
    return g.made.length ? { host: hosts[0], ...g } : null
  }
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return null
  let best = null
  let on = null
  for (const host of hosts) {
    if (on) await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    const g = await put(host, log)
    on = { host, ...g }
    if (g.made.length && (!best || g.withinT > best.withinT)) best = on
  }
  if (best === on || !on) return best
  await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
  if (!best) return null
  const again = await put(best.host, () => {})
  return again.made.length ? { host: best.host, ...again } : null
}
