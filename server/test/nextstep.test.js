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

test('walls too thin to be made come before the places that are off', () => {
  const skins = { fins: { list: [{ hair: true, at: [0, 0, 8], thickMm: [0.001, 0.001], sizeMm: [6, 6] }] } }
  assert.match(nextSteps({ grade: 'close', result: result({ ...skins, review: { places: [{ n: 1 }] } }) })[0].why, /too thin to be made/)
  assert.match(nextSteps({ grade: 'close', result: result({ ...skins, review: { places: [{ n: 1, pastBreak: true }], thisSide: { withinT: 99.9 } } }) })[0].why, /too thin to be made/)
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

test('walls that lean by a draft say nothing of the axes; a scan that leans whole does (askew.js)', () => {
  // The bench's moulded cover: its largest flat face leans 1.489°, the scan as a whole not at all.
  assert.deepEqual(ids(builtIn({ align: { largestTiltDeg: 1.489, askew: { deg: 0, up: [0, 0, 1], x: [1, 0, 0] } } })), ['improve', 'where'])
  // Laid askew, though its largest face happens to be straight.
  const [first] = nextSteps({ grade: 'close', result: result({ align: { largestTiltDeg: 0.1, askew: { deg: 2.5, up: [0, 0.04, 1], x: [1, 0, 0] } } }) })
  assert.equal(first.id, 'axes')
  assert.equal(first.vars.deg, 2.5)
  assert.match(first.why, /as a whole leans/)
  // Laid anew by the model since: what was read before is not of the axes it has.
  assert.deepEqual(ids(result({ realigned: true, align: { largestTiltDeg: 3, askew: { deg: 3 } } })), ['where'])
})

test('a broken part carried on past its scan: nothing to improve there, and said so', () => {
  const end = { n: 1, kind: 'excess', pastBreak: true }
  const link = (review, more) => builtIn({ ...more, review: { withinT: 92.1, places: [end], thisSide: { withinT: 99.8, leftOutPct: 12 }, ...review } })
  assert.deepEqual(ids(link()), ['where'])
  const [where] = nextSteps({ grade: 'close', result: link(), ai: true })
  assert.match(where.why, /that is no fault\. Of the rest of the scan \{pct\} %/)
  assert.equal(where.vars.pct, 99.8)
  assert.match(nextSteps({ grade: 'close', result: link({ thisSide: null }), ai: true })[0].why, /no fault\.$/)
  // Something else is off too: a model can still help.
  assert.deepEqual(ids(link({ places: [end, { n: 2, kind: 'missing' }] })), ['improve', 'where'])
  assert.deepEqual(ids(link({ thisSide: { withinT: 93, leftOutPct: 12 } })), ['improve', 'where'])
  assert.deepEqual(ids(link({}, { angles: { limitDeg: 0.5, off: 2 } })), ['improve', 'where'])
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
  const all = nextSteps({ grade: 'look', ai: true, takes: true, photo: true, result: builtIn({ review: { withinT: 5 }, align: { largestTiltDeg: 3 }, unitsHint: { sizeMm: [1, 1, 1] }, scanAdvice: [{ kind: 'noisy' }, { kind: 'missing', pct: 30 }] }) })
  assert.deepEqual(all.map((s) => s.id).sort(), Object.keys(BUTTONS).sort())
})

test('a side never scanned: a scan of it added, where the part takes one, after looking where it is off', () => {
  assert.deepEqual(nextSteps({ grade: 'look', ai: true, takes: true, result: result({ scanAgain: { places: [{ why: 'thin' }] } }) }).map((s) => s.id), ['where', 'scan'], 'some places alone (Y91)')
  const missing = (unseen) => ({ scanAdvice: [{ kind: 'missing', pct: 31, unseen }] })
  assert.deepEqual(ids(result(missing(['-z']))), ['where'], 'not where the part takes no scan')
  assert.deepEqual(ids(builtIn(missing(['-z'])), { takes: true }), ['improve', 'where', 'scan'])
  const steps = nextSteps({ grade: 'close', takes: true, result: result(missing([])) })
  assert.equal(steps.at(-1).vars.pct, 31)
  assert.ok(BUTTONS.scan)
  // A photo of it, where an AI model that sees can be asked for changes (ROADMAP.md A10).
  assert.deepEqual(ids(builtIn(missing(['-z'])), { takes: true, photo: true }), ['improve', 'where', 'scan', 'photo'])
})
