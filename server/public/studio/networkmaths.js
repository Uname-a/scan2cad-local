// SPDX-License-Identifier: AGPL-3.0-only
// A patch network as it is drawn over the scan (PARITY.md X26, networkform.js):
// what lies under the pointer, what a click or a drag then asks of the engine,
// and the engine's answer in the words of its rows. Without the page.
//
// net: { nodes: [{ id, at }], curves: [{ id, from, to, via, crease, spans }] },
// as reverse_network_read gives it. drafts: curves drawn that close nothing
// yet: [{ points, crease }], mm.

/** The places a curve goes through, from its first point to its last. */
export function runOf(curve, net) {
  const at = (id) => net.nodes.find((n) => n.id === id)?.at
  return [at(curve.from), ...(curve.via ?? []), at(curve.to)].filter(Boolean)
}

/** How near a place on the page is to a stretch, and how far along it, 0 to 1. */
function toStretch([x, y], a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const l = dx * dx + dy * dy
  const k = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0
  return { off: Math.hypot(x - a[0] - k * dx, y - a[1] - k * dy), k }
}

/**
 * What is under the pointer: { kind: 'node', id, at }, { kind: 'grip', curve, index, at }, { kind: 'curve', curve, at }, a
 * draft's own point { kind: 'draft', at }, or null. onPage(p): a place on the page; reach: pixels. Points before lines.
 */
export function underPointer(p, { net, drafts = [] }, onPage, reach) {
  let best = null
  const take = (got, off, most) => {
    if (off <= most && (!best || off < best.off)) best = { ...got, off }
  }
  const spot = (at, got) => {
    const [x, y] = onPage(at)
    take({ ...got, at }, Math.hypot(x - p[0], y - p[1]), reach)
  }
  for (const n of net.nodes) spot(n.at, { kind: 'node', id: n.id })
  for (const c of net.curves) (c.via ?? []).forEach((at, index) => spot(at, { kind: 'grip', curve: c.id, index }))
  for (const d of drafts) for (const at of d.points) spot(at, { kind: 'draft' })
  if (best) return clean(best)
  const line = (run, got) => {
    for (let i = 1; i < run.length; i++) {
      const { off, k } = toStretch(p, onPage(run[i - 1]), onPage(run[i]))
      take({ ...got, at: run[i - 1].map((v, j) => v + k * (run[i][j] - v)) }, off, 0.7 * reach)
    }
  }
  for (const c of net.curves) line(runOf(c, net), { kind: 'curve', curve: c.id })
  drafts.forEach((d, index) => line(d.points, { kind: 'draftCurve', index }))
  return best && clean(best)
}
const clean = ({ off: _off, ...rest }) => rest

/** Whether drawn curves can close a region together with each other: as many joined ends as make a ring. Places nearer than snap are one. */
export function mayClose(drafts, snap = 0.5) {
  const spots = []
  const id = (p) => {
    const i = spots.findIndex((q) => Math.hypot(...q.map((v, k) => v - p[k])) <= snap)
    return i >= 0 ? i : spots.push(p) - 1
  }
  const root = []
  const find = (i) => (root[i] === undefined || root[i] === i ? i : find(root[i]))
  let ring = false
  for (const { points } of drafts)
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [find(id(points[i - 1])), find(id(points[i]))]
      if (a === b) ring = true
      else root[a] = b
    }
  return ring
}

/** An edge pulled out by so much: the three curves that make the next patch beside it. */
export function pulledOut(run, by) {
  const moved = run.map((p) => p.map((v, i) => v + by[i]))
  return [{ points: [run[0], moved[0]] }, { points: moved }, { points: [moved.at(-1), run.at(-1)] }]
}

/** The strip's spans one more or fewer, 2 to 20; from Auto, from what the patch beside it has now. */
export const spansFrom = (spans, now, by) => Math.max(2, Math.min(20, (spans ?? now ?? 4) + by))

/** The net a patch has along a curve now, or null: the first side names the net's first number. */
export function spansNow(curve, patches) {
  for (const p of patches ?? []) {
    const side = (p.sides ?? []).findIndex((ids) => ids.includes(curve))
    if (side >= 0) return p.net?.[side % 2] ?? null
  }
  return null
}

/** The corners of triangles that lie on one place made one, by the bits of their numbers: { P, of }, of the point of each corner. */
function welded(soup) {
  const count = soup.length / 3
  const bits = new Int32Array(soup.buffer, soup.byteOffset, soup.length)
  let room = 1024
  while (room < 2 * count) room *= 2
  const slots = new Int32Array(room).fill(-1)
  const of = new Int32Array(count)
  const first = []
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [bits[3 * i], bits[3 * i + 1], bits[3 * i + 2]]
    let h = Math.imul(Math.imul(x ^ (x >>> 15), 0x9e3779b1) ^ Math.imul(y ^ (y >>> 13), 0x85ebca6b) ^ Math.imul(z ^ (z >>> 14), 0xc2b2ae35), 0x27d4eb2f)
    h = (h ^ (h >>> 16)) & (room - 1)
    for (; slots[h] >= 0; h = (h + 1) & (room - 1)) {
      const j = 3 * first[slots[h]]
      if (bits[j] === x && bits[j + 1] === y && bits[j + 2] === z) break
    }
    if (slots[h] < 0) {
      slots[h] = first.length
      first.push(i)
    }
    of[i] = slots[h]
  }
  const P = new Float32Array(3 * first.length)
  first.forEach((i, k) => P.set(soup.subarray(3 * i, 3 * i + 3), 3 * k))
  return { P, of }
}

/**
 * How the scan bends at each of its points, 1/mm: over nothing where it bulges, under it where it is hollow, 0 where it is
 * flat; the middle over the ways round the point, evened out over its neighbours. { P, bend } for triangles of nine numbers.
 */
export function bendsOf(soup) {
  const { P, of } = welded(soup)
  const n = P.length / 3
  const N = new Float64Array(3 * n)
  for (let t = 0; t < of.length; t += 3) {
    const [a, b, c] = [3 * of[t], 3 * of[t + 1], 3 * of[t + 2]]
    const [ux, uy, uz, vx, vy, vz] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2], P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    for (const k of [a, b, c]) {
      N[k] += x
      N[k + 1] += y
      N[k + 2] += z
    }
  }
  for (let k = 0; k < N.length; k += 3) {
    const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1
    N[k] /= l
    N[k + 1] /= l
    N[k + 2] /= l
  }
  const shares = new Uint32Array(n)
  /** What each side of a triangle gives both its ends, their middle. */
  const over = (give) => {
    const sum = new Float32Array(n)
    shares.fill(0)
    for (let t = 0; t < of.length; t += 3)
      for (let s = 0; s < 3; s++) {
        const [i, j] = [of[t + s], of[t + ((s + 1) % 3)]]
        if (i === j) continue
        sum[i] += give(i, j)
        sum[j] += give(j, i)
        shares[i]++
        shares[j]++
      }
    return sum.map((v, i) => v / (shares[i] || 1))
  }
  let bend = over((i, j) => {
    const [a, b] = [3 * i, 3 * j]
    const [x, y, z] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    return ((N[b] - N[a]) * x + (N[b + 1] - N[a + 1]) * y + (N[b + 2] - N[a + 2]) * z) / (x * x + y * y + z * z || 1)
  })
  for (let k = 0; k < 2; k++) {
    const was = bend
    bend = over((i, j) => (was[i] + was[j]) / 2)
  }
  return { P, bend }
}

/** The place among the curves given of the one an engine's refusal names, "curves[5]: …"; none named, past them all. */
export const refusedCurve = (error) => Number(/\bcurves\[(\d+)\]/.exec(error ?? '')?.[1] ?? Infinity)

/** The engine's `curves` for drafts. */
export const curvesOf = (drafts) => drafts.map(({ points, crease }) => ({ points, ...(crease ? { crease: true } : {}) }))
