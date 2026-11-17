// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { faceExtents, solidRegions } from '../src/profile.js'

test('solid regions: the outline kept, its holes left, a boss in a hole kept again', () => {
  const regions = [
    { key: 'plate', area: 2000, holes: 2, min: [-40, -25], max: [40, 25] },
    { key: 'bore', area: 314, holes: 1, min: [-10, -10], max: [10, 10] },
    { key: 'pin', area: 28, holes: 0, min: [-3, -3], max: [3, 3] },
    { key: 'hole', area: 34, holes: 0, min: [29, 14], max: [35, 20] },
  ]
  assert.deepEqual(solidRegions(regions), ['plate', 'pin'])
})

test('solid regions: two pieces side by side both kept, specks left out', () => {
  const regions = [
    { key: 'a', area: 100, holes: 0, min: [0, 0], max: [10, 10] },
    { key: 'b', area: 90, holes: 0, min: [20, 0], max: [29, 10] },
    { key: 'speck', area: 0.2, holes: 0, min: [50, 0], max: [50.5, 0.5] },
  ]
  assert.deepEqual(solidRegions(regions), ['a', 'b'])
  assert.deepEqual(solidRegions([]), [])
  assert.deepEqual(solidRegions(undefined), [])
})

test('end faces: the middle level of the faces seen, the bounds where none was', () => {
  const pts = []
  const nrm = []
  // A top face at z = 6 with noise, one stray point at 6.2; no bottom face seen.
  for (let i = 0; i < 400; i++) {
    pts.push((i % 20) - 10, Math.floor(i / 20) - 10, 6 + ((i * 7) % 11 - 5) * 0.004)
    nrm.push(0, 0, 1)
  }
  pts.push(0, 0, 6.2)
  nrm.push(0, 0, 1)
  for (let i = 0; i < 100; i++) {
    pts.push(10, (i % 20) - 10, i * 0.06)
    nrm.push(1, 0, 0)
  }
  const cloud = { positions: Float32Array.from(pts), normals: Float32Array.from(nrm), count: pts.length / 3 }
  const bounds = { min: [-10, -10, -0.05], max: [10, 10, 6.2] }
  const e = faceExtents(cloud, bounds)
  assert.ok(Math.abs(e[2].hi - 6) < 0.01, `${e[2].hi}`)
  assert.deepEqual(e[2].from, ['bounds', 'face'])
  assert.equal(e[2].lo, -0.05)
  assert.equal(faceExtents(null, bounds)[0].hi, 10)
})
