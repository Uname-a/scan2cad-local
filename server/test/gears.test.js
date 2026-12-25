// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseRadius, cutOpenings, gearFaces, gearFields, gearOnto, gearParameterPlan, gearRmsLimit, gearsOnBest, gearsOnto, gearTurn, gearWords, holesOffTeeth, onTeeth, openingsOf, readGears, roundRoots, sameOpening, snappedTeeth, teethApart, teethWords } from '../src/gears.js'
import { angleCheck, elementsOf } from '../src/angles.js'
import { freecadMacro, fusionScript, fusionSteps, gearLine, gearsAsSketches, leftOutWords, scriptPlan, solidworksMacro } from '../src/cadscript.js'
import { gearSections, gearShape, gearTooth } from '../src/gearoutline.js'

/** A gear as scan.gear answers it. */
const GEAR = {
  from: 9.3,
  to: 22.4,
  axis: { origin: [0.03, -0.01, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0] },
  teeth: 34,
  module: 2.25,
  pressureDeg: 14.5,
  helixDeg: 29.3206,
  shift: 1.3637,
  tipDiameter: 97.4266,
  rootDiameter: 84.4083,
  baseDiameter: 83.33,
  phaseDeg: 4.6,
  standard: { module: 2.25, pressureDeg: 14.5, name: 'm 2.25, 14.5°' },
  flankRms: 0.0654,
  broken: [{ index: 6, angleDeg: 68.1, rms: 0.4, tipShort: 1.2 }],
}

/** A tryCall answering from a table of tools, each call kept. */
function fake(answers) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    const a = answers[tool]
    const json = typeof a === 'function' ? a(args, calls) : a
    return json === undefined ? { json: { status: 'ok' } } : json === null ? null : { json }
  }
  return { tryCall, calls }
}

test('a gear is looked for round the first axis whose cuts repeat six times or more, and kept where its flanks are involutes', async () => {
  const { tryCall, calls } = fake({
    scan_pattern: (a) => ({ heights: a.axis === 'Z' ? [{ count: 1, score: 0.2 }] : [{ count: 34, score: 0.93 }] }),
    scan_gear: () => ({ gears: [GEAR, { ...GEAR, teeth: 30, flankRms: 0.45 }] }),
  })
  const said = []
  const read = await readGears({ tryCall, T: 0.1, spans: { x: [-48, 48] }, log: (m) => said.push(m) })
  assert.equal(read.axis, 'x')
  assert.deepEqual(read.gears.map((g) => g.teeth), [34])
  assert.deepEqual(read.notInvolute.map((g) => g.teeth), [30])
  // Z first, then X; scan.gear only on X; X cut at twelve heights over its span.
  assert.deepEqual(calls.map((c) => `${c.tool} ${c.args.axis}`), ['scan_pattern Z', 'scan_pattern X', 'scan_gear X'])
  assert.equal(calls[1].args.at.length, 12)
  assert.ok(calls[1].args.at[0] > -48 && calls[1].args.at[11] < 48)
  assert.equal(calls[0].args.at, undefined)
  assert.match(said.join('\n'), /30 of them .* 0\.45 mm from true involutes/)
  assert.equal(gearRmsLimit(0.1), 0.2)
  assert.equal(gearRmsLimit(0.05), 0.15)
})

test('no gear where nothing repeats, or where scan.gear finds no band', async () => {
  const none = fake({ scan_pattern: { heights: [{ count: 4, score: 0.9 }] } })
  assert.equal(await readGears({ tryCall: none.tryCall, T: 0.1 }), null)
  assert.ok(!none.calls.some((c) => c.tool === 'scan_gear'))
  const empty = fake({ scan_pattern: { heights: [{ count: 6, score: 0.8 }] }, scan_gear: { gears: [] } })
  assert.equal(await readGears({ tryCall: empty.tryCall, T: 0.1 }), null)
})

test('flanks whose profile shift no gear is cut with are no gear: a hex head, a thread', async () => {
  const said = []
  const at = (...shifts) =>
    fake({
      scan_pattern: (a) => ({ heights: a.axis === 'Z' ? [{ count: 6, score: 0.9 }] : [] }),
      scan_gear: { gears: shifts.map((shift) => ({ ...GEAR, teeth: 6, shift })) },
    }).tryCall
  // The bench's bolt: its hex head reads as six teeth.
  assert.equal(await readGears({ tryCall: at(5.7), T: 0.1, log: (m) => said.push(m) }), null)
  assert.match(said.join('\n'), /repeats 6 times round Z.* no gear \(its profile shift would be 5\.7\)/)
  assert.equal(await readGears({ tryCall: at(NaN), T: 0.1 }), null)
  // Either way, and the gear beside it stays.
  const read = await readGears({ tryCall: at(-3, 1.3637, -0.4), T: 0.1 })
  assert.deepEqual(read.gears.map((g) => g.shift), [1.3637, -0.4])
  assert.deepEqual(read.notInvolute, [])
})

test('a gear in words, and its numbers as parameters', () => {
  assert.equal(gearWords(GEAR), '34 teeth, module 2.25, 14.5°, 29.32° right hand, shift 1.364')
  assert.equal(gearWords({ ...GEAR, helixDeg: 0, shift: 0, standard: null, module: 2.3712 }), '34 teeth, module 2.3712 (as measured), 14.5°, spur')
  assert.equal(gearWords({ ...GEAR, helixDeg: -12 }), '34 teeth, module 2.25, 14.5°, 12.00° left hand, shift 1.364')
  const plan = gearParameterPlan({ name: 'Gear', tag: 'gear', gear: GEAR })
  assert.deepEqual(plan.parameters.map((p) => [p.name, p.expression, p.kind]), [
    ['teeth_gear', '34', 'integer'],
    ['module_gear', '2.25', 'length'],
    ['pressure_gear', '14.5', 'angle'],
    ['helix_gear', '29.3206', 'angle'],
    ['shift_gear', '1.3637', 'number'],
  ])
  assert.deepEqual(plan.updates, [{ feature: 'Gear', set: { exprs: { teeth: 'teeth_gear', module: 'module_gear', pressureDeg: 'pressure_gear', helixDeg: 'helix_gear', shift: 'shift_gear' } } }])
  const f = gearFields(GEAR)
  assert.equal(f.width, 13.1)
  assert.equal(f.standard, 'm 2.25, 14.5°')
  assert.deepEqual(f.broken, [{ index: 6, angleDeg: 68.1, tipShort: 1.2 }])
  assert.deepEqual(f.at, { ...GEAR.axis, from: 9.3, to: 22.4 })
})

test('where a gear’s snapped teeth stand: one box for those side by side, along the helix; a worn tooth has its scan', () => {
  const spur = { ...GEAR, helixDeg: 0, axis: { origin: [10, 0, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0] }, teeth: 36, tipDiameter: 100, rootDiameter: 88 }
  const gone = (index, tipShort = 6) => ({ index, angleDeg: index * 10, rms: -1, tipShort })
  const [one, ...none] = snappedTeeth(gearFields({ ...spur, broken: [gone(9), gone(20, 0.9)] }))
  assert.deepEqual(none, [], 'the one 0.9 mm short of 6 is worn')
  // Tooth 9 points along +Y, half a pitch to each side.
  assert.ok(Math.abs(one.max[1] - 50) < 1e-9 && Math.abs(one.min[1] - 44 * Math.cos(Math.PI / 36)) < 1e-9)
  assert.ok(Math.abs(one.max[0] - one.min[0] - 100 * Math.sin(Math.PI / 36)) < 1e-9 && Math.abs(one.max[0] + one.min[0] - 20) < 1e-9)
  assert.deepEqual([one.min[2], one.max[2]], [9.3, 22.4])
  // The last tooth and the first stand side by side.
  assert.equal(snappedTeeth(gearFields({ ...spur, broken: [gone(0), gone(35), gone(12)] })).length, 2)
  // A right hand turns counter-clockwise going up: tooth 9 leans to −X.
  const [helical] = snappedTeeth(gearFields({ ...spur, helixDeg: 20, broken: [gone(9)] }))
  assert.ok(helical.min[0] < one.min[0] - 5 && helical.max[0] < one.max[0])
  // Kept before a gear's place was: nothing said.
  const { at: _at, ...old } = gearFields({ ...spur, broken: [gone(9)] })
  assert.deepEqual(snappedTeeth(old), [])
})

test('a gear put on the body: its band cleared outside the root circle, the gear joined there as a ring', async () => {
  const { tryCall, calls } = fake({ reverse_plane_describe: { origin: [0, 0, 9.3], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] } })
  const put = await gearOnto({ tryCall, body: 'Body turned', axis: 'z', gear: GEAR, name: 'Gear' })
  assert.deepEqual(put.features, ['Gear ring', 'Gear clear', 'Gear cleared', 'Gear'])
  const adds = calls.filter((c) => c.tool === 'reverse_feature_add').map((c) => c.args.feature)
  assert.deepEqual(calls[0].args.plane, { kind: 'world', axis: 'z', offset: 9.3 })
  const [ring, clear, cut, gear] = adds
  assert.deepEqual(ring.sketch.entities, [
    { kind: 'circle', c: [0.03, -0.01], r: 42.1542 },
    { kind: 'circle', c: [0.03, -0.01], r: 49.7133 },
  ])
  // The ring picked by a point between the circles, stood up over the face.
  assert.ok(Math.abs(Math.hypot(clear.regions[0].at[0] - 0.03, clear.regions[0].at[1] + 0.01) - (42.1542 + 49.7133) / 2) < 1e-3)
  assert.deepEqual(clear.extent, { kind: 'distance', from: 0, to: 13.1 })
  assert.deepEqual([cut.kind, cut.op, cut.body, cut.tool], ['boolean', 'cut', 'Body turned', 'Gear clear'])
  assert.equal(gear.kind, 'gear')
  assert.equal(gear.op, 'join')
  assert.equal(gear.target, 'Body turned')
  assert.equal(gear.bore, 83.2083)
  assert.deepEqual([gear.teeth, gear.module, gear.helixDeg, gear.from, gear.to, gear.phaseDeg], [34, 2.25, 29.3206, 9.3, 22.4, 4.6])
  // A plane facing against the axis: the face stood the other way.
  const back = fake({ reverse_plane_describe: { origin: [0, 0, 9.3], normal: [0, 0, -1], basisU: [1, 0, 0], basisV: [0, -1, 0] } })
  await gearOnto({ tryCall: back.tryCall, body: 'B', axis: 'z', gear: GEAR, name: 'Gear' })
  assert.equal(back.calls.find((c) => c.args.feature?.kind === 'extrude').args.feature.extent.to, -13.1)
  // A step refused: nothing more is asked, and the caller takes the part back.
  const refused = fake({ reverse_plane_describe: { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }, reverse_feature_add: (a) => (a.feature.kind === 'boolean' ? { status: 'failed', failed: [{ message: 'It meets nothing.' }] } : { status: 'ok' }) })
  assert.deepEqual(await gearOnto({ tryCall: refused.tryCall, body: 'B', axis: 'z', gear: GEAR, name: 'Gear' }), { refused: 'Gear cleared: It meets nothing.' })
  assert.ok(!refused.calls.some((c) => c.args.feature?.kind === 'gear'))
})

test('gears kept where the part fits as well, their numbers parameters; one that fits worse taken back', async () => {
  const frame = { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const read = { axis: 'z', gears: [GEAR, { ...GEAR, from: 25, to: 28, teeth: 20 }] }
  let scores = [41.2, 30]
  const { tryCall, calls } = fake({
    history_checkpoint: { checkpoint: 'c' },
    reverse_plane_describe: frame,
    reverse_parameter_add: { added: 5 },
    // An engine without root fillets: the gear's corners stay sharp.
    reverse_feature_update: (args) => (args.set?.rootFillet ? null : { updated: [{ status: 'ok' }] }),
  })
  const said = []
  const g = await gearsOnto({ tryCall, body: 'Body turned', read, T: 0.1, withinT: 12.2, score: async () => scores.shift(), log: (m) => said.push(m) })
  assert.deepEqual(g.made.map((m) => m.name), ['Gear 1'])
  assert.equal(g.withinT, 41.2)
  assert.deepEqual(g.made[0].parameters, ['teeth_gear1', 'module_gear1', 'pressure_gear1', 'helix_gear1', 'shift_gear1'])
  assert.equal(calls.filter((c) => c.tool === 'history_restore').length, 1)
  assert.match(said.join('\n'), /Gear 2 taken back: .* 30% within ±0\.1 mm against 41\.2%/)
  assert.match(said.join('\n'), /Gear 1: 34 teeth, module 2\.25, 14\.5°, 29\.32° right hand, shift 1\.364; .* 12\.2% → 41\.2%/)
})

test('the gears go on the body the part comes out best on, put on it again where another was tried last', async () => {
  const frame = { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const answers = { history_checkpoint: { checkpoint: 'c' }, reverse_plane_describe: frame, reverse_parameter_add: {}, reverse_feature_update: (args) => (args.set?.rootFillet ? null : { updated: [] }) }
  const read = { axis: 'z', gears: [GEAR] }
  const score = (turned, levels) => async (body) => (body === 'Body turned' ? turned : levels)
  const hosts = [{ axis: 'turned', withinT: 5 }, { axis: 'z levels', withinT: 6.8 }]
  const bodies = (calls) => calls.filter((c) => c.args.feature?.kind === 'gear').map((c) => c.args.feature.target)
  const a = fake(answers)
  const first = await gearsOnBest({ tryCall: a.tryCall, hosts, read, T: 0.1, scoreOf: score(60, 24) })
  assert.equal(first.host.axis, 'turned')
  assert.equal(first.withinT, 60)
  assert.deepEqual(bodies(a.calls), ['Body turned', 'Body z levels', 'Body turned'])
  assert.equal(a.calls.filter((c) => c.tool === 'history_restore').length, 2)
  const b = fake(answers)
  const last = await gearsOnBest({ tryCall: b.tryCall, hosts, read, T: 0.1, scoreOf: score(20, 24) })
  assert.equal(last.host.axis, 'z levels')
  assert.deepEqual(bodies(b.calls), ['Body turned', 'Body z levels'])
  // One body only: nothing to choose between. Worse on both: none.
  const c = fake(answers)
  assert.equal((await gearsOnBest({ tryCall: c.tryCall, hosts: [hosts[1]], read, T: 0.1, scoreOf: score(0, 24) })).host.axis, 'z levels')
  const d = fake(answers)
  assert.equal(await gearsOnBest({ tryCall: d.tryCall, hosts, read, T: 0.1, scoreOf: score(1, 1) }), null)
})

test('a gear’s axis as the turned axis, and what lies on its teeth', () => {
  assert.deepEqual(gearTurn({ axis: 'z', gears: [GEAR] }), { axis: 2, center: [0.03, -0.01], share: null })
  assert.deepEqual(gearTurn({ axis: 'y', gears: [{ axis: { origin: [1, 2, 3] } }] }), { axis: 1, center: [3, 1], share: null })
  const on = onTeeth([GEAR])
  assert.equal(on([45, 0, 15]), true)
  assert.equal(on([30, 0, 15]), false)
  assert.equal(on([45, 0, 25]), false)
  // Holes as scanholes.js gives them: one along a tooth space, one in the web, one through the hub's side.
  const hole = (start, end) => ({ dir: [0, 0, 1], start, end, radius: 1 })
  const web = hole([33, 0, 9], [33, 0, 22])
  const side = hole([24, 0, 30], [31, 0, 30])
  assert.deepEqual(holesOffTeeth([hole([3.8, 42.8, 9], [3.8, 42.8, 22]), web, side], [GEAR]), [web, side])
  assert.deepEqual(holesOffTeeth([web], []), [web])
})

test('a gear’s ends on the scan’s faces, its band cleared past an end only where nothing larger stands beyond', async () => {
    // A cut 1 mm beyond the bottom has a burr's outline outside the root circle, one beyond the top a flange's.
    const { tryCall, calls } = fake({ scan_pattern: (a) => ({ heights: a.at.map((h) => ({ at: h, length: h < 9 ? 4 : h > 22.7 ? 290 : 600 })) }) })
    const g = await gearFaces({ tryCall, gear: { ...GEAR, from: 9.31, to: 22.44 }, levels: [0, 9.03, 14.7, 22.6, 36.89] })
    assert.deepEqual([g.from, g.to], [9.03, 22.6])
    assert.deepEqual([g.clearFrom, g.clearTo], [0.6, 0])
    assert.deepEqual(calls.map((c) => c.args.at), [[10.03, 8.03], [21.6, 23.6]])
    assert.deepEqual(calls[0].args.radius, { min: 42.5041 })
    // The part ends with its teeth: nothing beyond at all.
    const ends = fake({ scan_pattern: (a) => ({ heights: a.at.map((h) => ({ at: h, length: h > 9.3 && h < 22.4 ? 600 : 0 })) }) })
    const alone = await gearFaces({ tryCall: ends.tryCall, gear: GEAR, levels: [] })
    assert.deepEqual([alone.clearFrom, alone.clearTo], [0.6, 0.6])
    // No face close by: where the teeth were counted. The scan not read: not cleared past.
    const none = fake({ scan_pattern: null })
    const far = await gearFaces({ tryCall: none.tryCall, gear: GEAR, levels: [14.7] })
    assert.deepEqual([far.from, far.to, far.clearFrom, far.clearTo], [9.3, 22.4, 0, 0])
    const put = fake({ reverse_plane_describe: { origin: [0, 0, 9.03], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] } })
    await gearOnto({ tryCall: put.tryCall, body: 'B', axis: 'z', gear: g, name: 'Gear' })
    assert.deepEqual(put.calls.find((c) => c.args.feature?.kind === 'extrude').args.feature.extent, { kind: 'distance', from: -0.6, to: 13.57 })
})

test('a gear’s outline for the scripts: one tooth, closed on to the next, its flanks the involute', () => {
  const spur = { teeth: 24, module: 2, pressureDeg: 20, helixDeg: 0, shift: 0, tipDiameter: 52, rootDiameter: 43 }
  const rolled = (g) => {
    const s = gearShape(g)
    const tooth = gearTooth(g)
    const ends = (p) => (p.poles ? [p.poles[0], p.poles.at(-1)] : [p.a, p.b])
    const pitch = (2 * Math.PI) / g.teeth
    for (let i = 0; i < tooth.length; i++) {
      const [, b] = ends(tooth[i])
      const [a] = ends(tooth[(i + 1) % tooth.length])
      const next = i + 1 < tooth.length ? a : [a[0] * Math.cos(pitch) - a[1] * Math.sin(pitch), a[0] * Math.sin(pitch) + a[1] * Math.cos(pitch)]
      assert.ok(Math.hypot(b[0] - next[0], b[1] - next[1]) < 1e-9, `piece ${i} meets the next`)
    }
    // Between its poles too: half a tooth's angle at each radius is the involute's.
    for (const p of tooth.filter((x) => x.poles)) {
      for (let i = 0; i + 3 < p.poles.length; i += 3) {
        const [a, b, c, d] = p.poles.slice(i, i + 4)
        const q = [0, 1].map((k) => (a[k] + 3 * b[k] + 3 * c[k] + d[k]) / 8)
        const r = Math.hypot(...q)
        assert.ok(Math.abs(Math.abs(Math.atan2(q[1], q[0])) - s.halfAt(r)) * r < 5e-4)
      }
    }
    return tooth.map((p) => p.kind[0]).join('')
  }
  assert.equal(rolled(spur), 'lsasla')
  assert.equal(rolled({ ...spur, rootFillet: 0.6 }), 'alsaslaa')
  assert.equal(rolled({ ...spur, teeth: 60, tipDiameter: 124, rootDiameter: 115, rootFillet: 0.5 }), 'asasaa', 'the root above the base circle: no foot')
  assert.equal(gearTooth({ ...spur, tipDiameter: 70 }), null, 'teeth that come to a point')
  assert.equal(gearTooth({ ...spur, rootFillet: 5 }), null, 'a root fillet that does not fit')
  assert.deepEqual(gearSections(spur, 1, 11).map((s) => [s.h, s.turn]), [[1, 0], [11, 0]])
  const turned = gearSections(GEAR, 9.3, 22.4)
  assert.ok(turned.length > 2 && turned.every((s, i) => !i || (s.turn - turned[i - 1].turn) * (180 / Math.PI) <= 3 + 1e-9))
})

test('a gear in the CAD scripts: drawn in FreeCAD; a spur gear a sketch and an extrude in Fusion and SOLIDWORKS, a helical one named there', () => {
  const f = { id: 9, kind: 'gear', name: 'Gear', ...GEAR, origin: [0.03, -0.01, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0], bore: 83.2083, op: 'join' }
  assert.equal(gearLine(f), 'an involute gear, 34 teeth, module 2.25, 14.5°, helix 29.32° right hand, shift 1.364, tip Ø97.427, root Ø84.408, a ring from Ø83.208 out, 13.1 mm wide along [0, 0, 1] from [0.03, -0.01, 9.3]')
  const named = /^Gear: an involute gear, 34 teeth, .* — make it with the CAD program's own gear tool and join it to the part$/
  const hub = [
    { id: 1, kind: 'sketch', name: 'Hub sketch', frame: { origin: [0, 0, 0], normal: [0, 0, 1], basisU: [1, 0, 0], basisV: [0, 1, 0] }, sketch: { entities: [{ id: 1, kind: 'circle', c: [0, 0], r: 41.9 }] } },
    { id: 2, kind: 'extrude', name: 'Hub', sketchId: 1, extent: { kind: 'distance', from: 0, to: 30 }, op: 'new' },
  ]
  const helical = scriptPlan({ features: [...hub, { ...f, target: 2 }] })
  assert.deepEqual([helical.steps.map((s) => s.kind), helical.missed], [['sketch', 'extrude', 'gear'], []])
  const macro = freecadMacro({ name: 'g', ...helical })
  assert.match(macro, /addObject\('Part::Loft', 'Gear2'\)/)
  assert.match(macro, /Part::Cylinder', 'Bore2'/)
  assert.match(macro, /r2\.Shapes = \[bodies\["b2"\], o2\]/, 'joined to the hub')
  const other = gearsAsSketches(helical.steps)
  assert.deepEqual([other.steps.map((s) => s.kind), other.missed.length], [['sketch', 'extrude'], 1])
  assert.match(other.missed[0], named)
  assert.match(fusionScript({ name: 'g', ...helical }), /MISSED = \["Gear: an involute gear/)
  assert.match(solidworksMacro({ name: 'g', ...helical }), /Note "Gear: an involute gear/)
  // A body of its own that a boolean joins: the other tools joined without it, and one with none left out.
  const steps = [{ ...helical.steps[2], key: 'b9' }, { kind: 'boolean', name: 'J', op: 'join', body: 'b2', tools: ['b9', 'b7'] }, { kind: 'boolean', name: 'K', op: 'join', body: 'b2', tools: ['b9'] }]
  assert.deepEqual([gearsAsSketches(steps).steps.map((s) => s.tools), gearsAsSketches(steps).missed[1]], [[['b7']], 'K: what it joins is not here'])
  // Spur: the outline stands where the first tooth does, a ring where it has a bore.
  const spur = scriptPlan({ features: [...hub, { ...f, helixDeg: 0, module: 2.58, phaseDeg: 90, target: 2 }] })
  assert.match(freecadMacro({ name: 'g', ...spur }), /addObject\('Part::Extrusion', 'Gear2'\)/)
  const drawn = fusionSteps(spur.steps)
  assert.deepEqual(drawn.map((s) => s.kind), ['sketch', 'extrude', 'sketch', 'extrude'])
  assert.deepEqual([drawn[2].teeth.n, drawn[2].pieces.length, drawn[2].u.map((v) => Math.round(v * 1e9) / 1e9)], [34, 1, [0, 1, 0]])
  assert.deepEqual([drawn[3].op, drawn[3].target, drawn[3].sketch], ['join', 'b2', 'Gear outline'])
  const bas = solidworksMacro({ name: 'g', ...spur })
  assert.equal(bas.split('\r\n').filter((l) => l.startsWith('    Around 34, ')).length, gearTooth({ ...f, helixDeg: 0, module: 2.58 }).length)
  assert.ok(bas.split('\r\n').every((l) => l.length < 1023), 'a line VBA takes')
  // Numbers that make no gear: named, in every program.
  const none = scriptPlan({ features: [{ ...f, tipDiameter: 300 }] })
  assert.deepEqual([none.steps, none.missed.length], [[], 1])
  assert.match(none.missed[0].replace('300', '97.427'), named)
  assert.deepEqual([leftOutWords([f]), leftOutWords([{ ...f, tipDiameter: 300 }])], ['', '1 gear'])
})

test('a gear whose windows or spokes repeat four times over the whole cut is read at its rim', async () => {
  const wheel = (over = {}) =>
    fake({
      scan_pattern: (a) => ({ heights: [a.axis !== 'Z' ? { count: 1, score: 0.1 } : a.radius ? { count: 24, score: 0.98, ...over } : { count: 4, score: 0.9 }] }),
      scan_gear: { gears: [{ ...GEAR, teeth: 24, shift: 0 }] },
    })
  const spans = { x: [-26, 26], y: [-26, 26], z: [0, 12] }
  const w = wheel()
  const read = await readGears({ tryCall: w.tryCall, T: 0.1, spans })
  assert.deepEqual([read.gears.map((g) => g.teeth), read.rim], [[24], true])
  assert.deepEqual(w.calls.at(-1), { tool: 'scan_gear', args: { axis: 'Z', radius: { min: 18.72 } } })
  // A coarse gear's roots would be cut off so far out; with nothing known of its size, or four at the rim too, it is none.
  assert.equal(await readGears({ tryCall: wheel({ count: 8 }).tryCall, T: 0.1, spans }), null)
  assert.equal(await readGears({ tryCall: wheel().tryCall, T: 0.1 }), null)
  assert.equal(await readGears({ tryCall: wheel({ count: 4 }).tryCall, T: 0.1, spans }), null)
  // Not round, or not about the axis: its rim is not asked for.
  for (const x of [[-26, 40], [-40, 12]]) {
    const plate = wheel()
    assert.equal(await readGears({ tryCall: plate.tryCall, T: 0.1, spans: { ...spans, x } }), null)
    assert.ok(!plate.calls.some((c) => c.args.radius))
  }
})

/** A section's chain round the points given. */
const ring = (n, f) => Array.from({ length: n }, (_, i) => f((2 * Math.PI * i) / n))
const rect = (x0, y0, x1, y1) => [[x0, y0], [(x0 + x1) / 2, y0], [x1, y0], [x1, (y0 + y1) / 2], [x1, y1], [(x0 + x1) / 2, y1], [x0, y1], [x0, (y0 + y1) / 2]]
const round = (r, at = [0, 0]) => ring(96, (t) => [at[0] + r * Math.cos(t), at[1] + r * Math.sin(t)])
/** A bore Ø12 with a keyway 4 wide to 8.2. */
const KEYED = [...ring(96, (t) => [6 * Math.cos(t), 6 * Math.sin(t)]).filter(([x, y]) => x < 0 || Math.abs(y) > 2), ].sort((p, q) => ((Math.atan2(p[1], p[0]) + 2 * Math.PI) % (2 * Math.PI)) - ((Math.atan2(q[1], q[0]) + 2 * Math.PI) % (2 * Math.PI)))
KEYED.push([8.2, -2], [8.2, 2])
const chain = (index, sheet, closed = true) => ({ index, closed, sheet })
/** A section of a gear with its axis at [0, 0]: its teeth, the bore, a window, a speck, and a hole past the root circle. */
const CHAINS = [chain(0, round(26)), chain(1, KEYED), chain(2, rect(-9, 10, 9, 18)), chain(3, round(0.5, [-14, 0])), chain(4, round(1, [22, 0])), chain(5, rect(10, -5, 15, 5), false)]
const AT = { center: [0, 0], rootR: 21.5 }

test("a gear's openings: its windows and a bore with a keyway, not a plain bore, a speck or what lies in the teeth", () => {
  const found = openingsOf(CHAINS, AT)
  assert.deepEqual(found.map((o) => [o.index, o.kind]), [[1, 'keyway'], [2, 'window']])
  assert.ok(Math.abs(found[1].area - 144) < 1e-9 && Math.abs(found[1].inside[0]) < 9 && Math.abs(found[1].inside[1] - 14) < 1)
  assert.deepEqual(openingsOf([chain(0, round(6))], AT), [])
  assert.deepEqual(openingsOf(null, AT), [])
  // A boss standing in the window: not cut.
  assert.deepEqual(openingsOf([CHAINS[2], chain(7, round(2, [0, 14]))], AT).map((o) => o.index), [7])
  const w = found[1]
  assert.ok(sameOpening(w, { ...w, min: [-9.1, 10.1], area: 146 }))
  assert.ok(!sameOpening(w, { ...w, area: 100 }))
  assert.ok(!sameOpening(w, found[0]))
})

test('the openings are cut where three cuts agree and the part fits better; else the sketch and the cut come off', async () => {
  const gear = { ...GEAR, from: 0, to: 12, axis: { origin: [0, 0, 0], dir: [0, 0, 1] }, rootDiameter: 43 }
  const plane = { origin: [0, 0, 6], basisU: [1, 0, 0], basisV: [0, 1, 0] }
  const run = async ({ now, chains = () => CHAINS, hits = [{ z: 1 }], regions = [{ key: 'a' }, { key: 'b' }] }) => {
    const f = fake({ section_cut: (a) => ({ section: { id: a.name } }), section_get: (a) => ({ plane, chains: chains(a.section) }), reverse_body_probe: { rays: [{ hits }] } })
    const fitted = []
    const out = await cutOpenings({
      tryCall: f.tryCall, body: 'Body turned', gear, across: { i: 2, plane: 'XY' }, ends: { lo: 0, hi: 12 }, withinT: 90, scoreOf: async () => now,
      fit: async (...a) => (fitted.push(a), { regions }), picks: (r) => r.map((x) => x.key),
    })
    return { out, fitted, calls: f.calls, removed: f.calls.filter((c) => c.tool === 'reverse_feature_remove').map((c) => c.args.feature) }
  }
  const good = await run({ now: 98 })
  assert.deepEqual(good.out, { features: ['Gear openings sketch', 'Gear openings'], windows: 1, keyway: true, words: '1 window and a keyway', withinT: 98 })
  // Fitted on the middle cut, those chains alone: none of the teeth.
  assert.deepEqual(good.fitted, [['Gear openings sketch', 'Gear openings 1', [1, 2]]])
  const cut = good.calls.find((c) => c.tool === 'reverse_feature_add').args.feature
  assert.deepEqual([cut.op, cut.target, cut.regions, cut.extent], ['cut', 'Body turned', ['a', 'b'], { kind: 'symmetric', total: 14 }])
  assert.deepEqual(good.removed, [])
  const worse = await run({ now: 90.1 })
  assert.deepEqual([worse.out, worse.removed], [null, ['Gear openings', 'Gear openings sketch']])
  // It would not be fitted with any region.
  assert.deepEqual([(await run({ now: 98, regions: [] })).out, (await run({ now: 98, regions: [] })).removed], [null, ['Gear openings sketch']])
  // One cut shows no opening: a pocket, not cut through.
  const pocket = await run({ now: 98, chains: (id) => (id.endsWith('3') ? CHAINS.slice(0, 1) : CHAINS) })
  assert.deepEqual([pocket.out, pocket.fitted], [null, []])
  // The body is open there already.
  assert.equal((await run({ now: 98, hits: [], chains: () => [CHAINS[0], CHAINS[2]] })).out, null)
})

test('a gear’s root rounded where the part fits the scan better: each size tried, the largest the gap refuses passed over, the best kept', async () => {
  const gear = { teeth: 34, module: 2, rootDiameter: 60, tipDiameter: 72 }
  let fillet = 0
  let marks = 0
  const calls = []
  // The gap will not take R0.76 (0.38 modules) and says the most it takes, 0.334 modules: R0.66 tried next, the best.
  const fit = { 0: 50, 0.66: 53.4, 0.6: 53, 0.4: 52.5, 0.2: 51 }
  const tryCall = async (tool, args, opts) => {
    calls.push(tool)
    if (tool === 'history_checkpoint') return { json: { checkpoint: `m${++marks}` } }
    if (tool === 'history_restore') return ((fillet = 0), { json: {} })
    if (tool === 'reverse_feature_update') {
      if (args.set.rootFillet > 0.7) return (opts?.refused?.(new Error('invalid_input: The root fillet does not fit between the teeth: at most 0.334 modules.')), null)
      fillet = args.set.rootFillet
      return { json: { status: 'ok' } }
    }
    return null
  }
  const lines = []
  const kept = await roundRoots({ tryCall, name: 'Gear', gear, withinT: 50, score: async () => fit[fillet], log: (m) => lines.push(m) })
  assert.deepEqual(kept, { radius: 0.66, withinT: 53.4 })
  assert.equal(fillet, 0.66)
  assert.match(lines[0], /^Gear: its root rounded R0\.66 \(0\.33 modules\): 53\.4% within tolerance, 50% with the corner sharp$/)
  // No better than sharp: left sharp, said; an engine without the option leaves it sharp and says nothing.
  const none = await roundRoots({ tryCall, name: 'Gear', gear, withinT: 53.6, score: async () => fit[fillet], log: (m) => lines.push(m) })
  assert.equal(none, null)
  assert.equal(fillet, 0)
  assert.match(lines[1], /root left sharp/)
  const old = await roundRoots({ tryCall: async (tool) => (tool === 'history_checkpoint' ? { json: { checkpoint: 'x' } } : tool === 'reverse_feature_update' ? null : { json: {} }), name: 'Gear', gear, withinT: 50, score: async () => 50, log: (m) => lines.push(m) })
  assert.equal(old, null)
  assert.equal(lines.length, 2)
  assert.deepEqual(gearFields({ ...gear, helixDeg: 0, pressureDeg: 20, shift: 0, from: 0, to: 10, rootFillet: 0.6 }).rootFillet, 0.6)
})

/** An 18-tooth gear of module 2.5, 20°, as the tree has it, 12 mm wide about [1, 2]. */
const SMALL = { kind: 'gear', name: 'Gear', origin: [1, 2, 0], dir: [0, 0, 1], zeroDir: [1, 0, 0], from: 0, to: 12, teeth: 18, module: 2.5, pressureDeg: 20, helixDeg: 0, shift: 0, tipDiameter: 50, rootDiameter: 38.75 }
/** That gear's teeth as reverse.body.describe lists them: a tooth's two feet, its tip and the root beside it, each with its four edges, and a flat for the end. */
function toothedBody(g = SMALL) {
  const faceList = []
  const edgeList = []
  const base = baseRadius(g)
  const at = (r, a, z) => [g.origin[0] + r * Math.cos(a), g.origin[1] + r * Math.sin(a), z]
  // The rectangle or the arc between two places, up the gear's width.
  const face = (kind, [r0, a0], [r1, a1], more) => {
    const index = faceList.length
    const [rm, am] = [(r0 + r1) / 2, (a0 + a1) / 2]
    for (const z of [0, 12]) edgeList.push({ kind: kind === 'plane' ? 'line' : 'circle', faces: [index], ends: [at(r0, a0, z), at(r1, a1, z)], mid: at(rm, am, z), axis: [0, 0, 1] })
    for (const [r, a] of [[r0, a0], [r1, a1]]) edgeList.push({ kind: 'line', faces: [index], ends: [at(r, a, 0), at(r, a, 12)], mid: at(r, a, 6) })
    const wide = kind === 'plane' ? Math.abs(r1 - r0) : r0 * Math.abs(a1 - a0)
    faceList.push({ index, kind, area: 12 * wide, centroid: at(rm, am, 6), madeBy: { name: 'Gear' }, ...more })
  }
  for (let k = 0; k < g.teeth; k++) {
    const a = (2 * Math.PI * k) / g.teeth
    const half = 0.1
    for (const s of [-1, 1]) face('plane', [g.rootDiameter / 2, a + s * half], [base, a + s * half], { normal: [-s * Math.sin(a + s * half), s * Math.cos(a + s * half), 0] })
    face('cylinder', [g.tipDiameter / 2, a - 0.03], [g.tipDiameter / 2, a + 0.03], { axis: [0, 0, 1], center: at(0, 0, 6), radius: g.tipDiameter / 2, side: 'boss' })
    face('cylinder', [g.rootDiameter / 2, a + half], [g.rootDiameter / 2, a + (2 * Math.PI) / g.teeth - half], { axis: [0, 0, 1], center: at(0, 0, 6), radius: g.rootDiameter / 2, side: 'boss' })
  }
  return { name: 'Body turned', faceList, edgeList }
}

test('a gear’s flat feet under its base circle, and a tooth made whole, are left out of the angle check; the same flat made by anything else is not', () => {
  assert.ok(Math.abs(baseRadius(SMALL) - 22.5 * Math.cos(Math.PI / 9)) < 1e-9)
  // Tooth 4 had snapped off, all but 0.25 mm of it; tooth 9 is worn.
  const read = [{ ...gearFields({ ...GEAR, ...SMALL, axis: SMALL, broken: [{ index: 4, angleDeg: 80, tipShort: 5.37 }, { index: 9, angleDeg: 180, tipShort: 0.6 }] }), name: 'Gear' }]
  const body = toothedBody()
  // A foot's own shape, cut by another feature: a keyway's side, say.
  const foot = body.faceList[0]
  const other = { ...foot, index: 500, madeBy: { name: 'Extrude 2' } }
  // And flats the gear made that are no feet: its end, one standing past the base circle, one not through the axis.
  const past = body.edgeList.filter((x) => x.faces[0] === 0).map((x) => ({ ...x, faces: [501], ends: x.ends.map((p) => [p[0] + 1.5, p[1], p[2]]), mid: [x.mid[0] + 1.5, x.mid[1], x.mid[2]] }))
  const skew = { ...foot, index: 502, normal: [Math.sin(0.4), Math.cos(0.4), 0] }
  const given = {
    ...body,
    faceList: [...body.faceList, other, { ...foot, index: 501 }, skew, { ...foot, index: 503, normal: [0, 0, 1] }],
    edgeList: [...body.edgeList, ...past, ...[500, 502, 503].flatMap((i) => body.edgeList.filter((x) => x.faces[0] === 0).map((x) => ({ ...x, faces: [i] })))],
  }
  const { bodies, teeth } = teethApart([given], [SMALL], read)
  assert.deepEqual(teeth, [{ gear: 'Gear', feet: 36, whole: 1, rootDiameter: 38.75, baseDiameter: 42.2862 }])
  assert.deepEqual(bodies[0].faceList.filter((f) => f.kind === 'plane').map((f) => f.index), [500, 501, 502, 503])
  // The other teeth's tips and every root stay.
  assert.equal(bodies[0].faceList.filter((f) => f.kind === 'cylinder').length, 35)
  assert.equal(teethWords(teeth), '36 flat feet of the teeth of Gear, between its root circle Ø38.75 and its base circle Ø42.29, and 1 face of its teeth made whole')
  assert.equal(teethWords([{ ...teeth[0], feet: 0, whole: 2 }]), '2 faces of the teeth of Gear made whole')
  // By the gear as it stands in the tree: one of module 3 has its circles elsewhere, and these flats are none of its feet.
  assert.equal(teethApart([given], [{ ...SMALL, module: 3, rootDiameter: 46.5 }]).teeth, null)
  // No gear, or none read off the scan: nothing taken out but the feet.
  assert.deepEqual(teethApart([given], []), { bodies: [given], teeth: null })
  assert.equal(teethApart([given], [SMALL]).teeth[0].whole, 0)
  assert.equal(teethWords(null), '')
})

test('the angle check stays as strict beside a gear: a flat 6° off the scan is off, a foot 6° off is not judged', () => {
  const body = toothedBody()
  const foot = body.faceList[0]
  const wall = { ...foot, index: 500, madeBy: { name: 'Extrude 2' }, centroid: foot.centroid.map((v, k) => v + (k === 2 ? 20 : 0)) }
  const up = body.edgeList.filter((x) => x.faces[0] === 0).map((x) => ({ ...x, faces: [500], ends: x.ends.map((p) => [p[0], p[1], p[2] + 20]), mid: [x.mid[0], x.mid[1], x.mid[2] + 20] }))
  const given = { ...body, faceList: [...body.faceList, wall], edgeList: [...body.edgeList, ...up] }
  // Readings on both, the scan leaning 6° across each.
  const [positions, values] = [[], []]
  const [root, base] = [SMALL.rootDiameter / 2, baseRadius(SMALL)]
  for (const z0 of [0, 20]) for (let i = 0; i < 10; i++) for (let j = 0; j < 30; j++) {
    const r = root + ((i + 0.5) / 10) * (base - root)
    positions.push(1 + r * Math.cos(-0.1), 2 + r * Math.sin(-0.1), z0 + ((j + 0.5) / 30) * 12)
    values.push((r - (root + base) / 2) * Math.tan((6 * Math.PI) / 180))
  }
  const readings = { positions, values, count: values.length }
  const off = (bodies) => angleCheck(elementsOf(bodies), readings, { T: 0.1 }).elements.filter((e) => e.verdict === 'off').map((e) => e.features)
  // The two lie in one plane, and are read as one.
  assert.deepEqual(off([given]), [['Gear', 'Extrude 2']])
  assert.deepEqual(off(teethApart([given], [SMALL]).bodies), [['Extrude 2']])
})

/** An engine whose cuts across Z repeat as often as the gear's teeth: whole as scan.gear first reads it, and above(radius) as it reads it from that radius out. */
const wholeGear = (whole, above = () => null) =>
  fake({
    scan_pattern: (a) => ({ heights: a.axis === 'Z' ? [{ count: whole.teeth, score: 0.95 }] : [] }),
    scan_gear: (a) => ({ gears: [typeof a.axis === 'string' ? whole : above(a.radius.min)].filter(Boolean) }),
  })
/** The bench's whole 18-tooth gear of module 2.5, 20°, as the engine first reads it: its flanks from under the base circle, 42.29, too. */
const FEET = { ...GEAR, from: 0, to: 12, teeth: 18, module: 2.5, pressureDeg: 25, helixDeg: 0, shift: -0.01, tipDiameter: 50.03, rootDiameter: 38.62, baseDiameter: 40.78, flankRms: 0.109, broken: [] }

test('a whole gear is read again above its base circle, and taken from there where its flanks lie closer', async () => {
  const upper = { ...FEET, pressureDeg: 20, rootDiameter: 40.9, baseDiameter: 42.29, flankRms: 0.011 }
  const a = wholeGear(FEET, () => upper)
  const [g] = (await readGears({ tryCall: a.tryCall, T: 0.1 })).gears
  assert.deepEqual([g.pressureDeg, g.flankRms, g.rootDiameter], [20, 0.011, 38.62])
  // The same band, about the teeth's own axis, from a fifth of their height up: once, for its base circle lies under what was read.
  const again = a.calls.filter((c) => c.tool === 'scan_gear').slice(1).map((c) => c.args)
  assert.deepEqual(again, [{ axis: { origin: GEAR.axis.origin, dir: GEAR.axis.dir }, from: 0, to: 12, teeth: 18, radius: { min: 20.451 } }])
  // A 12-tooth one, whose whole flanks lie so far off that it was no gear.
  assert.equal((await readGears({ tryCall: wholeGear({ ...FEET, flankRms: 0.41 }, () => upper).tryCall, T: 0.1 })).gears.length, 1)
  // The base circle higher still: from two fifths up.
  const high = wholeGear(FEET, (min) => (min < 21 ? { ...upper, baseDiameter: 43, flankRms: 0.05 } : upper))
  assert.equal((await readGears({ tryCall: high.tryCall, T: 0.1 })).gears[0].flankRms, 0.011)
  assert.equal(high.calls.filter((c) => c.tool === 'scan_gear').length, 3)
  // No closer, or not read: as it was.
  for (const above of [() => ({ ...upper, flankRms: 0.09 }), () => null]) assert.deepEqual((await readGears({ tryCall: wholeGear(FEET, above).tryCall, T: 0.1 })).gears, [FEET])
  // An involute down to its roots (the Artec gear): not read again at all.
  const down = wholeGear(GEAR, () => assert.fail('read again'))
  assert.deepEqual((await readGears({ tryCall: down.tryCall, T: 0.1 })).gears, [GEAR])
})

test('a spline whose flanks lie near an involute is no gear; a stub gear, and one whose gaps were not seen to the bottom, are', async () => {
  const read = async (more) => {
    const said = []
    const got = await readGears({ tryCall: wholeGear({ ...FEET, baseDiameter: 30, flankRms: 0.012, ...more }).tryCall, T: 0.1, log: (m) => said.push(m) })
    return [got?.gears.length ?? 0, said.join('\n')]
  }
  // As the engine reads them: ten straight sides, 32 × 38; DIN 5480, 20 teeth of module 2 at 30°; six straight sides, 26 × 32,
  // and sixteen of SAE's deep ones, their sizes as read from two fifths of their height up; those sixteen read whole.
  for (const spline of [
    { teeth: 10, module: 3.5, pressureDeg: 20, shift: -0.188, tipDiameter: 38.29, rootDiameter: 31.35, flankRms: 0.119 },
    { teeth: 20, module: 1.8439, pressureDeg: 20, shift: 1.058, tipDiameter: 41.83, rootDiameter: 37.53 },
    { teeth: 6, module: 5.08, pressureDeg: 14.5, shift: -0.73, tipDiameter: 32.46, rootDiameter: 25.05, flankRms: 0.126 },
    { teeth: 16, module: 2.5, pressureDeg: 25, shift: -0.26, tipDiameter: 40.15, rootDiameter: 31.87, flankRms: 0.073 },
    { teeth: 16, module: 2.25, pressureDeg: 20, shift: 0.256, tipDiameter: 40.16, rootDiameter: 31.88, flankRms: 0.169 },
  ]) {
    const [n, said] = await read(spline)
    assert.equal(n, 0)
    assert.match(said, /repeats (6|10|16|20) times round Z.* is no gear \(its teeth stand (0\.73|0\.99|1\.17|1\.66|1\.84) modules high and reach 0\.\d\d past their middle line, as a spline's do\)$/)
  }
  // Eight straight sides, 32 × 38, read three times over: how far off the whole reading lay is not lost on the way.
  const first = { ...FEET, teeth: 8, module: 4.233, pressureDeg: 14.5, shift: -0.21, tipDiameter: 38.44, rootDiameter: 31.25, baseDiameter: 32.79, flankRms: 0.111 }
  const closer = (min) => (min < 17 ? { ...first, module: 4.5, pressureDeg: 17.5, shift: -0.37, baseDiameter: 34.33, flankRms: 0.054 } : { ...first, module: 4.705, pressureDeg: 20, shift: -0.44, baseDiameter: 35.37, flankRms: 0.035 })
  const got = await readGears({ tryCall: wholeGear(first, closer).tryCall, T: 0.1 })
  assert.deepEqual([got.gears.length, got.axis, got.splines.map((s) => s.teeth)], [0, 'z', [8]])
  // A stub gear, 0.8 and 1 module; a cam belt's wheel as it was scanned, its low teeth on involutes from root to tip; a gear whose gaps are filled 1.2 modules under the tips.
  assert.equal((await read({ pressureDeg: 20, shift: 0, tipDiameter: 49, rootDiameter: 40 }))[0], 1)
  assert.equal((await read({ teeth: 44, module: 3, pressureDeg: 22.5, shift: -0.659, tipDiameter: 131.99, rootDiameter: 126.69, flankRms: 0.024 }))[0], 1)
  assert.equal((await read({ pressureDeg: 20, shift: 0, tipDiameter: 50, rootDiameter: 44 }))[0], 1)
})
