// SPDX-License-Identifier: AGPL-3.0-only
// Features repeated (PARITY.md X20, public/studio/repeatmaths.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beside, changedIn, copiesOf, fitOf, howOf, missing, motionOf, notRepeated, offScan, ownFaces, patternFor, patternOn, pitchOf, readingFor, refusedSaid, samplesOf } from '../public/studio/repeatmaths.js'

const close = (a, b, by = 1e-9) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < by), `${a} is not ${b}`)
const Z = { origin: [1, 2, 0], dir: [0, 0, 2], ref: { kind: 'world', axis: 'z' } }

test('the copies lie round the axis, in a row or a grid', () => {
  assert.equal(pitchOf({ count: 6, span: 360 }), 60)
  assert.equal(pitchOf({ count: 4, span: 90 }), 30)
  const round = copiesOf({ mode: 'round', axis: Z, count: 4, span: 360 })
  close(motionOf(round[1], Z).at([2, 2, 5]), [1, 3, 5])
  close(motionOf(round[1], Z).way([1, 0, 0]), [0, 1, 0])
  const grid = copiesOf({ mode: 'grid', axis: Z, count: 3, step: 5, axis2: { dir: [0, 3, 0] }, count2: 2, step2: 7 })
  close(grid[4].by, [0, 7, 5])
})

test('the scan says which copy it does not show', () => {
  // A square of the scan at z = 0 looking up; half of the places lie over it, half beside.
  const soup = Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10, 0])
  const s = samplesOf({ positions: [...soup], index: null }, [[0, 2]], 100)
  assert.ok(s.P.length / 3 >= 90)
  const own = fitOf(offScan(soup, s.P, s.N), 0.1)
  assert.equal(own.within, 1)
  const beside = fitOf(offScan(soup, s.P.map((x, i) => (i % 3 ? x : x + 7)), s.N), 0.1)
  assert.ok(beside.within < 0.35 && missing(beside, own))
  assert.ok(Number.isNaN(offScan(soup, [5, 5, 0], [0, 0, -1])[0]), 'surface that looks the other way is not it')
  assert.ok(!missing({ within: 0.8 }, own))
})

test('the reading at the features’ own height is taken, and leads to the pattern where the engine can turn about its axis', () => {
  const heights = [{ at: 2, count: 1, score: 0 }, { at: 5, count: 6, score: 0.9 }, { at: 20, count: 3, score: 1 }]
  assert.equal(readingFor(heights, Z, [20, 0, 4]).count, 6)
  assert.equal(readingFor([heights[0]], Z, [0, 0, 0]), null)
  const axis = { name: 'Z', origin: [0, 0, 0], dir: [0, 0, 1] }
  assert.equal(patternOn({ axis, heights }, { axis: 'Z' })[0].preset.reading.ref, 'z')
  assert.equal(patternOn({ axis: { ...axis, name: 'Cylinder 1' }, heights }, { axis: 7 })[0].preset.reading.ref, 7)
  assert.deepEqual(patternOn({ axis: { origin: [1, 0, 0] }, heights }, { axis: { origin: [1, 0, 0] } }), [])
  assert.deepEqual(patternOn({ axis, heights: [heights[0]] }, { axis: 'Z' }), [])
})

const rows = [{ id: 1, kind: 'sketch', name: 'O' }, { id: 2, kind: 'extrude', name: 'Disc', bodies: [2] }, { id: 3, kind: 'sketch', name: 'P' }, { id: 4, kind: 'extrude', name: 'Pocket', bodies: [2] }, { id: 5, kind: 'fillet', name: 'Round' }, { id: 6, kind: 'hole', name: 'Hole' }]

test('what can be repeated: what changes a body that is not its own', () => {
  assert.equal(notRepeated([{ id: 3, kind: 'sketch', plane: { body: 2 } }, { id: 4, op: 'cut' }], rows), null)
  assert.equal(notRepeated([{ id: 5, kind: 'fillet', body: 2 }], rows), null)
  assert.match(notRepeated([{ id: 2, op: 'new' }], rows), /body of its own/)
  assert.match(notRepeated([{ id: 3, kind: 'sketch', plane: { body: 2 } }, { id: 6, kind: 'rib', body: 2 }], rows), /^A rib cannot be repeated\. Make it with Thin wall/)
  for (const f of [{ id: 3, kind: 'sketch', plane: {} }, { id: 3, kind: 'sketch', plane: { body: 2 } }]) assert.match(notRepeated([f], rows), /Nothing here/)
})

const how = { mode: 'round', axis: Z, count: 6, span: 360 }
test('one pattern of the engine’s: the features without their sketches, the copies not wanted left out by number', () => {
  const ids = [3, 4, 5]
  assert.deepEqual(patternFor({ ids, rows, how, wanted: new Set([1, 2, 4, 5]) }), { features: [4, 5], mode: 'circular', axis: Z.ref, count: 6, step: 360, axis2: null, skip: [3] })
  assert.equal(patternFor({ ids, rows, how, wanted: new Set([1, 2, 3, 4, 5]) }).skip, null)
  const X = { origin: [0, 0, 0], dir: [1, 0, 0], ref: { kind: 'element', id: 8 } }
  const grid = { mode: 'grid', axis: Z, count: 3, step: 5, axis2: X, count2: 2, step2: 7 }
  assert.deepEqual(patternFor({ ids, rows, how: grid, wanted: new Set([1, 2, 3, 5]) }), { features: [4, 5], mode: 'linear', axis: Z.ref, count: 3, step: 5, axis2: X.ref, count2: 2, step2: 7, skip: [4] })
  assert.equal(patternFor({ ids, rows, how: { ...grid, count2: 1 }, wanted: new Set([1, 2]) }).axis2, null, 'a grid of one row is a row')
})

test('a pattern opened again is as it was made; what is changed of it alone is sent', () => {
  const full = { id: 9, kind: 'pattern', body: 2, mode: 'circular', axis: { kind: 'element', id: 7 }, count: 6, step: 360, features: [4, 5], skip: [3], exprs: { count: 'n' } }
  assert.deepEqual(howOf(full), { mode: 'round', axis: '7', axis2: 'y', count: 6, span: 360, out: [3] })
  const again = { ...how, axis: { ref: { kind: 'element', id: 7 } } }
  const made = (more, wanted) => changedIn(full, patternFor({ ids: [3, 4, 5], rows, how: { ...again, ...more }, wanted: new Set(wanted) }))
  assert.deepEqual(made({}, [1, 2, 4, 5]), {}, 'nothing of it touched: its formula stays')
  assert.deepEqual(made({}, [1, 2, 3, 4, 5]), { skip: null })
  assert.deepEqual(made({ axis: Z }, [1, 2, 4, 5]), { axis: Z.ref })
  const grid = { id: 9, kind: 'pattern', mode: 'linear', axis: { kind: 'world', axis: 'x' }, count: 3, step: 9, axis2: { kind: 'world', axis: 'y' }, count2: 2, step2: 8, features: [4] }
  assert.deepEqual(howOf(grid), { mode: 'grid', axis: 'x', axis2: 'y', count: 3, step: 9, count2: 2, step2: 8, out: [] })
  // Along axes the part had before it was aligned again: another than today's of the same name.
  const pose = [0, -1, 0, 3, 1, 0, 0, 0, 0, 0, 1, 0]
  const X = { origin: [0, 0, 0], dir: [1, 0, 0], ref: { kind: 'world', axis: 'x' } }
  const old = { ...grid, axis: { ...grid.axis, pose }, axis2: { ...grid.axis2, pose } }
  assert.deepEqual([howOf(old).axis, howOf(old).axis2], ['was', 'was2'])
  const same = { ...how, mode: 'grid', count: 3, step: 9, count2: 2, step2: 8, axis: { ...X, ref: old.axis }, axis2: { ...Z, ref: old.axis2 } }
  const all = new Set([1, 2, 3, 4, 5])
  assert.deepEqual(changedIn(old, patternFor({ ids: [4], rows, how: same, wanted: all })), {})
  assert.deepEqual(changedIn(old, patternFor({ ids: [4], rows, how: { ...same, axis: X }, wanted: all })).axis, X.ref)
  // A pattern of a body, as those made before the engine repeated features, opens in the engine’s own form.
  assert.equal(howOf({ ...grid, features: null }), null)
})

test('a copy’s face has its original’s maker: the features’ own are told apart by the engine’s list', () => {
  const square = (x) => [x, 0, 0, x + 2, 0, 0, x + 2, 2, 0, x, 0, 0, x + 2, 2, 0, x, 2, 0]
  const read = { positions: [...square(0), ...square(10)], index: null }
  const told = (copy) => [{ centroid: [1, 1, 0] }, { centroid: [11, 1, 0], ...(copy ? { copy: { instance: 1 } } : {}) }]
  assert.deepEqual(ownFaces(read, [[0, 2], [2, 2]], told(true)), [[0, 2]])
  assert.deepEqual(ownFaces(read, [[0, 2], [2, 2]], told(false)), [[0, 2], [2, 2]])
})

test('copies beside the body are said by the numbers the box shows', () => {
  assert.equal(beside({ result: { copied: { made: [1, 2] } } }), '')
  assert.match(beside({ result: { copied: { made: [1, 2, 3], idle: [2, 3] } } }), /^Numbers 3, 4 lie beside the body/)
  assert.match(refusedSaid('Copies 2, 5 of Pocket round would stand apart from the body. Leave them out — skip: [2, 5] — or change the count or the spacing.'), /^Numbers 3, 6 of “Pocket round” would stand apart/)
  assert.equal(refusedSaid('Shell 1 is a shell.'), 'Shell 1 is a shell.')
})
