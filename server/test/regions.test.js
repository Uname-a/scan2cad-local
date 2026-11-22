// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The scan's faces (server regions.js; public regions.js): flat faces and
// round ones from scan_segment's answer, and each scan point given its face.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cylinderAxis, regionsOf, regionsNote, roundWords, MIN_ROUND_AREA } from '../src/regions.js'
import { regionList, regionLabels, labelCounts } from '../public/regions.js'

// A strip of a round surface: its middle on the cylinder at angle a, its normal out (a boss) or in (a bore).
const strip = (id, centre, r, a, side, z = 3) => {
  const n = [Math.cos(a), Math.sin(a), 0]
  const s = side === 'bore' ? -1 : 1
  return { id, curved: { sagitta: 0.01 }, normal: n.map((v) => s * v), point: [centre[0] + r * n[0], centre[1] + r * n[1], z], sigma: 0.02, area: 6, box: { min: [centre[0] - r, centre[1] - r, 0], max: [centre[0] + r, centre[1] + r, 6] } }
}

test('a round run’s axis found from its strips, a bore told from a boss', () => {
  const bore = [0, 1, 2, 3].map((k) => strip(10 + k, [32, 17], 3.3, (k * Math.PI) / 2, 'bore'))
  assert.deepEqual(cylinderAxis(bore, { radius: 3.3, axis: [0, 0, 1] }), { centre: [32, 17, 0], side: 'bore', spread: 0 })
  const boss = [0, 1, 2].map((k) => strip(20 + k, [0, 0], 5, k, 'boss'))
  assert.equal(cylinderAxis(boss, { radius: 5, axis: [0, 0, 2] }).side, 'boss')
  // Strips that meet on no one axis: none.
  assert.equal(cylinderAxis([strip(1, [0, 0], 5, 0, 'boss'), strip(2, [9, 0], 5, Math.PI / 2, 'boss')], { radius: 5, axis: [0, 0, 1] }), null)
})

test('scan_segment’s answer as faces: flat ones, round ones merged, slivers and specks left out', () => {
  const plane = (id, normal, point, area, box) => ({ id, normal, point, sigma: 0.015, area, box })
  const seg = {
    noise: 0.014,
    regions: [
      plane(1, [0, 0, -1], [0, 0, 0], 3400, { min: [-40, -25, 0], max: [40, 25, 0] }),
      plane(2, [0, 1, 0], [0, 25, 3], 460, { min: [-40, 25, 0], max: [40, 25, 6] }),
      plane(3, [1, 0, 0], [40, 0, 3], 2, { min: [40, -1, 2], max: [40, 1, 3] }),
      ...[0, 1, 2, 3].map((k) => strip(10 + k, [32, 17], 3.3, (k * Math.PI) / 2, 'bore')),
      ...[0, 1].map((k) => strip(20 + k, [32.05, 17.02], 3.3, Math.PI / 4 + (k * Math.PI) / 2, 'bore')),
      ...[0, 1].map((k) => strip(30 + k, [-30, 0], 1, k, 'boss')),
    ],
    curvedRuns: [
      { id: 1, regions: [10, 11, 12, 13], area: 40, cylinder: { radius: 3.3, axis: [0, 0, 1], sigma: 0.015 } },
      { id: 2, regions: [20, 21], area: 20, cylinder: { radius: 3.31, axis: [0, 0, -1], sigma: 0.015 } },
      { id: 3, regions: [30, 31], area: MIN_ROUND_AREA - 1, cylinder: { radius: 1, axis: [0, 0, 1] } },
      { id: 4, regions: [], area: 12, note: 'one curved surface cut into 6 strips: freeform — section across' },
    ],
  }
  const r = regionsOf(seg)
  assert.deepEqual(r.faces.map((f) => f.id), ['p1', 'p2'])
  assert.equal(r.faces[0].tol, 0.05)
  assert.equal(r.rounds.length, 1, 'the two runs of one hole are one; the sliver is gone')
  assert.equal(r.rounds[0].area, 60)
  assert.equal(r.rounds[0].side, 'bore')
  assert.deepEqual(r.freeform, [{ id: 'f4', area: 12, note: 'one curved surface cut into 6 strips' }])
  assert.equal(roundWords(r.rounds[0]), 'a bore Ø6.6 along [0, 0, 1] through [32, 17, 0]')
  const note = regionsNote(r)
  assert.match(note, /^The scan's faces as the app segmented them/)
  assert.match(note, /Flat faces: 2; the largest: 3400 mm² facing \[0, 0, -1\] at \[0, 0, 0\]/)
  assert.match(note, /Round: a bore Ø6\.6 along \[0, 0, 1\] through \[32, 17, 0\] mm \(60 mm² seen\)/)
  assert.match(note, /Freeform: 1 curved surface with no one axis, 12 mm² in all/)
  assert.equal(regionsNote({ faces: [], rounds: [], freeform: [] }), '')
})

test('each scan point given its face, the larger first; points on none left grey', () => {
  const r = {
    faces: [
      { id: 'p1', kind: 'plane', normal: [0, 0, -1], point: [0, 0, 0], tol: 0.05, area: 3400, box: { min: [-40, -25, 0], max: [40, 25, 0] } },
      { id: 'p2', kind: 'plane', normal: [0, 1, 0], point: [0, 25, 3], tol: 0.05, area: 460, box: { min: [-40, 25, 0], max: [40, 25, 6] } },
    ],
    rounds: [{ id: 'r1', kind: 'cylinder', side: 'bore', axis: [0, 0, 1], centre: [32, 17, 0], radius: 3.3, tol: 0.05, area: 60, box: { min: [28.7, 13.7, 0], max: [35.3, 20.3, 6] } }],
  }
  const list = regionList(r)
  assert.deepEqual(list.map((f) => f.id), ['p1', 'p2', 'r1'])
  assert.ok(list.every((f) => /^#[0-9a-f]{6}$/.test(f.colour)))
  const xyz = new Float32Array([
    1, 2, 0.02, // the bottom
    -39, 25, 0.0, // the bottom's edge, also the side's: the larger takes it
    5, 25.03, 4, // the side
    32 + 3.31, 17, 2, // the bore's wall
    32 + 3.6, 17, 2, // off the wall
    0, 0, 9, // nowhere
  ])
  const labels = regionLabels(xyz, list)
  assert.deepEqual([...labels], [0, 0, 1, 2, -1, -1])
  assert.deepEqual(labelCounts(labels, list.length), { counts: [2, 1, 1], sharePct: 66.7 })
})
