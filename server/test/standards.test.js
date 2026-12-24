// SPDX-License-Identifier: AGPL-3.0-only
// Standard sizes: the nearest standard to a hole or a boss, whether it was
// snapped and why, the round features read from a body's faces, and the
// report's table.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearestStandard, nameOf, judge, roundFeatures, standardSizes } from '../src/standards.js'
import { renderReport } from '../src/report.js'

test('the nearest standard to a bore or a boss; ties named, not picked silently', () => {
  assert.equal(nearestStandard(3.4, 'bore').label, 'M3 clearance, medium (ISO 273)')
  assert.equal(nearestStandard(6.8, 'bore').label, 'M8 tap drill')
  assert.equal(nearestStandard(11, 'bore').label, 'M10 clearance, medium (ISO 273)')
  const b22 = nearestStandard(22, 'bore')
  assert.equal(b22.off, 0)
  assert.match(nameOf(b22), /608 bearing seat \(Ø22 × 7\)/, 'a Ø22 bore: the 608 seat named beside the M20 clearance')
  const peg = nearestStandard(8, 'boss')
  assert.match(nameOf(peg), /shaft for a 688, 698 or 608 bearing/)
  assert.match(nameOf(peg), /M8 thread, major diameter/)
  assert.equal(nearestStandard(7.4, 'boss').kind, 'round', 'between standards: a round size')
  assert.equal(nearestStandard(6.4, 'bore').off, 0)
})

test('snapped within T, snapped past T, could be snapped, and nothing near', () => {
  const T = 0.1
  const a = judge({ built: 3.4, measured: 3.42, side: 'bore' }, T)
  assert.equal(a.snapped, true)
  assert.match(a.verdict, /snapped to Ø3\.4, 0\.02 mm off the scan, within ±0\.1 mm/)
  const b = judge({ built: 3.4, measured: 3.6, side: 'bore' }, T)
  assert.equal(b.snapped, true)
  assert.match(b.verdict, /past ±0\.1 mm — check it/)
  const c = judge({ built: 6.43, measured: 6.42, side: 'bore' }, T)
  assert.equal(c.snapped, false)
  assert.equal(c.standard.d, 6.4)
  assert.match(c.verdict, /not snapped: built Ø6\.43; the standard Ø6\.4 is 0\.02 mm from the scan, within ±0\.1 mm — it could be/)
  const d = judge({ built: 7.73, measured: 7.73, side: 'bore' }, T)
  assert.equal(d.snapped, false)
  assert.match(d.verdict, /kept as built, Ø7\.73: no standard within ±0\.1 mm of the scan/)
  // Ø9.5, not Ø7.5: 7.54 is a 1/4" screw's loose ASME clearance (19/64"), a standard within ±T (AUDIT-2026-11-30 V13).
  const e = judge({ built: 9.5, measured: 9.52, side: 'bore' }, T)
  assert.equal(e.snapped, true)
  assert.match(e.verdict, /a round size, Ø9\.5/)
  assert.match(judge({ built: 3.4, measured: null, side: 'bore' }, T).verdict, /^snapped to Ø3\.4$/, 'no scan near it: no distance given')
})

/**
 * A cylinder face as reverse.body.describe lists it: radius r, axial length
 * L, swept `turn` radians. Its `length` is the engine's: the area over the
 * circumference, the same for a half face as a whole one.
 */
const cyl = (index, { r, L = 10, turn = Math.PI, axis = [0, 0, 1], at = [0, 0, 5], center, side = 'bore', by = 'Hole' }) => ({
  index, kind: 'cylinder', radius: r, diameter: 2 * r, length: (turn * r * L) / (2 * Math.PI * r), area: turn * r * L, axis, centroid: at, ...(center ? { center } : {}), side, madeBy: { name: by }, _turn: turn,
})
/** Each face's rims as describe's circle edges: arc length = turn × r. */
const rims = (faces) => faces.filter((f) => f.kind === 'cylinder').map((f, i) => ({ index: 500 + i, kind: 'circle', radius: f.radius, length: f._turn * f.radius, faces: [f.index, 999] }))

test('round features from faces: a bore split in two counts once, rounds and part-round faces left out, the scan’s size from the mean', () => {
  const faces = [
    // One Ø3.4 bore, split by the kernel in two half faces: each centroid 2r/π off the axis, either side (axes opposite: the same line).
    cyl(1, { r: 1.7, at: [10 + (2 * 1.7) / Math.PI, 0, 5] }),
    cyl(2, { r: 1.7, at: [10 - (2 * 1.7) / Math.PI, 0, 5], axis: [0, 0, -1] }),
    // A second Ø3.4 bore elsewhere.
    cyl(3, { r: 1.7, turn: 2 * Math.PI, at: [-10, 0, 5] }),
    // A round on an edge: left out by its maker.
    cyl(4, { r: 1.7, turn: Math.PI / 2, at: [0, 9, 9], by: 'Top rounds' }),
    // A sliver of a cylinder: left out.
    cyl(5, { r: 4, turn: 1, at: [0, -9, 5] }),
    // A slot's half-round end: under three-quarters round, left out.
    cyl(8, { r: 1.7, turn: Math.PI, at: [0, 20, 5] }),
    // A Ø8 peg.
    cyl(6, { r: 4, turn: 2 * Math.PI, at: [30, 0, 5], side: 'boss', by: 'Peg' }),
    { index: 7, kind: 'plane', area: 100 },
  ]
  const reads = new Map([[1, { mean: 0.01, read: 100 }], [2, { mean: 0.03, read: 100 }], [3, { mean: 0.02, read: 200 }], [6, { mean: -0.02, read: 50 }]])
  const r = roundFeatures(faces, reads, new Set(['Top rounds']), rims(faces))
  assert.equal(r.length, 2)
  // The scan inside the bore's wall (positive): the hole is smaller than built (AUDIT-2026-11-30 V5).
  assert.deepEqual(r[0], { side: 'bore', feature: 'Hole', count: 2, built: 3.4, measured: 3.36 })
  assert.deepEqual(r[1], { side: 'boss', feature: 'Peg', count: 1, built: 8, measured: 7.96 })
})

test('how far round a face goes comes from its rims, not its length: a profile’s half-round arcs are no holes', () => {
  // The built-in route's extruded profile: arcs at its corners, each half round or less, on axes of their own.
  const arcs = [0.8, 1.2, 1.6, 2.1].map((r, i) => cyl(20 + i, { r, turn: Math.PI * (0.5 + 0.1 * i), at: [i * 5, 0, 5], center: [i * 5, 0, 5], by: 'Body x' }))
  assert.deepEqual(roundFeatures(arcs, new Map(), new Set(), rims(arcs)), [])
  // Without rims nothing is known of how far round: nothing counted.
  assert.deepEqual(roundFeatures([cyl(30, { r: 3, turn: 2 * Math.PI })], new Map(), new Set(), []), [])
  // A bore a slot cuts open, two faces of 145°: 290° round, one hole on its axis (center), counted once.
  const slotted = [cyl(40, { r: 3.014, turn: (145 * Math.PI) / 180, at: [2.17, 0.5, 11.2], center: [0, 0.5, 11.9], axis: [0, 1, 0] }), cyl(41, { r: 3.014, turn: (145 * Math.PI) / 180, at: [-2.17, 0.5, 11.2], center: [0, 0.5, 11.9], axis: [0, 1, 0] })]
  const r = roundFeatures(slotted, new Map(), new Set(), rims(slotted))
  assert.equal(r.length, 1)
  assert.equal(r[0].count, 1)
  assert.equal(r[0].built, 6.03)
})

test('standard sizes read from the engine, and the report’s table', async () => {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push(tool)
    const faces = [cyl(1, { r: 1.7, turn: 2 * Math.PI }), cyl(2, { r: 2.5, turn: 2 * Math.PI, at: [9, 0, 5], by: 'Edge round' })]
    if (tool === 'reverse_body_describe') return { json: { bodies: [args.where?.kind === 'circle' ? { id: 2, edgeList: rims(faces) } : { id: 2, faceList: faces }] } }
    if (tool === 'reverse_feature_list') return { json: { features: [{ name: 'Hole', kind: 'hole' }, { name: 'Edge round', kind: 'fillet' }] } }
    // The scan 0.15 mm inside the solid at the bore's wall (negative): the hole is larger, Ø3.7 (AUDIT-2026-11-30 V5).
    if (tool === 'reverse_body_compare') return { json: { faces: [{ face: { index: 1 }, mean: -0.15, read: 300 }] } }
    return null
  }
  const list = await standardSizes({ tryCall, T: 0.1 })
  assert.deepEqual(calls, ['reverse_body_describe', 'reverse_body_describe', 'reverse_feature_list', 'reverse_body_compare'])
  assert.equal(list.length, 1, 'the fillet left out')
  assert.equal(list[0].measured, 3.7)
  assert.match(list[0].verdict, /check it/, 'snapped to Ø3.4 with the scan at Ø3.7')
  assert.equal(await standardSizes({ tryCall: async () => null, T: 0.1 }), null)

  const md = renderReport({ name: 'p', status: 'done', route: 'agent', prep: [], warnings: [], tolerance: { T: 0.1 }, review: {}, standards: list })
  assert.match(md, /## Standard sizes/)
  assert.match(md, /1 is at a standard or round size, and 1 of them lies further than ±0\.1 mm from the scan: check it\./)
  assert.match(md, /\| bore \(Hole\) \| 3\.4 \| 3\.7 \| Ø3\.4: M3 clearance, medium \(ISO 273\) \| snapped to Ø3\.4, 0\.3 mm off the scan: past ±0\.1 mm — check it \|/)
})

test('a CAD part’s sizes the scan was held against were neither built nor snapped (STUDIO.md W44)', async () => {
  const say = (built, measured) => judge({ built, measured, side: 'bore' }, 0.1, { inspect: true }).verdict
  assert.equal(say(3.4, 3.42), 'the CAD part is at the standard, Ø3.4; the scan is 0.02 mm off it, within ±0.1 mm')
  assert.equal(say(3.4, 3.7), 'the CAD part is at the standard, Ø3.4; the scan is 0.3 mm off it: past ±0.1 mm — check it')
  assert.equal(say(3.4, null), 'the CAD part is at the standard, Ø3.4; no scan to read it against')
  assert.equal(say(6.43, 6.42), 'the CAD part is Ø6.43, no standard size; the standard Ø6.4 is 0.02 mm from the scan, within ±0.1 mm')
  for (const [b, m] of [[3.4, 3.42], [3.4, 3.7], [6.43, 6.42], [7.5, 7.5], [7.23, 7.2], [30, 30.02], [31.3, 31.3]]) {
    const [own, cad] = [judge({ built: b, measured: m, side: 'bore' }, 0.1), judge({ built: b, measured: m, side: 'bore' }, 0.1, { inspect: true })]
    assert.match(cad.verdict, /^the CAD part is /)
    assert.doesNotMatch(cad.verdict, /built|snapped|kept/)
    assert.deepEqual([cad.standard, cad.snapped], [own.standard, own.snapped], 'the same judgement')
  }
})

test('ASME B18.2.8 clearance holes as the standard gives them, close, normal and loose (AUDIT-2026-11-30 V13)', async () => {
  const { BORES } = await import('../src/standards.js')
  const asme = (s, fit) => BORES.find((b) => b.label === `${s} clearance, ${fit} (ASME)`)?.d
  // Machinery's Handbook 31st ed., Table 1a, from ANSI/ASME B18.2.8-1999 (R2017): the smallest hole, its drill, in inches.
  const table = { '#2': [0.094, 0.102, 0.116], '#6': [0.154, 0.17, 0.185], '#10': [0.206, 0.221, 0.238], '1/4"': [0.266, 0.281, 0.297], '1/2"': [0.531, 0.562, 0.609], '1"': [1.031, 1.094, 1.156] }
  for (const [s, inches] of Object.entries(table)) {
    assert.deepEqual(['close', 'normal', 'loose'].map((fit) => asme(s, fit)), inches.map((x) => Number((x * 25.4).toFixed(2))), s)
  }
  // Each size's holes widen close to normal to loose.
  for (const s of ['#2', '#4', '#6', '#8', '#10', '1/4"', '5/16"', '3/8"', '1/2"', '5/8"', '3/4"', '7/8"', '1"']) assert.ok(asme(s, 'close') < asme(s, 'normal') && asme(s, 'normal') < asme(s, 'loose'), s)
  // A 9/32" (7.14 mm) hole is a 1/4" screw's normal clearance, no longer its 17/64" close one.
  assert.equal(nearestStandard(7.14, 'bore').label, '1/4" clearance, normal (ASME)')
  assert.equal(nearestStandard(6.76, 'bore').label, '1/4" clearance, close (ASME)')
})
