// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scanner's scale error, read off the printed calibration part (calpart.js)
// and taken out of its later scans.
//
// The printed part is not the drawing, and the scan is neither: the calipers
// say where the printed balls truly are (the drawing stretched along X, Y and
// Z by what they read against what was drawn), and the scan says where the
// scanner puts them. Between the two lies the scanner's error, whatever the
// printer did and however the part lay.
//
// Two answers are worked out, each with its uncertainty (95 %):
// - one scale for every direction: the balls laid on the scan turned, moved
//   and scaled as a whole. The better known of the two, since every ball
//   tells of it, and the only one that means anything for a scanner held by
//   hand, whose file axes lie as the scan began.
// - one per axis of the scan file: scan = A · part, and A's stretch
//   √(A·Aᵀ), which leaves out how the part was turned (scan2stl's method).
//   A printer's lean goes to the stretch's off-diagonals when the part lay
//   square to the axes, and those are not used; so it must lie square.
// Per axis is put forward only where the axes differ by more than their
// uncertainty, and the part lay square.
//
// Applied (pipeline.js): one scale by Banana Scan's scan_scale, as the caliper
// readings are (caliper.js); per axis on a copy of the scan's file
// (scanfile.js), before it is opened. The run's frame carries either.

import crypto from 'node:crypto'
import { BALLS, BALL_R, PITCH, READINGS, TOWER, BASE } from './calpart.js'

export const MAX_CALIBRATIONS = 20
const AXES = ['x', 'y', 'z']
const DRAWN = [PITCH.x, PITCH.y, TOWER - BASE]
/** A length is the difference of two caliper readings, each good to 0.02 mm (one standard deviation). */
const LENGTH_SIGMA = 0.02 * Math.SQRT2
/** A print further than this from its drawing is more likely a misreading (scan2stl's limit). */
const MAX_PRINT_ERROR = 0.03
/** More than this is not a scanner's error: a wrong reading, or the file's units. */
const MAX_ERROR = 0.05
/** Axes closer than this are the same for any part a scanner is used on. */
const MIN_SPREAD = 0.0005
/** How far the part may lie off the scan's axes for a scale per axis, degrees. */
const MAX_OFF_AXIS = 10
const MAX_RMS = 0.4
const WARN_RMS = 0.12

const refuse = (msg) => Object.assign(new Error(msg), { code: 'calibration' })

// ------------------------------------------------------------ small matrices (rows)

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const mulVec = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
const mul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]))
const transpose = (m) => [0, 1, 2].map((i) => [m[0][i], m[1][i], m[2][i]])
const mean = (pts) => [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length)
const zeros = (n) => Array.from({ length: n }, () => Array(n).fill(0))

/** A symmetric matrix's eigenvalues and vectors (columns), by Jacobi's turns. */
function eigen(m) {
  const n = m.length
  const a = m.map((r) => [...r])
  const v = zeros(n).map((r, i) => r.map((_, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0
    let all = 0
    for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) {
      all += a[p][q] ** 2
      if (p !== q) off += a[p][q] ** 2
    }
    if (off <= 1e-30 * all) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (a[p][q] === 0) continue
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q])
        const t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.hypot(th, 1))
        const c = 1 / Math.hypot(t, 1)
        const s = t * c
        for (let k = 0; k < n; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]]
        for (let k = 0; k < n; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]]
        for (let k = 0; k < n; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]]
      }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v }
}

/** M x = b, or null when M is singular. */
function solveLinear(M, b) {
  const n = b.length
  const a = M.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    if (Math.abs(a[p][c]) < 1e-9) return null
    ;[a[c], a[p]] = [a[p], a[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = a[r][c] / a[c][c]
      for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]
    }
  }
  return a.map((r, i) => r[n] / r[i])
}

/** s ≈ k·R·q + t, the turn R proper (Horn's quaternion), with what is left over. */
export function fitSimilarity(q, s) {
  const cq = mean(q)
  const cs = mean(s)
  const Q = q.map((p) => sub(p, cq))
  const S = s.map((p) => sub(p, cs))
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Q.reduce((sum, p, n) => sum + p[i] * S[n][j], 0)))
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = m
  const { values, vectors } = eigen([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ])
  const top = values.indexOf(Math.max(...values))
  const [w, x, y, z] = vectors.map((r) => r[top])
  const R = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ]
  const qq = Q.reduce((sum, p) => sum + dot(p, p), 0)
  const k = Q.reduce((sum, p, n) => sum + dot(mulVec(R, p), S[n]), 0) / qq
  const rss = Q.reduce((sum, p, n) => sum + dist(mulVec(R, p).map((v) => v * k), S[n]) ** 2, 0)
  return { k, R, t: sub(cs, mulVec(R, cq).map((v) => v * k)), rss, qq }
}

/** s ≈ A·q + t by least squares, as its stretch along the scan's axes and the turn left; null where q lie in a plane. */
function fitAffine(q, s) {
  const cq = mean(q)
  const cs = mean(s)
  const Q = q.map((p) => sub(p, cq))
  const S = s.map((p) => sub(p, cs))
  const N = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Q.reduce((sum, p) => sum + p[i] * p[j], 0)))
  const A = [0, 1, 2].map((r) => solveLinear(N, [0, 1, 2].map((i) => Q.reduce((sum, p, n) => sum + p[i] * S[n][r], 0))))
  if (A.some((r) => !r)) return null
  const rss = Q.reduce((sum, p, n) => sum + dist(mulVec(A, p), S[n]) ** 2, 0)
  const { values, vectors } = eigen(mul(A, transpose(A)))
  if (values.some((v) => !(v > 1e-9))) return null
  const of = (f) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => [0, 1, 2].reduce((sum, k) => sum + vectors[i][k] * f(values[k]) * vectors[j][k], 0)))
  return { stretch: of(Math.sqrt), R: mul(of((v) => 1 / Math.sqrt(v)), A), N, rss }
}

// ------------------------------------------------------------ the balls in the scan

/** A sphere through points, by least squares: { c, r, rms }, or null. */
export function fitSphere(points) {
  if (points.length < 8) return null
  const o = mean(points)
  const D = points.map((p) => sub(p, o))
  let M = zeros(4)
  let b = [0, 0, 0, 0]
  for (const d of D) {
    const row = [d[0], d[1], d[2], 1]
    const v = dot(d, d)
    for (let i = 0; i < 4; i++) {
      b[i] += row[i] * v
      for (let j = 0; j < 4; j++) M[i][j] += row[i] * row[j]
    }
  }
  const x = solveLinear(M, b)
  if (!x) return null
  let c = [x[0] / 2, x[1] / 2, x[2] / 2]
  let r = Math.sqrt(Math.max(0, x[3] + dot(c, c)))
  // The distances themselves, not their squares: a few Gauss–Newton steps.
  for (let it = 0; it < 8; it++) {
    M = zeros(4)
    b = [0, 0, 0, 0]
    for (const p of D) {
      const d = sub(p, c)
      const l = Math.hypot(d[0], d[1], d[2]) || 1e-9
      const J = [-d[0] / l, -d[1] / l, -d[2] / l, -1]
      for (let i = 0; i < 4; i++) {
        b[i] -= J[i] * (l - r)
        for (let j = 0; j < 4; j++) M[i][j] += J[i] * J[j]
      }
    }
    const step = solveLinear(M, b)
    if (!step) return null
    c = c.map((v, i) => v + step[i])
    r += step[3]
    if (Math.hypot(...step) < 1e-7) break
  }
  const rms = Math.sqrt(D.reduce((s, p) => s + (dist(p, c) - r) ** 2, 0) / D.length)
  return Number.isFinite(rms) ? { c: c.map((v, i) => v + o[i]), r, rms } : null
}

/** Points by the cell they are in, to find those near a place. */
class Cells {
  constructor(P, n, size) {
    this.P = P
    this.size = size
    this.map = new Map()
    const f = (v) => Math.floor(v / size) + 50000
    for (let i = 0; i < n; i++) {
      const k = (f(P[3 * i]) * 1e5 + f(P[3 * i + 1])) * 1e5 + f(P[3 * i + 2])
      const at = this.map.get(k)
      if (at) at.push(i)
      else this.map.set(k, [i])
    }
  }

  near(c, r) {
    const out = []
    const lo = c.map((v) => Math.floor((v - r) / this.size) + 50000)
    const hi = c.map((v) => Math.floor((v + r) / this.size) + 50000)
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      for (const i of this.map.get((x * 1e5 + y) * 1e5 + z) ?? []) {
        const p = [this.P[3 * i], this.P[3 * i + 1], this.P[3 * i + 2]]
        if (dist(p, c) <= r) out.push(p)
      }
    }
    return out
  }
}

/** Which of 48 directions a vector points in: how much of a ball was seen. */
function direction(d) {
  const l = Math.hypot(...d) || 1
  const z = Math.min(5, Math.floor(((d[2] / l + 1) / 2) * 6))
  return z * 8 + Math.min(7, Math.floor(((Math.atan2(d[1], d[0]) + Math.PI) / (2 * Math.PI)) * 8))
}

/** Every ball of about the drawn size in the points (mm, x y z in turn). */
export function findBalls(P, n = Math.floor(P.length / 3)) {
  const cells = new Cells(P, n, 4)
  const found = []
  const seeds = Math.min(n, 12000)
  for (let s = 0; s < seeds; s++) {
    const i = Math.floor((s * n) / seeds)
    const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
    if (found.some((f) => Math.abs(dist(p, f.c) - f.r) < 0.6)) continue
    let local = cells.near(p, 5)
    if (local.length < 16) continue
    if (local.length > 160) {
      const step = Math.ceil(local.length / 160)
      local = local.filter((_, k) => k % step === 0)
    }
    let fit = fitSphere(local)
    if (!fit || Math.abs(fit.r - BALL_R) > 2 || fit.rms > 0.35) continue
    let pts = []
    for (let it = 0; it < 4 && fit; it++) {
      const { c, r } = fit
      pts = cells.near(c, r + 0.5).filter((q) => Math.abs(dist(q, c) - r) < 0.5)
      fit = fitSphere(pts)
    }
    if (!fit || Math.abs(fit.r - BALL_R) > 0.08 * BALL_R || fit.rms > 0.25) continue
    const seen = new Set(pts.map((q) => direction(sub(q, fit.c)))).size
    if (pts.length < 60 || seen < 18 || found.some((f) => dist(f.c, fit.c) < 4)) continue
    found.push({ ...fit, count: pts.length, seen })
  }
  return { balls: found.sort((a, b) => b.seen - a.seen || b.count - a.count).slice(0, 24), cells }
}

/** Which drawn ball each found one is: [{ drawn (its number), c }], by the distances between them. */
export function matchBalls(balls) {
  const close = (d, e) => Math.abs(d / e - 1) < MAX_ERROR + 0.005
  const want = BALLS.map((p) => BALLS.map((q) => dist(p, q)))
  let best = []
  let bestRss = Infinity
  const consider = (f) => {
    const pairs = []
    let rss = 0
    BALLS.forEach((p, drawn) => {
      const at = mulVec(f.R, p).map((v, k) => v * f.k + f.t[k])
      const near = balls.reduce((m, q) => (dist(q.c, at) < dist(m.c, at) ? q : m), balls[0])
      // A distortion of a few percent, and the turn three balls leave, put a ball a few millimetres off.
      const off = dist(near.c, at)
      if (off < 4) {
        pairs.push({ drawn, c: near.c })
        rss += off * off
      }
    })
    if (pairs.length > best.length || (pairs.length === best.length && rss < bestRss)) {
      best = pairs
      bestRss = rss
    }
  }
  for (let a = 0; a < balls.length; a++) {
    for (let b = a + 1; b < balls.length; b++) {
      const ab = dist(balls[a].c, balls[b].c)
      for (let c = b + 1; c < balls.length; c++) {
        const ac = dist(balls[a].c, balls[c].c)
        const bc = dist(balls[b].c, balls[c].c)
        for (let i = 0; i < BALLS.length; i++) {
          for (let j = 0; j < BALLS.length; j++) {
            if (i === j || !close(ab, want[i][j])) continue
            for (let l = 0; l < BALLS.length; l++) {
              if (l === i || l === j || !close(ac, want[i][l]) || !close(bc, want[j][l])) continue
              consider(fitSimilarity([BALLS[i], BALLS[j], BALLS[l]], [balls[a].c, balls[b].c, balls[c].c]))
            }
          }
        }
      }
    }
  }
  return best
}

// ------------------------------------------------------------ the calibration

/** The readings as typed, checked: each one a number, and no further from the drawing than a print is. */
export function checkReadings(input) {
  const out = {}
  for (const ax of AXES) {
    const { over, less, drawn } = READINGS[ax]
    for (const [name, nominal] of [[over, drawn[0]], [less, drawn[1]]]) {
      const v = Number(String(input?.[name] ?? '').replace(',', '.'))
      const label = name.toUpperCase()
      if (!(v > 0)) throw refuse(`Type what the calipers read for ${label}, in millimetres.`)
      // A short reading carries the walls' own fatness, a few tenths whatever its length.
      if (Math.abs(v - nominal) > Math.max(1, MAX_PRINT_ERROR * nominal)) throw refuse(`${label} reads ${v} mm, and is ${nominal} mm as drawn: check the reading, and that the part was printed at 100 %.`)
      out[name] = v
    }
    const got = out[over] - out[less]
    const want = drawn[0] - drawn[1]
    if (Math.abs(got / want - 1) > MAX_PRINT_ERROR) throw refuse(`${over.toUpperCase()} less ${less.toUpperCase()} is ${got.toFixed(2)} mm, more than 3 % from the ${want} mm drawn: check the two readings, and that the part was printed at 100 %.`)
  }
  return out
}

/**
 * The scanner's error from the balls matched (matchBalls) and the readings
 * (checkReadings): the factors that put a scan right, their uncertainties
 * (95 %), and which to apply.
 */
export function solveCalibration(pairs, readings) {
  const n = pairs.length
  if (n < 5) throw refuse(`Only ${n} of the part's ${BALLS.length} balls could be found in the scan, and at least 5 are needed. Is it a scan of the calibration part, in millimetres, with the balls scanned from all sides?`)
  const printed = AXES.map((ax, i) => (readings[READINGS[ax].over] - readings[READINGS[ax].less]) / DRAWN[i])
  const s = pairs.map((p) => p.c)
  const read = (scale) => {
    const q = pairs.map((p) => BALLS[p.drawn].map((v, i) => v * scale[i]))
    return { one: fitSimilarity(q, s), per: fitAffine(q, s) }
  }
  const at = read(printed)
  // What is left once each axis has its own scale: a scanner that stretches one axis is not a warped print.
  const rms = Math.sqrt((n >= 6 && at.per ? at.per.rss : at.one.rss) / n)
  if (rms > MAX_RMS) throw refuse(`The balls lie ${rms.toFixed(2)} mm off where the readings put them: check the readings, and that the print is not warped or the scan doubled.`)
  const k = at.one.k
  if (Math.abs(k - 1) > MAX_ERROR) throw refuse(`The scan reads ${((k - 1) * 100).toFixed(1)} % off the calipers, more than a scanner's error: check the file's units, and that the part was printed at 100 %.`)

  // A reading a little out moves the answer by this much: each axis in turn.
  const shifted = printed.map((_, i) => read(printed.map((v, j) => (j === i ? v + LENGTH_SIGMA / DRAWN[i] : v))))
  const caliper = (of) => Math.hypot(...shifted.map((x) => of(x) - of(at)))
  const sigmaOne = Math.sqrt(at.one.rss / Math.max(1, 3 * n - 7))
  const uniform = { factor: 1 / k, u: 2 * Math.hypot(sigmaOne / Math.sqrt(at.one.qq), caliper((x) => x.one.k)) }

  let axes = null
  let offAxisDeg = null
  let spread = null
  let spreadU = null
  if (n >= 6 && at.per) {
    const { stretch, R, N, rss } = at.per
    const sigma = Math.sqrt(rss / (3 * n - 12))
    // Along the scan's axis i the stretch is A's row i on the part's direction there (R's row).
    const own = [0, 1, 2].map((i) => {
      const x = solveLinear(N, R[i])
      return sigma * Math.sqrt(Math.max(0, x ? dot(R[i], x) : 0))
    })
    axes = { factors: [0, 1, 2].map((i) => 1 / stretch[i][i]), u: own.map((v, i) => 2 * Math.hypot(v, caliper((x) => x.per.stretch[i][i]))) }
    offAxisDeg = Math.max(...R.map((row) => (Math.acos(Math.min(1, Math.max(...row.map(Math.abs)))) * 180) / Math.PI))
    if ([0, 1, 2].some((i) => Math.abs(stretch[i][i] - 1) > MAX_ERROR)) throw refuse("One direction of the scan is more than 5 % off the calipers, more than a scanner's error: check the readings.")
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
      const gap = Math.abs(stretch[i][i] - stretch[j][j])
      if (spread !== null && gap <= spread) continue
      spread = gap
      spreadU = 2 * Math.hypot(own[i], own[j], caliper((x) => x.per.stretch[i][i] - x.per.stretch[j][j]))
    }
  }
  const differ = spread !== null && spread > Math.max(MIN_SPREAD, 1.5 * spreadU)
  const canAxes = axes !== null && offAxisDeg <= MAX_OFF_AXIS
  const apply = differ && canAxes ? 'axes' : 'uniform'
  const r = (v, d = 6) => (v === null ? null : Number(v.toFixed(d)))
  return {
    apply,
    // few: too few balls to tell the axes apart; turned: they differ, but the part lay off the axes; differ; same.
    why: axes === null ? 'few' : !differ ? 'same' : canAxes ? 'differ' : 'turned',
    canAxes,
    uniform: { factor: r(uniform.factor), u: r(uniform.u) },
    axes: axes && { factors: axes.factors.map((v) => r(v)), u: axes.u.map((v) => r(v)) },
    // Whether there is an error to correct at all, beyond what the reading can tell.
    measurable: apply === 'axes' || Math.abs(uniform.factor - 1) > uniform.u,
    spreadPct: r(spread === null ? null : spread * 100, 3),
    spreadU: r(spreadU === null ? null : spreadU * 100, 3),
    offAxisDeg: r(offAxisDeg, 2),
    balls: n,
    rms: r(rms, 3),
    warped: rms > WARN_RMS,
    readings,
    printedPct: printed.map((v) => r((v - 1) * 100, 3)),
  }
}

/** The whole reading: the calibration part's scan as points (mm, x y z in turn) and the calipers' readings. */
export function measureCalibration(points, readings) {
  const checked = checkReadings(readings)
  const { balls, cells } = findBalls(points)
  const pairs = matchBalls(balls)
  if (pairs.length < 5) return solveCalibration(pairs, checked)
  // Each ball again on what lies above its neck, now that the part's way up is known.
  const pose = fitSimilarity(pairs.map((p) => BALLS[p.drawn]), pairs.map((p) => p.c))
  const up = pose.R.map((row) => row[2])
  const r0 = BALL_R * pose.k
  const better = pairs.map((p) => {
    let c = p.c
    for (let it = 0; it < 3; it++) {
      const from = c
      const pts = cells.near(from, r0 + 1).filter((q) => Math.abs(dist(q, from) - r0) < 0.8 && dot(sub(q, from), up) > -0.4 * r0)
      let fit = fitSphere(pts)
      if (!fit) return p
      const first = fit
      fit = fitSphere(pts.filter((q) => Math.abs(dist(q, first.c) - first.r) < Math.max(0.03, 3 * first.rms))) ?? first
      if (dist(fit.c, p.c) > 1) return p
      c = fit.c
    }
    return { ...p, c }
  })
  return solveCalibration(better, checked)
}

// ------------------------------------------------------------ kept, and applied

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const near1 = (v) => num(v, 1 / (1 + MAX_ERROR) - 1e-3, 1 / (1 - MAX_ERROR) + 1e-3)

/** A calibration as settings keep it, from a reading (measureCalibration), or null where it cannot be one. */
export function keptCalibration(x) {
  if (x === null || typeof x !== 'object' || !near1(x.uniform?.factor)) return null
  const name = String(x.name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60)
  if (!name || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || x.id === 'none') return null
  const axes = Array.isArray(x.axes?.factors) && x.axes.factors.length === 3 && x.axes.factors.every(near1) ? { factors: [...x.axes.factors], u: [0, 1, 2].map((i) => (num(x.axes.u?.[i], 0, 1) ? x.axes.u[i] : 0)) } : null
  const canAxes = axes !== null && x.canAxes === true
  const readings = {}
  for (const k of ['x', 'wx', 'y', 'wy', 'z', 't']) if (num(x.readings?.[k], 0, 1000)) readings[k] = x.readings[k]
  return {
    id: x.id,
    name,
    created: typeof x.created === 'string' && !Number.isNaN(Date.parse(x.created)) ? new Date(x.created).toISOString() : new Date(0).toISOString(),
    apply: x.apply === 'axes' && canAxes ? 'axes' : 'uniform',
    canAxes,
    uniform: { factor: x.uniform.factor, u: num(x.uniform.u, 0, 1) ? x.uniform.u : 0 },
    axes,
    balls: num(x.balls, 0, 100) ? x.balls : 0,
    rms: num(x.rms, 0, 10) ? x.rms : 0,
    offAxisDeg: num(x.offAxisDeg, 0, 90) ? x.offAxisDeg : null,
    readings,
    // The scanner it belongs to (CAPTURE.md Y13): a key made from its brand and serial (capture/capture.js
    // scannerKey), never the serial. A scan taken through a scanner add-on from that scanner is corrected by it.
    scanner: typeof x.scanner === 'string' && /^[0-9a-f]{16}$/.test(x.scanner) ? x.scanner : null,
  }
}

/** The settings' list: each one whole, its id used once, the newest kept when there are too many. */
export function keptCalibrations(list) {
  const seen = new Set()
  return (Array.isArray(list) ? list : [])
    .map(keptCalibration)
    .filter((c) => c && !seen.has(c.id) && seen.add(c.id))
    .slice(-MAX_CALIBRATIONS)
}

export const newCalibrationId = () => `cal-${crypto.randomBytes(5).toString('hex')}`

const pctWords = (k) => `${k >= 1 ? '+' : ''}${((k - 1) * 100).toFixed(3)} %`

/** The factors a calibration applies, one for all or per axis, in words for the report and the log. */
export function factorWords(c) {
  if (c.apply === 'axes') return AXES.map((a, i) => `${a.toUpperCase()} ×${c.axes.factors[i].toFixed(5)} (${pctWords(c.axes.factors[i])})`).join(', ')
  return `×${c.uniform.factor.toFixed(5)} (${pctWords(c.uniform.factor)})`
}

/**
 * What a run says of the calibration it applied (result.calibration): which,
 * its factors and their uncertainty (95 %, the largest of the axes'). calipers:
 * one scale, but readings taken on this very part set it instead.
 */
export function appliedCalibration(c, { calipers = false } = {}) {
  const axes = c.apply === 'axes'
  const u = axes ? Math.max(...c.axes.u) : c.uniform.u
  return { id: c.id, name: c.name, date: c.created.slice(0, 10), apply: c.apply, factors: axes ? [...c.axes.factors] : [c.uniform.factor], words: factorWords(c), uPct: Number((100 * u).toFixed(3)), rmsMm: Number((c.rms ?? 0).toFixed(4)), calipers: !axes && calipers }
}

/** The report's preparation step for an applied calibration. */
export function calibrationStep(a) {
  return {
    step: `corrected the scan by the scanner calibration "${a.name}" of ${a.date}: ${a.words}, ±${a.uPct} %`,
    note: a.apply === 'axes' ? "a scale along each axis of the scan's file, read off the printed calibration part" : 'one scale in every direction, read off the printed calibration part',
  }
}
