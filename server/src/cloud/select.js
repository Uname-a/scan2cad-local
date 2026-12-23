// SPDX-License-Identifier: AGPL-3.0-only
// Selections on a cloud, applied to every point it has (CLEANUP.md K3, K9).
// The 3D view shows a sample; what is drawn on it is sent as its shape and
// the camera it was drawn through, and made here into a mask over all the
// points, so a lasso means the same on 20 million points as on the half
// million the view holds. A selection is kept as its shape, never as point
// numbers: a step that changes before it does not leave it pointing at the
// wrong points.
//
// A selection is one of:
// - { kind: 'screen', shape: 'rect' | 'polygon', points: [[x, y] …] (in the
//   view's normalised device coordinates, −1 … 1, y up), matrix: the camera's
//   projection × view (16 numbers, column-major as three.js keeps them),
//   through: true (everything inside the shape, front and back) or false (only
//   what is seen), viewport: [width, height] in pixels (for "seen") }
// - { kind: 'box', min: [x, y, z], max: [x, y, z] }
// - { kind: 'sphere', centre: [x, y, z], radius }
// - { kind: 'plane', point: [x, y, z], normal: [x, y, z] } — the side the normal points to
// - { kind: 'plane', through: [a, b, c], flip } — the plane through three markers (CLEANUP.md K66), the side its normal
//   (b − a) × (c − a) points to, turned round with flip; refused where they are too close or in a line (plane3.js)
// - { kind: 'scan', scan: k } — every point of one of the job's scans
// - { kind: 'piece', point: [x, y, z] } — the piece the point is in, the base taken out first (clusters.js)
// - { kind: 'item', point: [x, y, z] } — the item the point is on, whole: its piece with what only hangs off it cut
//   away at the crease where they meet (a strip of table, a sheet of flare, a clamp), the strands off its open edges
//   left out (item.js, CLEANUP.md K64)
// - { kind: 'connected', point: [x, y, z], gap? } — the piece the point nearest it is in (its points within gap of
//   each other, mm; four times the spacing by default)
// - { kind: 'grow', of: selection, by } and { kind: 'shrink', of: selection, by } — a selection with every point
//   within by (mm) of it added, or with every point within by of what it leaves out taken off
// - { kind: 'all' }
// and may carry invert: true. { kind: 'many', parts: [selection …], op: 'or' | 'and' } joins several.
//
// Any of them may also carry shown: { scans?: [k …], plane?: { point, normal } } (STUDIO.md W10): what the view showed
// as it was made. Only points of those scans, on the side of the plane its normal points to, can be in it, inverted or
// not; and in a shape on screen that takes only what is seen, what was not shown hides nothing behind it. Kept with
// the selection, so a step replays the same; without it every point counts, as before.

import { Grid, spacingOf } from './grid.js'
import { baseMask, components, pieceAt, scorePieces } from './clusters.js'
import { itemMask } from './item.js'
import { planeThrough, planeWhy } from '../../public/clean/plane3.js'

const finite = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(Number(x)))
const MAX_POLYGON = 4096

/** What was shown as a selection was made, checked: { scans?, plane? }, or null where nothing was hidden. */
function checkShown(shown) {
  if (shown === undefined || shown === null) return null
  if (typeof shown !== 'object') throw new Error('What is shown: the scans’ numbers, a plane, or both.')
  const out = {}
  if (shown.scans !== undefined && shown.scans !== null) {
    if (!Array.isArray(shown.scans) || shown.scans.length > 256 || !shown.scans.every((k) => Number.isInteger(k) && k >= 0 && k <= 255)) throw new Error('The scans shown are a list of their numbers.')
    out.scans = [...new Set(shown.scans)].sort((a, b) => a - b)
  }
  if (shown.plane !== undefined && shown.plane !== null) {
    if (!finite(shown.plane.point, 3) || !finite(shown.plane.normal, 3)) throw new Error('The plane that hides needs a point and a normal.')
    const n = shown.plane.normal.map(Number)
    const l = Math.hypot(...n)
    if (!(l > 0)) throw new Error('A plane’s normal cannot be zero.')
    out.plane = { point: shown.plane.point.map(Number), normal: n.map((v) => v / l) }
  }
  return out.scans || out.plane ? out : null
}

/** The selection checked and made plain numbers; throws on anything it cannot be. */
export function checkSelection(sel, depth = 0) {
  if (!sel || typeof sel !== 'object') throw new Error('A selection is needed.')
  const out = checkKind(sel, depth)
  const shown = checkShown(sel.shown)
  return shown ? { ...out, shown } : out
}

function checkKind(sel, depth) {
  const invert = sel.invert === true
  switch (sel.kind) {
    case 'all':
      return { kind: 'all', invert }
    case 'scan':
      if (!Number.isInteger(sel.scan) || sel.scan < 0 || sel.scan > 255) throw new Error('A scan selection names a scan by its number.')
      return { kind: 'scan', scan: sel.scan, invert }
    case 'box':
      if (!finite(sel.min, 3) || !finite(sel.max, 3)) throw new Error('A box needs its lowest and highest corners.')
      return { kind: 'box', min: sel.min.map(Number), max: sel.max.map(Number), invert }
    case 'sphere':
      if (!finite(sel.centre, 3) || !(Number(sel.radius) > 0)) throw new Error('A sphere needs its centre and a radius over 0.')
      return { kind: 'sphere', centre: sel.centre.map(Number), radius: Number(sel.radius), invert }
    case 'plane': {
      // Through three markers (K66): the plane they set, kept with them so the step can be changed afterwards.
      if (sel.through !== undefined && sel.through !== null) {
        const p = planeThrough(sel.through, sel.flip === true)
        if (p.error) throw new Error(planeWhy(p))
        return { kind: 'plane', point: p.point, normal: p.normal, through: p.through, flip: p.flip, invert }
      }
      if (!finite(sel.point, 3) || !finite(sel.normal, 3)) throw new Error('A plane needs a point and a normal.')
      const n = sel.normal.map(Number)
      const l = Math.hypot(...n)
      if (!(l > 0)) throw new Error('A plane’s normal cannot be zero.')
      return { kind: 'plane', point: sel.point.map(Number), normal: n.map((v) => v / l), invert }
    }
    case 'screen': {
      if (!['rect', 'polygon'].includes(sel.shape)) throw new Error('A shape on screen is a rect or a polygon.')
      if (!finite(sel.matrix, 16)) throw new Error('A shape on screen needs the camera it was drawn through.')
      const pts = Array.isArray(sel.points) ? sel.points : []
      if (pts.length > MAX_POLYGON || !pts.every((p) => finite(p, 2))) throw new Error('A shape on screen is its corners, x and y each.')
      if (sel.shape === 'rect' ? pts.length !== 2 : pts.length < 3) throw new Error(sel.shape === 'rect' ? 'A rect is two corners.' : 'A polygon has three corners at least.')
      const through = sel.through !== false
      if (!through && !finite(sel.viewport, 2)) throw new Error('Only what is seen needs the view’s size.')
      return { kind: 'screen', shape: sel.shape, points: pts.map((p) => p.map(Number)), matrix: sel.matrix.map(Number), through, viewport: through ? null : sel.viewport.map((v) => Math.max(16, Math.min(8192, Math.round(Number(v))))), invert }
    }
    case 'piece':
      if (!finite(sel.point, 3)) throw new Error('A piece is chosen by a point on it.')
      return { kind: 'piece', point: sel.point.map(Number), invert }
    case 'item':
      if (!finite(sel.point, 3)) throw new Error('An item is chosen by a point on it.')
      return { kind: 'item', point: sel.point.map(Number), invert }
    case 'connected':
      if (!finite(sel.point, 3)) throw new Error('A piece is chosen by a point on it.')
      if (sel.gap !== undefined && sel.gap !== null && !(Number(sel.gap) > 0 && Number(sel.gap) <= 50)) throw new Error('A piece’s gap: over 0, at most 50 mm.')
      return { kind: 'connected', point: sel.point.map(Number), gap: sel.gap ? Number(sel.gap) : null, invert }
    case 'grow':
    case 'shrink':
      if (depth > 40) throw new Error('Selections nested too deep.')
      if (!(Number(sel.by) > 0 && Number(sel.by) <= 50)) throw new Error('Grow or shrink by over 0, at most 50 mm.')
      return { kind: sel.kind, of: checkSelection(sel.of, depth + 1), by: Number(sel.by), invert }
    case 'many': {
      if (depth > 40) throw new Error('Selections nested too deep.')
      if (!Array.isArray(sel.parts) || !sel.parts.length || sel.parts.length > 64) throw new Error('A joined selection has 1 to 64 parts.')
      return { kind: 'many', op: sel.op === 'and' ? 'and' : 'or', parts: sel.parts.map((p) => checkSelection(p, depth + 1)), invert }
    }
    default:
      throw new Error(`Not a kind of selection: ${sel.kind}`)
  }
}

/** Where a point falls on screen: [x, y, depth] in normalised device coordinates, or null behind the camera. */
function project(m, x, y, z, out) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (!(w > 1e-9)) return false
  out[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w
  out[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
  out[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
  return true
}

/** Whether (x, y) lies inside a polygon (even–odd). */
function inPolygon(poly, x, y) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Cells a side in the grid a polygon is looked up in. */
const POLY_GRID = 512

/**
 * Whether (x, y) lies inside a polygon, quick for a lasso of many corners over millions of points (CLEANUP.md K65): a
 * grid over the polygon's box (within twice the view) marks each cell inside, outside, or on an edge, and only a point
 * in an edge cell, or off the grid, is tested corner by corner.
 */
export function polygonTest(poly) {
  const lx = Math.min(...poly.map((p) => p[0]))
  const hx = Math.max(...poly.map((p) => p[0]))
  const ly = Math.min(...poly.map((p) => p[1]))
  const hy = Math.max(...poly.map((p) => p[1]))
  const exact = (x, y) => x >= lx && x <= hx && y >= ly && y <= hy && inPolygon(poly, x, y)
  if (poly.length < 12 && hx - lx < 4 && hy - ly < 4) return exact
  // The grid: the box, kept within [−2, 2] (twice the view); outside it, the exact test.
  const gx0 = Math.max(lx, -2)
  const gx1 = Math.min(hx, 2)
  const gy0 = Math.max(ly, -2)
  const gy1 = Math.min(hy, 2)
  if (!(gx1 > gx0 && gy1 > gy0)) return exact
  const G = POLY_GRID
  const cw = (gx1 - gx0) / G
  const ch = (gy1 - gy0) / G
  // 0 outside, 1 inside, 2 an edge runs through it (or next to it).
  const cell = new Uint8Array(G * G)
  // Inside or out at each cell's middle, row by row: where the edges cross the row, even–odd.
  const xs = []
  for (let r = 0; r < G; r++) {
    const y = gy0 + (r + 0.5) * ch
    xs.length = 0
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi)
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - gx0) / cw - 0.5))
      const c1 = Math.min(G - 1, Math.floor((xs[k + 1] - gx0) / cw - 0.5))
      for (let c = c0; c <= c1; c++) cell[r * G + c] = 1
    }
  }
  // Every cell an edge passes through, and its neighbours, is tested exactly.
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    let [ax, ay] = poly[j]
    let [bx, by] = poly[i]
    // Only the part of the edge over the grid.
    const steps = Math.ceil(Math.max(Math.abs(bx - ax) / cw, Math.abs(by - ay) / ch) * 2) + 1
    if (steps > 64 * G) {
      // A long edge far past the grid (a line's cut): walk only where it crosses the grid's box.
      const t = clipSegment(ax, ay, bx, by, gx0, gy0, gx1, gy1)
      if (!t) continue
      ;[ax, ay, bx, by] = [ax + (bx - ax) * t[0], ay + (by - ay) * t[0], ax + (bx - ax) * t[1], ay + (by - ay) * t[1]]
    }
    const n = Math.ceil(Math.max(Math.abs(bx - ax) / cw, Math.abs(by - ay) / ch) * 2) + 1
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n
      const y = ay + ((by - ay) * k) / n
      const c = Math.floor((x - gx0) / cw)
      const r = Math.floor((y - gy0) / ch)
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr
        const cc = c + dc
        if (rr >= 0 && rr < G && cc >= 0 && cc < G) cell[rr * G + cc] = 2
      }
    }
  }
  return (x, y) => {
    if (x < gx0 || x >= gx1 || y < gy0 || y >= gy1) return exact(x, y)
    const v = cell[Math.floor((y - gy0) / ch) * G + Math.floor((x - gx0) / cw)]
    return v === 2 ? exact(x, y) : v === 1
  }
}

/** Where a segment crosses a box: [t0, t1] along it, or null where it misses (Liang–Barsky). */
function clipSegment(ax, ay, bx, by, x0, y0, x1, y1) {
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dy = by - ay
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) t0 = Math.max(t0, r)
    else t1 = Math.min(t1, r)
    if (t0 > t1) return null
  }
  return [t0, t1]
}

/**
 * The screen shape's mask: inside the shape, and, unless through, nearest the camera in its pixel's neighbourhood —
 * within a depth tolerance of the nearest point there, so the whole of a seen surface is taken, not only one point
 * per pixel, and nothing behind it. allow: a byte a point, 0 for one not shown, which hides nothing; or null.
 */
function screenMask(sel, cloud, mask, allow = null) {
  const P = cloud.positions
  const n = cloud.count
  const m = sel.matrix
  const q = [0, 0, 0]
  let inside
  if (sel.shape === 'rect') {
    const [[x0, y0], [x1, y1]] = sel.points
    const lx = Math.min(x0, x1)
    const hx = Math.max(x0, x1)
    const ly = Math.min(y0, y1)
    const hy = Math.max(y0, y1)
    inside = (x, y) => x >= lx && x <= hx && y >= ly && y <= hy
  } else {
    inside = polygonTest(sel.points)
  }
  if (sel.through) {
    for (let i = 0; i < n; i++) if (project(m, P[3 * i], P[3 * i + 1], P[3 * i + 2], q) && q[2] >= -1 && q[2] <= 1 && inside(q[0], q[1])) mask[i] = 1
    return
  }
  // Seen only: the nearest distance from the camera in each pixel (at half the view's size, so a point between
  // others' is not missed), the nearest of each pixel's 3 × 3 then a point's yardstick; a point within a tolerance of
  // it is seen. The distance is along the view (clip w for a perspective camera, which grows with it in step, unlike
  // the normalised depth), in mm; the tolerance six of these pixels' width at that distance, so a face seen at a slant
  // is all seen, and a face a few millimetres behind it is not.
  const [W, H] = sel.viewport.map((v) => Math.max(8, Math.round(v / 2)))
  const rowLen = (r) => Math.hypot(m[r], m[4 + r], m[8 + r])
  const perspective = rowLen(3) > 1e-12
  // A pixel's width at distance 1 (perspective) or anywhere (orthographic): 2 / (H × the projection's y scale).
  const yScale = perspective ? rowLen(1) / rowLen(3) : rowLen(1)
  const pixel = 2 / (H * yScale)
  const zScale = rowLen(2) || 1
  const depth = new Float32Array(W * H).fill(Infinity)
  const px = new Int32Array(n).fill(-1)
  const dz = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (allow && !allow[i]) continue
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    if (!project(m, x, y, z, q) || q[2] < -1 || q[2] > 1) continue
    const cx = Math.floor(((q[0] + 1) / 2) * W)
    const cy = Math.floor(((q[1] + 1) / 2) * H)
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue
    const k = cy * W + cx
    const d = perspective ? m[3] * x + m[7] * y + m[11] * z + m[15] : q[2] / zScale
    px[i] = k
    dz[i] = d
    if (d < depth[k]) depth[k] = d
  }
  const near = new Float32Array(W * H).fill(Infinity)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let d = Infinity
      for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) d = Math.min(d, depth[yy * W + xx])
      near[y * W + x] = d
    }
  }
  for (let i = 0; i < n; i++) {
    const k = px[i]
    if (k < 0) continue
    const tol = 6 * pixel * (perspective ? near[k] : 1)
    if (dz[i] > near[k] + tol) continue
    project(m, P[3 * i], P[3 * i + 1], P[3 * i + 2], q)
    if (inside(q[0], q[1])) mask[i] = 1
  }
}

/** The points that were shown: a byte a point. */
function shownMask(shown, cloud) {
  const n = cloud.count
  const P = cloud.positions
  const out = new Uint8Array(n).fill(1)
  if (shown.scans) {
    const on = new Uint8Array(256)
    for (const k of shown.scans) on[k] = 1
    for (let i = 0; i < n; i++) if (!on[cloud.scan ? cloud.scan[i] : 0]) out[i] = 0
  }
  if (shown.plane) {
    const [px, py, pz] = shown.plane.point
    const [nx, ny, nz] = shown.plane.normal
    for (let i = 0; i < n; i++) if ((P[3 * i] - px) * nx + (P[3 * i + 1] - py) * ny + (P[3 * i + 2] - pz) * nz < 0) out[i] = 0
  }
  return out
}

/**
 * A selection's whole meaning into an empty mask: its kind, then inverted, then less what was not shown. last: the
 * mask of what was shown made last, for a selection of many shapes drawn on the same view.
 */
function take(sel, cloud, mask, last) {
  let allow = null
  if (sel.shown) {
    const key = JSON.stringify(sel.shown)
    if (last.key !== key) Object.assign(last, { key, mask: shownMask(sel.shown, cloud) })
    allow = last.mask
  }
  fill(sel, cloud, mask, allow, last)
  if (sel.invert) for (let i = 0; i < cloud.count; i++) mask[i] ^= 1
  if (allow) for (let i = 0; i < cloud.count; i++) mask[i] &= allow[i]
}

function fill(sel, cloud, mask, allow, last) {
  const P = cloud.positions
  const n = cloud.count
  switch (sel.kind) {
    case 'all':
      mask.fill(1)
      break
    case 'scan':
      if (cloud.scan) for (let i = 0; i < n; i++) mask[i] = cloud.scan[i] === sel.scan ? 1 : 0
      else mask.fill(sel.scan === 0 ? 1 : 0)
      break
    case 'box': {
      const [a, b] = [sel.min, sel.max]
      for (let i = 0; i < n; i++) {
        const x = P[3 * i]
        const y = P[3 * i + 1]
        const z = P[3 * i + 2]
        if (x >= a[0] && x <= b[0] && y >= a[1] && y <= b[1] && z >= a[2] && z <= b[2]) mask[i] = 1
      }
      break
    }
    case 'sphere': {
      const [cx, cy, cz] = sel.centre
      const r2 = sel.radius * sel.radius
      for (let i = 0; i < n; i++) if ((P[3 * i] - cx) ** 2 + (P[3 * i + 1] - cy) ** 2 + (P[3 * i + 2] - cz) ** 2 <= r2) mask[i] = 1
      break
    }
    case 'plane': {
      const [px, py, pz] = sel.point
      const [nx, ny, nz] = sel.normal
      for (let i = 0; i < n; i++) if ((P[3 * i] - px) * nx + (P[3 * i + 1] - py) * ny + (P[3 * i + 2] - pz) * nz > 0) mask[i] = 1
      break
    }
    case 'screen':
      screenMask(sel, cloud, mask, allow)
      break
    case 'connected': {
      const gap = sel.gap ?? Math.max(4 * spacingOf(P, n), 0.5)
      const { labels } = components(cloud, gap)
      const [k] = pieceAt(cloud, labels, [sel.point], Math.max(5, 3 * gap))
      if (k >= 0) for (let i = 0; i < n; i++) if (labels[i] === k) mask[i] = 1
      break
    }
    case 'piece': {
      // A piece as the scan's pieces are told apart (clusters.js scorePieces): the base taken out first, so a clamp on
      // the table is a piece of its own; the base itself where the point is on it.
      const s = scorePieces(cloud)
      const [k] = pieceAt(cloud, s.labels, [sel.point], Math.max(5, 10 * s.spacing))
      if (k >= 0) for (let i = 0; i < n; i++) mask[i] = s.labels[i] === k ? 1 : 0
      else if (s.base) {
        const b = baseMask(cloud, s.base)
        const [x, y, z] = sel.point
        const h = s.base.normal[0] * (x - s.base.point[0]) + s.base.normal[1] * (y - s.base.point[1]) + s.base.normal[2] * (z - s.base.point[2])
        if (h <= s.base.tolerance * 3) mask.set(b)
      }
      break
    }
    case 'item':
      mask.set(itemMask(cloud, sel.point).mask)
      break
    case 'grow':
    case 'shrink': {
      const of = new Uint8Array(n)
      take(sel.of, cloud, of, last)
      // Grow: a point is in where any selected lies within by. Shrink: a selected point stays where none left out does.
      const want = sel.kind === 'grow' ? 1 : 0
      const g = new Grid(P, n, sel.by)
      for (let i = 0; i < n; i++) {
        if (of[i] === want) {
          mask[i] = want
          continue
        }
        let hit = false
        g.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], sel.by, (j) => {
          if (of[j] === want) {
            hit = true
            return false
          }
        })
        mask[i] = hit ? want : 1 - want
      }
      break
    }
    case 'many': {
      const part = new Uint8Array(n)
      sel.parts.forEach((p, k) => {
        part.fill(0)
        take(p, cloud, part, last)
        if (k === 0) mask.set(part)
        else if (sel.op === 'and') for (let i = 0; i < n; i++) mask[i] &= part[i]
        else for (let i = 0; i < n; i++) mask[i] |= part[i]
      })
      break
    }
  }
}

/** The selection's mask over the cloud's points: a byte a point, 1 where it is selected. */
export function selectionMask(selection, cloud) {
  const sel = checkSelection(selection)
  const mask = new Uint8Array(cloud.count)
  take(sel, cloud, mask, {})
  return mask
}

/** How many bytes of a mask are set. */
export function countSet(mask) {
  let k = 0
  for (let i = 0; i < mask.length; i++) if (mask[i]) k++
  return k
}
