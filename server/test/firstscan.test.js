// SPDX-License-Identifier: AGPL-3.0-only
// The recorded scan a first scan is practised on (CAPTURE.md Y98,
// public/firstscan.js): the made-up one goes as its steps say, too near, too
// far, too quick, lost and found; any recording plays the same whichever way
// it is wound; and what a frame cannot see is not counted as seen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ENOUGH, FAR_MM, NEAR_MM, madeRecording, player, thinned } from '../public/firstscan.js'

const made = madeRecording()

test('the made-up recording: each step shows what it says', () => {
  const p = player(made)
  const states = Object.fromEntries(Object.keys(made.parts).map((k) => [k, new Set()]))
  const all = []
  for (let k = 0; k < p.frames; k++) {
    const now = p.to(k)
    all.push(now)
    for (const [name, [a, b]] of Object.entries(made.parts)) if (k >= a && k <= b) states[name].add(now.state)
  }
  assert.deepEqual([...states.distance].sort(), ['far', 'good', 'near'])
  assert.deepEqual([...states.slowly].sort(), ['good', 'quick'])
  assert.deepEqual([...states.lost].sort(), ['good', 'lost'])
  assert.deepEqual([...states.enough], ['good'], JSON.stringify(all.filter((x) => x.k >= made.parts.enough[0] && x.state !== 'good').slice(0, 3)))
  assert.ok(all.every((x) => x.state !== 'near' || x.mm < NEAR_MM) && all.every((x) => x.state !== 'far' || x.mm > FAR_MM))
  // At the end: all of it but the underside, which the table hid, seen often enough.
  let [top, topEnough, under] = [0, 0, 0]
  for (let i = 0; i < p.counts.length; i++) {
    if (made.nor[3 * i + 2] === -1) under += p.counts[i]
    else {
      top++
      if (p.counts[i] >= ENOUGH) topEnough++
    }
  }
  assert.equal(under, 0)
  assert.ok(topEnough / top > 0.95, `${((100 * topEnough) / top).toFixed(1)} % enough`)
  assert.ok(p.counts.length < 60000, `${p.counts.length} points`)
})

test('wound back and on again, it stands as it stood; nothing is seen while lost', () => {
  const p = player(made)
  const [a, b] = made.lost[0]
  p.to(a - 1)
  const [seen, counts] = [p.seen, p.counts.slice()]
  assert.equal(p.to(b).state, 'lost')
  assert.equal(p.seen, seen)
  p.to(p.frames + 10)
  assert.equal(p.at, p.frames - 1)
  p.to(a - 1)
  assert.deepEqual([p.seen, p.counts], [seen, counts])
})

test('what lies behind is not seen, nor what is turned away; a point with no normal is', () => {
  // Two plates, one under the other, looked at from above.
  const pos = []
  const nor = []
  for (let x = -40; x <= 40; x += 2) for (let y = -40; y <= 40; y += 2) for (const [z, nz] of [[0, 1], [-60, 1], [0.001, -1]]) pos.push(x, y, z), nor.push(0, 0, nz)
  const one = { pos: Float32Array.from(pos), nor: Float32Array.from(nor), path: [[1, 0, 0, 300, 0, 0, 0]] }
  const p = player(one)
  const now = p.to(0)
  assert.ok(Math.abs(now.mm - 300) < 1, String(now.mm))
  assert.equal(now.state, 'good', 'the first frame is not too quick')
  const by = [0, 0, 0]
  p.counts.forEach((c, i) => (by[i % 3] += c))
  assert.deepEqual(by, [41 * 41, 0, 0])
  one.nor.fill(0)
  const q = player(one)
  q.to(0)
  assert.ok(q.seen > 41 * 41)
})

test('a large recording is thinned: fewer points and frames, each frame counted for those left out', () => {
  const n = 100000
  const pos = Float32Array.from({ length: 3 * n }, (_, i) => i)
  const t = thinned({ pos, nor: pos, path: Array.from({ length: 1500 }, (_, k) => [k, 0, 0, 300, 0, 0, 0]) })
  assert.deepEqual([t.pos.length / 3, t.path.length, t.step], [33333, 500, 3])
  assert.deepEqual([...t.pos.slice(3, 6)], [9, 10, 11])
})
