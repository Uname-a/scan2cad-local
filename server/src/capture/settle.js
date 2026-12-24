// SPDX-License-Identifier: AGPL-3.0-only
// Frames placed on each other before they are fused (CAPTURE.md Y19, on the
// way of Y63 and Y64), for the depth frames a scanner's program keeps at half
// size: their stored places disagree by tenths of a millimetre, as the program
// betters them while it fuses and does not save the result (Y6).
//
// Every frame is placed on the surface all of them make, together, then that
// surface is made again, a few rounds from coarse cells to finer. Coarse first,
// as the doubled layers of a scan fall in one cell there and pull each other
// in; in fine cells each layer would hold its own frames where they are. Few
// rounds, as more of them bend the whole. Points far off count little, so an
// edge or a stray does not pull a frame. The whole is brought back to the
// stored world by rigid moves (its frames onto their stored places, then its
// surface onto theirs), and nothing is taken unless the frames then
// lie nearer each other than they did.
import { Cells, cellsToCloud } from './fuse.js'
import { placeAgain, sampleOf, surfaceOf } from './mend.js'
import { apply, compose, fitPlace, placeGap } from './track.js'

/** The rounds: each its cells' size, mm. */
export const SETTLE_CELLS = [3, 3, 2]
/** A point this far off the surface counts half (mm). */
const SOFT = 0.3
/** Points of a frame that make the surface, at most; and all frames' together. */
const KEEP = 4000
const KEEP_ALL = 8e6
/** Points of a frame that place it. */
const PLACE = 800
/** Places on the settled surface that bring it onto the stored one. */
const WORLD = 5000
/** A frame with fewer points is left at its stored place. */
const FEWEST = 300
/** A frame moved further than this (mm, over its points) is not believed: it stays where it was. */
export const SETTLE_MOST = 5
/** Taken only when the frames' scatter comes down to this share of what it was, or less. */
const BETTER = 0.98
const YIELD_EVERY = 25
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

const breathe = () => new Promise((resolve) => setImmediate(resolve))
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null)

/** How far frames lie apart: the median scatter along the normal (mm) of the 1 mm cells four frames or more saw, or null. */
function scatterOf(cells) {
  const { count, frames, scatter } = cellsToCloud(cells.sums())
  const s = []
  for (let i = 0; i < count; i++) if (frames[i] >= 4) s.push(scatter[i])
  return median(s)
}

/** A sample of the places in cells that three frames or more saw, x y z each. */
function seenByMost(cells) {
  const { count, positions, frames } = cellsToCloud(cells.sums())
  const out = []
  for (let i = 0; i < count; i++) if (frames[i] >= 3) out.push(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])
  return sampleOf(Float32Array.from(out), WORLD)
}

/** Ten of a frame's points, [x, y, z] in its camera. */
const some = (sample) => Array.from({ length: 10 }, (_, j) => 3 * Math.floor(((j + 0.5) * sample.length) / 30)).map((i) => [sample[i], sample[i + 1], sample[i + 2]])

/**
 * The frames of an open project (addons.js openFrames) placed on each other, where they are depth kept smaller than the
 * camera's picture; every, from, skip and poses as fuseFrames takes them. Returns null for frames that need none of it,
 * else { poses: Map of frame id → place, frames, movedMm (median), beforeMm, afterMm (the frames' scatter), taken }:
 * with taken false the places are the ones the frames came with.
 */
export async function settleFrames(r, { every = 1, from = 0, skip = null, poses = null, signal, onProgress } = {}) {
  const { kind, ids, camera } = r.info
  if (kind !== 'depth' || !camera) return null
  const stop = () => {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' })
  }
  const total = Math.ceil(Math.max(0, ids.length - from) / every)
  const keep = Math.max(PLACE, Math.min(KEEP, Math.floor(KEEP_ALL / Math.max(1, total))))
  const kept = []
  let done = 0
  for (const f of r.frames({ from, every })) {
    stop()
    if (f.width >= camera.width) return null
    if (!skip?.has(f.id) && f.points.length / 3 >= FEWEST) {
      const stored = Array.from(poses?.get(f.id) ?? f.pose)
      const points = sampleOf(f.points, keep)
      kept.push({ id: f.id, stored, pose: stored, points, sample: sampleOf(points, PLACE) })
    }
    if (++done % YIELD_EVERY === 0) {
      onProgress?.({ done, total })
      await breathe()
    }
  }
  if (kept.length < 3) return null
  const bin = async (size) => {
    const cells = new Cells(size)
    for (const [i, f] of kept.entries()) {
      cells.add(f.points, null, f.pose, i)
      if (i % YIELD_EVERY === 0) await breathe()
    }
    return cells
  }
  const beforeMm = scatterOf(await bin(1))
  for (const f of kept) f.some = some(f.sample)
  const before = surfaceOf(await bin(SETTLE_CELLS[0]))
  for (const [k, size] of SETTLE_CELLS.entries()) {
    const surface = k ? surfaceOf(await bin(size)) : before
    for (const [i, f] of kept.entries()) {
      stop()
      const again = placeAgain(f.sample, f.pose, surface, { rounds: 4, reach: 3 * size, soft: SOFT })
      if (again) f.next = again.pose
      if (i % YIELD_EVERY === 0) await breathe()
    }
    for (const f of kept) f.pose = f.next ?? f.pose
    // Back to the stored world: one rigid move, frames apart by three times the median left out of its second fit.
    let most = Infinity
    for (let k = 0; k < 2; k++) {
      const use = kept.filter((f) => placeGap(f.pose, f.stored, f.some) <= most)
      const world = fitPlace(use.flatMap((f) => f.some.map((p) => apply(f.pose, p))), use.flatMap((f) => f.some.map((p) => apply(f.stored, p))))
      if (!world) break
      for (const f of kept) f.pose = Array.from(compose(world, f.pose))
      most = 3 * median(kept.map((f) => placeGap(f.pose, f.stored, f.some)))
    }
    for (const f of kept) {
      f.next = null
      if (placeGap(f.pose, f.stored, f.some) > SETTLE_MOST) f.pose = f.stored
    }
  }
  const cells = await bin(1)
  const afterMm = scatterOf(cells)
  const world = placeAgain(seenByMost(cells), IDENTITY, before, { rounds: 30, reach: 3, soft: SOFT })
  if (world) for (const f of kept) f.pose = Array.from(compose(world.pose, f.pose))
  const taken = beforeMm !== null && afterMm !== null && afterMm <= BETTER * beforeMm
  return {
    poses: new Map(kept.map((f) => [f.id, taken ? f.pose : f.stored])),
    frames: kept.length,
    movedMm: median(kept.map((f) => placeGap(f.pose, f.stored, f.some))),
    beforeMm,
    afterMm,
    taken,
  }
}
