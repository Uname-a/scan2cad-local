// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Parts of known shape, for the reference bench: boxes and cylinders joined
// and cut (a signed distance, negative inside), turned into a scan the way a
// MetroY would see it — a mesh with noise, marker dots, the faces it could not
// see left open — and sampled exactly on the true surface to score a model
// against.

/** A seeded random source (mulberry32), so a part is the same scan every time. */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  let spare = null
  next.gauss = () => {
    if (spare !== null) {
      const s = spare
      spare = null
      return s
    }
    const u = Math.max(next(), 1e-12)
    const v = next()
    const r = Math.sqrt(-2 * Math.log(u))
    spare = r * Math.sin(2 * Math.PI * v)
    return r * Math.cos(2 * Math.PI * v)
  }
  return next
}

const AX = { x: 0, y: 1, z: 2 }

export const box = (min, max) => ({ box: { min, max } })
/** A cylinder along x, y or z through `at` (its other two coordinates), radius r, from..to along the axis. */
export const cyl = (axis, at, r, from, to) => ({ cyl: { axis, at, r, from, to } })
export const union = (...parts) => ({ union: parts })
export const diff = (part, ...cuts) => ({ diff: [part, ...cuts] })
/** A rough half-space: the side of the plane its normal points to, its face rippled by `amp` mm — a fracture. */
export const rough = (point, normal, amp = 0.5, seed = 1) => ({ rough: { point, normal, amp, seed } })
export const inter = (...parts) => ({ inter: parts })
/** A half-space: the side of the plane through point its normal points away from (inside behind the plane). */
export const plane = (point, normal) => ({ plane: { point, normal } })
/** The shape grown by d mm (shrunk where negative): grown from a shape shrunk by r, every convex edge comes out round r. */
export const offset = (part, d) => ({ offset: { part, d } })
/** A wall t mm thick inside the shape's surface. */
export const shell = (part, t) => ({ shell: { part, t } })
/** A turned shape: a closed polygon of [r, h] (radius from the axis, height along it) swept round an axis through at. */
export const revolve = (axis, at, poly) => ({ revolve: { axis, at, poly } })
/**
 * An external thread round an axis through at, from..to along it: its crest
 * at major/2, its root depth below, a 60° vee advancing pitch a turn.
 */
export const thread = (axis, at, { from, to, major, pitch, depth = 0.6134 * pitch }) => ({ thread: { axis, at, from, to, major, pitch, depth } })
/** Any signed function (x, y, z) → mm, for a shape the others cannot make (a domed top). */
export const custom = (fn) => ({ custom: fn })

/** The signed distance to a closed polygon in 2D (negative inside). */
export function polygonDistance(poly, x, y) {
  let d = Infinity
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]
    const [bx, by] = poly[i]
    const ex = bx - ax
    const ey = by - ay
    const wx = x - ax
    const wy = y - ay
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)))
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t))
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  }
  return inside ? -d : d
}

function roughField(seed) {
  const r = rng(seed)
  const waves = Array.from({ length: 6 }, () => {
    const t = r() * 2 * Math.PI
    const z = r() * 2 - 1
    const s = Math.sqrt(1 - z * z)
    const k = (2 * Math.PI) / (2.5 + r() * 5)
    return { d: [s * Math.cos(t) * k, s * Math.sin(t) * k, z * k], ph: r() * 2 * Math.PI }
  })
  return (x, y, z) => {
    let s = 0
    for (const w of waves) s += Math.sin(w.d[0] * x + w.d[1] * y + w.d[2] * z + w.ph)
    return s / waves.length
  }
}

/** The part as a function (x, y, z) → signed distance, mm (negative inside). */
export function compile(n) {
  if (n.box) {
    const { min, max } = n.box
    return (x, y, z) => {
      const qx = Math.max(min[0] - x, x - max[0])
      const qy = Math.max(min[1] - y, y - max[1])
      const qz = Math.max(min[2] - z, z - max[2])
      const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
      return out + Math.min(Math.max(qx, qy, qz), 0)
    }
  }
  if (n.cyl) {
    const { axis, at, r, from, to } = n.cyl
    const a = AX[axis]
    const u = (a + 1) % 3
    const v = (a + 2) % 3
    return (x, y, z) => {
      const p = [x, y, z]
      const rad = Math.hypot(p[u] - at[u], p[v] - at[v]) - r
      const ax = Math.max(from - p[a], p[a] - to)
      return Math.hypot(Math.max(rad, 0), Math.max(ax, 0)) + Math.min(Math.max(rad, ax), 0)
    }
  }
  if (n.rough) {
    const { point, normal, amp, seed } = n.rough
    const l = Math.hypot(...normal)
    const nn = normal.map((c) => c / l)
    const f = roughField(seed)
    // Inside (negative) on the side the normal points to.
    return (x, y, z) => -((x - point[0]) * nn[0] + (y - point[1]) * nn[1] + (z - point[2]) * nn[2]) + amp * f(x, y, z)
  }
  if (n.plane) {
    const { point, normal } = n.plane
    const l = Math.hypot(...normal)
    const nn = normal.map((c) => c / l)
    return (x, y, z) => (x - point[0]) * nn[0] + (y - point[1]) * nn[1] + (z - point[2]) * nn[2]
  }
  if (n.offset) {
    const f = compile(n.offset.part)
    const d = n.offset.d
    return (x, y, z) => f(x, y, z) - d
  }
  if (n.shell) {
    const f = compile(n.shell.part)
    const t = n.shell.t
    return (x, y, z) => Math.abs(f(x, y, z) + t / 2) - t / 2
  }
  if (n.revolve) {
    const { axis, at, poly } = n.revolve
    const a = AX[axis]
    const u = (a + 1) % 3
    const v = (a + 2) % 3
    return (x, y, z) => {
      const p = [x, y, z]
      return polygonDistance(poly, Math.hypot(p[u] - at[u], p[v] - at[v]), p[a])
    }
  }
  if (n.thread) {
    const { axis, at, from, to, major, pitch, depth } = n.thread
    const a = AX[axis]
    const u = (a + 1) % 3
    const v = (a + 2) % 3
    // The vee's flanks lean 30° off square to the axis: across them the radius changes by depth over half the flank's run.
    const k = Math.cos(Math.PI / 6)
    return (x, y, z) => {
      const p = [x, y, z]
      const r = Math.hypot(p[u] - at[u], p[v] - at[v])
      const th = Math.atan2(p[v] - at[v], p[u] - at[u])
      const ph = (((p[a] - (pitch * th) / (2 * Math.PI)) / pitch) % 1 + 1) % 1
      const tri = Math.abs(ph - 0.5) * 2 // 1 at the crest's middle, 0 at the root's
      const R = major / 2 - depth * (1 - tri)
      const radial = (r - R) * k
      const ax = Math.max(from - p[a], p[a] - to)
      return Math.max(radial, ax)
    }
  }
  if (n.custom) return n.custom
  if (n.inter) {
    const fs = n.inter.map(compile)
    return (x, y, z) => {
      let d = -Infinity
      for (const f of fs) d = Math.max(d, f(x, y, z))
      return d
    }
  }
  if (n.union) {
    const fs = n.union.map(compile)
    return (x, y, z) => {
      let d = Infinity
      for (const f of fs) d = Math.min(d, f(x, y, z))
      return d
    }
  }
  if (n.diff) {
    const [first, ...rest] = n.diff.map(compile)
    return (x, y, z) => {
      let d = first(x, y, z)
      for (const f of rest) d = Math.max(d, -f(x, y, z))
      return d
    }
  }
  throw new Error('Unknown shape node')
}

/** Whether the true surface can be sampled face by face: boxes and cylinders, joined and cut. */
export function sampledExactly(n) {
  if (n.box || n.cyl) return true
  if (n.union) return n.union.every(sampledExactly)
  if (n.diff) return n.diff.every(sampledExactly)
  return false
}

/** Every box and cylinder in the tree (the leaves sampled for the true surface). */
function leaves(n, out = []) {
  if (n.box || n.cyl) out.push(n)
  for (const c of n.union ?? n.diff ?? []) leaves(c, out)
  return out
}

/** The outward unit normal of F at p (central differences). */
export function gradient(F, x, y, z, e = 1e-4) {
  const g = [F(x + e, y, z) - F(x - e, y, z), F(x, y + e, z) - F(x, y - e, z), F(x, y, z + e) - F(x, y, z - e)]
  const l = Math.hypot(g[0], g[1], g[2]) || 1
  return [g[0] / l, g[1] / l, g[2] / l]
}

/**
 * Points on the true surface of `part`, about `spacing` mm apart, with their
 * outward normals: each box face and cylinder face sampled, and a point kept
 * only where it is on the part's surface — not inside it, not cut away, not
 * a face shared inside.
 */
export function sampleSurface(part, spacing, seed = 7) {
  const F = compile(part)
  const r = rng(seed)
  const pts = []
  const nrm = []
  const keep = (p) => {
    if (Math.abs(F(p[0], p[1], p[2])) > 1e-6) return
    const n = gradient(F, p[0], p[1], p[2])
    const d = 0.01
    if (!(F(p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d) > 0) || !(F(p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d) < 0)) return
    pts.push(p)
    nrm.push(n)
  }
  const grid = (len) => {
    const k = Math.max(1, Math.round(len / spacing))
    return Array.from({ length: k }, (_, i) => ((i + 0.2 + 0.6 * r()) / k) * len)
  }
  for (const leaf of leaves(part)) {
    if (leaf.box) {
      const { min, max } = leaf.box
      for (let a = 0; a < 3; a++) {
        const u = (a + 1) % 3
        const v = (a + 2) % 3
        for (const side of [min[a], max[a]]) {
          for (const su of grid(max[u] - min[u])) {
            for (const sv of grid(max[v] - min[v])) {
              const p = [0, 0, 0]
              p[a] = side
              p[u] = min[u] + su
              p[v] = min[v] + sv
              keep(p)
            }
          }
        }
      }
    } else {
      const { axis, at, r: R, from, to } = leaf.cyl
      const a = AX[axis]
      const u = (a + 1) % 3
      const v = (a + 2) % 3
      const around = Math.max(8, Math.round((2 * Math.PI * R) / spacing))
      for (const h of grid(to - from)) {
        for (let i = 0; i < around; i++) {
          const t = ((i + r()) / around) * 2 * Math.PI
          const p = [0, 0, 0]
          p[a] = from + h
          p[u] = at[u] + R * Math.cos(t)
          p[v] = at[v] + R * Math.sin(t)
          keep(p)
        }
      }
      for (const end of [from, to]) {
        for (const rr of grid(R)) {
          const k = Math.max(6, Math.round((2 * Math.PI * rr) / spacing))
          for (let i = 0; i < k; i++) {
            const t = ((i + r()) / k) * 2 * Math.PI
            const p = [0, 0, 0]
            p[a] = end
            p[u] = at[u] + rr * Math.cos(t)
            p[v] = at[v] + rr * Math.sin(t)
            keep(p)
          }
        }
      }
    }
  }
  return { points: pts, normals: nrm }
}

/**
 * A closed triangle mesh of F's surface inside [min, max], cells of h mm
 * (surface nets: a vertex per cell the surface crosses, moved onto the
 * surface; a quad per grid edge it crosses). Edges come out rounded by about
 * h/2, as a scanner rounds them.
 */
export function meshOf(F, min, max, h) {
  const lo = min.map((c) => c - 2 * h)
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i] + 4 * h) / h) + 1)
  const [nx, ny, nz] = n
  const val = new Float32Array(nx * ny * nz)
  const gi = (i, j, k) => (k * ny + j) * nx + i
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[gi(i, j, k)] = F(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h)
  const cx = nx - 1
  const cy = ny - 1
  const cz = nz - 1
  const ci = (i, j, k) => (k * cy + j) * cx + i
  const cellVert = new Int32Array(cx * cy * cz).fill(-1)
  const pos = []
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const cv = new Float64Array(8)
  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        let neg = 0
        for (let c = 0; c < 8; c++) {
          cv[c] = val[gi(i + CORNERS[c][0], j + CORNERS[c][1], k + CORNERS[c][2])]
          if (cv[c] < 0) neg++
        }
        if (neg === 0 || neg === 8) continue
        let sx = 0
        let sy = 0
        let sz = 0
        let m = 0
        for (const [a, b] of EDGES) {
          if (cv[a] < 0 === cv[b] < 0) continue
          const t = cv[a] / (cv[a] - cv[b])
          sx += CORNERS[a][0] + t * (CORNERS[b][0] - CORNERS[a][0])
          sy += CORNERS[a][1] + t * (CORNERS[b][1] - CORNERS[a][1])
          sz += CORNERS[a][2] + t * (CORNERS[b][2] - CORNERS[a][2])
          m++
        }
        let p = [lo[0] + (i + sx / m) * h, lo[1] + (j + sy / m) * h, lo[2] + (k + sz / m) * h]
        const start = p
        // Onto the surface: a few Newton steps along the gradient, kept within the cell's reach.
        for (let it = 0; it < 4; it++) {
          const d = F(p[0], p[1], p[2])
          if (Math.abs(d) < 1e-6) break
          const g = gradient(F, p[0], p[1], p[2], 1e-4)
          const q = [p[0] - d * g[0], p[1] - d * g[1], p[2] - d * g[2]]
          if (Math.hypot(q[0] - start[0], q[1] - start[1], q[2] - start[2]) > 1.2 * h) break
          p = q
        }
        cellVert[ci(i, j, k)] = pos.length / 3
        pos.push(p[0], p[1], p[2])
      }
    }
  }
  const tris = []
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    const [p, q, r, s] = flip ? [a, d, c, b] : [a, b, c, d]
    // Split along the shorter diagonal.
    const dist = (x, y) => Math.hypot(pos[3 * x] - pos[3 * y], pos[3 * x + 1] - pos[3 * y + 1], pos[3 * x + 2] - pos[3 * y + 2])
    if (dist(p, r) <= dist(q, s)) tris.push(p, q, r, p, r, s)
    else tris.push(p, q, s, q, r, s)
  }
  for (let k = 1; k < cz; k++) {
    for (let j = 1; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        const v0 = val[gi(i, j, k)]
        const v1 = val[gi(i + 1, j, k)]
        if (v0 < 0 === v1 < 0) continue
        // x edge: cells around it in the (y, z) plane, counter-clockwise about +x.
        quad(cellVert[ci(i, j - 1, k - 1)], cellVert[ci(i, j, k - 1)], cellVert[ci(i, j, k)], cellVert[ci(i, j - 1, k)], !(v0 < 0))
      }
    }
  }
  for (let k = 1; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 1; i < cx; i++) {
        const v0 = val[gi(i, j, k)]
        const v1 = val[gi(i, j + 1, k)]
        if (v0 < 0 === v1 < 0) continue
        // y edge: the (z, x) plane.
        quad(cellVert[ci(i - 1, j, k - 1)], cellVert[ci(i - 1, j, k)], cellVert[ci(i, j, k)], cellVert[ci(i, j, k - 1)], !(v0 < 0))
      }
    }
  }
  for (let k = 0; k < cz; k++) {
    for (let j = 1; j < cy; j++) {
      for (let i = 1; i < cx; i++) {
        const v0 = val[gi(i, j, k)]
        const v1 = val[gi(i, j, k + 1)]
        if (v0 < 0 === v1 < 0) continue
        // z edge: the (x, y) plane.
        quad(cellVert[ci(i - 1, j - 1, k)], cellVert[ci(i, j - 1, k)], cellVert[ci(i, j, k)], cellVert[ci(i - 1, j, k)], !(v0 < 0))
      }
    }
  }
  return { positions: Float64Array.from(pos), triangles: Uint32Array.from(tris) }
}

/** The enclosed volume of a closed mesh, mm³ (positive when its faces wind outward). */
export function volumeOf({ positions: P, triangles: T }) {
  let v = 0
  for (let t = 0; t < T.length; t += 3) {
    const a = 3 * T[t]
    const b = 3 * T[t + 1]
    const c = 3 * T[t + 2]
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])
  }
  return v / 6
}

/** Area-weighted vertex normals. */
export function vertexNormals({ positions: P, triangles: T }) {
  const N = new Float64Array(P.length)
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k]
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1
    N[i] /= l
    N[i + 1] /= l
    N[i + 2] /= l
  }
  return N
}

/**
 * Whether a place on the part (a point and its outward normal) is somewhere
 * the scanner did not see: any of `regions`, each a set of conditions that
 * all hold — `normal` + `minDot` (faces turned that way: the face it stood
 * on), `box` { min, max }, `inCyl` { axis, at, r, from, to }.
 */
export function inRegion(p, n, regions = []) {
  return regions.some((g) => {
    if (g.normal && n[0] * g.normal[0] + n[1] * g.normal[1] + n[2] * g.normal[2] < (g.minDot ?? 0.9)) return false
    if (g.box && [0, 1, 2].some((i) => p[i] < g.box.min[i] || p[i] > g.box.max[i])) return false
    if (g.inCyl) {
      const a = AX[g.inCyl.axis]
      const u = (a + 1) % 3
      const v = (a + 2) % 3
      if (Math.hypot(p[u] - g.inCyl.at[u], p[v] - g.inCyl.at[v]) > g.inCyl.r || p[a] < g.inCyl.from || p[a] > g.inCyl.to) return false
    }
    return true
  })
}

/** A rotation (row-major) from angles about x, then y, then z, in degrees. */
export function rotationOf([ax, ay, az]) {
  const [a, b, c] = [ax, ay, az].map((d) => (d * Math.PI) / 180)
  const Rx = [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)]
  const Ry = [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)]
  const Rz = [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1]
  const mul = (A, B) => Array.from({ length: 9 }, (_, k) => A[3 * Math.floor(k / 3)] * B[k % 3] + A[3 * Math.floor(k / 3) + 1] * B[3 + (k % 3)] + A[3 * Math.floor(k / 3) + 2] * B[6 + (k % 3)])
  return mul(Rz, mul(Ry, Rx))
}

export const applyRot = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]]
export const applyRotT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]]
