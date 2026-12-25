// SPDX-License-Identifier: AGPL-3.0-only
// Measured between any two things in Studio and kept (src/readings.js, PARITY.md X31): each kind of thing on a made-up
// plate and its scan, the scan's value with its ±, a reading found again on the plate made longer, and how they are kept.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { fitElement, readSize, sizeOf } from '../src/featurefit.js'
import { readingsHtml } from '../src/inspection.js'
import { sizesIn } from '../public/lengths.js'
import { readFaces } from '../src/measured.js'
import { checkPick, cornerAt, dropPinDraft, hasPinDraft, keepPins, keptIn, meeting, pin, pinnedIn, repin, takeReadings } from '../src/readings.js'
import { restsOn, trustOfDimension } from '../src/trust.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { dimension, fitted } from './madeupevidence.js'
import { seeded, surfaceOf, writeScan } from './madeupcheck.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)
/** Which feature made each face: the plate 1, the bore 2, the pin 3. */
const madeBy = (faces) => faces.map((f) => (f.kind === 'cylinder' ? (f.radius < 4 ? 3 : 2) : f.at[2] > 12 ? 3 : 1))

/** A plate long × 30 × 10 with a Ø10 bore at 12, 15 and a Ø6 pin 6 tall at 26, 15: faces.bin in a folder of its own. */
async function plate(long) {
  const dir = tempDir('s2c-readings-')
  const k = await OcctKernel.init()
  const body = k.fuse(k.cut(k.makeBox(long, 30, 10), k.translate(k.makeCylinder(5, 14), 12, 15, -2)), k.translate(k.makeCylinder(3, 8), 26, 15, 8))
  fs.writeFileSync(path.join(dir, 'part.step'), k.exportStep(body))
  k.releaseAll()
  const file = path.join(dir, 'faces.bin')
  await writeStepFaces({ step: path.join(dir, 'part.step'), file })
  const made = madeBy(readFaces(file).faces)
  // With the features that made them, as the engine says them.
  const faces = readFaces(file).faces.map((f, index) => ({ index, kind: f.kind, centroid: f.at, area: f.area, normal: f.way, by: made[index] }))
  await writeStepFaces({ step: path.join(dir, 'part.step'), file, made: faces })
  return { dir, part: readFaces(file) }
}

let short
let long
const faceAt = (part, test) => part.faces.findIndex(test)
before(async () => {
  short = await plate(40)
  long = await plate(55)
  // The scan of the short one, its surface 0.02 mm out all over: the bore reads 0.04 small, the plate 0.04 long.
  const s = seeded(3100)
  const scan = surfaceOf(short.part, s, 0.25).map(({ p, n }) => ({ p: p.map((v, i) => v + n[i] * (0.02 + 0.004 * s.gauss())), n }))
  writeScan(short.dir, scan, () => 0.02)
  for (const f of ['scan-points.ply', 'deviation-scan.ply']) fs.copyFileSync(path.join(short.dir, f), path.join(long.dir, f))
})
const bore = (part) => ({ what: 'face', face: faceAt(part, (f) => f.kind === 'cylinder' && f.by === 2), at: [7, 15, 5] })
const end = (part, L) => ({ what: 'face', face: faceAt(part, (f) => f.kind === 'plane' && f.way[0] > 0.99), at: [L, 20, 5] })
const top = (part) => ({ what: 'face', face: faceAt(part, (f) => f.kind === 'plane' && f.way[2] > 0.99 && Math.abs(f.at[2] - 10) < 0.01), at: [30, 5, 10] })
const take = (at, more) => takeReadings({ dir: at.dir, jobDir: at.dir, ...more })
const one = (a, b, more = {}) => take(short, { picks: [{ a, b, ...(more.anchor ? { anchor: more.anchor } : {}) }], ...more })[0].reading
const value = (r, what, of) => r.values.find((v) => v.what === what && (!of || v.of === of))

test('a bore to an edge: on the part exactly, on the scan by the faces fitted to it, each with its own ±', () => {
  const { part } = short
  // The edge of the top and the end face.
  const edge = { what: 'edge', near: [40, 9, 10], faces: [top(part).face, end(part, 40).face] }
  const r = one(bore(part), edge)
  const d = value(r, 'distance')
  near(d.part, 28, 1e-3)
  near(d.scan, 28.02, 0.004)
  assert.ok(d.u > 0 && d.u < 0.02 && Math.abs(d.scan - 28.02) <= d.u, `±${d.u}`)
  near(value(r, 'diameter', 'a').part, 10, 1e-3)
  near(value(r, 'diameter', 'a').scan, 9.96, 0.004)
  near(value(r, 'angle').part, 90, 1e-3)
  assert.deepEqual([r.a.side, r.b.what], ['bore', 'edge'])
  // Its line from the bore's axis to the edge, square to both.
  near(r.feet[0][0], 12, 1e-3)
  near(r.feet[1][0], 40, 1e-3)
  // From the near side of the bore, and from the far one.
  near(value(one(bore(part), edge, { anchor: 'near' }), 'distance').part, 23, 1e-3)
  const far = value(one(bore(part), edge, { anchor: 'far' }), 'distance')
  near(far.part, 33, 1e-3)
  near(far.scan, 33, 0.006)
})

test('two faces read as a check reads the same size, value and ± alike', () => {
  const { part } = short
  const [a, b] = [end(part, 40), { what: 'face', face: faceAt(part, (f) => f.way[0] < -0.99 && f.kind === 'plane'), at: [0, 9, 4] }]
  const check = { rmsMm: 0.01, uPct: 0.02 }
  const d = value(one(a, b, { check }), 'distance')
  near(d.part, 40, 1e-3)
  near(d.scan, 40.04, 0.004)
  // The same faces, the check's own way: fitted to all their points here, its edges left out there.
  const s = seeded(3100)
  const pts = surfaceOf(part, s, 0.25).map(({ p, n, face }) => ({ p: p.map((v, i) => v + n[i] * (0.02 + 0.004 * s.gauss())), face }))
  const fits = [a, b].map(({ face }) => {
    const f = part.faces[face]
    return fitElement({ kind: 'plane', n: f.way, at: f.at }, Float64Array.from(pts.filter((q) => q.face === face).flatMap((q) => q.p)))
  })
  const theirs = readSize(sizeOf(fits[0].nominal, fits[1].nominal), fits[0], fits[1], { check })
  near(d.scan, theirs.value, 0.004)
  near(d.u, theirs.u, 0.25 * theirs.u)
})

test('a corner, a rim, a point of the scan, a place, a pin: what each stands for', () => {
  const { part } = short
  const corner = { what: 'point', on: 'part', at: [40, 30, 10] }
  const origin = { what: 'point', on: 'part', at: [0, 0, 0] }
  const c = one(corner, origin)
  near(value(c, 'distance').part, Math.hypot(40, 30, 10), 1e-3)
  near(value(c, 'distance').scan, Math.hypot(40.04, 30.04, 10.04), 0.006)
  assert.equal(c.a.what, 'corner')
  // The bore's rim is a circle: its middle to the pin's foot.
  const pinSide = { what: 'face', face: faceAt(part, (f) => f.kind === 'cylinder' && f.by === 3), at: [29, 15, 13] }
  const rim = { what: 'edge', near: [17, 15, 10], faces: [bore(part).face, top(part).face] }
  const foot = { what: 'edge', near: [29, 15, 10], faces: [pinSide.face, top(part).face] }
  const between = one(rim, foot)
  near(value(between, 'distance').part, 14, 1e-3)
  near(value(between, 'diameter', 'b').part, 6, 1e-3)
  near(value(between, 'diameter', 'b').scan, 6.04, 0.006)
  assert.equal(value(between, 'angle'), undefined)
  // One thing alone: its own size.
  assert.deepEqual(one(pinSide, null).values.map((v) => [v.what, Number(v.part.toFixed(2))]), [['diameter', 6]])
  // A point of the scan over the top: from the part, and from the scan's own top, with no ± of it.
  const over = one({ what: 'point', on: 'scan', at: [30, 5, 10.5] }, top(part))
  near(value(over, 'distance').part, 0.5, 1e-3)
  near(value(over, 'distance').scan, 0.48, 0.004)
  assert.deepEqual([value(over, 'distance').u, value(over, 'distance').why], [undefined, 'point'])
  // A place on the part that is no corner has no like of it on the scan.
  const place = one({ what: 'point', on: 'part', at: [30, 5, 10] }, end(part, 40))
  assert.deepEqual([place.a.what, place.unseen, value(place, 'distance').scan], ['place', true, null])
  // Flat faces square to each other: an angle, and no distance.
  assert.deepEqual(one(top(part), end(part, 40)).values.map((v) => v.what), ['angle'])
})

test('two elements fitted in the engine read as its own dimension of them, ± and all', () => {
  const s = seeded(77)
  const points = (dir, at) => Array.from({ length: 900 }, () => [0, 1, 2].map((i) => at[i] + (dir[i] ? 0.01 * s.gauss() : 12 * (s.rnd() - 0.5))))
  const A = fitted(points([0, 0, 1], [0, 0, 0]), { kind: 'plane', at: [0, 0, 0], dir: [0, 0, 1] })
  const B = fitted(points([0, 0, 1], [0, 0, 7]), { kind: 'plane', at: [0, 0, 7], dir: [0, 0, 1] })
  const elements = [A.el, B.el]
  const rests = [A, B].map((x) => [x.el.id, restsOn(x.ev)])
  const check = { rmsMm: 0.01, uPct: 0.03 }
  const [{ reading }] = takeReadings({ dir: tempDir('s2c-none-'), jobDir: tempDir('s2c-none-'), picks: [{ a: { what: 'element', id: A.el.id }, b: { what: 'element', id: B.el.id } }], elements, rests, check })
  const d = dimension('dist-plane-plane', A.el, B.el)
  const theirs = trustOfDimension(d, elements, new Map(rests), check)
  const own = value(reading, 'distance')
  near(own.scan, d.value, 1e-3)
  near(own.u, theirs.u, 1e-4)
  assert.equal(own.part, null)
  // One made of numbers has none, and one that is gone is said.
  const typed = { id: 900, name: 'Typed', kind: 'plane', fit: { kind: 'plane', center: [0, 0, 3], normal: [0, 0, 1] }, source: { type: 'numbers' } }
  const [none, gone] = takeReadings({ dir: tempDir('s2c-none-'), jobDir: tempDir('s2c-none-'), picks: [901, 902].map((id) => ({ a: { what: 'element', id: A.el.id }, b: { what: 'element', id: id === 901 ? 900 : 902 } })), elements: [...elements, typed], rests, check })
  assert.deepEqual([value(none.reading, 'distance').u, value(none.reading, 'distance').why, gone.reading.gone], [undefined, 'numbers', ['b']])
})

test('a reading kept is found again on the plate made longer, its bore’s place and its own names with it; what is gone is said', () => {
  const { part } = short
  const edge = { what: 'edge', near: [40, 9, 10], faces: [top(part).face, end(part, 40).face] }
  const kept = take(short, { picks: [{ a: bore(part), b: edge }, { a: { what: 'point', on: 'part', at: [40, 0, 0] }, b: bore(part) }] }).map((x) => x.kept)
  assert.equal(JSON.stringify(kept), JSON.stringify(JSON.parse(JSON.stringify(kept))), 'plain JSON')
  const now = take(long, { kept: JSON.parse(JSON.stringify(kept)), fresh: true })
  near(value(now[0].reading, 'distance').part, 43, 1e-3)
  near(now[0].reading.feet[1][0], 55, 1e-3)
  // The scan is of the short one: no points lie on the longer plate's end. Its value is the one read before; the bore's is read again.
  const d = value(now[0].reading, 'distance')
  near(d.scan, 28.02, 0.004)
  assert.ok(d.before && d.u > 0)
  assert.deepEqual([value(now[0].reading, 'diameter', 'a').scan > 9.9, value(now[0].reading, 'diameter', 'a').before], [true, undefined])
  const { was, ...unread } = kept[0]
  assert.ok(was.distance)
  assert.equal(value(take(long, { kept: [unread] })[0].reading, 'distance').scan, null)
  near(value(now[1].reading, 'distance').part, 43 * Math.hypot(1, 15 / 43), 1e-2)
  // Told again as the long plate has it, it is found from there too.
  const back = take(short, { kept: now.map((x) => x.kept) })
  near(value(back[0].reading, 'distance').part, 28, 1e-3)
  // A face of a feature that is no more.
  const lost = structuredClone(kept[0])
  lost.a.face.by = 9
  lost.a.face.prints[0].at = [0, 0, 99]
  assert.deepEqual(take(short, { kept: [lost] })[0].reading.gone, ['a'])
})

test('where surfaces meet: planes in a line, a plane along a round side, three planes in a corner', () => {
  const plane = (n, at) => ({ kind: 'plane', n, at })
  const line = meeting(plane([0, 0, 1], [5, 5, 10]), plane([1, 0, 0], [40, 0, 0]), [38, 7, 9])
  assert.deepEqual([line.type, line.at.map((v) => Math.round(v * 1e6) / 1e6)], ['line', [40, 7, 10]])
  const side = meeting({ kind: 'cylinder', axis: [0, 0, 1], at: [0, 0, 0], radius: 5 }, plane([0, 1, 0], [0, 3, 0]), [4.2, 3, 8])
  assert.deepEqual([side.type, side.at.map((v) => Math.round(v * 1e6) / 1e6)], ['line', [4, 3, 8]])
  assert.equal(meeting(plane([0, 0, 1], [0, 0, 0]), plane([0, 0, -1], [0, 0, 5]), [0, 0, 0]), null)
  assert.deepEqual(cornerAt([plane([0, 0, 1], [9, 9, 10]), plane([1, 0, 0], [40, 9, 9]), plane([0, 1, 0], [9, 30, 9])]).at.map(Math.round), [40, 30, 10])
})

test('pinned, renamed and let go in a draft, which the part takes on or drops', () => {
  const dir = tempDir('s2c-pins-')
  const r = { a: { what: 'scan', at: [0, 0, 0], pose: null }, b: null, anchor: 'centre' }
  assert.deepEqual([pin(dir, r), pin(dir, r, '  Wall  at the lip ')], [1, 2])
  assert.deepEqual(pinnedIn(dir).list.map((x) => [x.id, x.name]), [[1, 'M1'], [2, 'Wall at the lip']])
  assert.deepEqual([keptIn(dir).list.length, hasPinDraft(dir)], [0, true])
  assert.equal(keepPins(dir), true)
  assert.deepEqual([keptIn(dir).list.length, hasPinDraft(dir), keepPins(dir)], [2, false, false])
  assert.deepEqual([repin(dir, 1, null), repin(dir, 1, null), repin(dir, 2, 'Lip')], [true, false, true])
  assert.deepEqual(pinnedIn(dir).list.map((x) => x.name), ['Lip'])
  dropPinDraft(dir)
  assert.equal(pinnedIn(dir).list.length, 2)
  // Renamed and named back: as the part has it, nothing to keep.
  repin(dir, 2, 'x')
  repin(dir, 2, 'Wall at the lip')
  assert.equal(hasPinDraft(dir), false)
  assert.throws(() => checkPick({ what: 'face', face: 1.5, at: [0, 0, 0] }), /as picked/)
})

test('the report’s table: both values, the ±, the difference; one that is gone in words; in inches too', () => {
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
  const list = [
    { id: 1, name: 'M1', a: { what: 'face', kind: 'cylinder', side: 'bore', name: 'Drill <1>' }, b: { what: 'edge' }, values: [{ what: 'distance', unit: 'mm', part: 28, scan: 28.02, u: 0.006 }] },
    { id: 2, name: 'M2', a: { what: 'corner' }, b: null, values: [], gone: ['a'] },
  ]
  const html = readingsHtml(list, { t, sz: sizesIn('mm', { num: (x, d) => x.toFixed(d) }), esc: (s) => String(s).replace(/</g, '&lt;') })
  for (const said of ['Hole of Drill &lt;1> to Edge', '28.000 mm', '28.020 mm ± 0.006 mm', '0.020 mm', 'no longer on the part']) assert.ok(html.includes(said), `${said} in ${html}`)
  assert.match(readingsHtml(list, { t, sz: sizesIn('in', { num: (x, d) => x.toFixed(d) }), esc: String }), /1\.10\d* in/)
  assert.equal(readingsHtml(null, {}), '')
})
