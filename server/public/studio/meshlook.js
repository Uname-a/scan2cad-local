// SPDX-License-Identifier: AGPL-3.0-only
// A scan's triangles shaded smooth, and coloured by how they bend (PARITY.md
// X41): a normal and a colour for each corner. In the worker (scan.worker.js);
// wear.js draws with them.

/** Rounds of smoothing: of the normals before they are read, of the bends after. A scan's noise bends more than its faces. */
const NORMALS = 4
const BENDS = 6
/** The full colours stand for the bend that this share of the surface stays under. */
const SHARE = 0.9

/** Each vertex's normal: its triangles' own, each by its area; unit. */
function vertexNormals(P, of, count) {
  const N = new Float32Array(3 * count)
  for (let c = 0; c < of.length; c += 3) {
    const o = 3 * c
    const [ax, ay, az] = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]]
    const [bx, by, bz] = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]]
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) N[3 * of[c + k] + j] += n[j]
  }
  return unitAll(N)
}
function unitAll(N) {
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1
    N[i] /= l
    N[i + 1] /= l
    N[i + 2] /= l
  }
  return N
}
/** Every vertex's numbers (w of them) with its neighbours' added, over the triangles' sides. */
function spread(X, w, of) {
  const next = X.slice()
  const told = new Float32Array(X.length / w).fill(1)
  for (let c = 0; c < of.length; c++) {
    const a = of[c]
    const b = of[c % 3 === 2 ? c - 2 : c + 1]
    for (let k = 0; k < w; k++) {
      next[w * a + k] += X[w * b + k]
      next[w * b + k] += X[w * a + k]
    }
    told[a]++
    told[b]++
  }
  for (let i = 0; i < next.length; i++) next[i] /= told[(i / w) | 0]
  return next
}

/** How each vertex bends, 1/mm: a ball of radius r outside 1/r, a hollow below zero. P: nine numbers a triangle, of: each corner's vertex, count of them. */
export function bends(P, of, count) {
  let N = vertexNormals(P, of, count)
  for (let i = 0; i < NORMALS; i++) N = unitAll(spread(N, 3, of))
  const sum = new Float32Array(count)
  const n = new Float32Array(count)
  for (let c = 0; c < of.length; c++) {
    const d = c % 3 === 2 ? c - 2 : c + 1
    const [a, b] = [of[c], of[d]]
    const [x, y, z] = [P[3 * d] - P[3 * c], P[3 * d + 1] - P[3 * c + 1], P[3 * d + 2] - P[3 * c + 2]]
    const far = x * x + y * y + z * z
    if (a === b || far < 1e-12) continue
    // By how long the side is: over a short one the noise is all there is.
    const bend = x * (N[3 * b] - N[3 * a]) + y * (N[3 * b + 1] - N[3 * a + 1]) + z * (N[3 * b + 2] - N[3 * a + 2])
    for (const v of [a, b]) {
      sum[v] += bend
      n[v] += far
    }
  }
  let H = sum.map((s, v) => (n[v] ? s / n[v] : 0))
  for (let i = 0; i < BENDS; i++) H = spread(H, 1, of)
  return H
}

/** A bend's colour, −1 (in) to 1 (out), as the graphics card takes one: blue, a light grey where flat, red. */
export function bendColour(v) {
  const [flat, far] = [[0.62, 0.62, 0.6], v > 0 ? [0.72, 0.06, 0.04] : [0.03, 0.16, 0.72]]
  const t = Math.min(1, Math.abs(v)) ** 0.8
  return flat.map((c, k) => c + (far[k] - c) * t)
}

/** { normals: a corner's normal, three whole numbers of 32767; colours: three of 255; full: the bend of the full colours, 1/mm }. */
export function lookOf(P, { of, count }) {
  const N = vertexNormals(P, of, count)
  const H = bends(P, of, count)
  const some = Float32Array.from({ length: Math.min(count, 200000) }, (_, i) => Math.abs(H[Math.floor((i * count) / Math.min(count, 200000))])).sort()
  const full = some[Math.floor(SHARE * (some.length - 1))] || 1
  const normals = new Int16Array(3 * of.length)
  const colours = new Uint8Array(3 * of.length)
  const own = new Uint8Array(3 * count)
  for (let v = 0; v < count; v++) bendColour(H[v] / full).forEach((c, k) => (own[3 * v + k] = Math.round(255 * c)))
  for (let c = 0; c < of.length; c++)
    for (let k = 0; k < 3; k++) {
      normals[3 * c + k] = Math.round(32767 * N[3 * of[c] + k])
      colours[3 * c + k] = own[3 * of[c] + k]
    }
  return { normals, colours, full }
}
