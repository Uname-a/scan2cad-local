// SPDX-License-Identifier: AGPL-3.0-only
// A curve in 3D read off the scan (PARITY.md X15, public/studio/curvemaths.js), what it leads (X17, X20) and what the
// part's own files say of it (makers.js, cadscript.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SOURCES, begun, betweenAt, clicked, endsOf, lastSpot, limitOf, lineThrough, nearestOn, pressWas, put, readingOf, sourceOf, spotsOf, standsAt, stateOf, stationNear, wants, whyNot } from '../public/studio/curvemaths.js'
import { badlyLed, outOfOrder, outlineOf, passesBy } from '../public/studio/ledwell.js'
import { changedIn, copiesOf, howOf, motionOf, patternFor, placeAfter } from '../public/studio/repeatmaths.js'
import { takenFrom } from '../public/studio/featurecopy.js'
import { madeFrom } from '../src/makers.js'
import { cadScripts, leftOutWords, scriptPlan } from '../src/cadscript.js'

const close = (a, b, by = 1e-6) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < by), `${a} is not ${b}`)
/** Stations round a quarter of a circle of radius r after a straight of 10 along X, n of them, as the engine gives them. */
const bent = (n, r = 10) => {
  const all = 10 + (Math.PI / 2) * r
  return Array.from({ length: n }, (_, i) => {
    const s = (all * i) / (n - 1)
    const a = Math.max(0, s - 10) / r
    const normal = [Math.cos(a), Math.sin(a), 0]
    return { s, origin: s < 10 ? [s, 0, 0] : [10 + r * Math.sin(a), r * (1 - Math.cos(a)), 0], normal, basisU: [-normal[1], normal[0], 0], basisV: [0, 0, 1] }
  })
}

test('each source asks for what it still needs, and is sent once it has it', () => {
  for (const by of Object.keys(SOURCES)) assert.ok(wants(begun(by)) && sourceOf(begun(by)) === null, by)
  let s = clicked(begun('points'), [1, 2, 3])
  assert.match(wants(s), /one more/)
  s = clicked(s, [4, 5, 6])
  assert.deepEqual(sourceOf(s), { by: 'points', points: [[1, 2, 3], [4, 5, 6]], on: 'scan', follow: true })
  assert.match(wants({ ...s, closed: true }), /one more/)
  assert.deepEqual(sourceOf({ ...s, on: 'free' }), { by: 'points', points: [[1, 2, 3], [4, 5, 6]], on: 'free' })
  assert.deepEqual(sourceOf(clicked(begun('crease'), [1, 0, 0])), { by: 'crease', points: [[1, 0, 0]] })
  assert.deepEqual(begun('crease', s).points, s.points, 'the places clicked go along to where they serve')
  assert.deepEqual(begun('rim', s).points, [])
  assert.deepEqual(sourceOf(begun('project', null, { sketchId: 3 })), { by: 'project', sketchId: 3, way: 'both' })
  assert.deepEqual(sourceOf({ ...begun('offset', null, { curve: 4 }), distance: -2, on: 7 }), { by: 'offset', curve: 4, distance: -2, on: 7 })
  assert.match(wants({ ...begun('offset', null, { curve: 4 }), distance: 0 }), /how far/i)
})

test('a rim: the face, then which of its rims; two faces: one, the other, and the last one again', () => {
  const rim = clicked(clicked(begun('rim'), [1, 1, 1]), [2, 2, 2])
  assert.deepEqual(sourceOf(rim), { by: 'rim', at: [1, 1, 1], near: [2, 2, 2] })
  assert.deepEqual(sourceOf({ ...rim, open: true }), { by: 'rim', at: [1, 1, 1], open: true })
  let two = clicked(clicked(begun('meet'), [1, 0, 0]), [0, 1, 0])
  assert.deepEqual(sourceOf(two), { by: 'meet', sides: [{ at: [1, 0, 0] }, { at: [0, 1, 0] }] })
  two = clicked(two, [0, 2, 0])
  assert.deepEqual(two.sides, [{ at: [1, 0, 0] }, { at: [0, 2, 0] }])
  const plane = { ...two, sides: [{ plane: { kind: 'world', axis: 'z' } }, { plane: { kind: 'world', axis: 'x' } }] }
  assert.match(wants(plane), /without end/)
  assert.deepEqual(clicked({ ...plane, sides: [plane.sides[0], null] }, [3, 0, 0]).sides[1], { at: [3, 0, 0] })
})

test('a tube: from under the wall clicked, along it to the second click, whatever its height on the wall', () => {
  let s = clicked(begun('tube'), [0, 0, 5], { normal: [0, 0, 1] })
  close(s.start, [0, 0, 4.7])
  assert.match(wants(s), /further along/)
  s = clicked(s, [10, 0, 5.2], { normal: [0, 0, 1] })
  close(s.dir, [1, 0, 0])
  assert.equal(sourceOf(s).both, true)
  const again = clicked(s, [3, 0, 5], { normal: [0, 0, 1] })
  assert.equal(again.dir, null, 'a third click begins anew')
})

test('places are dragged, taken out and put between, and a curve there is opens as it was made', () => {
  const s = { ...begun('points'), points: [[0, 0, 0], [5, 0, 0], [10, 0, 0]] }
  assert.deepEqual(spotsOf(s).map((x) => x.key), [0, 1, 2])
  assert.deepEqual(put(s, 1, [5, 1, 0]).points[1], [5, 1, 0])
  assert.deepEqual(put(s, 1, null).points, [[0, 0, 0], [10, 0, 0]])
  assert.equal(lastSpot(s), 2)
  const run = Array.from({ length: 21 }, (_, i) => [i / 2, 0, 0])
  const hit = nearestOn([7.2, 0.3], run, (p) => [p[0], p[1]])
  assert.ok(Math.abs(hit.off - 0.3) < 1e-9 && Math.abs(hit.at[0] - 7.2) < 1e-9)
  assert.deepEqual(clicked(s, hit.at, { between: betweenAt(s.points, run, hit.i) }).points.map((p) => p[0]), [0, 5, 7.2, 10])
  assert.equal(put({ ...begun('tube'), start: [1, 1, 1], dir: [1, 0, 0] }, 'start', null).dir, null)
  for (const source of [
    { by: 'points', points: [[0, 0, 0], [1, 0, 0]], on: 'middle', follow: true },
    { by: 'crease', points: [[0, 0, 0]], angleDeg: 15 },
    { by: 'rim', at: [0, 0, 0], on: 4 },
    { by: 'meet', sides: [{ at: [0, 0, 0], angleDeg: 10 }, { body: 3, face: { kind: 'plane' } }], reach: 2 },
    { by: 'tube', start: [0, 0, 0], dir: [1, 0, 0], both: false, maxLength: 9 },
    { by: 'offset', curve: 2, distance: 3 },
  ]) assert.deepEqual(sourceOf(stateOf({ source })), source, source.by)
})

test('the line drawn bends as the stations say and has its corners', () => {
  const run = lineThrough(bent(9))
  // On the circle to a hundredth of a millimetre, from nine stations 3.2 mm apart.
  for (const [x, y] of run.filter((p) => p[0] > 10.01)) assert.ok(Math.abs(Math.hypot(x - 10, y - 10) - 10) < 0.02, `${x}, ${y}`)
  const corner = lineThrough([{ origin: [0, 0, 0], normal: [1, 0, 0] }, { origin: [9, 0, 0], normal: [1, 0, 0] }, { origin: [10, 1, 0], normal: [0, 1, 0] }])
  close(corner[2], [10, 0, 0])
  assert.equal(endsOf(run).length, 6 * (run.length - 1))
  const ring = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y], i) => ({ origin: [x, y, 0], normal: [[1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 0]][i].map((v) => v / Math.SQRT2) }))
  assert.deepEqual(lineThrough(ring, true).at(-1), [0, 0, 0], 'a closed one comes back')
})

test('what is said of a curve: its length, how far off the scan, and the limits where they matter', () => {
  assert.equal(readingOf({ length: 42.125, offScan: { rms: 0.0123, max: 0.25, at: [0, 0, 0] } }), '42.13 mm long, off the scan by 0.012 mm on average, 0.250 mm at most')
  assert.match(readingOf({ length: 9, offScan: { rms: 0, max: 0, at: [0, 0, 0] } }, 7), /off the body by 0\.000 mm/, 'laid on a body, it was held against that')
  assert.match(readingOf({ length: 10, closed: true, tubeSize: 6 }), /closed, in a tube Ø 6/)
  assert.match(limitOf(begun('tube')), /short of the tube/)
  assert.match(limitOf(begun('offset')), /0\.2 mm off/)
  assert.equal(limitOf({ ...begun('offset'), on: 3 }), '')
  assert.equal(limitOf(begun('points')), '')
  assert.match(limitOf({ ...begun('rim'), on: 3, near: [1, 2, 3] }), /takes the nearest one left/)
  assert.equal(limitOf({ ...begun('rim'), on: 3 }), '')
})

test('a press dragged with no place in hand is no click where it is let go; a curve that did not build stays so when it is asked for again', () => {
  assert.equal(pressWas({ moved: false }), 'click')
  assert.equal(pressWas({ moved: false, far: true }), 'turn')
  assert.equal(pressWas({ moved: true, far: true }), 'drag')
  // A change's answer, and a reading of the feature.
  assert.equal(whyNot({ feature: { id: 3 }, result: { status: 'failed', message: 'Too tight.' } }), 'Too tight.')
  assert.equal(whyNot({ id: 3, kind: 'curve', status: 'failed', message: 'Too tight.' }), 'Too tight.')
  assert.equal(whyNot({ id: 3, status: 'failed' }), '')
  assert.equal(whyNot({ id: 3, kind: 'curve', result: { status: 'ok', curve: { length: 4 } } }), null)
  assert.equal(whyNot(null), null)
})

test('sections picked out of the order they lie in, and a guide beside its section, are said (PARITY.md X17)', async () => {
  const box = (name, z, x = 0, a = 5) => ({ name, frame: { origin: [0, 0, z], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, runs: [[[x - a, -a, z], [x + a, -a, z], [x + a, a, z], [x - a, a, z], [x - a, -a, z]]] })
  assert.equal(outOfOrder([box('A', 0), box('B', 20), box('C', 40)]), null)
  assert.deepEqual(outOfOrder([box('A', 0), box('C', 40), box('B', 20)]), { name: 'B', before: 'C' })
  assert.equal(outOfOrder([box('A', 0), box('B', 40)]), null, 'two have no order')
  assert.equal(outOfOrder([box('A', 0), box('B', 25, 10), box('C', 0, 20)]), null, 'a U goes back by its own way')
  const section = box('S', 0)
  assert.equal(passesBy([[5, 0, 0], [8, 0, 50]], section), 0, 'on its edge')
  assert.ok(Math.abs(passesBy([[12, 0, 0], [14, 0, 50]], section) - 7) < 1e-9)
  assert.ok(Math.abs(passesBy([[12, 0, -5], [12, 0, 50]], section) - 7) < 1e-9, 'where it crosses the plane, not where it begins')
  assert.equal(passesBy([[12, 0, 30], [14, 0, 50]], section), null, 'it does not come by')
  const drawn = { frame: section.frame, sketch: { entities: [{ id: 1, kind: 'circle', c: [0, 0], r: 5 }, { id: 2, kind: 'line', a: [0, 0], b: [9, 0], construction: true }] } }
  assert.equal(outlineOf(drawn).length, 1)
  assert.ok(outlineOf(drawn)[0].every((p) => Math.abs(Math.hypot(...p) - 5) < 1e-9))
  const rows = { 1: { name: 'Low', z: 0 }, 2: { name: 'Mid', z: 10 }, 3: { name: 'High', z: 30 }, 4: { name: 'Beside', kind: 'curve' } }
  const by = { featureFull: async (id) => ({ kind: 'sketch', ...rows[id], ...drawn, frame: { ...section.frame, origin: [0, 0, rows[id].z ?? 0] } }), runOf: async () => [[12, 0, 0], [14, 0, 50]] }
  assert.match((await badlyLed('loft', { sketches: [1, 3, 2] }, by)).join(), /^“Mid” lies back from “High”/)
  assert.deepEqual(await badlyLed('loft', { sketches: [1, 2, 3] }, by), [])
  assert.match((await badlyLed('sweep', { profile: 1, path: 2, guides: [4] }, by)).join(), /^“Beside” runs 7\.0 mm beside the section/)
  assert.deepEqual(await badlyLed('extrude', { sketchId: 1 }, by), [])
  assert.deepEqual(await badlyLed('loft', { sketches: [1, 3, 2] }, { featureFull: async () => null }), [], 'where it cannot be read')
})

test('a pattern’s copies stand along it from where the first lies nearest, the way more of it is left', () => {
  const planes = bent(60)
  const length = planes.at(-1).s
  assert.ok(Math.abs(stationNear(planes, length, false, [4, 3, 0]) - 4) < 0.01)
  const [near] = [stationNear(planes, length, false, [10 + 10 * Math.SQRT1_2, 10 - 10 * Math.SQRT1_2, 1])]
  assert.ok(Math.abs(near - (10 + (10 * Math.PI) / 4)) < 0.01, `${near}`)
  const back = standsAt({ near, length, closed: false }, 3, 5)
  close(back.at, [near, near - 5, near - 10])
  assert.ok(Math.abs(standsAt({ near: 0, length: 30, closed: false }, 4, 0).step - 10) < 1e-9, 'evenly to its end')
  assert.deepEqual(standsAt({ near: 8, length: 12, closed: true }, 3, 0).at, [8, 0, 4], 'round a closed one')
  const over = standsAt({ near: 0, length: 30, closed: false }, 5, 10)
  assert.deepEqual([over.at, over.most], [[], 4])
  assert.equal(standsAt({ near: 0, length: 30, closed: true }, 4, 10).most, 3, 'the last does not come back onto the first')
  const frames = [planes[0], planes.at(-1)]
  const moved = motionOf(copiesOf({ mode: 'curve', frames, turn: false })[1], null)
  close(moved.at([0, 1, 2]), [20, 11, 2], 1e-3)
  const turned = motionOf(copiesOf({ mode: 'curve', frames, turn: true })[1], null)
  close(turned.at([0, 1, 2]), [19, 10, 2], 1e-3)
  close(turned.way([1, 0, 0]), [0, 1, 0], 1e-3)
})

test('the pattern along a curve is sent, read back and changed; another way of standing says its step anew', () => {
  const rows = [{ id: 2, kind: 'hole', name: 'Hole' }]
  const how = { mode: 'curve', path: 5, turn: true, count: 3, step: 0, frames: bent(3) }
  const sent = patternFor({ ids: [2], rows, how, wanted: new Set([1]) })
  assert.deepEqual(sent, { features: [2], mode: 'curve', path: 5, turn: true, count: 3, step: 0, skip: [2] })
  const full = { id: 9, kind: 'pattern', ...sent }
  assert.deepEqual(howOf(full), { mode: 'curve', path: 5, turn: true, count: 3, step: 0, out: [2] })
  assert.deepEqual(changedIn(full, { ...sent, count: 4 }), { count: 4 })
  const row = patternFor({ ids: [2], rows, how: { mode: 'row', axis: { origin: [0, 0, 0], dir: [1, 0, 0], ref: { kind: 'world', axis: 'x' } }, count: 3, step: 10 }, wanted: new Set([1, 2]) })
  assert.equal(changedIn({ ...full, step: 10 }, row).step, 10, 'the same number, of another thing')
})

test('the pattern goes after what it repeats, and after the line it runs along where that was made later', () => {
  const all = [1, 2, 3, 4, 5].map((id) => ({ id }))
  assert.equal(placeAfter(all, { features: [2] }), 2)
  assert.equal(placeAfter(all, { features: [2, 3], path: 1 }), 3)
  assert.equal(placeAfter(all, { features: [2], path: 4 }), 4, 'above its line it would find none')
  assert.equal(placeAfter(all, { features: [2], path: 5 }), null)
})

test('what a curve leads names it: the part’s files and the CAD scripts', () => {
  const features = [
    { id: 1, name: 'Middle', kind: 'curve', source: { by: 'offset', curve: 7 } },
    { id: 2, name: 'Section', kind: 'sketch', frame: { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }, sketch: { entities: [{ kind: 'circle', c: [0, 0], r: 2 }] } },
    { id: 3, name: 'Handle', kind: 'sweep', profile: 2, path: 1, guides: [8], op: 'new' },
  ]
  assert.deepEqual(madeFrom(features[2]), [2, 1, 8])
  assert.deepEqual(madeFrom(features[0]), [7])
  assert.deepEqual(madeFrom({ kind: 'pattern', mode: 'curve', path: 1 }), [1])
  const { missed } = scriptPlan({ features })
  assert.deepEqual(missed, ['Handle: a sweep led by Middle, a curve read off the scan'], 'the curve is no thing of the STEP’s to be said missing')
  assert.deepEqual(scriptPlan({ features: features.slice(0, 1) }).missed, [])
  assert.equal(leftOutWords(features), '1 sweep')
  const all = cadScripts('part', { features, parameters: [], elements: [], brought: [{ feature: 3, there: [3], bodies: [{ id: 3, name: 'Handle', step: null }] }] })
  assert.ok(all.solidworks.includes('Handle'))
  const block = [{ id: 4, name: 'Block', kind: 'extrude', sketchId: 2, extent: { kind: 'distance', from: 0, to: 5 }, op: 'new' }, { id: 5, name: 'Row', kind: 'pattern', body: 4, mode: 'curve', path: 1, count: 3, step: 4 }]
  assert.ok(scriptPlan({ features: [...features.slice(0, 2), ...block] }).missed.includes('Row: a pattern — its copies stand along Middle'))
  const holes = { id: 40, kind: 'pattern', name: 'Holes', mode: 'curve', path: features[0].id, count: 5, skip: [2], features: [block.at(-1).id] }
  assert.match(scriptPlan({ features: [...features.slice(0, 2), ...block, holes] }).missed.join('\n'), /Holes: a pattern — of .*, 4 in all along Middle/)
})

test('what goes by a curve is not copied to another face', () => {
  assert.match(takenFrom([{ id: 2, name: 'Section', kind: 'sketch' }, { id: 3, name: 'Handle', kind: 'sweep', profile: 2, path: 1 }]).why, /Handle.*curve/)
})
