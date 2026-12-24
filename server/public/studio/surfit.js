// SPDX-License-Identifier: AGPL-3.0-only
// Surfaces fitted to places with their normals (PARITY.md X4, X10): a plane, a
// cylinder, a cone, a ball, a ring, and the two that make no simple shape — the
// axis something is turned about and the direction it is pulled along. For the
// regions of a scan (segment.js), in the page and in the service.
//
// P and N: three numbers a place, the normals unit and out of the material.

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a) => {
  const l = Math.hypot(...a)
  return l > 1e-12 ? a.map((v) => v / l) : [0, 0, 1]
}
/** Two directions square to one and to each other. */
export function across(d) {
  const u = unit(cross(Math.abs(d[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0], d))
  return [u, cross(d, u)]
}

/** The eigenvalues of a symmetric 3 × 3 (six numbers: xx, xy, xz, yy, yz, zz), the least first, and their vectors. */
export function eigen([xx, xy, xz, yy, yz, zz]) {
  const A = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]]
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 24; sweep++) {
    const off = A[0][1] ** 2 + A[0][2] ** 2 + A[1][2] ** 2
    if (off < 1e-30 * (A[0][0] ** 2 + A[1][1] ** 2 + A[2][2] ** 2) || off === 0) break
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (A[p][q] === 0) continue
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q])
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (let k = 0; k < 3; k++) [A[k][p], A[k][q]] = [c * A[k][p] - s * A[k][q], s * A[k][p] + c * A[k][q]]
      for (let k = 0; k < 3; k++) [A[p][k], A[q][k]] = [c * A[p][k] - s * A[q][k], s * A[p][k] + c * A[q][k]]
      for (let k = 0; k < 3; k++) [V[k][p], V[k][q]] = [c * V[k][p] - s * V[k][q], s * V[k][p] + c * V[k][q]]
    }
  }
  return [0, 1, 2].map((i) => ({ value: A[i][i], vector: [V[0][i], V[1][i], V[2][i]] })).sort((a, b) => a.value - b.value)
}

/** The middle of three numbers a place, and how they spread about it, or about nothing (raw). */
function spread(X, raw = false) {
  const n = X.length / 3
  const m = [0, 0, 0]
  for (let i = 0; i < X.length; i++) m[i % 3] += X[i] / n
  const [a, b, c] = raw ? [0, 0, 0] : m
  const S = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < X.length; i += 3) {
    const [x, y, z] = [X[i] - a, X[i + 1] - b, X[i + 2] - c]
    S[0] += x * x
    S[1] += x * y
    S[2] += x * z
    S[3] += y * y
    S[4] += y * z
    S[5] += z * z
  }
  return { mean: m, S: S.map((v) => v / n) }
}

/** A few equations solved, or null where they have no one answer. */
function solve(A, b) {
  const n = b.length
  const M = A.map((r, i) => [...r, b[i]])
  for (let i = 0; i < n; i++) {
    let p = i
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k
    if (Math.abs(M[p][i]) < 1e-14) return null
    ;[M[i], M[p]] = [M[p], M[i]]
    for (let k = 0; k < n; k++) {
      if (k === i) continue
      const f = M[k][i] / M[i][i]
      if (f) for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]
    }
  }
  return M.map((r, i) => r[n] / r[i])
}

/** The numbers x that make the places' misses least, from a first guess: off(x) gives them all, and with J, a list a number, fills in how each miss goes with it. */
export function least(x, off) {
  const by = (a, b) => {
    let s = 0
    for (let j = 0; j < a.length; j++) s += a[j] * b[j]
    return s
  }
  let J = x.map(() => new Float64Array(0))
  let e = off(x)
  // A guess at a patch needs no last digit.
  const guess = e.length <= 200
  const rounds = guess ? 5 : 12
  const enough = guess ? 1e-3 : 1e-9
  let sum = by(e, e)
  let damp = 1e-3
  for (let k = 0; k < rounds; k++) {
    if (!J[0].length) J = x.map(() => new Float64Array(e.length))
    off(x, J)
    const A = J.map((a, i) => J.map((b, j) => (j < i ? 0 : by(a, b))))
    for (let i = 0; i < J.length; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i]
    const g = J.map((a) => -by(a, e))
    let better = false
    for (let tries = 0; tries < 5 && !better; tries++) {
      const step = solve(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + damp) + 1e-12 : v))), g)
      if (!step) break
      const y = x.map((v, i) => v + step[i])
      const f = off(y)
      const s = by(f, f)
      if (s < sum) {
        better = sum - s > enough * sum
        ;[x, e, sum] = [y, f, s]
        damp /= 5
        if (!better) return x
      } else damp *= 8
    }
    if (!better) break
  }
  return x
}

/** At most so many of the places, evenly thinned. */
export function thinned(P, N, most) {
  const n = P.length / 3
  if (n <= most) return { P, N }
  const step = n / most
  const [p, m] = [new Float64Array(3 * most), new Float64Array(3 * most)]
  for (let i = 0; i < most; i++) {
    const o = 3 * Math.floor(i * step)
    for (let k = 0; k < 3; k++) {
      p[3 * i + k] = P[o + k]
      m[3 * i + k] = N[o + k]
    }
  }
  return { P: p, N: m }
}

export function planeOf(P, N) {
  const { mean, S } = spread(P)
  const [a] = eigen(S)
  let s = 0
  for (let i = 0; i < N.length; i += 3) s += a.vector[0] * N[i] + a.vector[1] * N[i + 1] + a.vector[2] * N[i + 2]
  return { kind: 'flat', at: mean, normal: s < 0 ? a.vector.map((v) => -v) : a.vector }
}

/** How the places lie off the plane s once the plane is let bend (a cubic over it): the root of the mean square, mm. */
export function bentMiss(s, P) {
  const [u, v] = across(s.normal)
  const n = P.length / 3
  const rows = []
  let wide = 0
  for (let i = 0; i < P.length; i += 3) {
    const w = [P[i] - s.at[0], P[i + 1] - s.at[1], P[i + 2] - s.at[2]]
    rows.push([dot(w, u), dot(w, v), dot(w, s.normal)])
    wide = Math.max(wide, Math.abs(rows.at(-1)[0]), Math.abs(rows.at(-1)[1]))
  }
  const terms = ([a, b]) => ((a /= wide || 1), (b /= wide || 1), [1, a, b, a * a, a * b, b * b, a * a * a, a * a * b, a * b * b, b * b * b])
  const A = Array.from({ length: 10 }, () => new Array(10).fill(0))
  const g = new Array(10).fill(0)
  for (const r of rows) {
    const f = terms(r)
    for (let i = 0; i < 10; i++) {
      g[i] += f[i] * r[2]
      for (let j = 0; j < 10; j++) A[i][j] += f[i] * f[j]
    }
  }
  const x = solve(A, g)
  if (!x) return Infinity
  return Math.sqrt(rows.reduce((t, r) => t + (r[2] - terms(r).reduce((q, f, i) => q + f * x[i], 0)) ** 2, 0) / n)
}

/** The axis the normals of a round face lie square to (or, on a cone, at one lean to), from the normals alone: { axis, lean: the normals' share along it }. */
function leaning(N, raw) {
  const { mean, S } = spread(N, raw)
  const axis = eigen(S)[0].vector
  return { axis, lean: raw ? 0 : dot(axis, mean) }
}

/** The two likeliest of them. */
const axesOf = (N, raw) => eigen(spread(N, raw).S).slice(0, 2).map((e) => e.vector)

/** The circle nearest places on a sheet, [[u, v], …] as two lists: { c: [u, v], r }, or null. */
function circleOf(U, V) {
  const n = U.length
  let [mu, mv] = [0, 0]
  for (let i = 0; i < n; i++) (mu += U[i] / n), (mv += V[i] / n)
  let [suu, svv, suv, suz, svz, sz] = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const u = U[i] - mu
    const v = V[i] - mv
    const z = u * u + v * v
    suu += u * u
    svv += v * v
    suv += u * v
    suz += u * z
    svz += v * z
    sz += z
  }
  const got = solve([[2 * suu, 2 * suv], [2 * suv, 2 * svv]], [suz, svz])
  return got && { c: [got[0] + mu, got[1] + mv], r: Math.sqrt(got[0] ** 2 + got[1] ** 2 + sz / n) }
}

/** The axis tilted by two small numbers. */
const tilted = (d, [u, v], a, b) => unit(d.map((x, i) => x + a * u[i] + b * v[i]))
/** How it goes with each of the two. */
function tilting(d, uv, a, b) {
  const now = d.map((x, i) => x + a * uv[0][i] + b * uv[1][i])
  const l = Math.hypot(...now)
  return uv.map((q) => {
    const along = dot(q, now) / l
    return q.map((v, i) => (v - (along * now[i]) / l) / l)
  })
}

/** A cylinder, or a cone with cone: true; null where the places make none. halfAngle in degrees, the radius at `at`, larger along the axis on a cone. */
export function roundOf(P, N, { cone = false } = {}) {
  const { mean } = spread(P)
  const n = P.length / 3
  /** The circle the places make seen along an axis, and how they miss it. */
  const seenAlong = (axis) => {
    const uv = across(axis)
    const [U, V, H] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)]
    for (let i = 0; i < n; i++) {
      const p = [P[3 * i] - mean[0], P[3 * i + 1] - mean[1], P[3 * i + 2] - mean[2]]
      U[i] = dot(p, uv[0])
      V[i] = dot(p, uv[1])
      H[i] = dot(p, axis)
    }
    const c = circleOf(U, V)
    if (!c || !(c.r > 0) || c.r > 1e5) return null
    let off = 0
    for (let i = 0; i < n; i++) off += (Math.hypot(U[i] - c.c[0], V[i] - c.c[1]) - c.r) ** 2
    return { axis, uv, U, V, H, c, off }
  }
  // On a patch that bends little the normals’ noise may hide which way it does: the next likely axis is tried too.
  const tries = axesOf(N, !cone).map(seenAlong).filter(Boolean)
  if (!tries.length) return null
  const { axis, uv, U, V, H, c } = tries.length > 1 && tries[1].off < 0.8 * tries[0].off ? tries[1] : tries[0]
  // A misfit along the surface's normal, not across the axis: on a cone the shorter by its angle.
  const off = ([a, b, u, v, r, k = 0], J = null) => {
    const d = tilted(axis, uv, a, b)
    const o = [0, 1, 2].map((i) => mean[i] + u * uv[0][i] + v * uv[1][i])
    const by = 1 / Math.sqrt(1 + k ** 2)
    const out = new Float64Array(n)
    const [da, db] = J ? tilting(axis, uv, a, b) : []
    const [ud, vd] = uv.map((q) => dot(q, d))
    for (let i = 0; i < n; i++) {
      const x = P[3 * i] - o[0]
      const y = P[3 * i + 1] - o[1]
      const z = P[3 * i + 2] - o[2]
      const h = x * d[0] + y * d[1] + z * d[2]
      const s = Math.sqrt(Math.max(0, x * x + y * y + z * z - h * h))
      out[i] = (s - r - k * h) * by
      if (!J) continue
      const w = 1 / Math.max(s, 1e-9)
      const f = -(h * w + k) * by
      J[0][i] = f * (x * da[0] + y * da[1] + z * da[2])
      J[1][i] = f * (x * db[0] + y * db[1] + z * db[2])
      J[2][i] = ((h * ud - x * uv[0][0] - y * uv[0][1] - z * uv[0][2]) * w + k * ud) * by
      J[3][i] = ((h * vd - x * uv[1][0] - y * uv[1][1] - z * uv[1][2]) * w + k * vd) * by
      J[4][i] = -by
      if (J[5]) J[5][i] = -h * by - out[i] * k * by * by
    }
    return out
  }
  let k0 = 0
  if (cone) {
    // How the radius goes with the height, from the circle's middle.
    let [sh, sr, shh, shr] = [0, 0, 0, 0]
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(U[i] - c.c[0], V[i] - c.c[1])
      sh += H[i]
      sr += r
      shh += H[i] * H[i]
      shr += H[i] * r
    }
    const det = n * shh - sh * sh
    k0 = det > 1e-12 ? (n * shr - sh * sr) / det : 0
  }
  const x = least([0, 0, c.c[0], c.c[1], c.r, ...(cone ? [k0] : [])], off)
  let d = tilted(axis, uv, x[0], x[1])
  let k = x[5] ?? 0
  const r = x[4]
  if (!(r > 0) || r > 1e5) return null
  if (k < 0) (d = d.map((v) => -v)), (k = -k)
  const at = [0, 1, 2].map((i) => mean[i] + x[2] * uv[0][i] + x[3] * uv[1][i])
  // The place on the axis by the middle of what is seen.
  const h = dot(mean.map((v, i) => v - at[i]), d)
  const seen = at.map((v, i) => v + h * d[i])
  const surface = { kind: cone ? 'cone' : 'round', at: seen, axis: d, r: r + k * h, ...(cone ? { halfAngle: (Math.atan(k) * 180) / Math.PI } : {}) }
  return { ...surface, out: sideOf(surface, P, N) }
}

/** Whether the face looks away from its axis or middle: a boss, not a bore. */
function sideOf(s, P, N) {
  let sum = 0
  for (let i = 0; i < P.length; i += 3) {
    const w = [P[i] - s.at[0], P[i + 1] - s.at[1], P[i + 2] - s.at[2]]
    const h = s.axis ? dot(w, s.axis) : 0
    for (let k = 0; k < 3; k++) sum += (w[k] - (s.axis ? h * s.axis[k] : 0)) * N[i + k]
  }
  return sum > 0
}

export function ballOf(P, N) {
  const { mean, S } = spread(P)
  let b = [0, 0, 0]
  let sz = 0
  const n = P.length / 3
  for (let i = 0; i < P.length; i += 3) {
    const p = [P[i] - mean[0], P[i + 1] - mean[1], P[i + 2] - mean[2]]
    const z = dot(p, p)
    sz += z / n
    b = b.map((v, k) => v + (p[k] * z) / n)
  }
  const c = solve([[S[0], S[1], S[2]], [S[1], S[3], S[4]], [S[2], S[4], S[5]]].map((r) => r.map((v) => 2 * v)), b)
  if (!c) return null
  const r = Math.sqrt(dot(c, c) + sz)
  if (!(r < 1e5)) return null
  const s = { kind: 'ball', at: c.map((v, i) => v + mean[i]), r }
  return { ...s, out: sideOf(s, P, N) }
}

/**
 * The axis the places are turned about, by their normals, which all run through it: { at, axis, off (degrees the normals
 * miss it by, at the root of the mean square), pitch (mm along it a radian: 0 for one turned, not wound) }, or null.
 */
export function turnedAbout(P, N) {
  const { mean, S } = spread(P)
  const size = Math.sqrt(S[0] + S[3] + S[5]) || 1
  const n = P.length / 3
  // What moves along itself: no speed c̄ + c × p has a share along the normal. Σ (c̄·n + c·(p × n))² least with |c| 1.
  const A = [0, 0, 0, 0, 0, 0]
  const B = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const C = [0, 0, 0, 0, 0, 0]
  const at = (T, i, j) => T[[[0, 1, 2], [1, 3, 4], [2, 4, 5]][i][j]]
  for (let i = 0; i < P.length; i += 3) {
    const m = [N[i], N[i + 1], N[i + 2]]
    const q = cross([(P[i] - mean[0]) / size, (P[i + 1] - mean[1]) / size, (P[i + 2] - mean[2]) / size], m)
    let k = 0
    for (let a = 0; a < 3; a++) {
      for (let b = a; b < 3; b++, k++) {
        A[k] += (m[a] * m[b]) / n
        C[k] += (q[a] * q[b]) / n
      }
      for (let b = 0; b < 3; b++) B[a][b] += (m[a] * q[b]) / n
    }
  }
  const e = eigen(A)
  // Where the normals all lie square to a direction, how far along it is left at nothing.
  const inv = [0, 1, 2].map((i) => [0, 1, 2].map((j) => e.reduce((s, { value, vector }) => s + (value > 1e-4 ? (vector[i] * vector[j]) / value : 0), 0)))
  const AB = [0, 1, 2].map((i) => [0, 1, 2].map((j) => dot(inv[i], [B[0][j], B[1][j], B[2][j]])))
  const M = []
  for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) M.push(at(C, i, j) - dot([B[0][i], B[1][i], B[2][i]], [AB[0][j], AB[1][j], AB[2][j]]))
  const c = eigen(M)[0].vector
  const cb = AB.map((r) => -dot(r, c))
  const pitch = dot(c, cb) * size
  const o = cross(c, cb).map((v, i) => v * size + mean[i])
  let s = 0
  for (let i = 0; i < P.length; i += 3) {
    const v = cross(c, [P[i] - o[0], P[i + 1] - o[1], P[i + 2] - o[2]])
    const l = Math.hypot(...v)
    // One on the axis says nothing of it.
    if (l > 1e-6 * size) s += ((v[0] * N[i] + v[1] * N[i + 1] + v[2] * N[i + 2]) / l) ** 2
  }
  return { at: o, axis: c, off: (Math.asin(Math.min(1, Math.sqrt(s / n))) * 180) / Math.PI, pitch }
}

/**
 * The direction walls are pulled along: every normal leans to it alike: { dir, draftDeg (0: straight; the normals look
 * along dir by so much), off (degrees, root of the mean square) }.
 */
export function pulledAlong(N) {
  const straight = leaning(N, true)
  const leant = leaning(N, false)
  const miss = ({ axis, lean }) => {
    let s = 0
    for (let i = 0; i < N.length; i += 3) s += (axis[0] * N[i] + axis[1] * N[i + 1] + axis[2] * N[i + 2] - lean) ** 2
    return Math.sqrt((3 * s) / N.length)
  }
  const [a, b] = [miss(straight), miss(leant)]
  // Straight unless leaning says it much better: on a short arc the two run into one another.
  const best = a < 0.01 || a < 1.3 * b ? { ...straight, off: a } : { ...leant, off: b }
  const flip = best.lean < 0 ? -1 : 1
  return { dir: best.axis.map((v) => v * flip), draftDeg: (Math.asin(Math.min(1, Math.abs(best.lean))) * 180) / Math.PI, off: (Math.asin(Math.min(1, best.off)) * 180) / Math.PI }
}

/** A ring: a circle turned about an axis beside it, as a round's face at a round edge is. R: from the axis to the circle's middle, r the circle's. */
export function ringOf(P, N) {
  const t = turnedAbout(P, N)
  if (!t) return null
  const uv = across(t.axis)
  const n = P.length / 3
  const profile = (d, o) => {
    const [rho, h] = [new Float64Array(n), new Float64Array(n)]
    for (let i = 0; i < n; i++) {
      const w = [P[3 * i] - o[0], P[3 * i + 1] - o[1], P[3 * i + 2] - o[2]]
      h[i] = dot(w, d)
      rho[i] = Math.sqrt(Math.max(0, dot(w, w) - h[i] * h[i]))
    }
    return [rho, h]
  }
  const c = circleOf(...profile(t.axis, t.at))
  if (!c || c.r > 1e4) return null
  const x = least([0, 0, 0, 0, c.c[0], c.c[1], c.r], ([a, b, u, v, R, h0, r], J = null) => {
    const d = tilted(t.axis, uv, a, b)
    const [da, db] = J ? tilting(t.axis, uv, a, b) : []
    const [ud, vd] = uv.map((q) => dot(q, d))
    const o = t.at.map((q, i) => q + u * uv[0][i] + v * uv[1][i])
    const out = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const p = P[3 * i] - o[0]
      const q = P[3 * i + 1] - o[1]
      const w = P[3 * i + 2] - o[2]
      const h = p * d[0] + q * d[1] + w * d[2]
      const s = Math.sqrt(Math.max(0, p * p + q * q + w * w - h * h))
      const e = s - R
      const m = Math.sqrt(e * e + (h - h0) * (h - h0))
      out[i] = m - r
      if (!J) continue
      const E = e / Math.max(m, 1e-9)
      const F = (h - h0) / Math.max(m, 1e-9)
      const c = 1 / Math.max(s, 1e-9)
      const f = F - E * h * c
      J[0][i] = f * (p * da[0] + q * da[1] + w * da[2])
      J[1][i] = f * (p * db[0] + q * db[1] + w * db[2])
      J[2][i] = E * c * (h * ud - p * uv[0][0] - q * uv[0][1] - w * uv[0][2]) - F * ud
      J[3][i] = E * c * (h * vd - p * uv[1][0] - q * uv[1][1] - w * uv[1][2]) - F * vd
      J[4][i] = -E
      J[5][i] = -F
      J[6][i] = -1
    }
    return out
  })
  const [a, b, u, v, R, h0, r] = x
  if (!(r > 0 && R > 0)) return null
  const axis = tilted(t.axis, uv, a, b)
  const at = t.at.map((q, i) => q + u * uv[0][i] + v * uv[1][i] + h0 * axis[i])
  const s = { kind: 'ring', at, axis, R, r }
  let sum = 0
  for (let i = 0; i < P.length; i += 3) sum += alikeAt(s, P[i], P[i + 1], P[i + 2], N[i], N[i + 1], N[i + 2])
  return { ...s, out: sum > 0 }
}

/** The surface's own normal at the foot of a place, the material's side not minded (out makes it the scan's). */
export function normalAt(s, x, y, z) {
  if (s.kind === 'flat') return s.normal
  const w = [x - s.at[0], y - s.at[1], z - s.at[2]]
  if (s.kind === 'ball') return unit(w)
  const h = dot(w, s.axis)
  const radial = unit(w.map((v, i) => v - h * s.axis[i]))
  if (s.kind === 'cone') {
    const k = (s.halfAngle * Math.PI) / 180
    return radial.map((v, i) => v * Math.cos(k) - s.axis[i] * Math.sin(k))
  }
  if (s.kind === 'ring') return unit(w.map((v, i) => v - radial[i] * s.R))
  return radial
}

/** The cosine between a normal there and the surface's own (normalAt), as numbers alone: asked of every triangle a region grows by. */
export function alikeAt(s, x, y, z, p, q, r) {
  const { kind } = s
  if (kind === 'flat') return s.normal[0] * p + s.normal[1] * q + s.normal[2] * r
  const a = x - s.at[0]
  const b = y - s.at[1]
  const c = z - s.at[2]
  if (kind === 'ball') return (a * p + b * q + c * r) / (Math.sqrt(a * a + b * b + c * c) || 1)
  const d = s.axis
  const h = a * d[0] + b * d[1] + c * d[2]
  const n = p * d[0] + q * d[1] + r * d[2]
  const rho = Math.sqrt(Math.max(0, a * a + b * b + c * c - h * h)) || 1
  const radial = (a * p + b * q + c * r - h * n) / rho
  if (kind === 'round') return radial
  if (kind === 'cone') {
    const k = (s.halfAngle * Math.PI) / 180
    return radial * Math.cos(k) - n * Math.sin(k)
  }
  const u = rho - s.R
  return (radial * u + n * h) / (Math.sqrt(u * u + h * h) || 1)
}

/** How far a place lies off the surface, mm: above it with the sign of its own normal. */
export function offBy(s, x, y, z) {
  const a = x - s.at[0]
  const b = y - s.at[1]
  const c = z - s.at[2]
  if (s.kind === 'flat') return a * s.normal[0] + b * s.normal[1] + c * s.normal[2]
  if (s.kind === 'ball') return Math.sqrt(a * a + b * b + c * c) - s.r
  const h = a * s.axis[0] + b * s.axis[1] + c * s.axis[2]
  const rho = Math.sqrt(Math.max(0, a * a + b * b + c * c - h * h))
  if (s.kind === 'round') return rho - s.r
  if (s.kind === 'cone') {
    const k = (s.halfAngle * Math.PI) / 180
    return (rho - s.r - h * Math.tan(k)) * Math.cos(k)
  }
  const u = rho - s.R
  return Math.sqrt(u * u + h * h) - s.r
}

/** How a surface lies to the places: { rms (mm), deg (root mean square of the normals' angle) }. */
export function missOf(s, P, N) {
  let [e, a] = [0, 0]
  const n = P.length / 3
  const sign = s.kind === 'flat' || s.out ? 1 : -1
  for (let i = 0; i < P.length; i += 3) {
    e += offBy(s, P[i], P[i + 1], P[i + 2]) ** 2
    a += Math.acos(Math.max(-1, Math.min(1, sign * alikeAt(s, P[i], P[i + 1], P[i + 2], N[i], N[i + 1], N[i + 2])))) ** 2
  }
  return { rms: Math.sqrt(e / n), deg: (Math.sqrt(a / n) * 180) / Math.PI }
}
