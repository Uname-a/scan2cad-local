// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Raw point clouds with the truth known, for the cleanup (CLEANUP.md K5): a
// part of known shape (shapes.js) seen as a scanner sees it, its underside
// unseen, with what a real scan picks up around it — the table or turntable
// it stood on, a clamp against it, floating specks, a pass that did not line
// up (a doubled layer), marker dots stuck on it (raised, white in a black
// ring, 3 or 6 mm), or the round holes a scanner program's marker removal
// leaves — and every point labelled with what it is. And a part in pieces:
// two clouds of one part at a known pose to each other.
//
// Every cloud is the same for the same seed.

import fs from 'node:fs'
import { rng, sampleSurface } from './shapes.js'

/** What each point is (labels). */
export const LABEL = { part: 0, table: 1, clamp: 2, speck: 3, doubled: 4, marker: 5, block: 6, hair: 7 }

/** Grow-as-you-go arrays for a cloud: positions, colours, labels, normals. */
function builder() {
  const P = []
  const C = []
  const L = []
  const N = []
  return {
    add(p, c, label, n = [0, 0, 1]) {
      P.push(p[0], p[1], p[2])
      C.push(c[0], c[1], c[2])
      L.push(label)
      N.push(n[0], n[1], n[2])
    },
    done(extra = {}) {
      return { positions: Float32Array.from(P), colors: Uint8Array.from(C), labels: Uint8Array.from(L), normals: Float32Array.from(N), count: L.length, ...extra }
    },
  }
}

const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)))

/**
 * A raw cloud of `part` (a shapes.js tree), points about `spacing` mm apart:
 * - noise: the scatter across the surface (sigma, mm)
 * - table: 'table' (a flat it stood on), 'turntable' (a dark disc) or null
 * - clamp: true for a box against one side
 * - specks: how many small floating clusters
 * - doubled: { share, offset } a patch of the part seen again offset along its normal (share of the part, 0–1)
 * - markers: [{ d (inner diameter, mm), n (how many) }], raised 0.1 mm, white within d, black out to the outer ring
 * - markerHoles: true to cut them out as a scanner program does (no dot, a round hole) instead
 * - hair: { gap: [min, max] mm between strands, length: [min, max] mm } strands smeared off the open edge where the
 *   walls meet the unseen face it stood on (CLEANUP.md K6), as Revo Scan's fused clouds have them: each a line of
 *   points 1.5 spacings apart going on down the wall's plane, tilted out up to 25°, scattered a tenth of a spacing
 *   across it, one point in ten missing
 * Returns { positions, colors, labels, normals, count, truth: { markers: [{ centre, normal, d, outer }], tableZ, bottomZ, bounds } }.
 */
export function rawCloud(part, { spacing = 0.4, seed = 1, noise = 0.02, table = 'table', clamp = false, specks = 0, doubled = null, markers = [], markerHoles = false, hair = null } = {}) {
  const r = rng(seed)
  const s = sampleSurface(part, spacing, seed)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const p of s.points) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], p[a])
    max[a] = Math.max(max[a], p[a])
  }
  const bottomZ = min[2]
  // The face it stood on is never seen.
  const seen = s.points.map((p, i) => !(s.normals[i][2] < -0.9 && p[2] < bottomZ + 1e-6))
  // Marker dots: on flat, wide places of the part's seen faces, apart from each other and from edges.
  const truthMarkers = []
  const pts = s.points
  const nrm = s.normals
  for (const { d, n } of markers) {
    const outer = d === 3 ? 6 : d === 6 ? 10 : d + 4
    let tries = 0
    while (truthMarkers.filter((m) => m.d === d).length < n && tries++ < 4000) {
      const i = Math.floor(r() * pts.length)
      if (!seen[i]) continue
      const c = pts[i]
      const nc = nrm[i]
      // Flat out to past the outer ring: every point that near is on the same plane.
      const reach = outer / 2 + 1.5
      let flat = true
      let near = 0
      for (let j = 0; j < pts.length && flat; j++) {
        const dd = Math.hypot(pts[j][0] - c[0], pts[j][1] - c[1], pts[j][2] - c[2])
        if (dd > reach) continue
        near++
        if (nrm[j][0] * nc[0] + nrm[j][1] * nc[1] + nrm[j][2] * nc[2] < 0.999 || Math.abs((pts[j][0] - c[0]) * nc[0] + (pts[j][1] - c[1]) * nc[1] + (pts[j][2] - c[2]) * nc[2]) > 1e-3) flat = false
      }
      // A dot's whole ring must be there: a reach full of points (an edge leaves half of it empty).
      if (!flat || near < 0.8 * ((Math.PI * reach * reach) / (spacing * spacing))) continue
      if (truthMarkers.some((m) => Math.hypot(m.centre[0] - c[0], m.centre[1] - c[1], m.centre[2] - c[2]) < (m.outer + outer) / 2 + 2)) continue
      truthMarkers.push({ centre: [...c], normal: [...nc], d, outer })
    }
  }
  const b = builder()
  const markerOf = (p) => {
    for (const m of truthMarkers) {
      const v = [p[0] - m.centre[0], p[1] - m.centre[1], p[2] - m.centre[2]]
      const along = v[0] * m.normal[0] + v[1] * m.normal[1] + v[2] * m.normal[2]
      if (Math.abs(along) > 0.05) continue
      const across = Math.hypot(v[0] - along * m.normal[0], v[1] - along * m.normal[1], v[2] - along * m.normal[2])
      if (across <= m.outer / 2) return { m, across }
    }
    return null
  }
  const grey = () => {
    const g = 150 + (r() - 0.5) * 20
    return [g, g, g + 4]
  }
  // Doubled: the points of a patch round one place, seen again offset along their normals.
  let doubledAt = null
  if (doubled) {
    const i = seen.findIndex((ok, k) => ok && nrm[k][2] > 0.9)
    doubledAt = pts[Math.max(0, i)]
  }
  const patchR = doubled ? Math.sqrt((doubled.share * pts.length * spacing * spacing) / Math.PI) : 0
  for (let i = 0; i < pts.length; i++) {
    if (!seen[i]) continue
    const p = pts[i]
    const n = nrm[i]
    const at = markerOf(p)
    const e = r.gauss() * noise
    const q = [p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e]
    if (at) {
      if (markerHoles && at.across <= at.m.d / 2 + 0.5) continue
      if (!markerHoles) {
        // Raised by the sticker's thickness, white in the middle, black in the ring.
        const up = 0.1
        b.add([q[0] + n[0] * up, q[1] + n[1] * up, q[2] + n[2] * up], at.across <= at.m.d / 2 ? [240, 240, 240] : [15, 15, 15], LABEL.marker, n)
        continue
      }
    }
    b.add(q, grey(), LABEL.part, n)
    if (doubledAt && Math.hypot(p[0] - doubledAt[0], p[1] - doubledAt[1], p[2] - doubledAt[2]) < patchR) {
      const o = doubled.offset + r.gauss() * noise
      b.add([p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o], grey(), LABEL.doubled, n)
    }
  }
  if (hair) {
    // Roots on the walls' foot, one each gap along it on average.
    const [g0, g1] = hair.gap ?? [0.8, 1.6]
    const [l0, l1] = hair.length ?? [3, 12]
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]
      const n = nrm[i]
      if (!seen[i] || Math.abs(n[2]) > 0.1 || p[2] > bottomZ + spacing) continue
      if (r() > spacing / (g0 + r() * (g1 - g0))) continue
      const tilt = (r() * 25 * Math.PI) / 180
      const d = [n[0] * Math.sin(tilt), n[1] * Math.sin(tilt), -Math.cos(tilt)]
      // Two directions across the strand.
      const u = Math.hypot(d[1], d[0]) > 1e-6 ? [-d[1], d[0], 0].map((v) => v / Math.hypot(d[0], d[1])) : [1, 0, 0]
      const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
      const len = l0 + r() * (l1 - l0)
      for (let t = 1.5 * spacing; t <= len; t += 1.5 * spacing) {
        if (r() < 0.1) continue
        const a = r.gauss() * 0.1 * spacing
        const c = r.gauss() * 0.1 * spacing
        b.add([p[0] + d[0] * t + u[0] * a + w[0] * c, p[1] + d[1] * t + u[1] * a + w[1] * c, p[2] + d[2] * t + u[2] * a + w[2] * c], grey(), LABEL.hair, n)
      }
    }
  }
  const size = max.map((v, a) => v - min[a])
  const mid = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]
  // The footprint the part hides of the table: its box, a little in.
  const under = (x, y) => x > min[0] + 0.2 && x < max[0] - 0.2 && y > min[1] + 0.2 && y < max[1] - 0.2
  if (table) {
    const reach = Math.max(size[0], size[1]) * (table === 'turntable' ? 0.9 : 1.2)
    for (let x = mid[0] - reach; x <= mid[0] + reach; x += spacing) {
      for (let y = mid[1] - reach; y <= mid[1] + reach; y += spacing) {
        const jx = x + (r() - 0.5) * spacing * 0.6
        const jy = y + (r() - 0.5) * spacing * 0.6
        if (table === 'turntable' && Math.hypot(jx - mid[0], jy - mid[1]) > reach) continue
        if (under(jx, jy)) continue
        const c = table === 'turntable' ? [40, 40, 45] : [130 + r() * 10, 95, 60]
        b.add([jx, jy, bottomZ + r.gauss() * noise], c.map(clampByte), LABEL.table)
      }
    }
  }
  if (clamp) {
    // A box against the +x side, standing on the table, part of it hidden against the part.
    const cmin = [max[0], mid[1] - size[1] * 0.15, bottomZ]
    const cmax = [max[0] + Math.max(6, size[0] * 0.2), mid[1] + size[1] * 0.15, bottomZ + size[2] * 0.6]
    const cs = sampleSurface({ box: { min: cmin, max: cmax } }, spacing, seed + 1)
    cs.points.forEach((p, i) => {
      const n = cs.normals[i]
      if (n[2] < -0.9 || (n[0] < -0.9 && p[0] <= max[0] + 1e-6)) return
      const e = r.gauss() * noise
      b.add([p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e], [40, 70, 170], LABEL.clamp, n)
    })
  }
  for (let k = 0; k < specks; k++) {
    const c = [min[0] - size[0] * 0.3 + r() * size[0] * 1.6, min[1] - size[1] * 0.3 + r() * size[1] * 1.6, bottomZ + size[2] * (1.2 + r() * 0.6)]
    const m = 3 + Math.floor(r() * 25)
    for (let j = 0; j < m; j++) b.add([c[0] + r.gauss() * 0.4, c[1] + r.gauss() * 0.4, c[2] + r.gauss() * 0.4], [clampByte(r() * 255), clampByte(r() * 255), clampByte(r() * 255)], LABEL.speck)
  }
  return b.done({ truth: { markers: truthMarkers, tableZ: table ? bottomZ : null, bottomZ, bounds: { min, max } } })
}

/** A 4 × 4 pose (column-major, as three.js keeps it) from turns about x, y, z (degrees, in that order) and a move. */
export function poseOf([ax, ay, az], [tx, ty, tz]) {
  const [a, b, c] = [ax, ay, az].map((v) => (v * Math.PI) / 180)
  const Rx = [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)]
  const Ry = [Math.cos(b), 0, -Math.sin(b), 0, 1, 0, Math.sin(b), 0, Math.cos(b)]
  const Rz = [Math.cos(c), Math.sin(c), 0, -Math.sin(c), Math.cos(c), 0, 0, 0, 1]
  // 3 × 3 column-major products: Rz · Ry · Rx.
  const mul = (A, B) => {
    const out = new Array(9).fill(0)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[j * 3 + i] += A[k * 3 + i] * B[j * 3 + k]
    return out
  }
  const R = mul(Rz, mul(Ry, Rx))
  return [R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, tx, ty, tz, 1]
}

/** Points moved by a pose: new arrays. */
export function moved({ positions, normals, count, ...rest }, m) {
  const P = new Float32Array(count * 3)
  const N = normals ? new Float32Array(count * 3) : null
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]
    P[3 * i] = m[0] * x + m[4] * y + m[8] * z + m[12]
    P[3 * i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
    P[3 * i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    if (N) {
      const [a, b, c] = [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]]
      N[3 * i] = m[0] * a + m[4] * b + m[8] * c
      N[3 * i + 1] = m[1] * a + m[5] * b + m[9] * c
      N[3 * i + 2] = m[2] * a + m[6] * b + m[10] * c
    }
  }
  return { ...rest, positions: P, normals: N, count }
}

/**
 * A part among marker blocks, as a scanner tracking markers sees it (CLEANUP.md K7): `blocks` cubes `size` mm across
 * in a ring `ring` mm from the part's middle, each turned about the vertical and standing on a black mat that did not
 * scan (their undersides unseen); the first `chain` of them side by side, joined by a strip of the mat that did scan,
 * so that piece outnumbers the part. No table. Labels: the part's, LABEL.block for the blocks and the mat strip.
 * Returns a cloud as rawCloud's, truth: { blocks: [centre …] }.
 */
export function blockScene(part, { spacing = 0.4, seed = 1, noise = 0.02, blocks = 4, chain = 2, size = 25, ring = 60 } = {}) {
  const r = rng(seed)
  const s = sampleSurface(part, spacing, seed)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const p of s.points) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], p[a])
    max[a] = Math.max(max[a], p[a])
  }
  const b = builder()
  const jitter = (p, n) => {
    const e = r.gauss() * noise
    return [p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e]
  }
  s.points.forEach((p, i) => {
    const n = s.normals[i]
    if (n[2] < -0.9 && p[2] < min[2] + 1e-6) return
    b.add(jitter(p, n), [150, 150, 154], LABEL.part, n)
  })
  const mid = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]
  const cube = sampleSurface({ box: { min: [-size / 2, -size / 2, 0], max: [size / 2, size / 2, size] } }, spacing, seed + 2)
  const centres = []
  for (let k = 0; k < blocks; k++) {
    // The chained ones side by side (a block and a half apart), the rest round the ring.
    const a = k < chain ? 0 : (2 * Math.PI * (k - chain + 1)) / (blocks - chain + 1)
    const c = [mid[0] + ring * Math.cos(a) + (k < chain ? k * 1.6 * size : 0), mid[1] + ring * Math.sin(a), min[2]]
    centres.push(c)
    const m = poseOf([0, 0, r() * 90], c)
    const placed = moved({ positions: Float32Array.from(cube.points.flat()), normals: Float32Array.from(cube.normals.flat()), count: cube.points.length }, m)
    for (let i = 0; i < placed.count; i++) {
      const n = [placed.normals[3 * i], placed.normals[3 * i + 1], placed.normals[3 * i + 2]]
      if (n[2] < -0.9) continue
      b.add(jitter([placed.positions[3 * i], placed.positions[3 * i + 1], placed.positions[3 * i + 2]], n), [20, 20, 22], LABEL.block, n)
    }
  }
  if (chain > 1) {
    // The mat strip under the chained blocks and out past them, where it scanned.
    const x0 = centres[0][0] - size
    const x1 = centres[chain - 1][0] + size
    const y = centres[0][1]
    for (let x = x0; x <= x1; x += spacing) {
      for (let yy = y - size * 0.6; yy <= y + size * 0.6; yy += spacing) {
        const p = [x + (r() - 0.5) * spacing * 0.6, yy + (r() - 0.5) * spacing * 0.6, min[2]]
        if (centres.slice(0, chain).some((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) < size * 0.5)) continue
        b.add(jitter(p, [0, 0, 1]), [30, 30, 30], LABEL.block, [0, 0, 1])
      }
    }
  }
  return b.done({ truth: { blocks: centres } })
}

/**
 * A part scanned in two pieces, as a part turned over between passes: the first sees its top and sides, the second
 * its underside and sides (an overlap on the sides), moved by `pose` as the scanner put it. Returns
 * { pieces: [cloud, cloud], pose } — the second piece back in place is pose's inverse applied to it.
 */
export function rawPieces(part, { spacing = 0.4, seed = 1, noise = 0.02, pose = poseOf([180, 0, 30], [5, -12, 40]) } = {}) {
  const r = rng(seed)
  const s = sampleSurface(part, spacing, seed)
  const piece = (keep) => {
    const b = builder()
    s.points.forEach((p, i) => {
      const n = s.normals[i]
      if (!keep(n)) return
      const e = r.gauss() * noise
      b.add([p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e], [150, 150, 154], LABEL.part, n)
    })
    return b.done()
  }
  const top = piece((n) => n[2] > -0.3)
  const under = moved(piece((n) => n[2] < 0.3), pose)
  return { pieces: [top, under], pose }
}

/**
 * A part scanned from several sides (CLEANUP.md phase 3): one scan for each direction looked from, each the surface
 * facing it (and a little past side-on, as a scanner sees), moved by its pose as the scanner put it. Returns
 * { scans: [cloud …], poses } — a scan back in place is its pose's inverse applied to it.
 */
export function rawViews(part, dirs, poses, { spacing = 0.4, seed = 1, noise = 0.02, past = 0.2 } = {}) {
  const r = rng(seed)
  const s = sampleSurface(part, spacing, seed)
  const scans = dirs.map((d, k) => {
    const l = Math.hypot(...d)
    const b = builder()
    s.points.forEach((p, i) => {
      const n = s.normals[i]
      if ((n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / l < -past) return
      const e = r.gauss() * noise
      b.add([p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e], [150, 150, 154], LABEL.part, n)
    })
    return moved(b.done(), poses[k])
  })
  return { scans, poses }
}

/** A cloud as a binary PLY: x y z, its normals if asked, red green blue where it has colours. */
export function writeCloudPly(file, { positions, colors, normals, count }, { withNormals = false } = {}) {
  const props = ['property float x', 'property float y', 'property float z']
  if (withNormals && normals) props.push('property float nx', 'property float ny', 'property float nz')
  if (colors) props.push('property uchar red', 'property uchar green', 'property uchar blue')
  const head = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\n${props.join('\n')}\nend_header\n`, 'latin1')
  const stride = 12 + (withNormals && normals ? 12 : 0) + (colors ? 3 : 0)
  const body = Buffer.alloc(count * stride)
  for (let i = 0; i < count; i++) {
    let o = i * stride
    for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(positions[3 * i + a], o)
    if (withNormals && normals) for (let a = 0; a < 3; a++, o += 4) body.writeFloatLE(normals[3 * i + a], o)
    if (colors) for (let a = 0; a < 3; a++) body[o++] = colors[3 * i + a]
  }
  fs.writeFileSync(file, Buffer.concat([head, body]))
}
