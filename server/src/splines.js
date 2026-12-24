// SPDX-License-Identifier: AGPL-3.0-only
// A splined shaft's teeth, built as what they are (STUDIO.md W91): one tooth
// read off cuts across it — two flat flanks between the root circle and the
// tip circle — drawn once and patterned round the turned part. gears.js finds
// them: teeth that repeat, and are no gear's. As profiles they are an outline
// of fifty pieces or so with the scan's scatter at every corner, which the
// engine takes minutes to fit and to solve, at every level of every axis: a
// ten-tooth one was cut off after twelve minutes, at 72 % of the scan within
// ±0.1 mm.
//
// Flat flanks are true of a straight-sided spline. An involute spline's
// flanks are so short that a flat lies within a few hundredths of them; where
// it does not (FLAT_SHARE), the teeth are left to the profiles.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const r4 = (v) => Math.round(v * 1e4) / 1e4 + 0
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
const built = (r) => Boolean(r) && (r.json?.status ?? 'ok') === 'ok'

/** The outline is read at points this far apart, mm: its own corners stand closer on a curve than along a flat. */
const STEP = 0.1
/** The flank between these shares of the teeth's height: under it the root's round, over it the tip's chamfer. */
const FLANK = [0.2, 0.8]
/** The scan's flanks lie within this share of T of the flat drawn for them (rms), or the teeth are left to the profiles. */
const FLAT_SHARE = 0.4
/** A flank this close to parallel to the tooth's middle is parallel to it, degrees: the app's own limit for an angle. */
const PARALLEL_DEG = 0.5
/** A cut's points on the flanks of every tooth, at least. */
const FLANK_POINTS = 4
/** The tooth starts this far inside the root circle, mm, to join the body there; what is cleared for it reaches this far past the tips. */
const UNDER_ROOT = 0.5
const PAST_TIP = 1
/** Teeth further off straight along the axis than this are a helix, not a spline, degrees. */
const HELIX_MOST = 0.5
/** With this share of the scan within T the part is the turned body and its teeth, %: no profile is tried. */
export const SPLINE_FITS = 95

/** Points every STEP along a chain. */
function evenly(points, closed) {
  const out = []
  for (let i = 0; i + (closed ? 0 : 1) < points.length; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]]
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

/**
 * The one tooth all of them are, from outlines round their axis at [0, 0]: { angle, half, slope, slopeDeg, tip, root, rms }
 * — angle: the middle of a tooth, radians; half + slope · x: half the tooth's width, mm, x mm out along its middle; tip and
 * root: the circles' radii; rms: how far the flanks lie from the flat. Null where they are no such teeth.
 * chains: [{ points: [[x, y]], closed }]; teeth: how many; tip, root: their radii as first read.
 */
export function toothOf(chains, { teeth, tip, root }) {
  const height = tip - root
  const pitch = (2 * Math.PI) / teeth
  const points = chains.flatMap((c) => evenly(c.points, c.closed)).map(([x, y]) => ({ r: Math.hypot(x, y), a: Math.atan2(y, x) }))
  // The middle of the teeth: of what stands at the tips, every tooth turned onto one.
  const middle = (list) => {
    const s = list.reduce((v, p) => [v[0] + Math.cos(teeth * p.a), v[1] + Math.sin(teeth * p.a)], [0, 0])
    return Math.atan2(s[1], s[0]) / teeth
  }
  const tips = points.filter((p) => p.r > tip - 0.15 * height && p.r < tip + 0.5 * height)
  const flanks = points.filter((p) => p.r > root + FLANK[0] * height && p.r < root + FLANK[1] * height)
  if (!tips.length || flanks.length < FLANK_POINTS * teeth) return null
  let angle = middle(tips)
  const off = (p) => Math.atan2(Math.sin(teeth * (p.a - angle)), Math.cos(teeth * (p.a - angle))) / teeth
  // Then midway between its two flanks, which are longer and cleaner than its tip.
  for (let i = 0; i < 3; i++) {
    const [left, right] = [1, -1].map((s) => flanks.map((p) => ({ ...p, d: off(p) })).filter((p) => p.d * s > 0))
    if (!left.length || !right.length) return null
    angle += (median(left.map((p) => p.d)) + median(right.map((p) => p.d))) / 2
  }
  let on = flanks.map((p) => ({ x: p.r * Math.cos(off(p)), y: Math.abs(p.r * Math.sin(off(p))) }))
  let [half, slope, rms] = [0, 0, Infinity]
  const fit = (parallel) => {
    const n = on.length
    const [mx, my] = [on.reduce((s, p) => s + p.x, 0) / n, on.reduce((s, p) => s + p.y, 0) / n]
    const [sxx, sxy] = [on.reduce((s, p) => s + (p.x - mx) ** 2, 0), on.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0)]
    slope = parallel || !(sxx > 0) ? 0 : sxy / sxx
    half = my - slope * mx
    rms = Math.sqrt(on.reduce((s, p) => s + ((p.y - half - slope * p.x) / Math.hypot(1, slope)) ** 2, 0) / n)
  }
  fit()
  // Once more without what lies far off the rest: a speck, a burr.
  const near = on.filter((p) => Math.abs(p.y - half - slope * p.x) <= 3 * rms * Math.hypot(1, slope))
  if (near.length < 0.9 * on.length) return null
  on = near
  fit()
  if (Math.abs((Math.atan(slope) * 180) / Math.PI) <= PARALLEL_DEG) fit(true)
  // The circles: over the tooth's own middle, and midway between two.
  const width = (r) => (half + slope * r) / r
  const over = points.filter((p) => p.r > root + height / 2 && Math.abs(off(p)) < 0.6 * width(tip)).map((p) => p.r)
  const under = points.filter((p) => p.r < root + height / 2 && p.r > root - height && Math.abs(off(p)) > pitch / 2 - 0.5 * (pitch / 2 - width(root))).map((p) => p.r)
  if (!over.length || !under.length) return null
  const [out, inn] = [median(over), median(under)]
  // A tooth with a tip and a gap with a floor.
  if (!(width(out) > 0) || !(width(inn) < pitch / 2) || !(out > inn)) return null
  return { angle, half, slope, slopeDeg: (Math.atan(slope) * 180) / Math.PI + 0, tip: out, root: inn, rms }
}

/** The teeth of a band as gears.js found it (scan.gear's answer), read off three cuts across it: toothOf, or null. */
export async function readTooth({ tryCall, axis, band, T }) {
  if (Math.abs(band.helixDeg ?? 0) > HELIX_MOST) return null
  const { origin, dir, zeroDir } = band.axis
  const side = cross(dir, zeroDir)
  const i = 'xyz'.indexOf(axis)
  const chains = []
  for (const share of [0.25, 0.5, 0.75]) {
    const h = band.from + share * (band.to - band.from)
    const offset = r4(origin[i] + h * dir[i])
    const id = (await tryCall('section_cut', { across: ['YZ', 'XZ', 'XY'][i], offset, name: 'Spline teeth' }, { quiet: true }))?.json?.section?.id
    const got = id ? (await tryCall('section_get', { section: id, limit: 50000 }, { quiet: true }))?.json : null
    const { origin: o, basisU, basisV } = got?.plane ?? {}
    if (!o || !basisU || !basisV) continue
    for (const c of got.chains ?? []) {
      if (!Array.isArray(c.sheet)) continue
      const points = c.sheet.map(([u, v]) => {
        const rel = sub([0, 1, 2].map((k) => o[k] + u * basisU[k] + v * basisV[k]), origin)
        return [dot(rel, zeroDir), dot(rel, side)]
      })
      chains.push({ points, closed: c.closed })
    }
  }
  const tooth = toothOf(chains, { teeth: band.teeth, tip: band.tipDiameter / 2, root: band.rootDiameter / 2 })
  return tooth && tooth.rms <= FLAT_SHARE * T ? tooth : null
}

/** Where a tooth's flank meets the circle of radius r: [out along the tooth's middle, off it]. */
function flankAt({ half, slope }, r) {
  const k = 1 + slope * slope
  const x = (-half * slope + Math.sqrt(Math.max(0, (half * slope) ** 2 - k * (half * half - r * r)))) / k
  return [x, half + slope * x]
}

/** A spline in words, its width at half its height: "10 splines 6 mm wide, their sides parallel, Ø32 × Ø38". */
export function splineWords(s) {
  const mm = (v) => +v.toFixed(2)
  const wide = mm(2 * flankAt(s, (s.tip + s.root) / 2)[1])
  return `${s.teeth} splines ${wide} mm wide, their sides ${s.slope === 0 ? 'parallel' : `${mm(Math.abs(s.slopeDeg))}° to their middle`}, Ø${mm(2 * s.root)} × Ø${mm(2 * s.tip)}`
}

/** The tooth's outline on a sketch (uv: a point of the teeth's own plane, x along the zero direction, to the sketch's): its two flanks, the tip's arc, and a line across inside the root circle. */
export function toothOutline({ angle, half, slope, tip, root }, uv) {
  const at = (x, y) => uv(x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle))
  const [low, high] = [flankAt({ half, slope }, root - UNDER_ROOT), flankAt({ half, slope }, tip)]
  const [a, b, c, d] = [at(low[0], -low[1]), at(high[0], -high[1]), at(high[0], high[1]), at(low[0], low[1])]
  const o = uv(0, 0)
  const turn = (p) => Math.atan2(p[1] - o[1], p[0] - o[0])
  // The arc runs counter-clockwise on the sketch, whichever way the sketch looks at the teeth.
  const sweep = Math.atan2(Math.sin(turn(c) - turn(b)), Math.cos(turn(c) - turn(b)))
  const p4 = (p) => p.map(r4)
  return [
    { kind: 'line', a: p4(a), b: p4(b) },
    { kind: 'arc', c: p4(o), r: r4(tip), start: +(sweep > 0 ? turn(b) : turn(c)).toFixed(7), sweep: +Math.abs(sweep).toFixed(7) },
    { kind: 'line', a: p4(c), b: p4(d) },
    { kind: 'line', a: p4(d), b: p4(a) },
  ]
}

/**
 * The teeth put on the turned body: what it has outside the root circle over their run cut away, one tooth drawn and stood
 * up, patterned round the axis and joined. band: from, to, clearFrom and clearTo as gears.js gearFaces gives them. The
 * features are "<name> ring", "<name> clear", "<name> cleared", "<name> tooth outline", "<name> tooth", "<name> teeth" and
 * name. Returns { features, elements }, or { refused } with what the engine said — the caller takes the part back.
 */
export async function splineOnto({ tryCall, body, axis, band, tooth, name }) {
  const { origin, dir, zeroDir } = band.axis
  const side = cross(dir, zeroDir)
  const i = 'xyz'.indexOf(axis)
  const plane = { kind: 'world', axis, offset: r4(origin[i] + band.from * dir[i]) }
  const frame = (await tryCall('reverse_plane_describe', { plane }, { quiet: true }))?.json
  if (!frame?.basisU || !frame?.basisV || !Array.isArray(frame.origin)) return { refused: 'its plane could not be read' }
  let refused = null
  const step = async (feature) => {
    const r = await tryCall('reverse_feature_add', { feature, detail: 'none' }, { quiet: true })
    if (!built(r)) refused = `${feature.name}: ${r?.json?.failed?.[0]?.message ?? r?.json?.message ?? 'refused'}`
    return !refused
  }
  const uv = (x, y) => {
    const rel = sub([0, 1, 2].map((k) => origin[k] + band.from * dir[k] + x * zeroDir[k] + y * side[k]), frame.origin)
    return [dot(rel, frame.basisU), dot(rel, frame.basisV)]
  }
  const c = uv(0, 0).map(r4)
  // The plane's normal may face against the axis: the width turned with it.
  const along = Array.isArray(frame.normal) && dot(frame.normal, dir) < 0 ? -1 : 1
  const width = band.to - band.from
  const run = (before, after) => {
    const [a, b] = [r4(-along * before), r4(along * (width + after))]
    return { kind: 'distance', from: Math.min(a, b), to: Math.max(a, b) }
  }
  const features = [`${name} ring`, `${name} clear`, `${name} cleared`, `${name} tooth outline`, `${name} tooth`, `${name} teeth`, name]
  const outer = r4(tooth.tip + PAST_TIP)
  const inner = r4(tooth.root)
  if (!(await step({ kind: 'sketch', name: features[0], plane, sketch: { entities: [{ kind: 'circle', c, r: inner }, { kind: 'circle', c, r: outer }], infer: false } }))) return { refused }
  if (!(await step({ kind: 'extrude', name: features[1], sketchId: features[0], regions: [{ at: [r4(c[0] + (inner + outer) / 2), c[1]] }], extent: run(band.clearFrom ?? 0, band.clearTo ?? 0), op: 'new' }))) return { refused }
  if (!(await step({ kind: 'boolean', name: features[2], op: 'cut', body, tool: features[1] }))) return { refused }
  if (!(await step({ kind: 'sketch', name: features[3], plane, sketch: { entities: toothOutline(tooth, uv), infer: false } }))) return { refused }
  if (!(await step({ kind: 'extrude', name: features[4], sketchId: features[3], regions: 'largest', extent: run(0, 0), op: 'new' }))) return { refused }
  // The pattern turns about a line of its own along the teeth's axis.
  const elements = []
  const point = async (h, what) => {
    const [x, y, z] = [0, 1, 2].map((k) => r4(origin[k] + h * dir[k]))
    const id = (await tryCall('element_construct', { kind: 'point', method: 'point-coords', params: { x, y, z }, name: `${name} axis ${what}` }, { quiet: true }))?.json?.element?.id
    if (id != null) elements.push(id)
    return id
  }
  const ends = [await point(band.from, 'start'), await point(band.to, 'end')]
  const line = ends.every((e) => e != null) ? (await tryCall('element_construct', { kind: 'line', method: 'line-two-points', refs: ends, name: `${name} axis` }, { quiet: true }))?.json?.element?.id : null
  if (line == null) return { refused: 'its axis could not be drawn' }
  elements.push(line)
  if (!(await step({ kind: 'pattern', name: features[5], body: features[4], mode: 'circular', axis: { kind: 'element', id: line }, count: band.teeth, step: 360 }))) return { refused }
  if (!(await step({ kind: 'boolean', name, op: 'join', body, tool: features[5] }))) return { refused }
  for (const element of elements) await tryCall('element_set_visible', { element, visible: false }, { quiet: true })
  return { features, elements }
}

/**
 * The splines gears.js read (read: { axis, splines }) put on the turned body, each kept only where the part then fits the
 * scan better: { made: [{ name, features, words, gear, withinT, parameters }], withinT } as gearsOnto returns gears, gear
 * the band with the teeth's own circles, for what must keep off them after.
 */
export async function splinesOnto({ tryCall, body, read, T, withinT, score, log = () => {} }) {
  const made = []
  let now = withinT
  for (const [k, band] of read.splines.entries()) {
    const name = read.splines.length > 1 ? `Spline ${k + 1}` : 'Spline'
    const tooth = await readTooth({ tryCall, axis: read.axis, band, T })
    if (!tooth) {
      log(`${name}: its ${band.teeth} teeth have no flat sides to draw, left to the profiles`)
      continue
    }
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) break
    const put = await splineOnto({ tryCall, body, axis: read.axis, band, tooth, name })
    const after = put.features ? await score() : -1
    if (!(after > now)) {
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      log(put.features ? `${name} taken back: the part would fit the scan no better, ${after}% within ±${T} mm against ${now}%` : `${name} would not build on the part, left to the profiles: ${put.refused}`)
      continue
    }
    const words = splineWords({ ...tooth, teeth: band.teeth })
    log(`${name}: ${words}, ${r4(band.to - band.from)} mm long; its sides ${r4(tooth.rms)} mm from the scan's (rms); the part ${now}% → ${after}% within ±${T} mm`)
    made.push({ name, features: put.features, words, gear: { ...band, tipDiameter: r4(2 * tooth.tip), rootDiameter: r4(2 * tooth.root) }, withinT: after, parameters: [] })
    now = after
  }
  return { made, withinT: now }
}
