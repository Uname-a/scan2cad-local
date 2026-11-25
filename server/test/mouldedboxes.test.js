// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxesWords, buildBoxes, readBoxes } from '../src/mouldedboxes.js'

const face = (normal, point, min, max, area) => ({ kind: 'plane', normal, point, area, box: { min, max } })
const lean = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
/** The bracket's shape: an arm 90 × 18 × 7 open underneath, its sides leaning 1.5° outside and upright inside, on a plate open behind. */
function bracket() {
  const [c, s] = lean(1.5)
  return [
    face([0, 0, 1], [2, 0, 7.3], [-41, -7, 7.2], [46, 7, 7.4], 1190),
    face([0, 0, -1], [2, 0, 6], [-41, -7, 5.9], [46, 7, 6.1], 1150),
    face([0, -c, s], [2, -9.2, 3.2], [-41, -9.4, 0.2], [47, -9, 5.7], 444),
    face([0, c, s], [2, 9.2, 3.2], [-41, 9, 0.2], [47, 9.4, 5.7], 441),
    face([0, 1, 0], [2, -7.9, 3], [-41, -8, 0.3], [46, -7.8, 5.4], 200),
    face([0, -1, 0], [2, 7.9, 3], [-41, 7.8, 0.3], [46, 8, 5.4], 200),
    face([c, 0, s], [48.5, 0, 2.5], [48.3, -7, 0.1], [48.7, 7, 4.7], 65),
    face([-1, 0, 0], [47.2, 0, 3], [47.1, -7, 0.2], [47.3, 7, 5.4], 57),
    // The plate: its front and back, its sides and top, 1.3 mm.
    face([1, 0, 0], [-42.3, 0, 12.8], [-42.5, -12.4, 0.3], [-41.9, 12, 17.9], 227),
    face([-1, 0, 0], [-43.6, 0, 13.2], [-43.7, -12, 0.4], [-43.5, 12.2, 17.6], 197),
    face([0, -1, 0], [-46.1, -14.1, 9.3], [-48.4, -14.2, 0.5], [-43.6, -14, 18], 68),
    face([0, 1, 0], [-46.1, 14.1, 9.3], [-48.4, 14, 0.5], [-43.6, 14.2, 18], 64),
    face([0, 1, 0], [-46.1, -12.8, 11], [-48.4, -12.9, 1.4], [-44.2, -12.7, 18], 53),
    face([0, -1, 0], [-46.1, 12.8, 11], [-48.4, 12.7, 1.4], [-44.2, 12.9, 18], 56),
    face([0, 0, 1], [-46, 0, 20.3], [-48.5, -12.2, 20.2], [-45, 12, 20.4], 80),
    face([0, 0, -1], [-46, 0, 19], [-48.3, -11.8, 18.9], [-45, 11.8, 19.1], 74),
  ]
}
const ends = [{ lo: -48.6, hi: 48.6 }, { lo: -14.1, hi: 14.1 }, { lo: 0, hi: 20.3 }]

test('two hollow boxes read off their faces: each its walls, its open end, its inside’s own lean', () => {
  const boxes = readBoxes(bracket(), ends)
  assert.equal(boxes.length, 2)
  assert.equal(boxesWords(boxes), '2 hollow boxes, a 1.3 mm wall open along −Z, a 1.3 mm wall open along −X')
  const [arm, plate] = boxes
  assert.deepEqual([arm.i, arm.up, arm.roof.out, arm.roof.in, arm.rim], [2, 1, 7.3, 6, 0])
  const side = (b, m, s) => b.sides.find((x) => x.m === m && x.s === s)
  assert.deepEqual([side(arm, 1, 1).out.leanDeg, side(arm, 1, 1).in], [1.5, { at: 7.9, leanDeg: 0 }])
  // The arm's end at the plate is the wall the two share.
  assert.deepEqual([side(arm, 0, -1).out.at, side(arm, 0, -1).in.at], [-43.6, -42.3])
  // The plate's underside the scan shows no face of: the part's end there, and a wall in from it.
  assert.deepEqual([side(plate, 2, -1).out.at, side(plate, 2, -1).in.at], [0, 1.3])
  assert.deepEqual([plate.rim, plate.roof.out, plate.roof.in], [-48.6, -42.3, -43.6])
})

test('no boxes: one hollow box alone, a solid, nothing read', () => {
  assert.equal(readBoxes(bracket().slice(0, 8), ends), null)
  assert.equal(readBoxes(bracket().filter((_, k) => k % 2 === 0), ends), null)
  assert.equal(readBoxes(undefined, ends), null)
})

/** An engine that says yes; fail: the name of a feature it refuses; reads: rounds it reads on an edge, each time asked. */
function engine({ fail = [], reads = [] } = {}) {
  const [added, removed] = [[], []]
  const tryCall = async (name, args) => {
    if (name === 'reverse_feature_add') {
      if (fail.includes(args.feature.name)) return null
      added.push(args.feature)
      return { json: { id: added.length, status: 'ok' } }
    }
    if (name === 'reverse_feature_remove') return (removed.push(args.feature), { json: {} })
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((normal, index) => ({ index, normal })) }] } }
    if (name === 'reverse_body_fillet_read') return { json: { edges: reads.shift() ?? [] } }
    return { json: {} }
  }
  return { added, removed, tryCall }
}

test('the outsides joined and rounded, the largest first; the cavities cut, each past its rim', async () => {
  const boxes = readBoxes(bracket(), ends)
  const e = engine({ reads: [[{ mid: [0, 9, 7], round: true, radius: 2.5 }, { mid: [48, 0, 7], round: true, radius: 3.5 }, { mid: [0, 9.2, 0], round: true, radius: 0.5 }]] })
  const b = await buildBoxes({ boxes, tryCall: e.tryCall })
  assert.deepEqual(e.added.map((f) => f.kind), ['sketch', 'extrude', 'draft', 'sketch', 'extrude', 'boolean', 'fillet', 'fillet', 'sketch', 'extrude', 'boolean', 'sketch', 'extrude', 'boolean'])
  assert.deepEqual(e.added.filter((f) => f.kind === 'fillet').map((f) => f.radius), [3.5, 2.5], 'the rim’s half millimetre is where the scan ends')
  const cavity = e.added.find((f) => f.name === 'Cavity 1')
  assert.deepEqual([cavity.extent.from, cavity.extent.to], [-4.65, 2.35])
  assert.deepEqual(e.added.filter((f) => f.kind === 'boolean').map((f) => [f.op, f.tool]), [['join', 'Box 2'], ['cut', 'Cavity 1'], ['cut', 'Cavity 2']])
  assert.deepEqual([b.body, b.rounds.length, e.removed.length], ['Body boxes', 2, 0])
  // The arm's outside leans in going up: three sides of its four.
  assert.deepEqual([e.added[2].angleDeg, e.added[2].faces], [1.5, [0]])
})

test('a draft refused whole is tried a side at a time; a cavity that will not cut leaves nothing behind', async () => {
  const boxes = readBoxes(bracket(), ends)
  const d = engine({ fail: ['Body boxes draft'] })
  assert.ok(await buildBoxes({ boxes, tryCall: d.tryCall }))
  assert.equal(d.added.filter((f) => f.kind === 'draft').length, 3)
  const c = engine({ fail: ['Hollow 2'] })
  const said = []
  assert.equal(await buildBoxes({ boxes, tryCall: c.tryCall, log: (m) => said.push(m) }), null)
  assert.deepEqual([...c.removed].sort(), c.added.map((f) => f.name).sort())
  assert.match(said[0], /would not build/)
})
