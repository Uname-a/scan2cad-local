// SPDX-License-Identifier: AGPL-3.0-only
// A repeatability study (repeatability.js, CAPTURE.md Y93): against the published method's own worked example, on
// made-up studies whose scatter is known, and through a plan from its first scan to the papers of the parts after it.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tempDir, removeMade } from './revoproject.js'
import { seeded } from './madeupcheck.js'
import { chi2At, fOver, studyCsv, studyFrom, studyOf, varianceOf, wholeTable } from '../src/repeatability.js'
import { laidBy } from '../src/plancharts.js'
import { measuredHtml, measuredMarkdown, takeMeasured } from '../src/measureset.js'
import { Plans, planRef } from '../src/plans.js'
import { studyVerdict, studyWords } from '../public/app/planstudy.js'
after(removeMade)

const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a}, not ${b}`)

// AIAG, Measurement Systems Analysis, 4th edition, the gauge R&R study of chapter III: ten parts, three appraisers, three trials.
const AIAG = {
  A: [[0.29, -0.56, 1.34, 0.47, -0.8, 0.02, 0.59, -0.31, 2.26, -1.36], [0.41, -0.68, 1.17, 0.5, -0.92, -0.11, 0.75, -0.2, 1.99, -1.25], [0.64, -0.58, 1.27, 0.64, -0.84, -0.21, 0.66, -0.17, 2.01, -1.31]],
  B: [[0.08, -0.47, 1.19, 0.01, -0.56, -0.2, 0.47, -0.63, 1.8, -1.68], [0.25, -1.22, 0.94, 1.03, -1.2, 0.22, 0.55, 0.08, 2.12, -1.62], [0.07, -0.68, 1.34, 0.2, -1.28, 0.06, 0.83, -0.34, 2.19, -1.5]],
  C: [[0.04, -1.38, 0.88, 0.14, -1.46, -0.29, 0.02, -0.46, 1.77, -1.49], [-0.11, -1.13, 1.09, 0.2, -1.07, -0.67, 0.01, -0.56, 1.45, -1.77], [-0.15, -0.96, 0.67, 0.11, -1.45, -0.49, 0.21, -0.49, 1.87, -2.16]],
}
const rowsOf = (study) => Object.entries(study).flatMap(([person, times]) => times.flatMap((t) => t.map((value, part) => ({ part, person, value }))))

test('the published worked example, to its own figures', () => {
  const v = varianceOf(wholeTable(rowsOf(AIAG)))
  assert.equal(v.folded, true, 'its part and person’s product does not stand out')
  near(v.repeat, 0.199933, 5e-6)
  near(v.person, 0.226838, 5e-6)
  near(v.both, 0.302373, 5e-6)
  near(v.part, 1.042327, 5e-6)
  assert.equal(v.groups, 4)
  // Of the total variation, as it prints them: 18.4, 20.9, 27.9 and 96.0 %.
  const total = Math.hypot(v.both, v.part)
  assert.deepEqual([v.repeat, v.person, v.both, v.part].map((x) => Number(((100 * x) / total).toFixed(1))), [18.4, 20.9, 27.9, 96])
  const s = studyOf(rowsOf(AIAG), { lower: -4, upper: 4 })
  assert.deepEqual([s.parts, s.people, s.times, s.left, s.verdict], [10, ['A', 'B', 'C'], 3, 0, 'some'])
  near(s.shares.both, (6 * 0.302373) / 8, 1e-4)
  assert.ok(s.shares.low < s.shares.both && s.shares.high > 2 * s.shares.both, 'three people say little of people')
})

test('the tails of F and chi-square, by their tables', () => {
  near(fOver(4.256, 2, 9), 0.05, 1e-4)
  near(fOver(2.0, 18, 60), 0.0238, 3e-4)
  near(fOver(0.434, 18, 60), 0.974, 1e-3)
  near(chi2At(0.025, 2), 0.05064, 1e-5)
  near(chi2At(0.975, 2), 7.3778, 1e-4)
  near(chi2At(0.95, 60), 79.082, 1e-3)
})

test('made-up studies: the scatter put in is the scatter found, its range holds it, and the verdict is by it', () => {
  const { gauss } = seeded(9)
  const made = (repeat, person, product = 0) => {
    const rows = []
    const by = [0, 1, 2].map(() => person * gauss())
    for (let p = 0; p < 10; p++) {
      const part = 0.05 * gauss()
      for (let o = 0; o < 3; o++) {
        const own = product * gauss()
        for (let r = 0; r < 3; r++) rows.push({ part: `n${p}`, person: `o${o}`, value: 10 + part + by[o] + own + repeat * gauss() })
      }
    }
    return rows
  }
  const N = 200
  for (const [repeat, person, product] of [[0.01, 0.01, 0], [0.004, 0.012, 0.006]]) {
    const truth = Math.hypot(repeat, person, product)
    let held = 0
    let sum = 0
    for (let i = 0; i < N; i++) {
      const v = varianceOf(wholeTable(made(repeat, person, product)))
      sum += v.both ** 2
      held += v.range[0] <= truth && truth <= v.range[1]
    }
    near(Math.sqrt(sum / N) / truth, 1, 0.1)
    assert.ok(held >= 0.9 * N, `${held} of ${N} ranges hold it`)
  }
  assert.equal(studyOf(made(0.001, 0.001), { lower: 9.9, upper: 10.1 }).verdict, 'good')
  assert.equal(studyOf(made(0.02, 0.01), { lower: 9.9, upper: 10.1 }).verdict, 'unfit')
})

test('only a whole table counts: who and what is missing in it is left out, and too little is said to be', () => {
  const rows = rowsOf(AIAG)
  const some = wholeTable([...rows, { part: 0, person: 'A', value: 9 }, { part: 11, person: 'A', value: 9 }])
  assert.deepEqual([some.parts.length, some.people, some.times, some.left, some.cells[0][0]], [10, ['A', 'B', 'C'], 3, 2, [0.41, 0.64, 9]], 'of four the last three')
  // C measured one or two parts only: without C, all ten.
  for (const few of [1, 2]) {
    const less = wholeTable(rows.filter((r) => r.person !== 'C' || r.part < few))
    assert.deepEqual([less.parts.length, less.people], [10, ['A', 'B']])
  }
  assert.deepEqual(wholeTable(rows.filter((r) => r.person !== 'C' || r.part < 8)).people.length, 3)
  assert.equal(studyOf(rows.filter((r) => r.part === 0), { lower: -1, upper: 1 }).verdict, null, 'one part is no study')
  assert.equal(studyOf([], { lower: -1, upper: 1 }).parts, 0)
  const alone = rows.filter((r) => r.person === 'A')
  const wide = studyOf(alone, { lower: -40, upper: 40 })
  assert.deepEqual([wide.person, wide.shares.both, wide.verdict], [null, null, null], 'of the person nothing is known')
  assert.equal(studyOf(alone, { lower: -1, upper: 1 }).verdict, 'unfit', 'the repeats alone are too many')
  const one = studyOf(rows, { lower: null, upper: 4 })
  assert.deepEqual([one.shares, one.verdict], [null, null])
  assert.match(studyVerdict(one).text, /one limit only/)
  assert.match(studyVerdict(wide).text, /one person only/)
  assert.match(studyVerdict(studyOf([], {})).text, /two parts or more/)
})

test('through a plan: begun, its scans counted by number and inspector, ended, and said on the papers after it', async () => {
  const dir = tempDir('s2c-study-')
  const step = path.join(dir, 'plate.step')
  fs.writeFileSync(step, 'ISO-10303-21;')
  const plans = new Plans({ dir: path.join(dir, 'plans') })
  const at = (id, name) => ({ id, name, at: [0, 0, 1], normal: [0, 0, 1], tolMm: 0.1 })
  const measure = { points: [at('aaaa1111', 'P1'), at('bbbb2222', 'P2')], faces: [], sizes: [] }
  const p = await plans.create({ name: 'Plate', step, tolerance: 0.2, measure })
  const { gauss } = seeded(3)
  let n = 0
  const run = (fields, values = null) => {
    const own = values ?? [0.001 * gauss(), 0.05 * gauss()]
    const point = (id, name, v) => ({ id, name, deviationMm: v, u: 0.005, tolMm: 0.1, verdict: 'in' })
    return plans.finished({ id: `j${++n}`, name: `${n}.stl`, plan: planRef(plans.get(p.id)), fields }, { dir, result: { inspect: { verdict: { pass: true, withinT: 99, T: 0.2 }, points: { points: [point('aaaa1111', 'P1', own[0]), point('bbbb2222', 'P2', own[1])] } } } })
  }
  const study = () => studyFrom(plans.get(p.id), plans.history(p.id, Infinity))
  run({ serial: '1', inspector: 'Ann' })
  assert.equal(study(), null)
  await new Promise((r) => setTimeout(r, 3))
  plans.study(p.id, true)
  for (const inspector of ['Ann', 'Ben']) for (let k = 0; k < 2; k++) for (const serial of ['1', '2', '3']) run({ serial, inspector: k ? inspector.toLowerCase() : inspector })
  run({ serial: '4' })
  run({ serial: '5', inspector: 'Ann' }, [0.01, 0.02])
  run({ serial: '5', inspector: 'Ann' }, [0.01, 0.02])
  const s = study()
  assert.deepEqual([s.on, s.runs, s.unnamed, s.again, s.people], [true, 13, 1, 1, [{ name: 'Ann', runs: 7, parts: 4 }, { name: 'Ben', runs: 6, parts: 3 }]])
  assert.deepEqual(s.dimensions.map((d) => [d.name, d.parts, d.people, d.times, d.verdict]), [['P1', 3, ['Ann', 'Ben'], 2, 'good'], ['P2', 3, ['Ann', 'Ben'], 2, 'unfit']])
  assert.equal(studyWords(s), 'Ann: 7 scans of 4 parts; Ben: 6 scans of 3 parts. 1 scan has no serial number or no inspector and is not counted. 1 was the same scan again and is not counted.')
  // Who measured it, typed after the run.
  plans.numbered({ id: `j${n - 2}`, plan: { id: p.id }, fields: { serial: '4', inspector: 'Ben' } })
  assert.equal(study().unnamed, 0)
  assert.equal(planRef(plans.get(p.id)).unfit, undefined, 'nothing is said before it has ended')
  plans.study(p.id, false)
  const { unfit } = planRef(plans.get(p.id))
  assert.deepEqual(unfit.map((x) => [x.id, x.name, x.share > 0.3]), [['bbbb2222', 'P2', true]])
  await new Promise((r) => setTimeout(r, 3))
  run({ serial: '9', inspector: 'Cas' })
  assert.equal(study().people.length, 2, 'a run after it is none of it')
  const csv = studyCsv(plans.get(p.id), plans.history(p.id, Infinity))
  assert.match(csv, /\r\nP2,deviation,-0\.1,0\.1,3,2,2,.*not fit for this dimension/)
  assert.match(csv, /\r\nwhen,scan,number,person,P1,P2\r\n/)

  // On the next part's papers, of what is measured there; gone again where it is measured without the plan.
  const result = { inspect: { verdict: { pass: true, withinT: 99, T: 0.2, words: '' } } }
  const read = { points: { list: [{ id: 'bbbb2222', name: 'P2', nominal: [0, 0, 1], deviationMm: 0, u: 0.01, tolMm: 0.1, verdict: 'in' }], in: 1, out: 0, untold: 0, none: 0 } }
  const papers = { t: (k, v = {}) => k.replace(/\{(\w+)\}/g, (_, x) => v[x]), sz: { num: String, words: (x) => x }, esc: String }
  takeMeasured(result, read, { measure, unfit })
  assert.match(measuredHtml(result.inspect, papers), /^<p class="warning">Not fit to be measured this way: P2 \(\d+ %\)\./)
  assert.match(measuredMarkdown(result.inspect, papers)[0], /^\*\*Not fit to be measured/)
  takeMeasured(result, read, { measure })
  assert.doesNotMatch(measuredHtml(result.inspect, papers), /Not fit/)
  // Wider limits: the old runs were held to others, so the study says nothing of them.
  plans.change(p.id, { measure: { ...measure, points: [at('aaaa1111', 'P1'), { ...at('bbbb2222', 'P2'), tolMm: 0.5 }] } })
  assert.deepEqual(plans.get(p.id).study.unfit, [])
  assert.equal(laidBy('a').length, 12)
})
