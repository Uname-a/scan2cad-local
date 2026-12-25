// SPDX-License-Identifier: AGPL-3.0-only
// What Studio asks the engine for, for reference geometry made of other (public/studio/refermade.js, PARITY.md X10): its
// parents, never numbers read off them, so that it follows them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alongOf, furthestOf, meanOf } from '../public/studio/refermade.js'

test('a mean plane, a line along another and the furthest place name what they are made from', () => {
  assert.deepEqual(meanOf([{ id: 3 }, { id: 1 }, { id: 7 }]), { kind: 'plane', method: 'plane-mean', refs: [3, 1, 7] })
  assert.deepEqual(alongOf({ id: 4, kind: 'cylinder' }, { id: 9 }), { kind: 'line', method: 'line-parallel-point', refs: [4, 9] })
  assert.deepEqual(alongOf({ id: 4, kind: 'plane' }, { id: 9 }), { kind: 'line', method: 'line-plane-point', refs: [4, 9] }, 'along a plane’s normal')
  assert.deepEqual(furthestOf({ id: 5 }, -1, true), { kind: 'plane', method: 'plane-furthest', refs: [5], params: { side: -1 } })
})

test('the furthest place along an axis is asked for by the plane across it, that side of it', () => {
  const asked = (w) => {
    const { refs, params } = furthestOf(w, undefined, false)
    return `${refs[0]} ${params.side}`
  }
  assert.deepEqual(['+X', '−X', '+Y', '−Y', '+Z', '−Z'].map(asked), ['YZ 1', 'YZ -1', 'XZ 1', 'XZ -1', 'XY 1', 'XY -1'])
})
