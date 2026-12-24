// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countTeeth, tipCircle } from '../src/gearteeth.js'
import { readGears } from '../src/gears.js'

const TAU = 2 * Math.PI
/** A cut's outline: r(a) round a middle, with a scanner's scatter that is the same every time. */
function outline(r, { center = [0, 0], n = 2400, scatter = 0.02 } = {}) {
  const points = Array.from({ length: n }, (_, i) => {
    const a = (TAU * i) / n
    const d = r(a) + scatter * Math.sin(i * 12.9898) * Math.cos(i * 4.1414)
    return [center[0] + d * Math.cos(a), center[1] + d * Math.sin(a)]
  })
  return { points, closed: true }
}
/** Teeth from root to tip, `fill` of their pitch wide at half their height, those in gone cut down to the root. */
const toothed = ({ teeth, root = 19.3, tip = 25, gone = [], fill = 0.5, turn = 0.3 }) => (a) => {
  const at = (((a - turn) / TAU) * teeth + 2 * teeth) % teeth
  const k = Math.round(at) % teeth
  if (gone.includes(k)) return root + 0.2
  // Flanks a quarter of a pitch from root to tip, their middles fill apart.
  const off = Math.abs(at - Math.round(at))
  return root + (tip - root) * Math.max(0, Math.min(1, (fill / 2 + 0.125 - off) / 0.25))
}
const cut = (o, at) => [outline(toothed(o), at), outline(() => 5, at)]

test('teeth are counted from their spacing: gaps change neither the count nor the axis', () => {
  for (const gone of [[], [4], [4, 13], [4, 13, 14], [0, 17], [1, 2, 3, 8, 9, 15]]) {
    const n = countTeeth(cut({ teeth: 18, gone }, { center: [0.4, -1.29] }))
    assert.equal(n?.teeth, 18, `gone ${gone}`)
    assert.deepEqual([n.standing, n.gone], [18 - gone.length, gone.length])
    assert.ok(Math.hypot(n.center[0] - 0.4, n.center[1] + 1.29) < 0.05, `gone ${gone}: ${n.center}`)
    assert.ok(Math.abs(n.tip - 25) < 0.05 && Math.abs(n.root - 19.3) < 0.1)
  }
  assert.equal(countTeeth(cut({ teeth: 47, root: 60, tip: 63, gone: [3, 30] })).teeth, 47)
})

test('a tooth snapped half way, and one split, are not counted by, and the count stands', () => {
  const r = toothed({ teeth: 18 })
  const stub = (a) => (a > 1 && a < 1.3 ? Math.min(r(a), 21) : a > 3.5 && a < 3.62 ? Math.min(r(a), 20) : r(a))
  const n = countTeeth([outline(stub)])
  assert.equal(n.teeth, 18)
  assert.ok(n.standing >= 16 && n.standing < 18)
})

test('where the count is not sure there is none', () => {
  const none = (chains, what) => assert.equal(countTeeth(chains), null, what)
  // Too many gone; every second one gone (nine thin teeth is what stands); fewer than six.
  none(cut({ teeth: 18, gone: [1, 2, 3, 4, 8, 9, 10] }), 'seven of 18 gone')
  none(cut({ teeth: 18, gone: [1, 3, 5, 7, 9, 11, 13, 15, 17] }), 'every second one')
  none(cut({ teeth: 6, gone: [2] }), 'five standing')
  // Not evenly spaced, not round, no teeth, nothing.
  none([outline((a) => ([0.2, 0.7, 1.5, 1.9, 2.8, 3.3, 4.4, 5.1].some((t) => Math.abs(a - t) < 0.1) ? 25 : 20))], 'eight bosses anyhow')
  none([outline((a) => Math.min(20 / Math.max(Math.abs(Math.cos(a)), 1e-9), 20 / Math.max(Math.abs(Math.sin(a)), 1e-9)))], 'a square')
  none([outline(() => 25), ...Array.from({ length: 7 }, (_, i) => outline(() => 2.5, { center: [19 * Math.cos((TAU * i) / 8), 19 * Math.sin((TAU * i) / 8)], n: 200 }))], 'a bolt circle with a hole missing')
  none([], 'no cut')
  assert.equal(tipCircle([[0, 0], [1, 1]]), null)
})

/** An engine with a scan of a gear standing 0 to 12 along Z, its axis at [0, -1.3]; what scan.gear says of it is given. */
function engine({ gone, gear = {}, upper = {}, repeats = [{ count: 2, score: 0.9 }], also }) {
  const calls = []
  const teeth = 18
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    if (tool === 'scan_pattern') return { json: { heights: args.axis === 'Z' ? repeats : [{ count: 1, score: 0 }] } }
    if (tool === 'history_checkpoint') return { json: { checkpoint: 'c' } }
    if (tool === 'section_cut') return { json: { section: { id: String(args.offset) } } }
    if (tool === 'section_get') {
      const h = Number(args.section)
      const chains = h > 0 && h < 12 ? cut({ teeth, gone }, { center: [0, -1.3], n: 900 }) : [outline(() => 11, { center: [0, -1.3], n: 300 })]
      // The sheet's v runs down the world's Y.
      return { json: { plane: { origin: [0, 0, h], basisU: [1, 0, 0], basisV: [0, -1, 0] }, chains: chains.map((c, index) => ({ index, closed: c.closed, sheet: c.points.map(([x, y]) => [x, -y]) })) } }
    }
    if (tool === 'scan_gear') {
      if (typeof args.axis === 'string') return also ? { json: { gears: [also] } } : null
      const { origin } = args.axis
      return { json: { gears: [{ teeth: args.teeth, from: args.from, to: args.to, module: 2.5, shift: 0, helixDeg: 0, tipDiameter: 50, rootDiameter: 38.6, flankRms: 0.11, axis: { origin }, broken: gone.map((index) => ({ index, tipShort: 5.4 })), ...gear, ...(args.radius.min > 20 ? upper : {}) }] } }
    }
    return { json: {} }
  }
  return { tryCall, calls }
}
const spans = { x: [-25, 25], y: [-23.7, 23.7], z: [0, 20] }

test('a gear with teeth gone that does not repeat round the scan’s axis is read round its own, with the count of its spacing', async () => {
  const e = engine({ gone: [4, 13, 14] })
  const said = []
  const read = await readGears({ tryCall: e.tryCall, T: 0.1, spans, log: (m) => said.push(m) })
  assert.deepEqual([read.axis, read.gears.map((g) => g.teeth), read.notInvolute], ['z', [18], []])
  const [{ args }, upper] = e.calls.filter((c) => c.tool === 'scan_gear')
  assert.deepEqual([args.teeth, args.axis.dir], [18, [0, 0, 1]])
  assert.ok(Math.hypot(args.axis.origin[0], args.axis.origin[1] + 1.3) < 0.05, `${args.axis.origin}`)
  // The band's ends found between the cuts, and nothing under the roots read.
  assert.ok(Math.abs(args.from) < 0.1 && Math.abs(args.to - 12) < 0.1, `${args.from} to ${args.to}`)
  assert.ok(args.radius.min > 18 && args.radius.min < 19.3)
  // The flanks read again from a fifth of the teeth's height up.
  assert.ok(Math.abs(upper.args.radius.min - 20.44) < 0.1)
  assert.match(said[0], /^18 teeth round Z, from .* mm, 3 of them gone or damaged: counted from the spacing of the others round their own axis, 1\.(29|3)\d* mm from the scan's$/)
  // The cuts are taken off the session again, before the engine reads the teeth.
  const order = e.calls.map((c) => c.tool)
  assert.ok(order.indexOf('history_checkpoint') < order.indexOf('section_cut') && order.lastIndexOf('section_get') < order.indexOf('history_restore'))
})

test('teeth counted so are no gear where the engine’s reading of them does not bear it out', async () => {
  const over = async (gear, gone = [4]) => {
    const said = []
    const read = await readGears({ tryCall: engine({ gone, gear }).tryCall, T: 0.1, spans, log: (m) => said.push(m) })
    return [read, said.join('\n')]
  }
  for (const [gear, why] of [
    [{ flankRms: 0.45 }, /0\.45 mm from true involutes \(over 0\.2 mm\)/],
    // A knurl's teeth, 0.7 mm high, lie near any flank.
    [{ flankRms: 0.05, tipDiameter: 40, module: 0.6 }, /over 0\.028 mm/],
    [{ shift: 5.7 }, /profile shift would be 5\.7/],
    [{ module: 5 }, /1\.14 modules high/],
    [{ broken: [] }, /1 places have no tooth, and 0 are read as snapped/],
    [{ teeth: 17 }, /could not be read/],
  ]) {
    const [read, said] = await over(gear)
    assert.equal(read, null)
    assert.match(said, why)
    assert.match(said, /not read as a gear/)
  }
})

test('a gear read as it always was is not counted anew, nor is a scan that is not as wide as deep', async () => {
  const whole = { teeth: 18, shift: 0, flankRms: 0.1, from: 0, to: 12, axis: { origin: [0, 0, 0] } }
  const a = engine({ gone: [], repeats: [{ count: 18, score: 0.95 }], also: whole })
  assert.deepEqual((await readGears({ tryCall: a.tryCall, T: 0.1, spans })).gears, [whole])
  assert.ok(!a.calls.some((c) => c.tool === 'section_cut'))
  const b = engine({ gone: [4] })
  assert.equal(await readGears({ tryCall: b.tryCall, T: 0.1, spans: { x: [-60, 60], y: [-23, 23], z: [0, 20] } }), null)
  assert.ok(!b.calls.some((c) => c.tool === 'section_cut'))
  // Teeth that were read and are no involutes stay said so.
  const c = engine({ gone: [4], gear: { flankRms: 0.6 }, repeats: [{ count: 18, score: 0.95 }], also: { ...whole, flankRms: 0.6 } })
  const read = await readGears({ tryCall: c.tryCall, T: 0.1, spans })
  assert.deepEqual([read.gears, read.notInvolute.length], [[], 1])
})

test('the flanks are read again above the base circle, and taken from there where they lie closer; the roots and how short a tooth is stay', async () => {
  const at = (index, angleDeg, tipShort) => ({ index, angleDeg, tipShort })
  const gear = { pressureDeg: 25, broken: [at(4, 80, 5.37), at(9, 180.1, 1.2)] }
  // Counted from the next tooth round, and short of a floor nothing reaches down to.
  const upper = { pressureDeg: 20, flankRms: 0.01, rootDiameter: 42.3, broken: [at(5, 80.1, 25), at(10, 180, 1.2), at(12, 220, 25)] }
  const read = async (more) => (await readGears({ tryCall: engine({ gone: [4], gear, upper: { ...upper, ...more } }).tryCall, T: 0.1, spans })).gears[0]
  const g = await read({})
  assert.deepEqual([g.pressureDeg, g.flankRms, g.rootDiameter], [20, 0.01, 38.6])
  assert.deepEqual(g.broken.map((b) => [b.index, Number(b.tipShort.toFixed(2))]), [[5, 5.37], [10, 1.2], [12, 5.7]])
  // No closer: the whole teeth's reading.
  assert.deepEqual((await read({ flankRms: 0.09 })).pressureDeg, 25)
})

test('a gear with snapped teeth that first came out in pieces is read as one band; one read whole is left as it is', async () => {
  const axis = { origin: [0, -1.3, 0] }
  const half = { teeth: 18, shift: 0, flankRms: 0.03, from: 0, to: 6, tipDiameter: 50, rootDiameter: 38.6, axis, broken: [{ index: 4, angleDeg: 80, tipShort: 5.4 }] }
  const read = async (gears) => {
    const e = engine({ gone: [4, 13], repeats: [{ count: 18, score: 0.8 }] })
    const tryCall = async (tool, args) => (tool === 'scan_gear' && typeof args.axis === 'string' ? { json: { gears } } : e.tryCall(tool, args))
    return (await readGears({ tryCall, T: 0.1, spans })).gears.map((g) => [Math.round(g.from), Math.round(g.to)])
  }
  assert.deepEqual(await read([half, { ...half, from: 8, to: 10 }]), [[0, 12]])
  assert.deepEqual(await read([half, { ...half, teeth: 12, flankRms: 1.7, from: 6, to: 8 }]), [[0, 12]])
  // As one band, or with nothing snapped: as it always was.
  assert.deepEqual(await read([half]), [[0, 6]])
  assert.deepEqual(await read([{ ...half, broken: [] }, { ...half, broken: [], from: 8, to: 10 }]), [[0, 6], [8, 10]])
})
