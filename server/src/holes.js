// SPDX-License-Identifier: AGPL-3.0-only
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
// and the other holes are filled.

import fs from 'node:fs'
import path from 'node:path'
import { pointGrid } from './markers.js'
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
  const grid = pointGrid(P, count, 2)
  const near = (c, r) => {
    const { idx, n } = grid.near(c, r)
    const out = new Array(n)
    for (let j = 0; j < n; j++) out[j] = [idx[j], Math.hypot(P[3 * idx[j]] - c[0], P[3 * idx[j] + 1] - c[1], P[3 * idx[j] + 2] - c[2])]
    return out
  }
  return centres.map((c) => {
    // The hole's radius: the nearest scan point (its rim), searched out to 30 mm.
    let r0 = null
    for (const r of [2, 6, 15, 30]) {
      const pts = near(c, r)
      if (pts.length) {
        // A loop, not a spread: a dense scan has more points near a wide hole than a call takes arguments (AUDIT-2026-11-30 V9).
        r0 = Infinity
        for (const p of pts) if (p[1] < r0) r0 = p[1]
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
 * curved patch, except the open ends of bores, in one call. The engine lists
 * every rim with its number, and the fill names those to close: each call is
 * an edit of the whole mesh, seconds on a large one, so one a hole took nine
 * minutes on a scan of hundreds (DESIGN_AUDIT D22) and over forty on one of
 * 4.4 million triangles (GPU.md GP25). Returns { holes, filled, bores:
 * [{ centre, radius }] } or null when nothing was filled.
 */
export async function fillScanHoles({ dir, size, tryCall, log = () => {} }) {
  const t0 = Date.now()
  log(`Holes: looking for those under ${size} mm in the scan`)
  const list = (await tryCall('mesh_fill_holes_preview', { size }, { quiet: true }))?.json?.list
  const under = Array.isArray(list) ? list.filter((r) => r.fill) : []
  const holes = under.length
  if (!holes) return null
  // Said before it starts: on a large scan, filling takes a while.
  log(`Holes: filling ${holes} hole${holes === 1 ? '' : 's'} under ${size} mm in the scan`)
  // Those wide enough to be a bore's end, looked at against the scan round them.
  const wide = under.filter((r) => r.across >= BORE_MIN_MM)
  let bores = []
  if (wide.length) {
    const file = path.join(dir, 'holes-scan.ply')
    const exported = await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
    if (exported && fs.existsSync(file)) {
      try {
        const ends = boreEnds(wide.map((r) => r.centre), readPointCloud(file))
        bores = ends.map((e, i) => ({ ...e, number: wide[i].number })).filter((e) => e.bore)
      } finally {
        fs.rmSync(file, { force: true })
      }
    }
  }
  const open = new Set(bores.map((b) => b.number))
  const fill = under.filter((r) => !open.has(r.number)).map((r) => r.number)
  let filled = 0
  if (fill.length) {
    // All of them by size, or by their numbers where a bore's end is among them.
    const r = await tryCall('mesh_fill_holes', { size, patch: 'curved', ...(bores.length ? { holes: fill } : {}) })
    if (!r && !bores.length) return null
    if (r) filled = r.json?.report?.filled ?? fill.length
  }
  if (bores.length) log(`Holes: ${bores.length} of ${holes} are the open end of a bore (Ø${bores.map((x) => (2 * x.radius).toFixed(1)).join(', Ø')} mm) — left open`)
  const shut = fill.length - filled
  log(`Holes: ${filled} filled in ${((Date.now() - t0) / 1000).toFixed(1)} s${shut ? `; ${shut} could not be closed, the rim crossing itself` : ''}`)
  return { holes, filled, bores: bores.map(({ centre, radius }) => ({ centre, radius })) }
}
