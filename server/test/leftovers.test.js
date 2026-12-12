// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Bodies beside the part: one the model hid is not one of the part's bodies
// (pipeline.js shownBodies); a small one left visible is set aside before the
// exports (setAsideLeftovers), and the report says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LEFTOVER_LOSS, LEFTOVER_SHARE, leftoversNow, partBodies, setAsideLeftovers, shownBodies } from '../src/pipeline.js'

const answer = (json) => ({ text: JSON.stringify(json), json, images: [] })
const body = (id, name, volume, faces = 6, more = {}) => ({ id, name, valid: true, closed: true, solids: 1, voids: 0, volume, faces, ...more })

/**
 * A fake engine: `scan` is the share of the scan within T each body carries
 * alone (the visible ones add up), as the comparison of the visible bodies
 * answers it.
 */
function engine({ bodies, scan, compare = true, hiddenAlready = [], state = true }) {
  const hidden = new Set(hiddenAlready)
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'session_state') return state ? answer({ plugins: { reverse: { bodies: bodies.map((b) => ({ id: b.id, name: b.name, visible: !hidden.has(b.id) })) } } }) : null
    if (tool === 'reverse_body_compare') {
      if (!compare) return null
      const within = bodies.filter((b) => !hidden.has(b.id)).reduce((n, b) => n + (scan[b.id] ?? 0), 0)
      return answer({ within: Math.round(within * 1000), read: 100000, far: { count: 0 } })
    }
    if (tool === 'reverse_body_set') {
      const b = bodies.find((x) => x.id === args.body || x.name === args.body)
      if (!b) return null
      if (args.visible === false) hidden.add(b.id)
      if (args.visible === true) hidden.delete(b.id)
      return answer({ body: { id: b.id, name: b.name, visible: !hidden.has(b.id) } })
    }
    throw new Error(`unexpected ${tool}`)
  }
  return { tryCall, calls, hidden, check: { bodies } }
}

test('a sliver a cut left beside the part is hidden before the exports, named with its volume', async () => {
  // The lock-side scale of 11 Dec: the part and what the model itself called a discarded remnant, none of the scan on it.
  const e = engine({ bodies: [body(2, 'test4-lock', 12181.7742, 101), body(25, 'Discarded cove cutter remnant', 4.46539)], scan: { 2: 99.7, 25: 0 } })
  const logs = []
  const lo = await setAsideLeftovers({ check: e.check, T: 0.1, tryCall: e.tryCall, log: (l) => logs.push(l) })
  assert.deepEqual(lo, { part: 'test4-lock', set: [{ id: 25, name: 'Discarded cove cutter remnant', volume: 4.46539, faces: 6 }], kept: [], withinT: 99.7 })
  assert.deepEqual([...e.hidden], [25])
  // Hidden by its id, the fit read with it and without, in the comparison of the visible bodies.
  assert.deepEqual(e.calls, [
    ['reverse_body_compare', { tolerance: 0.1, detail: 'score' }],
    ['reverse_body_set', { body: 25, visible: false }],
    ['reverse_body_compare', { tolerance: 0.1, detail: 'score' }],
  ])
  assert.equal(logs.length, 1)
  assert.match(logs[0], /A leftover body set aside, not exported: “Discarded cove cutter remnant”, 4\.47 mm³ beside a part of 12182 mm³ \(0\.04 % of it\); the scan fits as well without it \(99\.7 % within ±0\.1 mm, 99\.7 % with it\)\. Hidden in the project, not removed/)
  // The engine's check lists a hidden body still: the result's bodies are without it.
  assert.deepEqual(partBodies(e.check, lo).map((b) => b.name), ['test4-lock'])
  assert.deepEqual(partBodies(e.check).map((b) => b.name), ['test4-lock', 'Discarded cove cutter remnant'])
  assert.deepEqual(Object.keys(partBodies(e.check, lo)[0]), ['name', 'valid', 'closed', 'solids', 'voids', 'volume', 'faces'])
})

test('a small body the scan lies on is part of the part: shown again, kept and named', async () => {
  // A pin of 0.5 % of the part's volume carrying 2 % of the scan.
  const e = engine({ bodies: [body(2, 'Bracket', 10000), body(7, 'Pin', 50)], scan: { 2: 96, 7: 2 } })
  const logs = []
  const lo = await setAsideLeftovers({ check: e.check, T: 0.1, tryCall: e.tryCall, log: (l) => logs.push(l) })
  assert.deepEqual(lo, { part: 'Bracket', set: [], kept: [{ name: 'Pin', volume: 50 }], withinT: 98 })
  assert.deepEqual([...e.hidden], [], 'shown again')
  assert.deepEqual(e.calls.filter(([t]) => t === 'reverse_body_set').map(([, a]) => a), [{ body: 7, visible: false }, { body: 7, visible: true }])
  assert.deepEqual(logs, [])
  // A loss within a rounding step is no loss.
  const hair = engine({ bodies: [body(2, 'Bracket', 10000), body(7, 'Chip', 50)], scan: { 2: 98, 7: LEFTOVER_LOSS / 2 } })
  assert.deepEqual((await setAsideLeftovers({ check: hair.check, T: 0.1, tryCall: hair.tryCall })).set.map((s) => s.name), ['Chip'])
})

test('a second body of a size with the part is never hidden, whatever the scan says', async () => {
  // Over 1 % of the largest: a part of two bodies, not a leftover — no call made on it.
  const e = engine({ bodies: [body(2, 'Housing', 10000), body(9, 'Lid', 10000 * LEFTOVER_SHARE + 1)], scan: { 2: 97, 9: 0 } })
  const lo = await setAsideLeftovers({ check: e.check, T: 0.1, tryCall: e.tryCall })
  assert.deepEqual(lo, { part: 'Housing', set: [], kept: [{ name: 'Lid', volume: 101 }], withinT: null })
  assert.deepEqual(e.calls, [])
  // Several small ones, smallest first, each on its own evidence; an open body and one of no volume are not looked at.
  const many = engine({
    bodies: [body(2, 'Part', 10000), body(5, 'Chip B', 20), body(6, 'Boss', 60), body(4, 'Chip A', 3), body(8, 'Sheet', 0, 1, { closed: false, solids: 0 })],
    scan: { 2: 90, 5: 0, 6: 5, 4: 0 },
  })
  const got = await setAsideLeftovers({ check: many.check, T: 0.2, tryCall: many.tryCall })
  assert.deepEqual(got.set.map((s) => s.name), ['Chip A', 'Chip B'])
  assert.deepEqual(got.kept, [{ name: 'Boss', volume: 60 }])
  assert.deepEqual([...many.hidden].sort(), [4, 5])
  assert.deepEqual(partBodies(many.check, got).map((b) => b.name), ['Part', 'Boss', 'Sheet'])
})

test('a body the model hid is in no file: not one of the part’s bodies, though the engine’s check lists it', async () => {
  // The lock-side scale of 11 Dec as it ended: the remnant hidden by the model, a hidden sheet beside it.
  const bodies = [body(2, 'test4-lock', 12181.7742, 101), body(3, 'Shell 1', 0, 1, { closed: false, solids: 0 }), body(25, 'Discarded cove cutter remnant', 4.46539)]
  const e = engine({ bodies, scan: { 2: 99.7 }, hiddenAlready: [3, 25] })
  const shown = await shownBodies({ check: e.check, tryCall: e.tryCall })
  assert.deepEqual(shown.check.bodies.map((b) => b.name), ['test4-lock'])
  assert.deepEqual(shown.hidden.map((b) => b.name), ['Shell 1', 'Discarded cove cutter remnant'])
  assert.deepEqual(e.calls, [['session_state', {}]])
  // The result's bodies are without them: the STL's volume is held against the part's alone.
  assert.deepEqual(partBodies(e.check, null, shown.hidden).map((b) => [b.name, b.volume]), [['test4-lock', 12181.7742]])
  // Nothing visible beside the part: nothing for the app to set aside, no call made.
  e.calls.length = 0
  assert.equal(await setAsideLeftovers({ check: shown.check, T: 0.1, tryCall: e.tryCall }), null)
  assert.deepEqual(e.calls, [])
  // Nothing hidden, or the session's list not answering: the check as given.
  const open = engine({ bodies, scan: { 2: 99.7 } })
  assert.equal((await shownBodies({ check: open.check, tryCall: open.tryCall })).check, open.check)
  const blind = engine({ bodies, scan: { 2: 99.7 }, hiddenAlready: [25], state: false })
  assert.deepEqual(await shownBodies({ check: blind.check, tryCall: blind.tryCall }), { check: blind.check, hidden: [] })
  assert.deepEqual(await shownBodies({ check: null, tryCall: open.tryCall }), { check: null, hidden: [] })
})

test('one closed body, or a comparison that does not answer: nothing hidden', async () => {
  const one = engine({ bodies: [body(2, 'Part', 10000), body(8, 'Sheet', 0, 1, { closed: false, solids: 0 })], scan: { 2: 99 } })
  assert.equal(await setAsideLeftovers({ check: one.check, T: 0.1, tryCall: one.tryCall }), null)
  assert.deepEqual(one.calls, [])
  assert.equal(await setAsideLeftovers({ check: null, T: 0.1, tryCall: one.tryCall }), null)
  // No score to hold it against: the small body stays, and is said kept.
  const mute = engine({ bodies: [body(2, 'Part', 10000), body(4, 'Chip', 3)], scan: { 2: 99 }, compare: false })
  assert.deepEqual(await setAsideLeftovers({ check: mute.check, T: 0.1, tryCall: mute.tryCall }), { part: 'Part', set: [], kept: [{ name: 'Chip', volume: 3 }], withinT: null })
  assert.deepEqual([...mute.hidden], [])
  // The score with it read, the one without not: shown again.
  let n = 0
  const half = engine({ bodies: [body(2, 'Part', 10000), body(4, 'Chip', 3)], scan: { 2: 99 } })
  const flaky = async (tool, args) => (tool === 'reverse_body_compare' && n++ === 1 ? null : half.tryCall(tool, args))
  assert.deepEqual((await setAsideLeftovers({ check: half.check, T: 0.1, tryCall: flaky })).set, [])
  assert.deepEqual([...half.hidden], [])
})

test('after a change to the part the leftover is still not one of its bodies; gone, it is no longer said', () => {
  const lo = { part: 'Part', set: [{ id: 25, name: 'Remnant', volume: 4.47, faces: 6 }], kept: [], withinT: 99.7 }
  // Still there, a little larger after the change: matched by its id, its volume as it is now.
  const after = { bodies: [body(2, 'Part', 12000), body(25, 'Remnant', 4.9, 7)] }
  assert.deepEqual(leftoversNow(after, lo).set, [{ id: 25, name: 'Remnant', volume: 4.9, faces: 7 }])
  assert.deepEqual(partBodies(after, leftoversNow(after, lo)).map((b) => b.name), ['Part'])
  // The change took it away: nothing set aside any more.
  assert.equal(leftoversNow({ bodies: [body(2, 'Part', 12000)] }, lo), null)
  assert.equal(leftoversNow(after, null), null)
  // A result saved without ids: by the name.
  const named = { set: [{ name: 'Remnant', volume: 4.47, faces: 6 }] }
  assert.deepEqual(partBodies(after, named).map((b) => b.name), ['Part'])
})

test('the report says what was set aside and that it is in none of the files', async () => {
  const { renderReport } = await import('../src/report.js')
  const base = { name: 'lock', status: 'done', route: 'agent', scanFile: 'lock.stl', tolerance: { T: 0.1, why: 'given' }, review: { withinT: 99.7 }, prep: [], warnings: [], finished: '2026-12-12T10:00:00Z' }
  const md = renderReport({ ...base, leftovers: { part: 'test4-lock', set: [{ id: 25, name: 'Discarded cove cutter remnant', volume: 4.46539, faces: 6 }], kept: [], withinT: 99.7 } })
  assert.match(md, /Set aside, not exported: “Discarded cove cutter remnant” \(4\.47 mm³, 6 faces\) — a closed body the model left beside the part, under 1 % of its volume, that none of the scan lies on: the part fits the scan as well without it\. It is hidden in the project, not removed, and in none of the files\./)
  const two = renderReport({ ...base, leftovers: { set: [{ name: 'Chip A', volume: 3, faces: 5 }, { name: 'Chip B', volume: 20, faces: null }], kept: [] } })
  assert.match(two, /Set aside, not exported: “Chip A” \(3 mm³, 5 faces\), “Chip B” \(20 mm³\) — closed bodies the model left beside the part, each under 1 % of its volume, .* without them\. They are hidden in the project/)
  assert.doesNotMatch(renderReport(base), /Set aside/)
  assert.doesNotMatch(renderReport({ ...base, leftovers: { set: [], kept: [{ name: 'Lid', volume: 101 }] } }), /Set aside/)
})
