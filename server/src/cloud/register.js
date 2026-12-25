// SPDX-License-Identifier: AGPL-3.0-only
// Scans placed on one another (CLEANUP.md phase 3): the arithmetic, on clouds
// in hand. A rough fit by shape — each scan thinned to an even few thousand
// points, each point described by the turn of the surface round it (FPFH),
// like points matched across two scans and the fit most of them agree on kept
// (RANSAC) — then a fine fit (ICP, point to plane). Several scans are fitted
// together: each pair is tried, the scans joined from those held still along
// the pairs that share most, then each fitted again to all the others, so the
// error is spread over them rather than piled up along a chain. A fit that
// another fits nearly as well (a symmetric part) or that shares too little is
// said so and not used. Also: a fit from three or more pairs of points picked
// on two scans (K26), and from marker dots matched by the distances among them
// (K27).
//
// Poses are 16 numbers, column-major, as three.js keeps a matrix.

import { Grid, eigen3, localFits, spacingOf } from './grid.js'

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
/** Revo Scan needs 10 % of a scan on the others; so does this. */
export const MIN_OVERLAP = 0.1
/** A second fit with this share of the best one's overlap, placed elsewhere: the answer is not sure. */
const AMBIGUOUS = 0.9
/** A fit that passes more than this share of a scan inside the other is not the part as it is. */
export const MAX_INSIDE = 0.02
/** The best fit turned half round is taken in its place only where it scores this much more (fitTwo). */
const TURN_BETTER = 0.05
/** Two fits are told apart by what passes inside only where it differs by this many times the scatter of its count (asGood). */
const TOLD_BY = 2
/** The step a fit is turned by about each of the scan's axes to find another nearly as good (fitTwo), degrees. */
const SPIN_STEP = 20

// ---------------------------------------------------------------- poses

/** a after b: b applied first. */
export function compose(a, b) {
  const out = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return out
}

/** A rigid pose's inverse. */
export function invert(m) {
  const t = [m[12], m[13], m[14]]
  const out = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r] * t[0] + out[4 + r] * t[1] + out[8 + r] * t[2])
  return out
}

export const applyTo = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]

/** A pose from a rotation (row-major 3 × 3) and a move. */
export function poseFrom(R, t) {
  return [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, t[0], t[1], t[2], 1]
}

/** Whether 16 numbers are a rigid pose: a turn (no stretch, no mirror) and a move. */
export function isRigid(m, tol = 1e-3) {
  if (!Array.isArray(m) || m.length !== 16 || !m.every(Number.isFinite)) return false
  if (Math.abs(m[3]) > tol || Math.abs(m[7]) > tol || Math.abs(m[11]) > tol || Math.abs(m[15] - 1) > tol) return false
  const c = [0, 1, 2].map((j) => [m[4 * j], m[4 * j + 1], m[4 * j + 2]])
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (Math.abs(dot(c[i], c[j]) - (i === j ? 1 : 0)) > tol) return false
  const det = c[0][0] * (c[1][1] * c[2][2] - c[1][2] * c[2][1]) - c[1][0] * (c[0][1] * c[2][2] - c[0][2] * c[2][1]) + c[2][0] * (c[0][1] * c[1][2] - c[0][2] * c[1][1])
  return det > 0
}

/** The angle a pose turns by, degrees. */
export function turnOf(m) {
  return (Math.acos(Math.max(-1, Math.min(1, (m[0] + m[5] + m[10] - 1) / 2))) * 180) / Math.PI
}

/** A turn by the vector w (axis × angle, radians), as a row-major 3 × 3. */
export function rodrigues(w) {
  const th = Math.hypot(w[0], w[1], w[2])
  if (th < 1e-12) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1]
  const [x, y, z] = w.map((v) => v / th)
  const c = Math.cos(th)
  const s = Math.sin(th)
  const C = 1 - c
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]
}

/** Points (x y z each) moved by a pose: new arrays; normals turned with them where given. */
export function posed(P, n, m, N = null) {
  const out = new Float32Array(n * 3)
  const nout = N ? new Float32Array(n * 3) : null
  for (let i = 0; i < n; i++) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    out[3 * i] = m[0] * x + m[4] * y + m[8] * z + m[12]
    out[3 * i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
    out[3 * i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    if (N) {
      const a = N[3 * i]
      const b = N[3 * i + 1]
      const c = N[3 * i + 2]
      nout[3 * i] = m[0] * a + m[4] * b + m[8] * c
      nout[3 * i + 1] = m[1] * a + m[5] * b + m[9] * c
      nout[3 * i + 2] = m[2] * a + m[6] * b + m[10] * c
    }
  }
  return N ? { positions: out, normals: nout } : out
}

/** How far a pose's points stray from another's on these points, on average (mm): two fits told apart. */
function apart(a, b, P, n) {
  let s = 0
  const step = Math.max(1, Math.floor(n / 500))
  let m = 0
  for (let i = 0; i < n; i += step, m++) {
    const p = applyTo(a, P[3 * i], P[3 * i + 1], P[3 * i + 2])
    const q = applyTo(b, P[3 * i], P[3 * i + 1], P[3 * i + 2])
    s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  }
  return m ? s / m : 0
}

// ---------------------------------------------------------------- a fit from pairs of points

/** A symmetric n × n's eigenvalues and vectors (Jacobi): { values, vectors: vectors[j] the j-th, as a list }. */
function jacobi(A, n) {
  const a = A.map((row) => row.slice())
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q]
    if (off < 1e-24) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
        const c = 1 / Math.sqrt(t * t + 1)
        const s = t * c
        for (let k = 0; k < n; k++) {
          const akp = a[k][p]
          const akq = a[k][q]
          a[k][p] = c * akp - s * akq
          a[k][q] = s * akp + c * akq
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k]
          const aqk = a[q][k]
          a[p][k] = c * apk - s * aqk
          a[q][k] = s * apk + c * aqk
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p]
          const vkq = v[k][q]
          v[k][p] = c * vkp - s * vkq
          v[k][q] = s * vkp + c * vkq
        }
      }
    }
  }
  return { values: a.map((row, i) => row[i]), vectors: Array.from({ length: n }, (_, j) => v.map((row) => row[j])) }
}

/**
 * The rigid pose that best carries points a onto points b (flat lists, x y z each; weights w or all 1): Horn's
 * quaternion fit, least squares.
 */
export function fitPairs(a, b, count, w = null) {
  let W = 0
  const ca = [0, 0, 0]
  const cb = [0, 0, 0]
  for (let i = 0; i < count; i++) {
    const wi = w ? w[i] : 1
    W += wi
    for (let k = 0; k < 3; k++) {
      ca[k] += wi * a[3 * i + k]
      cb[k] += wi * b[3 * i + k]
    }
  }
  for (let k = 0; k < 3; k++) {
    ca[k] /= W
    cb[k] /= W
  }
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < count; i++) {
    const wi = w ? w[i] : 1
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[3 * r + c] += wi * (a[3 * i + r] - ca[r]) * (b[3 * i + c] - cb[c])
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ]
  const e = jacobi(N, 4)
  let best = 0
  for (let j = 1; j < 4; j++) if (e.values[j] > e.values[best]) best = j
  const [q0, qx, qy, qz] = e.vectors[best]
  const R = [
    q0 * q0 + qx * qx - qy * qy - qz * qz,
    2 * (qx * qy - q0 * qz),
    2 * (qx * qz + q0 * qy),
    2 * (qy * qx + q0 * qz),
    q0 * q0 - qx * qx + qy * qy - qz * qz,
    2 * (qy * qz - q0 * qx),
    2 * (qz * qx - q0 * qy),
    2 * (qz * qy + q0 * qx),
    q0 * q0 - qx * qx - qy * qy + qz * qz,
  ]
  const t = [0, 1, 2].map((r) => cb[r] - (R[3 * r] * ca[0] + R[3 * r + 1] * ca[1] + R[3 * r + 2] * ca[2]))
  return poseFrom(R, t)
}

/**
 * Three-point alignment (K26): the pose that carries the points picked on one scan (from) onto the same places picked
 * on another (to), [[x, y, z] …] each. Refused with fewer than three pairs, or with points along a line. Returns
 * { pose, errors (mm, each pair's), rms }.
 */
export function pairsPose(from, to) {
  if (!Array.isArray(from) || !Array.isArray(to) || from.length !== to.length) throw new Error('As many points on one scan as on the other.')
  if (from.length < 3) throw new Error('Three pairs of points at least.')
  const n = from.length
  const a = Float64Array.from(from.flat())
  const b = Float64Array.from(to.flat())
  for (const [P, what] of [[a, 'first'], [b, 'second']]) {
    // Along a line: the spread across the line nothing next to the spread along it.
    const c = [0, 1, 2].map((k) => P.filter((_, i) => i % 3 === k).reduce((s, v) => s + v, 0) / n)
    const cov = [0, 0, 0, 0, 0, 0]
    for (let i = 0; i < n; i++) {
      const d = [0, 1, 2].map((k) => P[3 * i + k] - c[k])
      cov[0] += d[0] * d[0]
      cov[1] += d[0] * d[1]
      cov[2] += d[0] * d[2]
      cov[3] += d[1] * d[1]
      cov[4] += d[1] * d[2]
      cov[5] += d[2] * d[2]
    }
    const v = eigen3(cov).values.map((x) => Math.sqrt(Math.max(0, x / n)))
    if (!(v[2] > 1e-6) || v[1] < 0.05 * v[2]) throw new Error(`The points on the ${what} scan lie along a line: pick them spread over the part.`)
  }
  const pose = fitPairs(a, b, n)
  const errors = from.map((p, i) => {
    const q = applyTo(pose, ...p)
    return Math.hypot(q[0] - to[i][0], q[1] - to[i][1], q[2] - to[i][2])
  })
  return { pose, errors, rms: Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / n) }
}

// ---------------------------------------------------------------- thinning and describing

/** A seeded random number, 0 … 1. */
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The points thinned to one a cell of size mm, each the middle of its cell's: { positions, count }. */
export function voxelDown(P, n, size) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = P[3 * i + a]
      if (v < lo[a]) lo[a] = v
      if (v > hi[a]) hi[a] = v
    }
  }
  const nx = Math.floor((hi[0] - lo[0]) / size) + 1
  const ny = Math.floor((hi[1] - lo[1]) / size) + 1
  const cells = new Map()
  const sums = []
  for (let i = 0; i < n; i++) {
    const key = Math.floor((P[3 * i] - lo[0]) / size) + nx * (Math.floor((P[3 * i + 1] - lo[1]) / size) + ny * Math.floor((P[3 * i + 2] - lo[2]) / size))
    let c = cells.get(key)
    if (c === undefined) {
      c = sums.length / 4
      cells.set(key, c)
      sums.push(0, 0, 0, 0)
    }
    sums[4 * c] += P[3 * i]
    sums[4 * c + 1] += P[3 * i + 1]
    sums[4 * c + 2] += P[3 * i + 2]
    sums[4 * c + 3]++
  }
  const m = sums.length / 4
  const out = new Float32Array(m * 3)
  for (let c = 0; c < m; c++) for (let a = 0; a < 3; a++) out[3 * c + a] = sums[4 * c + a] / sums[4 * c + 3]
  return { positions: out, count: m }
}

/** The cell size that thins these points to about `target`. */
export function voxelFor(P, n, target) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], P[3 * i + a])
      hi[a] = Math.max(hi[a], P[3 * i + a])
    }
  }
  let size = Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 80)
  for (let k = 0; k < 4; k++) {
    const m = voxelDown(P, n, size).count
    if (Math.abs(m - target) < 0.15 * target) break
    size *= Math.sqrt(m / target)
  }
  return size
}

/** Normals turned to face away from the points' middle: the same way on two scans of one part. */
/**
 * Normals turned to face out of the part, the same way all over (Hoppe, 1992): from the point furthest from the
 * middle, whose outside is plain, each neighbour turned to agree with the one it is reached from, the flattest joins
 * first (a tree over the neighbours, Prim's), so a sharp edge is crossed last. Each piece apart is begun the same way.
 */
export function orient(P, N, n, grid, k = 8) {
  const c = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) c[a] += P[3 * i + a] / n
  const done = new Uint8Array(n)
  const idx = new Int32Array(k)
  const d2 = new Float64Array(k)
  // A binary heap of [cost, from, to].
  const heap = []
  const push = (e) => {
    heap.push(e)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p][0] <= heap[i][0]) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i], heap[m]]
        i = m
      }
    }
    return top
  }
  const visit = (i) => {
    done[i] = 1
    const m = grid.knn(i, k, idx, d2)
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      if (done[j]) continue
      const dot = N[3 * i] * N[3 * j] + N[3 * i + 1] * N[3 * j + 1] + N[3 * i + 2] * N[3 * j + 2]
      push([1 - Math.abs(dot), i, j])
    }
  }
  let left = n
  while (left > 0) {
    // The seed: the furthest from the middle of those not reached, its normal turned away from the middle.
    let seed = -1
    let far = -1
    for (let i = 0; i < n; i++) {
      if (done[i]) continue
      const d = (P[3 * i] - c[0]) ** 2 + (P[3 * i + 1] - c[1]) ** 2 + (P[3 * i + 2] - c[2]) ** 2
      if (d > far) {
        far = d
        seed = i
      }
    }
    const out = (P[3 * seed] - c[0]) * N[3 * seed] + (P[3 * seed + 1] - c[1]) * N[3 * seed + 1] + (P[3 * seed + 2] - c[2]) * N[3 * seed + 2]
    if (out < 0) for (let a = 0; a < 3; a++) N[3 * seed + a] = -N[3 * seed + a]
    visit(seed)
    left--
    while (heap.length) {
      const [, i, j] = pop()
      if (done[j]) continue
      const dot = N[3 * i] * N[3 * j] + N[3 * i + 1] * N[3 * j + 1] + N[3 * i + 2] * N[3 * j + 2]
      if (dot < 0) for (let a = 0; a < 3; a++) N[3 * j + a] = -N[3 * j + a]
      visit(j)
      left--
    }
  }
}

/**
 * The points at or near a scan's open edge (where it stops: the side never scanned, a hole's rim): 1 for each. A point
 * on an edge has its neighbours all to one side: seen round it in its tangent plane, they leave a gap wider than a
 * right angle (as PCL's boundary estimation does).
 */
export function nearEdges(P, N, n, grid, r) {
  const edge = new Uint8Array(n)
  const ang = []
  for (let i = 0; i < n; i++) {
    const nx = N[3 * i]
    const ny = N[3 * i + 1]
    const nz = N[3 * i + 2]
    // A basis of the tangent plane: u across the normal, w = n × u.
    let ux = Math.abs(nx) < 0.9 ? 0 : -nz
    let uy = Math.abs(nx) < 0.9 ? -nz : 0
    let uz = Math.abs(nx) < 0.9 ? ny : nx
    const ul = Math.hypot(ux, uy, uz) || 1
    ux /= ul
    uy /= ul
    uz /= ul
    const wx = ny * uz - nz * uy
    const wy = nz * ux - nx * uz
    const wz = nx * uy - ny * ux
    ang.length = 0
    grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], r, (j) => {
      if (j === i) return
      const dx = P[3 * j] - P[3 * i]
      const dy = P[3 * j + 1] - P[3 * i + 1]
      const dz = P[3 * j + 2] - P[3 * i + 2]
      ang.push(Math.atan2(dx * wx + dy * wy + dz * wz, dx * ux + dy * uy + dz * uz))
    })
    if (ang.length < 4) {
      edge[i] = 1
      continue
    }
    ang.sort((a, b) => a - b)
    let gap = ang[0] + 2 * Math.PI - ang[ang.length - 1]
    for (let k = 1; k < ang.length; k++) gap = Math.max(gap, ang[k] - ang[k - 1])
    if (gap > Math.PI / 2) edge[i] = 1
  }
  // Grown by a cell or two: what lies next to an edge is near it.
  const near = edge.slice()
  for (let i = 0; i < n; i++) {
    if (!edge[i]) continue
    grid.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], r, (j) => {
      near[j] = 1
    })
  }
  return near
}

/**
 * How much of a scan, placed by T, contradicts the other: lies near its surface but off it, across it — inside the
 * part, or out in front of it, where the other looked and saw nothing — away from its open edges, beyond which nothing
 * was seen either way. A placement that passes a scan through the part (one side turned onto the other) or stands
 * it in the air beside it puts points there; the true one does not. Except the far side of a thin wall: behind the
 * other's surface and facing the other way, as a plate's top lies over its bottom, is the part as it is (a 2.5 mm
 * plate's true pose read 43 % inside without this, and could not be found).
 */
export function intrusion(src, T, dst, gate, reach, step = 1) {
  const S = src.vox
  const D = dst.vox
  const d = [0]
  let inside = 0
  let seen = 0
  for (let i = 0; i < S.n; i += step) {
    seen++
    const [x, y, z] = applyTo(T, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
    const j = nearest(dst.coarse, x, y, z, reach, d)
    if (j < 0 || D.edge[j] || d[0] <= gate * gate) continue
    // Off its surface across it — inside the part, or out in front where it looked and saw nothing — not beside it.
    const off = (x - D.P[3 * j]) * D.N[3 * j] + (y - D.P[3 * j + 1]) * D.N[3 * j + 1] + (z - D.P[3 * j + 2]) * D.N[3 * j + 2]
    if (!(Math.abs(off) > gate && off * off > 0.5 * d[0])) continue
    if (off < 0) {
      const nx = S.N[3 * i]
      const ny = S.N[3 * i + 1]
      const nz = S.N[3 * i + 2]
      const facing = (T[0] * nx + T[4] * ny + T[8] * nz) * D.N[3 * j] + (T[1] * nx + T[5] * ny + T[9] * nz) * D.N[3 * j + 1] + (T[2] * nx + T[6] * ny + T[10] * nz) * D.N[3 * j + 2]
      if (facing < -0.5) continue
    }
    inside++
  }
  return seen ? inside / seen : 0
}

const BINS = 11
const DIM = 3 * BINS

/**
 * Each point's FPFH (Rusu, 2009): how the surface turns between it and its neighbours within radius, as three
 * histograms of 11 — the same at the same place of two scans, whatever their poses. Returns { F (33 a point), ok (1
 * where it had neighbours enough) }.
 */
export function describe(P, N, n, grid, radius) {
  const spf = new Float32Array(n * DIM)
  const nbr = new Array(n)
  const ok = new Uint8Array(n)
  const h = new Float32Array(DIM)
  for (let i = 0; i < n; i++) {
    const px = P[3 * i]
    const py = P[3 * i + 1]
    const pz = P[3 * i + 2]
    const ux = N[3 * i]
    const uy = N[3 * i + 1]
    const uz = N[3 * i + 2]
    const list = []
    h.fill(0)
    let m = 0
    grid.near(px, py, pz, radius, (j, d2) => {
      if (j === i || d2 < 1e-12) return
      list.push(j, Math.sqrt(d2))
      const d = Math.sqrt(d2)
      const dx = (P[3 * j] - px) / d
      const dy = (P[3 * j + 1] - py) / d
      const dz = (P[3 * j + 2] - pz) / d
      // The Darboux frame: u the normal here, v across to the neighbour, w the third.
      let vx = uy * dz - uz * dy
      let vy = uz * dx - ux * dz
      let vz = ux * dy - uy * dx
      const vl = Math.hypot(vx, vy, vz)
      if (vl < 1e-9) return
      vx /= vl
      vy /= vl
      vz /= vl
      const wx = uy * vz - uz * vy
      const wy = uz * vx - ux * vz
      const wz = ux * vy - uy * vx
      const nx = N[3 * j]
      const ny = N[3 * j + 1]
      const nz = N[3 * j + 2]
      const alpha = vx * nx + vy * ny + vz * nz
      const phi = ux * dx + uy * dy + uz * dz
      const theta = Math.atan2(wx * nx + wy * ny + wz * nz, ux * nx + uy * ny + uz * nz)
      h[Math.min(BINS - 1, Math.max(0, Math.floor(((alpha + 1) / 2) * BINS)))]++
      h[BINS + Math.min(BINS - 1, Math.max(0, Math.floor(((phi + 1) / 2) * BINS)))]++
      h[2 * BINS + Math.min(BINS - 1, Math.max(0, Math.floor(((theta + Math.PI) / (2 * Math.PI)) * BINS)))]++
      m++
    })
    nbr[i] = list
    if (m >= 5) {
      ok[i] = 1
      for (let k = 0; k < DIM; k++) spf[i * DIM + k] = (h[k] * 100) / m
    }
  }
  const F = new Float32Array(n * DIM)
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue
    const list = nbr[i]
    let wsum = 0
    for (let k = 0; k < DIM; k++) h[k] = 0
    for (let a = 0; a < list.length; a += 2) {
      const j = list[a]
      if (!ok[j]) continue
      const w = radius / Math.max(list[a + 1], 1e-6) / 4
      wsum += 1
      for (let k = 0; k < DIM; k++) h[k] += w * spf[j * DIM + k]
    }
    for (let k = 0; k < DIM; k++) h[k] = spf[i * DIM + k] + (wsum ? h[k] / wsum : 0)
    // Each of the three histograms summing to 100 again.
    for (let b = 0; b < 3; b++) {
      let s = 0
      for (let k = 0; k < BINS; k++) s += h[b * BINS + k]
      for (let k = 0; k < BINS; k++) F[i * DIM + b * BINS + k] = s > 0 ? (h[b * BINS + k] * 100) / s : 0
    }
  }
  return { F, ok }
}

/**
 * The thinned points' normals NQ (m of them, at Q) turned as the scan's own normals face (own, one for each of its
 * n points P): true where done, false where the scan's own cannot be trusted.
 */
function facingFrom(own, P, n, Q, NQ, m, v) {
  // Each thinned point's own normal: its nearest point's, from those the scan has.
  const g = new Grid(P, n, v)
  const at = new Float32Array(m * 3)
  const has = new Uint8Array(m)
  for (let i = 0; i < m; i++) {
    let best = -1
    let bd = Infinity
    g.near(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2], v, (j, d2) => {
      if (d2 < bd) {
        bd = d2
        best = j
      }
    })
    if (best < 0) continue
    const l = Math.hypot(own[3 * best], own[3 * best + 1], own[3 * best + 2])
    if (!(l > 0.5)) continue
    for (let a = 0; a < 3; a++) at[3 * i + a] = own[3 * best + a] / l
    has[i] = 1
  }
  // Normals of a scan whose program left them unturned face this way and that from point to point: not trusted where
  // more than a tenth of points within two spacings face against each other (Revo's: 0.0 to 0.4 %), or a tenth of the
  // thinned points have none. Read on the points as they are: thinned, a thin shell's two faces are neighbours.
  let got = 0
  for (let i = 0; i < m; i++) got += has[i]
  const r = 2 * (spacingOf(P, n) || v / 4)
  const step = Math.max(1, Math.floor(n / 20000))
  let pairs = 0
  let against = 0
  for (let i = 0; i < n; i += step) {
    g.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], r, (j) => {
      if (j === i) return
      pairs++
      if (own[3 * i] * own[3 * j] + own[3 * i + 1] * own[3 * j + 1] + own[3 * i + 2] * own[3 * j + 2] < 0) against++
    })
  }
  if (got < 0.9 * m || !pairs || against > 0.1 * pairs) return false
  for (let i = 0; i < m; i++) {
    if (has[i] && NQ[3 * i] * at[3 * i] + NQ[3 * i + 1] * at[3 * i + 1] + NQ[3 * i + 2] * at[3 * i + 2] < 0) for (let a = 0; a < 3; a++) NQ[3 * i + a] = -NQ[3 * i + a]
  }
  return true
}

/**
 * A scan made ready to be fitted: its points thinned to cells of v mm, with normals and descriptions (vox), and an
 * even sample of at most `dense` of them as they are, with normals, for the last fine fit. P: its points, an even
 * sample first (store.js), in the frame it stands in now. N: its own normals, where it has them (a scanner's), to tell
 * which way each faces.
 */
export function prepareScan(P, n, v, { dense = 40000, N: own = null } = {}) {
  const vox = voxelDown(P, n, v)
  const vg = new Grid(vox.positions, vox.count, 2 * v)
  const vf = localFits(vox, vg, 12)
  // Which way each faces: as the scanner's own normals say, where the scan has them and they agree among neighbours
  // (K70). Turned by the shape alone, a thin shell's two faces join round its rim and half the scan can end up facing
  // in: 47 to 64 % of three Revo scans did. Else by the shape.
  const byOwn = own ? facingFrom(own, P, n, vox.positions, vf.normals, vox.count, v) : false
  if (!byOwn) orient(vox.positions, vf.normals, vox.count, vg)
  const edge = nearEdges(vox.positions, vf.normals, vox.count, vg, 2.5 * v)
  // A coarser grid for the wide searches (describing, and what passes inside): fewer cells to read.
  const coarse = new Grid(vox.positions, vox.count, 5 * v)
  const { F, ok } = describe(vox.positions, vf.normals, vox.count, coarse, 5 * v)
  const dn = Math.min(n, dense)
  const DP = Float32Array.from(P.subarray(0, dn * 3))
  const ds = spacingOf(DP, dn) || v
  const dg = new Grid(DP, dn, Math.max(2 * ds, 1e-4))
  const df = localFits({ positions: DP, count: dn }, dg, 12)
  // Each turned as its own normal faces, or the thinned point nearest it (K70): the fine fit tells a sheet's faces
  // apart.
  const near = [0]
  const N = df.normals
  for (let i = 0; i < dn; i++) {
    let W = own
    let j = i
    if (!byOwn) {
      W = vf.normals
      j = nearest(vg, DP[3 * i], DP[3 * i + 1], DP[3 * i + 2], 2 * v, near)
      if (j < 0) continue
    }
    if (N[3 * i] * W[3 * j] + N[3 * i + 1] * W[3 * j + 1] + N[3 * i + 2] * W[3 * j + 2] < 0) for (let k = 0; k < 3; k++) N[3 * i + k] = -N[3 * i + k]
  }
  return { vox: { P: vox.positions, N: vf.normals, n: vox.count, F, ok, edge }, grid: vg, coarse, dense: { P: DP, N: df.normals, n: dn, spacing: ds }, v }
}

// ---------------------------------------------------------------- fitting two scans

/** The nearest of a grid's points to (x, y, z) within r: its index, or −1; its distance² in out[0]. */
const nearest = (grid, x, y, z, r, out) => grid.closest(x, y, z, r, out)

/**
 * The nearest of a grid's points to (x, y, z) within r whose normal (NQ) faces the same way as (a, b, c), not
 * against it: its index, or −1; its distance² in out[0]. The two faces of a sheet thinner than the gate are told
 * apart so (CLEANUP.md K70): one face is not laid on the other.
 */
const nearestFacing = (grid, x, y, z, r, out, NQ, a, b, c) => grid.closest(x, y, z, r, out, NQ, a, b, c)

/** For each of A's points `from`, the nearest description among B's points `among`: a map from A's point to B's. */
function nearestOf(FA, from, FB, among) {
  const out = new Map()
  for (const i of from) {
    let best = -1
    let bd = Infinity
    const oi = i * DIM
    for (const j of among) {
      const oj = j * DIM
      let d = 0
      for (let k = 0; k < DIM && d < bd; k++) {
        const e = FA[oi + k] - FB[oj + k]
        d += e * e
      }
      if (d < bd) {
        bd = d
        best = j
      }
    }
    if (best >= 0) out.set(i, best)
  }
  return out
}

/**
 * The points worth matching: of those described, the share `keep` whose descriptions stand furthest from the scan's
 * usual one — edges, holes, corners — and not the flats, all alike, which only match by chance. At most max, evenly.
 */
function distinctive(F, ok, n, keep, max, rand) {
  const mean = new Float64Array(DIM)
  let m = 0
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue
    m++
    for (let k = 0; k < DIM; k++) mean[k] += F[i * DIM + k]
  }
  if (!m) return []
  for (let k = 0; k < DIM; k++) mean[k] /= m
  const d = []
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue
    let s = 0
    for (let k = 0; k < DIM; k++) s += (F[i * DIM + k] - mean[k]) ** 2
    d.push([s, i])
  }
  d.sort((a, b) => b[0] - a[0])
  const top = d.slice(0, Math.max(50, Math.ceil(keep * d.length))).map((x) => x[1])
  const mask = new Uint8Array(n)
  for (const i of top) mask[i] = 1
  return someOf(mask, n, max, rand)
}

/** Up to `max` of the indices where ok is set, evenly. */
function someOf(ok, n, max, rand) {
  const all = []
  for (let i = 0; i < n; i++) if (ok[i]) all.push(i)
  if (all.length <= max) return all
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all.slice(0, max)
}

/**
 * How much of the points (posed by T; every step-th) lie within gate of the grid's, and their RMS distance — to the
 * plane where normals are given — over the nearest 90 % of them: a sharp edge's few stragglers left out. NP: P's own
 * normals, turned as NQ's: each point then counted on one facing its way only (K70), a thin wall's other face not.
 */
export function measure(P, n, T, Q, NQ, grid, gate, step = 1, NP = null) {
  const d = [0]
  let seen = 0
  const r2 = []
  for (let i = 0; i < n; i += step) {
    seen++
    const [x, y, z] = applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2])
    let j
    if (NP && NQ) {
      const a = NP[3 * i]
      const b = NP[3 * i + 1]
      const c = NP[3 * i + 2]
      j = nearestFacing(grid, x, y, z, gate, d, NQ, T[0] * a + T[4] * b + T[8] * c, T[1] * a + T[5] * b + T[9] * c, T[2] * a + T[6] * b + T[10] * c)
    } else j = nearest(grid, x, y, z, gate, d)
    if (j < 0) continue
    if (NQ) {
      const r = (x - Q[3 * j]) * NQ[3 * j] + (y - Q[3 * j + 1]) * NQ[3 * j + 1] + (z - Q[3 * j + 2]) * NQ[3 * j + 2]
      r2.push(r * r)
    } else r2.push(d[0])
  }
  const on = r2.length
  if (!on) return { overlap: 0, rms: Infinity, on }
  r2.sort((a, b) => a - b)
  const m = Math.max(1, Math.ceil(0.9 * on))
  let s = 0
  for (let k = 0; k < m; k++) s += r2[k]
  return { overlap: on / seen, rms: Math.sqrt(s / m), on }
}

/** A 6 × 6 system solved (Gauss, partial pivoting): x, or null where it has no answer. */
export function solve6(A, b) {
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < 6; c++) {
    let p = c
    for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-18) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < 6; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(6).fill(0)
  for (let r = 5; r >= 0; r--) {
    let s = M[r][6]
    for (let k = r + 1; k < 6; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/**
 * The fine fit (ICP, point to plane): P (n points) moved from T0 onto the grid's points Q, with normals NQ, at each
 * gate in turn (how far a point may lie from its match, mm, shrinking). NP: P's own normals, turned the same way as
 * NQ's (out of the part): each point then matched only with one facing its way (K70). Returns { T, overlap, rms } at
 * the last gate.
 */
export function icp(P, n, T0, Q, NQ, grid, gates, { iters = 15, NP = null } = {}) {
  let T = T0.slice()
  const d = [0]
  const X = new Float64Array(n * 3)
  const J = new Float64Array(6)
  const H = new Float64Array(36)
  for (const gate of gates) {
    for (let it = 0; it < iters; it++) {
      H.fill(0)
      const b = new Array(6).fill(0)
      // About the moving points' middle, for a system that is well put.
      const c = [0, 0, 0]
      for (let i = 0; i < n; i++) {
        const x = P[3 * i]
        const y = P[3 * i + 1]
        const z = P[3 * i + 2]
        for (let a = 0; a < 3; a++) {
          const v = T[a] * x + T[4 + a] * y + T[8 + a] * z + T[12 + a]
          X[3 * i + a] = v
          c[a] += v / n
        }
      }
      let m = 0
      const huber = gate / 3
      for (let i = 0; i < n; i++) {
        const x = X[3 * i]
        const y = X[3 * i + 1]
        const z = X[3 * i + 2]
        let j
        if (NP) {
          const a = NP[3 * i]
          const b = NP[3 * i + 1]
          const e = NP[3 * i + 2]
          j = nearestFacing(grid, x, y, z, gate, d, NQ, T[0] * a + T[4] * b + T[8] * e, T[1] * a + T[5] * b + T[9] * e, T[2] * a + T[6] * b + T[10] * e)
        } else j = nearest(grid, x, y, z, gate, d)
        if (j < 0) continue
        const nx = NQ[3 * j]
        const ny = NQ[3 * j + 1]
        const nz = NQ[3 * j + 2]
        const r = (x - Q[3 * j]) * nx + (y - Q[3 * j + 1]) * ny + (z - Q[3 * j + 2]) * nz
        const w = Math.abs(r) <= huber ? 1 : huber / Math.abs(r)
        const px = x - c[0]
        const py = y - c[1]
        const pz = z - c[2]
        J[0] = py * nz - pz * ny
        J[1] = pz * nx - px * nz
        J[2] = px * ny - py * nx
        J[3] = nx
        J[4] = ny
        J[5] = nz
        for (let a = 0; a < 6; a++) {
          b[a] -= w * J[a] * r
          for (let e = a; e < 6; e++) H[6 * a + e] += w * J[a] * J[e]
        }
        m++
      }
      if (m < 12) break
      let tr = 0
      const A = [0, 1, 2, 3, 4, 5].map((a) => Array.from(H.subarray(6 * a, 6 * a + 6)))
      for (let a = 0; a < 6; a++) {
        for (let e = 0; e < a; e++) A[a][e] = A[e][a]
        tr += A[a][a]
      }
      // A little damping, so a surface that can slide along itself (a flat, a cylinder) is not thrown far.
      for (let a = 0; a < 6; a++) A[a][a] += 1e-6 * tr + 1e-9
      const x = solve6(A, b)
      if (!x) break
      const R = rodrigues(x.slice(0, 3))
      const t = [0, 1, 2].map((r) => c[r] + x[3 + r] - (R[3 * r] * c[0] + R[3 * r + 1] * c[1] + R[3 * r + 2] * c[2]))
      T = compose(poseFrom(R, t), T)
      if (Math.hypot(x[0], x[1], x[2]) < 1e-7 && Math.hypot(x[3], x[4], x[5]) < 1e-5 * gate) break
    }
  }
  return { T, ...measure(P, n, T, Q, NQ, grid, gates.at(-1), 1, NP) }
}

/** Every rough fit the matches agree on (RANSAC): [{ T, votes }], most votes first, those alike merged. */
function roughFits(A, B, pairs, v, rand, { tries = 200000, keep = 24, sure = [] } = {}) {
  const C = pairs.length
  if (C < 3) return []
  const tol = 2 * v
  const found = []
  // Each match's two points, side by side.
  const ends = Float64Array.from(pairs.flatMap(([i, j]) => [A[3 * i], A[3 * i + 1], A[3 * i + 2], B[3 * j], B[3 * j + 1], B[3 * j + 2]]))
  const a3 = new Float64Array(9)
  const b3 = new Float64Array(9)
  const dist = (P, i, j) => Math.hypot(P[3 * i] - P[3 * j], P[3 * i + 1] - P[3 * j + 1], P[3 * i + 2] - P[3 * j + 2])
  let tested = 0
  for (let it = 0; it < tries && tested < 12000; it++) {
    // Half the draws from the mutual matches alone, where there are enough of them.
    const pickOne = sure.length >= 10 && it % 2 ? () => sure[Math.floor(rand() * sure.length)] : () => Math.floor(rand() * C)
    const s = [pickOne(), pickOne(), pickOne()]
    if (s[0] === s[1] || s[1] === s[2] || s[0] === s[2]) continue
    let fine = true
    for (const [x, y] of [[0, 1], [1, 2], [0, 2]]) {
      const da = dist(A, pairs[s[x]][0], pairs[s[y]][0])
      const db = dist(B, pairs[s[x]][1], pairs[s[y]][1])
      if (da < 4 * v || db < 4 * v || Math.min(da, db) / Math.max(da, db) < 0.9) {
        fine = false
        break
      }
    }
    if (!fine) continue
    for (let k = 0; k < 3; k++) {
      for (let a = 0; a < 3; a++) {
        a3[3 * k + a] = A[3 * pairs[s[k]][0] + a]
        b3[3 * k + a] = B[3 * pairs[s[k]][1] + a]
      }
    }
    const T = fitPairs(a3, b3, 3)
    tested++
    let votes = 0
    for (let c = 0; c < 6 * C; c += 6) {
      const x = ends[c]
      const y = ends[c + 1]
      const z = ends[c + 2]
      if (Math.abs(T[0] * x + T[4] * y + T[8] * z + T[12] - ends[c + 3]) < tol && Math.abs(T[1] * x + T[5] * y + T[9] * z + T[13] - ends[c + 4]) < tol && Math.abs(T[2] * x + T[6] * y + T[10] * z + T[14] - ends[c + 5]) < tol) votes++
    }
    if (votes < 4) continue
    found.push({ T, votes })
  }
  found.sort((x, y) => y.votes - x.votes)
  // Those alike (the same fit found again) counted once.
  const kept = []
  for (const f of found) {
    if (kept.length >= keep * 2) break
    if (kept.some((k) => apart(k.T, f.T, A, Math.min(A.length / 3, 2000)) < 2 * v)) continue
    kept.push(f)
  }
  return kept
}

/**
 * One scan (src) fitted onto another (dst), both as prepareScan made them, in the frames they stand in: { T (src
 * into dst's frame), overlap (share of src on dst), rms (mm), ambiguous, second (the other fit's overlap) }, or
 * null where nothing fitted.
 */
export function fitTwo(src, dst, { seed = 1 } = {}) {
  const v = src.v
  const rand = rng(seed)
  const S = src.vox
  const D = dst.vox
  // The distinctive points of each matched both ways; those that find each other (mutual) the surer.
  const ks = distinctive(S.F, S.ok, S.n, 0.4, 2000, rand)
  const kd = distinctive(D.F, D.ok, D.n, 0.4, 2000, rand)
  const fwd = nearestOf(S.F, ks, D.F, kd)
  const back = nearestOf(D.F, kd, S.F, ks)
  const pairs = []
  const sure = []
  for (const [i, j] of fwd) {
    if (back.get(j) === i) sure.push(pairs.length)
    pairs.push([i, j])
  }
  for (const [j, i] of back) if (fwd.get(i) !== j) pairs.push([i, j])
  const rough = roughFits(S.P, D.P, pairs, v, rand, { sure })
  if (!rough.length) return null
  const dgrid = dst.grid
  // The rough fits judged by how much of the scan they lay on the other, less what they pass through it; the best
  // few, told apart, made fine.
  const scored = rough
    .map((r) => {
      // On a tenth of its points: enough to rank them.
      const step = Math.max(1, Math.floor(S.n / 1000))
      const m = measure(S.P, S.n, r.T, D.P, D.N, dgrid, 2 * v, step, S.N)
      return { ...r, ...m, score: scoreOf(m.overlap, intrusion(src, r.T, dst, 2 * v, 4 * v, step)) }
    })
    .sort((x, y) => y.score - x.score)
  const tried = []
  for (const r of scored) {
    if (tried.length >= 8) break
    if (tried.some((t) => apart(t.start, r.T, S.P, S.n) < 3 * v)) continue
    tried.push({ start: r.T })
  }
  const sample = (max) => {
    const sub = someOf(new Uint8Array(S.n).fill(1), S.n, max, rand)
    const SP = new Float32Array(sub.length * 3)
    const SN = new Float32Array(sub.length * 3)
    sub.forEach((i, j) => {
      SP.set(S.P.subarray(3 * i, 3 * i + 3), 3 * j)
      SN.set(S.N.subarray(3 * i, 3 * i + 3), 3 * j)
    })
    return [SP, sub.length, SN]
  }
  const judge = (T) => {
    const m = measure(S.P, S.n, T, D.P, D.N, dgrid, 1.5 * v, 1, S.N)
    const out = intrusion(src, T, dst, 1.5 * v, 6 * v)
    const inside = Math.max(out, intrusion(dst, invert(T), src, 1.5 * v, 6 * v))
    return { T, ...m, inside, scatter: Math.sqrt(inside / (inside === out ? S.n : D.n)), score: scoreOf(m.overlap, inside) }
  }
  /** Ranked on a thousand points, as the starts below: a fit's worth judged both ways. */
  const quickly = (T1) => {
    const step = Math.max(1, Math.floor(S.n / 1000))
    const m = measure(S.P, S.n, T1, D.P, D.N, dgrid, 1.5 * v, step, S.N)
    const back = Math.max(1, Math.floor(D.n / 1000))
    return { T: T1, score: scoreOf(m.overlap, Math.max(intrusion(src, T1, dst, 1.5 * v, 6 * v, step), intrusion(dst, invert(T1), src, 1.5 * v, 6 * v, back))) }
  }
  /** The fit T turned by SPIN_STEP at a time about each of the scan's own axes, through its middle: the best two told apart, made fine. */
  const spins = (T) => {
    const ms = middleOf(S.P, S.n)
    const quick = []
    for (const u of axesOf(S.P, S.n, ms)) {
      for (let deg = SPIN_STEP; deg < 360; deg += SPIN_STEP) {
        const T0 = compose(T, turnAbout(u, ms, deg))
        quick.push(quickly(icp(few, nf, T0, D.P, D.N, dgrid, [3 * v, 1.5 * v, v], { iters: 8, NP: fewN }).T))
      }
    }
    quick.sort((x, y) => y.score - x.score)
    const out = []
    for (const q of quick) {
      if (out.length >= 2) break
      if (apart(q.T, T, S.P, S.n) < 5 * v || out.some((o) => apart(o.T, q.T, S.P, S.n) < 2 * v)) continue
      out.push(q)
    }
    return out.map((q) => judge(icp(more, nm, q.T, D.P, D.N, dgrid, [1.5 * v, v], { iters: 10, NP: moreN }).T))
  }
  // A short fine fit on each, on a thousand points; then a full one on the best three told apart.
  const [few, nf, fewN] = sample(1000)
  const short = tried.map((t) => judge(icp(few, nf, t.start, D.P, D.N, dgrid, [6 * v, 3 * v, 1.5 * v], { iters: 8, NP: fewN }).T)).sort((x, y) => y.score - x.score)
  const [more, nm, moreN] = sample(3000)
  const picked = []
  for (const f of short) {
    if (picked.length >= 3) break
    if (picked.some((p) => apart(p.T, f.T, S.P, S.n) < 2 * v)) continue
    picked.push(f)
  }
  const fined = picked.map((f) => judge(icp(more, nm, f.T, D.P, D.N, dgrid, [1.5 * v, v], { iters: 10, NP: moreN }).T)).sort((x, y) => y.score - x.score || x.rms - y.rms)
  // Where the best contradicts the other (passes inside it), the best turned half round each of the scan's own axes
  // and fitted from there, its middle kept where the best put it, and laid on the other's middle: a part nearly the
  // same turned end for end, matched by its edges alone, found the right way round. The matched points seldom offer
  // that pose themselves. Only then, and taken only where clearly better: tried after every fit, on Revo's merges a
  // turned fit nearly as good made a near-symmetric part's right fit doubtful, and one a little better (a cup's 17 %
  // in common against 12 %) was wrong. Nor only where the best itself is so contradicted: Revo's D-shaped plate laid
  // beside the other, 23 % in common and passing through nothing, hid the one laid on it turned over (91 % in common,
  // 7.6 % inside), and with it the way to the true place (35 %, nothing inside). So the first that lays as much on the
  // other as the best and passes inside it is turned; where it is not the best, about its own middle alone, which found
  // the plate and takes a sixth of the time. Ranked on a thousand points, as the starts above; the best two
  // told apart, where better than the best, made fine.
  const turned = []
  const through = fined.find((f) => f.inside > MAX_INSIDE && f.overlap >= fined[0].overlap)
  if (through) {
    const ms = middleOf(S.P, S.n)
    const md = middleOf(D.P, D.n)
    const quick = []
    const near = [3 * v, 1.5 * v, v]
    for (const M of halfTurns(S.P, S.n, ms)) {
      const T = compose(through.T, M)
      const at = applyTo(T, ...ms)
      const laid = T.slice()
      for (let a = 0; a < 3; a++) laid[12 + a] += md[a] - at[a]
      for (const [T0, gates] of through === fined[0] ? [[T, near], [laid, [10 * v, 5 * v, ...near]]] : [[T, near]]) {
        quick.push(quickly(icp(few, nf, T0, D.P, D.N, dgrid, gates, { iters: 8, NP: fewN }).T))
      }
    }
    quick.sort((x, y) => y.score - x.score)
    for (const q of quick) {
      if (turned.length >= 2 || q.score <= fined[0].score) break
      if (turned.some((t) => apart(t.start, q.T, S.P, S.n) < 2 * v)) continue
      turned.push({ start: q.T })
    }
    for (let k = 0; k < turned.length; k++) turned[k] = judge(icp(more, nm, turned[k].start, D.P, D.N, dgrid, [1.5 * v, v], { iters: 10, NP: moreN }).T)
  }
  // The best turned a little about each of its own axes and fitted from there (K70): a part nearly round, a cup with
  // a ring of lugs, fits nearly as well turned a lug along, and the matched points seldom offer that pose. Revo's cup
  // was placed turned 30° so, and doubted on no seed. A turn that lands elsewhere nearly as good makes the fit
  // ambiguous; one clearly better is taken.
  const spun = fined.length ? spins(fined[0].T) : []
  const better = [...turned, ...spun].filter((t) => t.score > fined[0].score + TURN_BETTER)
  const fine = [...fined, ...better].sort((x, y) => y.score - x.score || x.rms - y.rms)
  const best = fine[0]
  // Another fit, elsewhere, nearly as good: a part that looks the same turned (a symmetric one). Any of them, not the
  // best scored alone: that one may be out for passing inside or lying loosely where the next is not.
  const elsewhere = [...fine.slice(1), ...spun.filter((t) => !better.includes(t))].sort((x, y) => y.score - x.score).filter((f) => apart(f.T, best.T, S.P, S.n) > 5 * v)
  const other = elsewhere.find((f) => asGood(f, best)) ?? elsewhere[0]
  const second = other ? other.score : 0
  return {
    T: best.T,
    overlap: best.overlap,
    rms: best.rms,
    inside: best.inside,
    scatter: best.scatter,
    ambiguous: Boolean(other && asGood(other, best)),
    second,
  }
}

/** The mean of points. */
function middleOf(P, n) {
  const c = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) c[a] += P[3 * i + a] / n
  return c
}

/**
 * How thin a scan is: the spread of its thinned points across their thinnest axis over that along their longest (each
 * the root of its variance). A sheet seen from one side, its walls part way down, reads 0.03; the cup 0.4.
 */
export function thinness(scan) {
  const { P, n } = scan.vox
  const c = middleOf(P, n)
  const cov = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const x = P[3 * i] - c[0]
    const y = P[3 * i + 1] - c[1]
    const z = P[3 * i + 2] - c[2]
    cov[0] += x * x
    cov[1] += x * y
    cov[2] += x * z
    cov[3] += y * y
    cov[4] += y * z
    cov[5] += z * z
  }
  const v = eigen3(cov.map((x) => x / n)).values.map((x) => Math.sqrt(Math.max(0, x)))
  return Math.min(...v) / (Math.max(...v) || 1)
}

/** The three axes of points' spread, through their middle c. */
function axesOf(P, n, c = middleOf(P, n)) {
  const cov = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const x = P[3 * i] - c[0]
    const y = P[3 * i + 1] - c[1]
    const z = P[3 * i + 2] - c[2]
    cov[0] += x * x
    cov[1] += x * y
    cov[2] += x * z
    cov[3] += y * y
    cov[4] += y * z
    cov[5] += z * z
  }
  return eigen3(cov.map((x) => x / n)).vectors
}

/** A turn by deg degrees about the axis u through the point c, as a pose. */
function turnAbout(u, c, deg) {
  const R = rodrigues(u.map((x) => (x * deg * Math.PI) / 180))
  return poseFrom(R, [0, 1, 2].map((r) => c[r] - (R[3 * r] * c[0] + R[3 * r + 1] * c[1] + R[3 * r + 2] * c[2])))
}

/** Half turns of points about each of their three axes (their spread's), through their middle c: three poses. */
function halfTurns(P, n, c = middleOf(P, n)) {
  return axesOf(P, n, c).map((u) => turnAbout(u, c, 180))
}

/** What passes inside counts this many times against what is in common. */
const INSIDE_COSTS = 20
/** A fit's worth: the share of a scan it lays on the other, less INSIDE_COSTS times the share it passes inside it. */
const scoreOf = (overlap, inside) => overlap - INSIDE_COSTS * inside

/**
 * Whether one fit is nearly as good as the best: its score within a tenth of the best's overlap, or within what the
 * points passing inside can tell. Those are few and count twenty times: where two scans share little, a handful
 * decides. Revo's cup shares 11 % with another of its scans, the turntable, at any turn; one turn read 14 points of
 * 7,774 inside and the next 21, a gap of 0.018 where a tenth of the overlap is 0.011, and the cup was placed 70 mm off
 * as told apart. f and best: { score, overlap, inside, scatter (of inside: a count's, its root), rms }.
 */
export const asGood = (f, best) => {
  const scatter = Math.hypot(f.scatter, best.scatter)
  return best.score - f.score <= Math.max((1 - AMBIGUOUS) * best.overlap, TOLD_BY * INSIDE_COSTS * scatter) && f.inside - TOLD_BY * f.scatter <= MAX_INSIDE && f.rms <= 1.5 * best.rms
}

/** What a second and third sample are drawn with, added to the pair's seed (fitSteady). */
const SAMPLES = [0, 7919, 15838]

/**
 * One scan fitted onto another from two or three samples (CLEANUP.md K58). fitTwo's distinctive points and its draws
 * are a sample: on Revo's merges one seed found nothing in common on the D-shaped plate where the others fitted it
 * 0.005 mm off, and the cap's offered fit came out 6 mm off with one and under 0.7 with the rest. Two are fitted; a
 * third where those two land apart. The fit two samples agree on is taken, not the best scored: the plate's right fit
 * passes 8 % inside the other (its rim seen rounded in one scan, sharp in the other) and scores below a wrong one 23 %
 * in common, which three of ten samples found. It is ambiguous where either of the two is. Unless the third, landing elsewhere, is as good (asGood): then the
 * better of the two places is taken and called ambiguous. Where all three land apart, the best scored is taken and
 * called ambiguous, for the person to judge. Returns fitTwo's answer with samples (how many were fitted), or null where the
 * samples agree on nothing fitted.
 */
export function fitSteady(src, dst, { seed = 1 } = {}) {
  const S = src.vox
  const v = src.v
  const same = (a, b) => (!a && !b) || Boolean(a && b && apart(a.T, b.T, S.P, S.n) < 2 * v)
  const runs = []
  for (const add of SAMPLES) {
    if (runs.length === 2 && same(runs[0], runs[1])) break
    runs.push(fitTwo(src, dst, { seed: seed + add }))
  }
  const f = ofSamples(runs, same)
  return f && { ...f, samples: runs.length }
}

/** The fit of a pair's samples (each a fit or null; same(a, b): whether two land in one place), as fitSteady says, or null. */
export function ofSamples(runs, same) {
  const score = (f) => (f ? scoreOf(f.overlap, f.inside) : -Infinity)
  const better = (a, b) => (score(b) > score(a) || (score(b) === score(a) && b && a && b.rms < a.rms) ? b : a)
  for (let x = 0; x < runs.length; x++) {
    for (let y = x + 1; y < runs.length; y++) {
      if (!same(runs[x], runs[y])) continue
      const f = better(runs[x], runs[y])
      if (!f) return null
      // The one left over, which landed elsewhere: as good as the two or better, and they agree on one of two places.
      const odd = runs.find((r) => r && !same(r, runs[x]) && !same(r, runs[y]))
      if (odd && asGood(odd, f)) return { ...better(f, odd), ambiguous: true }
      // Either's doubt stands: a rival one sample tells apart by a hair, the other finds as good.
      return { ...f, ambiguous: Boolean(runs[x].ambiguous || runs[y].ambiguous) }
    }
  }
  const f = runs.reduce(better)
  return f && { ...f, ambiguous: true }
}

// ---------------------------------------------------------------- several scans

/** Points (and normals) of several scans, each posed: one cloud and its grid. */
function joined(list, gate, which = 'dense') {
  const n = list.reduce((s, x) => s + x.scan[which].n, 0)
  const P = new Float32Array(n * 3)
  const N = new Float32Array(n * 3)
  let o = 0
  for (const { scan, T } of list) {
    const d = scan[which]
    const p = posed(d.P, d.n, T, d.N)
    P.set(p.positions, o)
    N.set(p.normals, o)
    o += d.n * 3
  }
  return { P, N, n, grid: new Grid(P, n, Math.max(gate, 1e-4)) }
}

/**
 * Whether scan a, placed by T in b's frame, lies mostly (80 %) within b's extent: b's box along its own axes, grown by
 * a tenth of its size each way (fitAll, K57).
 */
function within(a, T, b) {
  const B = b.vox
  const c = middleOf(B.P, B.n)
  const cov = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < B.n; i++) {
    const x = B.P[3 * i] - c[0]
    const y = B.P[3 * i + 1] - c[1]
    const z = B.P[3 * i + 2] - c[2]
    cov[0] += x * x
    cov[1] += x * y
    cov[2] += x * z
    cov[3] += y * y
    cov[4] += y * z
    cov[5] += z * z
  }
  const axes = eigen3(cov.map((x) => x / B.n)).vectors
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  const along = (x, y, z, k) => (x - c[0]) * axes[k][0] + (y - c[1]) * axes[k][1] + (z - c[2]) * axes[k][2]
  for (let i = 0; i < B.n; i++) {
    for (let k = 0; k < 3; k++) {
      const t = along(B.P[3 * i], B.P[3 * i + 1], B.P[3 * i + 2], k)
      lo[k] = Math.min(lo[k], t)
      hi[k] = Math.max(hi[k], t)
    }
  }
  const grow = 0.1 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  const A = a.vox
  const step = Math.max(1, Math.floor(A.n / 2000))
  let inside = 0
  let seen = 0
  for (let i = 0; i < A.n; i += step) {
    seen++
    const p = applyTo(T, A.P[3 * i], A.P[3 * i + 1], A.P[3 * i + 2])
    if ([0, 1, 2].every((k) => {
      const t = along(p[0], p[1], p[2], k)
      return t >= lo[k] - grow && t <= hi[k] + grow
    })) inside++
  }
  return inside >= 0.8 * seen
}

/**
 * A placed scan is the far side of a sheet where this share of it or more lies behind the others, facing away
 * (farFaceOf): Revo's Merge_01, a 2.1 mm sheet seen from each side, 80 %; made-up sheets 2 mm thick, each side seen
 * with part of its walls, 61 to 63 % (placed 0.4 to 0.6 mm off), seen with its walls whole 58 %, and the 2.5 mm L
 * turned over 53 % (both placed right: walls seen whole by both scans, as a scanner does not see them); Merge_02's
 * plate 14 %.
 */
const FAR_SIDE = 0.5

/**
 * How much of a placed scan's dense points (T, in the others' frame) lies on the others (a point facing its way
 * within the gate) and how much behind their surface, facing away, within six of the fit's spacings v: the far face
 * of a sheet, a plate's top over its bottom (K70). Returns { on, behind }, shares of the scan.
 */
function farFaceOf(scan, T, others, v) {
  const d = scan.dense
  const reach = 6 * v
  const gate = Math.max(3 * d.spacing, 0.3 * v)
  const u = joined(others, reach)
  const out = [0]
  let behind = 0
  let on = 0
  for (let i = 0; i < d.n; i++) {
    const [x, y, z] = applyTo(T, d.P[3 * i], d.P[3 * i + 1], d.P[3 * i + 2])
    const a = d.N[3 * i]
    const b = d.N[3 * i + 1]
    const e = d.N[3 * i + 2]
    const n = [T[0] * a + T[4] * b + T[8] * e, T[1] * a + T[5] * b + T[9] * e, T[2] * a + T[6] * b + T[10] * e]
    if (nearestFacing(u.grid, x, y, z, gate, out, u.N, ...n) >= 0) {
      on++
      continue
    }
    const j = nearestFacing(u.grid, x, y, z, reach, out, u.N, -n[0], -n[1], -n[2])
    if (j < 0) continue
    const off = (x - u.P[3 * j]) * u.N[3 * j] + (y - u.P[3 * j + 1]) * u.N[3 * j + 1] + (z - u.P[3 * j + 2]) * u.N[3 * j + 2]
    if (off < -gate && off * off > 0.5 * out[0]) behind++
  }
  return { on: on / d.n, behind: behind / d.n }
}

/**
 * A scan this thin (thinness) or thinner is a sheet: its pair fits are checked the other way round (fitAll). Revo's
 * Merge_01, a 2.1 mm sheet, reads 0.011 and 0.019, a made-up sheet seen with its walls part way down 0.02; the
 * D-shaped plate of Merge_02 0.10, the L with a wall at one end 0.15, the cup and the others 0.15 to 0.87.
 */
const THIN = 0.05

/** A pair's fit good enough to place a scan by: not doubtful, enough in common, passing through the other no more. */
const passes = (e) => !e.ambiguous && e.overlap >= MIN_OVERLAP && e.inside <= MAX_INSIDE

/**
 * Markers settle what a scan's shape leaves open (K70): this many of its markers at least matched with the placed
 * scans', not ambiguously. Three can match by chance among a mat's hundred (alignMarkers' FRAME_MIN); the cup's
 * second scan matched 32 of its 63 with the first's.
 */
const MARKERS_SETTLE = 4

/**
 * Where its markers put a scan the shape left open, the close fit from there moves it no more than this (mm), or the
 * shape and the markers do not agree on it. A part moved on its mat lands where its markers put it only by chance;
 * the cup's next lug lies 12 mm round.
 */
const MARKERS_AGREE = 1

/**
 * The far side of a sheet placed by its markers: the close fit from there moves it across the sheet no more than this
 * (mm), or a spacing of its points; along the sheet's normal, which the shape holds only loosely, as far as
 * MARKERS_AGREE.
 */
const MARKERS_ACROSS = 0.1

/**
 * How a scan placed by T, in the frame of the placed scans (others: [{ scan, T }]), lies on them, judged as fitTwo
 * judges a pair: the share of its thinned points on theirs, facing its way, the most it passes through any of them
 * or any passes through it, and the score of the two.
 */
function judgeOn(scan, T, others) {
  const v = scan.v
  const u = joined(others, 1.5 * v, 'vox')
  const S = scan.vox
  const overlap = measure(S.P, S.n, T, u.P, u.N, u.grid, 1.5 * v, 1, S.N).overlap
  let inside = 0
  for (const o of others) {
    const rel = compose(invert(o.T), T)
    inside = Math.max(inside, intrusion(scan, rel, o.scan, 1.5 * v, 6 * v), intrusion(o.scan, invert(rel), scan, 1.5 * v, 6 * v))
  }
  return { overlap, inside, score: scoreOf(overlap, inside) }
}

/**
 * How far a scan's dense points (every few) move from pose a to pose b (mm): the furthest, and the furthest across
 * the line u (a unit vector; the move along it left out).
 */
function moveOf(d, a, b, u = [0, 0, 0]) {
  let worst = 0
  let across = 0
  for (let i = 0; i < d.n; i += 5) {
    const p = applyTo(a, d.P[3 * i], d.P[3 * i + 1], d.P[3 * i + 2])
    const q = applyTo(b, d.P[3 * i], d.P[3 * i + 1], d.P[3 * i + 2])
    const m = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]
    const al = m[0] * u[0] + m[1] * u[1] + m[2] * u[2]
    worst = Math.max(worst, Math.hypot(...m))
    across = Math.max(across, Math.hypot(m[0] - al * u[0], m[1] - al * u[1], m[2] - al * u[2]))
  }
  return { worst, across }
}

/** The mean of a scan's dense normals posed by T, made a unit vector: a sheet's normal, its face being most of it. */
function meanNormal(d, T) {
  const s = [0, 0, 0]
  for (let i = 0; i < d.n; i++) {
    const a = d.N[3 * i]
    const b = d.N[3 * i + 1]
    const e = d.N[3 * i + 2]
    s[0] += T[0] * a + T[4] * b + T[8] * e
    s[1] += T[1] * a + T[5] * b + T[9] * e
    s[2] += T[2] * a + T[6] * b + T[10] * e
  }
  const l = Math.hypot(...s) || 1
  return s.map((x) => x / l)
}

/** A scan fitted closely onto the others ([{ scan, T }]) from T: on its thinned points, then its dense ones. */
function closeOn(scan, T, others) {
  const v = scan.v
  const uv = joined(others, 2 * v, 'vox')
  let U = icp(scan.vox.P, scan.vox.n, T, uv.P, uv.N, uv.grid, [2 * v, 1.5 * v, v], { iters: 10, NP: scan.vox.N }).T
  const gate = Math.max(4 * scan.dense.spacing, 0.5 * v)
  const ud = joined(others, gate)
  const d = scan.dense
  U = icp(d.P, d.n, U, ud.P, ud.N, ud.grid, [gate, gate / 2], { iters: 10, NP: d.N }).T
  return U
}

/**
 * Several scans fitted together (K25). scans: as prepareScan made them, each in the frame it stands in now; fixed:
 * the indices held still (the largest where none). Returns one entry a scan: { T (the move from where it stands),
 * placed, fixed, from (the index it was first placed on), overlap (its share on the others), rms, ambiguous, why,
 * doubt }. doubt, for one not placed because its best fit passes through the others or another is nearly as good:
 * that fit, made fine on the placed ones, for the person to look at and keep or not — { T, from, overlap, rms,
 * inside }; null otherwise. markers: (i) => scan i's markers ([[x, y, z]], in the frame it stands in) or null, asked
 * only for a scan the shape leaves open and those placed; one they settle is placed, byMarkers (how many matched) on
 * its entry (settleByMarkers).
 */
export function fitAll(scans, { fixed = [], log = () => {}, seed = 1, markers = null } = {}) {
  const n = scans.length
  if (!fixed.length) {
    let big = 0
    for (let i = 1; i < n; i++) if (scans[i].dense.n > scans[big].dense.n) big = i
    fixed = [big]
  }
  const held = new Set(fixed)
  const edges = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (held.has(i) && held.has(j)) continue
      const t0 = Date.now()
      const f = fitSteady(scans[i], scans[j], { seed: seed + i * 64 + j })
      // A fit that lays the two scans side by side, each mostly outside the other's extent, checked the other way
      // round (CLEANUP.md K57). A thin part turned over between scans (a plate with a wall at one end) can fit with
      // its wall on the other's and its plate pointing the other way, where neither scan has anything near to
      // contradict it: 135 mm off, and passed. Fitted the other way round, that fit is doubted or lands elsewhere:
      // it is then doubted here too. Not every fit is checked so: the other way's search fails on right fits now and
      // then (a turned part, a cup on Revo's merge), and two scans of one part seen from two sides each lie within
      // the other's extent; two halves of a long part do not, and are checked. Nor are a sheet's (K70): seen from
      // each side, its walls part way down, the one side laid on the other turned over lies 70 % on it and passes
      // through nothing, the truth 23 % (the walls alone): placed 82 mm off. Fitted the other way round it landed
      // 0.7 mm from the truth.
      const thin = thinness(scans[i]) < THIN || thinness(scans[j]) < THIN
      const aside = f && passes(f) && (thin || (!within(scans[i], f.T, scans[j]) && !within(scans[j], invert(f.T), scans[i])))
      const r = aside ? fitSteady(scans[j], scans[i], { seed: seed + j * 64 + i }) : null
      const disagree = Boolean(r) && (!passes(r) || apart(invert(r.T), f.T, scans[i].vox.P, scans[i].vox.n) > 5 * scans[i].v)
      if (f) edges.push({ i, j, ...f, ambiguous: f.ambiguous || disagree })
      log(`Scans ${i + 1} and ${j + 1}: ${f ? `${Math.round(f.overlap * 100)} % in common at ${f.rms.toFixed(3)} mm${f.inside > MAX_INSIDE ? `, but ${Math.round(f.inside * 100)} % of one passes inside the other` : ''}${f.ambiguous ? ', but another fit is nearly as good' : ''}${disagree ? ', but fitted the other way round it lands elsewhere' : ''}` : 'nothing in common found'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
    }
  }
  // From those held still, along the pairs that share most: each scan placed once, on one already placed.
  const out = scans.map((_, i) => ({ T: [...IDENTITY], placed: held.has(i), fixed: held.has(i), from: null, overlap: 0, rms: null, ambiguous: false, why: null, doubt: null }))
  for (;;) {
    let best = null
    for (const e of edges) {
      const fwd = out[e.j].placed && !out[e.i].placed
      const back = out[e.i].placed && !out[e.j].placed
      if (!fwd && !back) continue
      if (e.ambiguous || e.overlap < MIN_OVERLAP || e.inside > MAX_INSIDE) continue
      if (!best || e.overlap > best.e.overlap) best = { e, fwd }
    }
    if (!best) break
    const { e, fwd } = best
    if (fwd) out[e.i] = { ...out[e.i], T: compose(out[e.j].T, e.T), placed: true, from: e.j }
    else out[e.j] = { ...out[e.j], T: compose(out[e.i].T, invert(e.T)), placed: true, from: e.i }
  }
  for (let i = 0; i < n; i++) {
    if (out[i].placed) continue
    const near = edges.filter((e) => (e.i === i && out[e.j].placed) || (e.j === i && out[e.i].placed))
    out[i].ambiguous = near.some((e) => e.ambiguous && e.overlap >= MIN_OVERLAP)
    // Why: another fit as good (a symmetric part); the best fit passing through the other or standing off it; or too
    // little in common.
    out[i].why = out[i].ambiguous ? 'ambiguous' : near.some((e) => e.overlap >= MIN_OVERLAP && e.inside > MAX_INSIDE) ? 'conflict' : 'little'
  }
  // Each placed scan fitted again to all the others placed, a few rounds, the error spread over them.
  const moving = out.map((o, i) => i).filter((i) => out[i].placed && !out[i].fixed)
  const v = scans[0].v
  for (const [which, rounds] of [['vox', 2], ['dense', 2]]) {
    for (let round = 0; round < rounds; round++) {
      for (const i of moving) {
        const others = out.map((o, k) => ({ scan: scans[k], T: o.T, k })).filter((x) => x.k !== i && out[x.k].placed)
        if (!others.length) continue
        const s = scans[i][which]
        const gate = which === 'vox' ? 2 * v : Math.max(4 * scans[i].dense.spacing, 0.5 * v)
        const u = joined(others, gate, which)
        const gates = which === 'vox' ? [2 * v, 1.5 * v, v] : [gate, gate / 2]
        const f = icp(s.P, s.n, out[i].T, u.P, u.N, u.grid, gates, { iters: 10, NP: s.N })
        out[i].T = f.T
      }
    }
  }
  // The far side of a sheet (K70): a placed scan half or more of which lies behind the others, facing away, is the
  // other side of a sheet, and shares with it only its edges' walls, which face across the sheet and are seen at a
  // glancing angle: only the parts of them both scans see, and their slight tilt, hold it along the sheet's normal.
  // Revo's Merge_01, a 2.1 mm sheet seen from each side, was laid 0.4 mm off Revo's merge along it on every seed, the
  // same from every start. It is offered, not placed; so are those placed on it.
  for (const i of moving) {
    if (!out[i].placed) continue
    const others = out.map((o, k) => ({ scan: scans[k], T: o.T, k })).filter((x) => x.k !== i && out[x.k].placed)
    if (!others.length) continue
    const f = farFaceOf(scans[i], out[i].T, others, v)
    if (f.behind < FAR_SIDE) continue
    log(`Scan ${i + 1}: ${Math.round(100 * f.behind)} % of it lies behind the others, facing away, and ${Math.round(100 * f.on)} % on them: the far side of a sheet, which its edges alone hold to it: offered, not placed`)
    for (let k = 0; k < n; k++) {
      let at = k
      while (at !== null && at !== i) at = out[at].from
      if (at !== i || !out[k].placed) continue
      out[k] = { ...out[k], placed: false, why: 'sheet', doubt: { T: out[k].T, from: out[k].from, overlap: 0, rms: null, inside: 0 }, T: [...IDENTITY] }
    }
  }
  // How each sits on the others, on its dense points; an offered fit of the far side of a sheet likewise.
  for (let i = 0; i < n; i++) {
    if (!out[i].placed && out[i].why !== 'sheet') continue
    const others = out.map((o, k) => ({ scan: scans[k], T: o.T, k })).filter((x) => x.k !== i && out[x.k].placed)
    if (!others.length) continue
    const gate = Math.max(3 * scans[i].dense.spacing, 0.3 * v)
    const u = joined(others, gate)
    const d = scans[i].dense
    const slid = !out[i].placed
    const m = measure(d.P, d.n, slid ? out[i].doubt.T : out[i].T, u.P, u.N, u.grid, gate, 1, d.N)
    const at = slid ? out[i].doubt : out[i]
    at.overlap = m.overlap
    at.rms = Number.isFinite(m.rms) ? m.rms : null
  }
  // A scan refused for a doubt, not for too little in common: its best fit on a placed one, made fine on all of them,
  // offered to be looked at. On real scans the doubt is often the scanners' own (one sees a rim rounded, the other a
  // sharp corner: a right fit read 8 % inside), and the person sees in the view which it is.
  for (let i = 0; i < n; i++) {
    if (out[i].placed || (out[i].why !== 'conflict' && out[i].why !== 'ambiguous')) continue
    let e = null
    for (const x of edges) {
      const other = x.i === i ? x.j : x.j === i ? x.i : -1
      if (other < 0 || !out[other].placed || x.overlap < MIN_OVERLAP) continue
      if (!e || x.overlap > e.overlap) e = x
    }
    if (!e) continue
    const on = e.i === i ? e.j : e.i
    let T = e.i === i ? compose(out[on].T, e.T) : compose(out[on].T, invert(e.T))
    const others = out.map((o, k) => ({ scan: scans[k], T: o.T, k })).filter((x) => out[x.k].placed)
    const vg = 2 * v
    const uv = joined(others, vg, 'vox')
    T = icp(scans[i].vox.P, scans[i].vox.n, T, uv.P, uv.N, uv.grid, [2 * v, 1.5 * v, v], { iters: 10, NP: scans[i].vox.N }).T
    const gate = Math.max(4 * scans[i].dense.spacing, 0.5 * v)
    const ud = joined(others, gate)
    const d = scans[i].dense
    T = icp(d.P, d.n, T, ud.P, ud.N, ud.grid, [gate, gate / 2], { iters: 10, NP: d.N }).T
    const mg = Math.max(3 * scans[i].dense.spacing, 0.3 * v)
    const um = joined(others, mg)
    const m = measure(d.P, d.n, T, um.P, um.N, um.grid, mg, 1, d.N)
    out[i].doubt = { T, from: on, overlap: m.overlap, rms: Number.isFinite(m.rms) ? m.rms : null, inside: e.inside }
  }
  if (markers) settleByMarkers(scans, out, markers, log)
  return out
}

/**
 * Markers settle what the shape leaves open (K70). A scan the shape could not place for a doubt, not for too little in
 * common: a part nearly round, which fits as well turned a lug along (Revo's cup, Merge_03, at every turn of 30°), or
 * the far side of a sheet, which only its rims hold to the other along the sheet's normal (Merge_01). Its markers
 * (markers(i): in the frame it stands in, or null) matched with the placed scans' tell which turn, or how far, where
 * the part did not move on them between the scans: the scan is placed by them if the shape agrees where they put it —
 * a close fit from there moves it no more than MARKERS_AGREE (a far side: across the sheet no more than
 * MARKERS_ACROSS), lays it on the others (MIN_OVERLAP) and passes it through none of them, judged both ways. Not
 * against the shape's own best: on a made-up cup seen from two sides, that laid one side's view over the other's, 100
 * % in common and 46 mm off, the truth 67 %. Markers place the mat, not the part (K59, K76): where the part was moved
 * on them, the close fit moves it, or it passes through the others (Merge_02's plate, turned over, 7.9 %), and the
 * scan stays as it was. A nearly round part is placed at the close fit, which the shape holds but for the turn the
 * markers chose; a far side where its markers put it, the close fit sliding along the sheet's normal (0.4 mm out on
 * Merge_01).
 */
function settleByMarkers(scans, out, markers, log) {
  const n = scans.length
  const cache = new Map()
  const markersOf = (i) => {
    if (!cache.has(i)) cache.set(i, markers(i) ?? null)
    return cache.get(i)
  }
  for (let i = 0; i < n; i++) {
    const o = out[i]
    if (o.placed || (o.why !== 'ambiguous' && o.why !== 'sheet')) continue
    const mine = markersOf(i)
    if (!mine || mine.length < 3) continue
    const placed = out.map((x, k) => k).filter((k) => out[k].placed)
    const theirs = placed.flatMap((k) => (markersOf(k) ?? []).map((p) => applyTo(out[k].T, ...p)))
    const m = theirs.length >= 3 ? fitDots(mine, theirs) : null
    if (!m || m.ambiguous || m.matched < MARKERS_SETTLE) {
      log(`Scan ${i + 1}: its markers do not settle it (${!m ? 'none matched with the others’' : m.ambiguous ? 'they match more than one way' : `${m.matched} matched`})`)
      continue
    }
    const others = placed.map((k) => ({ scan: scans[k], T: out[k].T }))
    // A far side, or any sheet (thin), held where its markers put it: the close fit slides along its normal.
    const sheet = o.why === 'sheet' || thinness(scans[i]) < THIN
    const T1 = closeOn(scans[i], m.T, others)
    const moved = moveOf(scans[i].dense, m.T, T1, sheet ? meanNormal(scans[i].dense, m.T) : undefined)
    const T = sheet ? m.T : T1
    const here = judgeOn(scans[i], T, others)
    const still = moved.worst <= MARKERS_AGREE && (!sheet || moved.across <= Math.max(MARKERS_ACROSS, scans[i].dense.spacing))
    const agree = still && here.inside <= MAX_INSIDE && here.overlap >= MIN_OVERLAP
    log(`Scan ${i + 1}: ${m.matched} of its markers on the others’ (${m.rms.toFixed(3)} mm); its shape there ${Math.round(100 * here.overlap)} % in common${here.inside > MAX_INSIDE ? `, ${Math.round(100 * here.inside)} % passing through` : ''}, the close fit moving it ${moved.worst.toFixed(2)} mm${sheet ? ` (${moved.across.toFixed(2)} across the sheet)` : ''}: ${agree ? 'placed by its markers' : 'the shape does not agree, left as it was'}`)
    if (!agree) continue
    const gate = Math.max(3 * scans[i].dense.spacing, 0.3 * scans[i].v)
    const u = joined(others, gate)
    const d = scans[i].dense
    const at = measure(d.P, d.n, T, u.P, u.N, u.grid, gate, 1, d.N)
    out[i] = { ...o, T, placed: true, from: placed[0], overlap: at.overlap, rms: Number.isFinite(at.rms) ? at.rms : null, ambiguous: false, why: null, doubt: null, byMarkers: m.matched }
  }
}

/**
 * The fine fit alone, from a pose given (after three points, K26): the scan's dense points onto the others'. Returns
 * { T, overlap, rms }.
 */
export function fitOnto(scan, T0, others, { start = null } = {}) {
  const gate = Math.max(4 * scan.dense.spacing, start ?? 0)
  const u = joined(others, gate)
  const d = scan.dense
  return icp(d.P, d.n, T0, u.P, u.N, u.grid, [gate, gate / 2, gate / 4].filter((g) => g >= 2 * scan.dense.spacing), { iters: 15, NP: d.N })
}

// ---------------------------------------------------------------- marker dots

/**
 * The work one marker fit does trying every pair of dots in turn, and then trying pairs taken at random (fitDots), in
 * lookups of a dot; and what the fits of one alignment do together. 2,172
 * pairs of Revo's own lists (30 to 167 markers) took 2.3 million at the most, 0.4 s. Lists crafted, or on an even grid,
 * would take hours: so much, some 10 s, and what was found by then is judged (AUDIT-2026-11-30 F5).
 */
const FIT_WORK = 40e6
const FIT_SAMPLED = 5e6
const FITS_WORK = 1000e6
/** What working out one pose and laying the dots by it costs, in lookups; and each dot laid. */
const POSE_WORK = 60
/** And three dots in a line, which hold no pose: found out by an error, which costs more. */
const LINE_WORK = 300
const DOT_WORK = 2
/** Dots matched on at most: more are the same markers seen by many scans, taken once each, then an even sample. */
const MOST_DOTS = 2000

/** The work a whole alignment's fits may do, for each of them (fitDots budget). */
export const fitsBudget = () => ({ left: FITS_WORK })

/** The dots, one of each place (within apart mm), then at most the count asked, evenly. */
function fewerDots(P, most, apart) {
  if (P.length <= most) return P
  const cells = new Map()
  const kept = []
  for (const p of P) {
    const c = p.map((x) => Math.floor(x / apart))
    let near = false
    for (let x = -1; x <= 1 && !near; x++)
      for (let y = -1; y <= 1 && !near; y++)
        for (let z = -1; z <= 1 && !near; z++) near = (cells.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) ?? []).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < apart)
    if (near) continue
    const key = c.join(',')
    if (cells.has(key)) cells.get(key).push(p)
    else cells.set(key, [p])
    kept.push(p)
  }
  return kept.length <= most ? kept : Array.from({ length: most }, (_, i) => kept[Math.floor((i * kept.length) / most)])
}

/**
 * Marker alignment (K27): dots' centres on one scan (A) matched to dots on another (B) by the distances among them, as
 * a scanner's tracking does. Returns { T (A into B's frame), matched (dots on both), rms, ambiguous } or null where
 * fewer than three match. The pairs of A's dots are tried in turn until a few hundred placings are found or the work
 * is up; then pairs taken at random are, so that dots only late in the list still count. budget: { left }, the work the
 * fits of one alignment share.
 */
export function fitDots(A, B, { tol = 0.4, budget = fitsBudget() } = {}) {
  A = fewerDots(A, MOST_DOTS, tol)
  B = fewerDots(B, MOST_DOTS, tol)
  const na = A.length
  const nb = B.length
  if (na < 3 || nb < 3) return null
  const d = (P, i, j) => Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], P[i][2] - P[j][2])
  const tolOf = (x) => Math.max(tol, 0.003 * x)
  // B's distances: a table, each dot's others by their distance, and all pairs by theirs.
  const db = new Float64Array(nb * nb)
  for (let i = 0; i < nb; i++) for (let j = i + 1; j < nb; j++) db[i * nb + j] = db[j * nb + i] = d(B, i, j)
  const near = new Uint16Array(nb * nb)
  const nearAt = new Float64Array(nb * nb)
  for (let i = 0; i < nb; i++) {
    const row = near.subarray(i * nb, (i + 1) * nb)
    for (let j = 0; j < nb; j++) row[j] = j
    row.sort((x, y) => db[i * nb + x] - db[i * nb + y] || x - y)
    for (let j = 0; j < nb; j++) nearAt[i * nb + j] = db[i * nb + row[j]]
  }
  const bp = new Uint32Array(nb * (nb - 1))
  for (let i = 0, o = 0; i < nb; i++) for (let j = 0; j < nb; j++) if (i !== j) bp[o++] = i * nb + j
  bp.sort((x, y) => db[x] - db[y] || x - y)
  const bpAt = Float64Array.from(bp, (x) => db[x])
  /** The first place in list[lo…hi) not under x. */
  const lower = (list, x, lo, hi) => {
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (list[mid] < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  // B's dots along x: a dot's nearest within reach is looked for among those beside it only.
  const alongX = Array.from(B.keys()).sort((i, j) => B[i][0] - B[j][0] || i - j)
  const xs = Float64Array.from(alongX, (i) => B[i][0])
  let work = 0
  const score = (T, pairs = false) => {
    const pa = []
    const pb = []
    let n = 0
    let s = 0
    for (let i = 0; i < na; i++) {
      const p = applyTo(T, ...A[i])
      let best = -1
      let bd = Infinity
      let at = lower(xs, p[0] - 2.001 * tol, 0, nb)
      for (; at < nb && xs[at] <= p[0] + 2.001 * tol; at++) {
        const j = alongX[at]
        const e = Math.hypot(p[0] - B[j][0], p[1] - B[j][1], p[2] - B[j][2])
        work++
        if (e < bd || (e === bd && j < best)) {
          bd = e
          best = j
        }
      }
      if (bd < 2 * tol) {
        n++
        s += bd * bd
        if (pairs) {
          pa.push(A[i])
          pb.push(B[best])
        }
      }
    }
    work += POSE_WORK + DOT_WORK * na
    return { matched: n, rms: n ? Math.sqrt(s / n) : Infinity, pa, pb }
  }
  const hits = []
  const found = []
  /** A's dots i and j laid on B's bi and bj: each of B's dots where A's k then lies, tried. */
  const third = (i, j, bi, bj, k) => {
    const dik = d(A, i, k)
    const djk = d(A, j, k)
    const row = bi * nb
    found.length = 0
    work++
    for (let at = lower(nearAt, dik - 1.001 * tolOf(dik), row, row + nb); at < row + nb && nearAt[at] <= dik + 1.001 * tolOf(dik); at++) {
      const bk = near[at]
      work++
      if (bk === bi || bk === bj) continue
      if (Math.abs(nearAt[at] - dik) > tolOf(dik) || Math.abs(db[bj * nb + bk] - djk) > tolOf(djk)) continue
      found.push(bk)
    }
    if (found.length > 1) found.sort((x, y) => x - y)
    for (const bk of found) {
      const tri = pairsPoseQuiet([A[i], A[j], A[k]], [B[bi], B[bj], B[bk]])
      work += POSE_WORK
      if (!tri) {
        work += LINE_WORK
        continue
      }
      const s = score(tri)
      if (s.matched >= 3) hits.push({ T: tri, matched: s.matched, rms: s.rms })
    }
  }
  /** B's pairs as far apart as A's i and j, from … to of bp. */
  const like = (dij) => [lower(bpAt, dij - tolOf(dij), 0, bp.length), lower(bpAt, dij + tolOf(dij) + 1e-9, 0, bp.length)]
  const enough = Math.min(FIT_WORK, budget.left)
  let cut = false
  every: for (let i = 0; i < na; i++) {
    for (let j = i + 1; j < na; j++) {
      const dij = d(A, i, j)
      if (dij < 8) continue
      const [from, to] = like(dij)
      for (let at = from; at < to && bpAt[at] <= dij + tolOf(dij); at++) {
        const bi = Math.floor(bp[at] / nb)
        const bj = bp[at] % nb
        for (let k = 0; k < na; k++) {
          if (k === i || k === j) continue
          if (work >= enough) {
            cut = true
            break every
          }
          third(i, j, bi, bj, k)
        }
      }
      if (hits.length > 400) break every
    }
  }
  budget.left -= work
  if (cut) {
    // Pairs taken at random, three dots tried with each: the same ones every time.
    const rnd = rng(1)
    const upTo = work + FIT_SAMPLED
    while (work < upTo) {
      const i = Math.floor(rnd() * na)
      const j = Math.floor(rnd() * na)
      work++
      const dij = d(A, i, j)
      if (i === j || dij < 8) continue
      const [from, to] = like(dij)
      for (let at = from; at < to && bpAt[at] <= dij + tolOf(dij) && work < upTo; at++) {
        for (let n = 0; n < 3; n++) {
          const k = Math.floor(rnd() * na)
          if (k !== i && k !== j) third(i, j, Math.floor(bp[at] / nb), bp[at] % nb, k)
        }
      }
    }
  }
  if (!hits.length) return null
  hits.sort((x, y) => y.matched - x.matched || x.rms - y.rms)
  const best = hits[0]
  // Fitted again on every dot that matched.
  const { pa, pb } = score(best.T, true)
  const T = fitPairs(Float64Array.from(pa.flat()), Float64Array.from(pb.flat()), pa.length)
  const s = score(T)
  const other = hits.find((h) => h.matched >= best.matched && apartDots(h.T, best.T, A) > 2)
  return { T, matched: s.matched, rms: s.rms, ambiguous: Boolean(other) }
}

function pairsPoseQuiet(a, b) {
  try {
    return pairsPose(a, b).pose
  } catch {
    return null
  }
}

function apartDots(a, b, A) {
  let s = 0
  for (const p of A) {
    const x = applyTo(a, ...p)
    const y = applyTo(b, ...p)
    s += Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
  }
  return s / A.length
}
