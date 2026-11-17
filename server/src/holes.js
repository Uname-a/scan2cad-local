// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Filling the small holes a scanner leaves — but not the open end of a bore.
//
// Where the face a part stood on was never scanned, each through hole's wall
// ends there in a rim of its own, a small hole by size. Filled with a patch
// that carries the surface's bending across it, the vertical wall bends over
// into a dome that rises up the hole and out of its top face: material where
// the hole is. Such a rim is told apart by the scan round it: on a face, the
// surface runs out from the hole's middle sideways (its normals square to
// the way out); at a bore's end it is the bore's wall, every normal pointing
// at the axis. Those are left open — the model reads the bore from its wall —
// and the other holes are filled one by one.

import fs from 'node:fs'
import path from 'node:path'
import { readPointCloud } from './pointcloud.js'

/** How radial the scan round a hole must be (the mean |n · out|) to be a bore's wall. */
export const BORE_RADIAL = 0.6
/** Holes narrower than this across (mm) are filled whatever is round them: a bore that small does not matter. */
export const BORE_MIN_MM = 1.5

/**
 * For each hole's middle, whether the scan round it is a bore's wall:
 * { centre, radius (to the nearest scan point, mm), radial, bore }.
 */
export function boreEnds(centres, { positions: P, normals: N, count }) {
  if (!centres.length || !count) return []
  // A coarse grid over the points near any of the holes only.
  const cell = 2
  const grid = new Map()
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
  const lo = centres.map((c) => c.map((x) => x - 30))
  const hi = centres.map((c) => c.map((x) => x + 30))
  for (let i = 0; i < count; i++) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    if (!lo.some((l, h) => x >= l[0] && y >= l[1] && z >= l[2] && x <= hi[h][0] && y <= hi[h][1] && z <= hi[h][2])) continue
    const k = key(x, y, z)
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  }
  const near = (c, r) => {
    const out = []
    const n = Math.ceil(r / cell)
    const [gx, gy, gz] = c.map((x) => Math.floor(x / cell))
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (let d = -n; d <= n; d++) {
      for (const i of grid.get(`${gx + a},${gy + b},${gz + d}`) ?? []) {
        const dist = Math.hypot(P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2])
        if (dist <= r) out.push([i, dist])
      }
    }
    return out
  }
  return centres.map((c) => {
    // The hole's radius: the nearest scan point (its rim), searched out to 30 mm.
    let r0 = null
    for (const r of [2, 6, 15, 30]) {
      const pts = near(c, r)
      if (pts.length) {
        r0 = Math.min(...pts.map((p) => p[1]))
        break
      }
    }
    if (r0 === null) return { centre: c, radius: null, radial: null, bore: false }
    const ring = near(c, Math.max(1.6 * r0, r0 + 1))
    let s = 0
    for (const [i, d] of ring) {
      if (d < 1e-9) continue
      const u = [(P[3 * i] - c[0]) / d, (P[3 * i + 1] - c[1]) / d, (P[3 * i + 2] - c[2]) / d]
      s += Math.abs(u[0] * N[3 * i] + u[1] * N[3 * i + 1] + u[2] * N[3 * i + 2])
    }
    const radial = ring.length ? s / ring.length : 0
    return { centre: c, radius: Number(r0.toFixed(3)), radial: Number(radial.toFixed(3)), bore: ring.length >= 12 && 2 * r0 >= BORE_MIN_MM && radial >= BORE_RADIAL }
  })
}

/**
 * The repair stage's hole filling: the holes under `size` mm filled with a
 * curved patch, except the open ends of bores. Returns { holes, filled,
 * bores: [{ centre, radius }] } or null when nothing was filled.
 */
export async function fillScanHoles({ dir, size, tryCall, log = () => {} }) {
  const ins = (await tryCall('mesh_inspect', { holeSize: size }, { quiet: true }))?.json
  const holes = ins?.holes?.holes ?? 0
  const centres = ins?.holes?.centres ?? []
  if (!holes) return null
  let ends = []
  if (centres.length) {
    const file = path.join(dir, 'holes-scan.ply')
    const exported = await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
    if (exported && fs.existsSync(file)) {
      try {
        ends = boreEnds(centres, readPointCloud(file))
      } finally {
        fs.rmSync(file, { force: true })
      }
    }
  }
  const bores = ends.filter((e) => e.bore)
  // Said before it starts: on a large scan, filling takes minutes.
  log(`Holes: filling ${holes} hole${holes === 1 ? '' : 's'} under ${size} mm in the scan`)
  if (!bores.length) {
    const r = await tryCall('mesh_fill_holes', { size, patch: 'curved' })
    return r ? { holes, filled: holes, bores: [] } : null
  }
  log(`Holes: ${bores.length} of ${holes} are the open end of a bore (Ø${bores.map((b) => (2 * b.radius).toFixed(1)).join(', Ø')} mm) — left open`)
  let filled = 0
  for (const e of ends) {
    if (e.bore) continue
    if (await tryCall('mesh_fill_holes', { at: e.centre, size, patch: 'curved' }, { quiet: true })) filled++
  }
  // Holes past the listed ones (the engine lists 40) stay open: the model reads them as gaps.
  return { holes, filled, bores: bores.map(({ centre, radius }) => ({ centre, radius })) }
}
