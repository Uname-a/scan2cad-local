// SPDX-License-Identifier: AGPL-3.0-only
// Fits held to what was meant (PARITY.md X11, public/studio/asmeantmaths.js): on faces made up with a scan's scatter.
import test from 'node:test'
import assert from 'node:assert/strict'
import { costOf, evenly, freed, heldFit, madeExact, offersFor, relationsOf, toldOf } from '../public/studio/asmeantmaths.js'
import { unit } from '../public/studio/surfit.js'

const near = (a, b, by, what = '') => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`)
/** Numbers that look random and are the same each run; gauss: as a scan scatters. */
function dice(seed) {
  let x = seed
  const next = () => ((x = (x * 1103515245 + 12345) % 2147483648), x / 2147483648)
  return { next, gauss: () => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next()) }
}
const NOISE = 0.02
/** The wall of a bore (or a boss, out) about a line, its places off by the scatter along their normals. */
function wall(id, [x, y], r, [z0, z1], { out = false, seed = 1, n = 600, taper = 0, noise = NOISE } = {}) {
  const d = dice(seed)
  const [P, N] = [[], []]
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * d.next()
    const z = z0 + (z1 - z0) * d.next()
    const q = unit([Math.cos(a), Math.sin(a), -taper])
    const at = [x + (r + taper * z) * Math.cos(a), y + (r + taper * z) * Math.sin(a), z]
    const e = noise * d.gauss()
    P.push(...at.map((v, k) => v + e * q[k]))
    N.push(...q.map((v) => (out ? v : -v)))
  }
  return { id, kind: taper ? 'cone' : 'round', P: Float64Array.from(P), N: Float64Array.from(N) }
}
function flat(id, z, half, { seed = 1, n = 600, up = 1, tilt = 0 } = {}) {
  const d = dice(seed)
  const [P, N] = [[], []]
  for (let i = 0; i < n; i++) {
    const [x, y] = [half * (2 * d.next() - 1), half * (2 * d.next() - 1)]
    P.push(x, y, z + tilt * x + NOISE * d.gauss())
    N.push(0, 0, up)
  }
  return { id, kind: 'flat', P: Float64Array.from(P), N: Float64Array.from(N) }
}
/** The bench flange: a bore Ø16 in a boss Ø30, six holes Ø6.6 round it on a circle Ø46, two flat faces. */
const flange = () => [
  wall(1, [0, 0], 8, [0, 20], { seed: 3, n: 1500 }),
  wall(2, [0, 0], 15, [8, 20], { seed: 4, n: 1500, out: true }),
  ...[30, 90, 150, 210, 270, 330].map((a, i) => wall(3 + i, [23 * Math.cos((a * Math.PI) / 180), 23 * Math.sin((a * Math.PI) / 180)], 3.3, [0, 8], { seed: 10 + i })),
  flat(9, 8, 25, { seed: 21 }),
  flat(10, 20, 14, { seed: 22 }),
].map(freed)

test('a face fitted free, and again with some of it held', () => {
  const f = freed(wall(1, [5, -2], 4, [0, 10]))
  near(f.s.r, 4, 0.005, 'its radius')
  near(f.noise, NOISE, 0.002, 'its scatter')
  const s = heldFit(f, { dir: [0, 0, 1], r: 4 })
  assert.equal(s.r, 4)
  assert.deepEqual(s.axis.map(Math.abs), [0, 0, 1])
  near(s.at[0], 5, 0.004)
  near(s.at[1], -2, 0.004)
  assert.ok(costOf(f, s) < 0.5, 'the scan cannot tell it from its own')
  assert.ok(costOf(f, heldFit(f, { r: 4.1 })) > 3, 'but a tenth larger it can')
  const c = freed(wall(2, [0, 0], 6, [0, 12], { taper: Math.tan((5 * Math.PI) / 180) }))
  near(c.s.halfAngle, 5, 0.1, 'a cone')
  assert.equal(+heldFit(c, { dir: [0, 0, 1], k: 5 }).halfAngle.toFixed(9), 5)
})

test('the round and the standard numbers beside a free one, by the scatter', () => {
  assert.deepEqual(offersFor(6.588, 0.02, { side: 'bore', by: 0.5 }).map((o) => [o.v, o.standard, +o.off.toFixed(2)]), [[6.5, null, 2.2], [6.6, 'M6 clearance, medium (ISO 273)', 0.3]])
  assert.deepEqual(offersFor(46.03, 0.02, { by: 0.5 }).map((o) => o.v), [46])
  assert.equal(offersFor(0.02, 0.02).length, 0, 'none at nought')
})

test('evenly round a circle, with places left out too', () => {
  const e = evenly([30.1, 89.9, 150, 210, 270, 330])
  assert.equal(e.n, 6)
  near(e.first, 30, 0.02)
  near(e.off, 0.1, 0.02)
  assert.equal(evenly([10, 100, 190]).n, 4, 'one of four missing')
  assert.ok(evenly([0, 50, 170]).off > 5, 'not even')
})

test('the flange: its holes differ by the scatter, and held they are exact, each still within it', () => {
  const faces = flange()
  const holes = [3, 4, 5, 6, 7, 8]
  const free = holes.map((id) => faces.find((f) => f.id === id).s.r)
  assert.ok(Math.max(...free) - Math.min(...free) > 1e-4, 'free they differ')
  const rel = relationsOf(faces)
  const of = (kind) => rel.filter((r) => r.kind === kind)
  assert.deepEqual(of('way').map((r) => [r.axis, r.members.length]), [[2, 10]])
  assert.deepEqual(of('size').map((r) => r.members), [holes])
  assert.deepEqual(of('axis').map((r) => r.members), [[1, 2]])
  assert.deepEqual(of('circle').map((r) => [r.members.length, r.about]), [[6, 1]])
  assert.equal(of('even')[0].n, 6)
  assert.ok(rel.filter((r) => r.kind !== 'zero').every((r) => r.on), JSON.stringify(rel.map((r) => [r.kind, r.off])))
  const { surfaces, numbers } = madeExact(faces, rel, new Set(rel.map((r) => r.key)))
  const by = (kind) => numbers.filter((n) => n.kind === kind).map((n) => n.v).sort((a, b) => a - b)
  assert.deepEqual(by('size'), [6.6, 16, 30])
  assert.deepEqual(by('circle'), [46])
  assert.deepEqual(by('height'), [8, 12], 'from the zero point, and from the first')
  for (const [i, id] of holes.entries()) {
    const s = surfaces.get(id)
    assert.equal(s.r, 3.3)
    near(Math.hypot(s.at[0], s.at[1]), 23, 1e-9, 'on the circle')
    near(s.at[0], 23 * Math.cos(((30 + 60 * i) * Math.PI) / 180), 1e-9, 'where it was meant')
    const f = faces.find((x) => x.id === id)
    assert.ok(costOf(f, s) < 1, 'missing its scan by no more than the scatter')
    near(toldOf(f, s, 0.1).within, 100, 0.5)
  }
})

test('what is not so is not offered, and a number chosen is held', () => {
  // A third hole 0.3 mm off the circle and larger; a face leaning by a degree.
  const faces = [wall(1, [0, 0], 8, [0, 20], { n: 1500 }), wall(2, [20, 0], 3, [0, 8]), wall(3, [0, 20.3], 3, [0, 8], { seed: 2 }), wall(4, [-20, 0], 3.2, [0, 8], { seed: 3 }), flat(5, 8, 25), flat(6, 8, 25, { tilt: Math.tan(Math.PI / 180), seed: 9 })].map(freed)
  const rel = relationsOf(faces)
  assert.equal(rel.filter((r) => ['circle', 'even'].includes(r.kind)).length, 0)
  assert.deepEqual(rel.filter((r) => r.kind === 'size').map((r) => r.members), [[2, 3]])
  assert.ok(!rel.find((r) => r.kind === 'way').members.includes(6), 'the leaning one keeps its own way')
  const on = new Set(rel.filter((r) => r.on).map((r) => r.key))
  const free = madeExact(faces, rel, on, new Map([['size:1', null]]))
  near(2 * free.surfaces.get(1).r, 16, 0.01)
  assert.notEqual(free.surfaces.get(1).r, 8, 'its own kept')
  assert.equal(madeExact(faces, rel, on, new Map([['size:1', 16.4]])).surfaces.get(1).r, 8.2)
  // With nothing held each stays as it was fitted, but for the numbers.
  const none = madeExact(faces, rel, new Set(), new Map([['size:2', null]]))
  near(none.surfaces.get(2).r, faces[1].s.r, 1e-6)
})
