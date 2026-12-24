// SPDX-License-Identifier: AGPL-3.0-only
// A tree over a mesh's triangles (STUDIO.md W42): what a ray meets first, and the triangles near a place, found without
// trying every one of millions. The triangles are put in order along a curve that keeps neighbours together (Morton's),
// taken eight at a time as the leaves, and a box kept round each leaf and each pair of boxes up to the one round it all.
// Made in the worker (meshpick.worker.js), its two arrays handed to the page, where the brush's ray goes through it.

/** Triangles a leaf. */
const LEAF = 8

/** A number's ten bits spread three apart. */
function spread(v) {
  v = (v | (v << 16)) & 0x030000ff
  v = (v | (v << 8)) & 0x0300f00f
  v = (v | (v << 4)) & 0x030c30c3
  return (v | (v << 2)) & 0x09249249
}

/**
 * The tree of a mesh ({ count, positions, middles }, meshpick.js): { count, order: the triangles leaf by leaf, boxes:
 * six numbers a node, least then most }. Node 1 is round all; node i holds 2i and 2i + 1; from `leaves` on they are leaves.
 */
export function buildTree(mesh) {
  const n = mesh.count
  const P = mesh.positions
  const { at } = mesh.middles
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < 3 * n; i++) {
    const v = at[i]
    if (v < lo[i % 3]) lo[i % 3] = v
    if (v > hi[i % 3]) hi[i % 3] = v
  }
  const scale = 1023.999 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9)
  let codes = new Uint32Array(n)
  for (let t = 0; t < n; t++) codes[t] = spread((at[3 * t] - lo[0]) * scale) | (spread((at[3 * t + 1] - lo[1]) * scale) << 1) | (spread((at[3 * t + 2] - lo[2]) * scale) << 2)
  // Put in order by them, ten bits at a time.
  let order = new Uint32Array(n)
  for (let t = 0; t < n; t++) order[t] = t
  let codes2 = new Uint32Array(n)
  let order2 = new Uint32Array(n)
  for (let shift = 0; shift < 30; shift += 10) {
    const start = new Uint32Array(1025)
    for (let i = 0; i < n; i++) start[((codes[i] >>> shift) & 1023) + 1]++
    for (let k = 0; k < 1024; k++) start[k + 1] += start[k]
    for (let i = 0; i < n; i++) {
      const to = start[(codes[i] >>> shift) & 1023]++
      codes2[to] = codes[i]
      order2[to] = order[i]
    }
    ;[codes, codes2, order, order2] = [codes2, codes, order2, order]
  }
  const leaves = Math.max(1, Math.ceil(n / LEAF))
  const boxes = new Float32Array(12 * leaves)
  for (let b = 0; b < leaves; b++) {
    const o = 6 * (leaves + b)
    boxes.fill(Infinity, o, o + 3)
    boxes.fill(-Infinity, o + 3, o + 6)
    for (let i = LEAF * b; i < Math.min(n, LEAF * b + LEAF); i++) {
      const p = 9 * order[i]
      for (let k = 0; k < 9; k++) {
        const v = P[p + k]
        const a = k % 3
        if (v < boxes[o + a]) boxes[o + a] = v
        if (v > boxes[o + 3 + a]) boxes[o + 3 + a] = v
      }
    }
  }
  for (let i = leaves - 1; i > 0; i--) {
    for (let a = 0; a < 3; a++) {
      boxes[6 * i + a] = Math.min(boxes[12 * i + a], boxes[12 * i + 6 + a])
      boxes[6 * i + 3 + a] = Math.max(boxes[12 * i + 3 + a], boxes[12 * i + 9 + a])
    }
  }
  return { count: n, order, boxes }
}

const leavesOf = (tree) => tree.boxes.length / 12

/** The square of a place's distance from a node's box. */
function boxDistance2(B, o, x, y, z) {
  const dx = x < B[o] ? B[o] - x : x > B[o + 3] ? x - B[o + 3] : 0
  const dy = y < B[o + 1] ? B[o + 1] - y : y > B[o + 4] ? y - B[o + 4] : 0
  const dz = z < B[o + 2] ? B[o + 2] - z : z > B[o + 5] ? z - B[o + 5] : 0
  return dx * dx + dy * dy + dz * dz
}

/**
 * Every triangle that may lie within a distance of a place: each(t), the nearer boxes first. each answers the square of
 * the distance to go on with where it found a nearer one, or nothing.
 */
export function eachNear(tree, x, y, z, within, each) {
  if (!tree.count) return
  const B = tree.boxes
  const leaves = leavesOf(tree)
  let reach2 = within * within
  // A hair more than asked: the box's sums and the triangle's own are rounded apart.
  const off = (d2) => d2 > reach2 * (1 + 1e-9) + 1e-12
  const stack = [1]
  while (stack.length) {
    const i = stack.pop()
    if (off(boxDistance2(B, 6 * i, x, y, z))) continue
    if (i < leaves) {
      const l = boxDistance2(B, 12 * i, x, y, z)
      const r = boxDistance2(B, 12 * i + 6, x, y, z)
      if (l <= r) stack.push(2 * i + 1, 2 * i)
      else stack.push(2 * i, 2 * i + 1)
      continue
    }
    const first = LEAF * (i - leaves)
    for (let k = first; k < Math.min(tree.count, first + LEAF); k++) reach2 = each(tree.order[k]) ?? reach2
  }
}

/** Every triangle of a leaf that reaches out of a box (least then most, six numbers), which each(t) may widen as it goes. */
export function eachOutside(tree, box, each) {
  if (!tree.count) return
  const B = tree.boxes
  const leaves = leavesOf(tree)
  const stack = [1]
  while (stack.length) {
    const i = stack.pop()
    const o = 6 * i
    if (B[o] >= box[0] && B[o + 1] >= box[1] && B[o + 2] >= box[2] && B[o + 3] <= box[3] && B[o + 4] <= box[4] && B[o + 5] <= box[5]) continue
    if (i < leaves) {
      stack.push(2 * i, 2 * i + 1)
      continue
    }
    const first = LEAF * (i - leaves)
    for (let k = first; k < Math.min(tree.count, first + LEAF); k++) each(tree.order[k])
  }
}

/** How far along a ray a triangle is met, from either side; -1 where it is not. */
export function meets(P, o, x, y, z, dx, dy, dz) {
  const ax = P[o]
  const ay = P[o + 1]
  const az = P[o + 2]
  const ux = P[o + 3] - ax
  const uy = P[o + 4] - ay
  const uz = P[o + 5] - az
  const vx = P[o + 6] - ax
  const vy = P[o + 7] - ay
  const vz = P[o + 8] - az
  const px = dy * vz - dz * vy
  const py = dz * vx - dx * vz
  const pz = dx * vy - dy * vx
  const det = ux * px + uy * py + uz * pz
  if (det === 0) return -1
  const sx = x - ax
  const sy = y - ay
  const sz = z - az
  const b = (sx * px + sy * py + sz * pz) / det
  if (!(b >= 0 && b <= 1)) return -1
  const qx = sy * uz - sz * uy
  const qy = sz * ux - sx * uz
  const qz = sx * uy - sy * ux
  const c = (dx * qx + dy * qy + dz * qz) / det
  if (!(c >= 0 && b + c <= 1)) return -1
  const far = (vx * qx + vy * qy + vz * qz) / det
  return far >= 0 ? far : -1
}

/**
 * The first triangle a ray meets where ok(x, y, z) says the place counts: { triangle, distance, point }, or null.
 * from, along: the ray's start and its way (of length one, for the distance to be in mm).
 */
export function firstMet(tree, P, from, along, ok = () => true) {
  if (!tree.count) return null
  const [x, y, z] = from
  const [dx, dy, dz] = along
  const B = tree.boxes
  const leaves = leavesOf(tree)
  let best = Infinity
  let found = null
  // Where the ray comes into a box; Infinity where it passes by it.
  const into = (o) => {
    let near = 0
    let far = Infinity
    for (let a = 0; a < 3; a++) {
      const s = from[a]
      const d = along[a]
      if (d === 0) {
        if (s < B[o + a] || s > B[o + 3 + a]) return Infinity
        continue
      }
      const p = (B[o + a] - s) / d
      const q = (B[o + 3 + a] - s) / d
      near = Math.max(near, Math.min(p, q))
      far = Math.min(far, Math.max(p, q))
    }
    // A flat box is as thin as a rounding: a hair's room.
    return near <= far * (1 + 1e-9) + 1e-9 ? near : Infinity
  }
  const stack = [1]
  const at = [into(6)]
  while (stack.length) {
    const i = stack.pop()
    if (at.pop() > best) continue
    if (i < leaves) {
      const l = into(12 * i)
      const r = into(12 * i + 6)
      // The nearer last, so it is looked in first.
      for (const [k, d] of l <= r ? [[2 * i + 1, r], [2 * i, l]] : [[2 * i, l], [2 * i + 1, r]]) {
        if (d > best || d === Infinity) continue
        stack.push(k)
        at.push(d)
      }
      continue
    }
    const first = LEAF * (i - leaves)
    for (let k = first; k < Math.min(tree.count, first + LEAF); k++) {
      const t = tree.order[k]
      const d = meets(P, 9 * t, x, y, z, dx, dy, dz)
      if (d < 0 || d >= best) continue
      const point = [x + d * dx, y + d * dy, z + d * dz]
      if (!ok(...point)) continue
      best = d
      found = { triangle: t, distance: d, point }
    }
  }
  return found
}
