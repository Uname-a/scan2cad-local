// SPDX-License-Identifier: AGPL-3.0-only
// Triangles of a cleanup's mesh selected (STUDIO.md W11), shared by the page and the service: the page finds them on the
// mesh it shows, to light them at once; a step keeps what was drawn, never triangle numbers, and the service finds them
// again by the same code (cloud/triangles.js) on the mesh as the steps before it leave it.
//
// A selection is a shape as the points have it (cloud/select.js): screen, sphere (a brush's dab), box, plane, all, many,
// invert, shown (only its plane counts: a mesh is of no scan in particular), and
// - { kind: 'piece', point } — every triangle joined to the one nearest the point, corner to corner
// - { kind: 'grow' | 'shrink', of, rings, times? } — a selection with so many rings of neighbours added, or taken off its
//   edge; and that so many times over (once by default)
// - { kind: 'row', of, then } — very many steps, one on another (clean/selectrow.js)
//
// A triangle is in a shape when its middle is: each is then on one side of any line drawn, whichever way it lies, and
// two shapes that meet leave none out between them, as they would were all three corners asked for.

import { alike, stepsOf } from '../clean/selectrow.js'
import { eachNear } from './meshtree.js'
import { planeThrough } from './plane3.js'
import { project, shapeTest } from './shapes.js'

/** A click this near a mesh (mm) is on it. */
const ON_MESH = 5
/** A triangle leaning away from the eye by no more than this (the cosine) counts as facing it: noise at a slant. */
const FACING = -0.25

/** A binary STL's corners (an ArrayBuffer), nine numbers a triangle. */
export function stlTriangles(file) {
  const v = new DataView(file)
  const n = file.byteLength >= 84 ? v.getUint32(80, true) : -1
  if (n < 0 || 84 + 50 * n !== file.byteLength) throw new Error('The mesh’s file is not a binary STL.')
  const P = new Float32Array(9 * n)
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) P[9 * t + k] = v.getFloat32(96 + 50 * t + 4 * k, true)
  return P
}

/**
 * A mesh to select on: positions, nine numbers a triangle, as an STL has them. What a selection needs of it is made as
 * asked. tree: one of its triangles (meshtree.js), where many selections are coming; without it every triangle is tried.
 */
export function pickMesh(positions) {
  const count = Math.floor(positions.length / 9)
  let middles = null
  let corners = null
  let pieces = null
  return {
    count,
    positions,
    tree: null,
    /** { at: each triangle's middle, reach: its furthest corner from it }. */
    get middles() {
      return (middles ??= middlesOf(positions, count))
    },
    /** Each corner's vertex: corners at the very same place are one; and a corner at each vertex. */
    get corners() {
      return (corners ??= weld(positions))
    },
    /** Each triangle's piece, by a number. */
    get pieces() {
      return (pieces ??= piecesOf(this.corners, count))
    },
  }
}

function middlesOf(P, n) {
  const at = new Float32Array(3 * n)
  const reach = new Float32Array(n)
  for (let t = 0; t < n; t++) {
    const o = 9 * t
    const x = (P[o] + P[o + 3] + P[o + 6]) / 3
    const y = (P[o + 1] + P[o + 4] + P[o + 7]) / 3
    const z = (P[o + 2] + P[o + 5] + P[o + 8]) / 3
    at[3 * t] = x
    at[3 * t + 1] = y
    at[3 * t + 2] = z
    let far = 0
    for (let k = 0; k < 9; k += 3) far = Math.max(far, (P[o + k] - x) ** 2 + (P[o + k + 1] - y) ** 2 + (P[o + k + 2] - z) ** 2)
    reach[t] = Math.sqrt(far)
  }
  return { at, reach }
}

/** Each corner's vertex number: { of (a number a corner), count, first (the corner each vertex was first met at) }. A table of its own: a mesh may have millions of triangles. */
export function weld(P) {
  const corners = Math.floor(P.length / 3)
  let size = 1024
  while (size < 2 * corners) size *= 2
  const table = new Int32Array(size).fill(-1)
  const of = new Uint32Array(corners)
  // The corner each vertex was first met at.
  const first = new Uint32Array(corners)
  const f = new Float32Array(3)
  const u = new Uint32Array(f.buffer)
  let count = 0
  for (let c = 0; c < corners; c++) {
    // + 0: a zero with a minus sign is the same place.
    f[0] = P[3 * c] + 0
    f[1] = P[3 * c + 1] + 0
    f[2] = P[3 * c + 2] + 0
    let h = Math.imul(u[0], 73856093) ^ Math.imul(u[1], 19349663) ^ Math.imul(u[2], 83492791)
    h = (h ^ (h >>> 15)) & (size - 1)
    let v = table[h]
    while (v >= 0) {
      const o = 3 * first[v]
      if (P[o] === f[0] && P[o + 1] === f[1] && P[o + 2] === f[2]) break
      h = (h + 1) & (size - 1)
      v = table[h]
    }
    if (v < 0) {
      v = count++
      table[h] = v
      first[v] = c
    }
    of[c] = v
  }
  return { of, count, first: first.slice(0, count) }
}

function piecesOf({ of, count }, n) {
  const up = new Uint32Array(count)
  for (let v = 0; v < count; v++) up[v] = v
  const root = (v) => {
    while (up[v] !== v) {
      up[v] = up[up[v]]
      v = up[v]
    }
    return v
  }
  for (let t = 0; t < n; t++) {
    const a = root(of[3 * t])
    for (let k = 1; k < 3; k++) up[root(of[3 * t + k])] = a
  }
  const label = new Uint32Array(n)
  for (let t = 0; t < n; t++) label[t] = root(of[3 * t])
  return label
}

/** The square of a point's distance from a triangle, its nine numbers from o on. */
export function distance2(P, o, px, py, pz) {
  const abx = P[o + 3] - P[o]
  const aby = P[o + 4] - P[o + 1]
  const abz = P[o + 5] - P[o + 2]
  const acx = P[o + 6] - P[o]
  const acy = P[o + 7] - P[o + 1]
  const acz = P[o + 8] - P[o + 2]
  const apx = px - P[o]
  const apy = py - P[o + 1]
  const apz = pz - P[o + 2]
  const bb = abx * abx + aby * aby + abz * abz
  const cc = acx * acx + acy * acy + acz * acz
  const bc = abx * acx + aby * acy + abz * acz
  const pb = apx * abx + apy * aby + apz * abz
  const pc = apx * acx + apy * acy + apz * acz
  const off = (s, t) => (apx - s * abx - t * acx) ** 2 + (apy - s * aby - t * acy) ** 2 + (apz - s * abz - t * acz) ** 2
  const det = bb * cc - bc * bc
  if (det > 1e-20) {
    const s = (cc * pb - bc * pc) / det
    const t = (bb * pc - bc * pb) / det
    if (s >= 0 && t >= 0 && s + t <= 1) return off(s, t)
  }
  // Else on one of its sides.
  const clamp = (v) => (v > 0 ? (v < 1 ? v : 1) : 0)
  const s = bb > 0 ? clamp(pb / bb) : 0
  const t = cc > 0 ? clamp(pc / cc) : 0
  const aa = bb + cc - 2 * bc
  const r = aa > 0 ? clamp((bb - bc - pb + pc) / aa) : 0
  return Math.min(off(s, 0), off(0, t), off(1 - r, r))
}

/** The triangle nearest a place, or -1 with none within `within` mm. */
export function nearestTriangle(mesh, [x, y, z], within = ON_MESH) {
  const { at, reach } = mesh.middles
  let best = -1
  let d2 = within * within
  if (mesh.tree) {
    eachNear(mesh.tree, x, y, z, within, (t) => {
      const d = distance2(mesh.positions, 9 * t, x, y, z)
      // Of two as near, the first in the mesh, as below.
      if (!(d < d2 || (d === d2 && (best < 0 || t < best)))) return
      best = t
      d2 = d
      return d2
    })
    return best
  }
  for (let t = 0; t < mesh.count; t++) {
    const m = (at[3 * t] - x) ** 2 + (at[3 * t + 1] - y) ** 2 + (at[3 * t + 2] - z) ** 2
    if (m > (Math.sqrt(d2) + reach[t]) ** 2) continue
    const d = distance2(mesh.positions, 9 * t, x, y, z)
    if (d < d2 || (best < 0 && d <= d2)) {
      best = t
      d2 = d
    }
  }
  return best
}

/**
 * The triangles in a shape on screen that are seen: { matrix, viewport } the camera. Those not allowed hide nothing.
 * A picture of the mesh is made at half the view's size, each pixel its nearest surface. A triangle is seen where its
 * middle lies on that surface (within six pixels' width, as the points', and what the surface falls away by across a pixel) and it
 * faces the eye; one that shows its back is taken only where a back is what the pixel shows, as in a mesh open at the
 * top and looked into: the far side of a thin wall is not. Last, one in the shape left out in the midst of those taken
 * (all its corners theirs) is taken too: noise turned from the eye, that would stay behind as a crumb in the hole.
 */
function seenIn(mesh, sel, inside, mask, allow) {
  const P = mesh.positions
  const { at } = mesh.middles
  // As numbers of one kind: an array that came in a message mixes whole numbers with others, and is read slowly.
  const m = Float64Array.from(sel.matrix)
  const [W, H] = sel.viewport.map((v) => Math.max(8, Math.round(v / 2)))
  const rowLen = (r) => Math.hypot(m[r], m[4 + r], m[8 + r])
  // As cloud/select.js: the distance along the view (clip w) in mm, and a pixel's width at distance 1, or anywhere.
  const perspective = rowLen(3) > 1e-12
  const pixel = 2 / (H * (perspective ? rowLen(1) / rowLen(3) : rowLen(1)))
  const zScale = rowLen(2) || 1
  const away = (x, y, z, depth) => (perspective ? m[3] * x + m[7] * y + m[11] * z + m[15] : depth / zScale)
  const near = new Float32Array(W * H).fill(Infinity)
  const back = new Uint8Array(W * H)
  // Each vertex on the picture, once: x, y and how far off, side by side, for a triangle's corners to be looked up in.
  const { of, count, first } = mesh.corners
  const on = new Float64Array(3 * count)
  const behind = new Uint8Array(count)
  const q = new Float64Array(3)
  for (let v = 0; v < count; v++) {
    const o = 3 * first[v]
    if (!project(m, P[o], P[o + 1], P[o + 2], q)) {
      behind[v] = 1
      continue
    }
    on[3 * v] = ((q[0] + 1) / 2) * W
    on[3 * v + 1] = ((q[1] + 1) / 2) * H
    on[3 * v + 2] = away(P[o], P[o + 1], P[o + 2], q[2])
  }
  // Each triangle's side: 1 its front to the eye, 2 its back or edge on; 0 not in the picture.
  const side = new Uint8Array(mesh.count)
  for (let t = 0; t < mesh.count; t++) {
    if (allow && !allow[t]) continue
    const a = 3 * of[3 * t]
    const b = 3 * of[3 * t + 1]
    const c = 3 * of[3 * t + 2]
    if (behind[a / 3] || behind[b / 3] || behind[c / 3]) continue
    const X0 = on[a]
    const Y0 = on[a + 1]
    const X1 = on[b]
    const Y1 = on[b + 1]
    const X2 = on[c]
    const Y2 = on[c + 1]
    const area = (X1 - X0) * (Y2 - Y0) - (X2 - X0) * (Y1 - Y0)
    side[t] = area > 0 ? 1 : 2
    // The pixels whose middle is in it.
    const x0 = Math.max(0, Math.ceil(Math.min(X0, X1, X2) - 0.5))
    const x1 = Math.min(W - 1, Math.floor(Math.max(X0, X1, X2) - 0.5))
    if (x1 < x0 || !area) continue
    const y0 = Math.max(0, Math.ceil(Math.min(Y0, Y1, Y2) - 0.5))
    const y1 = Math.min(H - 1, Math.floor(Math.max(Y0, Y1, Y2) - 0.5))
    if (y1 < y0) continue
    const D0 = on[a + 2]
    const D1 = on[b + 2]
    const D2 = on[c + 2]
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cx = x + 0.5
        const cy = y + 0.5
        const wb = ((cx - X0) * (Y2 - Y0) - (X2 - X0) * (cy - Y0)) / area
        const wc = ((X1 - X0) * (cy - Y0) - (cx - X0) * (Y1 - Y0)) / area
        const wa = 1 - wb - wc
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
        // Across a triangle seen in perspective it is one over the distance that runs evenly.
        const d = perspective ? 1 / (wa / D0 + wb / D1 + wc / D2) : wa * D0 + wb * D1 + wc * D2
        const k = y * W + x
        if (d < near[k]) {
          near[k] = d
          back[k] = area < 0 ? 1 : 0
        }
      }
    }
  }
  const drawn = new Uint8Array(mesh.count)
  for (let t = 0; t < mesh.count; t++) {
    if (allow && !allow[t]) continue
    const x = at[3 * t]
    const y = at[3 * t + 1]
    const z = at[3 * t + 2]
    if (!project(m, x, y, z, q) || q[2] < -1 || q[2] > 1 || !inside(q[0], q[1])) continue
    drawn[t] = 1
    const px = Math.floor(((q[0] + 1) / 2) * W)
    const py = Math.floor(((q[1] + 1) / 2) * H)
    if (!side[t] || px < 0 || py < 0 || px >= W || py >= H) continue
    const k = py * W + px
    const d = away(x, y, z, q[2])
    const width = pixel * (perspective ? d : 1)
    // Most are plainly seen, or plainly not: its corners are looked at only for one in between, or turned away.
    const far = d - near[k] - 6 * width
    if (far > 15.001 * width) continue
    if (far <= 0 && (side[t] === 1 || back[k])) {
      mask[t] = 1
      continue
    }
    const a = 3 * of[3 * t]
    const b = 3 * of[3 * t + 1]
    const c = 3 * of[3 * t + 2]
    const ax = on[b] - on[a]
    const ay = on[b + 1] - on[a + 1]
    const bx = on[c] - on[a]
    const by = on[c + 1] - on[a + 1]
    const area = ax * by - bx * ay
    const da = on[b + 2] - on[a + 2]
    const db = on[c + 2] - on[a + 2]
    // How much further off it is a pixel on, at most as a surface nearly edge on.
    const falls = area ? Math.min(20 * width, (Math.abs(da * by - db * ay) + Math.abs(db * ax - da * bx)) / Math.abs(area)) : 20 * width
    if (d > near[k] + 6 * width + 0.75 * falls) continue
    const o = 9 * t
    const ux = P[o + 3] - P[o]
    const uy = P[o + 4] - P[o + 1]
    const uz = P[o + 5] - P[o + 2]
    const wx = P[o + 6] - P[o]
    const wy = P[o + 7] - P[o + 1]
    const wz = P[o + 8] - P[o + 2]
    const full = Math.sqrt((uy * wz - uz * wy) ** 2 + (uz * wx - ux * wz) ** 2 + (ux * wy - uy * wx) ** 2)
    if (area * width * width >= FACING * full || back[k]) mask[t] = 1
  }
  const theirs = new Uint8Array(count)
  for (let t = 0; t < mesh.count; t++) if (mask[t]) for (let k = 0; k < 3; k++) theirs[of[3 * t + k]] = 1
  for (let t = 0; t < mesh.count; t++) if (drawn[t] && theirs[of[3 * t]] && theirs[of[3 * t + 1]] && theirs[of[3 * t + 2]]) mask[t] = 1
}

/** The triangles on the side of a plane its normal points to; those on it too with `on`. */
function beyond(mesh, point, normal, mask, on) {
  const { at } = mesh.middles
  for (let t = 0; t < mesh.count; t++) {
    const s = (at[3 * t] - point[0]) * normal[0] + (at[3 * t + 1] - point[1]) * normal[1] + (at[3 * t + 2] - point[2]) * normal[2]
    if (s > 0 || (on && s === 0)) mask[t] = 1
  }
}

/** How many rings a grown or shrunk selection is of, in all. */
const ringsOf = (sel) => (sel.rings ?? 1) * (sel.times ?? 1)

/** Rings of neighbours (corner to corner) added to a mask, or taken off its edge, until none is left to change. */
function rings(mesh, mask, add, many) {
  for (let k = 0; k < many && ring(mesh, mask, add); k++);
}

/** One of them; whether it changed any. */
function ring(mesh, mask, add) {
  const { of, count } = mesh.corners
  const touched = new Uint8Array(count)
  const want = add ? 1 : 0
  for (let t = 0; t < mesh.count; t++) if (mask[t] === want) for (let k = 0; k < 3; k++) touched[of[3 * t + k]] = 1
  let changed = false
  for (let t = 0; t < mesh.count; t++) if (mask[t] !== want && (touched[of[3 * t]] || touched[of[3 * t + 1]] || touched[of[3 * t + 2]])) {
    mask[t] = want
    changed = true
  }
  return changed
}

function fill(mesh, sel, mask, allow) {
  const n = mesh.count
  switch (sel.kind) {
    case 'all':
      mask.fill(1)
      return
    case 'screen': {
      const inside = shapeTest(sel)
      if (sel.through === false) return seenIn(mesh, sel, inside, mask, allow)
      const { at } = mesh.middles
      const m = Float64Array.from(sel.matrix)
      const q = new Float64Array(3)
      for (let t = 0; t < n; t++) if (project(m, at[3 * t], at[3 * t + 1], at[3 * t + 2], q) && q[2] >= -1 && q[2] <= 1 && inside(q[0], q[1])) mask[t] = 1
      return
    }
    case 'box': {
      const { at } = mesh.middles
      for (let t = 0; t < n; t++) if ([0, 1, 2].every((a) => at[3 * t + a] >= sel.min[a] && at[3 * t + a] <= sel.max[a])) mask[t] = 1
      return
    }
    case 'sphere': {
      // A dab of the brush: the triangles whose middle is in it, and one larger than the brush where it is painted on.
      const { at, reach } = mesh.middles
      const [x, y, z] = sel.centre
      const r2 = sel.radius * sel.radius
      const near = sel.radius / 4
      const dab = (t) => {
        const d = (at[3 * t] - x) ** 2 + (at[3 * t + 1] - y) ** 2 + (at[3 * t + 2] - z) ** 2
        if (d <= r2 || (d <= (reach[t] + near) ** 2 && distance2(mesh.positions, 9 * t, x, y, z) <= near * near)) mask[t] = 1
      }
      if (mesh.tree) eachNear(mesh.tree, x, y, z, sel.radius, dab)
      else for (let t = 0; t < n; t++) dab(t)
      return
    }
    case 'plane': {
      const p = sel.through ? planeThrough(sel.through, sel.flip === true) : sel
      if (p.error) throw new Error('These three places set no plane.')
      return beyond(mesh, p.point, p.normal, mask, false)
    }
    case 'piece': {
      const at = nearestTriangle(mesh, sel.point)
      if (at < 0) return
      const label = mesh.pieces
      for (let t = 0; t < n; t++) if (label[t] === label[at]) mask[t] = 1
      return
    }
    case 'grow':
    case 'shrink':
      mask.set(pickTriangles(mesh, sel.of))
      rings(mesh, mask, sel.kind === 'grow', ringsOf(sel))
      return
    case 'row':
      mask.set(pickTriangles(mesh, sel.of))
      for (const s of sel.then) stepOnto(mesh, mask, s)
      return
    case 'many':
      sel.parts.forEach((p, k) => {
        // A brush's dabs, one over another in the same mask: a stroke has hundreds.
        if (sel.op !== 'and' && p.kind === 'sphere' && !p.invert && !p.shown) return fill(mesh, p, mask, null)
        const part = pickTriangles(mesh, p)
        if (k === 0) mask.set(part)
        else if (sel.op === 'and') for (let t = 0; t < n; t++) mask[t] &= part[t]
        else for (let t = 0; t < n; t++) mask[t] |= part[t]
      })
      return
    default:
      throw new Error(`Not a selection of a mesh’s triangles: ${sel.kind}`)
  }
}

/** One step of a row (clean/selectrow.js) onto the triangles all before it took. */
function stepOnto(mesh, mask, step) {
  if (step.kind !== 'many') rings(mesh, mask, step.kind === 'grow', ringsOf(step))
  else for (const p of step.parts) {
    if (step.op !== 'and' && p.kind === 'sphere' && !p.invert && !p.shown) {
      fill(mesh, p, mask, null)
      continue
    }
    const part = pickTriangles(mesh, p)
    if (step.op === 'and') for (let t = 0; t < mask.length; t++) mask[t] &= part[t]
    else for (let t = 0; t < mask.length; t++) mask[t] |= part[t]
  }
  turned(mesh, mask, step, allowed(mesh, step))
}

/** The triangles not hidden as a selection was made, a byte a triangle; null for all of them. */
function allowed(mesh, sel) {
  if (!sel.shown?.plane) return null
  const allow = new Uint8Array(mesh.count)
  beyond(mesh, sel.shown.plane.point, sel.shown.plane.normal, allow, true)
  return allow
}

/** A mask turned round where the selection is, then less what was hidden. */
function turned(mesh, mask, sel, allow) {
  if (sel.invert) for (let t = 0; t < mesh.count; t++) mask[t] ^= 1
  if (allow) for (let t = 0; t < mesh.count; t++) mask[t] &= allow[t]
}

/** The triangles a selection takes: a byte a triangle, 1 where it is in. */
export function pickTriangles(mesh, sel) {
  const mask = new Uint8Array(mesh.count)
  const allow = allowed(mesh, sel)
  fill(mesh, sel, mask, allow)
  turned(mesh, mask, sel, allow)
  return mask
}

/**
 * The same, with the selection last made ({ sel, mask }, kept by the caller) counted from where a shape only joins it:
 * twenty shapes drawn one after another are then each looked for once.
 */
export function pickAgain(mesh, sel, last) {
  if (last?.sel === sel) return last.mask
  const was = last?.sel
  // A row (clean/selectrow.js) that goes on from it: only the steps added since.
  if (was && sel.kind === 'row' && !sel.invert && !sel.shown) {
    const [a, b] = [stepsOf(was), stepsOf(sel)]
    const same = (x, y) => x === y || JSON.stringify(x) === JSON.stringify(y)
    let from = same(a.of, b.of) && a.then.length <= b.then.length ? a.then.findIndex((s, k) => !same(s, b.then[k])) : 0
    if (from < 0) from = a.then.length
    // Its last Grow or Shrink pressed again is counted into it: only the rings it did not have.
    const more = from === a.then.length - 1 && alike(a.then[from], b.then[from]) ? ringsOf(b.then[from]) - ringsOf(a.then[from]) : 0
    if (from && (from === a.then.length || more > 0)) {
      const mask = last.mask.slice()
      if (more > 0) rings(mesh, mask, b.then[from++].kind === 'grow', more)
      for (const s of b.then.slice(from)) stepOnto(mesh, mask, s)
      return mask
    }
  }
  // Grown, shrunk or turned round: from what it was, not looked for again.
  if (was && !sel.shown && (sel.kind === 'grow' || sel.kind === 'shrink') && !sel.invert) {
    // Or once more of the same: only the rings it did not have.
    const had = sel.of === was ? 0 : was.kind === sel.kind && was.of === sel.of && !was.invert && !was.shown ? ringsOf(was) : Infinity
    if (had <= ringsOf(sel)) {
      const mask = last.mask.slice()
      rings(mesh, mask, sel.kind === 'grow', ringsOf(sel) - had)
      return mask
    }
  }
  if (was && !sel.shown && sel.kind === 'many' && sel.invert && sel.parts.length === 1 && sel.parts[0] === was) return last.mask.map((v) => v ^ 1)
  if (was && sel.kind === 'many' && !sel.invert && !sel.shown && sel.parts.length > 1) {
    const op = sel.op ?? 'or'
    const longer = was.kind === 'many' && (was.op ?? 'or') === op && !was.invert && !was.shown && was.parts.length === sel.parts.length - 1 && was.parts.every((p, k) => p === sel.parts[k])
    if (longer || (sel.parts.length === 2 && sel.parts[0] === was)) {
      const mask = last.mask.slice()
      const part = pickTriangles(mesh, sel.parts.at(-1))
      if (op === 'and') for (let t = 0; t < mask.length; t++) mask[t] &= part[t]
      else for (let t = 0; t < mask.length; t++) mask[t] |= part[t]
      return mask
    }
  }
  return pickTriangles(mesh, sel)
}
