// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A selection takes only what the view showed as it was made (STUDIO.md W10): the scans switched off and what the
// cutting plane hides are left out, on the service, and kept with the step so it replays the same. And the plane the
// page fits to a selection or sets through three clicked points (public/clean/planefit.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OPS, checkStep } from '../src/cloud/ops.js'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { fitPlane, planeOfThree } from '../public/clean/planefit.js'

/** Two 21 × 21 mm layers of a 1 mm grid: scan 0 at z = 10, nearer the camera, scan 1 at z = −10. */
function layers() {
  const P = []
  for (const z of [10, -10]) for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) P.push(i, j, z)
  const count = P.length / 3
  return { count, positions: Float32Array.from(P), scan: Uint8Array.from({ length: count }, (_, i) => (i < 441 ? 0 : 1)) }
}
/** A camera looking down from +z: −1 … 1 on screen is −50 … 50 mm. */
const matrix = [1 / 50, 0, 0, 0, 0, 1 / 50, 0, 0, 0, 0, -1 / 100, 0, 0, 0, 0, 1]
const rect = { kind: 'screen', shape: 'rect', points: [[-0.041, -0.041], [0.041, 0.041]], matrix, through: true }
const seen = { ...rect, through: false, viewport: [800, 800] }

test('a scan switched off is left out of a selection, inverted or not', () => {
  const cloud = layers()
  const count = (sel) => countSet(selectionMask(sel, cloud))
  assert.equal(count(rect), 50, 'nothing said of what is shown: every point, as steps saved before have it')
  assert.equal(count({ ...rect, shown: { scans: [1] } }), 25)
  assert.equal(count({ ...rect, invert: true, shown: { scans: [1] } }), 441 - 25, 'inverted: the rest of what is shown')
  assert.equal(count({ kind: 'all', shown: { scans: [] } }), 0)
  // Keep only, with a scan off: the selection and all that is not shown.
  const hidden = { kind: 'many', op: 'or', parts: [{ kind: 'all', shown: { scans: [1] } }], invert: true }
  assert.equal(count(hidden), 441)
  assert.equal(count({ kind: 'many', op: 'or', parts: [{ ...rect, shown: { scans: [1] } }, hidden] }), 441 + 25)
})

test('what the plane hides is left out, and hides nothing behind it from a shape that takes only what is seen', () => {
  const cloud = layers()
  const at = (sel) => {
    const mask = selectionMask(sel, cloud)
    return [countSet(mask.subarray(0, 441)), countSet(mask.subarray(441))]
  }
  assert.deepEqual(at(seen), [25, 0], 'the near layer hides the far one')
  // The plane at z = 0, its normal, the side shown, down: the near layer is cut away.
  const plane = { point: [0, 0, 0], normal: [0, 0, -2] }
  assert.deepEqual(at({ ...seen, shown: { plane } }), [0, 25])
  assert.deepEqual(at({ ...rect, shown: { plane } }), [0, 25])
  assert.deepEqual(at({ ...seen, shown: { scans: [1] } }), [0, 25], 'nor does a scan switched off')
  assert.deepEqual(at({ ...rect, shown: { plane, scans: [0] } }), [0, 0], 'both at once')
  // Shapes drawn one after the other, each on what was shown then.
  assert.deepEqual(at({ kind: 'many', op: 'or', parts: [{ ...rect, shown: { plane } }, { ...rect, shown: { scans: [0] } }] }), [25, 25])
})

test('a step keeps what was shown, and replays the same', () => {
  const cloud = layers()
  const params = checkStep('delete', { selection: { ...seen, shown: { scans: [1, 1], plane: { point: [0, 0, 0], normal: [0, 0, -5] } } } })
  assert.deepEqual(params.selection.shown, { scans: [1], plane: { point: [0, 0, 0], normal: [0, 0, -1] } })
  const again = checkStep('delete', JSON.parse(JSON.stringify(params)))
  assert.deepEqual(again, params)
  const { cloud: left } = OPS.delete.apply(cloud, again)
  assert.equal(left.count, 882 - 25)
  assert.equal('shown' in checkSelection(rect), false, 'a selection without it stays without it')
  assert.throws(() => checkSelection({ ...rect, shown: { scans: ['a'] } }), /list of their numbers/)
  assert.throws(() => checkSelection({ ...rect, shown: { plane: { point: [0, 0, 0], normal: [0, 0, 0] } } }), /cannot be zero/)
  assert.throws(() => checkSelection({ ...rect, shown: { plane: { point: [0, 0], normal: [0, 0, 1] } } }), /point and a normal/)
})

test('a plane fitted to points: a tilted face with noise and a few strays; refused for a line', () => {
  const n = [0.2, -0.3, 0.9].map((v) => v / Math.hypot(0.2, 0.3, 0.9))
  const u = [n[2], 0, -n[0]].map((v) => v / Math.hypot(n[2], n[0]))
  const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
  const P = []
  for (let i = 0; i < 40; i++)
    for (let j = 0; j < 40; j++) {
      const off = 0.02 * Math.sin(i * 12.9 + j * 78.2)
      P.push(...[0, 1, 2].map((a) => 100 + u[a] * i * 0.5 + w[a] * j * 0.5 + n[a] * off))
    }
  // Strays standing 6 mm off the face, at one side.
  for (let k = 0; k < 40; k++) P.push(...[0, 1, 2].map((a) => 100 + u[a] * k * 0.1 + n[a] * 6))
  const fit = fitPlane(P)
  const off = (Math.acos(Math.min(1, Math.abs(fit.normal[0] * n[0] + fit.normal[1] * n[1] + fit.normal[2] * n[2]))) * 180) / Math.PI
  assert.ok(off < 0.1, `${off}° off`)
  assert.equal(fitPlane([0, 0, 0, 1, 1, 1]), null, 'two points set no plane')
  assert.equal(fitPlane(Array.from({ length: 60 }, (_, i) => [i, 2 * i, 0]).flat()), null, 'nor does a line')
  const three = planeOfThree([[0, 0, 5], [10, 0, 5], [0, 10, 5]])
  assert.deepEqual(three.normal.map(Math.abs), [0, 0, 1])
  assert.equal(planeOfThree([[0, 0, 0], [10, 0, 0], [20, 0.01, 0]]), null, 'three clicks in a line')
})
