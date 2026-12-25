// SPDX-License-Identifier: AGPL-3.0-only
// Points by their signed distance to a surface of triangles, as the app's own
// measure has it (server src/livemeasure.js) and Studio's accuracy dock while
// a number is dragged (studio/live.worker.js).
//
// A point is read against surface that looks its way: with the scan's normals,
// one whose nearest surface faces against it is read against the nearest that
// does not, so that a wall's front is never read against its back.
//
// The triangles lie in a tree of boxes; a point's nearest is found down it. At
// an edge several triangles are as near: the one the point stands furthest
// over, along its normal, gives the side, which is right at convex and concave
// edges alike.

/** Past this the engine takes no reading either (its search distance), mm. */
export const SEARCH_MM = 2
/** The typical distance (rms) is over the points that lie within so many tolerances of the part, as the engine's compare, its review and so the report have it. */
export const rmsReach = (T) => Math.min(SEARCH_MM, 10 * T)
const LEAF = 6

/** A tree of boxes over a triangle soup (9 floats each). */
export function triangleTree(soup) {
  const n = Math.floor(soup.length / 9)
  const order = new Uint32Array(n)
  const mid = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    order[i] = i
    for (let k = 0; k < 3; k++) mid[3 * i + k] = (soup[9 * i + k] + soup[9 * i + 3 + k] + soup[9 * i + 6 + k]) / 3
  }
  // Each node: its box, and either its triangles (count > 0, from) or its children (left at `from`, right after it).
  const box = []
  const from = []
  const count = []
  const add = () => {
    box.push(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
    from.push(0)
    count.push(0)
    return from.length - 1
  }
  const fill = (node, a, b) => {
    const o = 6 * node
    for (let i = a; i < b; i++) {
      const t = 9 * order[i]
      for (let c = 0; c < 9; c++) {
        const k = c % 3
        const v = soup[t + c]
        if (v < box[o + k]) box[o + k] = v
        if (v > box[o + 3 + k]) box[o + 3 + k] = v
      }
    }
  }
  const stack = [[add(), 0, n]]
  while (stack.length) {
    const [node, a, b] = stack.pop()
    fill(node, a, b)
    if (b - a <= LEAF) {
      from[node] = a
      count[node] = b - a
      continue
    }
    const o = 6 * node
    const size = [0, 1, 2].map((k) => box[o + 3 + k] - box[o + k])
    const axis = size.indexOf(Math.max(...size))
    const part = order.subarray(a, b)
    part.sort((x, y) => mid[3 * x + axis] - mid[3 * y + axis])
    const m = (a + b) >> 1
    const left = add()
    const right = add()
    from[node] = left
    stack.push([left, a, m], [right, m, b])
  }
  return { soup, order, box: Float32Array.from(box), from: Uint32Array.from(from), count: Uint32Array.from(count), n }
}

/** The signed distance from p to the tree's surface, NaN past `reach`; with a normal, to surface that faces its way. */
export function signedDistance(tree, px, py, pz, reach = SEARCH_MM, fx = 0, fy = 0, fz = 0) {
  const facing = fx !== 0 || fy !== 0 || fz !== 0
  const d = nearest(tree, px, py, pz, reach, fx, fy, fz, false)
  return facing && !Number.isNaN(d) && !looked ? nearest(tree, px, py, pz, reach, fx, fy, fz, true) : d
}

/** Whether the surface nearest() last found faces the point's way (at an edge, either side of it), where on it, and which triangle. */
let looked = false
const foot = [0, 0, 0]
let hit = -1

/** signedDistance with where on the surface it was read: { d, foot: [x, y, z], triangle (its number in the soup) }, or null past `reach`. */
export function nearestOn(tree, p, normal = null, reach = SEARCH_MM) {
  const d = signedDistance(tree, p[0], p[1], p[2], reach, ...(normal ?? [0, 0, 0]))
  return Number.isNaN(d) ? null : { d, foot: [...foot], triangle: hit }
}

/** signedDistance's search; only: triangles facing against the normal passed over. */
function nearest(tree, px, py, pz, reach, fx, fy, fz, only) {
  looked = false
  const { soup: S, order, box, from, count } = tree
  if (!tree.n) return NaN
  let best = reach * reach
  let over = 0
  let found = false
  hit = -1
  const stack = [0]
  while (stack.length) {
    const node = stack.pop()
    const o = 6 * node
    const dx = px < box[o] ? box[o] - px : px > box[o + 3] ? px - box[o + 3] : 0
    const dy = py < box[o + 1] ? box[o + 1] - py : py > box[o + 4] ? py - box[o + 4] : 0
    const dz = pz < box[o + 2] ? box[o + 2] - pz : pz > box[o + 5] ? pz - box[o + 5] : 0
    if (dx * dx + dy * dy + dz * dz > best + 1e-9) continue
    if (!count[node]) {
      // The nearer child first, so the other is often passed over.
      const l = from[node]
      const r = l + 1
      const at = (c) => {
        const q = 6 * c
        return (Math.max(box[q] - px, px - box[q + 3], 0)) ** 2 + (Math.max(box[q + 1] - py, py - box[q + 4], 0)) ** 2 + (Math.max(box[q + 2] - pz, pz - box[q + 5], 0)) ** 2
      }
      if (at(l) < at(r)) stack.push(r, l)
      else stack.push(l, r)
      continue
    }
    for (let i = from[node]; i < from[node] + count[node]; i++) {
      const t = 9 * order[i]
      // The nearest point of a triangle (Ericson, Real-Time Collision Detection 5.1.5).
      const ax = S[t], ay = S[t + 1], az = S[t + 2]
      const abx = S[t + 3] - ax, aby = S[t + 4] - ay, abz = S[t + 5] - az
      const acx = S[t + 6] - ax, acy = S[t + 7] - ay, acz = S[t + 8] - az
      const apx = px - ax, apy = py - ay, apz = pz - az
      const d1 = abx * apx + aby * apy + abz * apz
      const d2 = acx * apx + acy * apy + acz * apz
      let v, w
      if (d1 <= 0 && d2 <= 0) v = w = 0
      else {
        const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz
        const d3 = abx * bpx + aby * bpy + abz * bpz
        const d4 = acx * bpx + acy * bpy + acz * bpz
        if (d3 >= 0 && d4 <= d3) (v = 1), (w = 0)
        else {
          const vc = d1 * d4 - d3 * d2
          if (vc <= 0 && d1 >= 0 && d3 <= 0) (v = d1 / (d1 - d3)), (w = 0)
          else {
            const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz
            const d5 = abx * cpx + aby * cpy + abz * cpz
            const d6 = acx * cpx + acy * cpy + acz * cpz
            if (d6 >= 0 && d5 <= d6) (v = 0), (w = 1)
            else {
              const vb = d5 * d2 - d1 * d6
              if (vb <= 0 && d2 >= 0 && d6 <= 0) (v = 0), (w = d2 / (d2 - d6))
              else {
                const va = d3 * d6 - d5 * d4
                if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
                  w = (d4 - d3) / (d4 - d3 + (d5 - d6))
                  v = 1 - w
                } else {
                  const den = va + vb + vc
                  v = vb / den
                  w = vc / den
                }
              }
            }
          }
        }
      }
      const qx = apx - abx * v - acx * w
      const qy = apy - aby * v - acy * w
      const qz = apz - abz * v - acz * w
      const d = qx * qx + qy * qy + qz * qz
      if (!(d <= best + 1e-9)) continue
      const nx = aby * acz - abz * acy
      const ny = abz * acx - abx * acz
      const nz = abx * acy - aby * acx
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (!(nl > 0)) continue
      const agrees = fx * nx + fy * ny + fz * nz >= 0
      if (only && !agrees) continue
      const h = (qx * nx + qy * ny + qz * nz) / nl
      const nearer = !found || d < best - 1e-9
      if (nearer || Math.abs(h) > Math.abs(over)) over = h
      looked = nearer ? agrees : looked || agrees
      if (nearer) {
        hit = order[i]
        foot[0] = px - qx
        foot[1] = py - qy
        foot[2] = pz - qz
      }
      if (d < best) best = d
      found = true
    }
  }
  if (!found) return NaN
  const d = Math.sqrt(best)
  return over < 0 ? -d : d
}

/**
 * The scan's points by their distance to a part: positions (x, y, z each),
 * their normals (or null), the part's triangles as a soup. Returns { values,
 * feet, tree (triangleTree) }: NaN past `reach`; each point's foot on the part, x, y, z each (its
 * own place where it has none).
 */
export function measureScan(positions, normals, soup, { reach = SEARCH_MM } = {}) {
  const tree = triangleTree(soup)
  const n = Math.floor(positions.length / 3)
  const values = new Float32Array(n)
  const feet = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const o = 3 * i
    const d = normals ? signedDistance(tree, positions[o], positions[o + 1], positions[o + 2], reach, normals[o], normals[o + 1], normals[o + 2]) : signedDistance(tree, positions[o], positions[o + 1], positions[o + 2], reach)
    values[i] = d
    feet.set(Number.isNaN(d) ? positions.subarray(o, o + 3) : foot, o)
  }
  return { values, feet, tree }
}
