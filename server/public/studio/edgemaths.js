// SPDX-License-Identifier: AGPL-3.0-only
// The rounded and bevelled edges among the regions the wizards leave (PARITY.md
// X16), without the page: which of the part's sharp edges such a region stands
// along, as the engine reads the scan there (reverse_body_fillet_read), and
// which edges are one feature: those of one size.

/** A sharp edge lies this many times the radius or the bevel's width off the region at most, and a little, mm. */
const BESIDE = 0.9
const LITTLE = 0.3
/** A size is taken to the half millimetre where the reading lies by it, else to 0.05 mm. */
const HALF = 0.1

function sizeOf(e) {
  const v = Number(e.distance ?? e.radius)
  if (!(v > 0)) return null
  const half = Math.round(2 * v) / 2
  return half > 0 && Math.abs(half - v) <= Math.max(HALF, Math.min(0.25, 2 * (Number(e.sigma) || 0))) ? half : Math.max(0.05, Math.round(20 * v) / 20)
}
function offPlaces(P, p) {
  let best = Infinity
  for (let i = 0; i < P.length; i += 3) best = Math.min(best, (P[i] - p[0]) ** 2 + (P[i + 1] - p[1]) ** 2 + (P[i + 2] - p[2]) ** 2)
  return Math.sqrt(best)
}

/**
 * What to try along edges, the largest first: { which: 'fillet' | 'chamfer', body, size, mids (a place on each edge),
 * ids (the regions they stand for), area, key }.
 * read: [{ body, which, edges }], the engine's reading of each body's sharp edges as rounds and as bevels; left: the
 * regions left, { id, area, why: 'round' | 'chamfer', P: places over it }.
 */
export function edgeTries(read, left) {
  const groups = new Map()
  for (const { body, which, edges } of read) {
    const own = left.filter((r) => r.why === (which === 'fillet' ? 'round' : 'chamfer'))
    for (const e of edges) {
      if (!(which === 'fillet' ? e.round : e.chamfer) || !Array.isArray(e.mid)) continue
      const size = sizeOf(e)
      if (!size) continue
      const beside = own.map((r) => ({ r, off: offPlaces(r.P, e.mid) })).sort((a, b) => a.off - b.off)[0]
      if (!beside || beside.off > BESIDE * size + LITTLE) continue
      const key = `${which} ${body} ${size}`
      const g = groups.get(key) ?? { which, body, size, mids: [], ids: [], area: 0, key }
      groups.set(key, g)
      g.mids.push(e.mid)
      if (!g.ids.includes(beside.r.id)) g.ids.push(beside.r.id), (g.area += beside.r.area)
    }
  }
  return [...groups.values()].sort((a, b) => b.area - a.area)
}
/** One try as the engine's feature: its edges by a place on each, as every round numbers them anew. */
export const edgeFeature = ({ which, body, size, mids }) => ({ kind: which, body, edges: mids.map((at) => ({ through: { at } })), ...(which === 'fillet' ? { radius: size } : { distance: size }), skipFailing: true })
