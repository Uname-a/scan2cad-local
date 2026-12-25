// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rng } from '../bench/shapes.js'
import { ROUTE_REACH, TURNED_PERHAPS, closeOpenChains, compareScore, faceExtents, missedFeatures, profileAngle, profileCombos, sketchSamples, solidRegions, turnedAxis } from '../src/profile.js'

test('what a part lacks of its scan: the deep patches the engine calls a feature, near and past its reach', () => {
  const patch = (depth, kind = 'feature') => ({ kind, depth, area: 12 })
  assert.equal(missedFeatures({ patches: [patch(0.41), patch(0.9, 'texture'), patch(-1.2)], far: { inside: { count: 40, largest: [patch(3)] }, outside: { count: 3, largest: [patch(2, 'texture')] } } }, 0.1), 2)
  assert.equal(missedFeatures({ patches: [patch(0.41)], far: { count: 0, inside: 0, outside: 0 } }, 0.1), 0)
  assert.equal(missedFeatures(null, 0.1), 0)
  // A corner a round of 2 mm would not go on: up to 0.83 mm out, and nothing missed.
  assert.deepEqual([0, 2].map((sharp) => missedFeatures({ far: { outside: { largest: [patch(0.7)] } } }, 0.1, { sharp })), [1, 0])
})

test("a body's share of the scan within ±T from the comparison alone: the points too far to read count against it", () => {
  // The gear's Z profile as the engine answered: 413 within of 1125 read, 20 271 too far — the review said 1.9 %.
  assert.deepEqual(compareScore({ read: 1125, within: 413, rms: 0.273, far: { count: 20271, share: 0.947, inside: { count: 0 }, outside: { count: 20271 } } }), { withinT: 1.9, rms: 0.273 })
  // Without a count, the far points summed from either side.
  assert.equal(compareScore({ read: 900, within: 450, far: { inside: { count: 40 }, outside: { count: 60 } } }).withinT, 45)
  assert.equal(compareScore({ read: 100, within: 100 }).withinT, 100)
  assert.equal(compareScore({ read: 0, within: 0, far: { count: 0 } }).withinT, 0)
  assert.equal(compareScore(null), null)
  assert.equal(compareScore({ error: 'no scan' }), null)
})

test('the combinations worth reading: every pair and all three extrudes, the revolve trimmed when it is best; none for a part beyond the route', () => {
  const three = [{ axis: 'x', withinT: 60 }, { axis: 'z', withinT: 40 }, { axis: 'y', withinT: 30 }]
  const a = profileCombos(three)
  assert.equal(a.poor, false)
  // Three pairs and the three together, each joined and intersected.
  assert.equal(a.combos.length, 8)
  assert.deepEqual(a.combos[0], { op: 'join', axes: ['x', 'z'] })
  assert.deepEqual(a.combos.at(-1), { op: 'intersect', axes: ['x', 'z', 'y'] })
  // A revolve best: the extrudes' combinations, then the revolve trimmed by each.
  const b = profileCombos([{ axis: 'turned', withinT: 93 }, { axis: 'z', withinT: 38 }, { axis: 'y', withinT: 26 }])
  assert.deepEqual(b.combos.filter((c) => c.axes[0] === 'turned'), [{ op: 'intersect', axes: ['turned', 'z'] }, { op: 'intersect', axes: ['turned', 'y'] }])
  // A revolve not the best is not trimmed.
  assert.ok(!profileCombos([{ axis: 'z', withinT: 50 }, { axis: 'turned', withinT: 40 }]).combos.some((c) => c.axes.includes('turned')))
  // The gear: its best profile 2.7 % — beyond the route, nothing more read.
  assert.deepEqual(profileCombos([{ axis: 'z', withinT: 2.7 }, { axis: 'y', withinT: -1 }]), { combos: [], poor: true })
  assert.equal(profileCombos([{ axis: 'z', withinT: ROUTE_REACH }]).poor, false)
  assert.deepEqual(profileCombos([]), { combos: [], poor: false })
})

test('the best profile a little under the route’s reach: the few combinations that could bring it over, no others', () => {
  // Three views of 19 % each: together they may fit up to 57 %, and any two of them 38 %.
  const near = profileCombos([{ axis: 'x', withinT: 19.9 }, { axis: 'y', withinT: 18 }, { axis: 'z', withinT: 12 }])
  assert.equal(near.poor, true)
  assert.deepEqual(near.combos, [
    { op: 'join', axes: ['x', 'y', 'z'] },
    { op: 'intersect', axes: ['x', 'y', 'z'] },
    { op: 'join', axes: ['x', 'y'] },
    { op: 'intersect', axes: ['x', 'y'] },
  ])
  // A body that was refused, or of several solids unread, adds nothing.
  assert.deepEqual(profileCombos([{ axis: 'x', withinT: 12 }, { axis: 'y', withinT: 7.9 }, { axis: 'z', withinT: -1 }]).combos, [])
})

/** A cloud from [[x, y, z, nx, ny, nz], …]. */
const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))), count: pts.length })

/** A stepped shaft about z through (cx, cy): Ø20 to z 15, Ø12 to 40, Ø8 to 50, a little noise on the normals; a cross hole along y at z 30 when asked. */
function shaftCloud({ cx = 0, cy = 0, crossHole = false } = {}) {
  const pts = []
  const steps = [[0, 15, 10], [15, 40, 6], [40, 50, 4]]
  let k = 0
  for (const [z0, z1, r] of steps) {
    for (let z = z0 + 0.25; z < z1; z += 0.5) {
      for (let t = 0; t < 360; t += 3) {
        const a = (t * Math.PI) / 180
        // The cross hole takes the journal's side where it comes out (y ≈ ±r, |z − 30| < 2).
        if (crossHole && r === 6 && Math.abs(z - 30) < 2 && Math.abs(Math.cos(a)) < 0.34) continue
        const wobble = 0.01 * Math.sin(k++ * 1.7)
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z, Math.cos(a + wobble), Math.sin(a + wobble), 0])
      }
    }
    // The shoulder at the step's top, facing up.
    for (let rr = 0.5; rr < r; rr += 0.5) for (let t = 0; t < 360; t += 6) pts.push([cx + rr * Math.cos((t * Math.PI) / 180), cy + rr * Math.sin((t * Math.PI) / 180), z1, 0, 0, 1])
  }
  return cloudOf(pts)
}

test('a turned part: the axis its sides turn round found, off the origin; a block is no turned part', () => {
  const t = turnedAxis(shaftCloud({ cx: 3, cy: -2 }))
  assert.equal(t.axis, 2)
  assert.ok(Math.abs(t.center[0] - 3) < 0.05 && Math.abs(t.center[1] + 2) < 0.05, `${t.center}`)
  assert.ok(t.share > 0.95 && t.cover === 1)
  // A 40 × 20 × 10 block: its sides' normals meet nowhere.
  const pts = []
  for (let x = -20; x <= 20; x += 0.5) for (let z = 0; z <= 10; z += 0.5) pts.push([x, -10, z, 0, -1, 0], [x, 10, z, 0, 1, 0])
  for (let y = -10; y <= 10; y += 0.5) for (let z = 0; z <= 10; z += 0.5) pts.push([-20, y, z, -1, 0, 0], [20, y, z, 1, 0, 0])
  for (let x = -20; x <= 20; x += 1) for (let y = -10; y <= 10; y += 1) pts.push([x, y, 10, 0, 0, 1])
  assert.equal(turnedAxis(cloudOf(pts)), null)
  assert.equal(turnedAxis(null), null)
})

test('a part that not quite enough of its sides say is turned: none as it is asked, its axis where nothing else fits', () => {
  // The shaft on a square flange, 28 mm a side, whose points are this share of the shaft's.
  const shaft = shaftCloud()
  const on = (share) => {
    const n = Math.round((share * shaft.count) / 4)
    const flange = Array.from({ length: n }, (_, k) => [-14 + (28 * k) / (n - 1), 1 + (k % 9)]).flatMap(([s, z]) => [[s, -14, z, 0, -1, 0], [s, 14, z, 0, 1, 0], [-14, s, z, -1, 0, 0], [14, s, z, 1, 0, 0]])
    return cloudOf([...Array.from({ length: shaft.count }, (_, k) => [...shaft.positions.slice(3 * k, 3 * k + 3), ...shaft.normals.slice(3 * k, 3 * k + 3)]), ...flange])
  }
  assert.ok(turnedAxis(on(0.45)).share > 0.6)
  assert.equal(turnedAxis(on(0.8)), null)
  const t = turnedAxis(on(0.8), TURNED_PERHAPS)
  assert.ok(t.axis === 2 && t.share > 0.5 && t.share < 0.6 && Math.hypot(...t.center) < 0.05, JSON.stringify(t))
  // More flange than shaft: not even perhaps.
  assert.equal(turnedAxis(on(1.5), TURNED_PERHAPS), null)
})

test('a turned part on a rough scan: its normals off by some degrees each are averaged before they are asked; a rough block is none still', () => {
  // The normals turned about the axis by a few degrees, up and down at random, as the vertices of a mesh of a noisy cloud.
  const rough = (c, deg) => {
    const r = rng(7)
    const N = Float32Array.from(c.normals)
    for (let k = 0; k < c.count; k++) {
      const a = (r.gauss() * deg * Math.PI) / 180
      const [x, y] = [N[3 * k], N[3 * k + 1]]
      N[3 * k] = x * Math.cos(a) - y * Math.sin(a)
      N[3 * k + 1] = x * Math.sin(a) + y * Math.cos(a)
    }
    return { ...c, normals: N }
  }
  // Ø24 to z 6, Ø16 to 12, seen every 0.25 mm.
  const wall = []
  for (const [z0, z1, r] of [[0, 6, 12], [6, 12, 8]]) for (let z = z0; z < z1; z += 0.25) for (let a = 0; a < 2 * Math.PI; a += 0.25 / r) wall.push([3 + r * Math.cos(a), r * Math.sin(a) - 2, z, Math.cos(a), Math.sin(a), 0])
  const shaft = cloudOf(wall)
  assert.equal(turnedAxis(shaft).over, null, 'read as they are where that is enough')
  const t = turnedAxis(rough(shaft, 6))
  assert.ok(t, 'found')
  assert.ok(t.over > 0 && t.axis === 2 && t.share > 0.6 && t.cover === 1, JSON.stringify(t))
  assert.ok(Math.abs(t.center[0] - 3) < 0.1 && Math.abs(t.center[1] + 2) < 0.1, `${t.center}`)
  // A hexagon's sides, rough or not, meet at its middle only along their own middles.
  const pts = []
  for (let s = 0; s < 6; s++) {
    const [nx, ny] = [Math.cos((s * Math.PI) / 3), Math.sin((s * Math.PI) / 3)]
    for (let u = -5.7; u <= 5.7; u += 0.3) for (let z = 0; z <= 10; z += 0.3) pts.push([10 * nx - u * ny, 10 * ny + u * nx, z, nx, ny, 0])
  }
  assert.equal(turnedAxis(cloudOf(pts)), null)
  assert.equal(turnedAxis(rough(cloudOf(pts), 6)), null)
})

test('the half section to revolve is taken where the profile shows whole: not through the cross hole', () => {
  const c = shaftCloud({ crossHole: true })
  const t = turnedAxis(c)
  const { angleDeg, radius } = profileAngle(c, t, 0, 50)
  // The hole comes out at 90° and 270° (along y): any angle clear of them by its half width.
  const off = Math.min(Math.abs(angleDeg - 90), Math.abs(angleDeg - 270))
  assert.ok(off > 20, `angle ${angleDeg}`)
  assert.ok(Math.abs(radius - 10) < 0.05, `${radius}`)
})

test('bolt holes, which change no radius, are kept out of the half section by their walls; more angles to try, apart', () => {
  // A disc Ø60 × 8 with six Ø6.6 holes on a 46 mm circle at 30°, 90° … : walls whose normals run round the axis.
  const pts = []
  for (let z = 0.25; z < 8; z += 0.5) {
    for (let t = 0; t < 360; t += 1) pts.push([30 * Math.cos((t * Math.PI) / 180), 30 * Math.sin((t * Math.PI) / 180), z, Math.cos((t * Math.PI) / 180), Math.sin((t * Math.PI) / 180), 0])
    for (let h = 30; h < 360; h += 60) {
      const c = [23 * Math.cos((h * Math.PI) / 180), 23 * Math.sin((h * Math.PI) / 180)]
      for (let t = 0; t < 360; t += 6) pts.push([c[0] + 3.3 * Math.cos((t * Math.PI) / 180), c[1] + 3.3 * Math.sin((t * Math.PI) / 180), z, -Math.cos((t * Math.PI) / 180), -Math.sin((t * Math.PI) / 180), 0])
    }
  }
  const c = cloudOf(pts)
  const { angleDeg, angles } = profileAngle(c, { axis: 2, center: [0, 0] }, 0, 8)
  const fromHole = (a) => Math.min(...[30, 90, 150, 210, 270, 330].map((h) => Math.abs(((a - h + 540) % 360) - 180)))
  assert.ok(fromHole(angleDeg) >= 15, `angle ${angleDeg}`)
  assert.equal(angles.length, 3)
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.abs(((angles[i] - angles[j] + 540) % 360) - 180) >= 20, `${angles}`)
})

// The bracket's section across X as the engine fitted it: an L open along its unscanned underside.
const L = [
  { kind: 'line', a: [19.99, 0.198], b: [20.013, 3.029], id: 1 },
  { kind: 'line', a: [20.013, 3.029], b: [-16.999, 3.044], id: 2 },
  { kind: 'line', a: [-16.999, 3.044], b: [-16.999, 30.042], id: 3 },
  { kind: 'line', a: [-16.999, 30.042], b: [-19.997, 30.042], id: 4 },
  { kind: 'line', a: [-19.997, 30.042], b: [-19.997, 0.354], id: 5 },
]
const lBox = { min: [-20.05, 0], max: [20.05, 30.085] }

test('an open section closed along the scan where its underside was not scanned', () => {
  const c = closeOpenChains(L, lBox)
  assert.equal(c.closed, 1)
  // Both ends carried on down their lines to the bottom, and one line across.
  assert.deepEqual(Object.keys(c.set).sort(), ['1', '5'])
  assert.equal(c.set[5].b[1], 0)
  assert.ok(Math.abs(c.set[1].a[0] - 19.988) < 0.002)
  assert.equal(c.add.length, 1)
  assert.deepEqual(c.add[0].a, c.set[5].b)
  assert.deepEqual(c.add[0].b, c.set[1].a)
  // Closed already: nothing to do.
  const ring = [...L, { kind: 'line', a: [-19.997, 0.354], b: [19.99, 0.198], id: 6 }]
  assert.deepEqual(closeOpenChains(ring, lBox), { set: {}, add: [], drop: [], closed: 0, bridged: 0 })
})

test('two sides unseen: closed round the corner the part is on, told by the scan’s normals', () => {
  // The upright's back unseen too: the chain ends at the top of the upright and at the base's end.
  const open = L.slice(0, 4).map((e) => (e.id === 4 ? { ...e, b: [-18.5, 30.042] } : e))
  // Both ways round are 70 mm long; the part (201 mm²) is inside the one by the corner (−20, 0).
  const c = closeOpenChains(open, lBox)
  const corner = c.add.find((e) => e.a[0] === -20.05 && e.b[1] === 0)
  assert.ok(corner, JSON.stringify(c.add))
  // A part filling most of its box: its outside is the smaller area, and the scan's normals choose the part.
  const shaft = [
    { kind: 'line', a: [4, 49.93], b: [4, 40], id: 1 },
    { kind: 'line', a: [4, 40], b: [6, 40], id: 2 },
    { kind: 'line', a: [6, 40], b: [6, 15], id: 3 },
    { kind: 'line', a: [6, 15], b: [10, 15], id: 4 },
    { kind: 'line', a: [10, 15], b: [10, 0], id: 5 },
    { kind: 'line', a: [10, 0], b: [0.0007, 0.03], id: 6 },
  ]
  const half = { min: [0, 0.003], max: [10.8, 49.932] }
  const byArea = closeOpenChains(shaft, half)
  assert.ok(byArea.add.some((e) => e.a[0] === 10.8 || e.b[0] === 10.8), 'by area alone it goes round the outside')
  const samples = []
  for (let v = 1; v < 15; v += 1) samples.push({ p: [10, v], n: [1, 0] })
  for (let v = 16; v < 40; v += 1) samples.push({ p: [6, v], n: [1, 0] })
  const byScan = closeOpenChains(shaft, half, { samples })
  assert.ok(!byScan.add.some((e) => e.a[0] === 10.8 || e.b[0] === 10.8), JSON.stringify(byScan.add))
  // Closed along the axis (u = 0) from the bottom to the top.
  assert.ok(byScan.add.some((e) => e.a[0] === 0 && e.b[0] === 0 && Math.abs(e.b[1] - e.a[1]) > 49), JSON.stringify(byScan.add))
})

test('a bore whose middle was not scanned bridged; a half section to revolve keeps its outline alone', () => {
  // The flange's half section: the bore wall seen at its top and bottom only, the underside unseen.
  const fl = [
    { id: 1, kind: 'line', a: [8, 13], b: [8, 20] },
    { id: 2, kind: 'line', a: [8, 20], b: [15, 20] },
    { id: 3, kind: 'line', a: [15, 20], b: [15, 8] },
    { id: 4, kind: 'line', a: [15, 8], b: [30, 8] },
    { id: 5, kind: 'line', a: [30, 8], b: [30, 0.3] },
    { id: 6, kind: 'line', a: [8, 4], b: [8, 0.2] },
    // A cross hole's half circle, its ends on the axis.
    { id: 7, kind: 'arc', c: [0, 16], r: 2, start: -Math.PI / 2, sweep: Math.PI },
  ]
  const c = closeOpenChains(fl, { min: [0, 0], max: [30.05, 20.05] }, { only: 'longest' })
  assert.equal(c.bridged, 1)
  assert.equal(c.closed, 1)
  assert.deepEqual(c.drop, [7])
  assert.deepEqual(c.add[0], { kind: 'line', a: [8, 13], b: [8, 4] })
  assert.deepEqual(c.add[1], { kind: 'line', a: [8, 0], b: [30, 0] })
  // A gap wider than half the section is no gap to bridge.
  assert.equal(closeOpenChains(fl.slice(0, 6), { min: [0, 0], max: [30.05, 20.05] }, { maxBridge: 5 }).bridged, 0)
})

test('the scan’s points near a sketch, with their normals laid on it', () => {
  const c = cloudOf([
    [1, 0.1, 5, 0, 0, 1],
    [2, 3, 5, 1, 0, 0],
    [2, 0, 5, 0, 1, 0],
  ])
  const s = sketchSamples(c, { origin: [0, 0, 0], normal: [0, 1, 0], basisU: [1, 0, 0], basisV: [0, 0, 1] })
  // The point 3 mm off the plane is left out, and the one whose normal stands square to it.
  assert.deepEqual(s, [{ p: [1, 5], n: [0, 1] }])
})

test('solid regions: the outline kept, its holes left, a boss in a hole kept again', () => {
  const regions = [
    { key: 'plate', area: 2000, holes: 2, min: [-40, -25], max: [40, 25] },
    { key: 'bore', area: 314, holes: 1, min: [-10, -10], max: [10, 10] },
    { key: 'pin', area: 28, holes: 0, min: [-3, -3], max: [3, 3] },
    { key: 'hole', area: 34, holes: 0, min: [29, 14], max: [35, 20] },
  ]
  assert.deepEqual(solidRegions(regions), ['plate', 'pin'])
})

test('solid regions: two pieces side by side both kept, specks left out', () => {
  const regions = [
    { key: 'a', area: 100, holes: 0, min: [0, 0], max: [10, 10] },
    { key: 'b', area: 90, holes: 0, min: [20, 0], max: [29, 10] },
    { key: 'speck', area: 0.2, holes: 0, min: [50, 0], max: [50.5, 0.5] },
  ]
  assert.deepEqual(solidRegions(regions), ['a', 'b'])
  assert.deepEqual(solidRegions([]), [])
  assert.deepEqual(solidRegions(undefined), [])
})

test('end faces: the middle level of the faces seen, the bounds where none was', () => {
  const pts = []
  const nrm = []
  // A top face at z = 6 with noise, one stray point at 6.2; no bottom face seen.
  for (let i = 0; i < 400; i++) {
    pts.push((i % 20) - 10, Math.floor(i / 20) - 10, 6 + ((i * 7) % 11 - 5) * 0.004)
    nrm.push(0, 0, 1)
  }
  pts.push(0, 0, 6.2)
  nrm.push(0, 0, 1)
  for (let i = 0; i < 100; i++) {
    pts.push(10, (i % 20) - 10, i * 0.06)
    nrm.push(1, 0, 0)
  }
  const cloud = { positions: Float32Array.from(pts), normals: Float32Array.from(nrm), count: pts.length / 3 }
  const bounds = { min: [-10, -10, -0.05], max: [10, 10, 6.2] }
  const e = faceExtents(cloud, bounds)
  assert.ok(Math.abs(e[2].hi - 6) < 0.01, `${e[2].hi}`)
  assert.deepEqual(e[2].from, ['bounds', 'face'])
  assert.equal(e[2].lo, -0.05)
  assert.equal(faceExtents(null, bounds)[0].hi, 10)
})

test('an end no face shows is where its walls stop, not where a stray second pass runs to', () => {
  // A 50 × 30 block 14 high, its underside not scanned: the walls down to z 0.37, and a tongue of a second pass on one side down to 0.
  const block = (rimAt, { tongue = 0, feet = 0 } = {}) => {
    const pts = []
    for (let z = rimAt; z <= 14; z += 0.2) {
      for (let x = -25; x <= 25; x += 0.5) pts.push([x, -15, z, 0, -1, 0], [x, 15, z, 0, 1, 0])
      for (let y = -15; y <= 15; y += 0.5) pts.push([-25, y, z, -1, 0, 0], [25, y, z, 1, 0, 0])
    }
    for (let x = -25; x <= 25; x += 0.5) for (let y = -15; y <= 15; y += 0.5) pts.push([x, y, 14, 0, 0, 1])
    if (tongue) for (let x = 0; x <= 25; x += 0.3) pts.push([x, 15.2, rimAt - tongue, 0, 1, 0])
    // Feet along both ends: the walls stop in two places.
    if (feet) for (const x of [-25, 25]) for (let y = -15; y <= 15; y += 0.3) pts.push([x, y, rimAt - feet, Math.sign(x), 0, 0])
    if (feet) for (let x = -25; x <= 25; x += 0.3) if (Math.abs(x) > 8) pts.push([x, -15, rimAt - feet, 0, -1, 0], [x, 15, rimAt - feet, 0, 1, 0])
    return cloudOf(pts)
  }
  const ends = (cloud, lo) => faceExtents(cloud, { min: [-25, -15, lo], max: [25, 15, 14] })[2]
  const e = ends(block(0.37, { tongue: 0.37 }), 0)
  assert.ok(Math.abs(e.lo - 0.37) < 0.01, `${e.lo}`)
  assert.deepEqual(e.from, ['rim', 'face'])
  // The same the other way up.
  const over = block(0.37, { tongue: 0.37 })
  for (let i = 0; i < over.count; i++) for (const A of [over.positions, over.normals]) A[3 * i + 2] *= -1
  const up = faceExtents(over, { min: [-25, -15, -14], max: [25, 15, 0] })[2]
  assert.ok(Math.abs(up.hi + 0.37) < 0.01, `${up.hi}`)
  // A rim at the bounds, or a hair off them: the bounds, as ever.
  for (const t of [0, 0.15]) {
    const r = ends(block(t, { tongue: t }), 0)
    assert.deepEqual([r.lo, r.from[0]], [0, 'bounds'])
  }
  // Further than a stray edge runs, or walls that stop in two places: the bounds.
  assert.deepEqual(ends(block(0.9, { tongue: 0.9 }), 0).from[0], 'bounds')
  assert.deepEqual(ends(block(0.37, { feet: 0.37 }), 0).from[0], 'bounds')
})

test("a wheel's half section is taken through a spoke where the fullest is asked for", () => {
  // A wheel Ø52 × 12, its bore Ø12, four windows from R10.5 to R18 of 60° each about 45°, 135° …
  const pts = []
  const rad = Math.PI / 180
  const open = (r, t) => r > 10.5 && r < 18 && Math.abs((((t - 45 + 765) % 90) - 45)) < 30
  for (let t = 0; t < 360; t += 1) {
    const [c, s] = [Math.cos(t * rad), Math.sin(t * rad)]
    for (let r = 6; r <= 26; r += 0.25) if (!open(r, t)) for (const z of [0, 12]) pts.push([r * c, r * s, z, 0, 0, z ? 1 : -1])
    for (let z = 0.5; z < 12; z += 0.5) for (const [r, d] of [[26, 1], [6, -1]]) pts.push([r * c, r * s, z, d * c, d * s, 0])
  }
  const c = { count: pts.length, positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))) }
  const { angles } = profileAngle(c, { axis: 2, center: [0, 0] }, 0, 12, { fullest: true })
  for (const a of angles) assert.ok(Math.min(a % 90, 90 - (a % 90)) <= 10, `${angles}`)
})
