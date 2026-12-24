// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compose, datumArgs, describe, rows, valid } from '../src/axes.js'

const apply = (o, p) => rows(o).map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2])

test('an orientation turns the part square: up becomes +Z, the long side +X', () => {
  const o = { up: '+y', x: '-x' }
  assert.deepEqual(apply(o, [0, 1, 0]), [0, 0, 1], 'what was +Y is up')
  assert.deepEqual(apply(o, [-1, 0, 0]), [1, 0, 0], 'what was −X is the long side')
  // A proper rotation: the third axis follows, no mirror.
  const R = rows(o)
  const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0])
  assert.equal(det, 1)
  assert.equal(valid({ up: '+z', x: '-z' }), false, 'up and the long side at right angles')
  assert.equal(valid({ up: '+z', x: '+y' }), true)
})

test('a choice on an already-turned view composes with the turn before it', () => {
  const first = { up: '+y', x: '+x' }
  // On screen the part now shows first's pose; the person says screen +X should be up.
  const total = compose(first, { up: '+x', x: '+y' })
  // Check: a point turned by total lands where turning by first, then by the choice, puts it.
  for (const p of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 2, 3]]) assert.deepEqual(apply(total, p), apply({ up: '+x', x: '+y' }, apply(first, p)), String(p))
  assert.deepEqual(compose(null, { up: '-z', x: '+x' }), { up: '-z', x: '+x' })
  assert.throws(() => compose(null, { up: '+z', x: '+z' }), /right angles/)
})

test('up and the long side as directions of their own: an odd turn, composed with a quarter turn before and undone after', () => {
  const a = (3 * Math.PI) / 180
  const askew = { up: [0, -Math.sin(a), Math.cos(a)], x: [1, 0, 0] }
  assert.equal(valid(askew), true)
  assert.equal(valid({ up: [0, 0, 2], x: [1, 0, 0] }), false, 'length 1')
  assert.equal(valid({ up: [0, 0, 1], x: [0.6, 0, 0.8] }), false, 'at right angles')
  assert.equal(valid({ up: [0, 0], x: '+x' }), false)
  const first = { up: '+y', x: '-x' }
  const total = compose(first, askew)
  for (const p of [[1, 0, 0], [0, 1, 0], [1, 2, 3]]) apply(total, p).forEach((v, i) => assert.ok(Math.abs(v - apply(askew, apply(first, p))[i]) < 1e-6))
  // Turned back by as much, it is the quarter turn again, by its names.
  assert.deepEqual(compose(total, { up: [0, Math.sin(a), Math.cos(a)], x: [1, 0, 0] }), first)
  assert.equal(describe(askew), 'turned by 3° to lie square')
  assert.match(describe(total), /^turned: what was \+Y is now up .*, and by 3° more to lie square$/)
})

test('align_datum levels on the bottom face in the new up direction and lays the long side on +X', () => {
  const bounds = { min: [-10, -5, 0], max: [10, 5, 4] }
  const a = datumArgs({ up: '+y', x: '+x' }, bounds)
  assert.deepEqual(a.primary.plane, { origin: [0, -5, 2], normal: [-0, -1, -0] })
  assert.equal(a.primaryAxis, 'z-')
  assert.deepEqual(a.secondary.points, [[0, 0, 2], [10, 0, 2]])
  assert.equal(a.secondaryAxis, 'x+')
  assert.equal(describe({ up: '+z', x: '+x' }), 'as auto-aligned')
  assert.match(describe({ up: '-y', x: '+z' }), /what was −Y is now up \(\+Z\), and what was \+Z is the long side \(\+X\)/)
})
