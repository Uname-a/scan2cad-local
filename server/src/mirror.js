// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A symmetric part built as half and its mirror (ROADMAP A2): the finished
// part cut at a plane through the middle of the scan's faces along X, Y or Z,
// one side kept, and that side mirrored back and joined — so the two sides
// are one design, a change to one made on both, and the part exactly
// symmetric where the scan was a little off. Each plane and side is tried and
// scored against the scan; the best is kept only where the part fits the scan
// as well as it did whole, about an axis whose two ends the scan shows. A
// turned part, symmetric about every plane through its axis, is left as its
// revolve has it; so is any plane through the axis of a round face of the
// part (a shaft's steps, a centred bore): cutting it there splits the round
// faces for nothing — on the bench shaft the review's fit fell 0.8 points.

const AXES = ['x', 'y', 'z']
const UNIT = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

/**
 * The plane square to an axis through the middle of the scan's end faces: ends[i] { lo, hi, from }. None
 * where an end was not seen as a face (from: 'bounds'): the scan does not show that side, so how well the
 * mirror fits it says nothing of the side the mirror would make up.
 */
export function middlePlane(ends, i) {
  const e = ends?.[i]
  if (!(Number.isFinite(e?.lo) && Number.isFinite(e?.hi) && e.hi > e.lo)) return null
  if (Array.isArray(e.from) && e.from.some((f) => f !== 'face')) return null
  const point = [0, 0, 0]
  point[i] = Number(((e.lo + e.hi) / 2).toFixed(4)) + 0
  return { kind: 'oriented', point, normal: UNIT[AXES[i]] }
}

/**
 * Whether a plane runs through the axis of one of the body's round faces
 * (reverse.body.describe faceList: { kind, axis, center | centroid, radius }):
 * the axis in the plane, within 0.1 mm or 2 % of the radius.
 */
export function throughRoundAxis(faces, plane) {
  const n = plane.normal
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  return (faces ?? []).some((f) => {
    if (f.kind !== 'cylinder' || !Array.isArray(f.axis)) return false
    const c = f.center ?? f.centroid
    const l = Math.hypot(...f.axis)
    if (!Array.isArray(c) || !(l > 0)) return false
    if (Math.abs(dot(f.axis, n)) / l > 0.02) return false
    return Math.abs(dot(c.map((v, k) => v - plane.point[k]), n)) <= Math.max(0.1, 0.02 * (f.radius ?? 0))
  })
}

/** The side kept in words: "+X", "−Y". */
export const sideWords = (axis, keep) => `${keep > 0 ? '+' : '−'}${axis.toUpperCase()}`

/**
 * The part as half and its mirror, where it fits the scan as well: ends, the
 * scan's face extents along X, Y, Z (profile.js faceExtents); score(): the
 * part's % within ±T as it stands; withinT: as it fits whole. Each plane and
 * side tried between checkpoints. Returns { axis, keep, withinT, tried } kept,
 * or null with the part as it was.
 */
export async function mirrorPart({ tryCall, body, ends, T, withinT, score, log = () => {} }) {
  const tried = []
  const build = async (plane, keep) => {
    const cut = await tryCall('reverse_feature_add', { feature: { kind: 'cutPlane', name: 'Half', body, plane, keep }, detail: 'none' }, { quiet: true })
    if (!cut || (cut.json?.status ?? 'ok') !== 'ok') return false
    const m = await tryCall('reverse_feature_add', { feature: { kind: 'mirror', name: 'Mirror', body, plane, join: true }, detail: 'none' }, { quiet: true })
    return Boolean(m) && (m.json?.status ?? 'ok') === 'ok'
  }
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  for (const [i, axis] of AXES.entries()) {
    const plane = middlePlane(ends, i)
    if (!plane || throughRoundAxis(faces, plane)) continue
    for (const keep of [1, -1]) {
      const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
      if (!mark) return null
      const ok = await build(plane, keep)
      const at = ok ? await score() : -1
      await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
      tried.push({ axis, keep, withinT: at })
    }
  }
  const best = tried.reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  if (!best || best.withinT < withinT - 0.1) {
    if (best) log(`Not mirrored: as half and its mirror the part fits the scan less well (${best.withinT}% at best, about ${best.axis.toUpperCase()}, against ${withinT}%)`)
    return null
  }
  const plane = middlePlane(ends, AXES.indexOf(best.axis))
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  const ok = await build(plane, best.keep)
  const now = ok ? await score() : -1
  if (now < withinT - 0.1) {
    if (mark) await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    return null
  }
  log(`Mirrored about the ${best.axis.toUpperCase()} middle plane: the ${sideWords(best.axis, best.keep)} half kept and mirrored (${now}% within ±${T} mm, ${withinT}% whole)`)
  return { axis: best.axis, keep: best.keep, at: plane.point[AXES.indexOf(best.axis)], withinT: now, tried }
}

/**
 * The planes a broken part may be the mirror of itself across: through the axis of each of its round faces that runs
 * along X, Y or Z, square to each other axis (a link's centre bore, a bracket's middle boss), and the scan's own
 * symmetry plane where it lies square to an axis (sym: { point, normal }). [{ i, point, normal }], one per place.
 */
export function brokenPlanes(faces, sym = null) {
  const out = []
  const add = (i, at) => {
    if (!Number.isFinite(at) || out.some((p) => p.i === i && Math.abs(p.point[i] - at) < 0.2)) return
    const point = [0, 0, 0]
    point[i] = Number(at.toFixed(4)) + 0
    out.push({ i, kind: 'oriented', point, normal: UNIT[AXES[i]] })
  }
  for (const f of faces ?? []) {
    const c = f.center ?? f.centroid
    const l = Math.hypot(...(f.axis ?? []))
    if (f.kind !== 'cylinder' || !Array.isArray(c) || !(l > 0)) continue
    const k = f.axis.findIndex((v) => Math.abs(v) / l > 0.999)
    if (k >= 0) for (const i of [0, 1, 2]) if (i !== k) add(i, c[i])
  }
  if (sym && Array.isArray(sym.normal) && Array.isArray(sym.point)) {
    const l = Math.hypot(...sym.normal)
    const i = sym.normal.findIndex((v) => Math.abs(v) / l > Math.cos((1 * Math.PI) / 180))
    if (i >= 0) add(i, sym.point[i])
  }
  return out
}

/** How far past the scan the mirror must make the part, mm, to have made up a missing piece. */
export const BROKEN_GAIN = 2
/** The broken side read in slices across the plane, at most this many, at least a millimetre thick. */
const SLICES = 12
/** A slice of it the mirror matches fits the scan at most this much worse than the part as scanned, % within ±T. */
const SIDE_LOSS = 1
/** The mirror matches the broken side from the plane out over this share of it at least: the rest is the break. */
const SIDE_SHARE = 0.5

/**
 * The scan on the side of a plane the mirror makes (side: −1 below it, 1 above) in slices from the plane out to where the
 * scan stops: [{ min, max, from, to }] (from, to: along axis i), or [] where that side is under 3 mm.
 */
export function brokenSlices(scan, i, at, side) {
  const end = side < 0 ? scan.min[i] : scan.max[i]
  const reach = side * (end - at)
  if (!(reach >= 3)) return []
  const n = Math.min(SLICES, Math.floor(reach))
  return Array.from({ length: n }, (_, k) => {
    const [a, b] = [at + (side * reach * k) / n, at + (side * reach * (k + 1)) / n]
    const min = [...scan.min]
    const max = [...scan.max]
    ;[min[i], max[i]] = [Math.min(a, b), Math.max(a, b)]
    return { min, max, from: a, to: b }
  })
}

/**
 * How far out from the plane the mirror matches the scan, mm: the slices (brokenSlices) from the plane out while each fits
 * as well as the part as scanned did (before, after: % within ±T each; an empty slice, below 0, matches).
 */
export function matchedReach(slices, before, after) {
  let k = 0
  while (k < slices.length && (before[k] < 0 || after[k] >= before[k] - SIDE_LOSS)) k++
  return k ? Math.abs(slices[k - 1].to - slices[0].from) : 0
}

/**
 * A broken part made whole by its mirror (a job marked broken, made whole): the part cut at a plane it is the mirror of
 * itself across (brokenPlanes), the side the scan shows more of kept and mirrored back. Kept where the part then reaches
 * past the scan on the other side (the piece that broke off) and the mirror fits the scan of that side, short of the break,
 * as well as the part as scanned did. scan: the scan's bounds { min, max }; score(within?): the part's % within ±T, of the
 * scan in a box when given one. Each plane tried between checkpoints, the best kept. Returns { axis, keep, at, withinT,
 * gain } or null with the part as it was.
 */
export async function wholeByMirror({ tryCall, body, scan, T, withinT, score, log = () => {} }) {
  const faces = (await tryCall('reverse_body_describe', { body, edges: false, where: { kind: 'cylinder' } }, { quiet: true }))?.json?.bodies?.flatMap((b) => b.faceList ?? [])
  const fit = (await tryCall('element_construct', { kind: 'plane', method: 'plane-symmetry', name: 'Symmetry plane' }, { quiet: true }))?.json?.element
  if (fit?.id) await tryCall('element_set_visible', { element: fit.id, visible: false }, { quiet: true })
  const planes = brokenPlanes(faces, fit?.fit ? { point: fit.fit.center, normal: fit.fit.normal } : null)
  const boundsOf = async () => (await tryCall('reverse_body_describe', { body, edges: false, limit: 1 }, { quiet: true }))?.json?.bodies?.[0]?.bounds
  const build = async (plane, keep) => {
    const cut = await tryCall('reverse_feature_add', { feature: { kind: 'cutPlane', name: 'Half', body, plane: { kind: plane.kind, point: plane.point, normal: plane.normal }, keep }, detail: 'none' }, { quiet: true })
    if (!cut || (cut.json?.status ?? 'ok') !== 'ok') return false
    const m = await tryCall('reverse_feature_add', { feature: { kind: 'mirror', name: 'Mirror (whole again)', body, plane: { kind: plane.kind, point: plane.point, normal: plane.normal }, join: true }, detail: 'none' }, { quiet: true })
    return Boolean(m) && (m.json?.status ?? 'ok') === 'ok'
  }
  const tried = []
  for (const plane of planes) {
    const { i } = plane
    const at = plane.point[i]
    // The side the scan reaches further from the plane is the one that did not break; the other is made by the mirror.
    const keep = scan.max[i] - at >= at - scan.min[i] ? 1 : -1
    const slices = brokenSlices(scan, i, at, -keep)
    const reach = slices.length ? Math.abs(slices.at(-1).to - at) : 0
    const before = []
    for (const s of slices) before.push(await score({ min: s.min, max: s.max }))
    const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    if (!mark) return null
    const ok = await build(plane, keep)
    const b = ok ? await boundsOf() : null
    const gain = b ? (keep > 0 ? scan.min[i] - b.min[i] : b.max[i] - scan.max[i]) : 0
    const after = []
    if (gain >= BROKEN_GAIN) for (const s of slices) after.push(await score({ min: s.min, max: s.max }))
    const matched = after.length ? matchedReach(slices, before, after) : 0
    const now = slices.length && matched >= Math.max(1, SIDE_SHARE * reach) ? await score() : -1
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    tried.push({ plane, keep, gain, matched, reach, withinT: now })
  }
  const best = tried.filter((t) => t.withinT >= 0).reduce((b, t) => (t.withinT > (b?.withinT ?? -1) ? t : b), null)
  const r1 = (v) => Math.round(v * 10) / 10
  const words = (t) => `${AXES[t.plane.i].toUpperCase()} = ${t.plane.point[t.plane.i]}: ${r1(t.gain)} mm past the scan, the scan of that side matched ${r1(t.matched)} of ${r1(t.reach)} mm out`
  if (!best) {
    log(`Not made whole: no plane the part is the mirror of itself across makes up a missing piece and matches the scan of that side (${tried.map(words).join('; ')})`)
    return null
  }
  const ok = await build(best.plane, best.keep)
  const now = ok ? await score() : -1
  if (now < 0) return null
  const axis = AXES[best.plane.i]
  log(`Made whole: the ${sideWords(axis, best.keep)} side kept and mirrored across ${words(best)} (the rest is the break); the part ${now}% within ±${T} mm, ${withinT}% as scanned with its break`)
  return { axis, keep: best.keep, at: best.plane.point[best.plane.i], withinT: now, gain: Math.round(best.gain * 100) / 100, matched: r1(best.matched) }
}
