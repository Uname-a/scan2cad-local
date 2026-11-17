// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closeCloud, surfaceNets } from '../src/closecloud.js'
import { box, cyl, diff, union, volumeOf } from '../bench/shapes.js'
import { makeScan } from '../bench/parts.js'

const cloudOf = (def) => {
  const s = makeScan(def)
  return { positions: Float32Array.from(s.positions), normals: Float32Array.from(s.normals), count: s.positions.length / 3 }
}
const at = { rotate: [0, 0, 0], move: [0, 0, 0] }

test('a part scanned standing on its end is closed across that end', () => {
  // A stepped peg, its bottom face never scanned: the wrap's ball would get in there.
  const def = { part: union(cyl('z', [0, 0, 0], 8, 0, 10), cyl('z', [0, 0, 0], 5, 9, 25)), bounds: [[-8, -8, 0], [8, 8, 25]], cell: 0.3, hidden: [{ normal: [0, 0, -1], minDot: 0.9 }], markers: [], pose: at, seed: 2 }
  const m = closeCloud(cloudOf(def))
  const want = Math.PI * 64 * 10 + Math.PI * 25 * 15
  const got = volumeOf(m)
  assert.ok(Math.abs(got - want) / want < 0.01, `${got} vs ${want}`)
  // About the unscanned Ø16 end's area was drawn where there were no points.
  assert.ok(m.inferredArea > 0.6 * Math.PI * 64 && m.inferredArea < 1.6 * Math.PI * 64, `inferred ${m.inferredArea}`)
})

test('a part seen all round keeps its holes and draws nothing in', () => {
  const def = { part: diff(box([-15, -10, 0], [15, 10, 6]), cyl('z', [0, 0, 0], 4, -1, 7)), bounds: [[-15, -10, 0], [15, 10, 6]], cell: 0.3, hidden: [], markers: [], pose: at, seed: 4 }
  const m = closeCloud(cloudOf(def))
  const want = 30 * 20 * 6 - Math.PI * 16 * 6
  assert.ok(Math.abs(volumeOf(m) - want) / want < 0.01, `${volumeOf(m)} vs ${want}`)
  assert.ok(m.inferredArea < 5, `inferred ${m.inferredArea}`)
})

test('surface nets close a grid of signed values outward', () => {
  // A ball of radius 3 on a 0.25 grid.
  const h = 0.25
  const n = 33
  const o = [-4, -4, -4]
  const f = new Float32Array(n * n * n)
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f[(k * n + j) * n + i] = Math.hypot(o[0] + i * h, o[1] + j * h, o[2] + k * h) - 3
  const m = surfaceNets(f, [n, n, n], o, h)
  const v = volumeOf(m)
  assert.ok(Math.abs(v - (4 / 3) * Math.PI * 27) / v < 0.03, `${v}`)
})
