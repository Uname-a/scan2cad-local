// SPDX-License-Identifier: AGPL-3.0-only
// Two parts in two live views (STUDIO.md W57; public/twoparts.js): what each side loads, how the two lie to each other,
// one camera for both halves, the line between them, and the one scale.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acrossView, holdLine, howTheyLie, oneScale, panes, sideFiles } from '../public/twoparts.js'
import { defaultRange } from '../public/deviation.js'

test('a side loads its own version’s files, and no readings where none are kept', () => {
  assert.deepEqual(sideFiles({ job: 'j1', n: 3 }), { facts: '/api/jobs/j1/versions/3/side', part: '/api/jobs/j1/versions/3/stl', readings: '/api/jobs/j1/versions/3/reference' })
  assert.equal(sideFiles({ job: 'j2', n: 'now' }, { readings: true }).readings, '/api/jobs/j2/versions/now/reference')
  assert.equal(sideFiles({ job: 'j2', n: 'now' }, { readings: false }).readings, null)
})

const turnZ = (deg, t, mmPerUnit = 1) => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  return { rotation: [c, -s, 0, s, c, 0, 0, 0, 1], translation: t, mmPerUnit }
}
const place = (f, q) => [0, 1, 2].map((i) => f.rotation[3 * i] * q[0] + f.rotation[3 * i + 1] * q[1] + f.rotation[3 * i + 2] * q[2] + f.translation[i])

test('how the two lie: one scan in the same axes, in others (brought together by the scan), other scans, not known', () => {
  const A = turnZ(30, [5, -2, 1])
  const B = turnZ(-75, [0, 9, 4])
  const a = { job: 'j', scan: 's', frame: A }
  assert.deepEqual(howTheyLie(a, { ...a, frame: turnZ(30, [5, -2, 1]) }), { kind: 'same', matrix: null })
  const moved = howTheyLie(a, { job: 'k', scan: 's', frame: B })
  assert.equal(moved.kind, 'moved')
  // A spot of the scan, as the second has it, lands where the first has it.
  const m = moved.matrix
  for (const q of [[0, 0, 0], [10, 3, -7], [-4, 22, 1]]) {
    const inB = place(B, q)
    const got = [0, 1, 2].map((i) => m[4 * i] * inB[0] + m[4 * i + 1] * inB[1] + m[4 * i + 2] * inB[2] + m[4 * i + 3])
    place(A, q).forEach((v, i) => assert.ok(Math.abs(v - got[i]) < 1e-9))
  }
  assert.equal(howTheyLie(a, { ...a, scan: 'x' }).kind, 'other')
  assert.equal(howTheyLie(a, { ...a, frame: turnZ(30, [5, -2, 1], 25.4) }).kind, 'other', 'one file read in other units')
  // Not named: a part's own versions share its scan, two parts are not taken to.
  assert.equal(howTheyLie(a, { ...a, scan: null }).kind, 'same')
  assert.equal(howTheyLie(a, { ...a, job: 'k', scan: null }).kind, 'unknown')
  assert.equal(howTheyLie(a, { ...a, frame: null }).kind, 'unknown')
})

test('one camera fits both halves, whatever the width, and a pointer over either aims it alike', () => {
  for (const w of [800, 801]) {
    const p = panes('beside', w, 400)
    assert.deepEqual(p.a.view.slice(2), p.b.view.slice(2), 'of one size')
    assert.ok(p.a.view[0] + p.a.view[2] <= p.b.view[0] && p.b.view[0] + p.b.view[2] === w, 'not over each other, to the edge')
    assert.equal(p.aspect, p.a.view[2] / 400)
    assert.ok(Math.abs(acrossView('beside', w, 100) - acrossView('beside', w, p.b.view[0] + 100)) < 1e-12)
  }
  assert.equal(acrossView('over', 800, 600), 0.75)
})

test('one over the other: both the whole view, each shown up to the line, which stays within reach', () => {
  const p = panes('over', 1000, 500, 0.3)
  assert.deepEqual([p.a.view, p.b.view], [[0, 0, 1000, 500], [0, 0, 1000, 500]])
  assert.deepEqual([p.a.shown, p.b.shown], [[0, 0, 300, 500], [300, 0, 700, 500]])
  assert.equal(p.aspect, 2)
  assert.deepEqual([holdLine(-3), holdLine(0.4), holdLine(9), holdLine(NaN)], [0.02, 0.4, 0.98, 0.5])
})

test('one scale: the tighter tolerance, a range that shows the wider spread, and none without readings', () => {
  const close = { T: 0.1, values: new Float32Array(100).fill(0.05) }
  const wide = { T: 0.1, values: new Float32Array(100).fill(0.75) }
  assert.deepEqual(oneScale(close, wide, defaultRange), { T: 0.1, R: defaultRange(wide.values, 0.1), sameT: true })
  const loose = oneScale({ ...close, T: 0.3 }, wide, defaultRange)
  assert.deepEqual([loose.T, loose.sameT], [0.1, false])
  assert.equal(oneScale({ T: 0.1, values: null }, wide, defaultRange).sameT, true)
  assert.equal(oneScale({ T: 0.1, values: null }, { T: null, values: null }, defaultRange), null)
})
