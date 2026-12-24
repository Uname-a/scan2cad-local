// SPDX-License-Identifier: AGPL-3.0-only
// The scan set by three datums (ROADMAP B7, src/datums.js), 3-2-1: where it puts a made-up scan whose true place is
// known, and whether the ± it passes on to each value covers the truth 95 times in 100. Seeded; TRIALS in the
// environment for a longer run.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { datumRules, moved, setBy, turned } from '../src/datums.js'
import { fitElement, moveRow, readSize, scatterOf, sizeOf, spread } from '../src/featurefit.js'
import { inspectBrief } from '../src/jobs.js'
import { measureItems, pickedFaces, readFaces } from '../src/measured.js'
import { characteristicsOf, firstArticleCsv, itemsOf, measuredTables, notSetWords, takeMeasured, withDatums, withoutItem } from '../src/measureset.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { sizesIn } from '../public/lengths.js'
import { madeUpCheck, offPlate, plateScan, plateStep, scanner, seeded, tallies, writeScan } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const TRIALS = Number(process.env.TRIALS) || 60
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)

/** A small rigid move, as what the best fit leaves: up to mm and deg each way. */
function nudge({ rnd }, mm, deg) {
  const [a, b, c] = [0, 0, 0].map(() => ((2 * rnd() - 1) * deg * Math.PI) / 180)
  const [x, y, z] = [Math.cos, Math.sin].map((f) => [f(a), f(b), f(c)]).reduce((C, S) => C.map((v, i) => [v, S[i]]))
  const R = [
    [y[0] * z[0], x[1] * y[1] * z[0] - x[0] * z[1], x[0] * y[1] * z[0] + x[1] * z[1]],
    [y[0] * z[1], x[1] * y[1] * z[1] + x[0] * z[0], x[0] * y[1] * z[1] - x[1] * z[0]],
    [-y[1], x[1] * y[0], x[0] * y[0]],
  ]
  return { R, t: [0, 0, 0].map(() => (2 * rnd() - 1) * mm) }
}

const DOWN = { kind: 'plane', n: [0, 0, -1] }
const flatAt = (n, at) => ({ kind: 'plane', n, at })
const holeAt = (at, radius) => ({ kind: 'cylinder', axis: [0, 0, 1], at, radius, side: 'bore' })

test('three faces that do not set a part are refused, each by which it is', () => {
  const [A, side, end] = [{ ...DOWN, at: [0, 0, 0] }, flatAt([0, -1, 0], [20, 0, 5]), flatAt([-1, 0, 0], [0, 15, 5])]
  const [h1, h2] = [holeAt([10, 10, 5], 3), holeAt([50, 10, 5], 3)]
  for (const three of [[A, side, end], [A, side, h1], [A, h1, h2], [A, h1, side]]) assert.equal(datumRules(three).rules.length, 6)
  assert.deepEqual(datumRules([h1, side, end]), { why: 'flat', which: 0 })
  assert.deepEqual(datumRules([A, flatAt([0, 0, 1], [0, 0, 10]), end]), { why: 'across', which: 1 })
  assert.deepEqual(datumRules([A, { ...h1, axis: [1, 0, 0] }, end]), { why: 'square', which: 1 })
  assert.deepEqual(datumRules([A, side, flatAt([0, 1, 0], [20, 30, 5])]), { why: 'same', which: 2 })
  assert.deepEqual(datumRules([A, h1, { ...h1, radius: 5 }]), { why: 'same', which: 2 })
  // A side with 3° of draft still stands across.
  assert.ok(datumRules([A, flatAt([0, -Math.cos(0.05), Math.sin(0.05)], [20, 0, 5]), end]).rules)
})

test('a scan put anywhere near is brought back to where its datums say, whatever the rest of it does', () => {
  const s = seeded(7)
  const flat = (e, a, b) => {
    const u = Math.abs(e.n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]
    const v = Math.abs(e.n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]
    const out = []
    for (let x = -a / 2; x < a / 2; x += 0.5) for (let y = -b / 2; y < b / 2; y += 0.5) out.push(e.at.map((q, i) => q + x * u[i] + y * v[i]))
    return out
  }
  const round = (e) => Array.from({ length: 800 }, (_, i) => [e.at[0] + e.radius * Math.cos(0.37 * i), e.at[1] + e.radius * Math.sin(0.37 * i), e.at[2] - 4 + i / 100])
  const [A, B, C] = [{ ...DOWN, at: [20, 15, 0] }, flatAt([0, -1, 0], [20, 0, 5]), flatAt([-1, 0, 0], [0, 15, 5])]
  const [h1, h2] = [holeAt([12, 15, 5], 5), holeAt([60, 22, 5], 3)]
  for (const [three, clouds] of [
    [[A, B, C], [flat(A, 40, 30), flat(B, 40, 10), flat(C, 30, 10)]],
    [[A, B, h1], [flat(A, 40, 30), flat(B, 40, 10), round(h1)]],
    [[A, h1, h2], [flat(A, 40, 30), round(h1), round(h2)]],
    [[A, h1, C], [flat(A, 40, 30), round(h1), flat(C, 30, 10)]],
  ]) {
    const off = nudge(s, 0.6, 1)
    const { move } = setBy(three, clouds.map((c) => Float64Array.from(c.flatMap((p) => moved(off, p)))))
    for (const p of [[0, 0, 0], [90, 40, 20]]) near(Math.hypot(...moved(move, moved(off, p)).map((v, i) => v - p[i])), 0, 2e-4, 'back where it was')
  }
  assert.deepEqual(setBy([A, B, C], [flat(A, 40, 30), [], flat(C, 30, 10)].map((c) => Float64Array.from(c.flat()))), { missing: [1] })
})

test(`the ± passed on by the datums covers the truth 95 times in 100, on ${TRIALS} made-up scans of each`, (t) => {
  const s = seeded(327)
  const { rnd, gauss } = s
  const own = tallies()
  const bare = tallies()
  for (let k = 0; k < TRIALS; k++) {
    const S = 30 + 90 * rnd()
    const sc = scanner(s, S)
    const lie = nudge(s, 0.2, 0.2)
    const cloud = (e, pts) => Float64Array.from(pts.flatMap(({ p, n }) => moved(lie, sc.spoil(p, n))))
    /** A flat of a × b seen, off so far from the drawing along its normal. */
    const flat = (e, a, b, off = 0) => {
      const u = Math.abs(e.n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]
      const v = Math.abs(e.n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]
      const pts = []
      for (let x = -a / 2; x < a / 2; x += 0.6) for (let y = -b / 2; y < b / 2; y += 0.6) pts.push({ p: e.at.map((q, i) => q + x * u[i] + y * v[i] + off * e.n[i]), n: e.n })
      return cloud(e, pts)
    }
    const round = (e, h, at = e.at) => {
      const pts = []
      const arc = 2.5 + 3.7 * rnd()
      for (let f = 0; f < arc; f += 0.5 / e.radius) for (let z = -h / 2; z < h / 2; z += 0.5) pts.push({ p: [at[0] + e.radius * Math.cos(f), at[1] + e.radius * Math.sin(f), at[2] + z], n: [-Math.cos(f), -Math.sin(f), 0] })
      return cloud(e, pts)
    }
    const h = 6 + 8 * rnd()
    const [A, B, C] = [{ ...DOWN, at: [S / 2, S / 3, 0] }, flatAt([0, -1, 0], [S / 2, 0, h / 2]), flatAt([-1, 0, 0], [0, S / 3, h / 2])]
    const [h1, h2] = [holeAt([S / 5, S / 5, h / 2], 2 + 3 * rnd()), holeAt([(4 * S) / 5, S / 4, h / 2], 2 + 2 * rnd())]
    const a = flat(A, S * (0.3 + 0.6 * rnd()), S * (0.2 + 0.4 * rnd()))
    const three = [
      ['plane, plane, plane', [A, B, C], () => [a, flat(B, S * (0.3 + 0.6 * rnd()), h * 0.8), flat(C, S * (0.2 + 0.4 * rnd()), h * 0.8)]],
      ['plane, plane, hole', [A, B, h1], () => [a, flat(B, S * (0.3 + 0.6 * rnd()), h * 0.8), round(h1, h * 0.8)]],
      ['plane, hole, hole', [A, h1, h2], () => [a, round(h1, h * 0.8), round(h2, h * 0.8)]],
    ][k % 3]
    const [name, els, clouds] = three
    const { laid, move } = setBy(els, clouds())
    const back = (P) => Float64Array.from(Array.from({ length: P.length / 3 }, (_, i) => moved(move, [P[3 * i], P[3 * i + 1], P[3 * i + 2]])).flat())
    // A pad out at the far corner, off the drawing by so much, read as a face’s mean is; its height over A; and a hole's place from B or from the first hole.
    const off = 0.05 * gauss()
    const pad = flatAt([0, 0, 1], [S * 0.9, S * 0.6, h])
    const P = back(flat(pad, 4, 4, off))
    const n = P.length / 3
    const values = Array.from({ length: n }, (_, i) => P[3 * i + 2] - h)
    const mean = values.reduce((x, v) => x + v, 0) / n
    const places = Float64Array.from(P)
    const points = values.map((_, i) => ({ w: 1 / n, p: [P[3 * i], P[3 * i + 1], P[3 * i + 2]], n: pad.n }))
    const patch = [{ points, scatter: scatterOf(values.map((v) => v - mean), places, 1), unknowns: 1 }]
    const { check } = sc
    const count = (what, truth, read) => {
      own.count(what, truth, read(check, laid))
      // The same with the datums taken as exact.
      if (what !== 'a bore') bare.count(what, truth, read(check, null))
    }
    count(`a far pad, by ${name}`, off, (c, l) => ({ value: mean, u: (l ? l.spread({ own: patch, move: moveRow(pad.n, pad.at), check: c }) : spread(patch, { check: c })).u }))
    const fp = fitElement(pad, P)
    count('its height over A', h + off, (c, l) => readSize(sizeOf(A, pad), laid.fits[0], fp, { check: c, laid: l }))
    const at = [S * 0.7, S * 0.55, h / 2].map((v, i) => (i < 2 ? v + 0.04 * gauss() : v))
    const drawn = holeAt([S * 0.7, S * 0.55, h / 2], 3)
    const fh = fitElement(drawn, back(round(drawn, h * 0.8, at)))
    if (els[1].kind === 'plane') count('a hole from B', at[1], (c, l) => readSize(sizeOf(B, drawn), laid.fits[1], fh, { check: c, laid: l }))
    count('a bore', 6, (c, l) => readSize(sizeOf(drawn), fh, null, { check: c, laid: l }))
    // Off at a place, by the three forms, is what the sum itself gives there.
    if (k < 12) near(laid.off(check)(pad.at, pad.n), laid.spread({ move: moveRow(pad.n, pad.at), check, lengths: false }).u, 0.25 * laid.off(check)(pad.at, pad.n) + 1e-6, 'the forms')
  }
  for (const [name, g] of Object.entries(own.all)) {
    const p95 = g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)]
    t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}; 95 in 100 lie within ${p95.toFixed(2)} of the ±`)
    assert.ok(p95 > 0.3, `${name}: the ± is far wider than the errors (${p95.toFixed(2)})`)
  }
  t.diagnostic(`all: ${own.covers().toFixed(1)} %; the datums taken as exact: ${bare.covers().toFixed(1)} %`)
  assert.ok(own.covers() >= 95, `all: ${own.covers().toFixed(1)} %`)
  assert.ok(bare.covers() < own.covers())
})

let step
let dir
let part
const at = {}
const NOISE = 0.01
/** The plate made 0.05 too thick, its large hole 0.06 too wide and its small one 0.1 too far over, and laid as a best fit lays it: not on its datums. */
function shifted(s, sigma = NOISE, lie = nudge(s, 0.08, 0.1)) {
  return plateScan({ step: 0.5, thick: 10.05, hole: 10.06, spoil: () => sigma * s.gauss() }).map(({ p, n }) => ({ p: moved(lie, Math.abs(p[2] - 5) < 5.2 && Math.hypot(p[0] - 30, p[1] - 15) < 3.2 && !n[2] ? [p[0], p[1] + 0.1, p[2]] : p), n: turned(lie, n), as: n }))
}
const lay = (d, scan) => writeScan(d, scan, ({ p, as }) => offPlate({ p, n: as }))
before(async () => {
  step = await plateStep()
  dir = tempDir('s2c-datums-')
  await madeUpCheck(dir, { step, scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  part = readFaces(path.join(dir, 'faces.bin'))
  const face = (f) => part.faces.findIndex(f)
  Object.assign(at, { top: face((f) => f.way[2] > 0.9), bottom: face((f) => f.way[2] < -0.9), left: face((f) => f.kind === 'plane' && f.way[0] < -0.9), front: face((f) => f.kind === 'plane' && f.way[1] < -0.9), large: face((f) => f.radius === 5), small: face((f) => f.radius === 3) })
  lay(dir, shifted(seeded(12)))
})
const pick = (which, as) => pickedFaces({ dir, which, as })
const datums = (...which) => pick(which, 'datums').datums
const item = (m, kind, x) => ({ ...m, [kind]: [...(m[kind] ?? []), { id: `${kind}${(m[kind] ?? []).length}`, ...x }] })
/** Points and sizes of the plate, their limits as a drawing gives them. */
function asked() {
  let m = { datums: datums([at.bottom], [at.front], [at.left]) }
  m = item(m, 'points', { name: 'Corner', at: [37, 27, 10], normal: null, tolMm: 0.08, from: 'typed' })
  m = item(m, 'faces', { name: 'Top', faces: pick([at.top], 'faces').faces, tolMm: 0.1 })
  m = item(m, 'sizes', { name: 'Thick', ...pick([at.bottom, at.top], 'size'), lower: 9.95, upper: 10.08 })
  m = item(m, 'sizes', { name: 'Bore', ...pick([at.large], 'size'), lower: 9.98, upper: 10.03 })
  m = item(m, 'sizes', { name: 'Over', ...pick([at.front, at.small], 'size'), lower: 14.95, upper: 15.15 })
  return m
}

test('the scan of a check is set by its datums: what is read is from them, and only the size out of its limits fails', () => {
  const r = measureItems({ dir, items: asked(), T: 0.15 })
  const d = r.datums
  assert.deepEqual([d.set, d.list.map((x) => [x.letter, x.kind])], [true, [['A', 'plane'], ['B', 'plane'], ['C', 'plane']]])
  assert.ok(d.movedMm > 0.03 && d.turnedDeg > 0.01, 'the best fit did not have it there')
  assert.ok(d.u > 0 && d.u < 0.02, `${d.u}`)
  const by = Object.fromEntries([...r.points.list, ...r.sizes.list].map((x) => [x.name, x]))
  near(by.Corner.deviationMm, 0.05, by.Corner.u, 'the top, from A')
  near(by.Thick.value, 10.05, by.Thick.u)
  near(by.Bore.value, 10.06, by.Bore.u)
  near(by.Over.value, 15.1, by.Over.u, 'the small hole, from B')
  near(r.faces.list[0].meanMm, 0.05, r.faces.list[0].u + 0.001)
  assert.deepEqual(r.sizes.list.map((x) => x.verdict), ['in', 'out', 'in'])
  // The same by the best fit: the corner is read from where that left it.
  const fit = measureItems({ dir, items: withDatums(asked(), null), T: 0.15 })
  assert.equal(fit.datums, undefined)
  assert.ok(Math.abs(fit.points.list[0].deviationMm - 0.05) > 0.02)
  // Kept beside the scan, and read again the same; other datums are read anew.
  assert.deepEqual(measureItems({ dir, items: asked(), T: 0.15 }), r)
  const holes = measureItems({ dir, items: { ...asked(), datums: datums([at.bottom], [at.large], [at.small]) }, T: 0.15 })
  assert.deepEqual(holes.datums.list.map((x) => x.side ?? x.kind), ['plane', 'bore', 'bore'])
  assert.ok(Math.abs(holes.sizes.list[2].value - by.Over.value) > 0.02, 'turned by the holes, one of them over')
})

test('the same through the files of a check, scan after scan: points, a face’s mean and sizes from the datums', (t) => {
  const s = seeded(61)
  const some = tempDir('s2c-datums-')
  return madeUpCheck(some, { step, scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] }).then(() => {
    fs.copyFileSync(path.join(dir, 'faces.bin'), path.join(some, 'faces.bin'))
    let m = asked()
    for (const p of [[3, 27, 10], [37, 3, 10], [40, 15, 5], [20, 30, 5]]) m = item(m, 'points', { name: `P${p}`, at: p, normal: null, tolMm: null, from: 'typed' })
    const { all, count, covers } = tallies()
    const truth = { Corner: 0.05, 'P3,27,10': 0.05, 'P37,3,10': 0.05, 'P40,15,5': 0, 'P20,30,5': 0, Top: 0.05, Thick: 10.05, Bore: 10.06, Over: 15.1 }
    for (let k = 0; k < Math.max(6, Math.round(TRIALS / 10)); k++) {
      const sc = scanner(s, 40)
      const lie = nudge(s, 0.08, 0.1)
      const scan = plateScan({ step: 0.7, thick: 10.05, hole: 10.06, spoil: () => 0 }).map(({ p, n }) => ({ p: moved(lie, sc.spoil(!n[2] && Math.hypot(p[0] - 30, p[1] - 15) < 3.2 ? [p[0], p[1] + 0.1, p[2]] : p, n)), n: turned(lie, n), as: n }))
      lay(some, scan)
      const r = measureItems({ dir: some, items: m, T: 0.15, calibration: sc.check && { name: 'made up', ...sc.check } })
      for (const x of r.points.list) count('a point', truth[x.name], { value: x.deviationMm, u: x.u })
      count('a face’s mean', truth.Top, { value: r.faces.list[0].meanMm, u: r.faces.list[0].u })
      for (const x of r.sizes.list) count(x.name, truth[x.name], x)
    }
    for (const [name, g] of Object.entries(all)) t.diagnostic(`${name}: ${g.in} of ${g.n}`)
    assert.ok(covers() >= 95, `${covers().toFixed(1)} %`)
  })
})

test('datums picked: which of them does not do is said, one after another', () => {
  const why = (...which) => pick(which, 'datums')
  assert.deepEqual(why([at.bottom]).datums.map((d) => d.letter), ['A'])
  assert.deepEqual(why([at.large]), { why: 'datum-flat', letter: 'A' })
  assert.deepEqual(why([at.bottom], [at.top]), { why: 'datum-across', letter: 'B' })
  assert.equal(why([at.bottom], [at.front]).datums.length, 2)
  assert.deepEqual(why([at.bottom], [at.front], [at.front]), { why: 'datum-same', letter: 'C' })
  assert.deepEqual(why([at.bottom, at.front]), { why: 'datum-apart', letter: 'A' })
})

test('a datum with no scan on it, or not on the part: nothing is read as if it were set, and nothing passes', () => {
  const some = tempDir('s2c-datums-')
  const s = seeded(3)
  return madeUpCheck(some, { step, scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] }).then(() => {
    fs.copyFileSync(path.join(dir, 'faces.bin'), path.join(some, 'faces.bin'))
    lay(some, shifted(s).filter(({ as }) => as[1] !== -1))
    const r = measureItems({ dir: some, items: asked(), T: 0.15 })
    assert.deepEqual([r.datums.set, r.datums.missing, r.points.none, r.sizes.none], [false, ['B'], 1, 3])
    const result = JSON.parse(fs.readFileSync(path.join(some, 'result.json'), 'utf8'))
    takeMeasured(result, r)
    assert.deepEqual([result.inspect.verdict.pass, result.inspect.verdict.untold], [null, true])
    assert.match(result.inspect.verdict.words, /^Cannot be told: the scan could not be set by its datums \(datum B has no scan on it/)
    const gone = asked()
    gone.datums[2].faces[0].area = 3
    assert.equal(notSetWords(measureItems({ dir: some, items: gone, T: 0.15 }).datums), 'datum C is not on this CAD part')
  })
})

test('the verdict, the first-article table and its CSV with the scan set by datums; taken off, the best fit’s again', () => {
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
  const m = itemsOf({ ...asked(), sizes: asked().sizes.filter((x) => x.name !== 'Bore') })
  assert.equal(m.datums.length, 3)
  takeMeasured(result, measureItems({ dir, items: m, T: 0.15 }))
  const i = result.inspect
  assert.equal(i.verdict.pass, true)
  assert.match(i.verdict.words, /^Pass: [\d.]+ % of the scan within ±0\.15 mm of the CAD part, set by the datums A, B and C/)
  assert.equal(i.whole.withinT, 99.6, 'the best fit’s is kept')
  assert.deepEqual(inspectBrief(i), { reference: i.reference, pass: true, rms: i.fit?.rms ?? null, withinT: i.datums.withinT }, 'the parts list says the share the verdict goes by')
  takeMeasured(result, measureItems({ dir, items: asked(), T: 0.15 }))
  assert.match(i.verdict.words, /^Fail: 1 of the 3 sizes outside their limits \(Bore\)\./)
  const all = characteristicsOf(i)
  assert.deepEqual(all.map((x) => [x.no, x.name, x.what]), [[1, 'Corner', 'point'], [2, 'Top', 'face'], [3, 'Thick', 'distance'], [4, 'Bore', 'diameter'], [5, 'Over', 'distance']])
  const csv = firstArticleCsv(i).split('\r\n')
  assert.match(csv[4], /^4,Bore,diameter,A B C,mm,10,9\.98,10\.03,,10\.0\d+,0\.\d+,0\.0\d+,[\d.]+,fail,$/)
  assert.match(csv[2], /^2,Top,face,A B C,percent,,99,,0\.1,[\d.]+,,,[\d.]+,/)
  const tables = (unit) => measuredTables(i, { t: (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k])), sz: sizesIn(unit, { num: (v, n) => (typeof v === 'number' ? v.toFixed(n) : '—') }) })
  assert.deepEqual(tables('mm').map((x) => x.title), ['Datums', 'First article', 'Named points', 'Chosen faces', 'Sizes'])
  assert.match(tables('in')[0].note, /best fit had it/)
  assert.doesNotMatch(tables('in')[0].note, / mm/)
  const best = withoutItem(m, 'datums')
  assert.equal(best.datums, undefined)
  takeMeasured(result, measureItems({ dir, items: best, T: 0.15 }))
  assert.deepEqual([i.datums, i.verdict.withinT], [undefined, 99.6])
  assert.equal('withinT' in inspectBrief(i), false)
  assert.throws(() => withDatums(m, m.datums.slice(1)), /all three datums/)
  assert.equal(itemsOf({ datums: [{ letter: 'A' }] }).datums, undefined, 'what is not three datums is none')
})
