// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Picks that land on what they were meant for (CLEANUP.md K26, K27) — a
// marker dot's centre, a round hole's — and the part's axes set from a flat
// and an origin (K28).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitCircle, snapAt } from '../src/cloud/snap.js'
import { OPS, checkStep } from '../src/cloud/ops.js'
import { rawCloud } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

test('a circle fitted to its points, noise and all', () => {
  const xs = []
  const ys = []
  for (let k = 0; k < 40; k++) {
    xs.push(3 + 4 * Math.cos(k / 6.4) + (k % 3) * 0.01)
    ys.push(-2 + 4 * Math.sin(k / 6.4))
  }
  const c = fitCircle(xs, ys)
  assert.ok(Math.abs(c.cx - 3) < 0.02 && Math.abs(c.cy + 2) < 0.02 && Math.abs(c.r - 4) < 0.02, JSON.stringify(c))
  assert.equal(fitCircle([0, 1], [0, 1]), null)
})

test('a pick snaps to a bore’s rim and a marker dot’s centre; on a plain face it stays as it fell', () => {
  const c = rawCloud(plate, { spacing: 0.3, seed: 5, table: null, markers: [{ d: 6, n: 1 }] })
  // Near the Ø8 bore, 1.5 mm off its centre, on the top face's rim.
  const bore = snapAt(c, [21.5, 20.5, 8])
  assert.equal(bore?.kind, 'hole', JSON.stringify(bore))
  assert.ok(Math.hypot(bore.at[0] - 20, bore.at[1] - 20) < 0.15 && Math.abs(bore.at[2] - 8) < 0.3, JSON.stringify(bore))
  assert.ok(Math.abs(bore.d - 8) < 0.4)
  // On the dot, a little off its middle.
  const m = c.truth.markers[0]
  const dot = snapAt(c, [m.centre[0] + 1, m.centre[1] - 0.5, m.centre[2]])
  assert.equal(dot?.kind, 'dot')
  assert.ok(Math.hypot(dot.at[0] - m.centre[0], dot.at[1] - m.centre[1]) < 0.3, JSON.stringify(dot))
  // On the plain top face, far from both: no snap.
  const far = [[48, 32, 8], [5, 35, 8]].find((p) => Math.hypot(p[0] - m.centre[0], p[1] - m.centre[1]) > 10)
  assert.equal(snapAt(c, far), null)
  // A marker a marker file lists (K69: cut out of the points), near the click: its centre, before anything found.
  const listed = [far[0] + 1.2, far[1] - 1, far[2]]
  assert.deepEqual(snapAt(c, far, { listed: [[0, 0, 0], listed] }), { at: listed, kind: 'dot', d: null })
  assert.equal(snapAt(c, far, { listed: [[far[0] + 4, far[1], far[2]]] }), null)
})

test('the part’s axes: a flat made XY with the part above, a point made the origin', () => {
  // The plate turned 30° about x: its top face no longer level.
  const c = rawCloud(plate, { spacing: 0.5, seed: 7, table: null })
  const a = (30 * Math.PI) / 180
  const P = Float32Array.from(c.positions)
  for (let i = 0; i < c.count; i++) {
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    P[3 * i + 1] = y * Math.cos(a) - z * Math.sin(a)
    P[3 * i + 2] = y * Math.sin(a) + z * Math.cos(a)
  }
  const turn = ([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]
  // The flat: a point on the top face; the origin: the plate's corner on it.
  const flat = turn([40, 30, 8])
  const origin = turn([0, 0, 8])
  const r = OPS.place.apply({ ...c, positions: P }, checkStep('place', { flat, origin }))
  const Q = r.cloud.positions
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < c.count; i++) {
    lo = Math.min(lo, Q[3 * i + 2])
    hi = Math.max(hi, Q[3 * i + 2])
  }
  // The top face on z = 0, the plate's 8 mm on the side most of it lies: below it here, so turned over, above.
  assert.ok(lo > -0.1 && Math.abs(hi - 8) < 0.15, `z from ${lo} to ${hi}`)
  assert.ok(Math.abs(r.did.turned - 150) < 0.5 || Math.abs(r.did.turned - 30) < 0.5, `${r.did.turned}°`)
  // The corner at the origin: the point nearest it.
  let best = Infinity
  for (let i = 0; i < c.count; i++) best = Math.min(best, Math.hypot(Q[3 * i], Q[3 * i + 1], Q[3 * i + 2]))
  assert.ok(best < 0.6, `${best} mm from the origin`)
  assert.throws(() => checkStep('place', {}), /a point on the flat/)
})

/** The plate turned 30° about x, then 20° about z: neither face square to the world. */
function turnedPlate() {
  const c = rawCloud(plate, { spacing: 0.5, seed: 7, table: null })
  const a = (30 * Math.PI) / 180
  const b = (20 * Math.PI) / 180
  const turn = ([x, y, z]) => {
    const y1 = y * Math.cos(a) - z * Math.sin(a)
    const z1 = y * Math.sin(a) + z * Math.cos(a)
    return [x * Math.cos(b) - y1 * Math.sin(b), x * Math.sin(b) + y1 * Math.cos(b), z1]
  }
  const P = Float32Array.from(c.positions)
  for (let i = 0; i < c.count; i++) P.set(turn([P[3 * i], P[3 * i + 1], P[3 * i + 2]]), 3 * i)
  return { cloud: { ...c, positions: P }, turn }
}

function boundsOf(cloud) {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  const Q = cloud.positions
  for (let i = 0; i < cloud.count; i++) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], Q[3 * i + a])
    hi[a] = Math.max(hi[a], Q[3 * i + a])
  }
  return { lo, hi }
}

const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) < tol, `${what}: ${v}, wanted ${want}`)

test('3-2-1 (K68): the flat, a side face for the X axis, a corner for the origin', () => {
  const { cloud, turn } = turnedPlate()
  // The top face (the plate below it, so turned over: Z down the plate), the front face y = 0 (the plate behind it:
  // Y into the plate), so X = Y × Z runs along −x; the corner at x = 60 the origin puts the plate on +X.
  const r = OPS.place.apply(cloud, checkStep('place', { flat: turn([30, 20, 8]), line: { flat: turn([30, 0, 4]) }, origin: turn([60, 0, 8]) }))
  const { lo, hi } = boundsOf(r.cloud)
  near(lo[0], 0, 0.3, 'x from')
  near(hi[0], 60, 0.3, 'x to')
  near(lo[1], 0, 0.3, 'y from')
  near(hi[1], 40, 0.3, 'y to')
  near(lo[2], 0, 0.3, 'z from')
  near(hi[2], 8, 0.3, 'z to')
  near(r.did.between, 90, 0.5, 'the faces’ angle')
  assert.equal(r.did.line, 'face')
  // Without the origin: x = 0 where the side face was picked, along the edge.
  const s = OPS.place.apply(cloud, checkStep('place', { flat: turn([30, 20, 8]), line: { flat: turn([30, 0, 4]) } }))
  const b = boundsOf(s.cloud)
  near(b.lo[0], -30, 0.3, 'x from, the pick at 0')
  near(b.lo[1], 0, 0.3, 'y from, the pick at 0')
})

test('3-2-1 (K68): a line by two points along an edge, then the origin', () => {
  const { cloud, turn } = turnedPlate()
  // Along the top front edge, from x = 5 to x = 55 (a little off it, as a click is): X along +x, Z down, so Y along −y.
  const r = OPS.place.apply(cloud, checkStep('place', { flat: turn([30, 20, 8]), line: { from: turn([5, 0.2, 8]), to: turn([55, 0.1, 8]) }, origin: turn([0, 0, 8]) }))
  const { lo, hi } = boundsOf(r.cloud)
  near(lo[0], 0, 0.3, 'x from')
  near(hi[0], 60, 0.3, 'x to')
  near(lo[1], -40, 0.4, 'y from')
  near(hi[1], 0, 0.4, 'y to')
  near(lo[2], 0, 0.3, 'z from')
  near(hi[2], 8, 0.3, 'z to')
  assert.equal(r.did.line, 'points')
  // A line along the flat's normal, or a face parallel to the flat, is refused.
  assert.throws(() => OPS.place.apply(cloud, checkStep('place', { flat: turn([30, 20, 8]), line: { from: turn([30, 0, 8]), to: turn([30, 0, 0]) } })), /too close/)
  assert.throws(() => OPS.place.apply(cloud, checkStep('place', { flat: turn([30, 20, 8]), line: { flat: turn([10, 10, 8]) } })), /nearly parallel/)
  assert.throws(() => checkStep('place', { flat: [0, 0, 0], line: { from: [0, 0, 0] } }), /two points along an edge/)
})
