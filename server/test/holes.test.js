// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boreEnds, fillScanHoles } from '../src/holes.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { makeScan } from '../bench/parts.js'

const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p[0])), normals: Float32Array.from(pts.flatMap((p) => p[1])), count: pts.length })

test('a bore\'s wall round a hole is a bore end; a face round a hole is not', () => {
  const wall = []
  for (let z = 0; z <= 6; z += 0.25) for (let a = 0; a < 64; a++) {
    const t = (a / 64) * 2 * Math.PI
    wall.push([[3.3 * Math.cos(t), 3.3 * Math.sin(t), z], [-Math.cos(t), -Math.sin(t), 0]])
  }
  const face = []
  for (let x = -10; x <= 10; x += 0.3) for (let y = -10; y <= 10; y += 0.3) if (Math.hypot(x, y) > 3) face.push([[x, y, 0], [0, 0, 1]])
  const [b] = boreEnds([[0, 0, 0]], cloudOf(wall))
  assert.equal(b.bore, true)
  assert.ok(Math.abs(b.radius - 3.3) < 0.05)
  const [f] = boreEnds([[0, 0, 0]], cloudOf(face))
  assert.equal(f.bore, false)
  assert.ok(f.radial < 0.1)
  // A pin-prick on a face, or a hole with no scan near: filled.
  assert.equal(boreEnds([[50, 50, 50]], cloudOf(face))[0].bore, false)
})

test('a hole in a shaft\'s side is not taken for a bore end', () => {
  const side = []
  for (let z = -10; z <= 10; z += 0.25) for (let a = 0; a < 200; a++) {
    const t = (a / 200) * 2 * Math.PI
    const p = [10 * Math.cos(t), 10 * Math.sin(t), z]
    if (Math.hypot(p[0] - 10, p[1], p[2]) > 2) side.push([p, [Math.cos(t), Math.sin(t), 0]])
  }
  assert.equal(boreEnds([[10, 0, 0]], cloudOf(side))[0].bore, false)
})

test('on a made scan of a plate stood on the table: its holes\' ends are bores, a missing patch is not', () => {
  const def = {
    part: diff(box([-20, -12, 0], [20, 12, 5]), cyl('z', [-12, 0, 0], 3.3, -1, 6), cyl('z', [12, 0, 0], 3.3, -1, 6)),
    bounds: [[-20, -12, 0], [20, 12, 5]],
    cell: 0.3,
    hidden: [{ normal: [0, 0, -1], minDot: 0.9 }, { box: { min: [0, 3, 4.9], max: [4, 7, 5.1] } }],
    markers: [],
    pose: { rotate: [0, 0, 0], move: [0, 0, 0] },
    seed: 5,
  }
  const s = makeScan(def)
  const ends = boreEnds([[-12, 0, 0], [12, 0, 0], [2, 5, 5]], { positions: s.positions, normals: s.normals, count: s.positions.length / 3 })
  assert.deepEqual(ends.map((e) => e.bore), [true, true, false])
})

test('filling: every hole at once when none is known to be a bore end, nothing when there are none', async () => {
  const calls = []
  const answers = { mesh_inspect: { holes: { holes: 2, centres: [[0, 0, 0], [9, 9, 9]] } } }
  const tryCall = async (name, args) => {
    calls.push([name, args])
    return name in answers ? { json: answers[name] } : { json: {} }
  }
  // No cloud exported (the file is never written): every hole filled at once.
  const r = await fillScanHoles({ dir: '.', size: 8, tryCall })
  assert.equal(r.filled, 2)
  assert.deepEqual(calls.filter((c) => c[0] === 'mesh_fill_holes').map((c) => c[1]), [{ size: 8, patch: 'curved' }])
  answers.mesh_inspect = { holes: { holes: 0, centres: [] } }
  assert.equal(await fillScanHoles({ dir: '.', size: 8, tryCall }), null)
})
