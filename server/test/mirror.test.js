// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A symmetric part as half and its mirror (mirror.js): the planes tried, the
// best side kept where it fits as well, and a side the scan never saw left out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { middlePlane, mirrorPart, sideWords, throughRoundAxis } from '../src/mirror.js'

const seen = (lo, hi) => ({ lo, hi, from: ['face', 'face'] })

test('the middle plane of an axis whose two ends the scan shows; none where one was not seen', () => {
  const ends = [seen(-40, 40), seen(10, 60), { lo: 0, hi: 6, from: ['bounds', 'face'] }]
  assert.deepEqual(middlePlane(ends, 0), { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] })
  assert.deepEqual(middlePlane(ends, 1), { kind: 'oriented', point: [0, 35, 0], normal: [0, 1, 0] })
  assert.equal(middlePlane(ends, 2), null, 'the underside it stood on: not seen')
  assert.equal(middlePlane([{ lo: 5, hi: 5 }], 0), null)
  assert.equal(sideWords('y', -1), '−Y')
})

// An engine that scores each plane and side as the table says, and records what was added and restored.
function engine(scores) {
  const calls = []
  let last = null
  let n = 0
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'history_checkpoint') return { json: { checkpoint: `c${++n}` } }
    if (name === 'reverse_feature_add') {
      if (args.feature.kind === 'cutPlane') last = `${args.feature.plane.normal.indexOf(1)}${args.feature.keep}`
      return { json: { status: 'ok' } }
    }
    return { json: {} }
  }
  const score = async () => scores[last] ?? 50
  return { calls, tryCall, score }
}

test('each axis and side tried; the best one built where it fits as well, said in the log', async () => {
  const e = engine({ '01': 92.4, '0-1': 92.5, '11': 80, '1-1': 81 })
  const logs = []
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'Body z', ends: [seen(-40, 40), seen(-25, 25), { lo: 0, hi: 6, from: ['bounds', 'face'] }], T: 0.1, withinT: 92.5, score: e.score, log: (s) => logs.push(s) })
  assert.deepEqual({ axis: m.axis, keep: m.keep, at: m.at, withinT: m.withinT }, { axis: 'x', keep: -1, at: 0, withinT: 92.5 })
  assert.equal(m.tried.length, 4, 'X and Y, both sides; not Z')
  const adds = e.calls.filter(([c]) => c === 'reverse_feature_add').map(([, a]) => a.feature)
  // Four tries of two features each, then the one kept.
  assert.equal(adds.length, 10)
  assert.deepEqual(adds.slice(-2), [
    { kind: 'cutPlane', name: 'Half', body: 'Body z', plane: { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }, keep: -1 },
    { kind: 'mirror', name: 'Mirror', body: 'Body z', plane: { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }, join: true },
  ])
  assert.equal(e.calls.filter(([c]) => c === 'history_restore').length, 4, 'every try taken back')
  assert.match(logs[0], /^Mirrored about the X middle plane: the −X half kept and mirrored/)
})

test('not symmetric: no side fits as well, the part left whole', async () => {
  const e = engine({ '01': 90, '0-1': 88 })
  const logs = []
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'B', ends: [seen(0, 10)], T: 0.1, withinT: 95, score: e.score, log: (s) => logs.push(s) })
  assert.equal(m, null)
  assert.equal(e.calls.filter(([c]) => c === 'reverse_feature_add').length, 4, 'tried, nothing built after')
  assert.match(logs[0], /^Not mirrored: .*90% at best, about X, against 95%/)
})

test('a plane through a round face’s axis is not tried: a shaft’s steps, a centred bore', async () => {
  const x = { kind: 'oriented', point: [0, 0, 0], normal: [1, 0, 0] }
  const shaft = [{ kind: 'cylinder', axis: [0, 0, 2], center: [0.03, 5, 10], radius: 6 }]
  assert.equal(throughRoundAxis(shaft, x), true)
  assert.equal(throughRoundAxis([{ ...shaft[0], center: [20, 0, 10] }], x), false, 'a hole off the plane')
  assert.equal(throughRoundAxis([{ ...shaft[0], axis: [1, 0, 0] }], x), false, 'an axis across the plane')
  assert.equal(throughRoundAxis([{ kind: 'plane', normal: [1, 0, 0], centroid: [0, 0, 0] }], x), false)
  // The engine's faces read once; off the Y plane, only it is tried.
  const e = engine({ '11': 70, '1-1': 70 })
  const describe = e.tryCall
  e.tryCall = async (name, args) => (name === 'reverse_body_describe' ? { json: { bodies: [{ faceList: shaft }] } } : describe(name, args))
  const m = await mirrorPart({ tryCall: e.tryCall, body: 'B', ends: [seen(-6, 6), seen(-6, 6)], T: 0.1, withinT: 93, score: e.score })
  assert.equal(m, null)
  assert.deepEqual(e.calls.filter(([c]) => c === 'reverse_feature_add').map(([, a]) => a.feature.plane.normal.join()), ['0,1,0', '0,1,0', '0,1,0', '0,1,0'])
})
