// SPDX-License-Identifier: AGPL-3.0-only
// Whether a value's own ± can be believed (CAPTURE.md Y94): made-up scans of features whose true size is known, spoilt
// as a scan is — scatter, neighbours that err together, the scanner's smooth error and its scale — and how often
// the stated ± covers the truth. It should be 95 times in 100. Seeded, so each run is the same; TRIALS in the
// environment for a longer one.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { across, fitElement, readSize, sizeOf } from '../src/featurefit.js'
import { measureItems, pickedFaces, readFaces } from '../src/measured.js'
import { writeStepFaces } from '../src/stepfaces.js'
import { madeUpCheck, plateScan, plateStep, seeded, writeScan } from './madeupcheck.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)
const TRIALS = Number(process.env.TRIALS) || 60
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i])

/** What a made-up scanner does to a point: its scatter, its smooth error (waves about L long, rms its size) and scale. */
function scanner({ rnd, gauss }, size) {
  const way = () => {
    const v = [gauss(), gauss(), gauss()]
    const l = Math.hypot(...v)
    return v.map((x) => x / l)
  }
  const wave = (L, rms) => {
    const waves = Array.from({ length: 10 }, () => ({ k: way().map((v) => (2 * Math.PI * v) / (L * (0.7 + 0.6 * rnd()))), f: 2 * Math.PI * rnd() }))
    return (p) => waves.reduce((s, w) => s + rms * Math.sqrt(0.2) * Math.cos(w.k[0] * p[0] + w.k[1] * p[1] + w.k[2] * p[2] + w.f), 0)
  }
  const sigma = 0.004 + 0.03 * rnd()
  const together = rnd() < 0.6 ? wave(0.8 + 5 * rnd(), sigma * (0.3 + rnd())) : () => 0
  // One in five scans by a scanner with no smooth error, and none said.
  const rmsMm = rnd() < 0.8 ? 0.005 + 0.03 * rnd() : 0
  const uPct = rmsMm ? 0.01 + 0.05 * rnd() : 0
  const L = size * (0.3 + 3 * rnd())
  // Carrying the surface along whole, or pushing it along its normal.
  const carried = rnd() < 0.5
  const e = Array.from({ length: carried ? 3 : 1 }, () => wave(L, rmsMm))
  const times = 1 + (gauss() * uPct) / 200
  const off = (p, n) => together(p) + sigma * gauss() + (carried ? e[0](p) * n[0] + e[1](p) * n[1] + e[2](p) * n[2] : e[0](p))
  return { off, times, check: rmsMm ? { rmsMm, uPct } : null, spoil: (p, n) => add(p, n, off(p, n)).map((v) => v * times), way }
}

const tallies = () => {
  const all = {}
  const count = (name, truth, r) => {
    assert.ok(r, `${name}: not read`)
    const g = (all[name] ??= { n: 0, in: 0, parts: [] })
    g.n++
    const part = Math.abs(r.value - truth) / r.u
    if (part <= 1) g.in++
    g.parts.push(part)
  }
  const covers = (gs = Object.values(all)) => (100 * gs.reduce((s, g) => s + g.in, 0)) / gs.reduce((s, g) => s + g.n, 0)
  return { all, count, covers }
}

test(`the stated ± of a size covers the truth 95 times in 100, on ${TRIALS} made-up scans of each`, (t) => {
  const s = seeded(1224)
  const { rnd, gauss } = s
  const own = tallies()
  const bare = tallies()
  for (let k = 0; k < TRIALS; k++) {
    const S = 20 + 130 * rnd()
    const scan = scanner(s, S)
    const { spoil, way, check } = scan
    const put = (name, truth, size, fa, fb = null) => {
      const read = (c) => fa && (fb || size.kind === 'diameter') && readSize(size, fa, fb, { check: c })
      own.count(name, truth, read(check))
      if (check) bare.count(name, truth, read(null))
    }
    /** A flat face of which the scanner saw between a third and all. */
    const flat = (n, at, a, b, off = 0) => {
      const [u, v] = across(n)
      const out = []
      const seen = 0.3 + 0.7 * rnd()
      for (let x = -a / 2; x < -a / 2 + a * seen; x += 0.4) for (let y = -b / 2; y < b / 2; y += 0.4) out.push(...spoil(add(add(add(at, u, x), v, y), n, off), n))
      return Float64Array.from(out)
    }
    /** A round one, over an arc. */
    const round = (axis, at, R, h, side, arc, gap) => {
      const [u, v] = across(axis)
      const out = []
      const from = 2 * Math.PI * rnd()
      for (let f = from; f < from + arc; f += gap / R)
        for (let z = -h / 2; z < h / 2; z += gap) {
          const n = add(u.map((q) => q * Math.cos(f)), v, Math.sin(f))
          out.push(...spoil(add(add(at, n, R), axis, z), side === 'bore' ? n.map((q) => -q) : n))
        }
      return Float64Array.from(out)
    }
    const R = 2 + 10 * rnd()
    const h = 2 + 15 * rnd()
    const side = rnd() < 0.5 ? 'bore' : 'boss'
    const at = way().map((v) => (v * S) / 2)
    const axis = way()
    for (const [name, arc] of [['a diameter seen all round', 2 * Math.PI], ['over half', Math.PI], ['over a quarter', Math.PI / 2], ['over a tenth', Math.PI / 5]]) {
      // The drawing is not where the part is, nor quite its size.
      const drawn = { kind: 'cylinder', axis, at: add(at, way(), 0.05), radius: R + 0.05 * gauss(), side }
      put(name, 2 * R, sizeOf(drawn), fitElement(drawn, round(axis, at, R, h, side, arc, 0.35 + 0.3 * rnd())))
    }
    const n = way()
    const wide = 3 + S * rnd()
    const a = 5 + 15 * rnd()
    const b = 5 + 15 * rnd()
    const off = 0.05 * gauss()
    const A = { kind: 'plane', n, at: [0, 0, 0] }
    const far = n.map((v) => -v * wide)
    const B = { kind: 'plane', n: n.map((v) => -v), at: far }
    const C = { kind: 'plane', n, at: add(far, across(n)[0], 15) }
    const fa = fitElement(A, flat(n, A.at, a, b, off))
    put('a thickness', wide + off, sizeOf(A, B), fa, fitElement(B, flat(B.n, far, a, b)))
    put('a step', wide + off, sizeOf(A, C), fa, fitElement(C, flat(n, C.at, a, b)))
    const D = 10 + S * rnd()
    const arc = 1.5 + 4.7 * rnd()
    const holes = [at, add(at, across(axis)[0], D)].map((c) => ({ kind: 'cylinder', axis, at: c, radius: R, side }))
    put('hole to hole', D, sizeOf(...holes), ...holes.map((x) => fitElement(x, round(axis, x.at, R, h, side, arc, 0.45))))
    const lean = 0.4 + 1.5 * rnd()
    const E = { kind: 'plane', n: add(n.map((v) => v * Math.cos(lean)), across(n)[0], Math.sin(lean)), at: add([0, 0, 0], across(n)[1], 10) }
    put('an angle', 180 - (lean * 180) / Math.PI, sizeOf(A, E), fa, fitElement(E, flat(E.n, E.at, a, b)))
  }
  for (const [name, g] of Object.entries(own.all)) {
    const p95 = g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)]
    t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}; 95 in 100 lie within ${p95.toFixed(2)} of the ±`)
    assert.ok(g.in >= 0.9 * g.n, `${name}: ${g.in} of ${g.n}`)
    // Not made safe by being made useless.
    assert.ok(p95 > 0.35, `${name}: the ± is far wider than the errors (${p95.toFixed(2)})`)
  }
  t.diagnostic(`all: ${own.covers().toFixed(1)} %; the scanner's error left out, where there is one: ${bare.covers().toFixed(1)} %`)
  assert.ok(own.covers() >= 95, `all: ${own.covers().toFixed(1)} %`)
  assert.ok(bare.covers() < own.covers(), 'what the scatter alone gives is less')
})

test('the same through the files of a check: points, a face’s mean and sizes of a scanned plate', async (t) => {
  const s = seeded(94)
  const dir = tempDir('s2c-coverage-')
  await madeUpCheck(dir, { step: await plateStep(), scan: [{ p: [0, 0, 0], n: [0, 0, 1] }] })
  await writeStepFaces({ step: path.join(dir, 'input', 'plate.step'), file: path.join(dir, 'faces.bin') })
  const { faces } = readFaces(path.join(dir, 'faces.bin'))
  const at = (f) => faces.findIndex(f)
  const picked = (as, ...which) => pickedFaces({ dir, which, as })
  const top = at((f) => f.way[2] > 0.9)
  const items = {
    points: [[5, 5, 10], [35, 25, 10], [20, 15, 0], [40, 15, 5], [20, 0, 5], [7, 15, 5]].map((p, i) => ({ id: `p${i}`, name: `P${i}`, at: p, normal: null, tolMm: null, from: 'typed' })),
    faces: [{ id: 'f', name: 'Top', tolMm: null, ...picked('faces', top) }],
    sizes: [
      { id: 'a', name: 'Thickness', ...picked('size', top, at((f) => f.way[2] < -0.9)), lower: 9.9, upper: 10.1 },
      { id: 'b', name: 'Bore', ...picked('size', at((f) => f.radius === 5)), lower: 9.9, upper: 10.1 },
      { id: 'c', name: 'Hole to hole', ...picked('size', at((f) => f.radius === 5), at((f) => f.radius === 3)), lower: 17.9, upper: 18.1 },
    ],
  }
  const { all, count, covers } = tallies()
  const runs = Math.max(8, Math.round(TRIALS / 5))
  for (let k = 0; k < runs; k++) {
    const { off, check } = scanner(s, 40)
    const scan = plateScan({ step: 0.7, spoil: off })
    // How far each stands from the part, as the engine reads it: the plate as drawn is the truth here.
    writeScan(dir, scan, ({ p, n }) => (n[2] ? (n[2] > 0 ? p[2] - 10 : -p[2]) : plainOff(p, n)))
    const r = measureItems({ dir, items, T: 0.1, calibration: check && { name: 'made up', ...check } })
    for (const x of r.points.list) count('a point', 0, x.u == null ? null : { value: x.deviationMm, u: x.u })
    for (const x of r.faces.list) count('a face’s mean', 0, { value: x.meanMm, u: x.u })
    for (const x of r.sizes.list) count(x.name, x.nominal, x)
  }
  for (const [name, g] of Object.entries(all)) t.diagnostic(`${name}: ${g.in} of ${g.n}`)
  // Each kind by itself: the points, the hardest to say, are not made good by the others.
  assert.ok(covers([all['a point']]) >= 95, `points: ${covers([all['a point']]).toFixed(1)} %`)
  const others = Object.entries(all).filter(([name]) => name !== 'a point').map(([, g]) => g)
  assert.ok(covers(others) >= 95, `faces and sizes: ${covers(others).toFixed(1)} %`)
})

/** How far a point of the plate's sides or holes stands off it, outward +. */
function plainOff(p, n) {
  for (const [cx, cy, r] of [[12, 15, 5], [30, 15, 3]]) {
    const d = Math.hypot(p[0] - cx, p[1] - cy)
    if (Math.abs(d - r) < 0.5) return r - d
  }
  return Math.abs(n[0]) > 0.9 ? (n[0] > 0 ? p[0] - 40 : -p[0]) : n[1] > 0 ? p[1] - 30 : -p[1]
}
