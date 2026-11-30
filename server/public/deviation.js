// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The deviation colour map's arithmetic, apart from three.js so it can be
// tested in Node: the colour scale, a grid for "the readings near here", and
// the part's surface made fine enough to carry the colours.
//
// d is in mm, positive where the scan stands outside the part (the part too
// small there), negative where it lies inside (the part too big); NaN where
// no scan was near enough to read.

/** The scale's stops, as RGB 0..1. Within tolerance one green, so "in" reads
 *  at a glance; past it, yellow to red outside and cyan to blue inside. No
 *  scan a darker grey than the green: the two were as bright as each other,
 *  one colour to an eye that tells red from green poorly (AUDIT-2026-11-30 U14). */
export const SCALE = {
  within: [0.18, 0.72, 0.29],
  outNear: [1.0, 0.83, 0.0],
  outFar: [0.86, 0.12, 0.14],
  inNear: [0.25, 0.8, 0.88],
  inFar: [0.12, 0.29, 0.86],
  none: [0.42, 0.44, 0.48],
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** The colour of a reading against tolerance T and range R (both ± mm). */
export function colourOf(d, T, R) {
  if (Number.isNaN(d)) return SCALE.none
  const a = Math.abs(d)
  if (a <= T) return SCALE.within
  const t = R > T ? Math.min(1, (a - T) / (R - T)) : 1
  return d > 0 ? mix(SCALE.outNear, SCALE.outFar, t) : mix(SCALE.inNear, SCALE.inFar, t)
}

/** A CSS gradient of the scale from −R to +R, for the legend. */
export function legendGradient(T, R) {
  const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`
  const at = (v) => `${(((v + R) / (2 * R)) * 100).toFixed(2)}%`
  return `linear-gradient(to right, ${css(SCALE.inFar)} 0%, ${css(SCALE.inNear)} ${at(-T)}, ${css(SCALE.within)} ${at(-T)}, ${css(SCALE.within)} ${at(T)}, ${css(SCALE.outNear)} ${at(T)}, ${css(SCALE.outFar)} 100%)`
}

/** Packed readings (x, y, z, d per reading) on a uniform grid. */
export function readingGrid(packed, cell) {
  const n = packed.length / 4
  const min = [Infinity, Infinity, Infinity]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) min[k] = Math.min(min[k], packed[4 * i + k])
  const cells = new Map()
  const key = (x, y, z) => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)
  const idx = (v, k) => Math.floor((v - min[k]) / cell)
  for (let i = 0; i < n; i++) {
    const kk = key(idx(packed[4 * i], 0), idx(packed[4 * i + 1], 1), idx(packed[4 * i + 2], 2))
    let list = cells.get(kk)
    if (!list) cells.set(kk, (list = []))
    list.push(i)
  }
  /**
   * The reading at a point: the nearest one within `radius`, as it is —
   * averaging neighbours would smooth a deviation away. NaN where that one
   * has no scan, or none is near.
   */
  function at(x, y, z, radius = cell) {
    let best = radius * radius
    let found = -1
    const cx = idx(x, 0)
    const cy = idx(y, 1)
    const cz = idx(z, 2)
    const reach = Math.max(1, Math.ceil(radius / cell))
    for (let a = -reach; a <= reach; a++)
      for (let b = -reach; b <= reach; b++)
        for (let c = -reach; c <= reach; c++) {
          const list = cells.get(key(cx + a, cy + b, cz + c))
          if (!list) continue
          for (const i of list) {
            const dx = packed[4 * i] - x
            const dy = packed[4 * i + 1] - y
            const dz = packed[4 * i + 2] - z
            const q = dx * dx + dy * dy + dz * dz
            if (q <= best) {
              best = q
              found = i
            }
          }
        }
    return found < 0 ? NaN : packed[4 * found + 3]
  }
  return { at }
}

/** Area of a triangle soup (9 floats per triangle). */
export function surfaceArea(pos) {
  let area = 0
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2]
    const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2]
    area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
  }
  return area
}

/**
 * The triangle soup split until no edge is longer than h, so colours read at
 * its corners follow the readings. Each triangle splits at the midpoint of
 * its longest edge; its normal is kept. Coarse first, every triangle to one
 * size before any is split finer: at maxTriangles the whole surface is as fine
 * as it got, not its first faces fine and the rest as they came.
 */
export function refine(pos, nrm, h, maxTriangles = 400000) {
  // Each triangle: its nine numbers, and which of the given ones it came from.
  let P = Array.from(pos)
  let from = Array.from({ length: pos.length / 9 }, (_, i) => i)
  const longest = (p, o) => {
    let k = 0
    let l = -1
    for (let e = 0; e < 3; e++) {
      const a = o + 3 * e
      const b = o + 3 * ((e + 1) % 3)
      const d = (p[a] - p[b]) ** 2 + (p[a + 1] - p[b + 1]) ** 2 + (p[a + 2] - p[b + 2]) ** 2
      if (d > l) {
        l = d
        k = e
      }
    }
    return [k, l]
  }
  let top = 0
  for (let o = 0; o < P.length; o += 9) top = Math.max(top, longest(P, o)[1])
  // Pass by pass, the length allowed halved (in squares: by a half) until it is h: the triangles split at their own place,
  // the other half at the end, where this pass comes to it in its turn.
  const h2 = h * h
  let limit = top
  while (limit > h2 && from.length < maxTriangles) {
    limit = Math.max(h2, limit / 2)
    for (let i = 0; i < from.length && from.length < maxTriangles; i++) {
      const o = 9 * i
      for (;;) {
        const [k, l] = longest(P, o)
        if (l <= limit || from.length >= maxTriangles) break
        const a = o + 3 * k
        const b = o + 3 * ((k + 1) % 3)
        const c = o + 3 * ((k + 2) % 3)
        const m = [(P[a] + P[b]) / 2, (P[a + 1] + P[b + 1]) / 2, (P[a + 2] + P[b + 2]) / 2]
        const A = P.slice(a, a + 3)
        const B = P.slice(b, b + 3)
        const C = P.slice(c, c + 3)
        P.push(...m, ...B, ...C)
        from.push(from[i])
        const keep = [...A, ...m, ...C]
        for (let q = 0; q < 9; q++) P[o + q] = keep[q]
      }
    }
  }
  const normals = new Float32Array(P.length)
  for (let i = 0; i < from.length; i++) for (let c = 0; c < 9; c++) normals[9 * i + c] = nrm[9 * from[i] + (c % 3)]
  return { positions: new Float32Array(P), normals }
}

/** Share of readings within ±T, and of the readings at all, as percentages. */
export function shares(values, T) {
  let n = 0
  let read = 0
  let within = 0
  for (const d of values) {
    n++
    if (Number.isNaN(d)) continue
    read++
    if (Math.abs(d) <= T) within++
  }
  return { within: read ? (100 * within) / read : 0, unread: n ? (100 * (n - read)) / n : 0, read }
}

/** A range that shows the spread: the 95th percentile of |d|, between 2T and 10T, rounded to a tidy step. */
export function defaultRange(values, T) {
  const a = []
  for (const d of values) if (!Number.isNaN(d)) a.push(Math.abs(d))
  if (!a.length) return 5 * T
  a.sort((x, y) => x - y)
  const p95 = a[Math.floor(a.length * 0.95)]
  const r = Math.min(10 * T, Math.max(2 * T, p95))
  const step = r < 1 ? 0.1 : r < 5 ? 0.5 : 1
  return Math.max(step, Math.ceil(r / step) * step)
}
