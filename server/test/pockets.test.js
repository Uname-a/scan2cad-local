// SPDX-License-Identifier: AGPL-3.0-only
// A stacked part's pockets with leaning walls (pockets.js, AUDIT Q5): the
// band's walls read off the scan, a slab's holes found, a draft held to 45°.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandSlope, snapDraft } from '../src/profile.js'
import { draftPockets, leans, slabHoles, slabNow } from '../src/pockets.js'

/** A cloud from [[x, y, z, nx, ny, nz], …]. */
const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))), count: pts.length })
const s2 = Math.SQRT1_2

test('a band’s walls: a recess in the underside chamfered 45°, opening below; the plate’s outside upright', () => {
  // The M12's: from z 4.25 (its mouth, x −20.6…8.3) to 5.25 (its ceiling, x −19.6…7.3); the plate's outside at x 13.3.
  const pts = []
  for (let z = 4.3; z < 5.25; z += 0.05) {
    const inset = z - 4.25
    for (let y = -30; y <= 30; y += 1) {
      pts.push([8.33 - inset, y, z, -s2, 0, -s2]) // the recess's +x wall: facing into it and down
      pts.push([-20.61 + inset, y, z, s2, 0, -s2])
      pts.push([13.34, y, z, 1, 0, 0]) // the plate's outside, upright
    }
  }
  const all = bandSlope(cloudOf(pts), 2, 4.25, 5.25)
  assert.equal(Math.round(all.deg * 1000) / 1000, 45)
  assert.equal(all.facing, -1)
  // Round the recess alone (the plate's outside out of the box): its walls lean, opening below.
  const box = { min: [-22, -32, 0], max: [10, 32, 10] }
  const r = bandSlope(cloudOf(pts), 2, 4.25, 5.25, { box })
  assert.equal(r.walls, 0)
  assert.ok(r.sloped > 1000)
  assert.ok(leans(r))
  // The outside alone: upright, no lean.
  const o = bandSlope(cloudOf(pts), 2, 4.25, 5.25, { box: { min: [12, -32, 0], max: [14, 32, 10] } })
  assert.equal(o.sloped, 0)
  assert.ok(!leans(o))
  // A recess in the top, opening above: facing up.
  const up = bandSlope(cloudOf(pts.map(([x, y, z, nx, ny, nz]) => [x, y, 9.5 - z, nx, ny, -nz])), 2, 4.25, 5.25)
  assert.equal(up.facing, 1)
  assert.equal(bandSlope(null, 2, 0, 1).sloped, 0)
})

test('a draft read off the scan held to a designer’s angle within 1.5°, left as read further off', () => {
  assert.equal(snapDraft(44.2), 45)
  assert.equal(snapDraft(31.4), 30)
  assert.equal(snapDraft(52.37), 52.4)
  assert.equal(snapDraft(null), null)
})

test('a slab’s holes: the regions its extrude leaves out inside one it keeps, as world boxes padded by the band', () => {
  const frame = { origin: [0, 0, 4.75], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const regions = [
    { key: '25.26.27.28@-6.14,0.01', area: 1753, inside: [-6.1, 0], min: [-20.1, -31.5], max: [7.8, 31.5] }, // the recess
    { key: '9.10.11.12@-6.14,0.00', area: 1077, inside: [-22.9, 0], min: [-25.6, -37], max: [13.3, 37] }, // the plate round it
    { key: '41.42.43.44@29.13,0.00', area: 29, inside: [29.1, 0], min: [27.9, -2], max: [35.4, 2] }, // a boss beside, kept
    { key: '50.51@-6,20', area: 1, inside: [-6, 20], min: [-6.5, 19.5], max: [-5.5, 20.5] }, // a speck
  ]
  const holes = slabHoles(regions, ['9.10.11.12@-6.14,0.00', '41.42.43.44@29.13,0.00'], frame, 1.5)
  assert.equal(holes.length, 1)
  assert.equal(holes[0].key, '25.26.27.28@-6.14,0.01')
  assert.deepEqual(holes[0].box.min.map((x) => Math.round(x * 100) / 100), [-21.6, -33, 3.25])
  assert.deepEqual(holes[0].box.max.map((x) => Math.round(x * 100) / 100), [9.3, 33, 6.25])
  // Kept by key though the key's position moved: matched by its pieces.
  assert.equal(slabHoles(regions, ['9.10.11.12@-6.20,0.10'], frame, 1).length, 1)
})

test('a pocket is cut from its slab as it is built, a hair past its other face: to the levels as read it left a skin on the hole there', async () => {
  // The slab read from 4.996 to 10.004, its ends since made parameters: 5 and 10.
  const frame = { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const extent = { kind: 'distance', from: 5, to: 10 }
  assert.deepEqual(slabNow(extent, frame, 2), { lo: 5, hi: 10 })
  assert.deepEqual(slabNow({ kind: 'distance', from: -10, to: -5 }, { ...frame, normal: [0, 0, -1] }, 2), { lo: 5, hi: 10 })
  assert.deepEqual([slabNow({ kind: 'symmetric', total: 5 }, frame, 2), slabNow(extent, { ...frame, normal: [0, 1, 0] }, 2), slabNow(extent, null, 2)], [{}, {}, {}])
  const regions = [{ key: 'in', area: 100, inside: [0, 0], min: [-5, -5], max: [5, 5] }, { key: 'round', area: 900, inside: [12, 0], min: [-20, -20], max: [20, 20] }]
  const made = []
  const tryCall = async (tool, args) => {
    if (tool === 'reverse_feature_list') return { json: args.feature === 'Slab' ? { feature: { extent, regions: ['round'] } } : args.feature ? { frame, regions } : { features: [] } }
    if (tool === 'reverse_body_check') return { json: { bodies: [{ voids: 0 }] } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: 1 } }
    if (tool === 'reverse_feature_add') made.push(args.feature)
    return { json: {} }
  }
  const asked = []
  const scan = { bandSlope: async (i, lo, hi) => (asked.push([i, lo, hi]), { sloped: 100, walls: 0, deg: 45, facing: 1 }) }
  const out = await draftPockets({ tryCall, scan, i: 2, a: 'z', slabs: [{ feature: 'Slab', sketch: 'Sketch', lo: 4.996, hi: 10.004 }], body: 'Body', T: 0.1, scoreOf: async () => ({ withinT: 99 }) })
  assert.deepEqual(asked, [[2, 5, 10]])
  assert.deepEqual(made[0].plane, { kind: 'world', axis: 'z', offset: 10 })
  assert.deepEqual(made[1].extent, { kind: 'distance', from: -5.001, to: 0.25 })
  assert.deepEqual(out, [{ slab: 'Slab', deg: 45, mouth: 10, depth: 5 }])
})
