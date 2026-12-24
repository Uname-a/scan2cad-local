// SPDX-License-Identifier: AGPL-3.0-only
// A scan added to a part already built, placed (ROADMAP.md B8): the
// arithmetic, on clouds in hand. The first scan, in the run's axes; the new
// one, in its file's; the part, closed, as built. The new scan is placed on
// the first, never on the faces the part only inferred: those are what it is
// to measure. The part helps in two ways: to find the places worth trying (a
// scan of the other side shares little with the first, but nearly all of
// itself with the part), and to tell a part that looks the same turned from
// one that does not.
//
// Refused rather than guessed, as CLEANUP.md K70 has it, where
// - too little of it lies on the first scan, or it passes through it;
// - another place fits as well and would make another part of the two;
// - nothing the two share holds it one way: a plate's two sides share its
//   walls alone, along which either slides, and the thickness it would then
//   measure is made up. The scanner's marker dots, seen by both, hold it; so
//   do files in one frame, and pairs of points given. A plate simply turned
//   over is placed too where the person says what calipers read across it
//   (across): that way it lies as far from the first as they say, every
//   other way as the walls hold it.

import { Grid } from './grid.js'
import { IDENTITY, MAX_INSIDE, MIN_OVERLAP, applyTo, compose, fitDots, fitTwo, icp, intrusion, invert, measure, pairsPose, poseFrom, prepareScan, rodrigues, voxelFor } from './register.js'

/** A place this near the best one's score is as good (register.js AMBIGUOUS). */
const AS_GOOD = 0.9
/** Two scans together, one way and the other, make the same part where this share of each lies on the other. */
const SAME = 0.97
/** The new scan lies on the part, as built, over this share of it at least, or it is not a scan of this part. */
const MIN_ON_PART = 0.5
/**
 * A direction holds a scan where this many of the matched points at least, and this share of them, face along it. On the
 * bench's parts turned over, meshed fine and coarse, a plate's rim gives 0.7 % at most, and a part truly held 1.9 % at
 * least, but the bracket, whose weakest way rests on 0.4 to 0.6 %: no more than a rim, and refused like one.
 */
const HELD_POINTS = 60
const HELD_SHARE = 0.01
/** A point faces along a direction from this (its normal's share of it): 27° out of square to it. */
const FACES = 0.45
/** A point lies in a surface facing so where this share of its neighbours do. */
const IN_FACE = 0.7
/** And the scan stops beside it where its neighbours' middle is this share of their reach away (0.42 on a straight edge). */
const AT_EDGE = 0.25
/** Points a loose way carries less than this share of what it carries the others say nothing of it. */
const MOVES = 0.2
/** Two points are the same surface where their normals agree within 15°. */
const ALIKE = Math.cos((15 * Math.PI) / 180)
/** This much more of the new scan where the first saw nothing: the place that shows the side not seen (0 to 1). */
const SHOWS_MORE = 0.1
/** Markers a place rests on, at least, and within this of one another (mm). */
const DOTS = 3
const DOT_WITHIN = 0.6
/** This many of its thinned points in the places asked for, at least, tell which way a scan of a like-sided part lies. */
const ASKED_POINTS = 5
/** Files in one frame lie on one another as they are, to this (mm). */
const ONE_FRAME = 0.3

/** An even sample of a cloud ({ P, N, n }), its points in no order: at most max of them. */
export function evenly({ P, N, n }, max = 200_000) {
  const m = Math.min(n, max)
  const at = new Uint32Array(n)
  for (let i = 0; i < n; i++) at[i] = i
  let x = 7
  for (let i = 0; i < m; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0
    const j = i + Math.floor((x / 4294967296) * (n - i))
    const t = at[i]
    at[i] = at[j]
    at[j] = t
  }
  const out = { P: new Float32Array(3 * m), N: N ? new Float32Array(3 * m) : null, n: m }
  for (let i = 0; i < m; i++) {
    for (let a = 0; a < 3; a++) {
      out.P[3 * i + a] = P[3 * at[i] + a]
      if (N) out.N[3 * i + a] = N[3 * at[i] + a]
    }
  }
  return out
}

/** Points over a triangle soup (9 numbers each), evenly by area, with their faces' normals: { P, N, n }. */
export function overSurface(soup, count = 60_000) {
  const t = Math.floor(soup.length / 9)
  const cum = new Float64Array(t)
  const nrm = new Float32Array(3 * t)
  let total = 0
  for (let i = 0; i < t; i++) {
    const o = 9 * i
    const u = [soup[o + 3] - soup[o], soup[o + 4] - soup[o + 1], soup[o + 5] - soup[o + 2]]
    const v = [soup[o + 6] - soup[o], soup[o + 7] - soup[o + 1], soup[o + 8] - soup[o + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = Math.hypot(...n)
    total += l / 2
    cum[i] = total
    for (let a = 0; a < 3; a++) nrm[3 * i + a] = l > 0 ? n[a] / l : 0
  }
  const out = { P: new Float32Array(3 * count), N: new Float32Array(3 * count), n: count, area: total }
  // Along the area in even steps, each at a place in its triangle told by its number (a low-discrepancy pair).
  for (let k = 0, i = 0; k < count; k++) {
    const x = ((k + 0.5) / count) * total
    while (i < t - 1 && cum[i] < x) i++
    let u = (k * 0.7548776662466927) % 1
    let v = (k * 0.5698402909980532) % 1
    if (u + v > 1) {
      u = 1 - u
      v = 1 - v
    }
    const o = 9 * i
    for (let a = 0; a < 3; a++) {
      out.P[3 * k + a] = soup[o + a] + u * (soup[o + 3 + a] - soup[o + a]) + v * (soup[o + 6 + a] - soup[o + a])
      out.N[3 * k + a] = nrm[3 * i + a]
    }
  }
  return { ...evenly(out, count), area: total }
}

/** A symmetric matrix's own axes (Jacobi): { values, vectors (rows) }, the least first. */
function axes6(H) {
  const n = H.length
  const A = H.map((r) => r.slice())
  const V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] ** 2
    if (off < 1e-20) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-15) continue
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q])
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
        const c = 1 / Math.sqrt(t * t + 1)
        const s = t * c
        for (let k = 0; k < n; k++) {
          const a = A[k][p]
          const b = A[k][q]
          A[k][p] = c * a - s * b
          A[k][q] = s * a + c * b
        }
        for (let k = 0; k < n; k++) {
          const a = A[p][k]
          const b = A[q][k]
          A[p][k] = c * a - s * b
          A[q][k] = s * a + c * b
        }
        for (let k = 0; k < n; k++) {
          const a = V[p][k]
          const b = V[q][k]
          V[p][k] = c * a - s * b
          V[q][k] = s * a + c * b
        }
      }
    }
  }
  const at = A.map((r, i) => i).sort((a, b) => A[a][a] - A[b][b])
  return { values: at.map((i) => A[i][i]), vectors: at.map((i) => V[i]) }
}

/** Whether a cloud's point i lies within a surface facing along d (its neighbours do too), and not where the scan stops. */
function inFace(C, i, d) {
  const reach = 3 * C.spacing
  C.ring ??= new Grid(C.P, C.n, Math.max(reach, 1e-4))
  const p = [C.P[3 * i], C.P[3 * i + 1], C.P[3 * i + 2]]
  const least = FACES * Math.hypot(...d)
  let near = 0
  let too = 0
  const mid = [0, 0, 0]
  C.ring.near(p[0], p[1], p[2], reach, (j) => {
    near++
    for (let a = 0; a < 3; a++) mid[a] += C.P[3 * j + a] - p[a]
    if (Math.abs(C.N[3 * j] * d[0] + C.N[3 * j + 1] * d[1] + C.N[3 * j + 2] * d[2]) >= least) too++
  })
  return too >= IN_FACE * near && Math.hypot(...mid) < AT_EDGE * near * reach
}

/** A scan's first n dense points (they come in no order): enough to tell one place from another. */
function thinned(scan, n) {
  if (n >= scan.dense.n) return scan.dense
  if (scan.few?.n !== n) scan.few = { P: scan.dense.P.subarray(0, 3 * n), N: scan.dense.N.subarray(0, 3 * n), n, spacing: scan.dense.spacing * Math.sqrt(scan.dense.n / n) }
  return scan.few
}

/**
 * The close fit of the new scan (src) onto the first (dst), both as prepareScan made them, from T0: only along the
 * ways the surface they share holds it, each point matched with one whose normal agrees. A way nothing holds is left
 * as T0 has it, not slid along: a wall's points hold it across the wall alone, however many there are, and what an ICP
 * makes of the rest is where the two scans happen to stop. Returns { T, loose: [{ turn, move }], pairs }: loose, the
 * ways not held, in dst's frame about `middle`, a turn (radians, a vector) and a move that carry the scan about 1 mm.
 */
export function heldFit(src, T0, dst, { start = null, points = Infinity } = {}) {
  const S = src.dense
  // An even share of them is enough to tell the places apart; all of them for the place taken.
  const every = Math.max(1, Math.ceil(S.n / points))
  const D = points < dst.dense.n ? thinned(dst, 2 * points) : dst.dense
  const sp = Math.max(S.spacing, D.spacing)
  const from = Math.max(start ?? 0, 3 * sp)
  const gates = [from, Math.max(from / 2, 2 * sp), 2 * sp, 1.2 * sp]
  const grid = D.fits?.cell === gates[0] ? D.fits.grid : new Grid(D.P, D.n, Math.max(gates[0], 1e-4))
  D.fits = { cell: gates[0], grid }
  const out = [0]
  let T = T0.slice()
  let loose = []
  let pairs = 0
  let middle = [0, 0, 0]
  for (const [g, gate] of gates.entries()) {
    const last = g === gates.length - 1
    for (let it = 0; it < (last ? 25 : 12); it++) {
      const list = []
      const c = [0, 0, 0]
      for (let i = 0; i < S.n; i += every) {
        const p = applyTo(T, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
        const a = S.N[3 * i]
        const b = S.N[3 * i + 1]
        const e = S.N[3 * i + 2]
        const m = [T[0] * a + T[4] * b + T[8] * e, T[1] * a + T[5] * b + T[9] * e, T[2] * a + T[6] * b + T[10] * e]
        const j = grid.closest(p[0], p[1], p[2], gate, out, D.N, m[0], m[1], m[2])
        if (j < 0) continue
        const n = [D.N[3 * j], D.N[3 * j + 1], D.N[3 * j + 2]]
        if (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < ALIKE) continue
        const r = (p[0] - D.P[3 * j]) * n[0] + (p[1] - D.P[3 * j + 1]) * n[1] + (p[2] - D.P[3 * j + 2]) * n[2]
        list.push({ p, n, m, r, i, j })
        for (let k = 0; k < 3; k++) c[k] += p[k]
      }
      pairs = list.length
      if (pairs < HELD_POINTS) return { T, loose: null, pairs, middle }
      for (let k = 0; k < 3; k++) c[k] /= pairs
      middle = c
      let size = 0
      for (const q of list) size += (q.p[0] - c[0]) ** 2 + (q.p[1] - c[1]) ** 2 + (q.p[2] - c[2]) ** 2
      const R = Math.sqrt(size / pairs) || 1
      const row = (p, n) => {
        const x = (p[0] - c[0]) / R
        const y = (p[1] - c[1]) / R
        const z = (p[2] - c[2]) / R
        return [y * n[2] - z * n[1], z * n[0] - x * n[2], x * n[1] - y * n[0], n[0], n[1], n[2]]
      }
      const H = Array.from({ length: 6 }, () => new Array(6).fill(0))
      const b = new Array(6).fill(0)
      const huber = Math.max(gate / 4, 1e-6)
      for (const q of list) {
        q.J = row(q.p, q.n)
        const w = Math.abs(q.r) <= huber ? 1 : huber / Math.abs(q.r)
        for (let a = 0; a < 6; a++) {
          b[a] -= w * q.J[a] * q.r
          for (let e = 0; e < 6; e++) H[a][e] += w * q.J[a] * q.J[e]
        }
      }
      const { values, vectors } = axes6(H)
      const need = Math.max(HELD_POINTS, HELD_SHARE * pairs)
      const step = new Array(6).fill(0)
      loose = []
      for (let k = 0; k < 6; k++) {
        const e = vectors[k]
        // Held by points that face the way it would carry them, on both scans (a normal read across a corner on one of
        // them does not count), and that it carries at all: not those by the axis it turns about.
        const way = (q) => {
          const x = q.p.map((w, a) => (w - c[a]) / R)
          return [e[1] * x[2] - e[2] * x[1] + e[3], e[2] * x[0] - e[0] * x[2] + e[4], e[0] * x[1] - e[1] * x[0] + e[5]]
        }
        let mean = 0
        for (const q of list) {
          q.d = way(q)
          mean += q.d[0] ** 2 + q.d[1] ** 2 + q.d[2] ** 2
        }
        const least = MOVES * Math.sqrt(mean / pairs)
        let held = 0
        for (const q of list) {
          const d = Math.hypot(...q.d)
          if (d < least) continue
          const faces = (n) => Math.abs(n[0] * q.d[0] + n[1] * q.d[1] + n[2] * q.d[2]) >= FACES * d
          if (!faces(q.n) || !faces(q.m)) continue
          // And that lies, on both, in a surface facing so and not where the scan stops: a wall's normals lean over its
          // edge too, by the scanner's rounding of it, and that is no more than a line to hold by.
          const back = [T[0] * q.d[0] + T[1] * q.d[1] + T[2] * q.d[2], T[4] * q.d[0] + T[5] * q.d[1] + T[6] * q.d[2], T[8] * q.d[0] + T[9] * q.d[1] + T[10] * q.d[2]]
          if (inFace(D, q.j, q.d) && inFace(S, q.i, back) && ++held >= need) break
        }
        if (held < need || !(values[k] > 0)) {
          loose.push({ turn: [e[0] / R, e[1] / R, e[2] / R], move: [e[3], e[4], e[5]] })
          continue
        }
        const along = b.reduce((t, v, a) => t + v * e[a], 0) / values[k]
        for (let a = 0; a < 6; a++) step[a] += along * e[a]
      }
      const M = rodrigues([step[0] / R, step[1] / R, step[2] / R])
      const t = [0, 1, 2].map((a) => c[a] + step[3 + a] - (M[3 * a] * c[0] + M[3 * a + 1] * c[1] + M[3 * a + 2] * c[2]))
      T = compose(poseFrom(M, t), T)
      if (Math.hypot(...step) < 1e-5) break
    }
  }
  return { T, loose, pairs, middle }
}

/** A move along a loose way (heldFit), mm about middle: a pose. */
function along({ turn, move }, middle, mm) {
  const M = rodrigues(turn.map((v) => v * mm))
  return poseFrom(M, [0, 1, 2].map((a) => middle[a] + move[a] * mm - (M[3 * a] * middle[0] + M[3 * a + 1] * middle[1] + M[3 * a + 2] * middle[2])))
}

/** The nearest of the part's axes to a direction, as said: "Z", or the direction itself where it is none of them. */
const axisWord = (v) => {
  const l = Math.hypot(...v) || 1
  const i = v.findIndex((x) => Math.abs(x) / l > 0.95)
  return i >= 0 ? 'XYZ'[i] : `(${v.map((x) => (x / l).toFixed(2)).join(', ')})`
}
/** A loose way in words: along or round which axis. */
export function looseWords({ turn, move }) {
  const t = Math.hypot(...turn)
  const round = t > 0 && Math.hypot(...move) < 0.5
  return round ? { how: 'round', axis: axisWord(turn) } : { how: 'along', axis: axisWord(move) }
}

/** The share of points ({ P, N, n }, posed by T, every step-th) on others' grid, facing its way. */
const onIt = (c, T, d, gate, step = 1) => measure(c.P, c.n, T, d.P, d.N, d.grid, gate, step, c.N).overlap

/** Several clouds, each posed, as one with its grid. */
function together(list, cell) {
  const n = list.reduce((s, x) => s + x.c.n, 0)
  const P = new Float32Array(3 * n)
  const N = new Float32Array(3 * n)
  let o = 0
  for (const { c, T } of list) {
    for (let i = 0; i < c.n; i++, o += 3) {
      const p = applyTo(T, c.P[3 * i], c.P[3 * i + 1], c.P[3 * i + 2])
      const a = c.N[3 * i]
      const b = c.N[3 * i + 1]
      const e = c.N[3 * i + 2]
      P.set(p, o)
      N.set([T[0] * a + T[4] * b + T[8] * e, T[1] * a + T[5] * b + T[9] * e, T[2] * a + T[6] * b + T[10] * e], o)
    }
  }
  return { P, N, n, grid: new Grid(P, n, Math.max(cell, 1e-4)) }
}

/** How far apart two poses put a scan's points, on average (mm). */
function apart(S, a, b) {
  let s = 0
  let m = 0
  for (let i = 0; i < S.n; i += Math.max(1, Math.floor(S.n / 500)), m++) {
    const p = applyTo(a, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
    const q = applyTo(b, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
    s += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  }
  return s / m
}

/** The furthest two poses put any of a scan's points apart (mm). */
function furthest(S, a, b) {
  let worst = 0
  for (let i = 0; i < S.n; i += Math.max(1, Math.floor(S.n / 500))) {
    const p = applyTo(a, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
    const q = applyTo(b, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
    worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))
  }
  return worst
}

const DEG = Math.PI / 180
/** The part turned about each of its axes (the run's: it was squared to them), through its box's middle: end for end, and part way round. */
function turnsOf(part) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < part.n; i++) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], part.P[3 * i + a])
    hi[a] = Math.max(hi[a], part.P[3 * i + a])
  }
  const m = lo.map((v, a) => (v + hi[a]) / 2)
  const about = (R) => poseFrom(R, [0, 1, 2].map((a) => m[a] - (R[3 * a] * m[0] + R[3 * a + 1] * m[1] + R[3 * a + 2] * m[2])))
  const turn = (axis, deg) => about(rodrigues([0, 1, 2].map((a) => (a === axis ? deg * DEG : 0))))
  const angles = [30, 45, 60, 72, 90, 120, 135, 144, 180, 216, 225, 240, 270, 288, 300, 315, 330]
  const out = []
  for (let axis = 0; axis < 3; axis++) {
    const flip = turn((axis + 1) % 3, 180)
    out.push(flip)
    for (const deg of angles) {
      const T = turn(axis, deg)
      out.push(T, compose(T, flip))
    }
  }
  return out
}

const LITTLE = 'little'

/** A face taken as one within this of its plane (mm). */
const WINDOW = 0.3
/** The two faces calipers go over are parallel: the walls between them already have them so to this (sine), or that is not so. */
const SQUARE = { shape: Math.sin((1.5 * Math.PI) / 180), points: Math.sin((4 * Math.PI) / 180) }

/** The face of a cloud, posed by T, that lies out furthest along u (a unit direction): { n (its outward normal), d (how far out along it), points }, or null where nothing flat faces so. */
function faceOut({ P, N, n: count }, T, u) {
  const at = []
  const nrm = []
  for (let i = 0; i < count; i++) {
    const [a, b, e] = [N[3 * i], N[3 * i + 1], N[3 * i + 2]]
    const m = [T[0] * a + T[4] * b + T[8] * e, T[1] * a + T[5] * b + T[9] * e, T[2] * a + T[6] * b + T[10] * e]
    if (m[0] * u[0] + m[1] * u[1] + m[2] * u[2] < 0.97) continue
    at.push(applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2]))
    nrm.push(m)
  }
  const need = Math.max(HELD_POINTS, HELD_SHARE * count)
  if (at.length < need) return null
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const unit = (v) => v.map((x) => x / (Math.hypot(...v) || 1))
  let n = unit(nrm.reduce((t, m) => [t[0] + m[0], t[1] + m[1], t[2] + m[2]], [0, 0, 0]))
  let on = null
  // The furthest layer with its share of the points, squared to its own normals, then to its own plane.
  for (let k = 0; k < 3; k++) {
    const d = at.map((p) => dot(p, n))
    const order = [...d.keys()].sort((i, j) => d[j] - d[i])
    on = null
    for (let i = 0, j = 0; i < order.length && !on; i++) {
      while (j < order.length && d[order[i]] - d[order[j]] <= WINDOW) j++
      if (j - i >= need) on = order.slice(i, j)
    }
    if (!on) return null
    const mid = [0, 1, 2].map((a) => on.reduce((t, i) => t + at[i][a], 0) / on.length)
    if (k < 1) {
      n = unit(on.reduce((t, i) => [t[0] + nrm[i][0], t[1] + nrm[i][1], t[2] + nrm[i][2]], [0, 0, 0]))
      continue
    }
    const H = [0, 1, 2].map((a) => [0, 1, 2].map((b) => on.reduce((t, i) => t + (at[i][a] - mid[a]) * (at[i][b] - mid[b]), 0) / on.length))
    const v = axes6(H).vectors[0]
    if (Math.abs(dot(v, n)) < 0.97) return null
    n = dot(v, n) < 0 ? v.map((x) => -x) : v
  }
  const d = on.map((i) => dot(at[i], n)).sort((x, y) => x - y)
  return { n, d: d[d.length >> 1], points: on.length }
}
/** How far a cloud, posed by T, reaches along u, a few stray points past it left out. */
function reachOut({ P, n }, T, u) {
  const d = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const p = applyTo(T, P[3 * i], P[3 * i + 1], P[3 * i + 2])
    d[i] = p[0] * u[0] + p[1] * u[1] + p[2] * u[2]
  }
  d.sort()
  return d[Math.floor(0.998 * (n - 1))]
}

/**
 * The new scan B, at T, turned and moved so that its face out one way along u and the first scan A's out the other are
 * parallel and `across` apart: { T, now (how far apart they were), turned (sine) }, or { T: null, least }: no two such
 * faces, or not nearly parallel already (least null), or either scan alone reaches further than that (least, mm).
 */
export function setAcross(A, B, T, u, across, square = SQUARE.shape) {
  const still = [...IDENTITY]
  let best = null
  for (const s of [1, -1]) {
    const a = faceOut(A, still, u.map((x) => s * x))
    const b = a && faceOut(B, T, u.map((x) => -s * x))
    if (b && (!best || Math.min(a.points, b.points) > Math.min(best.a.points, best.b.points))) best = { a, b }
  }
  if (!best) return { T: null, least: null }
  const { a, b } = best
  const out = a.n
  // The least turn that sets the one face square to the other, about the middle of the new scan.
  const to = out.map((x) => -x)
  const x = [b.n[1] * to[2] - b.n[2] * to[1], b.n[2] * to[0] - b.n[0] * to[2], b.n[0] * to[1] - b.n[1] * to[0]]
  const turned = Math.hypot(...x)
  if (turned > square) return { T: null, least: null }
  const M = rodrigues(x.map((v) => (turned > 1e-12 ? (v * Math.asin(turned)) / turned : 0)))
  const c = [0, 0, 0]
  for (let i = 0; i < B.n; i++) applyTo(T, B.P[3 * i], B.P[3 * i + 1], B.P[3 * i + 2]).forEach((v, k) => (c[k] += v / B.n))
  const at = compose(poseFrom(M, [0, 1, 2].map((k) => c[k] - (M[3 * k] * c[0] + M[3 * k + 1] * c[1] + M[3 * k + 2] * c[2]))), T)
  const under = faceOut(B, at, to)
  if (!under) return { T: null, least: null }
  // What each reaches on its own, from its face to where its walls stop.
  const least = Math.max(a.d + reachOut(A, still, to), under.d + reachOut(B, at, out))
  if (least > across + 0.5) return { T: null, least }
  const now = a.d + under.d
  for (let k = 0; k < 3; k++) at[12 + k] -= (across - now) * out[k]
  return { T: at, now, turned }
}

/**
 * The new scan placed. first, second: { P, N, n } (evenly: a sample of each in no order), the first in the run's axes,
 * the second in its own, mm; soup: the part's triangles in the run's axes; T: the tolerance; frame: the pose that puts
 * the new file where the first file's own coordinates have it, or null; dots: { first, second }, each scan's marker
 * dots ([[x, y, z]]) in its frame; pairs: [{ other, mesh }] given by hand (on the new scan; the same place in the run's
 * axes); shows: 'unseen' where the person added the scan for a side the first did not see (it settles which of a
 * part's like sides it shows), 'any' where not; across: what calipers read across the part (mm), which places it the one
 * way the shared surface does not hold it, or null; asked: boxes the first scan was found wanting at (scanagain.js):
 * of places that fit as well, the one that shows them.
 *
 * Returns { placed, why (null; 'little', 'conflict', 'ambiguous', 'loose', 'nothing'), T (into the run's axes), source
 * ('shape', 'markers', 'frame', 'points'), overlap (its share on the first scan), rms (there, mm), inside, onPart (its
 * share on the part as built), shows (its share where the first scan saw nothing), dots (matched), taken ('unseen'
 * where the person's word settled the side), loose ([{ how, axis }]: the ways nothing holds it, refused; where it is placed by points, held
 * by them alone), across ({ mm, axis } where the calipers' figure placed it), least (mm: what the scans reach across
 * without it, where that is more than the figure) }.
 */
export function placeAdded({ first, second, soup, T: tolerance = 0.1, frame = null, dots = {}, pairs = null, shows = 'unseen', across = null, asked = [], seed = 1, log = () => {} }) {
  const v = voxelFor(first.P, first.n, 8000)
  const A = prepareScan(first.P, first.n, v, { N: first.N, dense: 80_000 })
  const B = prepareScan(second.P, second.n, v, { N: second.N, dense: 80_000 })
  const surface = overSurface(soup)
  const part = prepareScan(surface.P, surface.n, v, { N: surface.N, dense: 60_000 })
  const S = B.vox
  const none = (why, more = {}) => ({ placed: false, why, T: null, source: null, overlap: 0, rms: null, inside: 0, onPart: 0, shows: 0, dots: 0, taken: null, loose: [], ...more })

  // Judged on thinned points: its share on the part, its share on the first scan, and what of either passes through
  // the other, both ways, as the cleanup's fits are (register.js fitTwo).
  const judge = (T) => {
    const onPart = measure(S.P, S.n, T, part.vox.P, part.vox.N, part.grid, 1.5 * v, 1, S.N).overlap
    const overlap = measure(S.P, S.n, T, A.vox.P, A.vox.N, A.grid, 1.5 * v, 1, S.N).overlap
    const inside = Math.max(intrusion(B, T, A, 1.5 * v, 6 * v), intrusion(A, invert(T), B, 1.5 * v, 6 * v))
    return { T, onPart, overlap, inside, score: onPart - 20 * Math.max(0, inside - MAX_INSIDE / 2) }
  }
  const D1 = (dots.first ?? []).map((d) => d.slice(0, 3))
  const D2 = (dots.second ?? []).map((d) => d.slice(0, 3))
  const matched = (T) => D2.filter((d) => {
    const p = applyTo(T, ...d)
    return D1.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= DOT_WITHIN)
  }).length

  // ---- the places worth trying
  /** Each { T, given }: given, what beyond the shape put it there ('points', 'markers', 'frame'). */
  const starts = []
  if (pairs?.length) {
    const p = pairsPose(pairs.map((x) => x.other), pairs.map((x) => x.mesh))
    if (p.rms > Math.max(2, 2 * v)) return none('points', { rms: p.rms })
    starts.push({ T: p.pose, given: 'points' })
  } else {
    if (frame) starts.push({ T: frame, given: 'frame' })
    const m = D1.length >= DOTS && D2.length >= DOTS ? fitDots(D2, D1) : null
    if (m && !m.ambiguous && m.matched >= DOTS) starts.push({ T: m.T, given: 'markers' })
    // By shape: on the first scan, and on the part as built, which a scan of the other side shares nearly all of itself
    // with. Two samples of each (register.js fitSteady: one can miss).
    const found = []
    for (const [name, to] of [['the first scan', A], ['the part', part]]) {
      for (const add of [0, 1009]) {
        const f = fitTwo(B, to, { seed: seed + add })
        if (f) found.push(judge(f.T))
        log(`On ${name}: ${f ? `${Math.round(100 * f.overlap)} % in common` : 'nothing in common found'}`)
      }
    }
    found.sort((x, y) => y.score - x.score)
    for (const f of found) starts.push({ T: f.T, given: null })
    // Turned as the part may look the same: each fitted shortly onto the part, on a thousand points.
    if (found.length) {
      const few = Math.min(1000, S.n)
      const step = Math.max(1, Math.floor(S.n / few))
      const P = new Float32Array(3 * few)
      const N = new Float32Array(3 * few)
      for (let i = 0; i < few; i++) {
        P.set(S.P.subarray(3 * i * step, 3 * i * step + 3), 3 * i)
        N.set(S.N.subarray(3 * i * step, 3 * i * step + 3), 3 * i)
      }
      const near = found[0].onPart * AS_GOOD
      for (const M of turnsOf(surface)) {
        const f = icp(P, few, compose(M, found[0].T), part.vox.P, part.vox.N, part.grid, [3 * v, 1.5 * v, v], { iters: 8, NP: N })
        if (measure(P, few, f.T, part.vox.P, part.vox.N, part.grid, 1.5 * v, 1, N).overlap >= near - 0.05) starts.push({ T: f.T, given: null })
      }
    }
  }
  if (!starts.length) return none('nothing')

  // ---- each fitted closely on the first scan, along the ways it holds it
  const tried = []
  for (const s of starts) {
    if (!s.given && tried.some((t) => t.from === null && apart(S, t.start, s.T) < v)) continue
    const f = heldFit(B, s.T, A, { start: s.given ? 0 : 1.5 * v, points: 8000 })
    if (!s.given && tried.some((t) => apart(S, t.T, f.T) < 0.5 * v && !t.given)) continue
    const j = judge(f.T)
    // Files in one frame lie on one another as they are; markers and points put it near.
    const moved = furthest(S, s.T, f.T)
    if (s.given === 'frame' && moved > ONE_FRAME) continue
    if (s.given === 'markers' && moved > 1) continue
    tried.push({ ...j, start: s.T, from: s.given, given: s.given, loose: f.loose, middle: f.middle, dots: matched(f.T) })
  }
  const ok = (t) => t.loose && t.overlap >= MIN_OVERLAP && t.onPart >= MIN_ON_PART && t.inside <= MAX_INSIDE
  const good = tried.filter(ok).sort((x, y) => y.score - x.score)
  const told = (t) => {
    // How it lies on the first scan, on its points as they are.
    const d = B.dense
    const gate = Math.max(3 * Math.max(d.spacing, A.dense.spacing), 0.3 * v)
    const grid = new Grid(A.dense.P, A.dense.n, gate)
    const m = measure(d.P, d.n, t.T, A.dense.P, A.dense.N, grid, gate, 1, d.N)
    return { T: t.T, overlap: m.overlap, rms: Number.isFinite(m.rms) ? m.rms : null, inside: t.inside, onPart: t.onPart, shows: 1 - m.overlap, dots: t.dots }
  }
  if (!good.length) {
    const best = tried.sort((x, y) => y.score - x.score)[0]
    if (!best) return none('nothing')
    return none(best.overlap >= MIN_OVERLAP && best.inside > MAX_INSIDE ? 'conflict' : LITTLE, { ...told(best), T: null })
  }
  log(`${good.length} place${good.length === 1 ? '' : 's'} fit${good.length === 1 ? 's' : ''}: ${good.slice(0, 6).map((g) => `${Math.round(100 * g.onPart)} % on the part, ${Math.round(100 * g.overlap)} % on the first scan${g.dots ? `, ${g.dots} markers` : ''}`).join('; ')}`)

  /** Of places that fit as well, the one that shows most of what was asked for (CAPTURE.md Y91), where another shows little of it; null else. */
  const showsAsked = (list) => {
    if (!asked?.length || shows !== 'unseen' || list.length < 2) return null
    const seen = list.map((g) => {
      let n = 0
      for (let i = 0; i < S.n; i++) {
        const p = applyTo(g.T, S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2])
        if (asked.some((b) => p.every((x, k) => x >= b.min[k] - v / 2 && x <= b.max[k] + v / 2))) n++
      }
      return n
    })
    const top = Math.max(...seen)
    if (top < ASKED_POINTS || Math.min(...seen) > top / 2) return null
    return list.filter((_, i) => seen[i] > 0.8 * top)[0]
  }

  // ---- which of them
  const same = good.filter((g) => g.score >= AS_GOOD * good[0].score)
  let pick = null
  let source = 'shape'
  let taken = null
  const most = Math.max(...same.map((g) => g.dots))
  const given = same.find((g) => g.given === 'points') ?? same.find((g) => g.given === 'frame')
  if (given) {
    pick = given
    source = given.given
  } else if (most >= DOTS && same.filter((g) => g.dots === most).every((g, _, l) => apart(S, g.T, l[0].T) < 1)) {
    pick = same.filter((g) => g.dots === most).sort((x, y) => (y.given ? 1 : 0) - (x.given ? 1 : 0))[0]
    source = 'markers'
  } else if ((pick = showsAsked(same))) {
    // Asked for places the first scan lacks: a part whose sides are alike lies the way that shows them.
    if (same.length > 1) taken = 'unseen'
  } else {
    // The two scans together, one way and another: the same part, or not.
    const gate = Math.max(1.5 * v, 2 * tolerance)
    const union = (g) => together([{ c: A.vox, T: [...IDENTITY] }, { c: S, T: g.T }], gate)
    const alike = (a, b) => {
      const U = union(a)
      const W = union(b)
      return onIt(U, [...IDENTITY], W, gate) >= SAME && onIt(W, [...IDENTITY], U, gate) >= SAME
    }
    const kinds = []
    for (const g of same) {
      const k = kinds.find((x) => alike(x[0], g))
      if (k) k.push(g)
      else kinds.push([g])
    }
    if (kinds.length === 1) pick = kinds[0][0]
    else {
      // More than one: a part whose sides are alike. Added to show what the first scan did not see, it is taken so.
      const by = kinds.map((k) => ({ k, unseen: 1 - k[0].overlap })).sort((x, y) => y.unseen - x.unseen)
      if (shows === 'unseen' && by[0].unseen >= by[1].unseen + SHOWS_MORE) {
        pick = by[0].k[0]
        taken = 'unseen'
      } else return none('ambiguous', { ...told(good[0]), T: null, ways: kinds.length })
    }
  }

  // ---- on all its points
  // From where the markers, the points or the file put it: what the fit on fewer of them moved it by is not kept.
  let close = heldFit(B, pick.given ? pick.start : pick.T, A)
  if (close.loose) pick = { ...pick, ...judge(close.T), loose: close.loose, middle: close.middle, dots: matched(close.T) }
  if (!ok(pick)) return none(LITTLE, { ...told(pick), T: null })

  // ---- held every way, or by something else, or the same part whichever way it slides (a round one, turned)
  const open = pick.loose.filter((w) => {
    if (source !== 'shape' && source !== 'points') return false
    const gate = Math.max(v / 2, 2 * tolerance)
    const grid = new Grid(part.dense.P, part.dense.n, gate)
    const P = { P: part.dense.P, N: part.dense.N, n: part.dense.n, grid }
    return ![2, 9, 31].every((mm) => onIt(P, along(w, pick.middle, mm), P, gate, 7) >= SAME)
  })
  const ways = open.map((w) => ({ ...looseWords(w), w }))
  // One way it slides, and what calipers read across it there: that far from the first and parallel to it, as calipers
  // find a flat part, and held every other way as before.
  const slides = ways.filter((w) => w.how === 'along')
  const list = ways.map(({ how, axis }) => ({ how, axis }))
  let said = null
  let rest = ways
  if (across > 0 && slides.length === 1) {
    const [{ w, axis }] = slides
    const u = w.move.map((q) => q / Math.hypot(...w.move))
    for (let k = 0; k < 2; k++) {
      const set = setAcross(A.dense, B.dense, pick.T, u, across, SQUARE[source])
      if (!set.T) return none(set.least === null ? 'loose' : 'across', { ...told(pick), T: null, least: set.least, loose: list })
      if (!k) {
        log(`Set ${across} mm across it along ${axis}, as given: ${Math.abs(across - set.now).toFixed(3)} mm from where it lay, turned ${(Math.asin(set.turned) / DEG).toFixed(2)}°`)
        close = heldFit(B, set.T, A)
      }
      pick = { ...pick, ...judge(k || !close.loose ? set.T : close.T) }
    }
    if (!ok(pick)) return none('across', { ...told(pick), T: null, least: null, loose: list })
    said = { mm: across, axis }
    // The two faces hold it from tipping too: about any way but the one they are apart.
    rest = ways.filter(({ how, w: q }) => how === 'round' && Math.abs(q.turn.reduce((t, v, a) => t + v * u[a], 0)) > 0.5 * Math.hypot(...q.turn))
  }
  const loose = rest.map(({ how, axis }) => ({ how, axis }))
  if (loose.length && source === 'shape') return none('loose', { ...told(pick), T: null, loose })
  return { placed: true, why: null, source, taken, across: said, ...told(pick), loose }
}
