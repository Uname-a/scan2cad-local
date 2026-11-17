// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
  const result = { frame }
  let state = { scan: { appliedAlignment: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] } } }
  const tryCall = async () => ({ json: state })
  assert.equal(await followRealignment({ dir, result, tryCall }), false)
  assert.ok(fs.existsSync(path.join(dir, 'scan-points.ply')))
  state = { scan: { appliedAlignment: { rotation: [1, 0, 0, 0, -1, 0, 0, 0, -1], translation: [0, 0, 35] } } }
  assert.equal(await followRealignment({ dir, result, tryCall }), true)
  assert.deepEqual(result.frame.rotation, [1, 0, 0, 0, -1, 0, 0, 0, -1])
  assert.deepEqual(result.frame.translation, [0, 0, 35])
  assert.equal(result.realigned, true)
  assert.ok(!fs.existsSync(path.join(dir, 'scan-points.ply')))
  fs.rmSync(dir, { recursive: true, force: true })
})
