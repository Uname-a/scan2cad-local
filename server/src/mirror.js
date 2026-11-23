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
