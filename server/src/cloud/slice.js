// SPDX-License-Identifier: AGPL-3.0-only
// A thin slab of the cleaned points at a plane, laid flat (CLEANUP.md K87):
// doubled layers, the gap between two scans and a wall's thickness, seen from
// the side. Read off every point, not off the view's sample: a slab half a
// millimetre thick holds a hundredth of them.

import { resultFile } from './clean.js'
import { readCloud } from './store.js'
import { flatAxes } from '../../public/clean/slicemath.js'

/** As many points as the box draws: past this the slab is an even sample. */
const MOST = 150_000

/**
 * The points within thick / 2 of the plane: { count, u, v (the flat's axes), flat (u, v each, mm from the plane's
 * point), scan (a byte each), thick }.
 */
export function sliceOf(jobDir, { point, normal, thick }) {
  const c = readCloud(resultFile(jobDir), { only: ['positions', 'scan'] })
  const { n, u, v } = flatAxes(normal)
  const half = thick / 2
  const P = c.positions
  const flat = new Float32Array(2 * Math.min(MOST, c.count))
  const scan = new Uint8Array(Math.min(MOST, c.count))
  let count = 0
  for (let i = 0; i < c.count; i++) {
    const x = P[3 * i] - point[0]
    const y = P[3 * i + 1] - point[1]
    const z = P[3 * i + 2] - point[2]
    if (Math.abs(x * n[0] + y * n[1] + z * n[2]) > half) continue
    // The points lie shuffled: the first so many are an even sample of the slab.
    if (count < MOST) {
      flat[2 * count] = x * u[0] + y * u[1] + z * u[2]
      flat[2 * count + 1] = x * v[0] + y * v[1] + z * v[2]
      scan[count] = c.scan?.[i] ?? 0
    }
    count++
  }
  const kept = Math.min(count, MOST)
  return { count, u, v, thick, flat: flat.slice(0, 2 * kept), scan: scan.slice(0, kept) }
}
