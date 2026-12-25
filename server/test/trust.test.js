// SPDX-License-Identifier: AGPL-3.0-only
// The ± of the engine's elements and of the dimensions made of them (trust.js, CAPTURE.md Y94), from what the engine
// says each fit rests on. Held to the truth on made-up scans, spoilt as a scan is: it should cover it 95 times in 100.
// Seeded; TRIALS in the environment for a longer run.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { across } from '../src/featurefit.js'
import { TOLD, limitTold, noEvidence, restsOn, trustOfDimension, trustOfElement } from '../src/trust.js'
import { scanner, seeded, tallies } from './madeupcheck.js'
import { dimension, fitted } from './madeupevidence.js'

const TRIALS = Number(process.env.TRIALS) || 40
const add = (a, b, k = 1) => a.map((v, i) => v + k * b[i])

/** Surfaces as a scanner sees them: points a gap apart, on a part of the feature. */
const surfaces = (s, spoil) => ({
  flat(n, at, a, b, seen = 0.3 + 0.7 * s.rnd()) {
    const [u, v] = across(n)
    const out = []
    for (let x = -a / 2; x < -a / 2 + a * seen; x += 0.45) for (let y = -b / 2; y < b / 2; y += 0.45) out.push(spoil(add(add(at, u, x), v, y), n))
    return out
  },
  round(axis, at, R, h, side, arc, gap = 0.45) {
    const [u, v] = across(axis)
    const out = []
    const from = 2 * Math.PI * s.rnd()
    for (let f = from; f < from + arc; f += gap / R)
      for (let z = -h / 2; z < h / 2; z += gap) {
        const n = add(u.map((q) => q * Math.cos(f)), v, Math.sin(f))
        out.push(spoil(add(add(at, n, R), axis, z), side === 'inside' ? n.map((q) => -q) : n))
      }
    return out
  },
  ball(at, R, from) {
    const out = []
    const count = Math.round((4 * Math.PI * R * R) / 0.3)
    for (let i = 0; i < count; i++) {
      const z = 1 - (2 * (i + 0.5)) / count
      if (z < from) continue
      const f = i * 2.399963
      const r = Math.sqrt(1 - z * z)
      const n = [r * Math.cos(f), r * Math.sin(f), z]
      out.push(spoil(add(at, n, R), n))
    }
    return out
  },
})

test(`the ± of the engine's elements and dimensions covers the truth 95 times in 100, on ${TRIALS} made-up scans of each`, (t) => {
  const s = seeded(9400)
  const { rnd, gauss } = s
  const own = tallies()
  const bare = tallies()
  const none = {}
  for (let k = 0; k < TRIALS; k++) {
    const S = 20 + 100 * rnd()
    const { spoil: spoils, way, check } = scanner(s, S)
    const { flat, round, ball } = surfaces(s, (p, n) => spoils(p, n))
    const put = (name, type, truth, ...of) => {
      if (of.some((x) => !x)) return void (none[name] = (none[name] ?? 0) + 1)
      const d = dimension(type, ...of.map((x) => x.el))
      const els = of.map((x) => x.el)
      const rests = new Map(of.map((x) => [x.el.id, restsOn(x.ev)]))
      const r = trustOfDimension(d, els, rests, check)
      if (r.why) return void (none[name] = (none[name] ?? 0) + 1)
      own.count(name, truth, { value: d.value, u: r.u })
      if (check) bare.count(name, truth, { value: d.value, u: trustOfDimension(d, els, rests, null).u })
    }
    const R = 2 + 8 * rnd()
    const h = 2 + 10 * rnd()
    const side = rnd() < 0.5 ? 'inside' : 'outside'
    const at = way().map((v) => (v * S) / 2)
    const axis = way()
    const near = (c) => ({ kind: 'cylinder', at: add(c, way(), 0.03), dir: axis, radius: R + 0.03 * gauss(), side })
    for (const [name, arc] of [['a diameter seen all round', 2 * Math.PI], ['over half', Math.PI], ['over a quarter', Math.PI / 2]]) put(name, 'size-diameter', 2 * R, fitted(round(axis, at, R, h, side, arc), near(at)))
    const b = way().map((v) => (v * S) / 3)
    const one = fitted(ball(b, R, -1 + 1.6 * rnd()), { kind: 'sphere', at: b, radius: R })
    put('a ball’s diameter', 'size-diameter', 2 * R, one)
    const n = way()
    const [e1, e2] = across(n)
    const wide = 3 + S * rnd()
    const plane = (at, dir, a = 5 + 12 * rnd(), c = 5 + 12 * rnd()) => fitted(flat(dir, at, a, c), { kind: 'plane', at, dir })
    const A = plane([0, 0, 0], n)
    put('two faces', 'dist-plane-plane', wide, A, plane(add([0, 0, 0], n, -wide), n.map((v) => -v)))
    put('a ball over a face', 'dist-point-plane', dotted(b, n), one, A)
    // Two bores along the plane's own way across, square to it, and one along it.
    const D = 6 + S * rnd()
    const bore = (at, dir, arc = 1.8 + 4.4 * rnd()) => fitted(round(dir, at, R, h, side, arc), { kind: 'cylinder', at, dir, radius: R, side })
    const c1 = add([0, 0, 0], e1, 12)
    const first = bore(c1, n)
    const second = bore(add(c1, e2, D), n)
    put('hole to hole', 'dist-axis-axis', D, first, second)
    put('one hole to itself', 'dist-axis-axis', 0, first, bore(c1, n))
    put('a hole square to a face', 'angle-axis-plane', 90, first, A)
    put('two holes side by side', 'angle-axis-axis', 0, first, second)
    put('a hole over a face', 'dist-axis-plane', D, bore(add([0, 0, 0], n, D), e1), A)
    const lean = 0.4 + 1.5 * rnd()
    put('an angle', 'angle-plane-plane', (lean * 180) / Math.PI, A, plane(add([0, 0, 0], e2, 10), add(n.map((v) => v * Math.cos(lean)), e1, Math.sin(lean))))
  }
  for (const [name, g] of Object.entries(own.all)) {
    const p95 = g.parts.sort((x, y) => x - y)[Math.floor(0.95 * g.n)]
    t.diagnostic(`${name}: ${((100 * g.in) / g.n).toFixed(1)} % of ${g.n}${none[name] ? `, none said of ${none[name]}` : ''}; 95 in 100 lie within ${p95.toFixed(2)} of the ±`)
    assert.ok(g.in >= 0.9 * g.n, `${name}: ${g.in} of ${g.n}`)
    assert.ok(p95 > 0.3, `${name}: the ± is far wider than the errors (${p95.toFixed(2)})`)
    assert.ok((none[name] ?? 0) < 0.1 * TRIALS, `${name}: said of nearly all`)
  }
  t.diagnostic(`all: ${own.covers().toFixed(1)} %; the scanner's error left out, where there is one: ${bare.covers().toFixed(1)} %`)
  assert.ok(own.covers() >= 95, `all: ${own.covers().toFixed(1)} %`)
  assert.ok(bare.covers() < own.covers())
})
const dotted = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)

test('a ± is said only where the evidence carries one, with why not', () => {
  const s = seeded(7)
  const { flat, round } = surfaces(s, (p, n) => add(p, n, 0.01 * s.gauss()))
  const A = fitted(flat([0, 0, 1], [0, 0, 8], 20, 20, 1), { kind: 'plane', at: [0, 0, 8], dir: [0, 0, 1] })
  const B = fitted(flat([0, 0, -1], [0, 0, 0], 20, 20, 1), { kind: 'plane', at: [0, 0, 0], dir: [0, 0, -1] })
  const C = fitted(round([0, 0, 1], [3, 4, 4], 5, 6, 'inside', 6.2), { kind: 'cylinder', at: [3, 4, 4], dir: [0, 0, 1], radius: 5, side: 'inside' })
  const rests = new Map([A, B, C].map((x) => [x.el.id, restsOn(x.ev)]))
  const els = [A, B, C].map((x) => x.el)
  const wide = dimension('dist-plane-plane', A.el, B.el)
  const u = trustOfDimension(wide, els, rests).u
  assert.ok(u > 0.0003 && u < 0.005, `${u}`)
  assert.equal(trustOfDimension({ ...wide, type: 'form-flatness' }, els, rests).why, 'kind')
  assert.equal(trustOfDimension({ ...wide, value: wide.value + 0.05 }, els, rests).why, 'apart', 'the engine reads it another way than here')
  assert.equal(trustOfDimension(wide, els, new Map([[A.el.id, rests.get(A.el.id)]])).why, 'few')
  // Typed in; cut close; laid square; a diameter held.
  const typed = { ...B.el, source: { type: 'constructed', method: 'plane-coords', refs: [], params: [] } }
  assert.equal(trustOfDimension(wide, [A.el, typed, C.el], rests).why, 'numbers')
  assert.equal(noEvidence({ ...A.el, source: { ...A.el.source, sigmaCutoff: 2 } }), 'cut')
  assert.equal(noEvidence({ ...A.el, orient: { to: 'XY' } }), 'turned')
  assert.equal(noEvidence({ ...A.el, source: { ...A.el.source, sigmaCutoff: 0 } }), null, 'all its points: nothing was left out')
  const held = { ...C.ev, parameters: C.ev.parameters.slice(1), covariance: C.ev.covariance, points: { ...C.ev.points, rows: C.ev.points.rows.filter((_, i) => i % 5) } }
  const size = dimension('size-diameter', C.el)
  assert.equal(trustOfDimension(size, els, new Map([[C.el.id, restsOn(held)]])).why, 'held')
  assert.equal(restsOn({ ...C.ev, covariance: null }), null)
  assert.equal(restsOn({ ...C.ev, points: undefined }), null)
  assert.ok(TOLD.has('size-diameter') && !TOLD.has('runout-total'))
})

test('what is made of fitted elements and follows them has their ±: an axis, a middle, the mean of two faces', () => {
  const s = seeded(8)
  const { flat, round } = surfaces(s, (p, n) => add(p, n, 0.01 * s.gauss()))
  const make = (id, kind, method, refs, fit) => ({ id, name: `${kind} ${id}`, kind, fit: { kind, ...fit }, source: { type: 'constructed', method, refs, params: [] } })
  const A = fitted(flat([0, 0, 1], [0, 0, 8], 20, 20, 1), { kind: 'plane', at: [0, 0, 8], dir: [0, 0, 1] })
  const B = fitted(flat([0, 0, -1], [0, 0, 0], 20, 20, 1), { kind: 'plane', at: [0, 0, 0], dir: [0, 0, -1] })
  const C = fitted(round([1, 0, 0], [0, 2, 20], 5, 12, 'outside', 6.2), { kind: 'cylinder', at: [0, 2, 20], dir: [1, 0, 0], radius: 5 })
  const [a, b, c] = [A, B, C].map((x) => x.el)
  const rests = new Map([A, B, C].map((x) => [x.el.id, restsOn(x.ev)]))
  const axis = make(101, 'line', 'line-axis', [c.id], { center: c.fit.center, dir: c.fit.axis })
  const mid = make(102, 'plane', 'plane-midplane', [a.id, b.id], { center: a.fit.center.map((v, i) => (v + b.fit.center[i]) / 2), normal: a.fit.normal })
  const above = make(103, 'plane', 'plane-offset', [a.id], { center: add(a.fit.center, a.fit.normal, 3), normal: a.fit.normal })
  const els = [a, b, c, axis, mid, above]
  const uOf = (type, ...of) => {
    const of1 = of.map((e) => ({ ...e, fit: { ...e.fit, axis: e.fit.axis ?? e.fit.dir } }))
    const r = trustOfDimension(dimension(type, ...of1), els, rests)
    assert.ok(r.u > 0, JSON.stringify(r))
    return r.u
  }
  const near = (x, y, what) => assert.ok(Math.abs(x - y) <= 0.02 * y, `${what}: ${x}, ${y}`)
  near(uOf('dist-axis-plane', axis, a), uOf('dist-axis-plane', c, a), 'the axis as the cylinder')
  near(uOf('dist-axis-plane', c, above), uOf('dist-axis-plane', c, a), 'a plane over it as the plane')
  // Halfway between two is told better than either; a face and its own middle share what they rest on.
  assert.ok(uOf('dist-axis-plane', c, mid) < uOf('dist-axis-plane', c, a))
  near(uOf('dist-plane-plane', a, mid), uOf('dist-plane-plane', a, b) / 2, 'half the thickness')
  assert.equal(trustOfDimension(dimension('dist-axis-plane', c, a), [{ ...a, source: { type: 'constructed', method: 'plane-angle', refs: [b.id], params: [1] } }, b, c], rests).why, 'numbers', 'made a way not followed')
})

test('an element’s own numbers, and a limit its ± reaches over', () => {
  const s = seeded(9)
  const { round, flat } = surfaces(s, (p, n) => add(p, n, 0.02 * s.gauss()))
  const all = fitted(round([0, 0, 1], [0, 0, 0], 5, 8, 'inside', 6.2), { kind: 'cylinder', at: [0, 0, 0], dir: [0, 0, 1], radius: 5, side: 'inside' })
  const part = fitted(round([0, 0, 1], [0, 0, 0], 5, 8, 'inside', 1), { kind: 'cylinder', at: [0, 0, 0], dir: [0, 0, 1], radius: 5, side: 'inside' })
  const [w, p] = [all, part].map((x) => trustOfElement(x.el, restsOn(x.ev)))
  assert.ok(Math.abs(w.sizes.diameter.value - 10) < 0.01 && w.used === all.ev.used)
  assert.ok(p.sizes.diameter.u > 5 * w.sizes.diameter.u, 'seen over a sixth, known far worse')
  assert.ok(w.place > 0 && w.lean > 0)
  const face = fitted(flat([0, 0, 1], [0, 0, 0], 10, 10, 1), { kind: 'plane', at: [0, 0, 0], dir: [0, 0, 1] })
  const f = trustOfElement(face.el, restsOn(face.ev), { rmsMm: 0.02, uPct: 0.03 })
  assert.deepEqual(f.sizes, {})
  assert.ok(f.place > 0.02, 'the scanner’s error does not shrink with the points')
  const d = (value, limit) => ({ value, limit })
  const band = { kind: 'band', nominal: 10, plus: 0.05, minus: 0.05 }
  assert.deepEqual([10, 10.045, 10.055, 10.07].map((v) => limitTold(d(v, band), { u: 0.01 })), ['in', 'untold', 'untold', 'out'])
  assert.deepEqual([0.02, 0.1, 0.2].map((v) => limitTold(d(v, { kind: 'max', max: 0.1 }), { u: 0.01 })), ['in', 'untold', 'out'])
  assert.equal(limitTold(d(10, band), { why: 'few' }), null)
})
