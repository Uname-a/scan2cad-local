// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scanFrameMoves, toRunMatrix, withScanFrame } from '../src/scanframe.js'
import { toRun } from '../src/hints.js'
import { rotationOf } from '../bench/shapes.js'

const rad = (d) => (d * Math.PI) / 180
const Rx = (a) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)]
const Ry = (b) => [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)]
const Rz = (c) => [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1]
const mul = (M, v) => [0, 1, 2].map((i) => M[3 * i] * v[0] + M[3 * i + 1] * v[1] + M[3 * i + 2] * v[2])

/** What the engine's three moveBody steps do to a point: turn about X, then Y, then Z, through the origin; then move. */
const applyMoves = (m, p) => mul(Rz(rad(m.rotate[2])), mul(Ry(rad(m.rotate[1])), mul(Rx(rad(m.rotate[0])), p))).map((c, i) => c + m.translate[i])

test('the moves take a run\'s axes back to the scan\'s coordinates, in millimetres', () => {
  for (const [angles, t, mm] of [
    [[18, -27, 41], [35, -62, 214], 1],
    [[-170, 80, 5], [-3, 4, 250], 1],
    [[0, 90, 30], [1, 2, 3], 1], // a quarter turn about Y: X and Z turn about the same line
    [[12, -7, 100], [10, 0, -5], 25.4], // a scan in inches
  ]) {
    const frame = { rotation: rotationOf(angles), translation: t, mmPerUnit: mm }
    const m = scanFrameMoves(frame)
    for (const q of [[0, 0, 0], [10, -3, 7], [-1.5, 2.25, -40]]) {
      // A point of the file, in the run's axes; the moves put it back, in mm.
      const p = toRun(q, frame)
      const back = applyMoves(m, p)
      back.forEach((c, i) => assert.ok(Math.abs(c - q[i] * mm) < 1e-6, `${angles} ${q}: ${back} vs ${q.map((x) => x * mm)}`))
    }
  }
  assert.equal(scanFrameMoves({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }), null)
  assert.equal(scanFrameMoves(null), null)
})

test('the matrix back to the run\'s axes, for the 3D view', () => {
  const frame = { rotation: rotationOf([10, 20, 30]), translation: [1, 2, 3], mmPerUnit: 1 }
  const M = toRunMatrix(frame)
  const q = [4, -5, 6]
  const p = [0, 1, 2].map((i) => M[4 * i] * q[0] + M[4 * i + 1] * q[1] + M[4 * i + 2] * q[2] + M[4 * i + 3])
  toRun(q, frame).forEach((c, i) => assert.ok(Math.abs(c - p[i]) < 1e-9))
})

test('exported moved, then the moves taken off; left in the run\'s axes when a move is refused', async () => {
  const frame = { rotation: rotationOf([5, 6, 7]), translation: [1, 2, 3], mmPerUnit: 1 }
  const calls = []
  const ok = async (name, args) => (calls.push([name, args.feature?.name ?? args.feature]), { json: { status: 'ok' } })
  let exported = 0
  const where = await withScanFrame({ tryCall: ok, frame, bodies: ['Part'] }, async () => {
    exported++
    calls.push(['export'])
  })
  assert.equal(where, 'scan')
  assert.equal(exported, 1)
  assert.deepEqual(calls.map((c) => c.join(':')), [
    "reverse_feature_add:To the scanner (X)",
    "reverse_feature_add:To the scanner (Y)",
    "reverse_feature_add:To the scanner (Z)",
    'export',
    "reverse_feature_remove:To the scanner (Z)",
    "reverse_feature_remove:To the scanner (Y)",
    "reverse_feature_remove:To the scanner (X)",
  ])
  const refused = []
  const second = async (name, args) => {
    refused.push([name, args.feature?.name ?? args.feature])
    return name === 'reverse_feature_add' && args.feature.name === 'To the scanner (Y)' ? null : { json: { status: 'ok' } }
  }
  const logs = []
  const w2 = await withScanFrame({ tryCall: second, frame, bodies: ['Part'], log: (m) => logs.push(m) }, async () => refused.push(['export']))
  assert.equal(w2, 'run')
  assert.deepEqual(refused.map((c) => c.join(':')), ['reverse_feature_add:To the scanner (X)', 'reverse_feature_add:To the scanner (Y)', "reverse_feature_remove:To the scanner (X)", 'export'])
  assert.match(logs[0], /run's axes/)
})
