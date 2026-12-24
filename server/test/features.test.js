// SPDX-License-Identifier: AGPL-3.0-only
// The features of a CAD part offered at once and read off its scan (CAPTURE.md Y50, src/measured.js featuresOf): what
// is found on a part with a countersunk hole, a pin and a dimple, what is read of each, and whether the ± of a
// cone's angle, its rim and a ball covers the truth. Seeded; TRIALS in the environment for a longer run.
import { test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { OcctKernel } from 'occt-wasm'
import { across, fitElement, readSize, sizeOf } from '../src/featurefit.js'
import { elementOf, featuresOf, measureItems, pickedFaces, readFaces } from '../src/measured.js'
import { featuresCsv } from '../src/measureset.js'
import { Measuring } from '../src/measurerun.js'
import { measureRoutes } from '../src/measureroutes.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { madeUpCheck, scanner, seeded, tallies, writeScan } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const TRIALS = Number(process.env.TRIALS) || 60
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a}, not ${b} ± ${e}`)
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i])
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)

/** A block 40 × 30 × 10: a Ø6 hole at 12, 15 with a 90° countersink to Ø10, a Ø8 pin 6 tall at 30, 15, and a dimple of a Ø12 ball at 21, 6. */
async function block() {
  const k = await OcctKernel.init()
  const box = k.fuse(k.makeBox(40, 30, 10), k.translate(k.makeCylinder(4, 8), 30, 15, 8))
  const hole = k.translate(k.makeCylinder(3, 14), 12, 15, -2)
  const sink = k.translate(k.makeCone(2, 6, 4), 12, 15, 7)
  const step = k.exportStep(k.cut(k.cut(k.cut(box, hole), sink), k.translate(k.makeSphere(6), 21, 6, 14)))
  k.releaseAll()
  return step
}

let dir
let part
let list
before(async () => {
  dir = tempDir('s2c-features-')
  await madeUpCheck(dir, { step: await block(), scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  part = readFaces(path.join(dir, 'faces.bin'))
  list = featuresOf(part)
})
const of = (kind) => list.filter((f) => f.kind === kind)

test('every flat, cylinder, cone, ball and circle of the part, each once, with its size as drawn', () => {
  assert.deepEqual(['plane', 'cylinder', 'cone', 'sphere', 'circle'].map((k) => of(k).length), [7, 2, 1, 1, 4])
  const cone = of('cone')[0].groups[0].element
  near(sizeOf(cone).nominal, 90, 0.01)
  assert.equal(cone.side, 'bore')
  const ball = of('sphere')[0].groups[0].element
  near(ball.radius, 6, 1e-3)
  ball.at.forEach((v, i) => near(v, [21, 6, 14][i], 2e-3))
  assert.equal(ball.side, 'bore')
  const rims = of('circle').map((f) => [f.at.map((v) => Number(v.toFixed(2))), Number(sizeOf(f.groups[0].element, f.groups[0].element.kind === 'cone' ? f.groups[1].element : null).nominal.toFixed(2))])
  // The hole's lower rim, the pin's foot and its top, the countersink's rim.
  assert.deepEqual(rims.sort((a, b) => a[1] - b[1] || a[0][2] - b[0][2]).map(([at, d]) => [...at, d]), [[12, 15, 0, 6], [30, 15, 10, 8], [30, 15, 16, 8], [12, 15, 10, 10]])
  assert.deepEqual([list[0].id, list[0].name], ['plane1', 'Plane 1'])
})

/** The part's surface, a point each half millimetre, on its true round and not on the facets; the way it faces; its face. */
function surface(s) {
  const out = []
  part.faces.forEach((f, i) => {
    const e = elementOf(part, [i])
    for (let t = f.tris[0]; t < f.tris[0] + f.tris[1]; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => [...part.soup.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3)])
      const [u, v] = [add(b, a, -1), add(c, a, -1)]
      const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
      for (let n = Math.floor(area / 0.2 + s.rnd()); n > 0; n--) {
        let [x, y] = [s.rnd(), s.rnd()]
        if (x + y > 1) [x, y] = [1 - x, 1 - y]
        out.push({ ...onto(e, add(add(a, u, x), v, y)), face: i })
      }
    }
  })
  return out
}
/** A place put on an element along the way it faces: { p, n }. */
function onto(e, q) {
  if (e.kind === 'plane') return { p: q, n: e.n }
  const s = e.side === 'bore' ? -1 : 1
  const d = add(q, e.at, -1)
  const z = e.axis ? dot(d, e.axis) : 0
  const r = e.axis ? add(d, e.axis, -z) : d
  const l = Math.hypot(...r)
  const out = r.map((v) => v / l)
  if (e.kind !== 'cone') return { p: add(add(e.at, e.axis ?? out, z), out, e.radius), n: out.map((v) => s * v) }
  const c = 1 / Math.hypot(1, e.slope)
  return { p: add(add(e.at, e.axis, z), out, e.radius + e.slope * z), n: add(out, e.axis, -e.slope).map((v) => s * c * v) }
}

test('each is read off the scan: its size, how far off its place is and how it leans, with their ±; one with no scan is not', () => {
  const s = seeded(50)
  // The pin made 0.08 too thick and 0.1 over; the dimple not seen.
  const pin = of('cylinder').find((f) => f.groups[0].element.side === 'boss')
  const [dimple] = of('sphere')
  const scan = surface(s).filter((x) => !dimple.faces.includes(x.face)).map(({ p, n, face }) => {
    const off = 0.01 * s.gauss() + (pin.faces.includes(face) ? 0.04 : 0)
    return { p: add(add(p, n, off), [pin.faces.includes(face) ? 0.1 : 0, 0, 0]), n, off }
  })
  writeScan(dir, scan, (x) => x.off)
  const none = { points: [], faces: [], sizes: [] }
  const t0 = performance.now()
  const { features } = measureItems({ dir, items: none, T: 0.1, features: true })
  assert.ok(performance.now() - t0 < 20000)
  assert.deepEqual([features.list.length, features.left], [15, 0])
  const by = Object.fromEntries(features.list.map((f) => [f.id, f]))
  const got = by[pin.id]
  near(got.value, 8.08, got.u + 1e-4, 'the pin')
  near(got.off, 0.1, got.offU + 1e-4, 'its place')
  assert.ok(got.u < 0.02 && got.offU < 0.02)
  const cone = by.cone1
  near(cone.value, 90, cone.u + 0.01)
  assert.ok(cone.u < 1 && cone.leanDeg < 1)
  const rim = features.list.find((f) => f.kind === 'circle' && f.nominal === 10)
  near(rim.value, 10, rim.u + 1e-3)
  for (const f of features.list.filter((x) => x.kind === 'plane')) near(f.value, 0, f.u + 5e-4, f.name)
  assert.deepEqual([by.sphere1.read, by.sphere1.value, by.sphere1.nominal], [false, undefined, 12])
  assert.equal(measureItems({ dir, items: none, T: 0.1 }).features, undefined, 'only when asked')
})

test('asked for in the window: all of them, by the datums where the scan has them, and as a CSV; one goes on the list as a size', async () => {
  const jobs = { get: () => job, dirOf: () => dir, log: () => {}, setMeasured: (id, x) => Object.assign(job, x.measure ? { measure: x.measure } : {}) }
  const job = { id: 'j1', status: 'done' }
  const measuring = new Measuring({ jobs, settings: () => ({}) })
  const ask = async (m, p, body = {}) => {
    let got
    const res = { writeHead: (code, heads) => (got = { code, heads }), end: (text) => (got.text = String(text)) }
    await measureRoutes({ req: {}, res, p: `/api/jobs/j1/measure/${p}`, m, send: (_, code, x) => (got = { code, ...x }), readJson: async () => body, measuring })
    return got
  }
  const got = await ask('GET', 'features')
  assert.deepEqual([got.code, got.features.length, got.left, got.datums], [200, 15, 0, false])
  const csv = await ask('GET', 'features.csv')
  assert.match(csv.heads['Content-Disposition'], /_features\.csv/)
  assert.equal(csv.text.replace('\uFEFF', ''), featuresCsv(got.features))
  assert.match(csv.text, /\r\nCone 1,cone,hole,deg,90,90?\.?\d*,/)
  // Seen only by the CAD part: no value, and no 0 that could be taken for one.
  assert.match(csv.text, /\r\nSphere 1,sphere,hole,mm,12,,,,,,,/)
  const cone = got.features.find((f) => f.kind === 'cone')
  const put = await ask('POST', 'sizes', { name: cone.name, which: cone.faces, under: 1, over: 1 })
  assert.deepEqual([put.code, put.inspect.sizes.list[0].kind, put.inspect.sizes.list[0].value, put.inspect.sizes.list[0].verdict], [200, 'angle', cone.value, 'in'])
  // The same, read from the datums.
  const flat = (at) => got.features.find((f) => f.kind === 'plane' && f.at.every((v, i) => Math.abs(v - at[i]) < 3)).faces
  assert.equal((await ask('POST', 'datums', { which: [flat([20, 15, 10]), flat([20, 0, 5]), flat([0, 15, 5])] })).code, 200)
  const by = await ask('GET', 'features')
  assert.equal(by.datums, true)
  // Where a hole lies takes on the datums' own ±; how wide it is does not.
  for (const f of by.features.filter((x) => x.kind === 'cylinder')) {
    const was = got.features.find((x) => x.id === f.id)
    assert.ok(f.offU > was.offU, `${f.offU} ${was.offU}`)
    near(f.u, was.u, 1e-4)
  }
  measuring.stop()
})

test('a cone alone gives its angle, with the flat face it opens on its diameter there, a ball its diameter', () => {
  const at = Object.fromEntries(['cone', 'sphere', 'cylinder'].map((k) => [k, of(k)[0].faces[0]]))
  const [, flat] = of('circle').find((f) => f.groups[0].element.kind === 'cone').groups
  const size = (...which) => pickedFaces({ dir, which, as: 'size' })
  near(size(at.cone).nominal, 90, 0.01)
  assert.equal(size(at.cone).kind, 'angle')
  assert.deepEqual([size(flat.which[0], at.cone).kind, Number(size(flat.which[0], at.cone).nominal.toFixed(3))], ['diameter', 10])
  assert.deepEqual([size(at.sphere).kind, size(at.sphere).nominal], ['diameter', 12])
  assert.equal(size(at.cone, at.cylinder).why, 'kind')
  assert.equal(pickedFaces({ dir, which: [[flat.which[0]], [at.cone]], as: 'datums' }).why, 'datum-kind')
})

test(`the ± of a cone’s angle, its rim, a ball and its place covers the truth 95 times in 100, on ${TRIALS} made-up scans of each`, (t) => {
  const s = seeded(505)
  const { rnd, gauss } = s
  const { all, count, covers } = tallies()
  for (let k = 0; k < TRIALS; k++) {
    const S = 15 + 60 * rnd()
    const { way, spoil, check } = scanner(s, S)
    const axis = way()
    const at = way().map((v) => (v * S) / 2)
    const side = rnd() < 0.5 ? 'bore' : 'boss'
    const [u, v] = across(axis)
    const true1 = { kind: 'cone', axis, at, radius: 3 + 8 * rnd(), slope: Math.tan(((15 + 40 * rnd()) * Math.PI) / 180), side }
    const h = Math.min(1 + 6 * rnd(), (1.6 * true1.radius) / true1.slope)
    const arc = 2 + 4.2 * rnd()
    const cloud = []
    for (let z = -h / 2; z < h / 2; z += 0.35) for (let f = 0; f < arc; f += 0.35 / true1.radius) {
      const q = onto(true1, add(add(add(at, axis, z), u, Math.cos(f)), v, Math.sin(f)))
      cloud.push(...spoil(q.p, q.n))
    }
    const drawn = { ...true1, radius: true1.radius + 0.04 * gauss(), slope: true1.slope * (1 + 0.01 * gauss()), at: add(at, way(), 0.05) }
    const fit = fitElement(drawn, Float64Array.from(cloud))
    count('a cone’s angle', (360 / Math.PI) * Math.atan(true1.slope), readSize(sizeOf(drawn), fit, null, { check }))
    const flat = { kind: 'plane', n: axis, at: add(at, axis, h / 2) }
    const face = []
    for (let x = -8; x < 8; x += 0.5) for (let y = -8; y < 8; y += 0.5) if (Math.hypot(x, y) > 5) face.push(...spoil(add(add(flat.at, u, x), v, y), axis))
    count('its rim', 2 * (true1.radius + (true1.slope * h) / 2), readSize(sizeOf(drawn, flat), fit, fitElement(flat, Float64Array.from(face)), { check }))
    const R = 3 + 10 * rnd()
    const ball = []
    const cap = 0.35 + 1.8 * rnd()
    for (let i = 0, n = Math.round((2 * Math.PI * R * R * (1 - Math.cos(cap))) / 0.2); i < n; i++) {
      const z = 1 - ((1 - Math.cos(cap)) * (i + 0.5)) / n
      const r = Math.sqrt(1 - z * z)
      const n1 = add(add(axis.map((q) => q * z), u, r * Math.cos(2.399963 * i)), v, r * Math.sin(2.399963 * i))
      ball.push(...spoil(add(at, n1, R), side === 'bore' ? n1.map((q) => -q) : n1))
    }
    const b = { kind: 'sphere', at: add(at, way(), 0.05), radius: R + 0.04 * gauss(), side }
    count('a ball', 2 * R, readSize(sizeOf(b), fitElement(b, Float64Array.from(ball)), null, { check }))
  }
  for (const [name, g] of Object.entries(all)) {
    const p95 = g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)]
    t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}; 95 in 100 lie within ${p95.toFixed(2)} of the ±`)
    assert.ok(g.in >= 0.9 * g.n && p95 > 0.3, `${name}: ${g.in} of ${g.n}, ${p95.toFixed(2)}`)
  }
  assert.ok(covers() >= 95, `${covers().toFixed(1)} %`)
  assert.ok(fs.existsSync(dir))
})
