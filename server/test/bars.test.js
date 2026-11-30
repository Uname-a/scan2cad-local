// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Bent round bars read off the scan (bars.js, AUDIT Q5): seeds from the round
// runs, the centreline walked from the cut through the bar's plane, the bend
// radius the straights take.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { barCentreline, barPlanes, barSeeds, bendRadiusFor, isRoundAt, regionsOfBar, straightOf, toSheet, toWorld, tracedBars, tubeOf } from '../src/bars.js'

const line = (id, a, b) => ({ id, kind: 'line', a, b })
// The M12 charger adapter's hook, the scan cut through its plane (y = −7.28;
// u along Z, v along X): the plate's top, the upright's outer side, a 45°
// chamfer, the top, the end, the underside, the upright's inner side running
// down the plate's edge — as the engine fitted it.
const HOOK = [
  line(1, [10.25, 36.03], [10.25, 39.21]),
  line(2, [10.25, 39.21], [13, 39.19]),
  line(3, [13, 39.19], [15.57, 41.76]),
  line(4, [15.57, 41.76], [15.55, 47.61]),
  line(5, [15.55, 47.61], [11.59, 47.61]),
  line(6, [11.59, 47.61], [11.59, 43.18]),
  line(7, [11.59, 43.18], [8.03, 43.2]),
]
const near = (p, q, tol = 0.05) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol

test('a hook’s centreline: up the upright, round the chamfered bend, out to its free end', () => {
  // Seeded on the top straight the trace followed: along X at Z 13.58.
  const c = barCentreline(HOOK, { p: [13.58, 45], d: [0, 1] }, 2)
  assert.ok(c)
  assert.equal(c.points.length, 4)
  const [root, bend1, bend2, end] = c.points
  // The upright's middle, X 41.2, from 1 mm inside the plate (its sides meet the part at Z 10.25).
  assert.ok(near(root, [9.25, 41.2]), `root ${root}`)
  // The chamfer's side moved in by 2 mm meets the upright, then the top's middle.
  assert.ok(near(bend1, [12.18, 41.2], 0.06), `bend ${bend1}`)
  assert.ok(near(bend2, [13.58, 42.6], 0.06), `bend ${bend2}`)
  assert.ok(near(end, [13.57, 47.61], 0.06), `end ${end}`)
  assert.deepEqual(c.turns.map(Math.round), [45, 45])
  assert.equal(c.rootInside, 1)
})

test('a straight peg has no bend: left to the extrudes', () => {
  const peg = [line(1, [0, -2], [10, -2]), line(2, [10, 2], [0, 2]), line(3, [10, -2], [10, 2])]
  assert.equal(barCentreline(peg, { p: [5, 0], d: [1, 0] }, 2), null)
})

test('a square bend, both sides seen: one corner where the middles meet', () => {
  // An L of a 4 mm bar: up X = 0 from the part at Y = 0, then along Y = 20 to X = 15.
  const L = [
    line(1, [-10, 0], [-2, 0]), // the part's face
    line(2, [-2, 0], [-2, 22]), // the outer side, up
    line(3, [-2, 22], [15, 22]), // the outer side, along
    line(4, [15, 22], [15, 18]), // the end
    line(5, [15, 18], [2, 18]), // the inner side, along
    line(6, [2, 18], [2, -5]), // the inner side, down the part's edge
  ]
  const c = barCentreline(L, { p: [8, 20], d: [1, 0] }, 2)
  assert.ok(c)
  assert.deepEqual(c.points.length, 3)
  assert.ok(near(c.points[0], [0, -1]))
  assert.ok(near(c.points[1], [0, 20]))
  assert.ok(near(c.points[2], [15, 20]))
  assert.deepEqual(c.turns, [90])
})

test('a bend past square reads as it is: 120°, not folded to 60° (AUDIT-2026-11-30 V8)', () => {
  // A 4 mm bar up X = 0 from the part at Y = 0 to a corner at [0, 20], then 15 mm on, turned 120° (back down towards the part).
  const d = [Math.sin((120 * Math.PI) / 180), Math.cos((120 * Math.PI) / 180)]
  const n = [-d[1], d[0]]
  const end = [15 * d[0], 20 + 15 * d[1]]
  const outerAt = (2 + 2 * n[0]) / d[0]
  const innerAt = (2 + 2 * n[0]) / d[0]
  const r2 = (p) => p.map((x) => Number(x.toFixed(4)))
  const outerCorner = r2([-2, 20 + 2 * n[1] - outerAt * d[1]])
  const innerCorner = r2([2, 20 - 2 * n[1] + innerAt * d[1]])
  const bent = [
    line(1, [-10, 0], [-2, 0]), // the part's face
    line(2, [-2, 0], outerCorner), // the outer side, up
    line(3, outerCorner, r2([end[0] + 2 * n[0], end[1] + 2 * n[1]])), // the outer side, on
    line(4, r2([end[0] + 2 * n[0], end[1] + 2 * n[1]]), r2([end[0] - 2 * n[0], end[1] - 2 * n[1]])), // the end
    line(5, r2([end[0] - 2 * n[0], end[1] - 2 * n[1]]), innerCorner), // the inner side, back
    line(6, innerCorner, [2, -5]), // the inner side, down the part's edge
  ]
  const c = barCentreline(bent, { p: r2([7.5 * d[0], 20 + 7.5 * d[1]]), d: r2(d) }, 2)
  assert.ok(c)
  assert.equal(c.points.length, 3)
  assert.ok(near(c.points[1], [0, 20]), `corner ${c.points[1]}`)
  assert.deepEqual(c.turns.map(Math.round), [120])
})

test('the bend radius: a little over the bar’s own, at most what the straights between bends hold', () => {
  const pts = [
    [41.2, -7.28, 9.25],
    [41.2, -7.28, 12.18],
    [42.6, -7.28, 13.58],
    [47.61, -7.28, 13.58],
  ]
  // The chamfer's 1.98 mm holds two 45° bends of up to 2.34 mm: 2.1 wanted, 2.1 taken.
  assert.equal(bendRadiusFor(pts, 2), 2.1)
  // A shorter chamfer holds less: under the bar's own radius, no bend.
  assert.equal(bendRadiusFor([[0, 0, 0], [0, 0, 5], [0.5, 0, 5.5], [10, 0, 5.5]], 2), null)
  assert.equal(bendRadiusFor([[0, 0, 0], [0, 0, 20], [10, 0, 20]], 2), 2.1)
})

test('seeds: the small round runs, each with a point on its axis', () => {
  const seg = {
    regions: [
      { id: 1, point: [45, -5.28, 13.58], normal: [0, 1, 0] },
      { id: 2, point: [45, -7.28, 15.58], normal: [0, 0, 1] },
      { id: 3, point: [31.7, 4.7, 3], normal: [0, 1, 0] },
    ],
    curvedRuns: [
      { id: 1, area: 16, regions: [1, 2], cylinder: { radius: 2, axis: [1, 0, 0], sigma: 0.009 } },
      { id: 2, area: 17, regions: [3], cylinder: { radius: 4.7, axis: [0, 0, 1], sigma: 0.2 } }, // not round enough
      { id: 3, area: 30, regions: [3], cylinder: { radius: 40, axis: [0, 0, 1], sigma: 0.01 } }, // a big bore, no bar
      { id: 4, area: 3, regions: [9], cylinder: { radius: 2, axis: [0, 0, 1], sigma: 0.01 } }, // its strips not listed
    ],
  }
  const s = barSeeds(seg)
  assert.equal(s.length, 1)
  assert.deepEqual(s[0].point, [45, -7.28, 13.58])
  assert.deepEqual(s[0].dir, [1, 0, 0])
  assert.equal(s[0].r, 2)
  assert.deepEqual(barSeeds(null), [])
})

/** A trace as the engine gives one of a bar Ø6 bent in two planes: up, along X, along Y. */
const TUBE = {
  runs: [
    { kind: 'straight', from: [-15, -3, 10.3], to: [-15, -3, 29.5], major: 6.01, minor: 6 },
    { kind: 'bend', corner: [-15, -3, 34], radius: 4.51, turnDeg: 90, major: 6.01, minor: 5.99 },
    { kind: 'straight', from: [-10.5, -3, 34], to: [10.5, -3, 34], major: 6.01, minor: 6 },
    { kind: 'bend', corner: [15, -3, 34], radius: 4.49, turnDeg: 90, major: 6.01, minor: 5.99 },
    { kind: 'straight', from: [15, 1.5, 34], to: [15, 22.7, 34], major: 6.01, minor: 6 },
  ],
}

test('a traced tube bent in any planes is a bar: its corners, turns, size and bend', () => {
  const t = tubeOf(TUBE)
  assert.ok(Math.abs(t.r - 3.0015) < 0.001)
  assert.deepEqual([t.points, t.turns, t.bendRadius], [[[-15, -3, 10.3], [-15, -3, 34], [15, -3, 34], [15, 22.7, 34]], [90, 90], 4.5])
  const runs = (f) => ({ runs: TUBE.runs.map((x, i) => f(x, i)) })
  // No bend, an oval, bends of two radii, one tighter than the bar, a size that changes, a route that ends in a bend: none.
  assert.equal(tubeOf({ runs: TUBE.runs.slice(0, 1) }), null)
  assert.equal(tubeOf(runs((x, i) => (i === 2 ? { ...x, major: 8 } : x))), null)
  assert.equal(tubeOf(runs((x, i) => (i === 3 ? { ...x, radius: 9 } : x))), null)
  assert.equal(tubeOf(runs((x) => (x.kind === 'bend' ? { ...x, radius: 2.5 } : x))), null)
  assert.equal(tubeOf(runs((x, i) => (i === 4 ? { ...x, major: 7, minor: 6.9 } : x))), null)
  assert.equal(tubeOf({ runs: TUBE.runs.slice(0, 4) }), null)
  assert.equal(tubeOf(null), null)
})

test('the bars of a scan: each once, however many of its straights are found', async () => {
  const seg = {
    regions: [
      { id: 1, point: [-15, 0, 20], normal: [0, 1, 0] },
      { id: 2, point: [18, 12, 34], normal: [1, 0, 0] },
    ],
    curvedRuns: [
      { id: 1, regions: [1], area: 62, cylinder: { radius: 3, sigma: 0.01, axis: [0, 0, 1] } },
      { id: 2, regions: [2], area: 39, cylinder: { radius: 3, sigma: 0.01, axis: [0, 1, 0] } },
    ],
  }
  let traces = 0
  const bars = await tracedBars({ tryCall: async (tool) => ({ json: tool === 'scan_segment' ? seg : (traces++, TUBE) }) })
  assert.deepEqual([bars.length, traces], [1, 1])
  assert.deepEqual(await tracedBars({ tryCall: async () => null }), [])
})

test('a traced straight: round, one run, two ends — else none', () => {
  const t = { route: { points: [[43.5, -7.28, 13.58], [47.5, -7.28, 13.58]] }, runs: [{ kind: 'straight', major: 3.98, minor: 3.96 }] }
  assert.deepEqual(straightOf(t), { a: [43.5, -7.28, 13.58], b: [47.5, -7.28, 13.58], r: 1.985 })
  assert.equal(straightOf({ ...t, runs: [{ major: 7.5, minor: 4 }] }), null)
  assert.equal(straightOf({ route: null, runs: [] }), null)
  assert.equal(straightOf({ ...t, route: { points: [[0, 0, 0], [0, 0, 5], [5, 0, 5]] } }), null)
})

test('the planes through a bar along X: across XY and XZ at its middle; a sheet’s [u, v] to the world and back', () => {
  assert.deepEqual(
    barPlanes([43.5, -7.28, 13.58], [47.5, -7.28, 13.58]).map((p) => [p.across, Math.round(p.offset * 100) / 100]),
    [
      ['XY', 13.58],
      ['XZ', -7.28],
    ],
  )
  assert.equal(barPlanes([0, 0, 0], [1, 1, 1]).length, 0)
  const frame = { origin: [0, -7.28, 0], normal: [0, 1, 0], basisU: [0, 0, 1], basisV: [1, 0, 0] }
  assert.deepEqual(toWorld(frame, [13.58, 42.6]), [42.6, -7.28, 13.58])
  assert.deepEqual(toSheet(frame, [42.6, -7.28, 13.58]), [13.58, 42.6])
})

test('a plate as thick as the bar is not walked into: only round straights are the bar', () => {
  // The hook's cut with the plate's underside 4 mm below its top: a band 2r wide that is the part.
  const withPlate = [...HOOK.slice(0, 6), line(7, [11.59, 43.18], [6.25, 43.2]), line(8, [6.25, 43.2], [6.25, 36.03])]
  const all = barCentreline(withPlate, { p: [13.58, 45], d: [0, 1] }, 2)
  // Taken for round, the plate is one more straight: the walk turns into it.
  assert.equal(all.points.length, 5)
  // Read off the scan, the plate is not round: the walk stops at the upright.
  const roundOnly = barCentreline(withPlate, { p: [13.58, 45], d: [0, 1] }, 2, { isRound: (st) => !st.pieces.includes(8) })
  assert.equal(roundOnly.points.length, 4)
  assert.ok(near(roundOnly.points[0], [9.25, 41.2]))
})

test('a slab region is the bar where every corner of its box lies within reach of the route', () => {
  const frame = { origin: [0, 0, 12.8], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const route = [
    [41.2, -7.28, 9.25],
    [41.2, -7.28, 12.18],
    [42.6, -7.28, 13.58],
    [47.61, -7.28, 13.58],
  ]
  const regions = [
    { key: 'hook', min: [39.6, -9.28], max: [47.61, -5.28] },
    { key: 'peg', min: [24.19, -9.28], max: [28.19, -5.28] },
    { key: 'plate and hook', min: [20, -12], max: [47.61, 12] },
  ]
  assert.deepEqual(regionsOfBar(regions, frame, route, 1.6 * 2 + 0.1), ['hook'])
})

test('round at a straight: a station near the start the size of the bar both ways', () => {
  assert.equal(isRoundAt({ stations: [{ s: 0, major: 4.02, minor: 3.97 }] }, 2), true)
  // A plate: the cut square to it is long one way.
  assert.equal(isRoundAt({ stations: [{ s: 0, major: 70.6, minor: 4 }] }, 2), false)
  // Round, but far along: something else.
  assert.equal(isRoundAt({ stations: [{ s: 9, major: 4, minor: 4 }] }, 2), false)
  assert.equal(isRoundAt(null, 2), false)
})

test('a straight within ±0.5° of the axes or a 45° diagonal is held to it; one further off is left', async () => {
  const { snapDir } = await import('../src/bars.js')
  const deg = (d) => Math.round((Math.atan2(d[1], d[0]) * 180) / Math.PI * 1000) / 1000
  const dir = (a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]
  assert.deepEqual(snapDir(dir(0.3)), [1, 0])
  assert.equal(deg(snapDir(dir(44.6))), 45)
  assert.equal(deg(snapDir(dir(-89.7))), -90)
  assert.equal(deg(snapDir(dir(1.8))), 1.8)
})
