// SPDX-License-Identifier: AGPL-3.0-only
// What to do next with a part that is no good match (public/nextstep.js; STUDIO.md W44): the choice, over made-up results.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUTTONS, nextSteps } from '../public/nextstep.js'

const result = (more = {}) => ({ route: 'agent', tolerance: { T: 0.1 }, align: { largestTiltDeg: 0.02 }, angles: { limitDeg: 0.5, off: 0 }, scanAdvice: [], ...more, review: { withinT: 92, places: [], ...more.review } })
const ids = (r, more = {}) => nextSteps({ grade: 'close', result: r, ai: true, ...more }).map((s) => s.id)
const builtIn = (more) => result({ route: 'profile', ...more })

test('a good match, a part still being built, a cleanup: nothing to do next', () => {
  for (const grade of ['good', 'busy', 'failed', '']) assert.deepEqual(ids(builtIn(), { grade }), [])
  assert.deepEqual(ids(null), [])
  assert.deepEqual(ids(result({ clean: {} })), [])
})

test('there is always one thing to do: to look where it is off', () => {
  const [only, ...rest] = nextSteps({ grade: 'look', result: result() })
  assert.equal(only.id, 'where')
  assert.equal(rest.length, 0)
  assert.match(only.why, /No one place stands out/)
  assert.match(nextSteps({ grade: 'look', result: result({ review: { places: [{ n: 1 }] } }) })[0].why, /worst first/)
  assert.match(nextSteps({ grade: 'close', result: result({ angles: { limitDeg: 0.5, off: 2 } }) })[0].why, /faces that lean/)
})

test('a part never judged has nothing to point at: its sentence says to build it again', () => {
  assert.deepEqual(ids(result({ review: { withinT: null } })), [])
})

test('built with no AI model: improved with one, where one is set up', () => {
  assert.deepEqual(ids(builtIn()), ['improve', 'where'])
  assert.deepEqual(ids(builtIn(), { ai: false }), ['where'])
  assert.deepEqual(ids(result()), ['where'], 'an AI model made this one')
})

test('hardly anything of it fits: built again rather than gone on from', () => {
  assert.deepEqual(ids(builtIn({ review: { withinT: 2.4 } })), ['again', 'improve', 'where'])
  assert.deepEqual(ids(builtIn({ review: { withinT: 20 } })), ['improve', 'where'])
})

test('the size comes before all else: in the wrong unit every other number is wrong', () => {
  const steps = nextSteps({ grade: 'look', ai: true, result: builtIn({ unitsHint: { sizeMm: [2, 1, 0.5], ifInches: [50.8, 25.4, 12.7] } }) })
  assert.deepEqual(steps.map((s) => s.id), ['units', 'improve', 'where'])
  assert.equal(steps[0].vars.size, '2 × 1 × 0.5')
})

test('the axes only where the scan itself lies askew, not by the angles off', () => {
  // The bench's fridge bracket: 20 of its 40 faces off, its largest face straight.
  assert.deepEqual(ids(result({ align: { largestTiltDeg: 0.098 }, angles: { limitDeg: 0.5, off: 60 } })), ['where'])
  assert.deepEqual(ids(result({ align: { largestTiltDeg: 1.4 } })), ['axes', 'where'])
  assert.deepEqual(ids(result({ align: {} })), ['where'])
})

test('a rough scan helps the next one: last, and not where a spray was already used', () => {
  const noisy = { kind: 'noisy', faces: 3 }
  assert.deepEqual(ids(result({ scanAdvice: [noisy] })), ['where', 'spray'])
  assert.deepEqual(ids(result({ scanAdvice: [{ ...noisy, sprayed: true }] })), ['where'])
  assert.deepEqual(ids(result({ scanAdvice: [{ kind: 'missing', pct: 30 }] })), ['where'], 'a side can not be added to a part yet (ROADMAP B8)')
})

test('a scan held against the person’s own CAD part: nothing here builds that part again', () => {
  assert.deepEqual(ids(builtIn({ inspect: { reference: 'part.step' }, align: { largestTiltDeg: 3 } })), ['where'])
})

test('every help has its button', () => {
  const all = nextSteps({ grade: 'look', ai: true, result: builtIn({ review: { withinT: 5 }, align: { largestTiltDeg: 3 }, unitsHint: { sizeMm: [1, 1, 1] }, scanAdvice: [{ kind: 'noisy' }] }) })
  assert.deepEqual(all.map((s) => s.id).sort(), Object.keys(BUTTONS).sort())
})
