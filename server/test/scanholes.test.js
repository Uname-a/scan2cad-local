// SPDX-License-Identifier: AGPL-3.0-only
// Round holes read off the scan for the built-in route: found in any
// direction, once each, with the depth the scan shows; a hole the body
// already has left alone; the holes kept only where the part fits better.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closedRound, fitCircle, hasBore, holeFloors, scanHoles, drillScanHoles } from '../src/scanholes.js'

const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p.slice(0, 3))), normals: Float32Array.from(pts.flatMap((p) => p.slice(3))), count: pts.length })

/** A hole's wall: radius r about the line through c along unit d, from t0 to t1, normals toward the axis. */
function wall(pts, c, d, r, t0, t1, { step = 0.25, da = 4 } = {}) {
  const t = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const e1 = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]]
  const m = Math.hypot(...e1)
  const u = e1.map((v) => v / m)
  const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]
  for (let s = t0; s <= t1; s += step) {
    for (let a = 0; a < 360; a += da) {
      const ca = Math.cos((a * Math.PI) / 180)
      const sa = Math.sin((a * Math.PI) / 180)
      const radial = [0, 1, 2].map((k) => ca * u[k] + sa * w[k])
      pts.push([...[0, 1, 2].map((k) => c[k] + s * d[k] + r * radial[k]), ...radial.map((v) => -v)])
    }
  }
}

/** A 60 × 40 × 6 plate with two Ø6.6 holes along z and a Ø4 hole through a boss, 17° off y. */
function partCloud() {
  const pts = []
  for (let x = -30; x <= 30; x += 0.5) for (let y = -20; y <= 20; y += 0.5) {
    if (Math.hypot(x + 15, y) < 3.3 || Math.hypot(x - 15, y) < 3.3) continue
    pts.push([x, y, 6, 0, 0, 1])
  }
  for (let x = -30; x <= 30; x += 0.5) for (let z = 0; z <= 6; z += 0.5) pts.push([x, -20, z, 0, -1, 0], [x, 20, z, 0, 1, 0])
  for (let y = -20; y <= 20; y += 0.5) for (let z = 0; z <= 6; z += 0.5) pts.push([-30, y, z, -1, 0, 0], [30, y, z, 1, 0, 0])
  wall(pts, [-15, 0, 0], [0, 0, 1], 3.3, 0.1, 5.9)
  wall(pts, [15, 0, 0], [0, 0, 1], 3.3, 0.1, 5.9)
  const a = (17 * Math.PI) / 180
  wall(pts, [0, 0, 20], [Math.sin(a), Math.cos(a), 0], 2, -6, 6)
  return cloudOf(pts)
}

test('a circle fitted to points on it', () => {
  const pts = Array.from({ length: 40 }, (_, i) => [3 + 2 * Math.cos(i / 6), -1 + 2 * Math.sin(i / 6)])
  const f = fitCircle(pts)
  assert.ok(Math.abs(f.c[0] - 3) < 1e-6 && Math.abs(f.c[1] + 1) < 1e-6 && Math.abs(f.r - 2) < 1e-6 && f.rms < 1e-6)
  assert.equal(fitCircle([[0, 0], [1, 1]]), null)
})

test('holes found in any direction, once each, with the depth the scan shows; flat sides are no hole', () => {
  const holes = scanHoles(partCloud())
  assert.equal(holes.length, 3, JSON.stringify(holes.map((h) => [h.dir, h.radius])))
  const along = holes.filter((h) => h.dir[2] === 1)
  assert.equal(along.length, 2, 'the two along z, snapped to the axis')
  for (const h of along) {
    assert.ok(Math.abs(h.radius - 3.3) < 0.02, `${h.radius}`)
    assert.ok(Math.abs(Math.abs(h.start[0]) - 15) < 0.05 && Math.abs(h.start[1]) < 0.05)
    assert.ok(h.start[2] < 0.3 && h.end[2] > 5.7, `${h.start[2]} → ${h.end[2]}`)
  }
  const cross = holes.find((h) => h.dir[2] !== 1)
  assert.ok(Math.abs(cross.radius - 2) < 0.02)
  assert.ok(Math.abs(Math.abs(cross.dir[0]) - Math.sin((17 * Math.PI) / 180)) < 0.02, `${cross.dir}`)
  assert.ok(Math.abs(cross.start[2] - 20) < 0.05)
  assert.deepEqual(scanHoles(null), [])
})

test('a groove open on one side is no hole; a hole seen in part is, round or closed at some depth', () => {
  // Two thirds of a wall, 12 deep: exactly round (a hole seen from one side).
  const arc = (pts, from, to, r = () => 3.6, at = [0, 0]) => {
    for (let z = from; z <= to; z += 0.25) for (let a = 0; a < 250; a += 4) {
      const t = (a * Math.PI) / 180
      pts.push([at[0] + r(t) * Math.cos(t), at[1] + r(t) * Math.sin(t), z, -Math.cos(t), -Math.sin(t), 0])
    }
  }
  const seen = []
  arc(seen, 0, 12)
  assert.equal(scanHoles(cloudOf(seen)).length, 1)
  // The same wall no circle: a groove between teeth.
  const groove = []
  arc(groove, 0, 12, (t) => 3.6 + 0.26 * Math.sin(3 * t))
  assert.equal(scanHoles(cloudOf(groove)).length, 0)
  // And with a ring all round at its mouth: a hole, however worn the rest.
  const worn = []
  arc(worn, 3, 12, (t) => 3.6 + 0.26 * Math.sin(3 * t))
  wall(worn, [0, 0, 0], [0, 0, 1], 3.6, 0, 3)
  assert.equal(scanHoles(cloudOf(worn)).length, 1)
})

test('how much of a slice of a wall is there', () => {
  const ring = []
  wall(ring, [0, 0, 1], [0, 0, 1], 2, 0, 0.5)
  const hole = { start: [0, 0, 0], end: [0, 0, 10], radius: 2 }
  assert.equal(closedRound(cloudOf(ring), hole), 1)
  const half = closedRound(cloudOf(ring.filter(([x]) => x > 0)), hole)
  assert.ok(half > 0.4 && half < 0.6, `${half}`)
  // Points that face out of it are no wall of it.
  assert.equal(closedRound(cloudOf(ring.map((p) => [...p.slice(0, 3), ...p.slice(3).map((v) => -v)])), hole), 0)
})

test('a bore the body has already is told by its face: radius, axis and place', () => {
  const hole = { dir: [0, 0, 1], start: [15, 0, 0], end: [15, 0, 6], radius: 3.3 }
  const face = { kind: 'cylinder', side: 'bore', radius: 3.31, axis: [0, 0, -1], center: [15.1, 0, 3] }
  assert.equal(hasBore([face], hole), true)
  assert.equal(hasBore([{ ...face, center: [-15, 0, 3] }], hole), false, 'another place')
  assert.equal(hasBore([{ ...face, radius: 4 }], hole), false, 'another size')
  assert.equal(hasBore([{ ...face, axis: [1, 0, 0] }], hole), false, 'another direction')
  assert.equal(hasBore([{ ...face, side: 'boss' }], hole), false, 'a boss')
  assert.equal(hasBore(undefined, hole), false)
})

/** An engine that records the calls; the review answers `after`. */
function fakeEngine({ after, faces = [] }) {
  const calls = []
  let id = 0
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'reverse_body_describe') return { json: { bodies: [{ faceList: faces }] } }
    if (tool === 'element_construct') return { json: { element: { id: ++id } } }
    if (tool === 'reverse_feature_add') return { json: { status: 'ok' } }
    // The comparison's answer: `after` of every 1000 scan points within, 200 of them too far to read.
    if (tool === 'reverse_body_compare') return { json: { read: 800, within: 10 * after, rms: 0.05, far: { count: 200, inside: { count: 50 }, outside: { count: 150 } } } }
    return { json: {} }
  }
  return { calls, tryCall }
}

test('the holes the body lacks drilled as deep as the scan shows them, and kept where the part fits better', async () => {
  const cloud = partCloud()
  // One of the z holes is on the body already.
  const faces = [{ kind: 'cylinder', side: 'bore', radius: 3.3, axis: [0, 0, 1], center: [-15, 0, 3] }]
  const e = fakeEngine({ after: 99, faces })
  const lines = []
  const r = await drillScanHoles({ cloud, body: 'Body x', T: 0.1, withinT: 90, tryCall: e.tryCall, log: (m) => lines.push(m) })
  assert.equal(r.found, 3)
  assert.equal(r.drilled, 2)
  assert.equal(r.kept, true)
  assert.equal(r.withinT, 99)
  const drilled = e.calls.filter(([t, a]) => t === 'reverse_feature_add' && a.feature.kind === 'hole').map(([, a]) => a.feature)
  assert.equal(drilled.length, 2)
  const z = drilled.find((f) => Math.abs(f.radius - 3.3) < 0.02)
  // Half the wall's length and 0.6 mm more each way: through the 6 mm plate.
  assert.ok(z.depth > 3.3 && z.depth < 3.7, `${z.depth}`)
  assert.equal(z.body, 'Body x')
  assert.match(lines.at(-1), /Drilled 2 holes read off the scan \(Ø.*\): 99% within ±0\.1 mm \(was 90%\)/)
  assert.ok(!e.calls.some(([t]) => t === 'reverse_feature_remove'))
})

test('holes that leave the part further from the scan are taken off again', async () => {
  const e = fakeEngine({ after: 80 })
  const lines = []
  const r = await drillScanHoles({ cloud: partCloud(), body: 'Body x', T: 0.1, withinT: 90, tryCall: e.tryCall, log: (m) => lines.push(m) })
  assert.equal(r.kept, false)
  assert.equal(r.withinT, 90)
  assert.equal(e.calls.filter(([t]) => t === 'reverse_feature_remove').length, 3)
  assert.match(lines.at(-1), /left off: the part came out further from the scan with them \(80% against 90%\)/)
  // No holes in the scan: nothing asked of the engine.
  const none = fakeEngine({ after: 0 })
  assert.equal(await drillScanHoles({ cloud: cloudOf([[0, 0, 0, 0, 0, 1]]), body: 'B', T: 0.1, withinT: 50, tryCall: none.tryCall }), null)
  assert.equal(none.calls.length, 0)
})

test('the report names the holes drilled, or why they were left off', async () => {
  const { renderReport } = await import('../src/report.js')
  const base = { name: 'p', status: 'not_done', route: 'profile', prep: [], warnings: [], tolerance: { T: 0.1 }, review: {} }
  const kept = renderReport({ ...base, profile: { options: [{ label: 'X', withinT: 95.4 }], kept: 'X', holes: { found: 4, drilled: 2, kept: true, withinT: 99.9, holes: [{ diameter: 5.5 }, { diameter: 5.483 }] } } })
  assert.match(kept, /Holes read off the scan and drilled as deep as it shows them: Ø5\.5, Ø5\.48 — 99\.9 % within ±T after\./)
  const off = renderReport({ ...base, profile: { options: [], kept: 'X', holes: { found: 1, drilled: 1, kept: false, withinT: 90, holes: [{ diameter: 4 }] } } })
  assert.match(off, /Holes read off the scan \(Ø4\) left off: the part fitted the scan less well with them\./)
})

test('a blind hole is drilled to the floor the scan shows, a through one on past the part: neither short of its mouth nor through its floor', async () => {
  // Two Ø6 holes in a plate 10 thick, down from its top: one 6 deep on a floor, one through.
  const disc = (n, x, z) => Array.from({ length: n }, (_, k) => {
    const [r, a] = [3 * Math.sqrt((k + 0.5) / n), k * 2.399963]
    return [x + r * Math.cos(a), r * Math.sin(a), z, 0, 0, 1]
  })
  const wall = (x, from, to) => Array.from({ length: 1500 }, (_, k) => {
    const a = k * 2.399963
    return [x + 3 * Math.cos(a), 3 * Math.sin(a), from + ((to - from) * (k + 0.5)) / 1500, -Math.cos(a), -Math.sin(a), 0]
  })
  const cloud = cloudOf([...disc(300, 0, 4), ...wall(0, 4.2, 9.8), ...wall(20, 0.2, 9.8)])
  const at = (x, start, end) => ({ dir: [0, 0, 1], start: [x, 0, start], end: [x, 0, end], radius: 3 })
  const [blind, through] = [at(0, 4.2, 9.8), at(20, 0.2, 9.8)]
  const floors = holeFloors(cloud, blind)
  assert.ok(Math.abs(floors[0] - 0.2) < 0.02 && floors[1] === null, JSON.stringify(floors))
  assert.equal(holeFloors(cloud, through), null)
  const e = fakeEngine({ after: 99 })
  // The holes run up, and so do the rays: into the plate at 0 and out of it at 10.
  const tryCall = (tool, args) => (tool === 'reverse_body_probe' ? { json: { rays: args.rays.map((r) => ({ hits: [{ t: -r.from[2], way: 'enter' }, { t: 10 - r.from[2], way: 'leave' }] })) } } : e.tryCall(tool, args))
  await drillScanHoles({ cloud, holes: [{ ...blind, floors }, through], body: 'B', T: 0.1, withinT: 90, tryCall })
  const depths = e.calls.filter(([t, a]) => t === 'reverse_feature_add' && a.feature.kind === 'hole').map(([, a]) => 2 * a.feature.depth)
  // From its floor at 4 to half a millimetre past the top at 10; and half a millimetre past both faces.
  assert.deepEqual(depths.map((d) => Number(d.toFixed(1))), [6.5, 11])
})
