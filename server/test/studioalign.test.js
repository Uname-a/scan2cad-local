// SPDX-License-Identifier: AGPL-3.0-only
// The Align box's rows as the engine's align_datum takes them (PARITY.md X7),
// and what is said of its answer; the pose a job's scan points lie in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PARTS, makeScan } from '../bench/parts.js'
import { applyRot, rotationOf } from '../bench/shapes.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { WAYS, datumArgs, meetingEdge, mirrorArgs, notesOf, oddPair, straightEdge, unitSlip, waysLeft } from '../public/studio/alignmaths.js'
import { sheetOf } from '../public/studio/meshgraph.js'
import { mirrorPlane, mirrors } from '../public/studio/mirrorplane.js'
import { poseIn } from '../src/studioscan.js'

test('three rows are a primary, a secondary and an origin; a row half filled is left out', () => {
  const face = { way: 'z-', points: [[0, 0, 0], [9, 0, 0], [0, 9, 0]] }
  const line = { way: 'x+', element: 4 }
  const zero = { points: [[1, 2, 3]] }
  assert.deepEqual(datumArgs({ face, line, zero }), { primary: { points: face.points }, primaryAxis: 'z-', secondary: { element: 4 }, secondaryAxis: 'x+', origin: { point: [1, 2, 3] } })
  assert.deepEqual(datumArgs({ face: { way: 'z-', points: [[0, 0, 0]] }, line, zero }), { origin: { point: [1, 2, 3] } }, 'a line turns nothing without a face')
  assert.equal(datumArgs({ face: { way: 'z-' }, line, zero: {} }), null)
  const plane = { origin: [0, 0, 1], normal: [0, 0, -1] }
  assert.deepEqual(datumArgs({ face: { way: 'y+', plane }, line: { way: 'x+' }, zero: { element: 7 } }), { primary: { plane }, primaryAxis: 'y+', origin: { element: 7 } })
  assert.equal(waysLeft('z-').length, WAYS.length - 2)
  assert.ok(waysLeft('x+').every((w) => w[0] !== 'x'))
})

test('what the answer says: coordinates the datums hold, those nothing sets, a larger face beside', () => {
  assert.deepEqual(notesOf({ origin: { set: ['y'], at: [3, 0, 0] } }), [])
  assert.deepEqual(notesOf({ origin: { set: ['y'], at: [3, 0, 0], note: 'The datums own x' }, parallelFace: { offset: -2, times: 4, note: '' } }), [{ kind: 'held', set: 'Y', at: [3, 0, 0] }, { kind: 'larger', offset: -2, times: 4 }])
  assert.deepEqual(notesOf({ centred: ['x', 'y'] }), [{ kind: 'middle', axes: 'X, Y' }])
  assert.deepEqual(notesOf(null), [])
})

test('the points of a run lie in its frame; a frame that moves nothing is none', () => {
  assert.equal(poseIn({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }), null)
  assert.deepEqual(poseIn({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 5] }), { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 5] })
  assert.equal(poseIn(undefined), null)
})

const near = (a, b, by = 1e-6) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < by), `${a} is not ${b}`)

test('the plane a scan mirrors itself about, found on a bracket as it was scanned', () => {
  const part = PARTS.bracket
  const s = makeScan(part)
  const P = new Float32Array(3 * s.triangles.length)
  for (let i = 0; i < s.triangles.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = s.positions[3 * s.triangles[i] + k]
  const got = mirrorPlane(sheetOf(pickMesh(P)))
  assert.ok(mirrors(got), JSON.stringify(got))
  const own = applyRot(rotationOf(part.pose.rotate), [1, 0, 0])
  const along = got.normal.reduce((t, v, i) => t + v * own[i], 0)
  assert.ok(Math.abs(along) > Math.cos((0.02 * Math.PI) / 180), String(along))
  // Half way along the bracket's 50 mm.
  assert.ok(Math.abs(got.at.reduce((t, v, i) => t + (v - part.pose.move[i]) * own[i], 0) - 25) < 0.02)
  assert.ok(got.rms < 0.05 && got.share > 0.9)
  assert.ok(!mirrors(null) && !mirrors({ ...got, share: 0.2 }))
})

test('a mirror plane is stood on the coordinate plane nearest it, up kept up, the zero point on it', () => {
  const tilt = (3 * Math.PI) / 180
  const n = [-Math.cos(tilt), 0, Math.sin(tilt)]
  const { axis, args } = mirrorArgs({ normal: n, at: [5, 1, 0] }, null)
  assert.equal(axis, 0)
  assert.equal(args.primaryAxis, 'x+')
  near(args.primary.plane.normal, n.map((v) => -v))
  assert.ok(Math.abs(args.origin.point.reduce((s, v, i) => s + (v - [5, 1, 0][i]) * n[i], 0)) < 1e-9)
  assert.equal(args.secondaryAxis, 'z+')
  near(args.secondary.points[1].map((v, i) => (v - args.origin.point[i]) / 100), [Math.sin(tilt), 0, Math.cos(tilt)])
  // Quick's own way up: turned a quarter about X, its Z is the scan's Y.
  const quick = mirrorArgs({ normal: [0, 0, 1], at: [0, 0, 7] }, { r: [1, 0, 0, 0, 0, -1, 0, 1, 0], t: [0, 0, 0] })
  assert.equal(quick.axis, 1)
  near(quick.args.primary.plane.normal, [0, 0, -1])
  near(quick.args.secondary.points[1].map((v, i) => (v - quick.args.origin.point[i]) / 100), [0, 1, 0])
})

test('an edge as a line: of the part where it is straight, of the scan where two flat regions meet', () => {
  near(straightEdge([0, 0, 0, 0, -5, 0, 0, -5, 0, 0, -9, 0], 'y+')[1].map((v, i, a) => v - straightEdge([0, 0, 0, 0, -5, 0, 0, -5, 0, 0, -9, 0], 'y+')[0][i]), [0, 100, 0])
  assert.equal(straightEdge([0, 0, 0, 5, 0, 0, 5, 0, 0, 9, 1, 0], 'x+'), null)
  const top = { at: [0, 0, 10], normal: [0, 0, 1] }
  const sides = [{ at: [20, 0, 5], normal: [1, 0, 0] }, { at: [0, 8, 5], normal: [0, 1, 0] }, { at: [3, 3, 9.9], normal: [0, 0.05, 0.9987] }]
  const [a, b] = meetingEdge(top, sides, [2, 7, 10], 'x-')
  near(a, [2, 8, 10])
  near(b, [-98, 8, 10])
  near(meetingEdge(top, sides, [19, 0, 10.02], 'y+')[0], [20, 0, 10])
  assert.equal(meetingEdge(top, [sides[2]], [0, 0, 10], 'x+'), null)
})

test('two sizes a unit apart: which is too small, and what its file may be in', () => {
  const inch = [60, 40, 20].map((v) => v / 25.4)
  assert.deepEqual(unitSlip([61, 40, 20], inch), { unit: 'in', small: 'b' })
  assert.deepEqual(unitSlip(inch, [60, 40, 20]), { unit: 'in', small: 'a' })
  assert.deepEqual(unitSlip([600, 400, 200], [60, 40, 20]), { unit: 'cm', small: 'b' })
  // A part seen in part is no unit.
  assert.equal(unitSlip([60, 40, 20], [20, 40, 20]), null)
  // Seen: three pairs on a charger, the third a wrong one, and all right.
  assert.deepEqual([oddPair([0.2, 0.15, 30.98]), oddPair([0.2, 0.15, 0.2]), oddPair([0.01, 0.01, 0.4]), oddPair([9, 12, 21])], [2, null, null, null])
})
