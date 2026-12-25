// SPDX-License-Identifier: AGPL-3.0-only
// The open edges of the part's surfaces, for Studio's view (PARITY.md X21): a
// surface is in no STEP file the engine writes, so its rim is read off the
// engine and drawn by itself, to be picked. The engine gives an edge's ends and
// its middle: a line and an arc are drawn as they are, any other curve as the
// arc through those three. The place an edge is picked by is its middle, which
// lies on the curve itself.

const minus = (a, b) => a.map((v, k) => v - b[k])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const long = (a) => Math.sqrt(dot(a, a))

/** How far an arc turns from one of its pieces to the next. */
const STEP = Math.PI / 36

/** Places on an arc from a, by the angles it turns about an axis (a unit) through its centre. */
function turned(centre, axis, a, sweep) {
  const u = minus(a, centre)
  const v = cross(axis, u)
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / STEP - 1e-6))
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (sweep * i) / n
    return centre.map((c, k) => c + u[k] * Math.cos(s) + v[k] * Math.sin(s))
  })
}

/** An edge of the engine's (reverse_body_describe) as places along it; null for a closed one that is no circle, of which too little is known. */
export function placesOf({ kind, mid, ends, axis }) {
  const [a, b] = ends ?? []
  if (!a || !b || !mid) return null
  if (kind === 'line') return [a, b]
  if (long(minus(a, b)) < 1e-6) {
    if (kind !== 'circle' || !axis) return null
    return turned(a.map((v, k) => (v + mid[k]) / 2), axis, a, 2 * Math.PI)
  }
  // The circle through three places: its centre from a, by the two sides from there.
  const [p, q] = [minus(mid, a), minus(b, a)]
  const n = cross(p, q)
  const nn = dot(n, n)
  if (Math.sqrt(nn) < 1e-6 * long(p) * long(q)) return [a, mid, b]
  const [x, y] = [cross(q, n), cross(n, p)]
  const centre = a.map((v, k) => v + (dot(p, p) * x[k] + dot(q, q) * y[k]) / (2 * nn))
  const away = minus(a, centre)
  const to = minus(b, centre)
  const way = n.map((v) => v / Math.sqrt(nn))
  // By way of the middle: a, mid and b go round n's own way.
  const sweep = Math.atan2(dot(cross(away, to), way), dot(away, to))
  return turned(centre, way, a, sweep > 0 ? sweep : sweep + 2 * Math.PI)
}

/**
 * A round face's own seam is told as an edge with one face too, and is not open. Round a rim every end meets one other
 * end: a seam's meet two, on a rim it comes down on, or none, at a pole.
 */
function open(edges) {
  const key = (p) => p.map((v) => Math.round(v * 1e4)).join()
  const at = new Map()
  for (const e of edges) for (const p of e.ends ?? []) at.set(key(p), (at.get(key(p)) ?? 0) + 1)
  return edges.filter(({ ends }) => ends && (key(ends[0]) === key(ends[1]) || ends.some((p) => at.get(key(p)) === 2)))
}

/** The same by number, those that cannot be drawn too. [{ body, edge, length, mid, ends, faces }] */
export const openEdges = (json) => (json?.bodies ?? []).flatMap((b) => open((b.edgeList ?? []).filter((e) => e.faces?.length === 1)).map((e) => ({ body: b.id, edge: e.index, length: e.length ?? 0, mid: e.mid, ends: e.ends, faces: e.faces })))

/** The open edges in what the engine describes: [{ body, near, faces, ends: six numbers a piece }], the bodies in hidden left out. */
export function rimsOf(json, hidden = new Set()) {
  return (json?.bodies ?? []).flatMap((b) =>
    hidden.has(b.id)
      ? []
      : open((b.edgeList ?? []).filter((e) => e.faces?.length === 1)).flatMap((e) => {
          const at = placesOf(e)
          // One face for the whole surface: the walk round its rim (edgewalk.js) goes on over the seams in it.
          return at ? [{ body: b.id, near: e.mid, faces: [`body ${b.id}`], ends: at.slice(1).flatMap((p, i) => [...at[i], ...p]) }] : []
        }),
  )
}
