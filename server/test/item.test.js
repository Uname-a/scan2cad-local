// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The item selected whole by one click (CLEANUP.md K64): a strip of table
// joined at the part's foot, where no base is found, is cut away at the crease;
// a part's own faces beyond a crease (a boss, the other leg of a bracket, a
// flange whose underside is unseen) stay. Clouds made here with the truth known.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { itemMask } from '../src/cloud/item.js'
import { box, cyl, rng, sampleSurface, union } from '../bench/shapes.js'

const SP = 0.4

/** A part seen from above (the face it stands on unseen), with a strip of table off one side of its foot: label 1. */
function cloudOf(part, { strip = null, seed = 3 } = {}) {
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
    const e = r.gauss() * 0.02
    P.push(p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e)
    N.push(...n)
    L.push(0)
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
