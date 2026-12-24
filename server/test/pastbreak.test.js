// SPDX-License-Identifier: AGPL-3.0-only
// A broken part carried on past its scan is no fault of the part (src/pastbreak.js; STUDIO.md W44): the numbers are the
// bench's link with one end broken off, made whole by its mirror.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markCarried, pastBreak, shareCounted, shareOutside } from '../src/pastbreak.js'
import { placeSentence, placesOf } from '../public/places.js'
import { renderReport } from '../src/report.js'

const end = { n: 1, kind: 'excess', mm3: 1517, maxDepth: 22.77, at: [-33.46, -1.25, 2.11], box: { min: [-44.4, -11.9, 0.1], max: [-19.6, 12, 5] } }
const link = { broken: { mode: 'whole' }, route: 'profile', profile: { whole: { axis: 'x', keep: 1, at: -10.461, gain: 20.89, matched: 8.7 } } }

test('the end the mirror made, past what the scan of that side matched, is the part carried on', () => {
  assert.equal(pastBreak(end, link), true)
  // The same on the other side.
  const turned = { ...end, box: { min: [19.6, -12, 0], max: [44.4, 12, 5] } }
  assert.equal(pastBreak(turned, { ...link, profile: { whole: { ...link.profile.whole, keep: -1, at: 10.461 } } }), true)
  assert.equal(pastBreak(end, { ...link, profile: { whole: { ...link.profile.whole, keep: -1 } } }), false)
})

test('a fault is still a fault: on the side the scan has, material missing, or a part not said to be broken', () => {
  assert.equal(pastBreak({ ...end, box: { min: [-15, -12, 0], max: [-5, 12, 5] } }, link), false)
  assert.equal(pastBreak({ ...end, kind: 'missing' }, link), false)
  assert.equal(pastBreak(end, { ...link, broken: null }), false)
  assert.equal(pastBreak(end, { ...link, profile: {} }), false, 'not made whole: the end is the route’s own mistake')
  assert.equal(pastBreak({ ...end, box: undefined }, link), false)
})

test('an AI model’s part: where it said it inferred the missing piece', () => {
  const agent = (at) => ({ broken: { mode: 'piece' }, route: 'agent', agent: { finish: { inferred: [{ region: 'the end', evidence: 'mirrored', at }] } } })
  assert.equal(pastBreak(end, agent([-30, 0, 2])), true)
  assert.equal(pastBreak(end, agent([10, 0, 2])), false)
  assert.equal(pastBreak(end, agent(undefined)), false)
})

test('a gear’s snapped tooth, whole on the gear, is the part carried on; what else stands out there is not', () => {
  const gear = { teeth: 18, module: 2, helixDeg: 0, tipDiameter: 40, rootDiameter: 31, broken: [{ index: 0, angleDeg: 0, tipShort: 4.5 }], at: { origin: [0, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0], from: 0, to: 12 } }
  const made = { broken: { mode: 'whole' }, route: 'profile', profile: { gears: [gear] } }
  const tooth = { kind: 'excess', at: [18, 0, 6], box: { min: [15.4, -1.8, 0], max: [20, 1.8, 12] } }
  assert.equal(pastBreak(tooth, made), true)
  assert.equal(pastBreak({ ...tooth, at: [-18, 0, 6], box: { min: [-20, -1.8, 0], max: [-15.4, 1.8, 12] } }, made), false, 'a tooth the scan has')
  assert.equal(pastBreak({ ...tooth, box: { min: [2, -9, 0], max: [20, 9, 12] } }, made), false, 'more than the tooth')
  assert.equal(pastBreak({ ...tooth, at: [14, 0, 6] }, made), false, 'inside the root circle')
  assert.equal(pastBreak(tooth, { ...made, broken: null }), false)
  assert.deepEqual(markCarried([tooth, { ...tooth, kind: 'missing' }], made).map((p) => Boolean(p.pastBreak)), [true, false])
  assert.deepEqual(markCarried(undefined, null), [])
})

test('the share by the engine’s counts is the run’s own, what lies in two boxes left out once', async () => {
  // The bench's link as the engine counts it: 28639 of 31100, of them 1222 of 3623 at the break.
  assert.deepEqual(await shareCounted(async (box) => (box ? { hits: 1222, all: 3623 } : { hits: 28639, all: 31100 }), [end.box]), { withinT: 99.8, leftOutPct: 11.6 })
  const points = Array.from({ length: 200 }, (_, i) => [i / 10, 0, 0])
  const values = Float32Array.from(points, ([x]) => (x > 4 && x < 9 ? 0.5 : x > 18 ? NaN : 0.01))
  const count = async (box) => {
    const at = points.flatMap(([x], i) => (!box || (x >= box.min[0] && x <= box.max[0]) ? [values[i]] : []))
    return { hits: at.filter((v) => Math.abs(v) <= 0.1).length, all: at.length }
  }
  const box = (a, b) => ({ min: [a, -1, -1], max: [b, 1, 1] })
  for (const boxes of [[box(4, 6)], [box(4, 6), box(5.02, 8.03)], [box(3, 6), box(5.02, 8.03), box(5.51, 12)], [box(1, 2), box(15, 17)]]) {
    assert.deepEqual(await shareCounted(count, boxes), shareOutside({ positions: Float32Array.from(points.flat()), values }, boxes, 0.1), JSON.stringify(boxes))
  }
  assert.equal(await shareCounted(async (b) => (b ? null : { hits: 1, all: 2 }), [end.box]), null)
})

test('the share without the scan at the break: what is left counted as the review does, nothing near being off', () => {
  const positions = new Float32Array([-22, 0, 1, -21, 0, 1, 0, 0, 1, 5, 0, 1, 9, 0, 1, 12, 0, 1])
  const values = new Float32Array([NaN, 0.8, 0.02, -0.05, 0.3, NaN])
  assert.deepEqual(shareOutside({ positions, values }, [end.box], 0.1), { withinT: 50, leftOutPct: 33.3 })
  assert.equal(shareOutside({ positions, values }, [{ min: [-99, -99, -99], max: [99, 99, 99] }], 0.1), null)
})

test('it is said as it is, on the page and in the report, whose own share stays the whole scan’s', () => {
  const places = [{ ...end, pastBreak: true }]
  const [p] = placesOf({ places })
  assert.equal(p.kind, 'carried')
  assert.equal(placeSentence(p, { side: 'left', outer: true }, { t: (s) => s, num: String }), 'The scan ends here; the part was carried on.')
  const md = renderReport({ name: 'link', status: 'not_done', route: 'profile', tolerance: { T: 0.1, why: '' }, review: { withinT: 92.1, places, thisSide: { withinT: 99.8, leftOutPct: 12.1 } }, qa: {}, warnings: [], prep: [] })
  assert.match(md, /92\.1 %/)
  assert.match(md, /\| This side of the break \| 99\.8 % of the scan within ±0\.1 mm, the 12\.1 % of it at the break left out/)
  assert.match(md, /\| 1 \| The scan ends here; the part was carried on \| 1517 \|/)
})
