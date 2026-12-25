// SPDX-License-Identifier: AGPL-3.0-only
// The holes of an outline that do not go through what it is extruded to. The
// built-in route draws a part, or a slab of it, as its outline at one height
// and extrudes that from end to end: a hole the cut crosses goes right
// through, straight along the extrusion. One that ends in the slab — a drill's
// point, a floor too near the slab's face to be a level of its own — would be
// a hole where there is none, and so would one that leans: the bench's hexes,
// whose leaning socket's floor the cut at half height runs across, had a piece
// of it cut out under the floor (ROADMAP.md A9). Those the scan shows as round
// holes (scanholes.js) are left solid in the outline, for they are drilled
// after, along their own axis, to their own floor. Any other stays as drawn.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** A hole whose axis is within this of the extrusion's runs along it, and is as drawn where it goes through. */
const ALONG = Math.cos((2 * Math.PI) / 180)
/** And one further off it than this is a hole across: its wall is no outline of its. */
const ACROSS = Math.cos((70 * Math.PI) / 180)
/** A region is the hole's where its box and the hole's, cut there, are this near: so much, mm, and so much of the radius more, for a hexagon's corners stand 0.15 of it out of the round read of its flats. */
const LIKE_MM = 0.3
const LIKE = 0.15
/** A floor nearer the slab's end than this, mm, is the slab's own end: the hole goes through this slab. */
const LEVEL = 0.2

/** Whether region r lies inside another of regions, in an odd number of them: a hole of theirs (profile.js solidRegions). */
const isHole = (r, regions) => regions.filter((o) => o !== r && o.holes > 0 && o.min[0] <= r.min[0] + 1e-6 && o.min[1] <= r.min[1] + 1e-6 && o.max[0] >= r.max[0] - 1e-6 && o.max[1] >= r.max[1] - 1e-6).length % 2 === 1

/**
 * The regions of a sketch across axis i that its extrude leaves out, that are to be left solid: [key, …]. regions,
 * frame: reverse.feature.list's; solid: the keys kept; lo, hi: the slab's ends along the axis; holes: scanHoles's, or
 * null.
 */
export function drilledAfter({ regions, solid, frame, i, lo, hi, holes }) {
  if (!holes?.length || !frame?.origin || !frame.basisU || !frame.basisV) return []
  const kept = new Set(solid)
  const all = (regions ?? []).filter((r) => r?.key != null && Array.isArray(r.min) && Array.isArray(r.max))
  const at = frame.origin[i]
  const found = holes.flatMap((h) => {
    const long = Math.hypot(...h.end.map((v, k) => v - h.start[k]))
    const d = h.end.map((v, k) => (v - h.start[k]) / (long || 1))
    const c = Math.abs(d[i])
    if (!(long > 0) || c < ACROSS) return []
    // Its axis at the height of the cut, within its wall or a floor's reach past it.
    const t = (at - h.start[i]) / d[i]
    const reach = h.radius * (Math.sqrt(1 - c * c) / c + 1)
    if (t < -reach || t > long + reach) return []
    const leans = c < ALONG
    if (!leans) {
      // Upright: only where the scan shows it shut, inside the slab.
      const ends = [0, 1].filter((e) => h.shut?.[e] && Number.isFinite(h.floors?.[e])).map((e) => (e ? h.end[i] + h.floors[1] * d[i] : h.start[i] - h.floors[0] * d[i]))
      if (!ends.some((z) => z > lo + LEVEL && z < hi - LEVEL)) return []
    }
    const rel = h.start.map((v, k) => v + t * d[k] - frame.origin[k])
    const box = [frame.basisU, frame.basisV].map((e) => {
      const half = h.radius * Math.hypot(1, dot(e, d) / c)
      return [dot(rel, e) - half, dot(rel, e) + half]
    })
    return [{ leans, box, tol: LIKE_MM + LIKE * h.radius }]
  })
  return all
    .filter((r) => !kept.has(r.key) && isHole(r, all))
    .filter((r) =>
      found.some(({ leans, box, tol }) => {
        const near = [0, 1].flatMap((k) => [Math.abs(r.min[k] - box[k][0]) <= tol, Math.abs(r.max[k] - box[k][1]) <= tol])
        const within = [0, 1].every((k) => r.min[k] >= box[k][0] - tol && r.max[k] <= box[k][1] + tol)
        // Whole; or, of one that leans, the piece of it the cut leaves where it runs across its floor.
        return near.every(Boolean) || (leans && within && near.filter(Boolean).length >= 2)
      }),
    )
    .map((r) => r.key)
}

/** Whether an extrude is solid inside a circle of its sketch: what it takes there is a peg, or a hole left to be drilled. */
export function solidInside(extrude, sketch, [cu, cv], r) {
  const inside = (p) => Array.isArray(p) && Math.hypot(p[0] - cu, p[1] - cv) < r
  const piece = (k) => String(k).split('@')[0]
  const picks = [extrude?.regions, extrude?.regionPick?.keys].flatMap((x) => (Array.isArray(x) ? x : []))
  const keys = new Set(picks.filter((q) => typeof q !== 'object').map(piece))
  return picks.some((q) => inside(q?.at)) || (sketch?.regions ?? []).some((x) => keys.has(piece(x.key)) && inside(x.inside))
}
