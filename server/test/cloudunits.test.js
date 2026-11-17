// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A point cloud read in the file's units, wrapped by the engine in
// millimetres: its spacing and box are brought to millimetres before the
// wrap (cloudInMm), so the check that the wrap spans the whole cloud compares
// millimetres with millimetres. A cloud in metres (every PTX) passed it
// whatever the wrap covered.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudInMm, wrapCloud } from '../src/pipeline.js'

const metresCloud = () => ({ spacing: 0.01, bounds: { min: [0, -1, 0], max: [5, 1, 2], size: [5, 2, 2] }, data: { positions: new Float32Array([5, 1, 2]) } })

test('a cloud read in metres is brought to millimetres, its points left as read', () => {
  const c = cloudInMm(metresCloud(), 'm')
  assert.equal(c.spacing, 10)
  assert.deepEqual(c.bounds, { min: [0, -1000, 0], max: [5000, 1000, 2000], size: [5000, 2000, 2000] })
  assert.equal(c.data.positions[0], 5)
  // Millimetres stay as they are.
  assert.deepEqual(cloudInMm(metresCloud(), 'mm').bounds.size, [5, 2, 2])
})

/** The engine's side of a wrap: one closed skin at every gap, of the given box in mm. */
function engine(spanMm) {
  const calls = []
  const answer = (name) => {
    calls.push(name)
    if (name === 'mesh_wrap') return { json: { report: { shells: 1, volume: 1000 } } }
    if (name === 'mesh_inspect') return { json: { open: 0, triangles: 500, volume: 1000, bounds: { min: [0, 0, 0], max: spanMm } } }
    return { json: {} }
  }
  return { calls, call: async (name) => answer(name), tryCall: async (name) => answer(name) }
}

test('a wrap of part of a cloud in metres is refused, one of the whole of it kept', async () => {
  const part = engine([400, 300, 300])
  await assert.rejects(wrapCloud({ cloud: cloudInMm(metresCloud(), 'm'), ...part, log: () => {} }), /does not span the whole scan/)
  assert.ok(!part.calls.includes('mesh_use_edited'))
  const whole = engine([5000, 2000, 2000])
  const w = await wrapCloud({ cloud: cloudInMm(metresCloud(), 'm'), ...whole, log: () => {} })
  assert.ok(whole.calls.includes('mesh_use_edited'))
  // The gaps tried are in millimetres: ten spacings, at least half a millimetre.
  assert.equal(w.tries[0].gap, 100)
})
