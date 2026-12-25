// SPDX-License-Identifier: AGPL-3.0-only
// The surface a solid was closed from, out of sight while the solid stands (PARITY.md X24, src/behind.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closedFrom, putBehind } from '../src/behind.js'

const trim = (status) => [{ id: 1, kind: 'surface', status: 'ok' }, { id: 9, kind: 'trim', status, tools: [{ kind: 'body', id: 1 }, { kind: 'element', id: 4 }] }]

test('what a built trim stands on, bodies only; one that failed, is suppressed or rolled back stands on nothing', () => {
  assert.deepEqual([...closedFrom(trim('ok'))], [1])
  for (const s of ['failed', 'suppressed', 'rolled back']) assert.equal(closedFrom(trim(s)).size, 0, s)
  assert.equal(closedFrom(undefined).size, 0)
})

test('away while the solid stands, back once it is undone, and away again; one hidden by somebody else left alone', async () => {
  const bodies = [{ id: 1, closed: false, visible: true }, { id: 2, closed: false, visible: false }, { id: 9, closed: true, visible: true }]
  const put = new Set()
  const asked = []
  const set = async (id, visible) => {
    asked.push([id, visible])
    bodies.find((b) => b.id === id).visible = visible
    return true
  }
  const look = (from) => putBehind({ from: new Set(from), bodies, put, set })
  await look([1])
  await look([1])
  assert.deepEqual(asked.splice(0), [[1, false]], 'once')
  await look([])
  await look([])
  assert.deepEqual(asked.splice(0), [[1, true]])
  await look([1, 2])
  assert.deepEqual(asked.splice(0), [[1, false]])
  await look([])
  assert.deepEqual([bodies[1].visible, put.size], [false, 0], 'the other stays as it was')
})
