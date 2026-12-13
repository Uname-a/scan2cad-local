// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The angle check (AUDIT Q2): each plane and axis of the part against the
// scan under it, read from the part-side deviation readings, and the pairs
// meant parallel, square, 45° or coaxial, at ±0.5°.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OTHER_SURFACE_DEG, angleCheck, arcsForRows, curveRows, elementsOf, facetsUnder, leanOf, leastSquares, lineOfFace, otherWords, outlineOf, pairWords, rowOfWall, rowsOfSketch, tallOf, turnOfLine } from '../src/angles.js'
import { bandShares } from '../src/scanwork.js'
import { anglesWords } from '../src/pipeline.js'

const RAD = Math.PI / 180
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const unit = (a) => {
  const l = Math.hypot(...a)
  return a.map((x) => x / l)
}

/** A seeded scatter, so a test reads the same every time. */
function scatter(seed, sd) {
  let s = seed
  return () => {
    // Two uniforms to a normal (Box–Muller).
    s = (s * 16807) % 2147483647
    const u = s / 2147483647
    s = (s * 16807) % 2147483647
    const v = s / 2147483647
    return sd * Math.sqrt(-2 * Math.log(u || 1e-12)) * Math.cos(2 * Math.PI * v)
  }
}

/** Readings from samples [{ p, value }]: as deviation.js readDeviationPly gives them. */
function readingsOf(samples) {
  const positions = new Float32Array(3 * samples.length)
  const values = new Float32Array(samples.length)
  samples.forEach((s, i) => {
    positions.set(s.p, 3 * i)
    values[i] = s.value
  })
  return { count: samples.length, positions, values }
}

/**
 * A rectangle of the part's surface (origin o, edges along eu and ev, outward
 * normal n) sampled on a grid, each reading the scan's plane through o + shift·n
 * with outward normal ns: positive where the part stands outside it.
 */
function planeSamples({ o, eu, ev, n, nu = 24, nv = 12, ns = n, q0 = o, noise = 0, seed = 7 }) {
  const jitter = scatter(seed, noise)
  const out = []
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const p = o.map((x, k) => x + ((i + 0.5) / nu) * eu[k] + ((j + 0.5) / nv) * ev[k])
      out.push({ p, value: dot(sub(p, q0), ns) + jitter() })
    }
  }
  return out
}

/** A round face round axis a through c (radius R, from t0 to t1 along it, over the angles given), read against a scan cylinder along as through c. */
function cylinderSamples({ c, a, R, t0, t1, from = 0, to = 360, as = a, bore = false, nt = 16, na = 36 }) {
  const helper = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const e1 = unit([a[1] * helper[2] - a[2] * helper[1], a[2] * helper[0] - a[0] * helper[2], a[0] * helper[1] - a[1] * helper[0]])
  const e2 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]]
  const out = []
  for (let i = 0; i < nt; i++) {
    const t = t0 + ((i + 0.5) / nt) * (t1 - t0)
    for (let j = 0; j < na; j++) {
      const th = (from + ((j + 0.5) / na) * (to - from)) * RAD
      const p = c.map((x, k) => x + t * a[k] + R * (Math.cos(th) * e1[k] + Math.sin(th) * e2[k]))
      // The scan's distance from its own axis, against the radius: outside it on a boss is the part standing out.
      const w = sub(p, c)
      const rs = Math.hypot(...sub(w, as.map((x) => x * dot(w, as))))
      out.push({ p, value: bore ? R - rs : rs - R })
    }
  }
  return out
}

const face = (index, kind, area, centroid, dir, extra = {}) => ({ index, kind, area, centroid, ...(kind === 'plane' ? { normal: dir } : { axis: dir }), madeBy: { name: extra.by ?? 'Extrude 1' }, ...extra })

test('least squares: a plane through scattered points, its coefficients and their doubt', () => {
  const rows = []
  const ys = []
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) {
    rows.push([x, y, 1])
    ys.push(0.02 * x - 0.01 * y + 3)
  }
  const fit = leastSquares(rows, ys)
  assert.ok(Math.abs(fit.coef[0] - 0.02) < 1e-12 && Math.abs(fit.coef[1] + 0.01) < 1e-12 && Math.abs(fit.coef[2] - 3) < 1e-12)
  assert.ok(fit.s < 1e-9)
  assert.equal(leastSquares([[1, 1], [2, 2], [3, 3]], [1, 2, 3]), null, 'columns that do not fix the coefficients')
})

test('elements: coplanar faces one plane, a round face split in two one axis, slivers left out', () => {
  const bodies = [
    {
      name: 'Solid 1',
      faceList: [
        face(0, 'plane', 100, [10, 5, 0], [0, 0, -1], { by: 'Extrude 1' }),
        face(1, 'plane', 60, [50, 5, 0], [0, 0, -1], { by: 'Extrude 2' }),
        face(2, 'plane', 160, [30, 5, 10], [0, 0, 1]),
        face(3, 'plane', 0.5, [30, 5, 5], [1, 0, 0]),
        face(4, 'cylinder', 40, [20, 10, 5], [0, 0, 1], { center: [20, 10, 5], radius: 3, side: 'bore' }),
        face(5, 'cylinder', 40, [20, 10, 5], [0, 0, -1], { center: [20, 10, 2], radius: 3, side: 'bore' }),
        face(6, 'torus', 9, [0, 0, 0], [0, 0, 1], { center: [0, 0, 0], radius: 1 }),
      ],
    },
  ]
  const el = elementsOf(bodies)
  assert.deepEqual(el.map((e) => e.id), ['P1', 'P2', 'A1'])
  const bottom = el.find((e) => e.dir[2] < 0)
  assert.equal(bottom.faces.length, 2, 'the two bottom faces are one plane')
  assert.deepEqual(bottom.features, ['Extrude 1', 'Extrude 2'])
  assert.equal(bottom.area, 160)
  assert.equal(el.find((e) => e.id === 'A1').faces.length, 2, 'the two halves of the bore are one axis')
})

/** A box 40 × 20 × 10 mm: its six faces as describe lists them. */
const BOX = [
  face(0, 'plane', 800, [20, 10, 0], [0, 0, -1]),
  face(1, 'plane', 800, [20, 10, 10], [0, 0, 1]),
  face(2, 'plane', 400, [0, 10, 5], [-1, 0, 0]),
  face(3, 'plane', 400, [40, 10, 5], [1, 0, 0]),
  face(4, 'plane', 200, [20, 0, 5], [0, -1, 0]),
  face(5, 'plane', 200, [20, 20, 5], [0, 1, 0]),
]

/** The box's readings, the scan's top tilted by tiltDeg about Y (its other faces as the part), with scatter. */
function boxReadings(tiltDeg, noise = 0.01) {
  const k = Math.tan(tiltDeg * RAD)
  return readingsOf([
    ...planeSamples({ o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, -1], noise, seed: 3 }),
    ...planeSamples({ o: [0, 0, 10], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, 1], ns: unit([-k, 0, 1]), q0: [20, 10, 10], noise, seed: 5 }),
    ...planeSamples({ o: [0, 0, 0], eu: [0, 20, 0], ev: [0, 0, 10], n: [-1, 0, 0], noise, seed: 11 }),
    ...planeSamples({ o: [40, 0, 0], eu: [0, 20, 0], ev: [0, 0, 10], n: [1, 0, 0], noise, seed: 13 }),
    ...planeSamples({ o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 0, 10], n: [0, -1, 0], noise, seed: 17 }),
    ...planeSamples({ o: [0, 20, 0], eu: [40, 0, 0], ev: [0, 0, 10], n: [0, 1, 0], noise, seed: 19 }),
  ])
}

test("a face against the scan: the scan's top 0.3° off reads 0.3°, within ±0.5°; the rest square", () => {
  const a = angleCheck(elementsOf([{ name: 'Solid 1', faceList: BOX }]), boxReadings(0.3), { T: 0.1 })
  const top = a.elements.find((e) => e.dir[2] === 1)
  assert.ok(Math.abs(top.tiltDeg - 0.3) < 0.02, `top read ${top.tiltDeg}°`)
  assert.equal(top.verdict, 'ok')
  for (const e of a.elements.filter((x) => x !== top)) assert.ok(e.tiltDeg < 0.05, `${e.id} read ${e.tiltDeg}°`)
  assert.equal(a.faces.read, 6)
  assert.equal(a.met, true)
  assert.equal(a.off, 0)
  // The part's own faces are exactly square and parallel: counted, not listed.
  assert.equal(a.pairs.exact, a.pairs.checked)
  assert.equal(a.pairList.length, 0)
})

test('a face 0.8° off the scan is off, and keeps the part from met', () => {
  const a = angleCheck(elementsOf([{ name: 'Solid 1', faceList: BOX }]), boxReadings(0.8), { T: 0.1 })
  const top = a.elements[0]
  assert.equal(top.verdict, 'off', 'the worst first')
  assert.ok(Math.abs(top.tiltDeg - 0.8) < 0.03, `read ${top.tiltDeg}°`)
  assert.equal(a.met, false)
  assert.equal(a.faces.off, 1)
  assert.match(anglesWords(a), /^1 face tilted against the scan off by more than ±0\.5°$/)
})

test('a face with too little scan under it is said unread, never guessed', () => {
  const few = readingsOf(planeSamples({ o: [0, 0, 10], eu: [2, 0, 0], ev: [0, 2, 0], n: [0, 0, 1], nu: 3, nv: 3 }))
  const a = angleCheck(elementsOf([{ name: 'Solid 1', faceList: BOX }]), few, { T: 0.1 })
  assert.equal(a.faces.read, 0)
  assert.equal(a.faces.unread, 6)
  assert.equal(a.met, true, 'unread faces do not fail the part')
  assert.match(a.elements.find((e) => e.dir[2] === 1).unread, /too little scan/)
  assert.match(a.elements.find((e) => e.dir[2] === -1).unread, /no readings/)
})

test("a boss's axis against the scan's, and a bore's, each tilted 0.2°", () => {
  const tilt = 0.2 * RAD
  const as = unit([0, Math.sin(tilt), Math.cos(tilt)])
  for (const side of ['boss', 'bore']) {
    const bodies = [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 300, [10, 10, 5], [0, 0, 1], { center: [10, 10, 5], radius: 5, side })] }]
    const samples = cylinderSamples({ c: [10, 10, 5], a: [0, 0, 1], R: 5, t0: -5, t1: 5, as, bore: side === 'bore' })
    const a = angleCheck(elementsOf(bodies), readingsOf(samples), { T: 0.1 })
    const ax = a.elements[0]
    assert.ok(Math.abs(ax.tiltDeg - 0.2) < 0.01, `${side}: read ${ax.tiltDeg}°`)
    assert.equal(ax.verdict, 'ok')
  }
})

test('pairs: nearly square on the part and square on the scan is off; leaning as the scan leans is said, not counted', () => {
  // The box with a wall at x = 40 leaning 0.8° (its normal turned about Y): built so, while the scan stands square.
  const lean = 0.8 * RAD
  const n = [Math.cos(lean), 0, Math.sin(lean)]
  const leaning = BOX.map((f) => (f.index === 3 ? { ...f, normal: n } : f))
  const elements = () => elementsOf([{ name: 'Solid 1', faceList: leaning }])
  const k = Math.tan(lean)
  const up = [-Math.sin(lean), 0, Math.cos(lean)]
  const wallAt = { o: [40 + 5 * Math.sin(lean), 0, 5 - 5 * Math.cos(lean)], eu: [0, 20, 0], ev: up.map((x) => 10 * x), n }
  const others = [
    ...planeSamples({ o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, -1], seed: 3 }),
    ...planeSamples({ o: [0, 0, 10], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, 1], seed: 5 }),
    ...planeSamples({ o: [0, 0, 0], eu: [0, 20, 0], ev: [0, 0, 10], n: [-1, 0, 0], seed: 11 }),
    ...planeSamples({ o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 0, 10], n: [0, -1, 0], seed: 17 }),
    ...planeSamples({ o: [0, 20, 0], eu: [40, 0, 0], ev: [0, 0, 10], n: [0, 1, 0], seed: 19 }),
  ]
  // The scan square (its wall at x = 40): the leaning wall reads 0.8° off it, and off square to the rest.
  const square = angleCheck(elements(), readingsOf([...others, ...planeSamples({ ...wallAt, ns: [1, 0, 0], q0: [40, 10, 5], seed: 13 })]), { T: 0.1 })
  assert.equal(square.elements.find((e) => e.dir[2] > 0 && e.dir[0] > 0.9).verdict, 'off', 'the wall against the scan')
  const wall = square.pairList.find((p) => p.verdict === 'off' && (p.a.id === 'X' || p.b.id === 'X' || p.relation === 'parallel'))
  assert.ok(wall, JSON.stringify(square.pairList.slice(0, 4)))
  assert.ok(Math.abs(wall.offDeg - 0.8) < 0.001)
  assert.equal(square.met, false)
  assert.ok(square.pairs.off >= 1)

  // The scan leaning too (the wall's scan on the wall's own plane): as scanned, said, not counted against the part.
  assert.ok(k > 0)
  const leaned = angleCheck(elements(), readingsOf([...others, ...planeSamples({ ...wallAt, seed: 13 })]), { T: 0.1 })
  assert.equal(leaned.pairs.off, 0, JSON.stringify(leaned.pairList.slice(0, 4)))
  assert.ok(leaned.pairs.asScanned >= 1)
  assert.equal(leaned.met, true)
  assert.match(pairWords(leaned.pairList[0]), /(plane P\d \(Extrude 1\)|the [XYZ] axis) (parallel|square) to/)
})

test('pairs: a 45° face 0.15° off, coaxial bores, and a draft beyond the window left alone', () => {
  const at = (deg) => [Math.cos(deg * RAD), 0, Math.sin(deg * RAD)]
  const bodies = [
    {
      name: 'Solid 1',
      faceList: [
        face(0, 'plane', 800, [20, 10, 0], [0, 0, -1]),
        face(1, 'plane', 100, [45, 10, 5], at(45.15)),
        face(2, 'plane', 100, [-5, 10, 5], [-Math.cos(5 * RAD), 0, Math.sin(5 * RAD)]),
        face(3, 'cylinder', 50, [10, 10, 2], [0, 0, 1], { center: [10, 10, 2], radius: 2, side: 'bore' }),
        face(4, 'cylinder', 50, [10.05, 10, 8], [Math.sin(0.1 * RAD), 0, Math.cos(0.1 * RAD)], { center: [10.05, 10, 8], radius: 3, side: 'bore' }),
      ],
    },
  ]
  const a = angleCheck(elementsOf(bodies), null, { T: 0.1 })
  // The 45° face, 0.15° off: with the bore 0.1° off square to the other way, its worst is 0.25°; against the X axis 0.15°.
  const fortyFive = a.pairList.filter((p) => p.relation === '45°')
  assert.ok(fortyFive.some((p) => p.a.id === 'P2' && Math.abs(p.offDeg - 0.25) < 0.001), JSON.stringify(fortyFive))
  const coax = a.pairList.find((p) => p.relation === 'coaxial')
  assert.ok(coax && Math.abs(coax.offDeg - 0.1) < 0.001 && coax.offsetMm < 0.1, JSON.stringify(coax))
  // The 5° draft is past the 2° window: taken as meant.
  assert.ok(!a.pairList.some((p) => [p.a.id, p.b.id].includes('P3') && p.offDeg > 2))
  assert.equal(a.met, true, 'no scan: nothing read against it, every pair within ±0.5°')
})

test('the bands: the share of the readings within ±0.1 and ±0.25 mm, the unmeasured left out', () => {
  const r = bandShares(new Float32Array([0.05, -0.2, 0.3, NaN, -0.09]), [0.1, 0.25])
  assert.equal(r.measured, 4)
  assert.equal(r.within[0.1], 50)
  assert.equal(r.within[0.25], 75)
  assert.deepEqual(bandShares(new Float32Array([NaN]), [0.1]), { measured: 0, within: { 0.1: null } })
})

test('a face whose scan is not flat under it — a round the part squares off — has no angle to read', () => {
  // The top's scan a cylinder bulging 1 mm over its middle: rms far over T off any plane.
  const round = planeSamples({ o: [0, 0, 10], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, 1] }).map((s) => ({ ...s, value: -((s.p[0] - 20) ** 2) / 400 + 0.5 }))
  const a = angleCheck(elementsOf([{ name: 'Solid 1', faceList: BOX }]), readingsOf(round), { T: 0.1 })
  const top = a.elements.find((e) => e.dir[2] === 1)
  assert.equal(top.verdict, 'unread')
  assert.match(top.unread, /the scan under it is not flat \(rms 0\.\d\d mm off a plane\)/)
  assert.equal(a.met, true)
})

test('the pairs within the limit: each plane or axis listed once a relation, with its worst', () => {
  const at = (deg) => [Math.cos(deg * RAD), 0, Math.sin(deg * RAD)]
  const faces = [face(0, 'plane', 800, [20, 10, 0], [0, 0, -1]), face(1, 'plane', 700, [20, 10, 10], [0, 0, 1]), face(2, 'plane', 100, [45, 10, 5], at(45.15)), face(3, 'plane', 90, [-5, 10, 5], at(134.9))]
  const a = angleCheck(elementsOf([{ name: 'Solid 1', faceList: faces }]), null, { T: 0.1 })
  const ids = a.pairList.flatMap((p) => [p.a.id, p.b.id].filter((id) => /^[PA]/.test(id)).map((id) => `${id} ${p.relation}`))
  assert.equal(new Set(ids).size, ids.length, JSON.stringify(a.pairList.map((p) => `${p.a.id}-${p.b.id} ${p.offDeg}`)))
  assert.equal(a.pairList[0].offDeg, 0.25, 'the two 45° faces, 0.15° and 0.1° off, are 0.25° off square')
})

test("a narrow face the scan agrees with is not tilted by the readings on its edges; one that leans still reads so", () => {
  // A face 3 mm wide, the scan on it to a hair; a third of the readings on its sides, read across the corners, 0.1 off.
  const face = planeSamples({ o: [0, 0, 0], eu: [50, 0, 0], ev: [0, 3, 0], n: [0, 0, 1], nu: 100, nv: 12, noise: 0.003 })
  const edges = (n, v = 0.1) => Array.from({ length: n }, (_, i) => ({ p: [(50 * i) / n, i % 5 ? 0 : 3, 0], value: v }))
  const top = { id: 'P1', kind: 'plane', dir: [0, 0, 1], point: [25, 1.5, 0], at: [25, 1.5, 0], area: 150, faces: [{ body: 'B', index: 1 }], features: [] }
  const read = (samples) => angleCheck([{ ...top }], readingsOf(samples)).elements[0]
  for (const n of [200, 500]) assert.ok(read([...face, ...edges(n)]).tiltDeg < 0.1, `${n}: ${read([...face, ...edges(n)]).tiltDeg}`)
  const leans = planeSamples({ o: [0, 0, 0], eu: [50, 0, 0], ev: [0, 3, 0], n: [0, 0, 1], nu: 100, nv: 12, noise: 0.003, ns: unit([0, Math.sin(1.2 * RAD), Math.cos(1.2 * RAD)]), q0: [25, 1.5, 0] })
  for (const n of [0, 300]) {
    const got = read([...leans, ...edges(n)]).tiltDeg
    assert.ok(Math.abs(got - 1.2) < 0.1, `${n}: ${got}`)
  }
  // A bend under the face, two flanks of it: no angle to read, though most of the readings lie on one.
  const bend = planeSamples({ o: [0, 0, 0], eu: [50, 0, 0], ev: [0, 3, 0], n: [0, 0, 1], nu: 100, nv: 30 }).map((s) => ({ ...s, value: s.p[1] > 1 ? (s.p[1] - 1) * 0.7 : 0 }))
  assert.match(read(bend).unread ?? '', /not flat/)
  // Under a millimetre wide: nor that.
  const thin = planeSamples({ o: [0, 0, 0], eu: [50, 0, 0], ev: [0, 0.6, 0], n: [0, 0, 1], nu: 100, nv: 8, noise: 0.002 })
  assert.match(read(thin).unread ?? '', /too narrow/)
  assert.match(read([...thin, { p: [10, 2.4, 0], value: 0 }, { p: [30, 2.6, 0], value: 0 }]).unread ?? '', /too narrow/, 'a stray or two make it no wider')
  // A shallow arch, flat to a tenth: read as a whole, not off the flank most of it agrees on.
  const arch = planeSamples({ o: [0, 0, 0], eu: [50, 0, 0], ev: [0, 2.4, 0], n: [0, 0, 1], nu: 100, nv: 24 }).map((s) => ({ ...s, value: 0.1 * Math.min(1, Math.abs(s.p[1] - 1.2) / 1.2) ** 2 }))
  assert.ok(read(arch).tiltDeg < 0.5, `${read(arch).tiltDeg}`)
  // Another face's edge in the same plane, running off square to it: its readings turn nothing either.
  const stray = Array.from({ length: 160 }, (_, i) => ({ p: [0, 3 + (30 * i) / 160, 0], value: 0.1 }))
  assert.ok(read([...face, ...edges(300), ...stray]).tiltDeg < 0.1, `${read([...face, ...edges(300), ...stray]).tiltDeg}`)
  // A small face bent by a few microns, its readings all agreeing: read as a whole, not off the side most lie on.
  const small = planeSamples({ o: [0, 0, 0], eu: [2, 0, 0], ev: [0, 1.4, 0], n: [0, 0, 1], nu: 14, nv: 10 }).map((s) => ({ ...s, value: 0.02 * (s.p[0] < 1.4 ? s.p[0] : 2.8 - s.p[0]) }))
  assert.ok(read(small).tiltDeg < 0.7, `${read(small).tiltDeg}`)
  // The same answer every time.
  assert.equal(read([...face, ...edges(500)]).tiltDeg, read([...face, ...edges(500)]).tiltDeg)
})

test("a short arc of a large round — a wall: the lean the scan's surface shows, not a turn of its axis within the wall", () => {
  // An R448 wall 8 mm long and 2 mm high (the lock-side scale of 11 Dec, read 6.5° off): the scan's leans 0.8°, and its
  // axis is turned 6° within the wall as well, which moves the surface by microns.
  const lean = 0.8 * RAD
  const twist = 6 * RAD
  const as = unit([-Math.sin(twist), Math.sin(lean), Math.cos(lean) * Math.cos(twist)])
  const bodies = [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 16, [0, 448, 1], [0, 0, 1], { center: [0, 0, 0], radius: 448, side: 'boss' })] }]
  const samples = cylinderSamples({ c: [0, 0, 0], a: [0, 0, 1], R: 448, t0: 0, t1: 2, from: -0.5, to: 0.5, as, nt: 12, na: 40 })
  const wall = angleCheck(elementsOf(bodies), readingsOf(samples), { T: 0.1 }).elements[0]
  assert.ok(wall.tiltDeg > 0.7 && wall.tiltDeg < 0.95, `read ${wall.tiltDeg}°`)
  assert.equal(wall.verdict, 'off')
  // Its axis as the surface shows it: leaned across the wall, not turned within it.
  assert.ok(Math.acos(wall.scanDir[2]) / RAD < 1, `${wall.scanDir}`)
  // A whole bore's axis is read as before: its tilt, whichever way it goes.
  const bore = [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 300, [10, 10, 5], [0, 0, 1], { center: [10, 10, 5], radius: 5, side: 'bore' })] }]
  const tilted = unit([Math.sin(0.7 * RAD) * Math.SQRT1_2, Math.sin(0.7 * RAD) * Math.SQRT1_2, Math.cos(0.7 * RAD)])
  const round = angleCheck(elementsOf(bore), readingsOf(cylinderSamples({ c: [10, 10, 5], a: [0, 0, 1], R: 5, t0: -5, t1: 5, as: tilted, bore: true })), { T: 0.1 }).elements[0]
  assert.ok(Math.abs(round.tiltDeg - 0.7) < 0.02, `read ${round.tiltDeg}°`)
})

test('a round face under 1 mm tall along its axis is left unread, as a flat one that narrow is; taller, it is read', () => {
  // How tall: the area over the arc, the arc from where the face's middle lies off the axis.
  assert.ok(Math.abs(tallOf(2 * Math.PI * 3 * 4, 0, 3) - 4) < 1e-6, 'a whole bore')
  assert.ok(Math.abs(tallOf(Math.PI * 3 * 4, (2 * 3) / Math.PI, 3) - 4) < 1e-6, 'half of one')
  assert.equal(tallOf(16, 448, 448), Infinity, 'a short arc of a large round, its middle at the radius as far as its figures tell')
  // A corner round R2.5 over 85° (the lock-side scale of 12 Dec: 3.3 mm², read 2.8° off between a cove and a bevel).
  const [R, c, h] = [2.5, [-60, -8, 0], 42.5 * RAD]
  const corner = (z0, z1) => [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 2 * h * R * (z1 - z0), [c[0], c[1] + (R * Math.sin(h)) / h, (z0 + z1) / 2], [0, 0, 1], { center: c, radius: R, side: 'boss', by: 'Scale blank' })] }]
  const as = unit([0, Math.sin(2.8 * RAD), Math.cos(2.8 * RAD)])
  const read = (z0, z1) => angleCheck(elementsOf(corner(z0, z1)), readingsOf(cylinderSamples({ c, a: [0, 0, 1], R, t0: z0, t1: z1, from: -42.5, to: 42.5, as, nt: 24, na: 40 })), { T: 0.1 })
  const short = read(2, 2.9)
  assert.ok(Math.abs(elementsOf(corner(2, 2.9))[0].tall - 0.9) < 1e-2, `${elementsOf(corner(2, 2.9))[0].tall}`)
  assert.equal(short.elements[0].verdict, 'unread')
  assert.match(short.elements[0].unread, /too short along its axis to read its angle \(0\.9 mm\)/)
  assert.equal(short.off, 0)
  assert.equal(short.faces.unread, 1)
  // The same round 1.6 mm tall has an axis to read, and it is off.
  const tall = read(2, 3.6)
  assert.equal(tall.elements[0].verdict, 'off')
  assert.ok(Math.abs(tall.elements[0].tiltDeg - 2.8) < 0.3, `${tall.elements[0].tiltDeg}`)
  // A bore in two halves 3 mm long, and a boss in three rings 0.6 mm each: as tall as they are together.
  const halves = [1, -1].map((s, i) => face(i, 'cylinder', Math.PI * 2 * 3, [10 + (s * 2 * 2) / Math.PI, 10, 1.5], [0, 0, 1], { center: [10, 10, 1.5], radius: 2, side: 'bore' }))
  assert.ok(Math.abs(elementsOf([{ name: 'Solid 1', faceList: halves }])[0].tall - 3) < 1e-2)
  const rings = [0.3, 0.9, 1.5].map((z, i) => face(i, 'cylinder', 2 * Math.PI * 2 * 0.6, [10, 10, z], [0, 0, 1], { center: [10, 10, 0], radius: 2, side: 'boss' }))
  assert.ok(Math.abs(elementsOf([{ name: 'Solid 1', faceList: rings }])[0].tall - 1.8) < 1e-2)
  // Two corner rounds on one axis, across from each other: each as tall as itself, not the two spread round the turn.
  const two = [1, -1].map((s, i) => face(i, 'cylinder', 2 * h * R * 1.6, [c[0] + (s * R * Math.sin(h)) / h, c[1], 2.8], [0, 0, 1], { center: c, radius: R, side: 'boss' }))
  assert.ok(Math.abs(elementsOf([{ name: 'Solid 1', faceList: two }])[0].tall - 1.6) < 2e-2)
})

test('walls of one feature that lean alike: one sweep askew, its direction on the part and on the scan; each face split into lean and turn', () => {
  // A 40 × 20 × 5 block; the scan's long walls lean 0.85° as the block swept along a direction turned about X, its ends and caps as built.
  const th = 0.85 * RAD
  const by = 'Scale blank'
  const walls = [
    { o: [0, 20, 0], eu: [40, 0, 0], ev: [0, 0, 5], n: [0, 1, 0], ns: [0, Math.cos(th), Math.sin(th)] },
    { o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 0, 5], n: [0, -1, 0], ns: [0, -Math.cos(th), -Math.sin(th)] },
    { o: [40, 0, 0], eu: [0, 20, 0], ev: [0, 0, 5], n: [1, 0, 0] },
    { o: [0, 0, 0], eu: [0, 20, 0], ev: [0, 0, 5], n: [-1, 0, 0] },
    { o: [0, 0, 5], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, 1] },
    { o: [0, 0, 0], eu: [40, 0, 0], ev: [0, 20, 0], n: [0, 0, -1] },
  ]
  const mid = (w) => w.o.map((x, k) => x + w.eu[k] / 2 + w.ev[k] / 2)
  const bodies = [{ name: 'Solid 1', faceList: walls.map((w, i) => face(i, 'plane', Math.hypot(...w.eu) * Math.hypot(...w.ev), mid(w), w.n, { by })) }]
  const samples = walls.flatMap((w) => planeSamples({ ...w, ns: w.ns ?? w.n, q0: mid(w) }))
  const a = angleCheck(elementsOf(bodies), readingsOf(samples), { T: 0.1 })
  assert.equal(a.faces.off, 2)
  assert.equal(a.sweeps.length, 1)
  const s = a.sweeps[0]
  assert.deepEqual({ feature: s.feature, walls: s.walls, read: s.read, alike: s.alike, ids: s.ids.length, mends: s.mends, partDir: s.partDir }, { feature: by, walls: 4, read: 4, alike: 4, ids: 2, mends: 2, partDir: [0, 0, 1] })
  assert.ok(Math.abs(s.offDeg - 0.85) < 0.01, `${s.offDeg}`)
  assert.ok(Math.abs(s.scanDir[1] + Math.sin(th)) < 1e-4 && Math.abs(s.scanDir[0]) < 1e-4, `${s.scanDir}`)
  // The two that lean: about Z, the axis in the wall; one toward +Z, one toward −Z, neither turned.
  const off = a.elements.filter((e) => e.verdict === 'off')
  assert.deepEqual(off.map((e) => e.lean.axis), ['Z', 'Z'])
  assert.deepEqual(off.map((e) => Math.abs(e.lean.deg)), [0.85, 0.85])
  assert.equal(off[0].lean.deg + off[1].lean.deg, 0)
  assert.ok(off.every((e) => Math.abs(e.turnDeg) < 0.01))
  // A wall whose line is a little off in the sketch is turned, not leaned.
  const turned = leanOf([0.6, -0.8, 0], unit([0.6 * Math.cos(0.3 * RAD) + 0.8 * Math.sin(0.3 * RAD), -0.8 * Math.cos(0.3 * RAD) + 0.6 * Math.sin(0.3 * RAD), 0]))
  assert.equal(turned.axis, 'Z')
  assert.ok(Math.abs(turned.turnDeg - 0.3) < 1e-6 && Math.abs(turned.leanDeg) < 1e-9, JSON.stringify(turned))
  // Walls that lean each its own way are no sweep: said face by face.
  const own = walls.map((w, i) => (i === 1 ? { ...w, ns: [0, -Math.cos(th), Math.sin(th)] } : w))
  const b = angleCheck(elementsOf(bodies), readingsOf(own.flatMap((w) => planeSamples({ ...w, ns: w.ns ?? w.n, q0: mid(w) }))), { T: 0.1 })
  assert.equal(b.faces.off, 2)
  assert.deepEqual(b.sweeps, [])
})

test('a curve drawn as a row of short lines is found in the sketch, with the arc through it and the walls that stand on it', () => {
  // An outline: a straight side, eight chords of an R75 arc turning left, a square corner, a side back, an arc piece closing it.
  const R = 75
  const step = (2.3 * Math.PI) / 180
  const corner = (i) => [R * Math.cos(-0.9 + i * step), R * Math.sin(-0.9 + i * step)]
  const chords = Array.from({ length: 8 }, (_, i) => ({ kind: 'line', id: 16 + i, a: corner(i), b: corner(i + 1) }))
  const [first, last] = [corner(0), corner(8)]
  const entities = [
    { kind: 'line', id: 15, a: [first[0] - 20, first[1] + 5], b: first },
    // Out of order and one drawn backwards: a row is its ends meeting, not the list.
    ...chords.slice(4),
    ...chords.slice(0, 4).map((l) => (l.id === 18 ? { ...l, a: l.b, b: l.a } : l)),
    { kind: 'line', id: 24, a: last, b: [last[0] - 9, last[1] + 3] },
    { kind: 'line', id: 25, a: [last[0] - 9, last[1] + 3], b: [last[0] - 30, last[1] + 3.4] },
    { kind: 'circle', id: 40, c: [50, 0], r: 1.5 },
  ]
  const rows = rowsOfSketch(entities)
  assert.equal(rows.length, 1)
  const [row] = rows
  assert.deepEqual({ pieces: row.pieces, ccw: row.ccw, before: row.before, after: row.after, step: row.stepDeg }, { pieces: [16, 17, 18, 19, 20, 21, 22, 23], ccw: true, before: { entity: 15, at: 'b' }, after: { entity: 24, at: 'a' }, step: 2.3 })
  assert.ok(Math.abs(row.arc.r - R) < 1e-6 && Math.hypot(row.arc.c[0], row.arc.c[1]) < 1e-6, JSON.stringify(row.arc))
  assert.ok(Math.abs(row.arc.start - -0.9) < 1e-9 && Math.abs(row.arc.sweep - 8 * step) < 1e-9)
  // The corners lie on it; the arc bows off each chord by its sagitta, 3 mm chords of R75: 0.015 mm.
  assert.equal(row.arc.residualMm, 0)
  assert.ok(row.arc.bowMm > 0.013 && row.arc.bowMm < 0.017, String(row.arc.bowMm))
  // Turning right, the arc starts at the row's far end (a sketch's arcs sweep counter-clockwise).
  const mirrored = rowsOfSketch(chords.map((l) => ({ ...l, a: [l.a[0], -l.a[1]], b: [l.b[0], -l.b[1]] })))[0]
  assert.equal(mirrored.ccw, false)
  assert.ok(Math.abs(mirrored.arc.start - (0.9 - 8 * step)) < 1e-9 && Math.abs(mirrored.arc.sweep - 8 * step) < 1e-9)
  assert.deepEqual([mirrored.before, mirrored.after], [null, null])
  // No row: two lines only, a zigzag, steps past 6°, and a corner where a third piece ends.
  assert.deepEqual(rowsOfSketch(chords.slice(0, 2)), [])
  const zig = [[0, 0], [3, 0], [6, 0.12], [9, 0], [12, 0.12]].map((p, i, all) => all[i + 1] && { kind: 'line', id: i + 1, a: p, b: all[i + 1] }).filter(Boolean)
  assert.deepEqual(rowsOfSketch(zig), [])
  const steep = Array.from({ length: 5 }, (_, i) => ({ kind: 'line', id: i + 1, a: [10 * Math.cos(i * 0.2), 10 * Math.sin(i * 0.2)], b: [10 * Math.cos((i + 1) * 0.2), 10 * Math.sin((i + 1) * 0.2)] }))
  assert.deepEqual(rowsOfSketch(steep), [])
  const forked = [...chords.slice(0, 4), { kind: 'line', id: 99, a: corner(2), b: [corner(2)[0] + 5, corner(2)[1]] }]
  assert.deepEqual(rowsOfSketch(forked), [])
  // A wall of the sweep stands on a row where its middle lies over one of the lines and it faces square to it.
  const frame = { origin: [0, 0, 2.5], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const [a, b] = [corner(2), corner(3)]
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const out = [mid[0] / Math.hypot(...mid), mid[1] / Math.hypot(...mid)]
  const wall = { kind: 'plane', at: [mid[0], mid[1], 1.2], dir: [out[0], out[1], 0.004] }
  assert.deepEqual({ piece: rowOfWall(wall, rows, frame).piece, row: rowOfWall(wall, rows, frame).row.pieces.length }, { piece: 18, row: 8 })
  // Not the part's top (its normal along the sweep), a wall elsewhere, a wall across the line, or a round face.
  assert.equal(rowOfWall({ ...wall, dir: [0, 0, 1] }, rows, frame), null)
  assert.equal(rowOfWall({ ...wall, at: [mid[0] - 1, mid[1], 1.2] }, rows, frame), null)
  assert.equal(rowOfWall({ ...wall, dir: [-out[1], out[0], 0] }, rows, frame), null)
  assert.equal(rowOfWall({ ...wall, kind: 'axis' }, rows, frame), null)
})

test('rows that are curves at the tolerance become one sketch edit: an arc each, held to what the row joined', () => {
  const arcLines = (R, c, from, step, n, id) => Array.from({ length: n }, (_, i) => ({ kind: 'line', id: id + i, a: [c[0] + R * Math.cos(from + i * step), c[1] + R * Math.sin(from + i * step)], b: [c[0] + R * Math.cos(from + (i + 1) * step), c[1] + R * Math.sin(from + (i + 1) * step)] }))
  // Two rows end to end — R75 turning left, then R20 turning left from where it ends — between two straight sides.
  const big = arcLines(75, [0, 0], -0.9, 0.04, 8, 16)
  const joint = big.at(-1).b
  // The small arc's centre lies off the joint so that the outline bends 40° there: a corner, no step of a row.
  const from = -0.9 + 8 * 0.04 + 0.7
  const c2 = [joint[0] - 20 * Math.cos(from), joint[1] - 20 * Math.sin(from)]
  const small = arcLines(20, c2, from, 0.05, 6, 24)
  const entities = [{ kind: 'line', id: 15, a: [big[0].a[0] - 20, big[0].a[1] + 5], b: big[0].a }, ...big, ...small, { kind: 'line', id: 34, a: small.at(-1).b, b: [small.at(-1).b[0] - 30, small.at(-1).b[1] - 2] }]
  const rows = rowsOfSketch(entities)
  assert.deepEqual(rows.map((r) => [r.pieces[0], r.pieces.at(-1)]), [[16, 23], [24, 29]])
  // Chords of 3 mm on R75 bow 0.015 mm, of 1 mm on R20 0.006: curves at ±0.1 mm; at ±0.02 mm only the small one.
  assert.equal(curveRows(rows, 0.1).length, 2)
  assert.deepEqual(curveRows(rows, 0.02).map((r) => r.pieces[0]), [24])
  assert.deepEqual(curveRows([{ pieces: [1, 2, 3], arc: null }], 0.1), [])
  const edit = arcsForRows(curveRows(rows, 0.1), 130)
  assert.deepEqual(edit.remove.pieces, [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29])
  assert.deepEqual(edit.add.entities.map((e) => [e.kind, e.id, e.r]), [['arc', 130, 75], ['arc', 131, 20]])
  assert.ok(Math.abs(edit.add.entities[0].start - -0.9) < 1e-6 && Math.abs(edit.add.entities[0].sweep - 0.32) < 1e-6)
  // The side before, the joint of the two arcs once, the side after.
  assert.deepEqual(edit.add.constraints, [
    { kind: 'coincident', p: { entity: 130, at: 'a' }, q: { entity: 15, at: 'b' } },
    { kind: 'coincident', p: { entity: 130, at: 'b' }, q: { entity: 131, at: 'a' } },
    { kind: 'coincident', p: { entity: 131, at: 'b' }, q: { entity: 34, at: 'a' } },
  ])
  // A row turning right: its arc's start is the row's far end.
  const right = rowsOfSketch([{ kind: 'line', id: 1, a: [-30, 80], b: [75 * Math.cos(0.9), 75 * Math.sin(0.9)] }, ...arcLines(75, [0, 0], 0.9, -0.04, 8, 2)])
  assert.deepEqual(arcsForRows(right, 50).add.constraints, [{ kind: 'coincident', p: { entity: 50, at: 'b' }, q: { entity: 1, at: 'b' } }])
})

test('a flat true to the scan but for a strip along one edge: said as that, not as a lean; a wall that leans has none', () => {
  // The handle-tip wall of 12 Dec: 14 mm long, Z 1.95 to 3.5, facing −Y. The scan's wall is under it from Z 2.4 up, the
  // part a hair inside it; below, the scan turns into a bevel and the wall stands up to 0.16 mm outside it.
  const wall = { id: 'P1', kind: 'plane', dir: [0, -1, 0], point: [-54, -10.52, 2.73], at: [-54, -10.52, 2.73], area: 21.7, faces: [{ body: 'B', index: 4 }], features: ['Scale blank'] }
  const off = (z) => (z >= 2.4 ? -0.017 : -0.017 + 0.177 * ((2.4 - z) / 0.45) ** 2)
  const grid = planeSamples({ o: [-61, -10.52, 1.95], eu: [14, 0, 0], ev: [0, 0, 1.55], n: [0, -1, 0], nu: 30, nv: 16, noise: 0.002 }).map((s) => ({ ...s, value: s.value + off(s.p[2]) }))
  // Its lower edge's own samples, many; another face's edge crossing the plane far below; the scan's corner at one end.
  const edge = Array.from({ length: 220 }, (_, i) => ({ p: [-61 + (14 * i) / 220, -10.52, 1.95], value: 0.16 }))
  const stray = Array.from({ length: 22 }, (_, i) => ({ p: [-42.7, -10.52, (1.9 * i) / 22], value: 0 }))
  const end = Array.from({ length: 120 }, (_, i) => ({ p: [-47.6 + (i % 2) * 0.3, -10.52, 1.95 + (1.55 * i) / 120], value: -0.18 }))
  const read = (samples) => angleCheck([{ ...wall }], readingsOf(samples)).elements[0]
  const e = read([...grid, ...edge, ...stray, ...end])
  assert.equal(e.verdict, 'off')
  assert.ok(e.tiltDeg > 2, `read as a lean of ${e.tiltDeg}°`)
  assert.equal(e.strip.toward, '−Z')
  assert.ok(Math.abs(e.strip.at[2] - 2.4) <= 0.15 && Math.abs(e.strip.at[0] + 54) < 0.3 && e.strip.at[1] === -10.52, `${e.strip.at}`)
  assert.ok(Math.abs(e.strip.widthMm - 0.45) <= 0.15 && Math.abs(e.strip.flatMm - 1.1) <= 0.15, JSON.stringify(e.strip))
  assert.ok(e.strip.offMm > 0.14 && e.strip.offMm < 0.2 && e.strip.flatTiltDeg < 0.2, JSON.stringify(e.strip))
  // Other surfaces' readings where they cross the wall's plane, a few to the millimetre over the part's 110 mm, some
  // far off the scan: the wall's own readings are told from them, and the strip is the same.
  const crossing = Array.from({ length: 90 }, (_, i) => ({ p: [-60 + (110 * i) / 90, -10.52, (3.5 * ((i * 7) % 10)) / 10], value: i > 80 ? 0.2 : 0 }))
  const c = read([...grid, ...edge, ...stray, ...end, ...crossing])
  assert.deepEqual([c.verdict, c.strip?.toward, Math.abs(c.strip?.at[0] + 54) < 0.5, Math.abs(c.strip?.widthMm - e.strip.widthMm) <= 0.1], ['off', '−Z', true, true], JSON.stringify(c.strip))
  // The scan standing out along the upper edge instead: the strip toward +Z, the part inside the scan there.
  const flare = planeSamples({ o: [-61, -10.52, 1.95], eu: [14, 0, 0], ev: [0, 0, 1.55], n: [0, -1, 0], nu: 30, nv: 16, noise: 0.002 }).map((s) => ({ ...s, value: s.value - (s.p[2] > 3.1 ? 0.3 * (s.p[2] - 3.1) : 0) }))
  const f = read([...flare, ...edge.map((s) => ({ p: [s.p[0], s.p[1], 3.5], value: -0.12 })), ...edge.slice(0, 80).map((s) => ({ p: [s.p[0], s.p[1], 3.5], value: -0.12 }))])
  assert.deepEqual([f.verdict, f.strip?.toward, f.strip?.offMm < -0.08], ['off', '+Z', true], JSON.stringify(f))
  // A wall that leans, 1.2° and 4°: no strip — no part of it lies level with the scan; nor one within the limit.
  for (const deg of [1.2, 4, 0.3]) {
    const leans = planeSamples({ o: [-61, -10.52, 1.95], eu: [14, 0, 0], ev: [0, 0, 1.55], n: [0, -1, 0], nu: 60, nv: 31, noise: 0.002, ns: unit([0, -Math.cos(deg * RAD), Math.sin(deg * RAD)]), q0: [-54, -10.52, 2.73] })
    const l = read(leans)
    assert.equal(l.strip, undefined, `${deg}°: ${JSON.stringify(l.strip)}`)
    assert.ok(Math.abs(l.tiltDeg - deg) < 0.15, `${deg}°: ${l.tiltDeg}`)
  }
  // A wall leaned 3° beside a longer one it had stood flush with, a band of whose readings lies on its plane, level
  // with the scan: the level part is not the face's — its own middle stands in what is off — so no strip, a lean.
  const leaned = planeSamples({ o: [-61, -10.52, 1.95], eu: [14, 0, 0], ev: [0, 0, 1.55], n: [0, -1, 0], nu: 60, nv: 16, ns: unit([0, -Math.cos(3 * RAD), Math.sin(3 * RAD)]), q0: [-54, -10.52, 1.95] })
  const band = planeSamples({ o: [-47, -10.52, 1.95], eu: [52, 0, 0], ev: [0, 0, 0.4], n: [0, -1, 0], nu: 130, nv: 4 })
  const b = read([...leaned, ...band])
  assert.deepEqual([b.verdict, b.strip], ['off', undefined], JSON.stringify(b))
  // A strip as wide as the flat: a bend, not an edge — none.
  const half = grid.map((s) => ({ ...s, value: s.p[2] >= 2.9 ? -0.017 : -0.017 + 0.05 * (2.9 - s.p[2]) }))
  assert.equal(read(half).strip, undefined)
})

test('a face turned against the scan: the line of its sketch it is swept from, its turn split about the sweep, and the line turned about the face\'s middle', () => {
  // The upper bevel of the lock-side scale of 12 Dec: an extrude drafted 71.565° from a sketch at Z 5, its first line level.
  const frame = { origin: [0, 0, 5], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const entities = [
    { kind: 'line', id: 1, a: [-100, 8.5127], b: [-58.5463, 8.5127] },
    { kind: 'line', id: 2, a: [-58.5463, 8.5127], b: [-39.4828, 7.3939] },
    { kind: 'line', id: 3, a: [-39.4828, 7.3939], b: [-38.8814, 7.3939] },
    { kind: 'line', id: 9, a: [-70, 8.5127], b: [-50, 8.5127], construction: true },
    { kind: 'arc', id: 35, c: [3.47, 906.52], r: 900.12, start: 4.6653, sweep: 0.1132 },
  ]
  const e = { id: 'P33', kind: 'plane', at: [-59.36, 13.08, 3.48], dir: [0, 0.31623, 0.94868], scanDir: [0.01914, 0.31531, 0.9488] }
  const line = lineOfFace(e, entities, frame)
  assert.equal(line.piece, 1)
  assert.ok(Math.abs(line.t - 0.98) < 0.01, `${line.t}`)
  // About the part's axis most nearly in the face it reads as a lean toward X; about the sweep, as its line's turn.
  const plain = leanOf(e.dir, e.scanDir)
  assert.equal(plain.axis, 'X')
  assert.ok(Math.abs(plain.leanDeg - 1.1) < 0.01 && Math.abs(plain.turnDeg) < 0.1, JSON.stringify(plain))
  const turn = turnOfLine(e, line, frame)
  assert.equal(turn.about, 2)
  assert.ok(Math.abs(turn.turnDeg + 3.47) < 0.02 && Math.abs(turn.lineDeg + 3.47) < 0.02 && Math.abs(turn.leanDeg) < 0.05, JSON.stringify(turn))
  assert.ok(Math.abs(turn.tiltDeg - 1.098) < 0.01, `${turn.tiltDeg}`)
  // Turned about the point under the face's middle: the far end goes 2.5 mm, the near one a twentieth.
  assert.ok(Math.hypot(turn.set.a[0] + 99.9253, turn.set.a[1] - 10.9751) < 2e-3 && Math.hypot(turn.set.b[0] + 58.5478, turn.set.b[1] - 8.4634) < 2e-3, JSON.stringify(turn.set))
  // The face beside it, true on the second line; a wall of the same sketch splits as leanOf has it.
  assert.equal(lineOfFace({ kind: 'plane', at: [-48.67, 11.72, 3.74], dir: [0.01853, 0.31569, 0.94868] }, entities, frame).piece, 2)
  const wall = { kind: 'plane', at: [-80, 8.5127, 3], dir: [0, 1, 0], scanDir: unit([Math.sin(0.6 * RAD), Math.cos(0.6 * RAD), Math.sin(0.2 * RAD)]) }
  const w = turnOfLine(wall, lineOfFace(wall, entities, frame), frame)
  const l = leanOf(wall.dir, wall.scanDir)
  assert.ok(Math.abs(w.turnDeg - l.turnDeg) < 1e-9 && Math.abs(w.leanDeg - l.leanDeg) < 1e-9 && Math.abs(w.tiltDeg - 0.6) < 1e-3, JSON.stringify([w, l]))
  // No line: a face that lies in no line's sweep, one past a line's ends, a sketch on a plane of no axis, a floor.
  assert.equal(lineOfFace({ kind: 'plane', at: [-59.36, 13.3, 3.48], dir: e.dir }, entities, frame), null)
  assert.equal(lineOfFace({ kind: 'plane', at: [-30, 7.3939 + 1.52 / 3, 3.48], dir: e.dir }, entities, frame), null)
  assert.equal(turnOfLine(e, line, { ...frame, normal: unit([0, 0.3, 1]) }), null)
  assert.equal(turnOfLine({ ...e, dir: [0, 0, 1], scanDir: [0, 0.01, 1] }, line, frame), null)
  assert.equal(turnOfLine(e, null, frame), null)
})

/** An edge as reverse.body.describe lists it: a line between two points, or the arc from p through mid to q. */
const lineEdge = (p, q, faces) => ({ kind: 'line', length: Math.hypot(...sub(q, p)), mid: p.map((x, k) => (x + q[k]) / 2), ends: [p, q], faces })
const arcEdge = (p, mid, q, faces, extra = {}) => ({ kind: 'circle', mid, ends: [p, q], faces, ...extra })

test('the outline of a face from its edges: a line whole, an arc followed, a closed curve that is no circle not followed', () => {
  // A quarter of a circle of radius 2 about the origin, from +X through 45° to +Y: twelve steps, each on the circle.
  const h = Math.SQRT1_2 * 2
  const steps = outlineOf([arcEdge([2, 0, 0], [h, h, 0], [0, 2, 0], [0, 1]), lineEdge([0, 2, 0], [0, 0, 0], [0, 2]), lineEdge([0, 0, 0], [2, 0, 0], [0, 3])])
  assert.equal(steps.length, 14)
  for (const [a, b, slack] of steps.slice(0, 12)) {
    assert.ok(Math.abs(Math.hypot(...a) - 2) < 1e-9 && Math.abs(Math.hypot(...b) - 2) < 1e-9)
    // What the arc bows off each step: its sagitta, two thousandths here.
    assert.ok(slack > 0.001 && slack < 0.005, `slack ${slack}`)
  }
  assert.deepEqual(steps[12], [[0, 2, 0], [0, 0, 0], 0])
  // An arc past half a turn goes the long way, through its middle.
  const long = outlineOf([arcEdge([2, 0, 0], [-2, 0, 0], [0, -2, 0], [0, 1]), lineEdge([0, -2, 0], [2, 0, 0], [0, 2])])
  assert.equal(long.length, 37)
  assert.ok(long.some(([a]) => Math.abs(a[0]) < 1e-9 && Math.abs(a[1] - 2) < 1e-9), 'through +Y')
  // A whole circle: its end, and its middle across from it.
  const whole = outlineOf([arcEdge([3, 0, 1], [-3, 0, 1], [3, 0, 1], [0, 1], { axis: [0, 0, 1] })])
  assert.equal(whole.length, 48)
  assert.ok(whole.every(([a]) => Math.abs(Math.hypot(a[0], a[1]) - 3) < 1e-9 && a[2] === 1))
  // A curve that is no circle but as long as the arc through its three points is followed as that arc; a longer one by
  // two chords, with the bow its length allows; a closed one not at all — and then the face has no outline.
  const near = outlineOf([{ kind: 'other', length: Math.PI, mid: [h, h, 0], ends: [[2, 0, 0], [0, 2, 0]], faces: [0, 1] }, lineEdge([0, 2, 0], [0, 0, 0], [0, 2]), lineEdge([0, 0, 0], [2, 0, 0], [0, 3])])
  assert.equal(near.length, 14)
  const bowed = outlineOf([{ kind: 'other', length: 3.6, mid: [h, h, 0], ends: [[2, 0, 0], [0, 2, 0]], faces: [0, 1] }, lineEdge([0, 2, 0], [0, 0, 0], [0, 2]), lineEdge([0, 0, 0], [2, 0, 0], [0, 3])])
  assert.equal(bowed.length, 4)
  assert.ok(bowed[0][2] > 0.3 && bowed[0][2] < 0.6, `slack ${bowed[0][2]}`)
  assert.equal(outlineOf([{ kind: 'other', length: 14, mid: [-2, 0, 0], ends: [[2, 0, 0], [2, 0, 0]], faces: [0, 1] }, lineEdge([0, 2, 0], [0, 0, 0], [0, 2]), lineEdge([0, 0, 0], [2, 0, 0], [0, 3])]), null)
  assert.equal(outlineOf([lineEdge([0, 0, 0], [1, 0, 0], [0, 1])]), null)
  assert.equal(outlineOf([]), null)
})

test("a flat face is read by its own readings: those of other faces on its plane, elsewhere on the part, tilt it no more", () => {
  // The floor of a relief, 4 × 3 mm at z = 2 (the lock-side scale of 12 Dec): flat on the scan. Its plane runs on
  // through the part, and 20 mm away walls cross it whose readings slope — twice as many as its own.
  const own = planeSamples({ o: [0, 0, 2], eu: [4, 0, 0], ev: [0, 3, 0], n: [0, 0, 1] })
  const others = planeSamples({ o: [20, -5, 2], eu: [20, 0, 0], ev: [0, 13, 0], n: [0, 0, 1], ns: unit([Math.sin(0.6 * RAD), 0, Math.cos(0.6 * RAD)]), q0: [30, 0, 2], nu: 30, nv: 20 })
  const floor = face(0, 'plane', 12, [2, 1.5, 2], [0, 0, 1])
  const corners = [[0, 0, 2], [4, 0, 2], [4, 3, 2], [0, 3, 2]]
  const edgeList = corners.map((p, i) => lineEdge(p, corners[(i + 1) % 4], [0, i + 10]))
  const readings = readingsOf([...own, ...others])
  // Without its edges the face is read as every face was: by all the readings on its plane, and tilted by them.
  const whole = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [floor] }]), readings, { T: 0.1 }).elements[0]
  assert.ok(whole.verdict !== 'ok' || whole.tiltDeg > 0.3, `read ${whole.tiltDeg}° ${whole.unread ?? ''}`)
  // With them, by its own: flat.
  const e = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [floor], edgeList }]), readings, { T: 0.1 }).elements[0]
  assert.equal(e.verdict, 'ok')
  assert.equal(e.readings, own.length)
  assert.ok(e.tiltDeg < 0.01, `read ${e.tiltDeg}°`)
  // A hole in the face is no part of it: readings within the hole are left out, those round it kept.
  const plate = face(0, 'plane', 100 - Math.PI * 4, [5, 5, 0], [0, 0, 1])
  const sq = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]]
  const holed = [...sq.map((p, i) => lineEdge(p, sq[(i + 1) % 4], [0, i + 1])), arcEdge([7, 5, 0], [3, 5, 0], [7, 5, 0], [0, 5], { axis: [0, 0, 1] })]
  const all = planeSamples({ o: [0, 0, 0], eu: [10, 0, 0], ev: [0, 10, 0], n: [0, 0, 1], nu: 40, nv: 40 }).map((s) => ({ ...s, value: Math.hypot(s.p[0] - 5, s.p[1] - 5) < 1.9 ? 0.5 : 0 }))
  const p = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [plate], edgeList: holed }]), readingsOf(all), { T: 0.1 }).elements[0]
  // To its edge, and a twentieth of a millimetre past it: none of those well within the hole, which stand 0.5 mm off.
  const beyond = (r) => all.filter((s) => Math.hypot(s.p[0] - 5, s.p[1] - 5) >= r).length
  assert.ok(p.readings >= beyond(2) && p.readings <= beyond(1.9), `${p.readings} of ${beyond(2)}..${beyond(1.9)}`)
  assert.ok(p.tiltDeg < 0.001 && p.rms < 1e-6, `${p.tiltDeg}° rms ${p.rms}`)
  // Two faces in one plane: each within its own outline; one of them without its edges, and the plane is read whole.
  const second = face(1, 'plane', 12, [32, 1.5, 2], [0, 0, 1])
  const far = [[30, 0, 2], [34, 0, 2], [34, 3, 2], [30, 3, 2]]
  const both = elementsOf([{ name: 'Solid 1', faceList: [floor, second], edgeList: [...edgeList, ...far.map((q, i) => lineEdge(q, far[(i + 1) % 4], [1, i + 6]))] }])
  assert.equal(both.length, 1)
  assert.equal(both[0].outline.length, 8)
  assert.equal(elementsOf([{ name: 'Solid 1', faceList: [floor, second], edgeList }])[0].outline, null)
  assert.equal(elementsOf([{ name: 'Solid 1', faceList: [floor] }])[0].outline, null)
})

test('a round face is read by its own readings: the walls it runs into, and its cylinder further through the part, left out', () => {
  // A corner round, R 2.5 over a quarter turn and 3 mm tall, true to the scan; the walls either side of it stay
  // within 0.05 mm of its cylinder for half a millimetre, and their readings there lean 2°.
  const c = [10, 10, 0]
  const at = (deg, t) => [c[0] - 2.5 * Math.sin(deg * RAD), c[1] + 2.5 * Math.cos(deg * RAD), t]
  const own = cylinderSamples({ c, a: [0, 0, 1], R: 2.5, t0: 0, t1: 3, from: 0, to: 90, nt: 16, na: 24 })
  const lean = unit([Math.sin(2 * RAD), 0, Math.cos(2 * RAD)])
  const walls = [...cylinderSamples({ c, a: [0, 0, 1], R: 2.5, t0: 0, t1: 3, from: -11, to: -2, as: lean, nt: 16, na: 12 }), ...cylinderSamples({ c, a: [0, 0, 1], R: 2.5, t0: 0, t1: 3, from: 92, to: 101, as: lean, nt: 16, na: 12 })]
  const round = face(0, 'cylinder', (Math.PI / 2) * 2.5 * 3, at(45, 1.5).map((x, k) => (k < 2 ? c[k] + (x - c[k]) * 0.9003 : x)), [0, 0, 1], { center: c, radius: 2.5, side: 'boss' })
  const edgeList = [arcEdge(at(0, 0), at(45, 0), at(90, 0), [0, 1]), arcEdge(at(0, 3), at(45, 3), at(90, 3), [0, 2]), lineEdge(at(0, 0), at(0, 3), [0, 3]), lineEdge(at(90, 0), at(90, 3), [0, 4])]
  const readings = readingsOf([...own, ...walls])
  const whole = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [round] }]), readings, { T: 0.1 }).elements[0]
  assert.ok(whole.readings > own.length || whole.verdict === 'unread', `${whole.readings} ${whole.unread ?? ''}`)
  const e = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [round], edgeList }]), readings, { T: 0.1 }).elements[0]
  assert.equal(e.readings, own.length)
  assert.equal(e.verdict, 'ok')
  assert.ok(e.tiltDeg < 0.01, `read ${e.tiltDeg}°`)
  // A whole bore between its two rims: every reading between them its own, whichever side of the turn; those on its
  // cylinder past a rim — another bore in line with it — not.
  const b = [0, 0, 0]
  const rim = (t) => arcEdge([0, 4, t], [0, -4, t], [0, 4, t], [0, t ? 2 : 1], { axis: [0, 0, 1] })
  const bore = face(0, 'cylinder', 2 * Math.PI * 4 * 6, [0, 0, 3], [0, 0, 1], { center: b, radius: 4, side: 'bore' })
  const tilted = unit([Math.sin(0.3 * RAD), 0, Math.cos(0.3 * RAD)])
  const inside = cylinderSamples({ c: b, a: [0, 0, 1], R: 4, t0: 0, t1: 6, as: tilted, bore: true })
  const past = cylinderSamples({ c: b, a: [0, 0, 1], R: 4, t0: 8, t1: 12, as: unit([0, Math.sin(3 * RAD), Math.cos(3 * RAD)]), bore: true })
  const r = angleCheck(elementsOf([{ name: 'Solid 1', faceList: [bore], edgeList: [rim(0), rim(6), lineEdge([0, 4, 0], [0, 4, 6], [0])] }]), readingsOf([...inside, ...past]), { T: 0.1 }).elements[0]
  assert.equal(r.readings, inside.length)
  assert.ok(Math.abs(r.tiltDeg - 0.3) < 0.02, `read ${r.tiltDeg}°`)
})

/** A wall — an arc of a round along Z about c, R at its middle height, its radius gaining k per mm — against a scan's gaining ks. */
function wallSamples({ c, R, k = 0, ks, t0, t1, from, to, bore = false, nt = 16, na = 40 }) {
  const out = []
  for (let i = 0; i < nt; i++) {
    const t = t0 + ((i + 0.5) / nt) * (t1 - t0)
    for (let j = 0; j < na; j++) {
      const th = (from + ((j + 0.5) / na) * (to - from)) * RAD
      const r = R + k * t
      // The part stands outside the scan where its radius is the larger on a boss, the smaller in a bore.
      out.push({ p: [c[0] - r * Math.sin(th), c[1] + r * Math.cos(th), c[2] + t], value: (bore ? -1 : 1) * (k - ks) * t })
    }
  }
  return out
}

test('a round wall that leans: which way its scan looks, as a flat wall is said; leaned by a draft it is a cone, read as the wall it is', () => {
  // An R 100 wall over ±11.5° about +Y, 5 mm tall (tried in the engine, 12 Dec): the scan's radius shrinks going up,
  // 0.8° — on a boss the scan's face looks toward +Z, in a bore toward −Z.
  const c = [0, -98, 2.5]
  const ks = -Math.tan(0.8 * RAD)
  const at = (deg, t, r = 100) => [c[0] - r * Math.sin(deg * RAD), c[1] + r * Math.cos(deg * RAD), c[2] + t]
  const rim = (t, r = 100, faces = [0, 1]) => ({ kind: 'circle', mid: at(0, t, r), ends: [at(-11.5, t, r), at(11.5, t, r)], axis: [0, 0, 1], radius: r, faces })
  const upright = (deg, r0 = 100, r1 = 100) => ({ kind: 'line', mid: at(deg, 0, (r0 + r1) / 2), ends: [at(deg, -2.5, r0), at(deg, 2.5, r1)], faces: [0, 3] })
  const cyl = (side) => ({ name: 'Solid 1', faceList: [face(0, 'cylinder', 200.7, at(0, 0, 99.9), [0, 0, 1], { center: c, radius: 100, side })], edgeList: [rim(-2.5), rim(2.5, 100, [0, 2]), upright(-11.5), upright(11.5)] })
  const boss = angleCheck(elementsOf([cyl('boss')]), readingsOf(wallSamples({ c, R: 100, ks, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 })), { T: 0.1 }).elements[0]
  assert.equal(boss.verdict, 'off')
  assert.ok(Math.abs(boss.tiltDeg - 0.8) < 0.01, `read ${boss.tiltDeg}°`)
  assert.deepEqual([boss.lean, boss.wall], [{ axis: 'Z', deg: 0.8 }, [0, 1, 0]])
  const bore = angleCheck(elementsOf([cyl('bore')]), readingsOf(wallSamples({ c, R: 100, ks, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5, bore: true })), { T: 0.1 }).elements[0]
  assert.deepEqual([bore.lean, bore.wall], [{ axis: 'Z', deg: -0.8 }, [0, -1, 0]])
  // A wall the scan leans one way at one end and the other at the other: off, and midway between them no lean.
  const twist = wallSamples({ c, R: 100, ks: 0, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 }).map((s) => ({ ...s, value: -Math.tan(0.8 * RAD) * (s.p[0] / 20) * (s.p[2] - 2.5) }))
  const twisted = angleCheck(elementsOf([cyl('boss')]), readingsOf(twist), { T: 0.1 }).elements[0]
  assert.equal(twisted.verdict, 'off')
  assert.ok(Math.abs(twisted.lean.deg) < 0.05, `lean ${twisted.lean.deg}°`)
  // Within the limit nothing is said of its lean; a whole round has an axis's tilt, no wall's lean.
  const near = angleCheck(elementsOf([cyl('boss')]), readingsOf(wallSamples({ c, R: 100, ks: -Math.tan(0.3 * RAD), t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 })), { T: 0.1 }).elements[0]
  assert.deepEqual([near.verdict, near.lean, near.wall], ['ok', undefined, undefined])
  // Leaned 0.8° by a draft about its middle the wall is a cone, its rims 99.965 and 100.035 from the axis: an axis
  // still, with its draft, read against the scan as the wall it is — true to it now.
  const k = ks
  const cone = { name: 'Solid 1', faceList: [{ index: 0, kind: 'cone', area: 200.7, centroid: at(0, 0, 99.9), axis: [0, 0, 1], center: c, madeBy: { name: 'Draft 2' } }], edgeList: [rim(-2.5, 100 - 2.5 * k), rim(2.5, 100 + 2.5 * k, [0, 2]), upright(-11.5, 100 - 2.5 * k, 100 + 2.5 * k), upright(11.5, 100 - 2.5 * k, 100 + 2.5 * k)] }
  const [el] = elementsOf([cone])
  assert.deepEqual([el.kind, el.side, el.tall], ['axis', null, 5])
  assert.ok(Math.abs(el.slope - k) < 1e-9 && Math.abs(el.radius - 100) < 1e-6, `${el.slope} ${el.radius}`)
  const leaned = angleCheck([el], readingsOf(wallSamples({ c, R: 100, k, ks, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 })), { T: 0.1 }).elements[0]
  assert.deepEqual([leaned.verdict, leaned.draftDeg, leaned.readings], ['ok', -0.8, 640])
  assert.ok(leaned.tiltDeg < 0.01, `read ${leaned.tiltDeg}°`)
  // Against a scan that stands upright the same cone is 0.8° off: a draft the scan does not have.
  const upr = angleCheck(elementsOf([cone]), readingsOf(wallSamples({ c, R: 100, k, ks: 0, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 })), { T: 0.1 }).elements[0]
  assert.ok(upr.verdict === 'off' && Math.abs(upr.tiltDeg - 0.8) < 0.01, `read ${upr.tiltDeg}°`)
  // A bevel round a boss is a cone too, and no wall; nor is a cone with one rim, or one listed without its edges.
  const bevelK = -1
  const bevel = { ...cone, edgeList: [rim(-2.5, 100 - 2.5 * bevelK), rim(2.5, 100 + 2.5 * bevelK, [0, 2]), upright(-11.5, 100 - 2.5 * bevelK, 100 + 2.5 * bevelK), upright(11.5, 100 - 2.5 * bevelK, 100 + 2.5 * bevelK)] }
  assert.deepEqual(elementsOf([bevel]), [])
  assert.deepEqual(elementsOf([{ ...cone, edgeList: cone.edgeList.slice(1) }]), [])
  assert.deepEqual(elementsOf([{ name: 'Solid 1', faceList: cone.faceList }]), [])
})

/**
 * A wall of a scan as flat triangles: n flats round an arc of a round along Z about c, their corners on it — the top
 * corners over the bottom ones (upright quads, two triangles a flat) or, staggered, midway between them (a zig-zag,
 * every triangle its own flat, leaning). Nine numbers a triangle.
 */
function wallFacets({ c, R, t0, t1, from, to, n, staggered = false }) {
  const at = (deg, t) => [c[0] - R * Math.sin(deg * RAD), c[1] + R * Math.cos(deg * RAD), c[2] + t]
  const step = (to - from) / n
  const low = Array.from({ length: n + 1 }, (_, i) => at(from + i * step, t0))
  const high = staggered ? [at(from, t1), ...Array.from({ length: n }, (_, i) => at(from + (i + 0.5) * step, t1)), at(to, t1)] : Array.from({ length: n + 1 }, (_, i) => at(from + i * step, t1))
  const tris = []
  if (staggered) {
    for (let i = 0; i < n; i++) tris.push([low[i], low[i + 1], high[i + 1]])
    for (let i = 0; i <= n; i++) tris.push([high[i], low[i], high[i + 1]])
  } else {
    for (let i = 0; i < n; i++) tris.push([low[i], low[i + 1], high[i + 1]], [low[i], high[i + 1], high[i]])
  }
  return Float32Array.from(tris.flat(2))
}

/** Every triangle cut in four at the middles of its sides, as the app cuts a CAD export's small. */
function cutInFour(corners) {
  const out = []
  for (let i = 0; i < corners.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => Array.from(corners.subarray(i + k, i + k + 3)))
    const m = (p, q) => p.map((x, k) => (x + q[k]) / 2)
    const [ab, bc, ca] = [m(a, b), m(b, c), m(c, a)]
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  }
  return Float32Array.from(out.flat())
}

/** A scan's corners moved off the round about c by f(degrees round +Y, mm along Z) each, outward. */
function movedOff(corners, c, f) {
  const out = Float32Array.from(corners)
  for (let i = 0; i < out.length; i += 3) {
    const [dx, dy] = [out[i] - c[0], out[i + 1] - c[1]]
    const r = Math.hypot(dx, dy)
    const by = f(Math.atan2(-dx, dy) / RAD, out[i + 2] - c[2]) / r
    ;[out[i], out[i + 1]] = [out[i] + dx * by, out[i + 1] + dy * by]
  }
  return out
}

test("a round wall whose scan is flat facets coarse enough to lean it is read by the facets' corners, which lie on the round: upright where the triangles lean, leaning where it leans; corners off one round or at one end only, it is left unread; a fine mesh, upright flats cut small, a whole bore on flats are read", () => {
  // The R 100 wall over ±11.5° about +Y, 5 mm tall, its scan leaning 0.8°: off, read by the readings alone.
  const c = [0, -98, 2.5]
  const at = (deg, t, r = 100) => [c[0] - r * Math.sin(deg * RAD), c[1] + r * Math.cos(deg * RAD), c[2] + t]
  const rim = (t, faces) => ({ kind: 'circle', mid: at(0, t), ends: [at(-11.5, t), at(11.5, t)], axis: [0, 0, 1], radius: 100, faces })
  const upright = (deg) => ({ kind: 'line', mid: at(deg, 0), ends: [at(deg, -2.5), at(deg, 2.5)], faces: [0, 3] })
  // Its middle lies sin(h)/h of the radius from the axis, h half its arc: what its height is read from (tallOf).
  const body = () => [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 200.7, at(0, 0, (100 * Math.sin(11.5 * RAD)) / (11.5 * RAD)), [0, 0, 1], { center: c, radius: 100, side: 'boss' })], edgeList: [rim(-2.5, [0, 1]), rim(2.5, [0, 2]), upright(-11.5), upright(11.5)] }]
  const readings = readingsOf(wallSamples({ c, R: 100, ks: -Math.tan(0.8 * RAD), t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 }))
  const wall = { c, R: 100, t0: -2.5, t1: 2.5, from: -11.5, to: 11.5 }
  assert.equal(angleCheck(elementsOf(body()), readings, { T: 0.1 }).elements[0].verdict, 'off')
  // Its scan four flats wide, a zig-zag of nine triangles — seven 10 mm long, 0.125 mm off the round at their
  // middles, and a half one at each end: 0.114 mm by area, where ±0.5° is 0.044 mm across the wall's 5 mm. The lean
  // read is the triangles'.
  const zigzag = wallFacets({ ...wall, n: 4, staggered: true })
  const [found] = facetsUnder(elementsOf(body()), zigzag)
  assert.equal(found.facets.count, 9)
  assert.ok(Math.abs(found.facets.sagMm - 0.1141) < 1e-3 && Math.abs(found.facets.area - 200.7) < 0.1, JSON.stringify(found.facets))
  // Their eleven corners — five along the foot, six along the top — lie on the round, upright: the wall is read by
  // them and stands as the scan does, where the readings on the triangles said 0.8°.
  assert.equal(found.facets.corners.count, 11)
  assert.ok(Math.abs(found.facets.corners.lean) < 1e-6 && found.facets.corners.leftMm < 1e-4, JSON.stringify(found.facets.corners))
  const seen = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: zigzag })
  assert.deepEqual([seen.off, seen.faces.off, seen.faces.unread, seen.coarse], [0, 0, 0, undefined])
  assert.deepEqual(seen.byCorners.map((x) => [x.id, x.kind, x.diameter, x.corners, x.facets, x.verdict]), [['A1', 'axis', 200, 11, 9, 'ok']])
  assert.ok(seen.elements[0].tiltDeg < 0.01 && Math.abs(seen.elements[0].corners.readTiltDeg - 0.8) < 0.05, JSON.stringify(seen.elements[0]))
  assert.deepEqual([seen.byCorners[0].tiltDeg, seen.byCorners[0].readTiltDeg], [seen.elements[0].tiltDeg, seen.elements[0].corners.readTiltDeg])
  // Cut small, as the app cuts a CAD export's triangles before it measures: the same nine flats, the same eleven corners.
  const cut = facetsUnder(elementsOf(body()), cutInFour(cutInFour(zigzag)))[0].facets
  assert.deepEqual([cut.count, cut.corners.count], [9, 11])
  assert.ok(Math.abs(cut.sagMm - found.facets.sagMm) < 1e-4, `${cut.sagMm} against ${found.facets.sagMm}`)
  assert.deepEqual(angleCheck(elementsOf(body()), readings, { T: 0.1, scan: cutInFour(cutInFour(zigzag)) }).byCorners.map((x) => [x.corners, x.facets, x.verdict]), [[11, 9, 'ok']])
  // A scan that does lean 0.8°, its corners on the cone: read by them as leaning, the way the readings alone have it.
  const blind = angleCheck(elementsOf(body()), readings, { T: 0.1 }).elements[0]
  const cone = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: movedOff(zigzag, c, (deg, t) => -Math.tan(0.8 * RAD) * t) })
  assert.deepEqual([cone.faces.off, cone.byCorners.map((x) => [x.corners, x.verdict])], [1, [[11, 'off']]])
  assert.ok(Math.abs(cone.elements[0].tiltDeg - 0.8) < 0.01, `read ${cone.elements[0].tiltDeg}°`)
  assert.deepEqual([cone.elements[0].lean, cone.elements[0].wall], [blind.lean, blind.wall])
  // Corners that lie on no one round — the top's 0.03 mm in and out by turns: nothing to read it by, and it stands
  // unread, the facets too coarse to show its angle.
  const wavy = movedOff(zigzag, c, (deg, t) => (t > 0 ? 0.03 * (Math.round((deg + 11.5) / 5.75) % 2 ? 1 : -1) : 0))
  assert.equal(facetsUnder(elementsOf(body()), wavy)[0].facets.corners, undefined)
  const coarse = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: wavy })
  assert.deepEqual([coarse.off, coarse.faces.off, coarse.faces.unread, coarse.byCorners], [0, 0, 1, undefined])
  assert.deepEqual(coarse.coarse.map((x) => [x.id, x.diameter, x.facets, x.riseMm, x.tallMm]), [['A1', 200, 9, 0.044, 5.01]])
  assert.ok(Math.abs(coarse.coarse[0].sagMm - 0.114) < 0.01, `sag ${coarse.coarse[0].sagMm}`)
  assert.match(coarse.elements[0].unread, /^the scan under it is 9 flat facets lying 0\.1\d\d mm off its round, over half of what ±0\.5° is across its 5\.0 mm \(0\.044 mm\): too coarse to show its angle$/)
  assert.deepEqual([coarse.elements[0].verdict, coarse.elements[0].coarse.facets], ['unread', 9])
  // A scan whose wall stops short of the part's top: corners along the foot, none along the top, and unread as well.
  const short = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: wallFacets({ ...wall, t1: 1, n: 4, staggered: true }) })
  assert.deepEqual([short.faces.unread, short.byCorners, short.coarse?.length], [1, undefined, 1])
  // A fine mesh — a scanner's, a millimetre a triangle — shows the lean: read, and off, as without it.
  const fine = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: wallFacets({ ...wall, n: 40, staggered: true }) })
  assert.deepEqual([fine.faces.off, fine.coarse, fine.elements[0].coarse], [1, undefined, undefined])
  // Upright flats two triangles each are one facet a flat, however small they are cut: four, and coarse as the zig-zag.
  const quads = facetsUnder(elementsOf(body()), cutInFour(wallFacets({ ...wall, n: 4 })))[0].facets
  assert.equal(quads.count, 4)
  assert.ok(Math.abs(quads.sagMm - 0.1251) < 2e-3)
  // Too little of the wall on the scan's triangles to judge it by them — one flat of the four: read as it was.
  const part = angleCheck(elementsOf(body()), readings, { T: 0.1, scan: wallFacets({ ...wall, to: -5.75, n: 1, staggered: true }) })
  assert.deepEqual([part.faces.off, part.coarse], [1, undefined])
  // A whole bore on eight flats, 0.3 mm off its round: they lean every way round it, and its axis is read as it was.
  const b = [0, 0, 0]
  const ring = (t) => arcEdge([0, 4, t], [0, -4, t], [0, 4, t], [0, t ? 2 : 1], { axis: [0, 0, 1] })
  const bore = () => [{ name: 'Solid 1', faceList: [face(0, 'cylinder', 2 * Math.PI * 4 * 6, [0, 0, 3], [0, 0, 1], { center: b, radius: 4, side: 'bore' })], edgeList: [ring(0), ring(6), lineEdge([0, 4, 0], [0, 4, 6], [0])] }]
  const tilted = unit([Math.sin(0.3 * RAD), 0, Math.cos(0.3 * RAD)])
  const round = readingsOf(cylinderSamples({ c: b, a: [0, 0, 1], R: 4, t0: 0, t1: 6, as: tilted, bore: true }))
  const flats = wallFacets({ c: b, R: 4, t0: 0, t1: 6, from: 0, to: 360, n: 8, staggered: true })
  assert.ok(facetsUnder(elementsOf(bore()), flats)[0].facets.sagMm > 0.25)
  const whole = angleCheck(elementsOf(bore()), round, { T: 0.1, scan: flats })
  assert.deepEqual([whole.faces.unread, whole.coarse], [0, undefined])
  assert.ok(Math.abs(whole.elements[0].tiltDeg - 0.3) < 0.02, `read ${whole.elements[0].tiltDeg}°`)
  // No readings, no look at the scan: the pairs alone.
  assert.equal(angleCheck(elementsOf(body()), null, { T: 0.1, scan: zigzag }).coarse, undefined)
})

/**
 * A wall standing on y = y(x), upright (or leaning k a millimetre of z), as a CAD export cuts it: corners on the curve
 * at low along its foot (z 0) and at high along its top (z tall), triangles zig-zag between them, facing +y.
 */
function stripFacets({ y, low, high, tall = 2, k = 0 }) {
  const foot = low.map((x) => [x, y(x), 0])
  const top = high.map((x) => [x, y(x) + k * tall, tall])
  const tris = []
  let [i, j] = [0, 0]
  // Whichever edge's next corner comes first along the wall closes the next triangle.
  while (i < foot.length - 1 || j < top.length - 1) {
    if (j === top.length - 1 || (i < foot.length - 1 && foot[i + 1][0] <= top[j + 1][0])) tris.push([foot[i + 1], foot[i++], top[j]])
    else tris.push([top[j + 1], foot[i], top[j++]])
  }
  return Float32Array.from(tris.flat(2))
}

/** Where a mesh of a wall near y = 0 stands at (x, z): the y of the triangle over it. */
function wallAt(corners, x, z) {
  for (let i = 0; i < corners.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => corners.subarray(i + k, i + k + 3))
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])
    const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d
    const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])
  }
  return NaN
}

test("a flat wall whose scan is a few facets reaching across it is read by their corners, which lie on the part: upright where the triangles lean, leaning where it leans; a fine mesh, one flat, corners off one curve are read as before", () => {
  // The lock-side scale's lower wall of 12 Dec: 30 × 2 mm, drawn flat; the scan bows 0.15 mm along it, upright, with three corners at its foot and five at its top.
  const bow = (x) => 0.15 * (1 - ((x - 15) / 15) ** 2)
  const wall = face(0, 'plane', 60, [15, 0, 1], [0, 1, 0])
  const rect = [[0, 0, 0], [30, 0, 0], [30, 0, 2], [0, 0, 2]]
  const body = () => [{ name: 'Solid 1', faceList: [wall], edgeList: rect.map((p, i) => lineEdge(p, rect[(i + 1) % 4], [0, i + 1])) }]
  // The readings: the part's wall against the triangles, as the deviation has it.
  const readOn = (mesh) => {
    const out = []
    for (let i = 0; i < 120; i++) for (let j = 0; j < 16; j++) out.push({ p: [(i + 0.5) / 4, 0, (j + 0.5) / 8], value: -wallAt(mesh, (i + 0.5) / 4, (j + 0.5) / 8) })
    return readingsOf(out)
  }
  const check = (mesh, scan = mesh) => angleCheck(elementsOf(body()), readOn(mesh), { T: 0.1, ...(scan ? { scan } : {}) })
  const zigzag = stripFacets({ y: bow, low: [0, 15, 30], high: [0, 7.5, 15, 22.5, 30] })
  assert.equal(zigzag.length, 6 * 9)
  // By the readings alone the wall leans: the two triangles on the foot's long chords outweigh the four hanging from the top.
  const blind = check(zigzag, null)
  assert.equal(blind.elements[0].verdict, 'off')
  assert.ok(blind.elements[0].tiltDeg > 0.52 && blind.byCorners === undefined, `read ${blind.elements[0].tiltDeg}°`)
  // By the corners it stands upright, and both are said.
  const seen = check(zigzag)
  const e = seen.elements[0]
  assert.deepEqual([e.verdict, e.corners.count, e.corners.facets, e.corners.readTiltDeg], ['ok', 8, 6, blind.elements[0].tiltDeg])
  assert.ok(e.tiltDeg < 0.01, `read ${e.tiltDeg}°`)
  assert.deepEqual([seen.off, seen.faces.off], [0, 0])
  assert.deepEqual(seen.byCorners, [{ id: 'P1', kind: 'plane', features: ['Extrude 1'], area: 60, at: [15, 0, 1], corners: 8, facets: 6, tiltDeg: e.tiltDeg, readTiltDeg: e.corners.readTiltDeg, verdict: 'ok' }])
  // Cut small, as the app cuts a CAD export: the same six facets and eight corners.
  const cut = check(cutInFour(cutInFour(cutInFour(zigzag)))).elements[0]
  assert.deepEqual([cut.verdict, cut.corners.count, cut.corners.facets], ['ok', 8, 6])
  assert.ok(cut.tiltDeg < 0.01, `read ${cut.tiltDeg}°`)
  // The scan's wall leaning 0.8°: off by that, whichever way the triangles lean, and which way is the corners'.
  const k = Math.tan(0.8 * RAD)
  const leaning = check(stripFacets({ y: bow, low: [0, 15, 30], high: [0, 7.5, 15, 22.5, 30], k })).elements[0]
  assert.equal(leaning.verdict, 'off')
  assert.ok(Math.abs(leaning.tiltDeg - 0.8) < 0.005, `read ${leaning.tiltDeg}°`)
  assert.ok(Math.hypot(...sub(leaning.scanDir, unit([0, 1, -k]))) < 1e-4, `${leaning.scanDir}`)
  assert.deepEqual([leaning.lean.axis, leaning.strip], ['Z', undefined])
  // A scanner's mesh of the same wall, corners all over it: read by its readings, as it was.
  const noise = scatter(11, 0.003)
  const grid = Array.from({ length: 121 }, (_, i) => Array.from({ length: 9 }, (_, j) => [i / 4, bow(i / 4) + noise(), j / 4]))
  const fine = []
  for (let i = 0; i < 120; i++) for (let j = 0; j < 8; j++) fine.push(grid[i + 1][j], grid[i][j], grid[i + 1][j + 1], grid[i][j], grid[i][j + 1], grid[i + 1][j + 1])
  const mesh = check(Float32Array.from(fine.flat()))
  assert.equal(mesh.byCorners, undefined)
  assert.ok(mesh.elements[0].tiltDeg < 0.05 && mesh.elements[0].corners === undefined, `read ${mesh.elements[0].tiltDeg}°`)
  // The same wall ruled fine with no noise — 120 strips, each flat from foot to top, none of them a fiftieth of the wall: not a few facets, read as before.
  const ruled = check(stripFacets({ y: bow, low: Array.from({ length: 121 }, (_, i) => i / 4), high: Array.from({ length: 121 }, (_, i) => i / 4) }))
  assert.equal(ruled.byCorners, undefined)
  assert.ok(ruled.elements[0].tiltDeg < 0.01, `read ${ruled.elements[0].tiltDeg}°`)
  // One flat — two triangles in one plane, leaning 0.3°: nothing for the corners to add.
  const one = check(stripFacets({ y: () => 0, low: [0, 30], high: [0, 30], k: Math.tan(0.3 * RAD) }))
  assert.equal(one.byCorners, undefined)
  assert.ok(Math.abs(one.elements[0].tiltDeg - 0.3) < 0.005, `read ${one.elements[0].tiltDeg}°`)
  // A top corner 0.05 mm off the curve the others lie on — no such wall: read as before.
  const bent = stripFacets({ y: (x) => bow(x) + (x === 7.5 ? 0.05 : 0), low: [0, 15, 30], high: [0, 7.5, 15, 22.5, 30] })
  bent.forEach((_, i) => {
    if (i % 3 === 0 && bent[i] === 7.5 && bent[i + 2] === 0) bent[i + 1] = bow(7.5)
  })
  const off = check(bent)
  assert.deepEqual([off.byCorners, off.elements[0].tiltDeg], [undefined, check(bent, null).elements[0].tiltDeg])
  // A corner at the wall's half height too, on the curve — the second triangle cut in three about it: the facets no
  // longer each reach across, and the corners still lie on the part. Read by them (the lock-side scale's rear deck
  // walls of 12 Dec had one such corner each, were read by their triangles, and the model leaned them to those).
  const withMid = (dy) => {
    const [f1, f0, t1] = [0, 3, 6].map((k) => [...zigzag.subarray(9 + k, 12 + k)])
    const m = [8, bow(8) + dy, 1]
    return Float32Array.from([...zigzag.subarray(0, 9), ...f1, ...f0, ...m, ...m, ...f0, ...t1, ...f1, ...m, ...t1, ...zigzag.subarray(18)])
  }
  const mid = check(withMid(0))
  assert.deepEqual([mid.elements[0].verdict, mid.elements[0].corners.count, mid.elements[0].corners.facets], ['ok', 9, 8])
  assert.ok(mid.elements[0].tiltDeg < 0.01 && mid.elements[0].corners.readTiltDeg > 0.4, JSON.stringify(mid.elements[0]))
  // That corner 0.05 mm off the curve: the wall is bent across, no flat for corners to say — read as before.
  const dent = check(withMid(0.05))
  assert.deepEqual([dent.byCorners, dent.elements[0].tiltDeg], [undefined, check(withMid(0.05), null).elements[0].tiltDeg])
  // Four corners — a quad of two triangles with a twist: too few to say.
  const quad = stripFacets({ y: (x) => (x ? 0.02 : 0), low: [0, 30], high: [0, 30] })
  quad.forEach((_, i) => {
    if (i % 3 === 0 && quad[i] === 30 && quad[i + 2] === 0) quad[i + 1] = 0
  })
  assert.equal(check(quad).byCorners, undefined)
  // No readings, no look at the scan.
  assert.equal(angleCheck(elementsOf(body()), null, { T: 0.1, scan: zigzag }).byCorners, undefined)
})

test('a flat face read 5° or more off is marked as another surface of the scan, with how much of it has scan near and how far off it stands; a lean is not', () => {
  // The lock-side scale of 12 Dec: an upright strip 18.5 mm long where the scan has its 45° bevel, which meets the
  // strip's top edge and runs out from it downward. Scan was found within reach of a quarter of the strip — along its
  // foot, 0.95 mm inside the scan, and along its top, on it — and the plane through the two bands is the bevel's: a
  // clean angle, and no lean of the face.
  const wall = { id: 'P19', kind: 'plane', dir: [0, -1, 0], point: [25.4, -12.27, 2], at: [25.4, -12.27, 2], area: 20, faces: [{ body: 'B', index: 30 }], features: ['Scale blank'] }
  const grid = planeSamples({ o: [16.15, -12.27, 1.42], eu: [18.5, 0, 0], ev: [0, 0, 1.08], n: [0, -1, 0], nu: 40, nv: 16, noise: 0.002 })
  const bands = grid.map((s) => ({ ...s, value: s.p[2] < 1.58 || s.p[2] > 2.37 ? s.value + (s.p[2] - 2.5) * Math.tan(42 * RAD) : NaN }))
  const read = (samples) => angleCheck([{ ...wall }], readingsOf(samples)).elements[0]
  const e = read(bands)
  assert.equal(e.verdict, 'off', e.unread)
  assert.ok(Math.abs(e.tiltDeg - 42) < 0.3 && e.rms < 0.01, `${e.tiltDeg}°, rms ${e.rms}`)
  assert.deepEqual([e.other.underShare, e.other.reachMm, e.other.outsideMm], [0.25, 1, 0])
  assert.ok(e.other.insideMm > 0.9 && e.other.insideMm < 1, `${e.other.insideMm}`)
  assert.equal(otherWords({ ...e.other, insideMm: 0.95 }), 'scan within 1 mm of 25 % of it, the face up to 0.95 mm inside the scan there')
  // Its lean is still given, for what reads the direction; the words are the consumers' to choose.
  assert.equal(e.lean.axis, 'Z')
  // A wall that leans, scan under all of it: marked from 5° on only — with the scan on both sides of it — and never within the limit.
  const leans = (deg) => read(planeSamples({ o: [16.15, -12.27, 1.42], eu: [18.5, 0, 0], ev: [0, 0, 1.08], n: [0, -1, 0], nu: 40, nv: 16, noise: 0.002, ns: unit([0, -Math.cos(deg * RAD), Math.sin(deg * RAD)]), q0: [25.4, -12.27, 2] }))
  for (const deg of [0.3, 1.2, 4.8]) assert.equal(leans(deg).other, undefined, `${deg}°`)
  const six = leans(6)
  assert.ok(Math.abs(six.tiltDeg - 6) < 0.15 && six.other.underShare === 1 && six.other.insideMm > 0.04 && six.other.outsideMm > 0.04, JSON.stringify(six.other))
  assert.match(otherWords(six.other), /^scan within 1 mm of 100 % of it, the face from 0\.0\d mm inside the scan to 0\.0\d mm outside it there$/)
  assert.equal(OTHER_SURFACE_DEG, 5)
})
