// SPDX-License-Identifier: AGPL-3.0-only
// Marker dots: the retroreflective dots stuck on a part so the scanner can
// track it — 6 mm, Revopoint's own (MetroY and the rest), and 3 mm, the
// aftermarket size for small parts. Where Revo Scan kept them they stand as small
// flat discs a few hundredths to a few tenths of a millimetre proud of the
// surface — real geometry to every fit, though not the part's. They are found
// here on the scan's points, then cut out and the hole filled by continuing
// the surface round them (removeMarkerDots), and the report lists them as
// omitted.
//
// A dot is a disc of the right size, flat, standing 0.03–0.35 mm proud of a
// surface that runs on round it on every side — measured against a quadric
// fitted to a ring just outside the disc, so plane, cylinder and sphere
// faces alike. Near an edge the ring is broken, and the dot is left alone:
// the detector leaves a dot rather than take a feature.
//
// A bump is not a dot. A cast or scanned surface has bumps of that height and
// size everywhere (O3: 21 on three Artec scans with no dot on them, each a
// patch of the part cut out). What a sticker has and a bump has not: a flat
// top out to a sharp rim at the sticker's own diameter, and a flat surround
// past it, on every side. So every candidate's height profile is fitted with
// that shape — a top, a rim of some width, the surface — and taken only with
// the rim where a 3 or 6 mm sticker's is and narrow. And dots come in
// numbers: one stuck on alone tracks nothing, so a size with fewer than
// MIN_DOTS on the scan is taken as no dots at all.

import fs from 'node:fs'
import path from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { readPointCloud } from './pointcloud.js'

/** Marker diameters, mm: 6 (Revopoint's own) and 3 (aftermarket, for small parts). */
export const MARKER_DIAMETERS = [3, 6]
/** How far a dot stands proud, mm: below this it is noise, above it a feature. */
export const DOT_HEIGHT = { min: 0.03, max: 0.35 }
/** Fewer dots of a size than this on a scan, and none of that size is taken. */
export const MIN_DOTS = 3
/** The cut round a dot: a sphere this much wider than it, the points facing within CUT_DEG of it. */
const CUT_MARGIN = 0.6
const CUT_DEG = 40

const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Normal equations for z = a x² + b xy + c y² + d x + e y + f, added to point by point. */
class QuadricFit {
  constructor() {
    this.A = new Float64Array(42)
    this.row = Float64Array.of(0, 0, 0, 0, 0, 1)
    this.n = 0
  }
  add(x, y, z) {
    const row = this.row
    row[0] = x * x
    row[1] = x * y
    row[2] = y * y
    row[3] = x
    row[4] = y
    const A = this.A
    for (let r = 0; r < 6; r++) {
      const o = 7 * r
      const a = row[r]
      for (let c = r; c < 6; c++) A[o + c] += a * row[c]
      A[o + 6] += a * z
    }
    this.n++
  }
  /** The six coefficients, or null when they cannot be solved for. */
  solve() {
    // The upper triangle was summed; the matrix is symmetric.
    const A = Array.from({ length: 6 }, (_, r) => Float64Array.from(this.A.subarray(7 * r, 7 * r + 7)))
    for (let r = 1; r < 6; r++) for (let c = 0; c < r; c++) A[r][c] = A[c][r]
    for (let c = 0; c < 6; c++) {
      let p = c
      for (let r = c + 1; r < 6; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
      if (Math.abs(A[p][c]) < 1e-12) return null
      ;[A[c], A[p]] = [A[p], A[c]]
      for (let r = 0; r < 6; r++) {
        if (r === c) continue
        const f = A[r][c] / A[c][c]
        for (let k = c; k < 7; k++) A[r][k] -= f * A[c][k]
      }
    }
    return A.map((row, i) => row[6] / row[i])
  }
}
const quadricAt = (q, x, y) => q[0] * x * x + q[1] * x * y + q[2] * y * y + q[3] * x + q[4] * y + q[5]

const median = (a, n = a.length) => {
  if (!n) return NaN
  const s = Float64Array.from(a.subarray ? a.subarray(0, n) : a).sort()
  return s[n >> 1]
}

/**
 * A cell's own number, one to a cell (a hash shared by two cells loses one
 * of them): 17 bits an axis, ±65,536 cells each way, exact in a double.
 */
const cellKey = (x, y, z) => (((x & 0x1ffff) * 131072 + (y & 0x1ffff)) * 131072 + (z & 0x1ffff))

/**
 * The points of a cloud by cell, for the points near a place: buckets in one
 * array (CSR) under the cell's own number, so a search allocates nothing.
 */
export function pointGrid(positions, count, G) {
  const bucketOf = new Map()
  const which = new Int32Array(count)
  const sizes = []
  for (let i = 0; i < count; i++) {
    const k = cellKey(Math.floor(positions[3 * i] / G), Math.floor(positions[3 * i + 1] / G), Math.floor(positions[3 * i + 2] / G))
    let b = bucketOf.get(k)
    if (b === undefined) {
      b = sizes.length
      bucketOf.set(k, b)
      sizes.push(0)
    }
    which[i] = b
    sizes[b]++
  }
  const start = new Int32Array(sizes.length + 1)
  for (let b = 0; b < sizes.length; b++) start[b + 1] = start[b] + sizes[b]
  const fill = start.slice(0, sizes.length)
  const items = new Int32Array(count)
  for (let i = 0; i < count; i++) items[fill[which[i]]++] = i
  let out = new Int32Array(4096)
  /** The points within r of c: their indices in a buffer reused by the next call, and how many. */
  const near = (c, r) => {
    let n = 0
    const reach = Math.ceil(r / G)
    const cx = Math.floor(c[0] / G)
    const cy = Math.floor(c[1] / G)
    const cz = Math.floor(c[2] / G)
    const r2 = r * r
    for (let a = -reach; a <= reach; a++)
      for (let b = -reach; b <= reach; b++)
        for (let d = -reach; d <= reach; d++) {
          const bk = bucketOf.get(cellKey(cx + a, cy + b, cz + d))
          if (bk === undefined) continue
          for (let j = start[bk]; j < start[bk + 1]; j++) {
            const i = items[j]
            const dx = positions[3 * i] - c[0]
            const dy = positions[3 * i + 1] - c[1]
            const dz = positions[3 * i + 2] - c[2]
            if (dx * dx + dy * dy + dz * dz > r2) continue
            if (n === out.length) {
              const grown = new Int32Array(2 * n)
              grown.set(out)
              out = grown
            }
            out[n++] = i
          }
        }
    return { idx: out, n }
  }
  return { near }
}

/** A frame round normal n: [u, v, n]. */
function frameOf(n) {
  const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]))
  return [u, cross(n, u), n]
}

/**
 * A candidate's height profile, in its own frame: every point near it that
 * faces its way, its height over the surface fitted to the ring round it.
 * Then the shape a sticker makes fitted to it — flat to the top, down a rim
 * of width w at radius m, flat beyond — and the top and the surround read on
 * every side. Null when there is not the surface round it to judge it by.
 */
function profileOf(near, positions, normals, center, normal, d) {
  const R = d / 2
  const ringIn = R + 0.5
  const ringOut = R + 2.2
  const reach = R + 1.5
  const [u, v, n] = frameOf(normal)
  const { idx, n: count } = near(center, ringOut + 0.3)
  const X = new Float64Array(count)
  const Y = new Float64Array(count)
  const Z = new Float64Array(count)
  let m = 0
  const fit = new QuadricFit()
  for (let j = 0; j < count; j++) {
    const i = idx[j]
    if (normals && normals[3 * i] * n[0] + normals[3 * i + 1] * n[1] + normals[3 * i + 2] * n[2] < 0.5) continue
    const wx = positions[3 * i] - center[0]
    const wy = positions[3 * i + 1] - center[1]
    const wz = positions[3 * i + 2] - center[2]
    const x = wx * u[0] + wy * u[1] + wz * u[2]
    const y = wx * v[0] + wy * v[1] + wz * v[2]
    const z = wx * n[0] + wy * n[1] + wz * n[2]
    X[m] = x
    Y[m] = y
    Z[m] = z
    m++
    const r = Math.hypot(x, y)
    if (r >= ringIn && r <= ringOut) fit.add(x, y, z)
  }
  if (fit.n < 30) return null
  const q = fit.solve()
  if (!q) return null
  let ss = 0
  for (let k = 0; k < m; k++) {
    const r = Math.hypot(X[k], Y[k])
    if (r >= ringIn && r <= ringOut) ss += (Z[k] - quadricAt(q, X[k], Y[k])) ** 2
  }
  const sigma = Math.sqrt(ss / fit.n)
  // Heights by radius, in bins of BIN mm out to reach.
  const BIN = 0.05
  const bins = Math.ceil(reach / BIN)
  const bn = new Float64Array(bins)
  const bh = new Float64Array(bins)
  const bh2 = new Float64Array(bins)
  const H = new Float64Array(m)
  const Rr = new Float64Array(m)
  for (let k = 0; k < m; k++) {
    const r = Math.hypot(X[k], Y[k])
    const h = Z[k] - quadricAt(q, X[k], Y[k])
    H[k] = h
    Rr[k] = r
    if (r >= reach) continue
    const b = Math.floor(r / BIN)
    bn[b]++
    bh[b] += h
    bh2[b] += h * h
  }
  // The top-rim-surface shape, f = 1 to m − w/2, 0 from m + w/2, a straight
  // rim between; its height the least-squares one, and the m and w that
  // leave the least.
  let best = null
  let total = 0
  for (let b = 0; b < bins; b++) total += bh2[b]
  for (let mm = 0.5 * R; mm <= 1.5 * R + 1e-9; mm += BIN) {
    for (let w = 0; w <= 1.6 * R + 1e-9; w += BIN) {
      let sf2n = 0
      let sfh = 0
      for (let b = 0; b < bins; b++) {
        if (!bn[b]) continue
        const r = (b + 0.5) * BIN
        const f = r <= mm - w / 2 ? 1 : r >= mm + w / 2 ? 0 : (mm + w / 2 - r) / w
        if (!f) continue
        sf2n += f * f * bn[b]
        sfh += f * bh[b]
      }
      if (sf2n <= 0 || sfh <= 0) continue
      const sse = total - (sfh * sfh) / sf2n
      if (!best || sse < best.sse) best = { sse, edge: mm, rim: w, height: sfh / sf2n }
    }
  }
  if (!best) return null
  let inReach = 0
  for (let b = 0; b < bins; b++) inReach += bn[b]
  // The top and the surround, on every side: 8 sectors each.
  const topTo = Math.max(0.5 * R, best.edge - best.rim / 2 - 0.1)
  const outFrom = best.edge + best.rim / 2 + 0.15
  const outTo = outFrom + 0.85
  const top = { n: new Float64Array(8), h: new Float64Array(8) }
  const out = { n: new Float64Array(8), h: new Float64Array(8) }
  for (let k = 0; k < m; k++) {
    const s = Math.floor(((Math.atan2(Y[k], X[k]) + Math.PI) / (2 * Math.PI)) * 8) % 8
    const into = Rr[k] <= topTo ? top : Rr[k] >= outFrom && Rr[k] <= outTo ? out : null
    if (!into) continue
    into.n[s]++
    into.h[s] += H[k]
  }
  const means = (z) => Array.from(z.h, (h, s) => (z.n[s] ? h / z.n[s] : NaN))
  return {
    sigma,
    height: best.height,
    edge: best.edge,
    rim: best.rim,
    rms: Math.sqrt(Math.max(0, best.sse) / Math.max(1, inReach)),
    top: means(top),
    surround: means(out),
  }
}

/**
 * Whether a profile is a sticker's of diameter d — and if not, why not, in
 * words: the reason the report and the tests read.
 */
function judgeProfile(p, d) {
  if (!p) return 'no surface round it to judge it by'
  const H = p.height
  if (!(H >= DOT_HEIGHT.min && H <= DOT_HEIGHT.max)) return `stands ${H.toFixed(3)} mm proud, not a sticker's height`
  if (Math.abs(2 * p.edge - d) > 0.12 * d + 0.25) return `its rim is ${(2 * p.edge).toFixed(2)} mm across, not ${d} mm`
  if (p.rim > 0.2 * d + 0.2) return `its rim is ${p.rim.toFixed(2)} mm wide, a slope and not an edge`
  if (p.rms > Math.max(1.5 * p.sigma, 0.25 * H)) return `not flat-topped: ${p.rms.toFixed(3)} mm off a disc's shape`
  if (p.top.some((h) => !(h >= 0.6 * H))) return 'not raised all round'
  if (p.surround.some((h) => !(Math.abs(h) <= 0.35 * H))) return 'the surface round it is not flat on every side'
  return null
}

/**
 * The marker dots on a point set, and what was looked at: positions and
 * normals as flat Float32Arrays (x, y, z per point). Returns { dots,
 * candidates, verdict }: dots [{ center, normal, diameter, height,
 * measuredDiameter, rim, score }], the strongest first, none closer than a
 * dot apart; candidates every place that stood out, each with why (null for
 * a dot); verdict in words.
 */
export function searchMarkerDots(positions, normals, count, { diameters = MARKER_DIAMETERS, cell = 1, minDots = MIN_DOTS } = {}) {
  // Neighbours from a 3 mm grid; candidate centres one a millimetre (cell),
  // each searched once at the largest radius needed.
  const grid = pointGrid(positions, count, 3)
  const seeds = new Map()
  for (let i = 0; i < count; i++) {
    const sk = cellKey(Math.floor(positions[3 * i] / cell), Math.floor(positions[3 * i + 1] / cell), Math.floor(positions[3 * i + 2] / cell))
    if (!seeds.has(sk)) seeds.set(sk, i)
  }
  const reachAll = Math.max(...diameters) / 2 + 2.7
  // A dense scan has thousands of points round a seed; this many judge one,
  // the profile afterwards reading them all.
  const MAX_NEAR = 1500
  const D2 = new Float64Array(MAX_NEAR + 1)
  const LX = new Float64Array(MAX_NEAR + 1)
  const LY = new Float64Array(MAX_NEAR + 1)
  const LZ = new Float64Array(MAX_NEAR + 1)
  const LR = new Float64Array(MAX_NEAR + 1)
  const core = new Float64Array(MAX_NEAR + 1)
  const sums = diameters.map(() => new Float64Array(4))
  const lims = diameters.map((d) => (d / 2 + 2.7) ** 2)

  const found = []
  for (const ci of seeds.values()) {
    const cx = positions[3 * ci]
    const cy = positions[3 * ci + 1]
    const cz = positions[3 * ci + 2]
    const { idx, n: nAll } = grid.near([cx, cy, cz], reachAll)
    const stride = Math.max(1, Math.ceil(nAll / MAX_NEAR))
    const share = 1 / stride
    // One pass for the points' distances and, for each size, the mean normal round it.
    for (const s of sums) s.fill(0)
    let nb = 0
    for (let j = 0; j < nAll; j += stride) {
      const i = idx[j]
      const dx = positions[3 * i] - cx
      const dy = positions[3 * i + 1] - cy
      const dz = positions[3 * i + 2] - cz
      const d2 = dx * dx + dy * dy + dz * dz
      idx[nb] = i
      D2[nb++] = d2
      for (let k = 0; k < sums.length; k++) {
        if (d2 > lims[k]) continue
        const s = sums[k]
        s[3]++
        if (normals) {
          s[0] += normals[3 * i]
          s[1] += normals[3 * i + 1]
          s[2] += normals[3 * i + 2]
        }
      }
    }
    for (let k = 0; k < diameters.length; k++) {
      const d = diameters[k]
      const s = sums[k]
      if (s[3] * stride < 40) continue
      const rDot = d / 2
      const rCore = 0.75 * rDot
      const ringIn = rDot + 0.5
      const ringOut = rDot + 2.2
      const ringIn2 = ringIn * ringIn
      const ringOut2 = ringOut * ringOut
      const inner2 = (rDot + 0.25) ** 2
      const lim = lims[k]
      // The local frame: the mean normal round it, or the centre's.
      const sn = Math.sqrt(s[0] * s[0] + s[1] * s[1] + s[2] * s[2])
      const nrm = sn > 0 ? [s[0] / sn, s[1] / sn, s[2] / sn] : normals ? norm([normals[3 * ci], normals[3 * ci + 1], normals[3 * ci + 2]]) : [0, 0, 1]
      const [u, v, n] = frameOf(nrm)
      const fit = new QuadricFit()
      let sectors = 0
      let m = 0
      let inner = 0
      for (let j = 0; j < nb; j++) {
        if (D2[j] > lim) continue
        const i = idx[j]
        // Another face of the part (a wall round the corner): not this surface.
        if (normals && normals[3 * i] * n[0] + normals[3 * i + 1] * n[1] + normals[3 * i + 2] * n[2] < 0.5) continue
        const wx = positions[3 * i] - cx
        const wy = positions[3 * i + 1] - cy
        const wz = positions[3 * i + 2] - cz
        const x = wx * u[0] + wy * u[1] + wz * u[2]
        const y = wx * v[0] + wy * v[1] + wz * v[2]
        const z = wx * n[0] + wy * n[1] + wz * n[2]
        const r2 = x * x + y * y
        if (r2 >= ringIn2 && r2 <= ringOut2) {
          fit.add(x, y, z)
          // Which twelfth of the ring, without a trigonometric call.
          const t = Math.abs(y) / (Math.abs(x) + Math.abs(y))
          const q3 = t < 0.366 ? 0 : t < 0.634 ? 1 : 2
          const quad = x >= 0 ? (y >= 0 ? 0 : 3) : y >= 0 ? 1 : 2
          sectors |= 1 << (3 * quad + (quad % 2 ? 2 - q3 : q3))
          LX[m] = x
          LY[m] = y
          LZ[m] = z
          LR[m] = -1
          m++
        } else if (r2 < inner2) {
          LX[m] = x
          LY[m] = y
          LZ[m] = z
          LR[m] = Math.sqrt(r2)
          m++
          inner++
        }
      }
      // A ring broken by an edge or a hole: not judged.
      if (fit.n < 30 * share || sectors !== 0xfff) continue
      const q = fit.solve()
      if (!q) continue
      // The ring's scatter about the surface fitted to it.
      let ss = 0
      for (let j = 0; j < m; j++) if (LR[j] < 0) ss += (LZ[j] - quadricAt(q, LX[j], LY[j])) ** 2
      const sigma = Math.sqrt(ss / fit.n)
      const density = fit.n / (Math.PI * (ringOut2 - ringIn2))
      let nc = 0
      for (let j = 0; j < m; j++) if (LR[j] >= 0 && LR[j] < rCore) core[nc++] = LZ[j] - quadricAt(q, LX[j], LY[j])
      if (!inner || nc < Math.max(8 * share, 0.5 * density * Math.PI * rCore * rCore)) continue
      const H = median(core, nc)
      if (!(H >= DOT_HEIGHT.min && H <= DOT_HEIGHT.max)) continue
      if (H < 4 * sigma) continue
      for (let j = 0; j < nc; j++) core[j] = Math.abs(core[j] - H)
      if (median(core, nc) > 0.3 * H) continue
      // Its size: the raised area, from the points standing over half its height.
      let raised = 0
      let mx = 0
      let my = 0
      for (let j = 0; j < m; j++) {
        if (LR[j] < 0 || LZ[j] - quadricAt(q, LX[j], LY[j]) <= H / 2) continue
        raised++
        mx += LX[j]
        my += LY[j]
      }
      const measured = 2 * Math.sqrt(raised / density / Math.PI)
      if (Math.abs(measured - d) > 0.35 * d) continue
      // The centre: the middle of the raised points, back in the scan's frame.
      mx /= raised
      my /= raised
      const center = [cx + mx * u[0] + my * v[0], cy + mx * u[1] + my * v[1], cz + mx * u[2] + my * v[2]]
      found.push({ center, normal: n, diameter: d, height: Math.round(H * 1000) / 1000, measuredDiameter: Math.round(measured * 100) / 100, score: H / Math.max(sigma, 0.002) })
    }
  }
  // The strongest of each cluster: none within a dot of a stronger one.
  found.sort((a, b) => b.score - a.score)
  const kept = []
  for (const f of found) {
    if (kept.some((k) => Math.hypot(k.center[0] - f.center[0], k.center[1] - f.center[1], k.center[2] - f.center[2]) < 0.8 * Math.max(k.diameter, f.diameter))) continue
    kept.push(f)
  }
  // Each read again on all its points: a sticker's shape, or why not.
  const candidates = kept.map((k) => {
    const p = profileOf(grid.near, positions, normals, k.center, k.normal, k.diameter)
    const why = judgeProfile(p, k.diameter)
    return {
      ...k,
      center: k.center.map((x) => Math.round(x * 1000) / 1000),
      normal: k.normal.map((x) => Math.round(x * 10000) / 10000),
      ...(p ? { height: Math.round(p.height * 1000) / 1000, measuredDiameter: Math.round(2 * p.edge * 100) / 100, rim: Math.round(p.rim * 100) / 100 } : {}),
      why,
    }
  })
  // Dots come in numbers: a size with fewer than minDots is none.
  const dots = []
  const words = []
  for (const d of diameters) {
    const of = candidates.filter((k) => k.diameter === d && k.why === null)
    if (of.length >= minDots) dots.push(...of)
    else if (of.length) {
      for (const k of of) k.why = `${of.length === 1 ? 'a lone' : `only ${of.length}`} ${d} mm dot${of.length === 1 ? '' : 's'} on the scan, where stickers come in numbers`
      words.push(`${of.length} lone ${d} mm`)
    }
  }
  dots.sort((a, b) => b.score - a.score)
  const verdict = dots.length
    ? `${dots.length} marker dot${dots.length === 1 ? '' : 's'}`
    : `no marker dots${candidates.length ? ` (${candidates.length} bump${candidates.length === 1 ? '' : 's'} looked at, none a sticker${words.length ? `; ${words.join(', ')} left alone` : ''})` : ''}`
  return { dots: dots.map(({ why, ...k }) => k), candidates, verdict }
}

/** The marker dots on a point set: searchMarkerDots' dots. */
export function findMarkerDots(positions, normals, count, opts) {
  return searchMarkerDots(positions, normals, count, opts).dots
}

/**
 * The points to cut for each dot, by their number in the cloud: within a
 * sphere CUT_MARGIN wider than it, facing within CUT_DEG of it — the region
 * mesh_delete_marked would take for that sphere, all dots at once.
 */
export function dotVertices(positions, normals, count, dots) {
  const out = []
  if (!dots.length) return new Uint32Array(0)
  const grid = pointGrid(positions, count, 2)
  const cos = Math.cos((CUT_DEG * Math.PI) / 180)
  const seen = new Set()
  for (const f of dots) {
    const { idx, n } = grid.near(f.center, f.diameter / 2 + CUT_MARGIN)
    for (let j = 0; j < n; j++) {
      const i = idx[j]
      if (seen.has(i)) continue
      if (normals && normals[3 * i] * f.normal[0] + normals[3 * i + 1] * f.normal[1] + normals[3 * i + 2] * f.normal[2] < cos) continue
      seen.add(i)
      out.push(i)
    }
  }
  return Uint32Array.from(out).sort()
}

/** The rim a dot's cut left, of those the engine lists: the one nearest its middle, inside the sphere cut and no wider than that leaves; its number, or null. */
function rimOfCut(f, list) {
  let best = null
  let from = f.diameter / 2 + CUT_MARGIN
  for (const r of list) {
    if (!(r.across < f.diameter + 4)) continue
    const d = Math.hypot(r.centre[0] - f.center[0], r.centre[1] - f.center[1], r.centre[2] - f.center[2])
    if (d > from) continue
    from = d
    best = r.number
  }
  return best
}

/**
 * Find the dots on the open scan and take them off it: each cut out (a sphere
 * a little wider than the dot, only the points facing its way) and the hole
 * filled by continuing the surface round it. Edits Banana Scan's copy of the
 * scan, as the other repairs do. Returns { found, removed, verdict }.
 *
 * Every edit is a pass over the whole mesh in the engine (a new copy built
 * and loaded), some ten seconds on six million triangles: so all the dots go
 * in one cut, by their vertices, and their holes in one fill: by size when
 * the scan has no hole of that size already, which that would close too, else
 * by the numbers the engine lists its rims under. When the mesh is not the
 * one exported (an edit before this one numbers its vertices anew), a cut a dot.
 */
export async function removeMarkerDots({ dir, call, tryCall, log = () => {} }) {
  const file = path.join(dir, 'markers-scan.ply')
  const exported = await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
  if (!exported || !fs.existsSync(file)) return { found: [], removed: [] }
  log('Marker dots: looking over the scan')
  let search
  try {
    search = await findMarkerDotsApart(file)
  } finally {
    fs.rmSync(file, { force: true })
  }
  const found = search.dots
  if (!found.length) {
    log(`Marker dots: ${search.verdict}`)
    return { found, removed: [], verdict: search.verdict }
  }
  log(`Marker dots: ${found.length} found (${MARKER_DIAMETERS.map((d) => `${found.filter((f) => f.diameter === d).length} × ${d} mm`).join(', ')})`)
  const t0 = Date.now()
  const fillSize = Math.max(...found.map((f) => f.diameter)) + 4
  const inspect = (await tryCall('mesh_inspect', { holeSize: fillSize }, { quiet: true }))?.json ?? null
  const byNumber = inspect?.working === 'scan' && inspect?.vertices === search.count && search.vertices?.length > 0
  const holesBefore = typeof inspect?.holes?.holes === 'number' ? inspect.holes.holes : null
  // The cut: all at once by number, or a sphere a dot.
  let cut = []
  if (byNumber && (await tryCall('mesh_delete_marked', { region: { vertices: Array.from(search.vertices) } }, { quiet: true }))) cut = found
  else {
    for (const f of found) {
      const r = f.diameter / 2
      const ok = await tryCall('mesh_delete_marked', { region: { sphere: { center: f.center, radius: r + CUT_MARGIN }, facing: f.normal, angleDeg: CUT_DEG } }, { quiet: true })
      if (ok) cut.push(f)
    }
  }
  // The fill: every hole under the size at once when the cuts made them all, else those the cuts left, by number.
  const removed = []
  if (cut.length && holesBefore === 0) {
    const fill = await tryCall('mesh_fill_holes', { size: fillSize, patch: 'curved' }, { quiet: true })
    for (const f of cut) removed.push({ ...f, filled: Boolean(fill) })
  } else if (cut.length) {
    const list = (await tryCall('mesh_fill_holes_preview', { size: fillSize }, { quiet: true }))?.json?.list
    if (Array.isArray(list)) {
      const rims = cut.map((f) => rimOfCut(f, list))
      const holes = [...new Set(rims.filter((n) => n !== null))]
      const fill = holes.length ? await tryCall('mesh_fill_holes', { size: fillSize, patch: 'curved', holes }, { quiet: true }) : null
      cut.forEach((f, i) => removed.push({ ...f, filled: Boolean(fill) && rims[i] !== null }))
    } else for (const f of cut) {
      // No list of the rims: a dot at a time, each the hole nearest it.
      const fill = await tryCall('mesh_fill_holes', { at: f.center, size: f.diameter + 4, patch: 'curved' }, { quiet: true })
      removed.push({ ...f, filled: Boolean(fill) })
    }
  }
  log(`Marker dots: ${removed.length} cut out and filled in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  return { found, removed, verdict: search.verdict }
}

/**
 * searchMarkerDots on a point file, in a worker thread: seconds of arithmetic
 * on a large scan, which on the service's own thread would hold every request
 * to the window back meanwhile. Gives { dots, candidates, verdict, count,
 * vertices }: count the points in the file, vertices the numbers of those
 * to cut (dotVertices).
 */
export function findMarkerDotsApart(file) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { markersFile: file } })
    w.once('message', (m) => (m.error ? reject(new Error(m.error)) : resolve(m.found)))
    w.once('error', reject)
    w.once('exit', (code) => code !== 0 && reject(new Error(`the marker search stopped (exit ${code})`)))
  })
}

// Run as that worker: read the points, find the dots, hand them back.
if (!isMainThread && workerData?.markersFile) {
  try {
    const cloud = readPointCloud(workerData.markersFile)
    const search = searchMarkerDots(cloud.positions, cloud.normals, cloud.count)
    const vertices = dotVertices(cloud.positions, cloud.normals, cloud.count, search.dots)
    parentPort.postMessage({ found: { ...search, count: cloud.count, vertices } })
  } catch (err) {
    parentPort.postMessage({ error: err.message })
  }
}
