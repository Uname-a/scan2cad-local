// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's details (details.js): chamfers read off the scan's
// edges, threads on round faces, and holes that repeat in a pattern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chamferEdges, chamferSize, cutThreads, holePatterns, patternWords } from '../src/details.js'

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

test('a sheet part flat: every way a skin may face tried, the largest pattern that stretches little exported, the workspace put back', async () => {
  const { flatPattern, FLAT_FACINGS } = await import('../src/details.js')
  assert.equal(FLAT_FACINGS.length, 18)
  const calls = []
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'mesh_flatten') {
      const f = args.region.facing
      // The outer skin of an L: halfway between +X and −Z; straight down, a smaller leg; one stretches too much.
      if (f[0] > 0.7 && f[2] < -0.7) return { json: { pattern: { width: 80, height: 30, area: 2400, holes: [{}, {}] }, distortion: { lengthPercent: 0.4, flipped: 0 } } }
      if (f[2] === -1) return { json: { pattern: { width: 50, height: 30, area: 1500, holes: [] }, distortion: { lengthPercent: 0.1, flipped: 0 } } }
      if (f[0] === 1) return { json: { pattern: { width: 90, height: 40, area: 3600, holes: [] }, distortion: { lengthPercent: 7, flipped: 0 } } }
      return null
    }
    return { json: {} }
  }
  const out = await flatPattern({ tryCall, bounds: { min: [0, 0, 0], max: [50, 30, 30] }, file: 'x_flat.dxf' })
  assert.deepEqual(out, { width: 80, height: 30, area: 2400, holes: 2, stretch: 0.4 })
  const last = calls.filter(([n]) => n === 'mesh_flatten').at(-1)[1].region.facing
  assert.ok(last[0] > 0.7 && last[2] < -0.7)
  assert.deepEqual(calls.at(-2), ['mesh_export_pattern', { format: 'dxf', path: 'x_flat.dxf' }])
  assert.deepEqual(calls.at(-1), ['workspace_set', { workspace: 'reverse' }])
  assert.equal(await flatPattern({ tryCall: async () => null, bounds: { min: [0, 0, 0], max: [1, 1, 1] }, file: 'y' }), null)
})
