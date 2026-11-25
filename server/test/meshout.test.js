// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The STL written as finely as its mesh closes (meshout.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RESOLUTIONS, exportClosed } from '../src/meshout.js'

const go = async (closes, { refuses = [] } = {}) => {
  const written = []
  const said = []
  let last = null
  const write = async (r) => {
    if (refuses.includes(r)) throw new Error(`${r} refused`)
    written.push((last = r))
  }
  const got = await exportClosed({ file: 'x.stl', write, check: async () => ({ manifold: closes.includes(last) }), log: (m) => said.push(m) })
  return { got, written, said, left: last }
}

test('a closed mesh is written once, as ever', async () => {
  assert.deepEqual(await go(['normal']), { got: 'normal', written: ['normal'], said: [], left: 'normal' })
})

test('an open one is written again, as finely as it closes at, and that is said', async () => {
  const r = await go(['finest', 'draft'])
  assert.deepEqual([r.got, r.written, r.left], ['finest', ['normal', 'fine', 'finest'], 'finest'])
  assert.match(r.said[0], /finest resolution: at normal and fine its mesh was open/)
  // One the engine refuses is passed over.
  assert.equal((await go(['finest'], { refuses: ['fine'] })).got, 'finest')
})

test('one that closes at none is left at the usual resolution; the usual one refused is the export failing', async () => {
  const r = await go([])
  assert.deepEqual([r.got, r.left, r.written.length], ['normal', 'normal', RESOLUTIONS.length + 1])
  assert.match(r.said[0], /open at every resolution tried/)
  await assert.rejects(go(['fine'], { refuses: ['normal'] }), /normal refused/)
})
