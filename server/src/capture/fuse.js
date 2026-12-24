// SPDX-License-Identifier: AGPL-3.0-only
// Fusion at any point distance (CAPTURE.md Y19), shared by every scanner
// add-on: the frames a scanner program saved, read by its brand (addons.js
// Brand openFrames: Revopoint's for now), placed by their poses and binned
// into cells of the distance asked, 0.05 mm upward. Each cell becomes one
// point: the weighted mean of what fell in it, with how many frames saw it,
// the angle they saw it from, and how far its points scattered along its
// normal (the sureness Y20 shows).
//
// Two steps, split as "The graphics card" in CAPTURE.md splits them:
//  1. Binning (Cells): every point of every frame into its cell, summed. This
//     is the heavy part and the one the card takes over (Y55): the card's
//     filling must give the same sums as this one, the processor's.
//  2. Finishing (cellsToCloud): a point a cell, its normal from its
//     neighbours, the angle and scatter. On the processor either way.
//
// Finer in marked places (Y21): what falls within a place's reach goes into finer
// cells of its own, so the cloud is dense there and as asked elsewhere, each
// point in one of the two and none in both.
//
// Memory is a cell's sums, about 130 bytes a cell, and one frame at a time;
// a distance too fine for the memory there is is refused before it runs out.

import os from 'node:os'
import { Grid, gridFor, localFits, spacingOf } from '../cloud/grid.js'
import { pick, shuffled, writeCloud } from '../cloud/store.js'

/** The finest point distance asked of fusion (mm), and the coarsest. */
export const MIN_SPACING = 0.05
export const MAX_SPACING = 10
/** About what a cell costs while binning: its sums, key and table slots. */
export const BYTES_PER_CELL = 140

/** Frames read between pauses that let the service's thread answer (on the processor the binning never waits). */
export const YIELD_EVERY = 25
/** A pause until the service's other work has run: a macrotask, not a microtask. */
export const breathe = () => new Promise((resolve) => setImmediate(resolve))
const fail = (message, code = 'fuse-refused') => Object.assign(new Error(message), { code })

// Cell coordinates are packed in 21 bits each (±1,048,575 cells): at 0.05 mm,
// ±52 m, more than any scan.
const LIMIT = 1 << 20

/**
 * The sums of the points that fell in each cell of a grid of `spacing` mm, cell (i, j, k) spanning
 * [i·s, (i+1)·s) on x and so on. Kept per cell: the weight W, the weighted sums of offsets from the
 * cell's centre (S) and of their products (Q: xx xy xz yy yz zz), the sum of unit vectors toward the
 * camera that saw each point (V), and how many frames put a point in it. Offsets, not positions, so
 * the sums keep their precision far from the origin.
 */
export class Cells {
  constructor(spacing, { maxCells = Infinity, capacity = 1 << 16 } = {}) {
    this.s = spacing
    this.maxCells = maxCells
    this.count = 0
    this.#allocate(capacity)
    this.#rehash(capacity * 2)
  }

  #allocate(cap) {
    const grow = (Type, per, old) => {
      const a = new Type(cap * per)
      if (old) a.set(old.subarray(0, this.count * per))
      return a
    }
    this.cap = cap
    this.key = grow(Int32Array, 3, this.key)
    this.w = grow(Float64Array, 1, this.w)
    this.sum = grow(Float64Array, 3, this.sum)
    this.q = grow(Float64Array, 6, this.q)
    this.v = grow(Float64Array, 3, this.v)
    this.frames = grow(Uint32Array, 1, this.frames)
    this.last = grow(Int32Array, 1, this.last)
  }

  #rehash(size) {
    this.slots = new Int32Array(size).fill(-1)
    this.mask = size - 1
    for (let c = 0; c < this.count; c++) {
      let h = this.#hash(this.key[3 * c], this.key[3 * c + 1], this.key[3 * c + 2])
      while (this.slots[h] >= 0) h = (h + 1) & this.mask
      this.slots[h] = c
    }
  }

  #hash(x, y, z) {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask
  }

  /** The index of cell (x, y, z), or -1 where no point fell in it. */
  at(x, y, z) {
    let h = this.#hash(x, y, z)
    for (;;) {
      const c = this.slots[h]
      if (c < 0) return -1
      if (this.key[3 * c] === x && this.key[3 * c + 1] === y && this.key[3 * c + 2] === z) return c
      h = (h + 1) & this.mask
    }
  }

  /** The index of cell (x, y, z), made when new. */
  #cell(x, y, z) {
    let h = this.#hash(x, y, z)
    for (;;) {
      const c = this.slots[h]
      if (c < 0) break
      if (this.key[3 * c] === x && this.key[3 * c + 1] === y && this.key[3 * c + 2] === z) return c
      h = (h + 1) & this.mask
    }
    if (this.count >= this.maxCells) {
      throw fail(`At ${this.s} mm this scan needs more than ${this.maxCells.toLocaleString('en')} points, more than the memory free here holds. Choose a larger point distance, or fewer frames.`, 'fuse-too-fine')
    }
    if (this.count === this.cap) this.#allocate(this.cap * 2)
    const c = this.count++
    this.key[3 * c] = x
    this.key[3 * c + 1] = y
    this.key[3 * c + 2] = z
    this.last[c] = -1
    this.slots[h] = c
    if (this.count * 2 > this.slots.length) this.#rehash(this.slots.length * 2)
    return c
  }

  /**
   * One frame's points (in its camera, x y z a point) placed by its pose (4 × 4, row-major, world = pose · p) and
   * binned. weights: one a point, or null for all 1. frameNo: a number of its own for each frame added.
   */
  add(points, weights, pose, frameNo) {
    const s = this.s
    const [r0, r1, r2, tx, r4, r5, r6, ty, r8, r9, r10, tz] = pose
    for (let i = 0, n = points.length / 3; i < n; i++) {
      const px = points[3 * i]
      const py = points[3 * i + 1]
      const pz = points[3 * i + 2]
      const x = r0 * px + r1 * py + r2 * pz + tx
      const y = r4 * px + r5 * py + r6 * pz + ty
      const z = r8 * px + r9 * py + r10 * pz + tz
      const ix = Math.floor(x / s)
      const iy = Math.floor(y / s)
      const iz = Math.floor(z / s)
      if (!(Math.abs(ix) < LIMIT && Math.abs(iy) < LIMIT && Math.abs(iz) < LIMIT)) continue // NaN or absurd
      const wt = weights ? weights[i] : 1
      if (!(wt > 0)) continue
      const c = this.#cell(ix, iy, iz)
      const ox = x - (ix + 0.5) * s
      const oy = y - (iy + 0.5) * s
      const oz = z - (iz + 0.5) * s
      this.w[c] += wt
      this.sum[3 * c] += wt * ox
      this.sum[3 * c + 1] += wt * oy
      this.sum[3 * c + 2] += wt * oz
      this.q[6 * c] += wt * ox * ox
      this.q[6 * c + 1] += wt * ox * oy
      this.q[6 * c + 2] += wt * ox * oz
      this.q[6 * c + 3] += wt * oy * oy
      this.q[6 * c + 4] += wt * oy * oz
      this.q[6 * c + 5] += wt * oz * oz
      // Toward the camera: its centre is the pose's shift.
      const vx = tx - x
      const vy = ty - y
      const vz = tz - z
      const vl = Math.hypot(vx, vy, vz) || 1
      this.v[3 * c] += vx / vl
      this.v[3 * c + 1] += vy / vl
      this.v[3 * c + 2] += vz / vl
      if (this.last[c] !== frameNo) {
        this.last[c] = frameNo
        this.frames[c]++
      }
    }
  }

  /** The sums as plain arrays, cell by cell: { count, spacing, key, w, sum, q, v, frames }. */
  sums() {
    const n = this.count
    return {
      count: n,
      spacing: this.s,
      key: this.key.subarray(0, 3 * n),
      w: this.w.subarray(0, n),
      sum: this.sum.subarray(0, 3 * n),
      q: this.q.subarray(0, 6 * n),
      v: this.v.subarray(0, 3 * n),
      frames: this.frames.subarray(0, n),
    }
  }
}

/**
 * The cells as a cloud: { count, positions, normals, frames, angle, scatter }. A point a cell at the weighted mean of
 * its points; its normal fitted over its 12 nearest and turned toward the cameras; the angle between that normal and
 * the cameras' mean view (degrees); the scatter the root mean square along the normal (mm). Cells with less weight
 * than minWeight are left out.
 */
export function cellsToCloud(sums, { minWeight = 0 } = {}) {
  const s = sums.spacing
  const keep = []
  for (let c = 0; c < sums.count; c++) if (sums.w[c] > 0 && sums.w[c] >= minWeight) keep.push(c)
  const n = keep.length
  const positions = new Float32Array(3 * n)
  const mean = new Float64Array(3 * n)
  for (let j = 0; j < n; j++) {
    const c = keep[j]
    for (let a = 0; a < 3; a++) {
      mean[3 * j + a] = sums.sum[3 * c + a] / sums.w[c]
      positions[3 * j + a] = (sums.key[3 * c + a] + 0.5) * s + mean[3 * j + a]
    }
  }
  const cloud = { count: n, positions }
  const { normals } = n >= 4 ? localFits(cloud, gridFor(cloud, s)) : { normals: new Float32Array(3 * n).fill(0) }
  const frames = new Uint16Array(n)
  const angle = new Float32Array(n)
  const scatter = new Float32Array(n)
  for (let j = 0; j < n; j++) {
    const c = keep[j]
    frames[j] = Math.min(65535, sums.frames[c])
    const vx = sums.v[3 * c]
    const vy = sums.v[3 * c + 1]
    const vz = sums.v[3 * c + 2]
    const vl = Math.hypot(vx, vy, vz)
    let nx = normals[3 * j]
    let ny = normals[3 * j + 1]
    let nz = normals[3 * j + 2]
    let dot = vl ? (nx * vx + ny * vy + nz * vz) / vl : 1
    if (dot < 0) {
      nx = -nx
      ny = -ny
      nz = -nz
      dot = -dot
      normals[3 * j] = nx
      normals[3 * j + 1] = ny
      normals[3 * j + 2] = nz
    }
    angle[j] = (Math.acos(Math.min(1, dot)) * 180) / Math.PI
    // Along the normal: the mean square of the offsets less the square of their mean.
    const w = sums.w[c]
    const q = sums.q.subarray(6 * c, 6 * c + 6)
    const mx = mean[3 * j]
    const my = mean[3 * j + 1]
    const mz = mean[3 * j + 2]
    const qn = (nx * nx * q[0] + 2 * nx * ny * q[1] + 2 * nx * nz * q[2] + ny * ny * q[3] + 2 * ny * nz * q[4] + nz * nz * q[5]) / w
    const mn = nx * mx + ny * my + nz * mz
    scatter[j] = Math.sqrt(Math.max(0, qn - mn * mn))
  }
  return { count: n, positions, normals, frames, angle, scatter }
}

/** The most places fused finer, and how far one may reach (mm). */
export const MAX_PLACES = 12
export const MAX_REACH = 200

/**
 * Places to fuse finer (Y21) as asked for, checked: { spacing, places: [{ at: [x, y, z], r }] } in the scan's own
 * coordinates, at a point distance finer than the scan's; null for none. Throws { status: 400 } for what is none.
 */
export function finerOf(asked, spacing) {
  if (asked == null) return null
  const refuse = (message) => Object.assign(new Error(message), { status: 400 })
  const places = Array.isArray(asked.places) ? asked.places : []
  if (!places.length) return null
  if (places.length > MAX_PLACES) throw refuse(`At most ${MAX_PLACES} places to fuse finer.`)
  const s = Number(asked.spacing)
  if (!(s >= MIN_SPACING && s < spacing)) throw refuse(`The places are fused finer than the rest: from ${MIN_SPACING} mm to under ${spacing} mm.`)
  return {
    spacing: s,
    places: places.map((p) => {
      const at = Array.isArray(p?.at) && p.at.length === 3 ? p.at.map(Number) : []
      const r = Number(p?.r)
      if (at.length !== 3 || !at.every(Number.isFinite) || !(r > 0 && r <= MAX_REACH)) throw refuse(`A place to fuse finer is a point on the scan and how far round it, up to ${MAX_REACH} mm.`)
      return { at, r }
    }),
  }
}

/** A frame's points parted by whether they fall in a place, placed by pose: { near, far }, each { points, weights } or null where none is. */
export function partFrame(points, weights, pose, places) {
  const n = points.length / 3
  const inside = new Uint8Array(n)
  let k = 0
  const [r0, r1, r2, tx, r4, r5, r6, ty, r8, r9, r10, tz] = pose
  for (let i = 0; i < n; i++) {
    const [px, py, pz] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]]
    const x = r0 * px + r1 * py + r2 * pz + tx
    const y = r4 * px + r5 * py + r6 * pz + ty
    const z = r8 * px + r9 * py + r10 * pz + tz
    for (const { at, r } of places) {
      if ((x - at[0]) ** 2 + (y - at[1]) ** 2 + (z - at[2]) ** 2 > r * r) continue
      inside[i] = 1
      k++
      break
    }
  }
  const all = { points, weights }
  if (!k) return { near: null, far: all }
  if (k === n) return { near: all, far: null }
  const some = (want, count) => {
    const p = new Float32Array(3 * count)
    const w = weights ? new Float32Array(count) : null
    for (let i = 0, j = 0; i < n; i++) {
      if (inside[i] !== want) continue
      p.set(points.subarray(3 * i, 3 * i + 3), 3 * j)
      if (w) w[j] = weights[i]
      j++
    }
    return { points: p, weights: w }
  }
  return { near: some(1, k), far: some(0, n - k) }
}

/** Two clouds as cellsToCloud gives them, as one. */
function joined(a, b) {
  const out = { count: a.count + b.count }
  for (const [key, v] of Object.entries(a)) {
    if (key === 'count') continue
    out[key] = new v.constructor(v.length + b[key].length)
    out[key].set(v)
    out[key].set(b[key], v.length)
  }
  return out
}

/** How many cells the memory free here allows, keeping half of it for everything else. */
export function cellsAllowed(free = os.freemem()) {
  return Math.max(1 << 16, Math.floor((free * 0.5) / BYTES_PER_CELL))
}

/**
 * A project's saved frames fused into one cloud at `spacing` mm, for any scanner add-on whose brand can read them
 * (addons.js Brand openFrames: Revopoint's, brands/revopoint/frames.js). The project is only read: the brand's reader
 * works from a copy in workDir, deleted after (Y18). open: that reader, required. Options: every (each every-th frame), from (an index into the
 * frames), minWeight (cells with less are left out), maxCells, onProgress({ done, total, cells }), signal (an
 * AbortSignal), makeCells (the binning: the processor's by default), and the mending's steps (mend.js, CAPTURE.md
 * Y71): skip (a Set of frame ids left out) and poses (a Map of frame id → the pose it is placed by instead).
 * fine: { spacing, places } (finerOf) fuses those places finer; their cells are the processor's, being few.
 * settle: false fuses half-size depth frames at their stored places, not placed on each other first (settle.js).
 * Returns { cloud, info: { spacing, kind, frames, points, cells, ms, binMs (reading and binning), warnings, fine:
 * the points in the finer places, where any } }.
 */
export async function fuseFrames(projectDir, opts = {}) {
  const { open, spacing, every = 1, from = 0, workDir, minWeight = 0, onProgress, signal, checkDisk, skip = null, poses = null, settle = true, fine = null } = opts
  if (typeof open !== 'function') throw new Error("fuseFrames needs the brand's frame reader (open).")
  if (!(spacing >= MIN_SPACING && spacing <= MAX_SPACING)) throw fail(`A point distance of ${spacing} mm: fusion takes ${MIN_SPACING} to ${MAX_SPACING} mm.`)
  const t0 = Date.now()
  const r = await open(projectDir, checkDisk ? { workDir, checkDisk } : { workDir })
  try {
    const { kind, ids, camera } = r.info
    if (!kind) throw fail('These saved frames hold neither laser points nor depth: there is nothing to fuse.')
    // With places fused finer, two sets of cells share the memory.
    const maxCells = Math.floor((opts.maxCells ?? cellsAllowed()) / (fine ? 2 : 1))
    const cells = opts.makeCells ? await opts.makeCells(spacing, { maxCells }) : new Cells(spacing, { maxCells })
    const finer = fine ? new Cells(fine.spacing, { maxCells }) : null
    const warnings = []
    const step = Math.max(1, every | 0)
    // Depth kept at half size: its frames placed on each other first (settle.js; loaded here, as it bins with this file).
    const { settleFrames } = await import('./settle.js')
    const settled = settle ? await settleFrames(r, { from, every: step, skip, poses, signal, onProgress: ({ total }) => onProgress?.({ done: 0, total, cells: 0 }) }) : null
    if (settled?.taken) warnings.push(`These frames keep depth at half size, whose stored places disagree by tenths of a millimetre: they were placed on each other first, ${settled.movedMm.toFixed(2)} mm at the median, and now lie ${settled.afterMm.toFixed(3)} mm apart instead of ${settled.beforeMm.toFixed(3)}.`)
    const total = Math.max(0, Math.ceil((ids.length - from) / step))
    let done = 0
    let used = 0
    let points = 0
    let sums
    try {
      for (const f of r.frames({ from, every: step })) {
        if (signal?.aborted) throw fail('Cancelled', 'cancelled')
        if (kind === 'depth' && camera && f.width < camera.width && !warnings.length) {
          warnings.push(`These frames keep depth at ${f.width} × ${f.height}, whose stored places disagree by tenths of a millimetre, ${settle ? 'and could not be placed nearer each other' : 'taken as they are'}: this cloud is no better than they are.`)
        }
        const n = skip?.has(f.id) ? 0 : f.points.length / 3
        if (n) {
          const pose = settled?.poses.get(f.id) ?? poses?.get(f.id) ?? f.pose
          const { near, far } = finer ? partFrame(f.points, f.weights ?? null, pose, fine.places) : { near: null, far: { points: f.points, weights: f.weights ?? null } }
          if (near) finer.add(near.points, near.weights, pose, used)
          if (far) await cells.add(far.points, far.weights, pose, used)
          used++
          points += n
        }
        done++
        onProgress?.({ done, total, cells: cells.count + (finer?.count ?? 0) })
        // On the processor nothing here waits: let the service answer and send the progress now and then.
        if (done % YIELD_EVERY === 0) await breathe()
      }
      if (!used) throw fail('None of these frames has both a pose and points: there is nothing to fuse.')
      sums = await cells.sums()
    } finally {
      await cells.close?.() // the card's helper stopped, whatever happened
    }
    const binMs = Date.now() - t0
    let cloud = cellsToCloud(sums, { minWeight })
    let inFine = 0
    if (finer) {
      const near = cellsToCloud(finer.sums(), { minWeight })
      inFine = near.count
      if (inFine) cloud = joined(cloud, near)
      else warnings.push('No frame saw anything in the places marked to be fused finer.')
    }
    return { cloud, info: { spacing, kind, frames: used, points, cells: sums.count + (finer?.count ?? 0), ms: Date.now() - t0, binMs, warnings, ...(finer ? { fine: inFine } : {}) } }
  } finally {
    r.close()
  }
}

/**
 * A fused cloud kept where its program's own scan has points (CLEANUP.md K78): fused again from every frame, it holds
 * all the scanner saw, where the program's scan may have been cut down to the item by its owner (on a real Revo
 * project, 1.3 million points fused again against the 19,332 kept). ref: that scan's points (positions, count). A point
 * is kept within reach of one of them: three of the fusion's spacings, twice the scan's own, 1 mm at least. Returns
 * { cloud, reach }.
 */
export function keptNear(cloud, ref, { spacing }) {
  const own = spacingOf(ref.positions, ref.count) || spacing
  const reach = Math.max(1, 3 * spacing, 2 * own)
  const g = new Grid(ref.positions, ref.count, reach)
  const mask = new Uint8Array(cloud.count)
  const P = cloud.positions
  for (let i = 0; i < cloud.count; i++) {
    g.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], reach, () => {
      mask[i] = 1
      return false
    })
  }
  return { cloud: pick(cloud, { mask }), reach: +reach.toFixed(3) }
}

/** A fused cloud written as a cleanup cloud file (any first N points an even sample), with meta in its header. */
export function writeFused(file, cloud, meta = {}) {
  return writeCloud(file, pick(cloud, { order: shuffled(cloud.count) }), { fused: true, ...meta })
}

/** A fused cloud as a binary PLY: x y z, the normal, then frames (ushort), angle and scatter (float). */
export function fusedPly(cloud) {
  const n = cloud.count
  const head = [
    'ply',
    'format binary_little_endian 1.0',
    'comment Scan2CAD Local: fused from a scanner\'s frames',
    `element vertex ${n}`,
    'property float x',
    'property float y',
    'property float z',
    'property float nx',
    'property float ny',
    'property float nz',
    'property ushort frames',
    'property float angle',
    'property float scatter',
    'end_header',
    '',
  ].join('\n')
  const stride = 24 + 2 + 8
  const body = Buffer.alloc(n * stride)
  for (let i = 0; i < n; i++) {
    let o = i * stride
    for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(cloud.positions[3 * i + a], o)
    for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(cloud.normals[3 * i + a], o)
    body.writeUInt16LE(cloud.frames[i], o)
    body.writeFloatLE(cloud.angle[i], o + 2)
    body.writeFloatLE(cloud.scatter[i], o + 6)
  }
  return Buffer.concat([Buffer.from(head, 'latin1'), body])
}
