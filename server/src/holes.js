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

/** While holes go one at a time, how often the log says how far it has got, ms. */
const SAY_MS = 10000

/** How many times the engine's list of holes is gone through, where it holds more than it lists. */
const LIST_ROUNDS = 10
/** Every hole narrower than this share of the narrowest bore's end is filled with the rest of them, in one call. */
const CLEAR_OF_BORES = 0.85

/**
 * The repair stage's hole filling: the holes under `size` mm filled with a
 * curved patch, except the open ends of bores. The engine lists every hole by
 * its number, and those to be filled go in one call: each call takes the whole
 * scan apart again, 16 s on 4.4 million triangles, and one at a time 270 holes
 * would have taken over an hour. An engine without that list has them by size
 * and then one at a time (oneByOne). Returns { holes, filled, bores:
 * [{ centre, radius }] } or null when nothing was filled.
 */
export async function fillScanHoles({ dir, size, tryCall, log = () => {}, now = Date.now }) {
  log(`Holes: finding those under ${size} mm`)
  const listed = (await tryCall('mesh_fill_holes_preview', { size }, { quiet: true }))?.json?.list
  if (Array.isArray(listed)) {
    const t0 = now()
    const rims = listed.filter((r) => r.fill)
    if (!rims.length) return null
    const cloud = await cloudOf(dir, tryCall)
    const ends = cloud ? boreEnds(rims.map((r) => r.centre), cloud) : rims.map(({ centre }) => ({ centre, bore: false }))
    const [bores, fill] = [ends.filter((e) => e.bore), rims.filter((_, i) => !ends[i].bore)]
    const n = rims.length
    log(`Holes: ${n} under ${size} mm in the scan, ${fill.length === n ? 'filling them' : `filling ${fill.length} of them`} in one go`)
    if (!fill.length || (await tryCall('mesh_fill_holes', { holes: fill.map((r) => r.number), patch: 'curved' }))) {
      sayBores(log, bores, n)
      if (fill.length) log(`Holes: ${fill.length} filled in ${((now() - t0) / 1000).toFixed(1)} s`)
      return { holes: n, filled: fill.length, bores: bores.map(({ centre, radius }) => ({ centre, radius })) }
    }
    log('Holes: they could not be filled in one go; one after another instead')
  }
  return oneByOne({ dir, size, tryCall, log, now })
}

const sayBores = (log, bores, holes) => bores.length && log(`Holes: ${bores.length} of ${holes} are the open end of a bore (Ø${bores.map((x) => (2 * x.radius).toFixed(1)).join(', Ø')} mm) — left open`)

/** The scan's points as the engine has them, or null. */
async function cloudOf(dir, tryCall) {
  const file = path.join(dir, 'holes-scan.ply')
  const exported = await tryCall('export_cloud', { format: 'ply', path: file }, { quiet: true })
  if (!exported || !fs.existsSync(file)) return null
  try {
    return readPointCloud(file)
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/** Those narrower than any bore's end in one call, and only what is left one at a time (DESIGN_AUDIT D22). */
async function oneByOne({ dir, size, tryCall, log, now }) {
  const inspect = async () => {
    const h = (await tryCall('mesh_inspect', { holeSize: size }, { quiet: true }))?.json?.holes
    return { holes: h?.holes ?? 0, centres: h?.centres ?? [] }
  }
  let seen = await inspect()
  const { holes } = seen
  if (!holes) return null
  const cloud = seen.centres.length ? await cloudOf(dir, tryCall) : null
  const endsOf = (centres) => (cloud ? boreEnds(centres, cloud) : centres.map((centre) => ({ centre, bore: false })))
  let ends = endsOf(seen.centres)
  // Said before it starts: on a large scan, filling takes minutes.
  log(`Holes: filling ${holes} hole${holes === 1 ? '' : 's'} under ${size} mm in the scan`)
  // The engine lists 40 holes: a bore's end may be among those it does not, and is not filled with the rest unseen.
  const listed = () => !cloud || seen.holes <= seen.centres.length
  const anyBore = () => ends.some((e) => e.bore)
  const all = async () => ((await tryCall('mesh_fill_holes', { size, patch: 'curved' })) ? { holes, filled: holes, bores: [] } : null)
  if (!anyBore() && listed()) return all()
  const t0 = now()
  const look = async () => {
    seen = await inspect()
    ends = endsOf(seen.centres)
  }
  const fillUnder = async (under) => {
    if (under < size && (await tryCall('mesh_fill_holes', { size: under, patch: 'curved' }, { quiet: true }))) await look()
  }
  // Every hole too narrow to be a bore at once; then, with every hole that is left listed, those narrower than the bores.
  await fillUnder(BORE_MIN_MM)
  if (!anyBore() && listed()) return all()
  const narrowest = Math.min(...ends.filter((e) => e.bore).map((e) => 2 * e.radius))
  if (listed() && CLEAR_OF_BORES * narrowest > BORE_MIN_MM) await fillUnder(CLEAR_OF_BORES * narrowest)
  // What is left, one at a time; the engine lists more as those go.
  let filled = holes - seen.holes
  const bores = []
  let said = now()
  for (let round = 0; round < LIST_ROUNDS; round++) {
    let done = 0
    for (const e of ends) {
      if (e.bore) {
        if (!bores.some((x) => Math.hypot(...x.centre.map((v, k) => v - e.centre[k])) < e.radius)) bores.push(e)
      } else if (await tryCall('mesh_fill_holes', { at: e.centre, size, patch: 'curved' }, { quiet: true })) {
        done++
        if (now() - said < SAY_MS) continue
        said = now()
        log(`Holes: ${filled + done} of ${holes} filled, ${Math.max(0, holes - filled - done - bores.length)} left, one after another`)
      }
    }
    filled += done
    if (listed() || !done) break
    await look()
  }
  sayBores(log, bores, holes)
  log(`Holes: ${filled} filled in ${((now() - t0) / 1000).toFixed(1)} s`)
  // What is past the last round stays open: the model reads them as gaps.
  return { holes, filled, bores: bores.map(({ centre, radius }) => ({ centre, radius })) }
}
