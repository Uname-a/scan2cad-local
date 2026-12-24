// SPDX-License-Identifier: AGPL-3.0-only
// A broken part carried on past its scan is no fault of the part (src/pastbreak.js; STUDIO.md W44): the numbers are the
// bench's link with one end broken off, made whole by its mirror.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pastBreak, shareOutside } from '../src/pastbreak.js'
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
