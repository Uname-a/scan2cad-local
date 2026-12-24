// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'

test('a part re-aligned while modelled: the frame follows and the scan points are exported again', async () => {
  const { followRealignment } = await import('../src/pipeline.js')
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-realign-'))
  fs.writeFileSync(path.join(dir, 'scan-points.ply'), 'old')
  const frame = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 }
  const result = { frame, align: { note: 'Read off the scan: 60 %', largestTiltDeg: 0.2, askew: { deg: 0 } } }
  let state = { scan: { appliedAlignment: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] } } }
  const tryCall = async () => ({ json: state })
  assert.equal(await followRealignment({ dir, result, tryCall }), false)
  assert.ok(fs.existsSync(path.join(dir, 'scan-points.ply')))
  state = { scan: { appliedAlignment: { rotation: [1, 0, 0, 0, -1, 0, 0, 0, -1], translation: [0, 0, 35] } } }
  assert.equal(await followRealignment({ dir, result, tryCall }), true)
  assert.deepEqual(result.frame.rotation, [1, 0, 0, 0, -1, 0, 0, 0, -1])
  assert.deepEqual(result.frame.translation, [0, 0, 35])
  assert.equal(result.realigned, true)
  // What was read of the axes before is not said of these.
  assert.deepEqual(Object.keys(result.align), ['note'])
  assert.match(result.align.note, /Laid anew/)
  // Checked against a CAD part, the app moved it, and nobody modelled: its own note stays, and the log says what moved.
  const said = []
  const checked = { frame, inspect: { reference: 'bracket.step' }, align: { note: 'Fitted onto the CAD part, bracket.step, and in its coordinates.' } }
  assert.equal(await followRealignment({ dir, result: checked, tryCall, log: (m) => said.push(m) }), true)
  assert.equal(checked.align.note, 'Fitted onto the CAD part, bracket.step, and in its coordinates.')
  assert.deepEqual(said, ['The scan moved onto the CAD part: its axes, and the scan shown, follow'])
  assert.ok(!fs.existsSync(path.join(dir, 'scan-points.ply')))
  fs.rmSync(dir, { recursive: true, force: true })
})
