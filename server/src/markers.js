// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

import fs from 'node:fs'
import path from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { readPointCloud } from './pointcloud.js'

/** Marker diameters, mm: 6 (Revopoint's own) and 3 (aftermarket, for small parts). */
export const MARKER_DIAMETERS = [3, 6]
/** How far a dot stands proud, mm: below this it is noise, above it a feature. */
export const DOT_HEIGHT = { min: 0.03, max: 0.35 }

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Least squares z = a x² + b xy + c y² + d x + e y + f; null when it cannot be solved. */
function fitQuadric(xs, ys, zs) {
  const n = xs.length
  const A = Array.from({ length: 6 }, () => new Float64Array(7))
  for (let i = 0; i < n; i++) {
    const x = xs[i]
    const y = ys[i]
    const row = [x * x, x * y, y * y, x, y, 1]
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) A[r][c] += row[r] * row[c]
      A[r][6] += row[r] * zs[i]
    }
  }
  // Gaussian elimination with partial pivoting.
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
  const q = A.map((row, i) => row[6] / row[i])
  return (x, y) => q[0] * x * x + q[1] * x * y + q[2] * y * y + q[3] * x + q[4] * y + q[5]
}

const median = (a) => {
  if (!a.length) return NaN
  const s = Float64Array.from(a).sort()
  return s[s.length >> 1]
}

/**
 * The marker dots on a point set: positions and normals as flat Float32Arrays
 * (x, y, z per point). Returns [{ center, normal, diameter, height,
 * measuredDiameter, score }], the strongest first, none closer than a dot
 * apart.
 */
export function findMarkerDots(positions, normals, count, { diameters = MARKER_DIAMETERS, cell = 1 } = {}) {
  const P = (i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]
  const N = (i) => (normals ? [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]] : null)
  // Neighbours from a 2 mm grid under numeric keys; candidate centres one a
  // millimetre (cell), each searched once at the largest radius needed.
  const G = 2
  const hash = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0
  const grid = new Map()
  const seeds = new Map()
  for (let i = 0; i < count; i++) {
    const x = positions[3 * i]
    const y = positions[3 * i + 1]
    const z = positions[3 * i + 2]
    const k = hash(Math.floor(x / G), Math.floor(y / G), Math.floor(z / G))
    let l = grid.get(k)
    if (!l) grid.set(k, (l = []))
    l.push(i)
    const sk = hash(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))
    if (!seeds.has(sk)) seeds.set(sk, i)
  }
  const near = (c, r) => {
    const out = []
    const reach = Math.ceil(r / G)
    const [cx, cy, cz] = [Math.floor(c[0] / G), Math.floor(c[1] / G), Math.floor(c[2] / G)]
    for (let a = -reach; a <= reach; a++)
      for (let b = -reach; b <= reach; b++)
        for (let d = -reach; d <= reach; d++) {
          const l = grid.get(hash(cx + a, cy + b, cz + d))
          if (!l) continue
          for (const i of l) {
            const dx = positions[3 * i] - c[0]
            const dy = positions[3 * i + 1] - c[1]
            const dz = positions[3 * i + 2] - c[2]
            if (dx * dx + dy * dy + dz * dz <= r * r) out.push(i)
          }
        }
    return out
  }

  const found = []
  const reachAll = Math.max(...diameters) / 2 + 2.7
  for (const ci of seeds.values()) {
    const c = P(ci)
    const all = near(c, reachAll)
    for (const d of diameters) {
      const rDot = d / 2
      const rCore = 0.75 * rDot
      const ringIn = rDot + 0.5
      const ringOut = rDot + 2.2
      const lim = (ringOut + 0.5) ** 2
      const pts = all.filter((i) => (positions[3 * i] - c[0]) ** 2 + (positions[3 * i + 1] - c[1]) ** 2 + (positions[3 * i + 2] - c[2]) ** 2 <= lim)
      if (pts.length < 40) continue
      // The local frame: the mean normal of the ring, or the centre's.
      let n = [0, 0, 0]
      for (const i of pts) {
        const v = N(i)
        if (v) n = [n[0] + v[0], n[1] + v[1], n[2] + v[2]]
      }
      n = Math.hypot(...n) > 0 ? norm(n) : N(ci) ?? [0, 0, 1]
      const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]))
      const v = cross(n, u)
      const rx = []
      const ry = []
      const rz = []
      const sectors = new Set()
      const inner = []
      for (const i of pts) {
        const p = P(i)
        const w = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
        const x = dot3(w, u)
        const y = dot3(w, v)
        const z = dot3(w, n)
        const r = Math.hypot(x, y)
        const pn = N(i)
        // Another face of the part (a wall round the corner): not this surface.
        if (pn && dot3(pn, n) < 0.5) continue
        if (r >= ringIn && r <= ringOut) {
          rx.push(x)
          ry.push(y)
          rz.push(z)
          sectors.add(Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 12) % 12)
        } else if (r < rDot + 0.25) inner.push([x, y, z, r])
      }
      // A ring broken by an edge or a hole: not judged.
      if (rx.length < 30 || sectors.size < 12) continue
      const q = fitQuadric(rx, ry, rz)
      if (!q) continue
      let ss = 0
      for (let k = 0; k < rx.length; k++) ss += (rz[k] - q(rx[k], ry[k])) ** 2
      const sigma = Math.sqrt(ss / rx.length)
      const density = rx.length / (Math.PI * (ringOut * ringOut - ringIn * ringIn))
      const core = inner.filter((p) => p[3] < rCore).map((p) => p[2] - q(p[0], p[1]))
      if (core.length < Math.max(8, 0.5 * density * Math.PI * rCore * rCore)) continue
      const H = median(core)
      if (!(H >= DOT_HEIGHT.min && H <= DOT_HEIGHT.max)) continue
      if (H < 4 * sigma) continue
      const spread = median(core.map((h) => Math.abs(h - H)))
      if (spread > 0.3 * H) continue
      // Its size: the raised area, from the points standing over half its height.
      const raised = inner.filter((p) => p[2] - q(p[0], p[1]) > H / 2)
      const measured = 2 * Math.sqrt(raised.length / density / Math.PI)
      if (Math.abs(measured - d) > 0.35 * d) continue
      // The centre: the middle of the raised points, back in the scan's frame.
      const mx = raised.reduce((s, p) => s + p[0], 0) / raised.length
      const my = raised.reduce((s, p) => s + p[1], 0) / raised.length
      const center = [c[0] + mx * u[0] + my * v[0], c[1] + mx * u[1] + my * v[1], c[2] + mx * u[2] + my * v[2]]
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
  return kept.map((k) => ({ ...k, center: k.center.map((x) => Math.round(x * 1000) / 1000), normal: k.normal.map((x) => Math.round(x * 10000) / 10000) }))
}

/**
 * Find the dots on the open scan and take them off it: each cut out (a sphere
 * a little wider than the dot, only the points facing its way) and the hole
 * filled by continuing the surface round it. Edits Banana Scan's copy of the
 * scan, as the other repairs do. Returns { found, removed }.
 */
export async function removeMarkerDots({ dir, call, tryCall, log = () => {} }) {
  const file = path.join(dir, 'markers-scan.ply')
  const exported = await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
  if (!exported || !fs.existsSync(file)) return { found: [], removed: [] }
  log('Marker dots: looking over the scan')
  let found
  try {
    found = await findMarkerDotsApart(file)
  } finally {
    fs.rmSync(file, { force: true })
  }
  if (!found.length) return { found, removed: [] }
  log(`Marker dots: ${found.length} found (${MARKER_DIAMETERS.map((d) => `${found.filter((f) => f.diameter === d).length} × ${d} mm`).join(', ')})`)
  const removed = []
  for (const f of found) {
    const r = f.diameter / 2
    const cut = await tryCall('mesh_delete_marked', { region: { sphere: { center: f.center, radius: r + 0.6 }, facing: f.normal, angleDeg: 40 } }, { quiet: true })
    if (!cut) continue
    const fill = await tryCall('mesh_fill_holes', { at: f.center, size: f.diameter + 4, patch: 'curved' }, { quiet: true })
    removed.push({ ...f, filled: Boolean(fill) })
  }
  return { found, removed }
}

/**
 * findMarkerDots on a point file, in a worker thread: seconds of arithmetic
 * on a large scan (4.6 s on a 144,000-point bracket), which on the service's
 * own thread would hold every request to the window back meanwhile.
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
    parentPort.postMessage({ found: findMarkerDots(cloud.positions, cloud.normals, cloud.count) })
  } catch (err) {
    parentPort.postMessage({ error: err.message })
  }
}
