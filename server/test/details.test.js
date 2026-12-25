// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's details (details.js): chamfers read off the scan's
// edges, threads on round faces, and holes that repeat in a pattern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BEVEL_GAIN, chamferEdges, chamferSize, cutThreads, drilledPatternItems, holePatternFeatures, holePatternPlan, holePatterns, patternLayout, patternWords, pattern2d, sketchPatternItems, sketchPatterns, sketchPatternWords, exactPatterns, readBevels, roundsOrBevels, threadPart, threadSure, worthFinishing } from '../src/details.js'

const hole = (x, y, r = 3) => ({ dir: [0, 0, 1], start: [x, y, 0], end: [x, y, 10], radius: r })

test('a bolt circle and a row found; holes of other sizes or directions kept apart', () => {
  const circle = [0, 90, 180, 270].map((a) => hole(20 * Math.cos((a * Math.PI) / 180) + 5, 20 * Math.sin((a * Math.PI) / 180), 3.3))
  const row = [0, 12, 24].map((x) => hole(x, 50, 2.5))
  const odd = [hole(80, 80, 1), { ...hole(90, 0, 3.3), dir: [1, 0, 0] }]
  const p = holePatterns([...circle, ...row, ...odd])
  assert.equal(p.length, 2)
  assert.deepEqual(p[0], { kind: 'circular', count: 4, diameter: 6.6, pcd: 40, center: [5, 0, 5], dir: [0, 0, 1], members: [0, 1, 2, 3] })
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
    if (name === 'reverse_body_fillet_read') return { json: { edges: [{ chamfer: true, distance: 0.98, nominal: 1, sigma: 0.02, mid: [1, 0, 0] }, { chamfer: true, distance: 1.02, nominal: 1, mid: [2, 0, 0] }, { chamfer: true, distance: 0.5, nominal: 0.5, mid: [3, 0, 0] }, { round: true, radius: 2, mid: [4, 0, 0] }, { chamfer: true, distance: 1, nominal: 1, inside: true, mid: [5, 0, 0] }] } }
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
  assert.deepEqual(th.map(({ at, ...t }) => (assert.ok(at), t)), [{ size: 'M6', standard: 'metric', face: 4, internal: false, feature: 'Thread M6' }])
  // The Ø80 face was not read.
  assert.ok(!calls.some(([n, a]) => n === 'reverse_thread_read' && a.axis.face === 9))
})

test('an edge read as a round and as a bevel: built both ways, the one that fits the scan better kept', async () => {
  const bevels = [{ mid: [1, 0, 0], distance: 1.5 }, { mid: [2, 0, 0], distance: 1.5 }]
  const go = async ({ as = 92.5, read = [[1, 0, 0], [9, 0, 0]], rounds = [{ radius: 2.5 }], checkpoint = 7, of = bevels } = {}) => {
    const runs = []
    const restored = []
    const said = []
    const tryCall = async (name, args) => {
      if (name === 'history_checkpoint') return { json: { checkpoint } }
      if (name === 'history_restore') return (restored.push(args.checkpoint), { json: {} })
      return null
    }
    const run = async (skip) => {
      const bevelled = read.filter((m) => skip(m)).length
      runs.push(bevelled)
      return bevelled ? { read: read.filter((m) => !skip(m)), rounds: [], chamfers: [{ distance: 1.5 }], withinT: as } : { read, rounds, chamfers: [], withinT: 88.3 }
    }
    const got = await roundsOrBevels({ tryCall, bevels: of, run, log: (m) => said.push(m) })
    return { got, runs, restored, said }
  }
  // The bevels fit better: kept, the other edge still a round's to take.
  const a = await go()
  assert.equal(a.got.withinT, 92.5)
  assert.deepEqual([a.runs, a.restored], [[0, 1], [7]])
  assert.match(a.said[0], /^1 edge read as a round and as a bevel: bevelled, 92\.5% .* against 88\.3%/)
  // Not by enough: the rounds again, as they were.
  const b = await go({ as: 88.3 + BEVEL_GAIN / 2 })
  assert.equal(b.got.withinT, 88.3)
  assert.deepEqual([b.runs, b.restored, b.said], [[0, 1, 0], [7, 7], []])
  // No edge is both, no round was built, no bevel is read, or the engine keeps no mark: once, as ever.
  for (const opts of [{ read: [[9, 0, 0]] }, { rounds: [] }, { of: [] }, { checkpoint: null }]) {
    const c = await go(opts)
    assert.deepEqual([c.runs, c.restored], [[0], []], JSON.stringify(opts))
  }
})

test('rounds after all: what built is put back as it was asked for, nothing read or tried again; tried over only where it will not', async () => {
  const bevels = [{ mid: [1, 0, 0], distance: 1.5 }]
  const built = [{ kind: 'fillet', name: 'Round R2', body: 'B', radius: 2, edges: [{ through: { at: [1, 0, 0] } }] }, { kind: 'chamfer', name: 'Chamfer C1', body: 'B', distance: 1, skipFailing: true, edges: [{ through: { at: [9, 0, 0] } }] }]
  const go = async (answer = () => ({ json: { status: 'ok' } })) => {
    const calls = []
    const said = []
    const tryCall = async (name, args) => {
      calls.push(name === 'reverse_feature_add' ? args.feature : name)
      if (name === 'history_checkpoint') return { json: { checkpoint: 7 } }
      if (name === 'reverse_feature_add') return answer(args.feature)
      return { json: {} }
    }
    const runs = []
    const run = async (skip) => {
      runs.push(skip([1, 0, 0]))
      return skip([1, 0, 0]) ? { read: [], rounds: [], chamfers: [], withinT: 23.7, built: [] } : { read: [[1, 0, 0]], rounds: [{ radius: 2 }], chamfers: [{ distance: 1 }], withinT: 23.7, built }
    }
    return { got: await roundsOrBevels({ tryCall, bevels, run, log: (m) => said.push(m) }), calls, runs, said }
  }
  const a = await go()
  assert.deepEqual(a.runs, [false, true])
  assert.deepEqual(a.calls, ['history_checkpoint', 'history_restore', 'history_restore', ...built])
  assert.deepEqual([a.got.withinT, a.got.rounds, a.got.chamfers], [23.7, [{ radius: 2 }], [{ distance: 1 }]])
  assert.match(a.said[0], /^1 edge read as a round and as a bevel: .* no better \(23\.7% against 23\.7%\), so .* put back as first built$/)
  // One that will not build this time, or is refused: the part as it was, and the whole of it tried over.
  for (const bad of [{ json: { status: 'failed' } }, null]) {
    const b = await go((f) => (f.kind === 'chamfer' ? bad : { json: { status: 'ok' } }))
    assert.deepEqual(b.runs, [false, true, false])
    assert.equal(b.calls.filter((c) => c === 'history_restore').length, 3)
    assert.equal(b.got.withinT, 23.7)
    assert.deepEqual(b.said, [])
  }
})

test('the finishing steps are left out only where the part misses the scan: the parts they were measured on', () => {
  // As kept, on the 24 December 2026 runs. Nothing gained: a freeform Revo mesh, a moulded cap, none within reach.
  for (const at of [23.7, 2.4, 0]) assert.equal(worthFinishing(at), false, String(at))
  // Gained, or as good: a broken gear (40.9 to 53.5), a screw, a phone mount (73.6 to 85.2), the fridge bracket, the block (85.1 to 92.7), the plate.
  for (const at of [40.9, 48.4, 73.6, 84.7, 85.1, 99.4]) assert.equal(worthFinishing(at), true, String(at))
  // A part whose fit could not be read is not one that fits.
  assert.equal(worthFinishing(undefined), false)
})

test('the chamfers that built handed on as they were asked for, one that did not left out', async () => {
  const edges = [{ chamfer: true, distance: 1, nominal: 1, mid: [1, 0, 0] }, { chamfer: true, distance: 0.5, nominal: 0.5, mid: [3, 0, 0] }]
  const asked = []
  const tryCall = async (name, args) => {
    if (name === 'reverse_body_fillet_read') return { json: { edges } }
    if (name !== 'reverse_feature_add') return { json: {} }
    asked.push(args.feature)
    return { json: { status: args.feature.distance === 0.5 ? 'failed' : 'ok' } }
  }
  const built = []
  await chamferEdges({ tryCall, body: 'B', built })
  assert.equal(asked.length, 2)
  assert.deepEqual(built, asked.slice(0, 1))
})

test('the bevels read: outside edges with a size, those left out left out', async () => {
  const edges = [{ chamfer: true, distance: 1.52, nominal: 1.5, mid: [1, 0, 0] }, { chamfer: true, distance: 1, inside: true, mid: [2, 0, 0] }, { round: true, radius: 2, mid: [3, 0, 0] }, { chamfer: true, distance: 1, mid: [4, 0, 0] }, { chamfer: true, distance: 0, mid: [5, 0, 0] }]
  const got = await readBevels({ tryCall: async () => ({ json: { edges } }), body: 'B', skip: (m) => m[0] === 4 })
  assert.deepEqual(got, [{ mid: [1, 0, 0], distance: 1.5 }])
  assert.deepEqual(await readBevels({ tryCall: async () => null, body: 'B' }), [])
})

/** A thread's reading: a wall 25 long about its middle, plain where plain(z) gives a radius, its teeth's middle elsewhere. */
const threadRead = (plain = () => null, over = {}) => {
  const profile = []
  let k = 0
  for (let z = -12.4; z <= 12.4; z += 0.125) profile.push({ z, r: plain(z) ?? 4.57 + 0.12 * Math.sin(2.1 * k++) })
  return { axis: { length: 25 }, pitch: 1.5, depth: 0.8, internal: false, threaded: [-8.5, 12.4], radius: { low: 4.15, high: 4.95 }, profile, ...over }
}

test('a thread along part of its face: the plain shank under a head left plain', () => {
  const inStep = { feature: { phase: 0.3 } }
  // Plain Ø10 to 7.5 below the middle: the thread is the 20 above it, to the far end.
  const p = threadPart(threadRead((z) => (z < -7.5 ? 5 : null), inStep))
  assert.equal(p.start, 0)
  assert.ok(Math.abs(p.length - 20) < 0.15, `${p.length}`)
  // Plain at the far end: counted from there; it winds from the face's own end, phase or none.
  const q = threadPart(threadRead((z) => (z > 7.5 ? 5 : null), { threaded: [-12.4, 8.5] }))
  assert.ok(Math.abs(q.start - 5) < 0.15 && Math.abs(q.length - 20) < 0.15 && q.start + q.length <= 25, JSON.stringify(q))
  // At both.
  const both = threadPart(threadRead((z) => (Math.abs(z) > 7.5 ? 5 : null), { threaded: [-8.5, 8.5], ...inStep }))
  assert.ok(Math.abs(both.start - 5) < 0.15 && Math.abs(both.length - 15) < 0.25, JSON.stringify(both))
  // A bore's plain part, at its tap drill: the crests'.
  assert.ok(Math.abs(threadPart(threadRead((z) => (z < -7.5 ? 4.15 : null), { internal: true, ...inStep })).length - 20) < 0.15)
  // No phase read: that end is the thread's, as ever.
  assert.equal(threadPart(threadRead((z) => (z < -7.5 ? 5 : null))), null)
  assert.equal(threadPart(threadRead((z) => (z < -7.5 ? 5 : null), { feature: {} })), null)
})

test('a thread on all of its face, or an end that is no plain wall, is cut on all of it', () => {
  const of = (plain, over) => threadPart(threadRead(plain, { feature: { phase: 0.3 }, ...over }))
  assert.equal(of(), null)
  // A run-out under a pitch and a half; a chamfer's slope; a step down to another size.
  assert.equal(of((z) => (z < -11 ? 5 : null)), null)
  assert.equal(of((z) => (z > 10 ? 4.9 - 0.4 * (z - 10) : null)), null)
  assert.equal(of((z) => (z < -7.5 ? 4 : null)), null)
  // Plain but for two turns, a wall in several faces, or no profile to read.
  assert.equal(of((z) => (z < 10 ? 5 : null)), null)
  assert.equal(of((z) => (z < -7.5 ? 5 : null), { face: { length: 12 }, run: { faces: [1, 2], length: 25 } }), null)
  // Its own end cap in the run: still the whole wall.
  assert.ok(of((z) => (z < -7.5 ? 5 : null), { face: { length: 25 }, run: { faces: [1, 2], length: 25 } }))
  for (const none of [null, {}, threadRead(undefined, { profile: [] }), threadRead(undefined, { pitch: null })]) assert.equal(threadPart(none), null)
})

test('a thread is one whose teeth stand up and whose turn is sure: a faceted wall that repeats is none', () => {
  assert.equal(threadSure({ contrast: 0.776, basicDepth: 0.809, handConfidence: 0.979, phaseAgree: 0.944 }), true)
  // The M12 charger's round slivers, which carry no thread.
  for (const r of [{ contrast: 0.0499, basicDepth: 0.335, handConfidence: 0.247, phaseAgree: 0.472 }, { contrast: 0.06, basicDepth: 0.332, handConfidence: 0.137, phaseAgree: 0.387 }, { contrast: 0.0737, basicDepth: 0.681, handConfidence: 0.078 }]) assert.equal(threadSure(r), false)
  // A worn thread, its hand not sure but its helix; teeth that stand with neither; a reading without the figures.
  assert.equal(threadSure({ contrast: 0.3, basicDepth: 0.809, handConfidence: 0.2, phaseAgree: 0.6 }), true)
  assert.equal(threadSure({ contrast: 0.6, basicDepth: 0.809, handConfidence: 0.1, phaseAgree: 0.2 }), false)
  assert.equal(threadSure({}), true)
})

test('the part of the face and the phase go to the thread feature; where it will not build, the whole face', async () => {
  const go = async (bad) => {
    const added = []
    const tryCall = async (name, args) => {
      if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: [{ index: 4, kind: 'cylinder', radius: 5 }] }] } }
      if (name === 'reverse_thread_read') return { json: threadRead((z) => (z < -7.5 ? 5 : null), { feature: { kind: 'thread', standard: 'metric', size: 'M10', phase: 0.98, chamfer: true } }) }
      if (name === 'reverse_feature_add') return (added.push(args.feature), { json: { status: bad && args.feature.length ? 'failed' : 'ok' } })
      return { json: {} }
    }
    return { made: await cutThreads({ tryCall, body: 'B' }), added }
  }
  const a = await go(false)
  assert.deepEqual([a.added.length, a.added[0].start, a.added[0].phase, a.made[0].length], [1, 0, 0.98, a.added[0].length])
  const b = await go(true)
  assert.equal(b.added.length, 2)
  assert.ok(!('length' in b.added[1]) && !('length' in b.made[0]) && b.made[0].size === 'M10')
})

test('surfaces laid out over the scan: kept when they close into a solid, taken off when not', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const removed = []
  const make = (closed, layout = { cells: 14 }) => {
    let made = false
    return async (name, args) => {
      if (name === 'reverse_body_check') return { json: { bodies: made && closed ? [{ name: 'Body X', closed: true }, { name: 'Surfaces body', closed: true, solids: 1 }] : [{ name: 'Body X', closed: true }] } }
      if (name === 'reverse_network_auto') return ((made = true), { json: { closed: closed && args.mode === 'organic', layout } })
      if (name === 'reverse_feature_remove') removed.push(args.feature)
      return null
    }
  }
  const scoreOf = async () => ({ withinT: 61.5, rms: 0.2 })
  assert.deepEqual(await surfaceBody({ tryCall: make(true), scoreOf }), { body: 'Surfaces body', feature: 'Surfaces', withinT: 61.5, rms: 0.2, cells: 14 })
  const open = await surfaceBody({ tryCall: make(false), scoreOf })
  assert.equal(open.closed, false)
  assert.match(open.why, /14 cells did not close/)
  // Over an even net, where the creases leave a gap: patches, not cells.
  const said = []
  const even = { even: 'mechanical', patches: 320 }
  assert.equal((await surfaceBody({ tryCall: make(true, even), scoreOf, log: (m) => said.push(m) })).cells, 320)
  assert.match(said[0], /in 320 patches, sewn/)
  assert.match((await surfaceBody({ tryCall: make(false, even), scoreOf })).why, /320 patches did not close/)
  assert.deepEqual(removed, ['Surfaces', 'Surfaces'])
})

test('a surface body the engine stopped at its time limit is taken off: the whole scan’s, then the network’s (SR10)', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const { SURFACE_LIMIT_S } = await import('../src/rounds.js')
  const calls = []
  const left = new Set()
  // Every surface call past its limit: it fails, the feature left in the tree suppressed. No closed cut for slabs.
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'reverse_freeform_body' || name === 'reverse_network_auto') return (left.add(args.name), null)
    if (name === 'reverse_feature_list') return { json: { features: [...left].map((n) => ({ name: n, status: 'suppressed' })) } }
    if (name === 'reverse_feature_remove') return (left.delete(args.feature), { json: {} })
    if (name === 'reverse_section_stack') return { json: { levels: [] } }
    if (name === 'reverse_body_check') return { json: { bodies: [] } }
    return null
  }
  const said = []
  const got = await surfaceBody({ tryCall, scoreOf: async () => ({}), T: 0.1, at: [0, 0, 5], bounds: { min: [0, 0, 0], max: [10, 10, 10] }, log: (m) => said.push(m) })
  assert.deepEqual(got, { closed: false, why: `its network did not build within ${SURFACE_LIMIT_S} s` })
  for (const tool of ['reverse_freeform_body', 'reverse_network_auto']) assert.equal(calls.find(([n]) => n === tool)[1].limit, SURFACE_LIMIT_S)
  assert.deepEqual(calls.filter(([n]) => n === 'reverse_feature_remove').map(([, a]) => a.feature), ['Surfaces', 'Surfaces'])
  assert.equal(left.size, 0, 'nothing left suppressed in the tree')
  assert.equal(said.filter((m) => /did not build within/.test(m)).length, 2)
})

test('surfaces are tried well past the route’s reach: a best profile of 22 % does not decide it', async () => {
  const { surfacesTry } = await import('../src/details.js')
  const { ROUTE_REACH } = await import('../src/profile.js')
  assert.deepEqual(surfacesTry(ROUTE_REACH - 0.1), { gain: 0, budgetMs: Infinity })
  // The Revo capture: 22.2 % by its best profile, 83 by its surfaces.
  assert.deepEqual(surfacesTry(ROUTE_REACH), { gain: 0, budgetMs: 1080000 })
  for (const [fits, gain] of [[22.2, 0.55], [48.7, 7.175], [59.9, 9.975]]) assert.ok(Math.abs(surfacesTry(fits).gain - gain) < 1e-9, String(fits))
  assert.equal(surfacesTry(60), null)
})

test('surfaces tried beside profiles that fit: every call within what the whole of it has left, and no more begun past it', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const run = async (took) => {
    const calls = []
    let t = 0
    const tryCall = async (name, args) => {
      if (name === 'reverse_freeform_body' || name === 'reverse_network_auto') (calls.push([name, args.limit]), (t += 1000 * took))
      if (name === 'reverse_section_stack') return { json: { levels: [] } }
      return null
    }
    const said = []
    const got = await surfaceBody({ tryCall, scoreOf: async () => ({}), at: [0, 0, 5], bounds: { min: [0, 0, 0], max: [10, 10, 10] }, log: (m) => said.push(m), now: () => t, budgetMs: 4 * 60 * 1000 })
    assert.equal(got.closed, false)
    return { calls, why: got.why, said }
  }
  assert.deepEqual((await run(170)).calls, [['reverse_freeform_body', 180], ['reverse_network_auto', 70]])
  const out = await run(241)
  assert.deepEqual(out.calls, [['reverse_freeform_body', 180]])
  assert.equal(out.why, 'the 4 minutes for it ran out')
  assert.deepEqual(out.said, ['Surfaces laid out over the scan: the 4 minutes for it ran out; left off'])
})

test('a slab is given what the slabs have left, never more than a surface body’s limit', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const { SURFACE_LIMIT_S } = await import('../src/rounds.js')
  const limits = []
  let t = 0
  const tryCall = async (name, args) => {
    if (name === 'reverse_section_stack') return { json: { levels: args.offsets.map((offset) => ({ offset, chains: args.plane === 'XY' ? [{ closed: true }] : [] })) } }
    if (name === 'scan_query') return { json: { points: [[0, 0, (args.box.min[2] + args.box.max[2]) / 2]] } }
    if (name === 'reverse_freeform_body') {
      if (!args.planes) return null
      limits.push(args.limit)
      t += 10 * 60 * 1000 // each slab ten minutes
      return { json: { closed: true, valid: true, faces: 4 } }
    }
    if (name === 'reverse_feature_add') return { json: { status: 'ok' } }
    return null
  }
  await surfaceBody({ tryCall, scoreOf: async () => ({ withinT: 50 }), T: 0.1, at: [0, 0, 65], bounds: { min: [-5, -5, 0], max: [5, 5, 130] }, now: () => t })
  // 12 minutes for the slabs: the first given the most a body may take, the second the two minutes left.
  assert.deepEqual(limits, [SURFACE_LIMIT_S, 120])
})

test('a freeform body refused whole is made in slabs cut where sections close, a refused slab cut again, the slabs joined', async () => {
  const { surfaceBody } = await import('../src/details.js')
  // A cover 148 across X, 130 along Z, a window through it between Z 7 and 18: a slab holding it whole is refused. Its
  // sections across X are open (a patch not scanned), across Y missing, across Z closed: so Z, though not the longest.
  const bounds = { min: [-74, -41, 0], max: [74, 41, 130] }
  const run = async ({ joins = true, several = 0 } = {}) => {
    const fits = []
    const removed = []
    let added = null
    const tryCall = async (name, args) => {
      if (name === 'reverse_section_stack') return { json: { levels: args.offsets.map((offset) => ({ offset, chains: args.plane === 'YZ' ? [{ closed: false }] : args.plane === 'XY' ? [{ closed: true }, { closed: true }] : [] })) } }
      if (name === 'scan_query') return { json: { points: [[0, 30, (args.box.min[2] + args.box.max[2]) / 2]] } }
      if (name === 'reverse_freeform_body') {
        if (!args.planes) return null // the whole scan: refused, a hole through it
        const zs = args.planes.map((p) => p.point[2])
        const [a, b] = [args.planes.find((p) => p.normal[2] > 0)?.point[2] ?? 0, args.planes.find((p) => p.normal[2] < 0)?.point[2] ?? 130]
        fits.push({ name: args.name, a, b, zs, sink: args.sink })
        if (a < 7 && b > 18) return null
        return { json: { closed: true, valid: true, faces: 10 } }
      }
      if (name === 'reverse_feature_add') return ((added = args.feature), joins ? { json: { status: 'ok' } } : null)
      if (name === 'reverse_feature_remove') removed.push(args.feature)
      return null
    }
    const scoreOf = async () => ({ withinT: 63.6, rms: 0.35, ...(several ? { several } : {}) })
    return { got: await surfaceBody({ tryCall, scoreOf, T: 0.1, at: [0, 0, 65], bounds }), fits, removed, added }
  }
  const { got, fits, added } = await run()
  // Every cut at a sampled section (130 / 33 apart), across Z; the slabs made run end to end over the part, none holding the window.
  const step = 130 / 33
  for (const f of fits) for (const z of f.zs) assert.ok(Math.abs(z / step - Math.round(z / step)) < 0.01, `${z} is a sampled section`)
  const made = fits.filter((f) => !(f.a < 7 && f.b > 18)).sort((p, q) => p.a - q.a)
  assert.equal(made[0].a, 0)
  assert.equal(made.at(-1).b, 130)
  for (let i = 1; i < made.length; i++) assert.equal(made[i].a, made[i - 1].b)
  // The window's slab was refused and cut again; the part's own ends get no plane; each cut is sunk half a millimetre.
  assert.ok(fits.length > made.length)
  assert.equal(made[0].zs.length, 1)
  assert.equal(made.at(-1).sink, 0.5)
  const names = made.map((_, i) => `Surfaces ${i + 1}`)
  assert.deepEqual(added, { kind: 'boolean', name: 'Surfaces', op: 'join', body: 'Surfaces 1', tool: names.slice(1) })
  assert.deepEqual(got, { body: 'Surfaces', feature: 'Surfaces', features: ['Surfaces', ...names], withinT: 63.6, rms: 0.35, cells: 10 * made.length, slabs: made.length })
  // Joined into several solids: every slab taken off again.
  const split = await run({ several: 2 })
  assert.equal(split.got.closed, false)
  assert.deepEqual(split.removed, ['Surfaces', ...names])
  // Would not join: the slabs taken off, and on to the laid-out network.
  const apart = await run({ joins: false })
  assert.deepEqual(apart.removed.slice(0, names.length), names)
  assert.equal(apart.got.closed, false)
})

test('a whole body that follows the scan loosely is held against the same scan in slabs, and the better of the two stays', async () => {
  const { surfaceBody } = await import('../src/details.js')
  const run = async ({ whole, slabs, late = false, several = 0, against }) => {
    const there = new Set()
    let t = 0
    const tryCall = async (name, args) => {
      if (name === 'reverse_section_stack') return { json: { levels: args.offsets.map((offset) => ({ offset, chains: args.plane === 'XY' ? [{ closed: true }] : [] })) } }
      if (name === 'scan_query') return { json: { points: [[0, 0, (args.box.min[2] + args.box.max[2]) / 2]] } }
      if (name === 'reverse_freeform_body') return (there.add(args.name), late && (t += 9 * 60 * 1000), { json: { closed: true, valid: true, faces: args.planes ? 10 : 22 } })
      if (name === 'reverse_feature_add') return (there.add(args.feature.name), { json: { status: 'ok' } })
      if (name === 'reverse_feature_remove') return (there.delete(args.feature), { json: {} })
      return null
    }
    const scoreOf = async (name) => (name === 'Surfaces' ? { withinT: whole, rms: 0.2 } : { withinT: slabs, rms: 0.1, ...(several ? { several } : {}) })
    const got = await surfaceBody({ tryCall, scoreOf, at: [0, 0, 65], bounds: { min: [-5, -5, 0], max: [5, 5, 130] }, now: () => t, budgetMs: 12 * 60 * 1000, against })
    return { got, there: [...there].sort() }
  }
  const pieces = ['Surfaces in slabs', 'Surfaces in slabs 1', 'Surfaces in slabs 2']
  const better = await run({ whole: 74.7, slabs: 83.4 })
  assert.deepEqual(better.got, { body: pieces[0], feature: pieces[0], features: pieces, withinT: 83.4, rms: 0.1, cells: 20, slabs: 2 })
  assert.deepEqual(better.there, pieces, 'the whole one is taken off')
  const one = { body: 'Surfaces', feature: 'Surfaces', withinT: 74.7, rms: 0.2, cells: 22 }
  // The slabs no better, out of time, or several solids: the whole one stays, and nothing of theirs.
  for (const as of [{ slabs: 70 }, { slabs: 83.4, late: true }, { slabs: 83.4, several: 2 }]) {
    const kept = await run({ whole: 74.7, ...as })
    assert.deepEqual(kept.got, one, JSON.stringify(as))
    assert.deepEqual(kept.there, ['Surfaces'], JSON.stringify(as))
  }
  // Close enough: no slabs made at all.
  assert.equal((await run({ whole: 90, slabs: 99 })).got.withinT, 90)
  // Nor where the whole is not to be kept over the profiles; where it is, they are.
  assert.equal((await run({ whole: 55, slabs: 70, against: 55.9 })).got.withinT, 55)
  assert.equal((await run({ whole: 74.7, slabs: 83.4, against: 22.75 })).got.withinT, 83.4)
})

test('cuts only where every chain of the section closes; no axis with one, no slabs', async () => {
  const { closedCuts } = await import('../src/details.js')
  const bounds = { min: [0, 0, 0], max: [100, 50, 50] }
  const tryCall = async (name, args) => ({ json: { levels: args.offsets.map((offset) => ({ offset, chains: args.plane === 'XZ' && offset > 20 ? [{ closed: true }] : [{ closed: true }, { closed: false }] })) } })
  const got = await closedCuts({ tryCall, bounds })
  assert.equal(got.axis, 1)
  assert.ok(got.at.length > 0 && got.at.every((y) => y > 20))
  assert.equal(await closedCuts({ tryCall: async () => null, bounds }), null)
})

test('the brief says where cuts close, axis by axis, as ranges', async () => {
  const { cutsNote } = await import('../src/details.js')
  // The cap: across X open over the patch the scanner missed, across Z all but the clip's end.
  const note = cutsNote({ axis: 2, at: [], axes: [{ axis: 0, at: [-70, -65, -60, -5, 0, 5, 10], step: 5 }, { axis: 1, at: [], step: 2.5 }, { axis: 2, at: [2, 5, 14, 17, 20], step: 3 }] })
  assert.match(note, /across X at -70 to -60, -5 to 10 mm; across Y nowhere; across Z at 2 to 5, 14 to 20 mm\. Slab along Z\./)
  assert.equal(cutsNote(null), '')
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

// ---- Hole patterns as features (ROADMAP A2).

test('a pattern laid out from its first hole: a grid from its lowest corner, a circle from any hole', () => {
  const grid = { kind: 'grid', count: 4, cols: 2, rows: 2, pitch: 64, pitch2: 34, ideal: [[72, 8], [8, 42], [8, 8], [72, 42]], dirs: [[1, 0], [0, 1]] }
  assert.deepEqual(patternLayout(grid), { first: [8, 8], mode: 'linear', count: 2, step: 64, dir: [1, 0], count2: 2, step2: 34, dir2: [0, 1] })
  // The directions the other way: the copies step from the other corner.
  assert.deepEqual(patternLayout({ ...grid, dirs: [[-1, 0], [0, -1]] }).first, [72, 42])
  const row = { kind: 'linear', count: 3, pitch: 12, ideal: [[24, 0], [0, 0], [12, 0]], dirs: [[1, 0]] }
  assert.deepEqual(patternLayout(row), { first: [0, 0], mode: 'linear', count: 3, step: 12, dir: [1, 0] })
  const circ = { kind: 'circular', count: 6, center: [0, 0], radius: 23, ideal: [[23, 0], [11.5, 19.92]] }
  assert.deepEqual(patternLayout(circ), { first: [23, 0], mode: 'circular', count: 6, step: 360, center: [0, 0] })
  assert.equal(patternLayout({ kind: 'linear', ideal: [[0, 0]] }), null, 'no directions, no layout')
})

test('a pattern’s count and spacing as parameters: a count a whole number, a circle’s spacing left even', () => {
  const g = holePatternPlan({ name: 'Hole pattern', tag: 'holes', layout: { mode: 'linear', count: 2, step: 64.004, count2: 2, step2: 34 } })
  assert.deepEqual(
    g.parameters.map((p) => [p.name, p.expression, p.kind]),
    [
      ['n_holes', '2', 'integer'],
      ['pitch_holes', '64', 'length'],
      ['rows_holes', '2', 'integer'],
      ['pitch2_holes', '34', 'length'],
    ],
  )
  assert.deepEqual(g.updates, [{ feature: 'Hole pattern', set: { exprs: { count: 'n_holes', step: 'pitch_holes', count2: 'rows_holes', step2: 'pitch2_holes' } } }])
  const c = holePatternPlan({ name: 'Hole pattern 2', tag: 'holes2', layout: { mode: 'circular', count: 6, step: 360 } })
  assert.deepEqual(c.parameters.map((p) => p.name), ['n_holes2'])
  assert.deepEqual(c.updates[0].set.exprs, { count: 'n_holes2' })
})

test('drilled holes in a pattern stand for one: all of them drilled, their features and elements taken off', async () => {
  // The bench flange's six Ø6.6 on a Ø46 circle, 8 mm deep, about (0, 0); and one hole not in it.
  const holes = [0, 1, 2, 3, 4, 5].map((k) => hole(23 * Math.cos(0.45 + (k * Math.PI) / 3), 23 * Math.sin(0.45 + (k * Math.PI) / 3), 3.3)).map((h) => ({ ...h, end: [h.end[0], h.end[1], 8] }))
  holes.push(hole(0, 0, 10))
  const drilled = [0, 1, 2, 3, 4, 5].map((k) => ({ index: k, feature: `Hole ${k + 1}`, elements: [10 * k + 1, 10 * k + 2, 10 * k + 3] }))
  const calls = []
  const tryCall = async (name, args) => (calls.push([name, args.feature ?? args.element]), { json: {} })
  const [it] = drilledPatternItems({ tryCall, holes, drilled })
  assert.equal(it.words, '6 × Ø6.6 on a Ø46 bolt circle')
  assert.equal(it.pattern.kind, 'circular')
  assert.equal(it.pattern.count, 6)
  assert.deepEqual(it.frame.normal, [0, 0, 1])
  assert.ok(Math.abs(it.r - 3.3) < 1e-9)
  // As drillScanHoles drills them: half the hole and 0.6 mm each way of its middle.
  assert.deepEqual(it.span.map((v) => Number(v.toFixed(6))), [-4.6, 4.6])
  assert.equal(await it.remove(), true)
  assert.deepEqual(calls.slice(0, 4), [['reverse_feature_remove', 'Hole 1'], ['element_remove', 3], ['element_remove', 2], ['element_remove', 1]], 'the hole, then its line before its points')
  // One of them not drilled (on the part already): no pattern feature for them.
  assert.deepEqual(drilledPatternItems({ tryCall, holes, drilled: drilled.slice(1) }), [])
})

test('a pattern at an angle is built along its own direction, not one rounded to two places (AUDIT-2026-11-30 V12)', () => {
  // A row of three Ø5 holes 12 mm apart, their axis leaned 0.3 rad (17.2°) off Z about X: to two places that direction is 0.17° off.
  const a = 0.3
  const dir = [0, Math.sin(a), Math.cos(a)]
  const across = [1, 0, 0]
  const row = [0, 12, 24].map((x) => {
    const c = across.map((v) => v * x)
    return { dir, start: c, end: c.map((v, k) => v + 10 * dir[k]), radius: 2.5 }
  })
  const [p] = holePatterns(row)
  assert.equal(p.kind, 'linear')
  const off = (u, w) => (Math.acos(Math.min(1, Math.abs(u.reduce((s, v, k) => s + v * w[k], 0) / Math.hypot(...u) / Math.hypot(...w)))) * 180) / Math.PI
  assert.ok(off(p.dir, dir) < 1e-4, `the pattern's direction ${off(p.dir, dir)}° off the holes'`)
  assert.ok(off(p.along, across) < 1e-4)
  const drilled = [0, 1, 2].map((k) => ({ index: k, feature: `Hole ${k + 1}`, elements: [] }))
  const [it] = drilledPatternItems({ tryCall: async () => ({ json: {} }), holes: row, drilled })
  assert.ok(off(it.frame.normal, dir) < 1e-4, `the hole pattern built ${off(it.frame.normal, dir)}° off the holes`)
})

test('a pattern built as one hole and a pattern feature: kept with its parameters, or taken back', async () => {
  const frame = { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
  const item = () => ({
    words: '4 × Ø6.6 in a 2 × 2 grid, 64 × 34 mm',
    from: 'Sketch z',
    pattern: { kind: 'grid', count: 4, cols: 2, rows: 2, pitch: 64, pitch2: 34, ideal: [[8, 8], [72, 8], [8, 42], [72, 42]], dirs: [[1, 0], [0, 1]] },
    frame,
    span: [0, 6],
    r: 3.3,
    remove: async () => true,
  })
  const run = async (score, more = {}) => {
    const calls = []
    let id = 0
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
      if (name === 'element_construct') return { json: { element: { id: ++id } } }
      if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, -1] } }
      if (name === 'reverse_feature_update') return { json: { updated: [{ status: 'ok' }] } }
      return { json: {} }
    }
    const out = await holePatternFeatures({ tryCall, body: 'Body z', items: [{ ...item(), ...more }], T: 0.1, withinT: 99.4, score: async () => score })
    return { out, calls, adds: calls.filter(([n]) => n === 'reverse_feature_add').map(([, a]) => a.feature) }
  }
  const { out, calls, adds } = await run(99.4)
  assert.deepEqual(out.made, [{ name: 'Hole pattern', from: 'Sketch z', words: '4 × Ø6.6 in a 2 × 2 grid, 64 × 34 mm', count: 4, withinT: 99.4 }])
  assert.deepEqual(out.parameters, ['n_holes', 'pitch_holes', 'rows_holes', 'pitch2_holes'])
  assert.deepEqual(adds.map((f) => [f.kind, f.name]), [['sketch', 'Hole pattern hole'], ['extrude', 'Hole pattern tool'], ['pattern', 'Hole pattern'], ['boolean', 'Hole pattern cut']])
  // The first hole at the grid's corner; the plane's normal faces down, so the extent turns with it.
  assert.deepEqual(adds[0].sketch.entities, [{ kind: 'circle', c: [8, 8], r: 3.3 }])
  assert.deepEqual(adds[1].extent, { kind: 'distance', from: -6.001, to: 0.001 })
  assert.deepEqual([adds[2].mode, adds[2].count, adds[2].step, adds[2].count2, adds[2].step2], ['linear', 2, 64, 2, 34])
  assert.deepEqual(adds[3], { kind: 'boolean', name: 'Hole pattern cut', op: 'cut', body: 'Body z', tool: 'Hole pattern' })
  assert.ok(!calls.some(([n]) => n === 'history_restore'))
  // Its holes an extrude's: said which, and that the tool runs against it, for its depth to follow (dimensions.js depthUpdates).
  assert.deepEqual((await run(99.4, { follows: 'Body z' })).out.made[0].depth, { tool: 'Hole pattern tool', feature: 'Body z', flip: true, past: [0.001, 0.001] })
  // Further from the scan: taken back whole, no parameters.
  const worse = await run(98)
  assert.deepEqual(worse.out, { made: [], parameters: [] })
  assert.deepEqual(worse.calls.filter(([n]) => n === 'history_restore').map(([, a]) => a), [{ checkpoint: 'c1' }])
  assert.ok(!worse.calls.some(([n]) => n === 'reverse_parameter_add'))
})

test('a through hole’s tool runs past both faces, and a pattern that seals hollows is taken back (AUDIT-2026-11-30 V1)', async () => {
  // The sample part's plate: 6.040615 mm thick, its faces at ±3.0203075. Rounded to the nearest, the tool stopped short of both.
  const item = { words: '4 × Ø6.6', from: 'Sketch z', pattern: { kind: 'grid', count: 4, cols: 2, rows: 2, pitch: 64, pitch2: 34, ideal: [[8, 8], [72, 8], [8, 42], [72, 42]], dirs: [[1, 0], [0, 1]] }, frame: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, span: [-3.0203075, 3.0203075], r: 3.3, remove: async () => true }
  const run = async (voidsAfter, it = item) => {
    const calls = []
    let id = 0
    let cut = false
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
      if (name === 'element_construct') return { json: { element: { id: ++id } } }
      if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] } }
      if (name === 'reverse_feature_add' && args.feature.kind === 'boolean') cut = true
      if (name === 'reverse_body_check') return { json: { bodies: [{ name: 'Body z', closed: true, voids: cut ? voidsAfter : 0 }] } }
      if (name === 'reverse_feature_update') return { json: { updated: [{ status: 'ok' }] } }
      return { json: {} }
    }
    const out = await holePatternFeatures({ tryCall, body: 'Body z', items: [it], T: 0.1, withinT: 99.4, score: async () => 99.4 })
    return { out, calls }
  }
  const { out, calls } = await run(0)
  const tool = calls.find(([n, a]) => n === 'reverse_feature_add' && a.feature.kind === 'extrude')[1].feature
  assert.deepEqual(tool.extent, { kind: 'distance', from: -3.0214, to: 3.0214 })
  assert.equal(out.made.length, 1)
  // The bench's plate, its sketch's plane at no round number (A9): the tool's plane at that very place, its ends past the faces.
  const [o, half] = [3.29583651140274, 3.2954830496018985]
  const off = await run(0, { ...item, frame: { ...item.frame, origin: [0, 0, o] }, span: [-half, half] })
  const { pz } = off.calls.find(([n, a]) => n === 'element_construct' && a.kind === 'plane')[1].params
  const { from, to } = off.calls.find(([n, a]) => n === 'reverse_feature_add' && a.feature.kind === 'extrude')[1].feature.extent
  assert.ok(pz + to > o + half + 0.0009 && pz + from < o - half - 0.0009)
  const sealed = await run(4)
  assert.deepEqual(sealed.out.made, [], 'the score did not move, but the holes are sealed in')
  assert.ok(sealed.calls.some(([n]) => n === 'history_restore'))
  // Where the engine says the part ends there, the tool goes on past it with room to spare, at each hole; to the
  // floor the scan shows where it is blind; and a tool that follows its extrude's parameters is as far past them.
  const body = (it) => {
    const calls = []
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
      if (name === 'element_construct') return { json: { element: { id: calls.length } } }
      if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, -1] } }
      if (name === 'reverse_body_probe') return { json: { rays: args.rays.map((r) => ({ hits: [{ t: -3.0203075 - r.from[2], way: 'enter' }, { t: 3.0203075 - r.from[2], way: 'leave' }] })) } }
      return { json: {} }
    }
    return holePatternFeatures({ tryCall, body: 'Body z', items: [it], T: 0.1, withinT: 99.4, score: async () => 99.4 }).then((out) => ({ out, extent: calls.find(([n, a]) => n === 'reverse_feature_add' && a.feature.kind === 'extrude')[1].feature.extent }))
  }
  const open = await body({ ...item, follows: 'Body z' })
  assert.deepEqual(open.extent, { kind: 'distance', from: -3.5214, to: 3.5214 })
  assert.deepEqual(open.out.made[0].depth, { tool: 'Hole pattern tool', feature: 'Body z', flip: true, past: [0.5, 0.5] })
  // Holes off the scan, their floors at 2 below the middle, each its own.
  const ends = (floor) => item.pattern.ideal.map(([x, y], k) => ({ at: [x, y, 0], from: -1.9, to: 2.9, floors: [floor(k), null] }))
  assert.deepEqual((await body({ ...item, ends: ends(() => -2), guess: 0.6 })).extent, { kind: 'distance', from: -3.5214, to: 2.001 })
  // One of them through and the rest blind, or one 0.5 mm deeper: no one tool for them, and they stay holes of their own.
  for (const floor of [(k) => (k ? -2 : null), (k) => (k ? -2 : -1.5)]) {
    const calls = []
    const lines = []
    const tryCall = async (name, args) => {
      calls.push(name)
      if (name === 'history_checkpoint') return { json: { checkpoint: 'c1' } }
      if (name === 'element_construct') return { json: { element: { id: calls.length } } }
      if (name === 'reverse_plane_describe') return { json: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] } }
      if (name === 'reverse_body_probe') return { json: { rays: args.rays.map((r) => ({ hits: [{ t: -3 - r.from[2], way: 'enter' }, { t: 3 - r.from[2], way: 'leave' }] })) } }
      return { json: {} }
    }
    // The one that goes through: its wall seen down to the part's underside.
    const own = ends(floor).map((h, k) => (floor(k) === null ? { ...h, from: -2.9 } : h))
    const out = await holePatternFeatures({ tryCall, body: 'Body z', items: [{ ...item, from: 'the holes drilled', ends: own, guess: 0.6 }], T: 0.1, withinT: 99.4, score: async () => 99.4, log: (l) => lines.push(l) })
    assert.deepEqual([out.made, calls.includes('reverse_feature_add'), calls.at(-1)], [[], false, 'history_restore'])
    assert.match(lines[0], /left as holes of their own — its holes do not all end alike/)
  }
})

test('circles the extrude is solid in — holes left to be drilled, or pegs — are no pattern of holes of its', async () => {
  const at = [[8, 8], [72, 8], [8, 42], [72, 42]]
  const run = async (picks) => {
    const tryCall = async (name) => {
      if (name !== 'reverse_feature_list') return { json: {} }
      return { json: { features: [
        { id: 1, kind: 'sketch', name: 'Sketch z', frame: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, regions: [{ key: 'plate', inside: [40, 25] }, ...at.map((p, k) => ({ key: `c${k}`, inside: p }))] },
        { id: 2, kind: 'extrude', name: 'Body z', sketchId: 1, op: 'new', extent: { kind: 'distance', from: 0, to: 6 }, regions: picks },
      ] } }
    }
    const exact = [{ sketch: 'Sketch z', words: '4 × Ø6.6', ids: [1, 2, 3, 4], r: 3.3, ideal: at, kind: 'grid', count: 4, cols: 2, rows: 2, pitch: 64, pitch2: 34, dirs: [[1, 0], [0, 1]] }]
    return (await sketchPatternItems({ tryCall, exact })).items.length
  }
  assert.deepEqual([await run(['plate']), await run([{ at: [40, 25] }]), await run(['plate', 'c0']), await run([{ at: [40, 25] }, { at: [8, 8] }])], [1, 1, 0, 0])
})
