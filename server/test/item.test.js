// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The item selected whole by one click (CLEANUP.md K64): a strip of table
// joined at the part's foot, where no base is found, is cut away at the crease;
// a part's own faces beyond a crease (a boss, the other leg of a bracket, a
// flange whose underside is unseen) stay. Clouds made here with the truth known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { itemMask } from '../src/cloud/item.js'
import { box, cyl, diff, rng, sampleSurface, union } from '../bench/shapes.js'
import { LABEL, rawCloud } from '../bench/rawclouds.js'

const SP = 0.4

/**
 * A part seen from above (the face it stands on unseen), with a strip of table off one side of its foot: label 1.
 * drop leaves out points the scanner did not see; label marks the part's own (by point and normal).
 */
function cloudOf(part, { strip = null, seed = 3, drop = () => false, label = () => 0 } = {}) {
  const s = sampleSurface(part, SP, seed)
  const r = rng(seed)
  const P = []
  const N = []
  const L = []
  let zmin = Infinity
  for (const p of s.points) zmin = Math.min(zmin, p[2])
  s.points.forEach((p, i) => {
    const n = s.normals[i]
    if (n[2] < -0.9 && p[2] < zmin + 1e-6) return
    if (drop(p, n)) return
    const e = r.gauss() * 0.02
    P.push(p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e)
    N.push(...n)
    L.push(label(p, n))
  })
  if (strip) {
    // Only off one side, and no wider than the part: not a base (clusters.js wants one running out on three sides).
    const [x0, x1, y0, y1] = strip
    for (let x = x0; x < x1; x += SP) for (let y = y0; y < y1; y += SP) {
      if (x > x1 - 4 * r()) continue
      P.push(x + (r() - 0.5) * SP, y + (r() - 0.5) * SP, zmin + r.gauss() * 0.03)
      N.push(0, 0, 1)
      L.push(1)
    }
  }
  return { count: L.length, positions: Float32Array.from(P), normals: Float32Array.from(N), labels: L }
}

/** Of each label, the share the mask takes. */
function shares(cloud, mask) {
  const by = {}
  for (let i = 0; i < cloud.count; i++) {
    const l = cloud.labels[i]
    by[l] ??= [0, 0]
    by[l][0]++
    if (mask[i]) by[l][1]++
  }
  return Object.fromEntries(Object.entries(by).map(([l, [n, k]]) => [l, k / n]))
}

const boxWithStrip = () => cloudOf(box([-15, -10, 0], [15, 10, 15]), { strip: [15.2, 50, -8, 8] })

test('the item: a strip of table joined at the foot is cut away, the part kept whole', () => {
  const c = boxWithStrip()
  const r = itemMask(c, [0, 0, 15])
  const s = shares(c, r.mask)
  assert.ok(s[0] > 0.999, `the part kept: ${s[0]}`)
  assert.ok(s[1] < 0.05, `the strip cut: ${s[1]}`)
  assert.equal(r.why.cut.length, 1)
  assert.ok(r.why.cut[0].free > r.why.cut[0].crease)
})

test('the item: the same from a cloud without normals (fitted to the cells)', () => {
  const c = boxWithStrip()
  delete c.normals
  const s = shares(c, itemMask(c, [0, 0, 15]).mask)
  assert.ok(s[0] > 0.999, `the part kept: ${s[0]}`)
  assert.ok(s[1] < 0.05, `the strip cut: ${s[1]}`)
})

test('the item: a click on the strip keeps the strip (the item clicked is never cut)', () => {
  const c = boxWithStrip()
  const s = shares(c, itemMask(c, [40, 0, 0]).mask)
  assert.ok(s[1] > 0.9, `the strip: ${s[1]}`)
})

test('the item: a part’s own faces beyond a crease stay', () => {
  const cases = [
    ['a plate with a boss', union(box([-20, 0, -20], [20, 6, 20]), cyl('y', [0, 0, 0], 6, 6, 14)), [-15, 6, -15]],
    ['an L bracket', union(box([0, 0, 0], [40, 30, 4]), box([0, 0, 0], [4, 30, 30])), [30, 15, 4]],
    ['a box on a flange, its underside unseen', union(box([-10, -10, 0], [10, 10, 15]), box([-20, -20, 0], [20, 20, 3])), [0, 0, 15]],
    ['the same, clicked on the flange', union(box([-10, -10, 0], [10, 10, 15]), box([-20, -20, 0], [20, 20, 3])), [-18, -18, 3]],
  ]
  for (const [name, part, at] of cases) {
    const c = cloudOf(part)
    const s = shares(c, itemMask(c, at).mask)
    assert.ok(s[0] > 0.999, `${name}: ${s[0]}`)
  }
})

test('the item: a wall that turns round an axis stays, however ragged its unseen end', () => {
  // A boss on a plate, seen on three sides of four, its top unseen, the wall's top edge ragged and holes in it: it
  // meets the plate only at the fold and ends in more open edge than fold, as a strip does (3aed2317's bore, d1b247ea's
  // body); before the wall test it went (2.6 % of it kept).
  const R = 10
  const TOP = 30
  const onWall = (p, n) => Math.abs(n[2]) < 0.5 && Math.hypot(p[0], p[1]) < R + 0.01 && p[2] > 4
  const ang = (p) => ((Math.atan2(p[1], p[0]) * 180) / Math.PI + 360) % 360
  const height = (a) => TOP - 2 - 10 * (0.5 + 0.5 * Math.sin((a * Math.PI) / 23) * Math.cos((a * Math.PI) / 61))
  const holed = (a, z) => {
    for (let k = 0; k < 30; k++) {
      if (Math.hypot(((a - 95 - (k * 80) / 29) * Math.PI * R) / 180, z - 6 - (k % 3) * 4) < 1.6) return true
    }
    return false
  }
  const part = union(box([-30, -30, 0], [30, 30, 4]), cyl('z', [0, 0, 0], R, 4, TOP))
  const opts = {
    drop: (p, n) => (n[2] > 0.9 && p[2] > TOP - 0.01) || (onWall(p, n) && (ang(p) > 270 || p[2] > height(ang(p)) || holed(ang(p), p[2]))),
    label: (p, n) => (onWall(p, n) ? 2 : 0),
  }
  const c = cloudOf(part, opts)
  const r = itemMask(c, [-25, -25, 4])
  const s = shares(c, r.mask)
  assert.ok(s[0] > 0.999, `the plate: ${s[0]}`)
  assert.ok(s[2] > 0.95, `the wall: ${s[2]}`)
  assert.deepEqual(r.why.cut ?? [], [])
  // A strip of table off the same plate still goes.
  const t = cloudOf(part, { ...opts, strip: [30.2, 70, -10, 10] })
  const st = shares(t, itemMask(t, [-25, -25, 4]).mask)
  assert.ok(st[2] > 0.95 && st[1] < 0.05, `the wall ${st[2]}, the strip ${st[1]}`)
})

/**
 * A bust seen from the front (50° either side), its foot open: a neck r 14 from z 20 to 120 (label 0), and shoulders
 * falling away from its foot for 30 mm (label 1), their normal `fold` degrees above the neck's at the neck and bending
 * 45° further down on the way out, so curved both ways, as a body is.
 */
function bustOf(fold, seed = 3) {
  const r = rng(seed)
  const P = []
  const N = []
  const L = []
  const H = (50 * Math.PI) / 180
  const add = (rad, z, nr, nz, phi, label) => {
    const e = r.gauss() * 0.02
    const c = Math.cos(phi)
    const s = Math.sin(phi)
    P.push((rad + nr * e) * c, (rad + nr * e) * s, z + nz * e)
    N.push(nr * c, nr * s, nz)
    L.push(label)
  }
  for (let z = 20; z < 120; z += SP) for (let a = 0; a < 2 * H * 14; a += SP) add(14, z, 1, 0, a / 14 - H, 0)
  let rad = 14
  let z = 20
  for (let t = 0; t < 30; t += SP) {
    const b = ((fold - (45 * t) / 30) * Math.PI) / 180
    for (let a = 0; a < 2 * H * rad; a += SP) add(rad, z, Math.cos(b), Math.sin(b), a / rad - H, 1)
    rad += Math.sin(b) * SP
    z -= Math.cos(b) * SP
  }
  return { count: L.length, positions: Float32Array.from(P), normals: Float32Array.from(N), labels: L }
}

test('the item: a body curved both ways, met at a soft fold, stays; at a sharp fold it goes', () => {
  // 500c2269's and 9c1bf285's shoulders (a person) went as strips do: they meet the neck only at a fold, are smaller,
  // and end in open edge. Before the rule the shoulders here went too (0 % kept).
  const soft = bustOf(40)
  const r = itemMask(soft, [14, 0, 60])
  const s = shares(soft, r.mask)
  assert.ok(s[0] > 0.98 && s[1] > 0.98, `a fold of 40°: the neck ${s[0]}, the shoulders ${s[1]}`)
  assert.deepEqual(r.why.cut ?? [], [])
  // The same body met at 75° (a block stood on the part, a marker on a pistol at 62°) still goes.
  const sharp = bustOf(75)
  const t = shares(sharp, itemMask(sharp, [14, 0, 60]).mask)
  assert.ok(t[0] > 0.98 && t[1] < 0.05, `a fold of 75°: the neck ${t[0]}, the shoulders ${t[1]}`)
})

test('the item: a click on a speck the rest does not hold to takes the piece', () => {
  // A plate, a thread of single points off it and a speck 2 mm across at its end (e5e35d26: a click on 20 points of a
  // disc of 180,000 took only those): the piece, as the piece tool takes it.
  const r = rng(4)
  const P = []
  const L = []
  const add = (x, y, l) => {
    P.push(x + (r() - 0.5) * 0.1, y + (r() - 0.5) * 0.1, r.gauss() * 0.02)
    L.push(l)
  }
  for (let x = -30; x < 30; x += SP) for (let y = -30; y < 30; y += SP) add(x, y, 0)
  for (let x = 30; x < 36; x += SP) add(x, 0, 1)
  for (let x = 36; x < 38; x += SP) for (let y = -1; y < 1; y += SP) add(x, y, 2)
  const normals = new Float32Array(3 * L.length)
  for (let i = 0; i < L.length; i++) normals[3 * i + 2] = 1
  const c = { count: L.length, positions: Float32Array.from(P), normals, labels: L }
  const res = itemMask(c, [37, 0, 0])
  const s = shares(c, res.mask)
  assert.ok(s[0] > 0.999 && s[2] > 0.999, JSON.stringify(s))
  assert.ok(res.why.island > 0)
})

test('the item: the strands off its open edges are left out, nothing of the part or its open foot', () => {
  // A plate seen from above, strands smeared down off its open foot as Revo Scan's fused clouds have them (59c08636,
  // a sink: the click kept 91 % of its strands). On a whole cloud of millions the cells are widened (at most 400,000),
  // and at that width a fringe of strands holds together as well as a surface, so the click kept them; K6's hair rule,
  // on the item's sparse places only, now leaves them out. Here the cells are widened as the sink's were (5 spacings).
  const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
  const c = rawCloud(plate, { spacing: 0.25, seed: 4, table: null, hair: { gap: [0.5, 1], length: [6, 20] } })
  const at = [40, 20, 8]
  const mostCells = Math.floor(itemMask(c, at, { hair: false }).why.cells / 3.5)
  const was = itemMask(c, at, { hair: false, mostCells })
  const now = itemMask(c, at, { mostCells })
  const of = (mask, label, where = () => true) => {
    let k = 0
    let all = 0
    for (let i = 0; i < c.count; i++) {
      if (c.labels[i] !== label || !where(i)) continue
      all++
      k += mask[i]
    }
    return k / all
  }
  const foot = (i) => c.positions[3 * i + 2] < c.truth.bottomZ + 1
  assert.equal(of(now.mask, LABEL.part), 1, 'the part kept whole')
  assert.equal(of(now.mask, LABEL.part, foot), 1, 'its open foot kept')
  const kw = of(was.mask, LABEL.hair)
  const kn = of(now.mask, LABEL.hair)
  assert.ok(now.why.cell > 4 * 0.25, `cells ${now.why.cell} mm`)
  assert.ok(kw > 0.85 && kn < 0.6, `the strands kept: ${kw} before, ${kn} now`)
  assert.ok(now.why.strands > 0)
  // Off by choice: the click as it was.
  assert.equal(was.why.strands, undefined)
  // At the cells' own width the click leaves most strands out already, as threads; the rule takes more of them.
  const own = itemMask(c, at)
  assert.equal(of(own.mask, LABEL.part), 1)
  assert.ok(of(own.mask, LABEL.hair) < of(itemMask(c, at, { hair: false }).mask, LABEL.hair) - 0.1)
})

test('the item: thin parts of it stay, a rib, a lip, a wire', () => {
  // A plate with a rib 1.2 mm thick and 12 mm tall, a cup's lip (a wall 1 mm thick round a recess) and a wire 1 mm
  // across standing 20 mm off it: each thin, none sparse, each joined to its surface. None is left out.
  const part = union(
    box([-30, -20, 0], [30, 20, 4]),
    box([-25, -0.6, 4], [5, 0.6, 16]),
    diff(cyl('z', [18, 8, 0], 7, 4, 14), cyl('z', [18, 8, 0], 6, 5, 15)),
    cyl('z', [18, -12, 0], 0.5, 4, 24),
  )
  const thin = (p) => (p[2] > 4.01 ? (Math.abs(p[1]) <= 0.61 && p[0] < 5.01 ? 1 : Math.hypot(p[0] - 18, p[1] + 12) < 0.51 ? 3 : 2) : 0)
  const c = cloudOf(part, { label: thin })
  const at = [-20, -15, 4]
  const natural = itemMask(c, at, { hair: false }).why.cells
  for (const mostCells of [undefined, Math.floor(natural / 3.5)]) {
    const was = itemMask(c, at, { hair: false, mostCells })
    const now = itemMask(c, at, { mostCells })
    const s = shares(c, now.mask)
    assert.ok(s[0] > 0.999 && s[1] > 0.999 && s[2] > 0.999, `cells ${now.why.cell} mm: ${JSON.stringify(s)}`)
    // The wire: at cells widened past its width the click leaves it out as a thread, as it did before the strands.
    if (!mostCells) assert.ok(s[3] > 0.95, `the wire ${s[3]}`)
    let lost = 0
    for (let i = 0; i < c.count; i++) if (was.mask[i] && !now.mask[i]) lost++
    assert.equal(lost, 0)
  }
})

test('the item as a selection: checked, inverted to delete all but it', () => {
  assert.deepEqual(checkSelection({ kind: 'item', point: [1, 2, 3] }), { kind: 'item', point: [1, 2, 3], invert: false })
  assert.throws(() => checkSelection({ kind: 'item' }), /point/)
  const c = boxWithStrip()
  const item = selectionMask({ kind: 'item', point: [0, 0, 15] }, c)
  const rest = selectionMask({ kind: 'item', point: [0, 0, 15], invert: true }, c)
  assert.equal(countSet(item) + countSet(rest), c.count)
  assert.ok(shares(c, rest)[1] > 0.95)
  // Nowhere near a point: nothing.
  assert.equal(countSet(selectionMask({ kind: 'item', point: [500, 500, 500] }, c)), 0)
})
