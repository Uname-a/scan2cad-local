// SPDX-License-Identifier: AGPL-3.0-only
// What is measured on a scan checked against its CAD part (CAPTURE.md Y48): points clicked, typed and from a CSV as
// one kind of record, faces picked with their own tolerance, sizes with their limits; read off a made-up scan of a
// plate with no engine, taken into the verdict and the papers, and changed after the run.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { itemOf, itemsOf, measuredTables, measuredWords, takeMeasured, withItem, withList, withMeasured, withoutItem } from '../src/measureset.js'
import { elementOf, facesOf, findFace, itemsOn, measureItems, nominalAt, pickedFaces, readFaces, signatureOf } from '../src/measured.js'
import { Measuring, measureCheck, statusOf } from '../src/measurerun.js'
import { measureRoutes } from '../src/measureroutes.js'
import { renderInspection } from '../src/inspection.js'
import { renderReport } from '../src/report.js'
import { sizesIn } from '../public/lengths.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { madeUpCheck, plateScan, plateStep, seeded } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))

let step
let dir
let part
const face = (test1) => part.faces.findIndex(test1)
const at = {}
before(async () => {
  step = await plateStep()
  dir = tempDir('s2c-measured-')
  const { gauss } = seeded(3)
  // Made 0.05 too thick, its large hole 0.06 too wide, scanned with 0.01 of scatter.
  await madeUpCheck(dir, { step, scan: plateScan({ thick: 10.05, hole: 10.06, spoil: () => 0.01 * gauss() }) })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  part = readFaces(path.join(dir, 'faces.bin'))
  Object.assign(at, { top: face((f) => f.way[2] > 0.9), bottom: face((f) => f.way[2] < -0.9), side: face((f) => f.kind === 'plane' && f.way[0] > 0.9), front: face((f) => f.kind === 'plane' && f.way[1] < -0.9), large: face((f) => f.radius === 5), small: face((f) => f.radius === 3) })
})

const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)

test('the CAD part under a click: its place and the way it faces, a hole read towards its axis', () => {
  const p = nominalAt(part, [20, 5, 10.3])
  assert.deepEqual([p.at, p.normal, p.face], [[20, 5, 10], [0, 0, 1], at.top])
  near(p.off, 0.3, 1e-6)
  const h = nominalAt(part, [7.4, 15, 5])
  near(h.at[0], 7, 0.01)
  near(h.normal[0], 1, 1e-3)
  assert.equal(nominalAt(part, [20, 5, 60]), null, 'nothing of the part near')
})

test('faces picked are flat, round or neither; a size of one round face or between two', () => {
  assert.deepEqual([elementOf(part, [at.large]).side, elementOf(part, [at.top]).kind], ['bore', 'plane'])
  near(elementOf(part, [at.large]).radius, 5, 1e-4)
  const size = (which) => pickedFaces({ dir, which, as: 'size' })
  assert.deepEqual([size([at.top, at.bottom]).kind, size([at.top, at.bottom]).nominal], ['distance', 10])
  assert.deepEqual([size([at.large]).kind, size([at.large]).nominal], ['diameter', 10])
  assert.deepEqual([size([at.large, at.small]).kind, size([at.large, at.small]).nominal], ['distance', 18])
  assert.deepEqual([size([at.side, at.small]).kind, size([at.side, at.small]).nominal], ['distance', 10])
  assert.deepEqual([size([at.top, at.side]).kind, size([at.top, at.side]).nominal], ['angle', 90])
  assert.equal(size([at.top]).why, 'one-flat')
  assert.equal(size([at.top, at.large]).why, 'not-parallel')
  assert.equal(size([at.top, at.bottom, at.side]).why, 'many')
  assert.equal(size([99]).why, 'gone')
})

/** The items of the test plate, as the window would make them. */
function items() {
  const size = (which) => pickedFaces({ dir, which, as: 'size' })
  const faces = (which) => pickedFaces({ dir, which, as: 'faces' }).faces
  let m = withList(null, { file: 'points.csv', sha256: 'aa', points: [{ name: 'A', at: [20, 5, 10], normal: [0, 0, 1], tolMm: null }] })
  const add = (kind, x) => (m = withItem(m, kind, x).measure)
  add('points', { from: 'click', at: [7, 15, 5], normal: [1, 0, 0], tolMm: 0.05 })
  add('points', { from: 'typed', name: 'Above', at: [20, 5, 11], tolMm: 2 })
  add('points', { from: 'typed', name: 'Nowhere', at: [20, 5, 60] })
  add('faces', { faces: faces([at.top]) })
  add('faces', { name: 'Hole', faces: faces([at.large]), tolMm: 0.02 })
  add('sizes', { name: 'Thickness', ...size([at.top, at.bottom]), lower: 9.9, upper: 10.1 })
  add('sizes', { name: 'Bore', ...size([at.large]), lower: 9.98, upper: 10.03 })
  add('sizes', { name: 'Pitch', ...size([at.large, at.small]), lower: 17.95, upper: 18.05 })
  add('sizes', { name: 'Square', ...size([at.top, at.side]), lower: 89.8, upper: 90.2 })
  return m
}

test('points clicked, typed and from a CSV are one record, read alike; faces and sizes at their own tolerance', () => {
  const m = items()
  assert.deepEqual(m.points.map((p) => [p.name, p.from]), [['A', 'csv'], ['P1', 'click'], ['Above', 'typed'], ['Nowhere', 'typed']])
  const r = measureItems({ dir, items: m, T: 0.1 })
  const [a, p1, above, nowhere] = r.points.list
  near(a.deviationMm, 0.05, 0.006, 'the top')
  near(p1.deviationMm, -0.03, 0.006, 'the bore, wider than drawn: inside the hole wall')
  near(above.deviationMm, -0.95, 0.006, 'from the place typed, not from the part')
  assert.equal(above.offPartMm, 1)
  assert.deepEqual([a.tolMm, p1.tolMm, a.verdict, p1.verdict, nowhere.verdict], [0.1, 0.05, 'in', 'in', 'none'])
  assert.ok(a.u > 0 && a.u < 0.02 && Object.keys(a).join() === Object.keys(p1).join(), 'the same fields')
  const [top, hole] = r.faces.list
  assert.deepEqual([top.name, top.verdict, top.withinPct, top.seenPct], ['F1', 'in', 100, 100])
  near(top.meanMm, 0.05, 0.001)
  assert.equal(hole.verdict, 'out', 'most of it past ±0.02')
  const by = Object.fromEntries(r.sizes.list.map((s) => [s.name, s]))
  near(by.Thickness.value, 10.05, 0.002)
  near(by.Bore.value, 10.06, 0.004)
  near(by.Pitch.value, 18, 0.004)
  near(by.Square.value, 90, 0.03)
  assert.deepEqual(r.sizes.list.map((s) => s.verdict), ['in', 'out', 'in', 'in'])
  assert.deepEqual([r.points.in, r.points.none, r.faces.out, r.sizes.out], [3, 1, 1, 1])
})

test('the scanner’s last check widens each ±, and it is that which leaves a verdict open', () => {
  const m = { sizes: items().sizes }
  const r = measureItems({ dir, items: m, T: 0.1, calibration: { name: 'ball bar', date: '2026-12-01', uPct: 0.03, rmsMm: 0.02 } })
  const by = Object.fromEntries(r.sizes.list.map((s) => [s.name, s]))
  assert.ok(by.Thickness.u > 0.05 && by.Thickness.scannerU > 10 * by.Thickness.scatterU, `${by.Thickness.u}`)
  // Without it the bore was out, the thickness in: now either could be the other.
  assert.deepEqual([by.Thickness.verdict, by.Bore.verdict], ['untold', 'untold'])
})

test('the ± of a part brought back to 20 °C is in each value’s, by its own length, and can leave its verdict open', () => {
  const m = { sizes: items().sizes }
  const read = (twenty, calibration = null) => Object.fromEntries(measureItems({ dir, items: m, T: 0.1, calibration, twenty }).sizes.list.map((s) => [s.name, s]))
  const cold = read(null)
  // 0.5 % of a length: 0.05 mm on the 10 mm thickness, 0.09 on the 18 mm pitch, nothing on an angle.
  const warm = read({ c: 60, uPct: 0.5 })
  const added = (name) => Math.sqrt(warm[name].u ** 2 - cold[name].u ** 2)
  near(added('Thickness'), 0.05, 0.001)
  near(added('Pitch'), 0.09, 0.001)
  assert.equal(warm.Square.u, cold.Square.u)
  assert.equal(warm.Thickness.value, cold.Thickness.value, 'only its ± is wider')
  assert.deepEqual([cold.Thickness.verdict, warm.Thickness.verdict, cold.Pitch.verdict, warm.Pitch.verdict], ['in', 'untold', 'in', 'untold'])
  assert.ok(read({ c: 60, uPct: 0.5 }, { name: 'bar', uPct: 0.5, rmsMm: 0 }).Pitch.u > warm.Pitch.u, 'with the scanner’s own')
  assert.deepEqual(read({ c: 60, unknown: true }), cold)
})

test('part of a hole seen has a larger ±, and says how much was seen', () => {
  const some = tempDir('s2c-measured-')
  const { gauss } = seeded(5)
  return madeUpCheck(some, { step, scan: plateScan({ spoil: () => 0.01 * gauss(), seen: (p) => !(Math.hypot(p[0] - 12, p[1] - 15) < 5.5 && p[1] < 17) }) }).then(() => {
    fs.copyFileSync(path.join(dir, 'faces.bin'), path.join(some, 'faces.bin'))
    const bore = { sizes: items().sizes.filter((s) => s.name === 'Bore') }
    const [part1] = measureItems({ dir: some, items: bore, T: 0.1 }).sizes.list
    const [whole] = measureItems({ dir, items: bore, T: 0.1 }).sizes.list
    assert.ok(part1.u > 2 * whole.u, `${part1.u} against ${whole.u}`)
    assert.ok(part1.seenPct > 20 && part1.seenPct < 55, `${part1.seenPct}`)
    assert.ok(Math.abs(part1.value - 10) <= part1.u)
  })
})

test('a list is checked: names told apart, limits the right way round, a CSV read in once', () => {
  assert.throws(() => itemOf('points', { at: [1, 2] }), /x, y and z/)
  assert.throws(() => itemOf('sizes', { a: [signatureOf(part.faces[at.large])].map((f) => ({ index: at.large, ...f })), kind: 'diameter', lower: 3, upper: 2 }), /above/)
  assert.throws(() => withItem(null, 'planes', {}), /No such kind/)
  const m = items()
  assert.throws(() => withItem(m, 'points', { name: 'A', at: [0, 0, 0] }), /named already/)
  const changed = withItem(m, 'points', { ...m.points[0], tolMm: 0.4 })
  assert.deepEqual([changed.measure.points.length, changed.measure.points[0].tolMm], [m.points.length, 0.4])
  const off = withoutItem(m, m.points[0].id)
  assert.equal(off.points.length, m.points.length - 1)
  assert.equal(withoutItem(m, 'nope'), null)
  const csv = { file: 'points.csv', sha256: 'aa', points: [{ name: 'A', at: [0, 0, 0], normal: null, tolMm: null }] }
  assert.equal(withList(off, csv).points.length, off.points.length, 'the one taken off does not come back with a run again')
  assert.equal(withList(off, { ...csv, sha256: 'bb' }).points.length, off.points.length + 1, 'another CSV is read')
  assert.deepEqual(itemsOf({ points: [{ at: 'x' }, { at: [1, 2, 3] }], later: { datums: 1 } }).later, { datums: 1 }, 'what a later version adds is kept')
})

test('a face is found again by what it is, not by its number', async () => {
  const sig = signatureOf(part.faces[at.top])
  assert.equal(findFace([...part.faces].reverse(), sig, at.top), part.faces.length - 1 - at.top)
  assert.deepEqual(facesOf(part, [{ index: 0, ...sig, area: 5 }]), { gone: 1 })
  // The part drawn again 0.5 thicker: its top is another face, its holes are of another height, its small sides too.
  const file = path.join(tempDir('s2c-measured-'), 'faces.bin')
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file })
  assert.deepEqual(itemsOn({ file, items: items() }).lost, [])
})

test('the verdict with them: one outside fails, one untold leaves a pass open, one not read only in a plan', () => {
  const pass = { pass: true, untold: false, words: 'Pass: 99.5 % of the scan within ±0.1 mm.' }
  const list = (...v) => ({ list: v.map((verdict, i) => ({ name: `S${i + 1}`, verdict })) })
  assert.equal(withMeasured(pass, { sizes: list('in', 'out') }).words, 'Fail: 1 of the 2 sizes outside their limits (S2). 99.5 % of the scan within ±0.1 mm.')
  assert.equal(withMeasured(pass, { faces: list('untold') }).pass, null)
  assert.equal(withMeasured(pass, { faces: list('none') }), pass)
  assert.equal(withMeasured(pass, { faces: list('none') }, { every: true }).untold, true)
  assert.equal(withMeasured({ ...pass, pass: false }, { faces: list('untold') }).pass, false)
  // Measured twice: the whole part's own verdict is what it is taken with each time.
  const result = { inspect: { verdict: pass } }
  takeMeasured(result, { sizes: { ...list('out'), in: 0, out: 1, untold: 0, none: 0 } })
  assert.equal(result.inspect.verdict.pass, false)
  takeMeasured(result, null)
  assert.deepEqual([result.inspect.verdict, result.inspect.sizes], [pass, undefined])
})

test('the papers: three tables with each value’s own ±, in mm or inches, and what the ± leaves out said', async () => {
  const outDir = path.join(dir, 'out')
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
  const lines = []
  await measureCheck({ dir, outDir, base: 'plate', result, measure: items(), T: 0.1, log: (m) => lines.push(m) })
  assert.match(lines[0], /named points: 3 of 4 within, 1 not read; chosen faces: 1 of 2 within, 1 outside; sizes: 3 of 4 within, 1 outside/)
  assert.equal(lines[0], measuredWords(result.inspect))
  assert.equal(statusOf(result), 'not_done')
  const md = renderReport(result)
  const page = renderInspection(result, { outDir, base: 'plate' })
  for (const text of [md, page]) for (const word of ['Named points', 'Chosen faces', 'Sizes', 'Thickness', 'Its own ±', 'No check of the scanner is on record']) assert.ok(text.includes(word), word)
  const [points] = measuredTables(result.inspect, { t: en, sz: sizesIn('mm', { num: (v, d) => v.toFixed(d) }) })
  assert.deepEqual(points.rows.map((r) => r.cells[0]), ['A', 'P1', 'Above', 'Nowhere'], 'one table for all three ways')
  assert.match(renderReport(result, { sizes: 'in' }), /\| Thickness \| distance \| 0\.3937 \|/)
  const csv = fs.readFileSync(path.join(outDir, 'plate_points.csv'), 'utf8').split('\r\n')
  assert.match(csv[0], /deviation_mm,plus_minus_mm,tolerance_mm,verdict,.*from$/)
  assert.deepEqual(csv.slice(1, 5).map((l) => l.split(',').at(-1)), ['csv', 'click', 'typed', 'typed'])
  assert.match(fs.readFileSync(path.join(outDir, 'plate_measured.csv'), 'utf8'), /diameter,Bore,10,9\.98,10\.03,10\.0\d+,/)
})

/** The queue's store, as much of it as is asked. */
function store(jobDir, job) {
  return { get: (id) => (id === 'j1' ? job : null), dirOf: () => jobDir, log: () => {}, setMeasured: (id, x) => Object.assign(job, x.result ? { status: x.result.status } : {}, x.measure ? { measure: x.measure } : {}, x.fields ? { fields: x.fields } : {}, { outputs: x.outputs }) }
}

test('after the run: measured again at each change, the result and the papers written, the PDF once, a job at work refused', async () => {
  const j = tempDir('s2c-measured-')
  const { gauss } = seeded(9)
  await madeUpCheck(j, { step, scan: plateScan({ step: 0.8, thick: 10.05, spoil: () => 0.01 * gauss() }) })
  fs.writeFileSync(path.join(j, 'out', 'plate_inspection.pdf'), 'old')
  const job = { id: 'j1', status: 'done' }
  const printed = []
  let print
  const done = new Promise((r) => (print = r))
  const measuring = new Measuring({ jobs: store(j, job), settings: () => ({}), wait: 5, printPdf: async (f) => (printed.push(f), setTimeout(print, 20), Buffer.from('%PDF')) })
  const ask = async (m, p, body = {}) => {
    let got
    const was = await measureRoutes({ req: {}, res: {}, p, m, send: (_, code, x) => (got = { code, ...x }), readJson: async () => body, measuring })
    return was ? got : null
  }
  assert.equal(await ask('GET', '/api/jobs/j1/other'), null)
  const under = await ask('POST', '/api/jobs/j1/measure/under', { at: [20, 5, 10.05] })
  assert.deepEqual([under.code, under.normal], [200, [0, 0, 1]])
  // Two at once: both are kept.
  const [, two] = await Promise.all([ask('POST', '/api/jobs/j1/measure/points', { from: 'click', at: under.at, normal: under.normal }), ask('POST', '/api/jobs/j1/measure/sizes', { which: [at.top, at.bottom], under: 0.02, over: 0.02 })])
  assert.equal(two.code, 200)
  assert.deepEqual([two.measure.points.length, two.measure.sizes[0].lower, two.measure.sizes[0].upper], [1, 9.98, 10.02])
  assert.deepEqual([job.status, two.inspect.verdict.pass, two.inspect.sizes.list[0].verdict], ['not_done', false, 'out'])
  // The papers' timer holds no process open: with nothing else going on, the test would end before it.
  const open = setInterval(() => {}, 1000)
  await done
  clearInterval(open)
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(printed.length, 1, 'printed once for both')
  const result = JSON.parse(fs.readFileSync(path.join(j, 'result.json'), 'utf8'))
  assert.deepEqual([result.inspection.pdf, result.inspect.sizes.out, result.measure.points.length], [true, 1, 1])
  assert.ok(fs.readFileSync(path.join(j, 'out', 'plate_REPORT.md'), 'utf8').includes('| S1 | distance |'))
  // The head of its papers, typed once it is measured (Y52): on all of them, and nothing measured is another.
  const headed = await ask('POST', '/api/jobs/j1/measure/header', { project: 'Pumps', inspector: '<b>M</b>', serial: '7' })
  assert.deepEqual([headed.code, headed.fields, job.fields], [200, { project: 'Pumps', inspector: '<b>M</b>', serial: '7' }, headed.fields])
  assert.deepEqual([headed.measure.points.length, headed.inspect.sizes.list[0].value], [1, two.inspect.sizes.list[0].value])
  const data = JSON.parse(fs.readFileSync(path.join(j, 'out', 'plate_inspection.json'), 'utf8'))
  assert.deepEqual([data.project, data.part.serial, data.inspector, data.characteristics.find((c) => c.name === 'S1').result], ['Pumps', '7', '<b>M</b>', 'fail'])
  assert.match(fs.readFileSync(path.join(j, 'out', 'plate_inspection.csv'), 'utf8'), /^\ufeffproject,Pumps\r\n/)
  assert.match(fs.readFileSync(path.join(j, 'out', 'plate_REPORT.md'), 'utf8'), /\| Project \| Pumps \|/)
  // The size taken off: the part passes again, by the whole part's own verdict.
  const less = await ask('DELETE', `/api/jobs/j1/measure/${two.measure.sizes[0].id}`)
  assert.deepEqual([less.inspect.verdict.pass, job.status], [true, 'done'])
  assert.equal((await ask('DELETE', '/api/jobs/j1/measure/nope')).code, 404)
  assert.match((await ask('POST', '/api/jobs/j1/measure/sizes', { which: [at.top], under: 0.1, over: 0.1 })).error, /face opposite/)
  assert.equal((await ask('POST', '/api/jobs/j1/measure/under', { at: [0, 0, 90] })).code, 422)
  job.status = 'running'
  assert.equal((await ask('POST', '/api/jobs/j1/measure/points', { at: [0, 0, 0] })).code, 409)
  assert.equal((await ask('GET', '/api/jobs/none/measure')).code, 404)
  measuring.stop()
})
