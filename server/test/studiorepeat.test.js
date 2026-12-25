// SPDX-License-Identifier: AGPL-3.0-only
// Features repeated (PARITY.md X20, public/studio/repeatmaths.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { between, bodyOf, copiesOf, fitOf, missing, motionOf, offScan, patternOn, pitchOf, readingFor, repeatFeatures, runsOf, samplesOf, turnsXYZ } from '../public/studio/repeatmaths.js'

const close = (a, b, by = 1e-9) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < by), `${a} is not ${b}`)
const Z = { origin: [1, 2, 0], dir: [0, 0, 2], ref: { kind: 'world', axis: 'z' } }

test('the copies lie round the axis, in a row or a grid, and are taken as runs of neighbours', () => {
  assert.equal(pitchOf({ count: 6, span: 360 }), 60)
  assert.equal(pitchOf({ count: 4, span: 90 }), 30)
  const round = copiesOf({ mode: 'round', axis: Z, count: 4, span: 360 })
  close(motionOf(round[1], Z).at([2, 2, 5]), [1, 3, 5])
  close(motionOf(round[1], Z).way([1, 0, 0]), [0, 1, 0])
  assert.deepEqual(runsOf(round, new Set([1, 3])).map((r) => [r.first.k, r.count]), [[1, 1], [3, 1]])
  const grid = copiesOf({ mode: 'grid', axis: Z, count: 3, step: 5, axis2: { dir: [0, 3, 0] }, count2: 2, step2: 7 })
  close(grid[4].by, [0, 7, 5])
  assert.deepEqual(runsOf(grid, new Set([1, 2, 3, 4, 5])).map((r) => [r.first.k, r.count]), [[1, 2], [3, 3]], 'a run does not go on from one row to the next')
})

test('a turn about any axis is the three turns the engine takes, X then Y then Z', () => {
  const about = (k, deg) => motionOf({ deg }, { origin: [0, 0, 0], dir: [0, 1, 2].map((i) => +(i === k)) }).way
  for (const [dir, deg] of [[[0, 0, 1], 75], [[1, 2, 3], 130], [[0, 1, 0], 90], [[-1, 0.2, 0], 200]]) {
    const [x, y, z] = turnsXYZ(dir, deg)
    const p = [0.3, -0.8, 0.5]
    close(about(2, z)(about(1, y)(about(0, x)(p))), motionOf({ deg }, { origin: [0, 0, 0], dir }).way(p), 1e-6)
  }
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

test('what is repeated: the body it changes, and nothing between', () => {
  assert.deepEqual(between(rows, [4, 6]).map((f) => f.id), [5])
  assert.deepEqual(between(rows, [2, 4]), [], 'a sketch alone changes nothing')
  assert.equal(bodyOf([{ id: 3, kind: 'sketch', plane: { body: 2 } }, { id: 4, op: 'cut' }], rows), 2)
  assert.match(bodyOf([{ id: 2, op: 'new' }], rows).why, /body of its own/)
  assert.match(bodyOf([{ id: 3, kind: 'sketch', plane: {} }], rows).why, /Nothing here/)
})

/** An engine that keeps volumes alone: what is put on and taken out as told, the latter in so many pieces. */
function bench({ out, on, pieces = 1 }) {
  const sent = []
  const volumes = new Map([[2, 100 - out + on]])
  let id = 10
  const call = async (tool, args) => {
    if (tool === 'reverse_feature_rollback') return sent.push(args), { ok: true, json: {} }
    const f = args.feature
    sent.push({ ...f, ...(args.after === undefined ? {} : { after: args.after }) })
    id++
    if (f.kind === 'moveBody' && f.copy) f.bodies.forEach((b, i) => volumes.set(id + i / 1024, args.after === undefined ? volumes.get(b) : 100))
    if (f.kind === 'pattern') for (let i = 0; i < f.count - 1; i++) volumes.set(id + i / 1024, volumes.get(f.body))
    if (f.kind === 'boolean' && f.body !== 2) for (let i = 0; i < (f.keep ? pieces : 1); i++) volumes.set(i ? id + i / 1024 : f.body, f.keep ? out / pieces : on)
    if (f.kind === 'boolean' && !f.keep) for (const b of [f.tool].flat()) volumes.delete(b)
    return { ok: true, json: { feature: { id } } }
  }
  return { sent, volumes, io: { call, rows: () => rows, bodies: () => [...volumes].map(([id, volume]) => ({ id, volume })), far: 1000 } }
}
const how = { mode: 'round', axis: Z, count: 6, span: 360 }


test('a pocket is one body, moved to the first copy and patterned; one left out is two runs', async () => {
  const { sent, volumes, io } = bench({ out: 7, on: 0 })
  const r = await repeatFeatures({ ids: [3, 4, 5], body: 2, how, wanted: new Set([1, 2, 4, 5]), name: 'Pocket' }, io)
  // The feature after them waits: the bar stands under what is made until the end.
  assert.deepEqual(sent.map((f) => f.kind ?? 'bar'), ['moveBody', 'bar', 'moveBody', 'boolean', 'moveBody', 'pattern', 'moveBody', 'pattern', 'boolean', 'bar'])
  assert.deepEqual([sent[1], sent.at(-1)], [{ after: 5 }, { to: null }])
  assert.deepEqual([sent[0].after, sent[0].bodies, sent[0].translate[0], sent[2].translate[0]], [2, [2], 1000, -1000])
  assert.deepEqual([sent[4].copy, sent[6].copy], [true, false], 'the last run takes the body itself along')
  close(sent[4].rotate, [0, 0, 60])
  assert.deepEqual([sent[5].count, sent[5].step], [2, 60])
  const last = sent.at(-2)
  assert.deepEqual([last.op, last.body, last.tool.length], ['cut', 2, 4])
  assert.equal(r.ids.length, 8)
  assert.deepEqual([...volumes.keys()], [2], 'no body is left over')
  const names = sent.flatMap((f) => (f.name ? [f.name] : []))
  assert.equal(new Set(names).size, names.length, 'no two steps have one name')
})

test('two holes at once are two bodies, each patterned', async () => {
  const { sent, volumes, io } = bench({ out: 8, on: 0, pieces: 2 })
  await repeatFeatures({ ids: [4, 5, 6], body: 2, how: { ...how, count: 3 }, wanted: new Set([1, 2]), name: 'Holes' }, io)
  assert.deepEqual(sent.map((f) => f.kind ?? 'bar'), ['moveBody', 'moveBody', 'boolean', 'moveBody', 'pattern', 'pattern', 'boolean'])
  assert.equal(sent.at(-1).tool.length, 4)
  assert.deepEqual([...volumes.keys()], [2])
})

test('a boss with a hole in it: put on first, then cut', async () => {
  const { sent, io } = bench({ out: 3, on: 9 })
  await repeatFeatures({ ids: [3, 4, 5, 6], body: 2, how: { ...how, count: 2, span: 180 }, wanted: new Set([1]), name: 'Boss' }, io)
  assert.deepEqual(sent.filter((f) => f.kind === 'boolean' && f.body === 2).map((f) => f.op), ['join', 'cut'])
  await assert.rejects(repeatFeatures({ ids: [3, 4, 5, 6], body: 2, how, wanted: new Set(), name: 'x' }, io), /one copy/)
  await assert.rejects(repeatFeatures({ ids: [3, 4, 5, 6], body: 2, how, wanted: new Set([1]), name: 'x' }, bench({ out: 0, on: 0 }).io), /change nothing/)
})
