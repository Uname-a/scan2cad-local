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
// - { kind: 'alike', point: [x, y, z], by: 'colour' | 'intensity' | 'rough' | 'facing', within?, joined? } — what is
//   like the point by that, within so much of it (alike.js, CLEANUP.md K86); joined: false, wherever it is
// - { kind: 'grow', of: selection, by } and { kind: 'shrink', of: selection, by } — a selection with every point
//   within by (mm) of it added, or with every point within by of what it leaves out taken off; with times, that many
//   times over: a row of Grows is one selection, not each round the one before (public/clean/resized.js)
// - { kind: 'all' }
// and may carry invert: true. { kind: 'many', parts: [selection …], op: 'or' | 'and' } joins several.
// - { kind: 'row', of: selection, then: [step …] } — very many made one on another: each step a grow, a shrink or a many
//   without the selection it is made on, which is all before it (public/clean/selectrow.js, STUDIO.md W80)
//
// Any of them may also carry shown: { scans?: [k …], plane?: { point, normal } } (STUDIO.md W10): what the view showed
// as it was made. Only points of those scans, on the side of the plane its normal points to, can be in it, inverted or
// not; and in a shape on screen that takes only what is seen, what was not shown hides nothing behind it. Kept with
// the selection, so a step replays the same; without it every point counts, as before.

import crypto from 'node:crypto'
import { spacingOf } from './grid.js'
import { baseMask, components, pieceAt, scorePieces } from './clusters.js'
import { itemMask } from './item.js'
import { ALIKE, alikeMask, checkAlike } from './alike.js'
import { Reach } from './growmask.js'
import { eachWithin } from './smoothplaces.js'
import { planeThrough, planeWhy } from '../../public/mesh/plane3.js'
import { MOST_TIMES } from '../../public/clean/resized.js'
import { FOLD_AT, MOST_ROW, folded, stepOn } from '../../public/clean/selectrow.js'
import { polygonTest, project, shapeTest } from '../../public/mesh/shapes.js'

export { polygonTest }

const finite = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(Number(x)))
const MAX_POLYGON = 4096
/** A corner drawn on screen, to a thousandth of a pixel: the digits past that were half of a cleanup's file (AUDIT-2026-11-30 C2). */
const onScreen = (v) => Math.round(Number(v) * 1e6) / 1e6
/** So many selections one inside another, at most, those made one on another in a row (selectrow.js) counted as one. */
const MAX_DEPTH = 200
const tooDeep = () => new Error('This selection is made of too many steps, one on top of another. Delete what is selected so far, or clear it, and go on from there.')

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

/**
 * The selection checked and made plain numbers; throws on anything it cannot be. of: what it selects, 'points' (the
 * cloud's) or 'triangles' (the mesh's, public/mesh/meshpick.js: grown by rings of neighbours, not by mm, and nothing
 * of the scans' own).
 */
export function checkSelection(sel, depth = 0, of = 'points') {
  if (!sel || typeof sel !== 'object') throw new Error('A selection is needed.')
  if (depth === 0) sel = folded(sel)
  if (of === 'triangles' && ['scan', 'item', 'connected', 'alike'].includes(sel.kind)) throw new Error(`Not a selection of a mesh’s triangles: ${sel.kind}`)
  const out = checkKind(sel, depth, of)
  const shown = checkShown(of === 'triangles' && sel.shown ? { plane: sel.shown.plane } : sel.shown)
  return shown ? { ...out, shown } : out
}

function checkKind(sel, depth, what) {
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
      return { kind: 'screen', shape: sel.shape, points: pts.map((p) => p.map(onScreen)), matrix: sel.matrix.map(Number), through, viewport: through ? null : sel.viewport.map((v) => Math.max(16, Math.min(8192, Math.round(Number(v))))), invert }
    }
    case 'piece':
      if (!finite(sel.point, 3)) throw new Error('A piece is chosen by a point on it.')
      return { kind: 'piece', point: sel.point.map(Number), invert }
    case 'item':
      if (!finite(sel.point, 3)) throw new Error('An item is chosen by a point on it.')
      return { kind: 'item', point: sel.point.map(Number), invert }
    case 'alike':
      return { kind: 'alike', ...checkAlike(sel), invert }
    case 'connected':
      if (!finite(sel.point, 3)) throw new Error('A piece is chosen by a point on it.')
      if (sel.gap !== undefined && sel.gap !== null && !(Number(sel.gap) > 0 && Number(sel.gap) <= 50)) throw new Error('A piece’s gap: over 0, at most 50 mm.')
      return { kind: 'connected', point: sel.point.map(Number), gap: sel.gap ? Number(sel.gap) : null, invert }
    case 'row':
      if (depth > MAX_DEPTH) throw tooDeep()
      if (!Array.isArray(sel.then) || !sel.then.length || sel.then.length > MOST_ROW) throw new Error(`A row of selections has 1 to ${MOST_ROW} steps.`)
      return { kind: 'row', of: checkSelection(sel.of, depth + 1, what), then: sel.then.map((s) => checkStep(s, depth + 1, what)), invert }
    case 'grow':
    case 'shrink': {
      if (depth > MAX_DEPTH) throw tooDeep()
      const times = sel.times ?? 1
      if (!(Number.isInteger(times) && times >= 1 && times <= MOST_TIMES)) throw new Error(`Grown or shrunk 1 to ${MOST_TIMES} times.`)
      const more = times > 1 ? { times } : {}
      if (what === 'triangles') {
        const rings = sel.rings ?? 1
        if (!(Number.isInteger(rings) && rings >= 1 && rings <= 50)) throw new Error('Grow or shrink by 1 to 50 rings of triangles.')
        return { kind: sel.kind, of: checkSelection(sel.of, depth + 1, what), rings, ...more, invert }
      }
      if (!(Number(sel.by) > 0 && Number(sel.by) <= 50)) throw new Error('Grow or shrink by over 0, at most 50 mm.')
      return { kind: sel.kind, of: checkSelection(sel.of, depth + 1), by: Number(sel.by), ...more, invert }
    }
    case 'many': {
      if (depth > MAX_DEPTH) throw tooDeep()
      if (!Array.isArray(sel.parts) || !sel.parts.length || sel.parts.length > 64) throw new Error('A joined selection has 1 to 64 parts.')
      return { kind: 'many', op: sel.op === 'and' ? 'and' : 'or', parts: sel.parts.map((p) => checkSelection(p, depth + 1, what)), invert }
    }
    default:
      throw new Error(`Not a kind of selection: ${sel.kind}`)
  }
}

/** A row's step, checked as the selection it is on something: what it is on left out again. */
function checkStep(step, depth, what) {
  if (!['grow', 'shrink', 'many'].includes(step?.kind) || (step.kind === 'many' && !Array.isArray(step.parts))) throw new Error('A row’s steps are each a grow, a shrink or a joined selection.')
  const { of: _on, ...s } = checkSelection(stepOn({ kind: 'all' }, step), depth, what)
  return s.kind === 'many' ? { ...s, parts: s.parts.slice(1) } : s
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
  const inside = shapeTest(sel)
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
 * mask of what was shown made last, for a selection of many shapes drawn on the same view, and the cloud sorted to grow
 * by the distance grown by last. kept: what was worked out
 * for the selections before it (selectkept.js), or null; what took long is kept there again.
 */
function take(sel, cloud, mask, last, kept) {
  const slow = kept && SLOW.has(sel.kind)
  const had = slow && kept.mask(sel)
  if (had) return mask.set(had)
  const allow = allowed(sel, cloud, last)
  fill(sel, cloud, mask, allow, last, kept)
  turned(sel, mask, allow)
  if (slow) kept.keepMask(sel, mask)
}

/** What was shown as a selection was made, a byte a point; null for all of it. */
function allowed(sel, cloud, last) {
  if (!sel.shown) return null
  const key = JSON.stringify(sel.shown)
  if (last.key !== key) Object.assign(last, { key, mask: shownMask(sel.shown, cloud) })
  return last.mask
}

/** A mask turned round where the selection is, then less what was not shown. */
function turned(sel, mask, allow) {
  const n = mask.length
  if (sel.invert) for (let i = 0; i < n; i++) mask[i] ^= 1
  if (allow) for (let i = 0; i < n; i++) mask[i] &= allow[i]
}

const idOf = (x) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('base64')

/**
 * A row's points into an empty mask, step after step in the one mask. With kept, on from the last of its steps whose
 * points are there: each is known by itself and by all before it, so a step added to a row a thousand long is the one
 * worked out.
 */
function fillRow({ of, then }, cloud, mask, last, kept) {
  let from = 0
  let times = 0
  const steps = []
  if (kept) {
    let id = idOf(of)
    for (const s of then) {
      steps.push({ ...s, of: id })
      id = idOf(steps.at(-1))
    }
    for (from = then.length; from > 0; from--) {
      const had = kept.mask(steps[from - 1])
      if (had) {
        mask.set(had)
        break
      }
      const some = steps[from - 1].by ? kept.grown(steps[from - 1]) : null
      if (some?.mask) {
        mask.set(some.mask)
        times = some.from
        from--
        break
      }
    }
  }
  if (!from && !times) {
    // Made a row just now: what it was before the last step was kept as one inside another.
    const before = kept && then.length > 1 && then.length <= FOLD_AT + 1 ? then.slice(0, -1).reduce(stepOn, of) : null
    const had = before && (SLOW.has(before.kind) ? kept.mask(before) : before.invert || before.shown ? null : kept.mask({ op: before.op, parts: before.parts }))
    if (had) {
      mask.set(had)
      from = then.length - 1
    } else take(of, cloud, mask, last, kept)
  }
  let part = null
  for (let k = from; k < then.length; k++, times = 0) {
    const s = then[k]
    if (s.kind === 'many') {
      for (const p of s.parts) {
        if (part) part.fill(0)
        else part = new Uint8Array(cloud.count)
        take(p, cloud, part, last, kept)
        if (s.op === 'and') for (let i = 0; i < part.length; i++) mask[i] &= part[i]
        else for (let i = 0; i < part.length; i++) mask[i] |= part[i]
      }
    } else spread(s, cloud, mask, last, kept, times)
    turned(s, mask, allowed(s, cloud, last))
  }
  if (kept && then.length) kept.keepMask(steps.at(-1), mask)
}

/**
 * A mask grown or shrunk as sel says, from: so many times of it done already. Grow: a point is in where any selected
 * lies within by. Shrink: a selected point stays where none left out does. Over once nothing is left to change.
 */
function spread(sel, cloud, mask, last, kept, from) {
  if (!kept && last.reach?.r !== sel.by) last.reach = new Reach(cloud.positions, cloud.count, sel.by)
  const reach = kept ? kept.reach(sel.by) : last.reach
  for (let k = from; k < (sel.times ?? 1) && reach.spread(mask, sel.kind === 'grow' ? 1 : 0, mask); k++);
}

/** A brush stroke's dabs: the spheres of a joined selection that is of nothing else, whole and as they are; else null. */
function dabsOf(sel, out = []) {
  for (const p of sel.parts) {
    if (p.invert || p.shown) return null
    if (p.kind === 'sphere') out.push(p)
    else if (p.kind !== 'many' || p.op !== 'or' || !dabsOf(p, out)) return null
  }
  return out
}

/** The kinds worth keeping: the shapes are worked out again in a moment. */
const SLOW = new Set(['piece', 'item', 'connected', 'alike', 'grow', 'shrink'])

function fill(sel, cloud, mask, allow, last, kept) {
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
      const s = kept?.pieces() ?? scorePieces(cloud)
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
      mask.set(itemMask(cloud, sel.point, kept ? { pieces: kept.pieces(), usual: (r) => kept.usual(r), cellsAs: (k, make) => kept.cells(k, make) } : {}).mask)
      break
    case 'alike':
      mask.set(alikeMask(cloud, sel, kept ? { cellsAs: (by, make) => kept.made(`alike ${by}`, make) } : {}))
      break
    case 'grow':
    case 'shrink': {
      // In the one mask all the way down: many made one on another take no more memory than one. What it was made from,
      // or the most times over that is kept.
      const had = kept?.grown(sel)
      if (had?.mask) mask.set(had.mask)
      else take(sel.of, cloud, mask, last, kept)
      spread(sel, cloud, mask, last, kept, had?.from ?? 0)
      break
    }
    case 'row':
      fillRow(sel, cloud, mask, last, kept)
      break
    case 'many': {
      // A stroke is looked through once, not once a dab (AUDIT-2026-11-30 C8).
      const dabs = sel.op === 'or' ? dabsOf(sel) : null
      if (dabs) {
        eachWithin(P, n, dabs, (i) => {
          mask[i] = 1
        })
        break
      }
      let part = null
      // What the ones before the last came to, where it was kept: only the shapes added since are joined to it.
      const had = kept?.joined(sel)
      if (had?.mask) mask.set(had.mask)
      sel.parts.forEach((p, k) => {
        if (k < (had?.from ?? 0)) return
        // The first, which may hold all that was made before it, in the mask itself.
        if (k === 0) return take(p, cloud, mask, last, kept)
        if (part) part.fill(0)
        else part = new Uint8Array(n)
        take(p, cloud, part, last, kept)
        if (sel.op === 'and') for (let i = 0; i < n; i++) mask[i] &= part[i]
        else for (let i = 0; i < n; i++) mask[i] |= part[i]
      })
      kept?.keepJoined(sel, mask)
      break
    }
  }
}

/**
 * The selection's mask over the cloud's points: a byte a point, 1 where it is selected. kept: a Kept of this very cloud
 * (selectkept.js), so a selection made from the one before goes on from it.
 */
export function selectionMask(selection, cloud, kept = null) {
  const sel = checkSelection(selection)
  const mask = new Uint8Array(cloud.count)
  take(sel, cloud, mask, {}, kept)
  return mask
}

/** A selection and those it is made from, each once. */
function* allOf(sel) {
  const left = [sel]
  while (left.length) {
    const s = left.pop()
    if (!s || typeof s !== 'object') continue
    yield s
    if (s.of) left.push(s.of)
    if (Array.isArray(s.parts)) left.push(...s.parts)
    if (Array.isArray(s.then)) left.push(...s.then)
  }
}

/** Whether a selection, or one it is made from, is of one of these kinds. */
export function madeOf(sel, kinds) {
  for (const s of allOf(sel)) if (kinds.includes(s.kind)) return true
  return false
}

/**
 * What a selection goes by beside the points' places and scans: the cloud's arrays by name. An item is cut where its
 * surface folds, by the points' normals (item.js); read without them it takes other points than the step, which has
 * the whole cloud, takes.
 */
export function goesBy(sel) {
  const names = new Set()
  for (const s of allOf(sel)) {
    if (s.kind === 'item') names.add('normals')
    if (s.kind === 'alike' && ALIKE[s.by]?.reads) names.add(ALIKE[s.by].reads)
  }
  return [...names]
}

/** How many bytes of a mask are set. */
export function countSet(mask) {
  let k = 0
  for (let i = 0; i < mask.length; i++) if (mask[i]) k++
  return k
}
