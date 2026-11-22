// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's details (details.js): chamfers read off the scan's
// edges, threads on round faces, and holes that repeat in a pattern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chamferEdges, chamferSize, cutThreads, holePatterns, patternWords, pattern2d, sketchPatterns, sketchPatternWords, exactPatterns } from '../src/details.js'

const hole = (x, y, r = 3) => ({ dir: [0, 0, 1], start: [x, y, 0], end: [x, y, 10], radius: r })

test('a bolt circle and a row found; holes of other sizes or directions kept apart', () => {
  const circle = [0, 90, 180, 270].map((a) => hole(20 * Math.cos((a * Math.PI) / 180) + 5, 20 * Math.sin((a * Math.PI) / 180), 3.3))
  const row = [0, 12, 24].map((x) => hole(x, 50, 2.5))
  const odd = [hole(80, 80, 1), { ...hole(90, 0, 3.3), dir: [1, 0, 0] }]
  const p = holePatterns([...circle, ...row, ...odd])
  assert.equal(p.length, 2)
  assert.deepEqual(p[0], { kind: 'circular', count: 4, diameter: 6.6, pcd: 40, center: [5, 0, 5], dir: [0, 0, 1] })
  assert.equal(patternWords(p[0]), '4 × Ø6.6 on a Ø40 bolt circle')
  assert.equal(p[1].kind, 'linear')
  assert.equal(patternWords(p[1]), '3 × Ø5 in a row, 12 mm apart')
  // Uneven: no pattern.
  assert.deepEqual(holePatterns([hole(0, 0), hole(10, 0), hole(25, 0)]), [])
})

test('a chamfer at the standard size where the scan agrees, else to 0.05 mm', () => {
  assert.equal(chamferSize({ distance: 0.97, nominal: 1, sigma: 0.03 }), 1)
  assert.equal(chamferSize({ distance: 0.33, nominal: 0.5, sigma: 0.02 }), 0.35)
  assert.equal(chamferSize({ distance: 0 }), null)
})

test('chamfers grouped by size, one that will not build taken off; threads added from the reader, the print form skipped', async () => {
  const calls = []
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_body_fillet_read') return { json: { edges: [{ chamfer: true, distance: 0.98, nominal: 1, sigma: 0.02, mid: [1, 0, 0] }, { chamfer: true, distance: 1.02, nominal: 1, mid: [2, 0, 0] }, { chamfer: true, distance: 0.5, nominal: 0.5, mid: [3, 0, 0] }, { round: true, radius: 2, mid: [4, 0, 0] }] } }
    if (name === 'reverse_feature_add' && args.feature.kind === 'chamfer') return { json: { status: args.feature.distance === 0.5 ? 'failed' : 'ok' } }
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: [{ index: 4, kind: 'cylinder', radius: 3 }, { index: 7, kind: 'cylinder', radius: 2.5 }, { index: 9, kind: 'cylinder', radius: 40 }] }] } }
    if (name === 'reverse_thread_read') return { json: args.axis.face === 4 ? { internal: false, feature: { kind: 'thread', body: 'B', face: 4, standard: 'metric', size: 'M6', chamfer: true } } : { feature: { kind: 'thread', standard: 'print45', size: 'Ø5' } } }
    if (name === 'reverse_feature_add') return { json: { status: 'ok' } }
    return { json: {} }
  }
  const ch = await chamferEdges({ tryCall, body: 'Body' })
  assert.deepEqual(ch, [{ distance: 1, edges: 2, feature: 'Chamfer C1' }])
  assert.ok(calls.some(([n, a]) => n === 'reverse_feature_remove' && a.feature === 'Chamfer C0.5'))
  const th = await cutThreads({ tryCall, body: 'Body' })
  assert.deepEqual(th, [{ size: 'M6', standard: 'metric', face: 4, internal: false, feature: 'Thread M6' }])
  // The Ø80 face was not read.
  assert.ok(!calls.some(([n, a]) => n === 'reverse_thread_read' && a.axis.face === 9))
})

test('surfaces laid out over the scan: kept when they close into a solid, taken off when not', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const removed = []
  const make = (closed) => {
    let made = false
    return async (name, args) => {
      if (name === 'reverse_body_check') return { json: { bodies: made && closed ? [{ name: 'Body X', closed: true }, { name: 'Surfaces body', closed: true, solids: 1 }] : [{ name: 'Body X', closed: true }] } }
      if (name === 'reverse_network_auto') return ((made = true), { json: { closed, layout: { cells: 14 } } })
      if (name === 'reverse_feature_remove') removed.push(args.feature)
      return null
    }
  }
  const scoreOf = async () => ({ withinT: 61.5, rms: 0.2 })
  assert.deepEqual(await surfaceBody({ tryCall: make(true), scoreOf }), { body: 'Surfaces body', feature: 'Surfaces', withinT: 61.5, rms: 0.2, cells: 14 })
  const open = await surfaceBody({ tryCall: make(false), scoreOf })
  assert.equal(open.closed, false)
  assert.match(open.why, /14 cells did not close/)
  assert.deepEqual(removed, ['Surfaces'])
})

test('one thread per axis and size: faces along one shank read once, the face found again after each thread', async () => {
  const { sameAxis } = await import('../src/details.js')
  const shank = (index, z) => ({ index, kind: 'cylinder', radius: 5, axis: [0, 0, 1], center: [0, 0, z] })
  assert.equal(sameAxis(shank(1, 0), shank(2, 30)), true)
  assert.equal(sameAxis(shank(1, 0), { ...shank(2, 0), center: [3, 0, 0] }), false)
  assert.equal(sameAxis(shank(1, 0), { ...shank(2, 0), radius: 4 }), false)
  let added = 0
  const reads = []
  const tryCall = async (name, args) => {
    // After a thread, the shank's faces are numbered anew.
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: added ? [shank(9, 10), shank(10, 20)] : [shank(1, 10), shank(2, 20), shank(3, 30)] }] } }
    if (name === 'reverse_thread_read') return reads.push(args.axis.face), { json: { feature: { kind: 'thread', standard: 'metric', size: 'M10', face: args.axis.face } } }
    if (name === 'reverse_feature_add') return added++, { json: { status: 'ok', face: args.feature.face } }
    return null
  }
  const { cutThreads } = await import('../src/details.js')
  const made = await cutThreads({ tryCall, body: 'B' })
  assert.deepEqual(reads, [1])
  assert.deepEqual(made.map((m) => [m.size, m.face]), [['M10', 1]])
})


// ---- Patterns made exact (A2)
const near2 = (a, b, e = 1e-3) => a.forEach((p, i) => assert.ok(Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < e, `${p} ≉ ${b[i]}`))

test('a 2 × 2 grid of holes (the bench plate’s 64 × 34) is named, as a bolt circle and a row are', () => {
  const grid = [hole(0, 0, 3.3), hole(64, 0, 3.3), hole(0, 34, 3.3), hole(64, 34, 3.3)]
  const [g] = holePatterns(grid)
  assert.equal(g.kind, 'grid')
  assert.equal(patternWords(g), '4 × Ø6.6 in a 2 × 2 grid, 64 × 34 mm')
})

test('points scattered a little about a pattern give its exact places, in their own order', () => {
  // A bolt circle of 6 about (10, 5), Ø50, each a few hundredths off.
  const jit = [0.03, -0.02, 0.01, -0.04, 0.02, 0]
  const circ = [0, 1, 2, 3, 4, 5].map((k) => [10 + 25 * Math.cos(0.3 + (k * Math.PI) / 3) + jit[k], 5 + 25 * Math.sin(0.3 + (k * Math.PI) / 3) - jit[k]])
  const shuffled = [circ[3], circ[0], circ[5], circ[1], circ[4], circ[2]]
  const c = pattern2d(shuffled, 0.2)
  assert.equal(c.kind, 'circular')
  assert.ok(Math.abs(c.radius - 25) < 0.02 && Math.hypot(c.center[0] - 10, c.center[1] - 5) < 0.02)
  near2(c.ideal, [3, 0, 5, 1, 4, 2].map((k) => [10 + 25 * Math.cos(0.3 + (k * Math.PI) / 3), 5 + 25 * Math.sin(0.3 + (k * Math.PI) / 3)]), 0.03)
  // A row and a grid, turned 20°.
  const t = (20 * Math.PI) / 180
  const turn = ([u, v]) => [u * Math.cos(t) - v * Math.sin(t), u * Math.sin(t) + v * Math.cos(t)]
  const row = pattern2d([[0, 0.02], [12.03, 0], [24, -0.01], [35.98, 0]].map(turn), 0.2)
  assert.equal(row.kind, 'linear')
  assert.ok(Math.abs(row.pitch - 12) < 0.02)
  const grid = pattern2d([[0, 0], [64.04, 0], [0, 33.97], [64, 34.02]].map(turn), 0.2)
  assert.equal(grid.kind, 'grid')
  assert.deepEqual([grid.cols, grid.rows], [2, 2])
  assert.ok(Math.abs(grid.pitch - 64) < 0.05 && Math.abs(grid.pitch2 - 34) < 0.05)
  // Not a pattern: uneven, an L, or too far off.
  assert.equal(pattern2d([[0, 0], [10, 0], [25, 0]], 0.2), null)
  assert.equal(pattern2d([[0, 0], [10, 0], [0, 10]], 0.2), null)
  assert.equal(pattern2d([[0, 0], [12, 0.5], [24, 0]], 0.2), null)
})

test('a sketch’s equal circles in a pattern; other circles and lines left alone', () => {
  const entities = [
    { id: 1, kind: 'line', a: [0, 0], b: [80, 0] },
    { id: 10, kind: 'circle', c: [8.02, 8], r: 3.29 },
    { id: 11, kind: 'circle', c: [72, 7.97], r: 3.31 },
    { id: 12, kind: 'circle', c: [7.98, 42.03], r: 3.3 },
    { id: 13, kind: 'circle', c: [72.01, 42], r: 3.3 },
    { id: 14, kind: 'circle', c: [40, 25], r: 10 },
  ]
  const [p] = sketchPatterns(entities, 0.2)
  assert.deepEqual(p.ids, [10, 11, 12, 13])
  assert.equal(p.kind, 'grid')
  assert.ok(Math.abs(p.r - 3.3) < 1e-9)
  // The measured mean, to the hundredth.
  assert.match(sketchPatternWords(p), /^4 × Ø6\.6 in a 2 × 2 grid, 64(\.0\d)? × 34(\.0\d)? mm$/)
})

test('made exact where the part fits as well, else set back as fitted', async () => {
  const entities = [0, 1, 2].map((k) => ({ id: 20 + k, kind: 'circle', c: [k * 12 + (k === 1 ? 0.04 : 0), 0.01 * k], r: 2.5 }))
  const sets = []
  const run = async (scores) => {
    sets.length = 0
    const tryCall = async (name, args) => {
      if (name === 'reverse_feature_list') return { json: { features: [{ kind: 'sketch', name: 'Sketch z', sketch: { entities } }] } }
      if (name === 'reverse_sketch_edit') return sets.push(args.set), { json: {} }
      return null
    }
    let i = 0
    return exactPatterns({ tryCall, sketches: ['Sketch z'], body: 'B', T: 0.1, withinT: 90, score: async () => scores[i++] })
  }
  const kept = await run([90.4])
  assert.equal(kept.length, 1)
  assert.equal(kept[0].words, '3 × Ø5 in a row, 12 mm apart')
  assert.deepEqual(Object.keys(sets[0]), ['20', '21', '22'])
  const back = await run([88])
  assert.equal(back.length, 0)
  assert.equal(sets.length, 2, 'set, then set back')
  assert.deepEqual(sets[1]['21'], { c: [12.04, 0.01], r: 2.5 })
})
