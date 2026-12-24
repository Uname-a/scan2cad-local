// SPDX-License-Identifier: AGPL-3.0-only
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
// cuts the scan along its whole length. A gear with whole teeth gone may not
// repeat round that axis at all: where no gear came of it, its teeth are
// counted from their spacing round an axis of their own (gearteeth.js).

import { countTeeth } from './gearteeth.js'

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
 * The gears on the scan, as gearsByRepeat reads them; where that finds none, one with teeth gone (gearsWithGaps), or what the
 * first reading said. Snapped teeth can also leave the first reading in pieces, counted at some heights and not at others (a
 * helical gear with two gone, half its face): the second is taken there where it has more of the face.
 */
export async function readGears(args) {
  const read = await gearsByRepeat(args)
  if (read?.gears.length && !inPieces(read)) return read
  const gaps = await gearsWithGaps(args)
  return gaps && faceOf(gaps) > faceOf(read) ? gaps : read
}
const faceOf = (read) => (read?.gears ?? []).reduce((w, g) => w + g.to - g.from, 0)
/** Whether teeth snapped off, and the band they stood in came out as several. */
const inPieces = ({ gears, notInvolute }) => gears.length + notInvolute.length > 1 && gears.some((g) => (g.broken ?? []).some((b) => b.tipShort >= (SNAPPED_SHARE * (g.tipDiameter - g.rootDiameter)) / 2))

/**
 * The gears whose teeth are all there, or near it: the first coordinate axis whose cuts repeat six
 * times or more, read by scan.gear. Returns { axis: 'z' | 'x' | 'y', gears,
 * notInvolute } — gears the ones whose flanks lie within gearRmsLimit(T) of
 * the scan's, notInvolute the bands of teeth that do not; rim: true where
 * the teeth repeat at its rim alone — or null. With no gear on any axis,
 * splines: the teeth that lie near involutes and are a spline's.
 */
async function gearsByRepeat({ tryCall, T, spans = {}, log = () => {} }) {
  let splined = null
  for (const axis of GEAR_AXES) {
    // Cut at PATTERN_HEIGHTS heights over the part's run along the axis
    // (spans.z = [lo, hi]) where it is known; else scan.pattern's own six.
    const span = spans[axis.toLowerCase()]
    const at = span ? Array.from({ length: PATTERN_HEIGHTS }, (_, i) => r4(span[0] + ((i + 0.5) / PATTERN_HEIGHTS) * (span[1] - span[0]))) : undefined
    const p = (await tryCall('scan_pattern', { axis, maxCount: 120, instances: false, ...(at ? { at } : {}) }, { quiet: true }))?.json
    const heights = p?.heights ?? []
    const toothed = (list) => list.find((h) => h.count >= TEETH_MIN && h.score >= REPEAT_SCORE)
    let radius
    if (!toothed(heights)) {
      // A gear's few windows or spokes are what repeats over the whole of a cut: its teeth are looked for at its rim alone.
      radius = heights.some((h) => h.count >= 2 && h.score >= REPEAT_SCORE) ? await rimOf({ tryCall, axis, at, spans, toothed }) : null
      if (!radius) continue
    }
    const all = []
    for (const x of (await tryCall('scan_gear', { axis, ...(radius ? { radius } : {}) }, { quiet: true }))?.json?.gears ?? []) {
      // The same band about its teeth's own axis, the cuts read from this radius out.
      const readFrom = async (min) => (await tryCall('scan_gear', { axis: { origin: x.axis.origin, dir: x.axis.dir }, from: x.from, to: x.to, teeth: x.teeth, radius: { min } }, { quiet: true }))?.json?.gears?.[0]
      all.push(await clearOfFeet(x, readFrom))
    }
    if (!all.length) continue
    const limit = gearRmsLimit(T)
    const near = all.filter((x) => x.flankRms <= limit)
    const gears = near.filter((x) => !whyNoGear(x, T))
    const none = near.filter((x) => !gears.includes(x))
    for (const x of none) log(`What repeats ${x.teeth} times round ${axis}, from ${r4(x.from)} to ${r4(x.to)} mm, is no gear (${whyNoGear(x, T)}): left to the profiles`)
    const notInvolute = all.filter((x) => !(x.flankRms <= limit))
    for (const x of notInvolute) log(`Teeth round ${axis}, ${x.teeth} of them from ${r4(x.from)} to ${r4(x.to)} mm: their flanks lie ${x.flankRms} mm from true involutes (over ${limit} mm), left to the profiles`)
    if (gears.length || notInvolute.length) return { axis: axis.toLowerCase(), gears, notInvolute, ...(radius ? { rim: true } : {}) }
    // No gear on any axis: these are built as splines (splines.js). Six with a shift no gear has are a hex head.
    const splines = none.filter((x) => Math.abs(x.shift) <= SHIFT_MOST || x.teeth > TEETH_MIN)
    if (splines.length) splined ??= { axis: axis.toLowerCase(), gears: [], notInvolute: [], splines }
  }
  return splined
}

/** Across a gear the scan is about as wide as it is deep, teeth gone or not: the lesser at least this share of the other. */
const ROUND_SHARE = 0.75
/** Halvings of the step between two cuts at each end of a band of teeth. */
const END_HALVINGS = 4
/** A gear's teeth stand this many modules high at least, a stub gear's too (1.8); a spline's 1 to 1.5. */
const HEIGHT_LEAST = 1.6
/** And they reach this many modules past the line where a tooth is as wide as the gap beside it: a gear's 1, a stub gear's 0.8; a spline's mostly under 0.7. */
const REACH_LEAST = 0.75
/** Teeth that reach less than this are no gear's however high they stand: a spline's with deep straight sides (SAE's 16, read high up: 1.65 modules, 0.29). */
const REACH_NONE = 0.5
/** Straight sides lie this far off involutes at least, read whole, as a share of the teeth's height: made splines 0.023 to 0.045, a cam belt's wheel scanned 0.009. */
const STRAIGHT_RMS_SHARE = 0.015
/** Straight sides read as involutes come out with a profile shift under this; a gear with one is as high as any. */
const SHIFT_LOW = -0.4
/** Counted by its gaps, a gear has to be a clearer one: its flanks within this share of its teeth's height (a knurl's low teeth lie near any flank), its teeth no lower and no higher than this, in modules. */
const GAPPED_RMS_SHARE = 0.04
const GAPPED_HEIGHT = [HEIGHT_LEAST, 3]

/**
 * The gears that have lost whole teeth: along each axis the scan is about as wide as deep across, cuts at PATTERN_HEIGHTS
 * heights have their teeth counted round their own tip circle (gearteeth.js), and a band of cuts with one count is read by
 * scan.gear, given that axis, that count and the band's ends. Kept only where the engine finds the same teeth gone and the
 * flanks are a gear's. Returns as readGears does, or null: anything not sure is left as it was.
 */
async function gearsWithGaps({ tryCall, T, spans = {}, log = () => {} }) {
  for (const axis of GEAR_AXES) {
    const i = GEAR_AXES_XYZ.indexOf(axis)
    const span = spans[axis.toLowerCase()]
    const [u, v] = [1, 2].map((k) => spans['xyz'[(i + k) % 3]]).map((s) => (s ? s[1] - s[0] : NaN))
    if (!span || !(Math.min(u, v) >= ROUND_SHARE * Math.max(u, v))) continue
    // The cuts are for this reading alone: taken off again after.
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    const bands = await toothedBands({ tryCall, i, lo: span[0], hi: span[1] })
    if (mark) await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    const gears = []
    for (const b of bands) {
      const dir = [0, 0, 0]
      dir[i] = 1
      const readFrom = async (min) => (await tryCall('scan_gear', { axis: { origin: b.origin, dir }, from: r4(b.from), to: r4(b.to), teeth: b.teeth, radius: { min } }, { quiet: true }))?.json?.gears?.[0]
      // Nothing under the root circle: a tooth that broke out some of the rim with it would be read as the teeth's roots.
      const whole = await readFrom(r4(b.root - 0.1 * (b.tip - b.root)))
      const g = whole ? await clearOfFeet(whole, readFrom) : whole
      const said = `${b.teeth} teeth round ${axis}, from ${r4(b.from)} to ${r4(b.to)} mm, ${b.teeth - b.standing} of them gone or damaged`
      const no = whyNotGear(g, b, T)
      if (no) log(`${said}, are not read as a gear: ${no}`)
      else {
        log(`${said}: counted from the spacing of the others round their own axis, ${r4(Math.hypot(...b.origin))} mm from the scan's`)
        gears.push(g)
      }
    }
    if (gears.length) return { axis: axis.toLowerCase(), gears, notInvolute: [] }
  }
  return null
}
const GEAR_AXES_XYZ = ['X', 'Y', 'Z']

/** The flanks read again from this share of the teeth's height up, and from the next where the first was still too low. */
const FLANK_FLOORS = [0.2, 0.4]
/** A second reading is taken where its flanks lie this much closer, as a share of the first's. */
const FLANK_CLOSER = 0.7
/** The engine takes a tooth's flank from this share of the height it is given, and names no base circle above that. */
const FLANK_LOW = 0.2

/**
 * A gear by its flanks above the base circle alone, where they lie closer to involutes than the whole teeth do. With 26
 * teeth or fewer the base circle of a 20° gear lies more than a fifth of the teeth's height above their roots; what is
 * under it is no involute, and the engine, which takes the flanks from that fifth up and names no base circle higher,
 * called one of 18 teeth 25°, 0.11 mm off, where it is 20° and 0.01, and one of 12 no gear at all. A gear whose base
 * circle is read well under that is an involute all the way down, and is left as it was read. whole: the first reading;
 * readFrom(radius): the same teeth read from that radius out.
 */
async function clearOfFeet(whole, readFrom) {
  const root = whole.rootDiameter / 2
  const height = whole.tipDiameter / 2 - root
  if (whole.baseDiameter / 2 <= root + (FLANK_LOW / 2) * height) return whole
  let best = whole
  for (const share of FLANK_FLOORS) {
    const upper = await readFrom(r4(root + share * height))
    if (!upper) break
    best = flanksAlone(best, upper)
    // Its base circle lies under the flanks it was read from: nothing of the feet is in it.
    if (upper.baseDiameter / 2 < root + (share + FLANK_LOW * (1 - share)) * height) break
  }
  return best
}

/** The two readings of clearOfFeet as one: the upper where its flanks lie enough closer; the roots and how short each broken tooth is stay the whole reading's. */
function flanksAlone(whole, upper) {
  if (!upper || !(upper.flankRms < FLANK_CLOSER * whole.flankRms)) return whole
  const pitch = 360 / whole.teeth
  const apart = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180)
  const height = (whole.tipDiameter - whole.rootDiameter) / 2
  const broken = (upper.broken ?? []).map((b) => ({ ...b, tipShort: (whole.broken ?? []).find((w) => apart(w.angleDeg, b.angleDeg) < pitch / 2)?.tipShort ?? Math.min(b.tipShort, height) }))
  return { ...upper, rootDiameter: whole.rootDiameter, broken, wholeRms: whole.wholeRms ?? whole.flankRms }
}

/** Why teeth counted by their spacing (gearteeth.js) are no gear by the engine's reading of them; null where they are one. */
function whyNotGear(g, { teeth, gone }, T) {
  if (!g || g.teeth !== teeth) return 'their flanks could not be read'
  const height = (g.tipDiameter - g.rootDiameter) / 2
  const limit = Math.min(gearRmsLimit(T), GAPPED_RMS_SHARE * height)
  if (!(g.flankRms <= limit)) return `their flanks lie ${g.flankRms} mm from true involutes (over ${r4(limit)} mm)`
  if (!(Math.abs(g.shift) <= SHIFT_MOST)) return `the profile shift would be ${r4(g.shift)}`
  if (!(height >= GAPPED_HEIGHT[0] * g.module && height <= GAPPED_HEIGHT[1] * g.module)) return `they stand ${r4(height / g.module)} modules high`
  const spline = whyNoGear(g, T)
  if (spline) return spline
  const snapped = (g.broken ?? []).filter((b) => b.tipShort >= SNAPPED_SHARE * height).length
  if (snapped < gone || (g.broken ?? []).length > teeth / 3) return `${gone} places have no tooth, and ${snapped} are read as snapped`
  return null
}

/** The bands of teeth along axis i from lo to hi: [{ from, to, origin, teeth, standing, gone, tip, root }], the origin on the teeth's own axis. */
async function toothedBands({ tryCall, i, lo, hi }) {
  const across = ['YZ', 'XZ', 'XY'][i]
  const at = async (h) => {
    const id = (await tryCall('section_cut', { across, offset: r4(h), name: 'Gear teeth' }, { quiet: true }))?.json?.section?.id
    const got = id ? (await tryCall('section_get', { section: id, limit: 50000 }, { quiet: true }))?.json : null
    if (!got?.plane || !got.chains) return { h }
    const n = countTeeth(got.chains.filter((c) => Array.isArray(c.sheet)).map((c) => ({ points: c.sheet, closed: c.closed })))
    if (!n) return { h }
    const { origin, basisU, basisV } = got.plane
    const p = [0, 1, 2].map((k) => origin[k] + n.center[0] * basisU[k] + n.center[1] * basisV[k])
    p[i] = 0
    return { h, ...n, origin: p }
  }
  const step = (hi - lo) / PATTERN_HEIGHTS
  const cuts = []
  for (let k = 0; k < PATTERN_HEIGHTS; k++) cuts.push(await at(lo + (k + 0.5) * step))
  // The end of the teeth between a cut with them and a place without, or the part's own end.
  const edge = async (inside, outside, teeth) => {
    for (let k = 0; k < END_HALVINGS; k++) {
      const m = (inside + outside) / 2
      if ((await at(m)).teeth === teeth) inside = m
      else outside = m
    }
    return (inside + outside) / 2
  }
  const bands = []
  for (let a = 0, b; a < cuts.length; a = b + 1) {
    b = a
    const { teeth } = cuts[a]
    if (!teeth) continue
    // One cut that misses the count between two that agree is a flaw in the scan there, not the end of the teeth.
    while (cuts[b + 1]?.teeth === teeth || (!cuts[b + 1]?.teeth && cuts[b + 2]?.teeth === teeth)) b++
    const same = cuts.slice(a, b + 1).filter((c) => c.teeth === teeth)
    // All of them standing: read by its repeats, or no gear by them.
    if (same.every((c) => c.standing === teeth)) continue
    // A band one cut wide: a second within it says the same, or it is chance.
    for (const by of same.length > 1 ? [] : [-0.25, 0.25]) {
      const more = await at(cuts[a].h + by * step)
      if (more.teeth === teeth) same.push(more)
    }
    if (same.length < 2) continue
    const mid = (f) => same.map(f).sort((x, y) => x - y)[same.length >> 1]
    const from = await edge(cuts[a].h, cuts[a - 1]?.h ?? lo, teeth)
    const to = await edge(cuts[b].h, cuts[b + 1]?.h ?? hi, teeth)
    // One gap read as damage in one cut and as nothing in another: the least all of them say.
    bands.push({ from, to, teeth, origin: [0, 1, 2].map((k) => r4(mid((c) => c.origin[k]))), standing: mid((c) => c.standing), gone: Math.min(...same.map((c) => c.gone)), tip: mid((c) => c.tip), root: mid((c) => c.root) })
  }
  return bands
}

/** The shares of a part's outer radius its rim is looked for outside of. */
const RIM_SHARES = [0.72, 0.8]

/** The rim of a part whose teeth repeat there and not over the whole cut: { min } for scan_gear's radius, or null. Never so far out that the teeth's roots are missed. */
async function rimOf({ tryCall, axis, at, spans, toothed }) {
  const out = ['x', 'y', 'z'].filter((a) => a !== axis.toLowerCase()).map((a) => spans[a])
  if (!out.every(Array.isArray)) return null
  const outer = Math.max(...out.flat().map(Math.abs))
  // Round about the axis, as a gear's outline is: both its spans the same and centred.
  if (out.flat().some((v) => Math.abs(Math.abs(v) - outer) > 0.04 * outer)) return null
  for (const share of RIM_SHARES) {
    const min = r4(share * outer)
    const h = toothed((await tryCall('scan_pattern', { axis, maxCount: 120, instances: false, radius: { min }, ...(at ? { at } : {}) }, { quiet: true }))?.json?.heights ?? [])
    if (h && (h.count - 2.5) / (h.count + 2) > share) return { min }
  }
  return null
}

/** A profile shift past this is no gear's: cut ones lie within about ±1, read at another pressure angle within 2. */
const SHIFT_MOST = 2

/**
 * Why teeth whose flanks lie on involutes are no gear's all the same; null where nothing says so. A thread's crests and a
 * hex head can be fitted by flanks of some involute, with a shift no gear is cut with. A spline's flanks lie close to one
 * too: its teeth end near the middle of a gear's, or, where its sides are straight and lie off the involutes when read whole,
 * they are low, reach less than a gear's or read as a gear's cut far in. Low alone says nothing: a gear whose gaps the
 * scanner did not see to the bottom of is low too, and its tips stand as far out as any gear's. Nor does low with a short
 * reach where the flanks lie on involutes from root to tip: a cam belt's wheel is built as it was scanned, 0.02 mm off.
 * T: the part's tolerance.
 */
function whyNoGear(g, T) {
  if (!(Math.abs(g.shift) <= SHIFT_MOST)) return `its profile shift would be ${r4(g.shift)}`
  const high = (g.tipDiameter - g.rootDiameter) / 2 / g.module
  const middle = (g.teeth * g.module) / (2 * Math.cos((g.helixDeg * Math.PI) / 180)) + g.shift * g.module
  const reach = (g.tipDiameter / 2 - middle) / g.module
  const straight = (g.wholeRms ?? g.flankRms) > STRAIGHT_RMS_SHARE * high * g.module
  const low = high < HEIGHT_LEAST
  const spline = reach < REACH_NONE || (straight && ((reach < REACH_LEAST && (low || g.flankRms > T)) || (low && g.shift < SHIFT_LOW)))
  return spline ? `its teeth stand ${high.toFixed(2)} modules high and reach ${reach.toFixed(2)} past their middle line, as a spline's do` : null
}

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

/** An opening within a gear smaller than this is scatter, mm². */
const OPENING_MM2 = 4
/** A bore this much larger than its circle has a keyway. */
const KEYWAY_SHARE = 1.012
/** How far inside the root circle an opening ends, mm. */
const OPENING_IN = 0.3

const areaOf = (p) => Math.abs(p.reduce((t, [x, y], i) => t + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0)) / 2

/** Whether a point lies within a closed run of points. */
function inLoop(p, [x, y]) {
  let odd = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]
    const [xj, yj] = p[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd
  }
  return odd
}

/** A point within a closed run of points: half way through it across its middle. */
function pointIn(p) {
  const ys = p.map((q) => q[1])
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-6
  const xs = p
    .flatMap((q, i) => {
      const n = p[(i + 1) % p.length]
      return q[1] > y !== n[1] > y ? [q[0] + ((n[0] - q[0]) * (y - q[1])) / (n[1] - q[1])] : []
    })
    .sort((m, n) => m - n)
  return [(xs[0] + xs[1]) / 2, y]
}

/**
 * The openings through a gear along its axis that a turned hub does not have: the windows between its spokes, and its bore
 * where it has a keyway — of a section's chains (section.get: index, closed, sheet points) those closed within the root
 * circle. center: the gear's on the sheet. Returns [{ index, kind: 'window' | 'keyway', inside, min, max, area }]; inside is a
 * point of the opening. One with a chain within it (a boss standing in a window) is left out.
 */
export function openingsOf(chains, { center, rootR }) {
  const within = []
  for (const c of chains ?? []) {
    const p = c.sheet
    if (!c.closed || !Array.isArray(p) || p.length < 8) continue
    const r = p.map(([x, y]) => Math.hypot(x - center[0], y - center[1]))
    const area = areaOf(p)
    if (Math.max(...r) > rootR - OPENING_IN || !(area >= OPENING_MM2)) continue
    const [u, v] = [0, 1].map((k) => [Math.min(...p.map((q) => q[k])), Math.max(...p.map((q) => q[k]))])
    within.push({ p, near: Math.min(...r), opening: { index: c.index, min: [u[0], v[0]], max: [u[1], v[1]], area } })
  }
  return within
    .filter((o) => !within.some((q) => q !== o && inLoop(o.p, q.p[0])))
    .flatMap(({ p, near, opening }) => {
      if (!inLoop(p, center)) return [{ ...opening, kind: 'window', inside: pointIn(p) }]
      // The bore's own circle: the nearest of it, which a keyway leaves alone.
      const own = Math.PI * near * near
      return opening.area > KEYWAY_SHARE * own && opening.area < 1.6 * own ? [{ ...opening, kind: 'keyway', inside: [...center] }] : []
    })
}

/** Whether another cut shows the same opening: its box within a tenth of its size, its area within an eighth. */
export const sameOpening = (a, b) => {
  const s = 0.1 * Math.max(a.max[0] - a.min[0], a.max[1] - a.min[1]) + 0.2
  return [0, 1].every((k) => Math.abs(a.min[k] - b.min[k]) <= s && Math.abs(a.max[k] - b.max[k]) <= s) && Math.abs(a.area - b.area) <= 0.125 * Math.max(a.area, b.area)
}

/**
 * The gear's windows and keyway cut through the body, read off the scan at three heights across its axis and kept where the
 * part fits the scan better: { features, windows, keyway, withinT } or null. fit(name, section, chains): those chains of a
 * section fitted as a sketch and listed whole; picks(regions): them as an extrude takes them.
 */
export async function cutOpenings({ tryCall, body, gear, across, ends, withinT, scoreOf, fit, picks, log = () => {} }) {
  const { lo, hi } = ends
  // Within the gear's own band.
  const cuts = []
  for (const [i, k] of [0.5, 0.2, 0.8].entries()) {
    const h = r4(gear.from + k * (gear.to - gear.from))
    const id = (await tryCall('section_cut', { across: across.plane, offset: h, name: `Gear openings ${i + 1}` }, { quiet: true }))?.json?.section?.id
    const got = id ? (await tryCall('section_get', { section: id, limit: 50000 }, { quiet: true }))?.json : null
    if (!got?.plane || !got.chains) return null
    const rel = sub(gear.axis.origin, got.plane.origin)
    const center = [dot(rel, got.plane.basisU), dot(rel, got.plane.basisV)]
    cuts.push({ id, plane: got.plane, found: openingsOf(got.chains, { center, rootR: gear.rootDiameter / 2 }) })
  }
  const through = cuts[0].found.filter((o) => cuts.slice(1).every((c) => c.found.some((x) => x.kind === o.kind && sameOpening(o, x))))
  // Those the body has already (a round window drilled) need no cut.
  const f = cuts[0].plane
  const open = []
  for (const o of through) {
    if (o.kind === 'window') {
      const from = [0, 1, 2].map((k) => r4(f.origin[k] + o.inside[0] * f.basisU[k] + o.inside[1] * f.basisV[k]))
      from[across.i] = r4(lo - 1)
      const dir = [0, 0, 0]
      dir[across.i] = 1
      const hits = (await tryCall('reverse_body_probe', { rays: [{ from, dir }] }, { quiet: true }))?.json?.rays?.[0]?.hits
      if (Array.isArray(hits) && !hits.length) continue
    }
    open.push(o)
  }
  if (!open.length) return null
  const name = 'Gear openings sketch'
  const off = async (names) => {
    for (const feature of names) await tryCall('reverse_feature_remove', { feature, detail: 'none' }, { quiet: true })
  }
  const listed = await fit(name, cuts[0].id, open.map((o) => o.index))
  if (!listed?.regions?.length) {
    if (listed) await off([name])
    return null
  }
  const far = 2 * Math.max(Math.abs(hi - f.origin[across.i]), Math.abs(f.origin[across.i] - lo)) + 2
  const cut = await tryCall('reverse_feature_add', { feature: { kind: 'extrude', name: 'Gear openings', sketchId: name, regions: picks(listed.regions), extent: { kind: 'symmetric', total: r4(far) }, op: 'cut', target: body }, detail: 'none' }, { quiet: true })
  const now = built(cut) ? await scoreOf(body) : -1
  if (!(now >= withinT + OPENING_GAIN)) {
    await off([...(cut ? ['Gear openings'] : []), name])
    return null
  }
  const windows = open.filter((o) => o.kind === 'window').length
  const keyway = open.some((o) => o.kind === 'keyway')
  const words = [windows ? `${windows} window${windows === 1 ? '' : 's'}` : '', keyway ? 'a keyway' : ''].filter(Boolean).join(' and ')
  log(`The gear's ${words} cut through it, read off the scan: ${now}% within tolerance, ${withinT}% before`)
  return { features: [name, 'Gear openings'], windows, keyway, words, withinT: now }
}
/** Kept where the part fits the scan this many points better. */
const OPENING_GAIN = 0.2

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
    ...(g.rootFillet ? { rootFillet: r4(g.rootFillet) } : {}),
    width: r4(g.to - g.from),
    flankRms: g.flankRms,
    standard: g.standard?.name ?? null,
    broken: (g.broken ?? []).map((b) => ({ index: b.index, angleDeg: b.angleDeg, ...(b.tipShort > 0 ? { tipShort: b.tipShort } : {}) })),
    // Where it stands, so that a tooth counted can be found on the part again.
    ...(g.axis ? { at: { origin: g.axis.origin, dir: g.axis.dir, zeroDir: g.axis.zeroDir, from: g.from, to: g.to } } : {}),
  }
}

/** A broken tooth short of the tip circle by this share of a tooth's height or more has snapped off; any other is worn or chipped, and has its scan. */
const SNAPPED_SHARE = 0.25

/**
 * Where a gear's snapped teeth stand (its gearFields): a box { min, max } for each run of them side by side, from the root
 * circle to the tip, a pitch wide a tooth, along the helix. None for a gear kept before its place was.
 */
export function snappedTeeth(g) {
  if (!g?.at) return []
  const [root, tip] = [g.rootDiameter / 2, g.tipDiameter / 2]
  const gone = (g.broken ?? []).filter((b) => b.tipShort >= SNAPPED_SHARE * (tip - root)).sort((a, b) => a.index - b.index)
  const runs = []
  for (const b of gone) {
    const last = runs.at(-1)
    if (last && b.index === last.at(-1).index + 1) last.push(b)
    else runs.push([b])
  }
  // The last tooth stands beside the first.
  if (runs.length > 1 && runs[0][0].index === 0 && runs.at(-1).at(-1).index === g.teeth - 1) runs[0].unshift(...runs.pop())
  const { origin, dir, zeroDir, from, to } = g.at
  const side = [dir[1] * zeroDir[2] - dir[2] * zeroDir[1], dir[2] * zeroDir[0] - dir[0] * zeroDir[2], dir[0] * zeroDir[1] - dir[1] * zeroDir[0]]
  const beta = (g.helixDeg * Math.PI) / 180
  // Radians a millimetre along the axis, plus a right hand: tan β over the pitch radius.
  const twist = Math.tan(beta) / ((g.teeth * g.module) / (2 * Math.cos(beta)))
  const half = Math.PI / g.teeth
  return runs.map((run) => {
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (const b of run) for (const h of [from, (from + to) / 2, to]) for (const by of [-half, -half / 2, 0, half / 2, half]) for (const r of [root, tip]) {
      const a = (b.angleDeg * Math.PI) / 180 + twist * h + by
      for (let k = 0; k < 3; k++) {
        const v = origin[k] + h * dir[k] + r * (Math.cos(a) * zeroDir[k] + Math.sin(a) * side[k])
        min[k] = Math.min(min[k], v)
        max[k] = Math.max(max[k], v)
      }
    }
    return { min, max }
  })
}

/**
 * The radius of a gear's base circle, mm, from its numbers: out from it a flank is an involute; inside it there is none, and
 * the engine carries the flank down to the root as a flat foot along a line through the axis.
 */
export function baseRadius({ teeth, module, pressureDeg, helixDeg = 0 }) {
  const beta = (helixDeg * Math.PI) / 180
  return ((teeth * module) / (2 * Math.cos(beta))) * Math.cos(Math.atan(Math.tan((pressureDeg * Math.PI) / 180) / Math.cos(beta)))
}

/** How far a point of a gear's foot may lie off the root and base circles, and the foot's plane off the axis, mm: the numbers' own rounding. */
const FOOT_OFF = 0.02

/**
 * The faces of the bodies (as reverse.body.describe lists them, with their edges) that are a gear's own and no face the scan
 * can be asked the angle of, taken out before the angle check: { bodies, teeth: [{ gear, feet, whole, rootDiameter,
 * baseDiameter }] }, teeth null where there are none. gears: the gear features in the part's tree, their numbers as they
 * stand; read: the gears read off the scan (gearFields), for the teeth that had snapped off.
 *
 * feet — the flats between the root circle and the base circle. No involute goes there: the engine closes the gap with a flat
 * along a line through the axis, where a cut gear has the curve its hob left. On an 18-tooth gear of module 2.5 they are
 * 1.8 mm high and read up to 6° off, at 98.9 % of the scan within ±0.1 mm.
 * whole — the faces of a tooth that had snapped off, past where it broke: made of the others, there is no scan under them.
 *
 * Known by what they are — made by a gear feature, on that gear's own circles — not by their size: any other face of
 * the gear, and every face beside it, is judged as ever.
 */
export function teethApart(bodies, gears, read = []) {
  const found = new Map()
  const out = (bodies ?? []).map((b) => {
    const border = new Map()
    for (const x of b.edgeList ?? []) for (const i of x.faces ?? []) (border.get(i) ?? border.set(i, []).get(i)).push(x)
    const kept = (b.faceList ?? []).filter((f) => {
      const g = gears.find((x) => x.name === f.madeBy?.name)
      const points = (border.get(f.index) ?? []).flatMap((x) => [...(x.ends ?? []), x.mid]).filter(Array.isArray)
      if (!g || !points.length || !(f.kind === 'plane' || f.kind === 'cylinder')) return true
      const what = isFoot(g, f, points) ? 'feet' : onMadeTooth(read.find((x) => x.name === g.name), points) ? 'whole' : null
      if (!what) return true
      const t = found.get(g.name) ?? { gear: g.name, feet: 0, whole: 0, rootDiameter: r4(g.rootDiameter), baseDiameter: r4(2 * baseRadius(g)) }
      t[what]++
      found.set(g.name, t)
      return false
    })
    return { ...b, faceList: kept }
  })
  return { bodies: out, teeth: found.size ? [...found.values()] : null }
}

/** Whether a face is a foot of a gear's tooth: flat, along the gear's axis and through it, all of it between the root circle and the base circle. */
function isFoot(g, f, points) {
  if (f.kind !== 'plane' || !Array.isArray(f.normal) || !Array.isArray(f.centroid)) return false
  if (Math.abs(dot(f.normal, g.dir)) > 1e-3 || Math.abs(dot(sub(f.centroid, g.origin), f.normal)) > FOOT_OFF) return false
  const [root, base] = [g.rootDiameter / 2, baseRadius(g)]
  return points.every((p) => {
    const rel = sub(p, g.origin)
    const h = dot(rel, g.dir)
    const r = Math.sqrt(Math.max(0, dot(rel, rel) - h * h))
    return r >= root - FOOT_OFF && r <= base + FOOT_OFF
  })
}

/** Whether a face lies on a tooth of a gear read off the scan that had snapped off, and reaches past where it broke. */
function onMadeTooth(g, points) {
  if (!g?.at) return false
  const [root, tip] = [g.rootDiameter / 2, g.tipDiameter / 2]
  const { origin, dir, zeroDir } = g.at
  const side = [dir[1] * zeroDir[2] - dir[2] * zeroDir[1], dir[2] * zeroDir[0] - dir[0] * zeroDir[2], dir[0] * zeroDir[1] - dir[1] * zeroDir[0]]
  const beta = (g.helixDeg * Math.PI) / 180
  const twist = Math.tan(beta) / ((g.teeth * g.module) / (2 * Math.cos(beta)))
  const half = Math.PI / g.teeth
  const at = points.map((p) => {
    const rel = sub(p, origin)
    const h = dot(rel, dir)
    const [x, y] = [dot(rel, zeroDir), dot(rel, side)]
    return { r: Math.hypot(x, y), a: Math.atan2(y, x) - twist * h }
  })
  return (g.broken ?? []).some((b) => {
    if (!(b.tipShort >= SNAPPED_SHARE * (tip - root))) return false
    const mid = (b.angleDeg * Math.PI) / 180
    return at.every(({ a }) => Math.abs(Math.atan2(Math.sin(a - mid), Math.cos(a - mid))) <= half + 1e-3) && at.some(({ r }) => r > tip - b.tipShort + FOOT_OFF)
  })
}

/** What teethApart left out, in words for the log and the report: "34 flat feet of the teeth of Gear, between its root circle Ø38.62 and its base circle Ø42.29, and 1 face of its teeth made whole". */
export function teethWords(teeth) {
  const mm = (x) => +Number(x).toFixed(2)
  return (teeth ?? [])
    .map((t) => {
      const feet = t.feet ? `${t.feet} flat ${t.feet === 1 ? 'foot' : 'feet'} of the teeth of ${t.gear}, between its root circle Ø${mm(t.rootDiameter)} and its base circle Ø${mm(t.baseDiameter)}` : ''
      const whole = t.whole ? `${t.whole} face${t.whole === 1 ? '' : 's'} of ${t.feet ? 'its teeth' : `the teeth of ${t.gear}`} made whole` : ''
      return [feet, whole].filter(Boolean).join(', and ')
    })
    .join('; ')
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
    // The root rounded as a hob leaves it, where the part then fits the scan better.
    const fillet = await roundRoots({ tryCall, name, gear, withinT: after, score, log })
    made.push({ name, features: put.features, words: gearWords(gear), gear: fillet ? { ...gear, rootFillet: fillet.radius } : gear, withinT: fillet?.withinT ?? after, parameters })
    now = fillet?.withinT ?? after
  }
  return { made, withinT: now }
}

/** Root fillets tried, in modules: ISO 53's profile A first, then smaller — the gap between the teeth may not take it. */
export const ROOT_FILLETS = [0.38, 0.3, 0.2, 0.1]
/** A root fillet is kept where the part fits the scan this much better, points of %. */
const ROOT_GAIN = 0.2

/**
 * A gear feature's root fillet (the engine's gear rootFillet, mm) tried at each of ROOT_FILLETS modules between
 * checkpoints, the largest the gap takes first; the best kept where the part fits the scan ROOT_GAIN better than
 * with the corner sharp. An engine without the option refuses it, and the corner stays. Returns { radius, withinT }
 * or null.
 */
export async function roundRoots({ tryCall, name, gear, withinT, score, log = () => {} }) {
  const tried = []
  const sizes = [...ROOT_FILLETS]
  for (let i = 0; i < sizes.length; i++) {
    const k = sizes[i]
    const radius = r4(k * gear.module)
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) break
    let why = ''
    const r = await tryCall('reverse_feature_update', { feature: name, set: { rootFillet: radius }, detail: 'none' }, { quiet: true, refused: (e) => (why = String(e?.message ?? '')) })
    if (!r) {
      // Too large for the gap between the teeth: the largest that fits tried next, in place of the sizes above it.
      const most = Number(why.match(/root fillet does not fit[^]*?at most ([\d.]+) modules/)?.[1])
      if (most > 0) {
        const fits = Math.floor(most * 100) / 100
        const below = sizes.slice(i + 1).filter((x) => x < fits)
        if (fits > 0 && !sizes.slice(0, i + 1).includes(fits)) sizes.splice(i + 1, sizes.length, fits, ...below)
        continue
      }
      // Refused outright otherwise: an engine without the option — nothing changed, nothing more to try.
      break
    }
    const ok = built(r) && !(r.json?.failed ?? []).some((f) => f.name === name)
    const at = ok ? await score() : -1
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    if (ok) tried.push({ k, radius, withinT: at })
  }
  const best = tried.reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  if (!best || best.withinT < withinT + ROOT_GAIN) {
    if (tried.length) log(`${name}: its root left sharp — rounded (${tried.map((t) => `R${t.radius} ${t.withinT}%`).join(', ')}) it fits the scan no better than ${withinT}%`)
    return null
  }
  const r = await tryCall('reverse_feature_update', { feature: name, set: { rootFillet: best.radius }, detail: 'none' }, { quiet: true })
  if (!built(r)) return null
  const now = await score()
  log(`${name}: its root rounded R${best.radius} (${best.k} modules): ${now}% within tolerance, ${withinT}% with the corner sharp`)
  return { radius: best.radius, withinT: now }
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
