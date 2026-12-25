// SPDX-License-Identifier: AGPL-3.0-only
// Studio's wizards without the page (PARITY.md X10, X16): the way walls are
// pulled and the axis faces are turned about, from regions of made-up scans
// whose true answers are known; which of a cut's chains walls stand on and which
// side is solid; a half profile closed on its axis.

import assert from 'node:assert/strict'
import test from 'node:test'
import { PARTS, makeScan } from '../bench/parts.js'
import { applyRot, rotationOf } from '../bench/shapes.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { boxOf, cornersAt, oddBox } from '../public/studio/boxmaths.js'
import { RegionWork } from '../public/studio/regionwork.js'
import { allRims, angleBetween, axisFor, bridged, chainsUnder, cleanest, closedOnAxis, endsOf, joined, looksOut, opensAt, pullOf, squared, standing, stationsOf, taperOf, turnedUnder, wallsBeside } from '../public/studio/wizardmaths.js'

const made = new Map()
/** A bench part's scan cut into regions, and where the part's own axes went. */
function cut(name) {
  if (!made.has(name)) {
    const s = makeScan(PARTS[name])
    const P = new Float32Array(3 * s.triangles.length)
    for (let i = 0; i < s.triangles.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = s.positions[3 * s.triangles[i] + k]
    const work = new RegionWork(pickMesh(P))
    const R = rotationOf(PARTS[name].pose.rotate)
    made.set(name, { work, list: work.segment({ fine: 0.5, T: 0.1 }), way: (d) => applyRot(R, d), at: (p) => applyRot(R, p).map((v, i) => v + PARTS[name].pose.move[i]) })
  }
  return made.get(name)
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const over = (c, regions) => c.work.places(regions.map((r) => r.id), 3000)
const line = (a, b) => Math.min(angleBetween(a, b), 180 - angleBetween(a, b))

test('a flat top is pulled along its normal, its walls found beside it and its other end below', () => {
  const c = cut('plate')
  const top = c.list.regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0]
  const pull = pullOf([top], new Float32Array(0))
  assert.equal(pull.kind, 'top')
  assert.ok(angleBetween(pull.dir, c.way([0, 0, 1])) < 0.05)
  const walls = wallsBeside(top, pull.dir, (id) => c.list.regions.find((r) => r.id === id))
  // Four sides, four holes and the bore.
  assert.ok(walls.length >= 9, String(walls.length))
  const { P } = over(c, walls)
  const ends = endsOf(P, pull.dir, c.list.regions.filter((r) => r.kind === 'flat'), { top, reach: 1 })
  assert.ok(Math.abs(ends.hi - dot(c.at([0, 0, 6]), pull.dir)) < 0.02)
  // The underside was not seen: the walls' own end.
  assert.ok(Math.abs(ends.hi - ends.lo - 6) < 0.15, String(ends.hi - ends.lo))
  assert.equal(ends.loOn, null)
})

test('walls say the way they are pulled, and a drafted one its lean', () => {
  const c = cut('housing')
  const run = c.list.runs.filter((r) => r.kind === 'pulled').sort((a, b) => b.regions.length - a.regions.length)[0]
  const walls = run.regions.map((id) => c.list.regions.find((r) => r.id === id))
  const { N } = over(c, walls)
  const pull = pullOf(walls, N)
  assert.equal(pull.kind, 'walls')
  assert.ok(line(pull.dir, c.way([0, 0, 1])) < 0.2, String(line(pull.dir, c.way([0, 0, 1]))))
  assert.ok(Math.abs(pull.draftDeg - 1.5) < 0.1)
  // Narrower upwards on its outside.
  const up = c.way([0, 0, 1])
  assert.ok(taperOf(pull.draftDeg, N, up, true) * taperOf(pull.draftDeg, N, up.map((v) => -v), true) < 0)
  assert.equal(taperOf(0.1, N, up, true), 0)
  // Its domed top with them faces every way.
  const all = [...walls, c.list.regions.find((r) => r.kind === 'free')]
  assert.equal(pullOf(all, over(c, all).N).why, 'ways')
})

test('the axis of one step of a shaft, and of all of them, within 0.02 mm', () => {
  const c = cut('shaft')
  const steps = c.list.regions.filter((r) => r.kind === 'round' && line(r.axis, c.way([0, 0, 1])) < 1).sort((a, b) => b.area - a.area)
  for (const some of [[steps[0]], steps.slice(0, 3)]) {
    const { P, N } = over(c, some)
    const ax = axisFor(some, P, N)
    assert.ok(line(ax.dir, c.way([0, 0, 1])) < 0.1)
    for (const h of [2, 48]) {
      const w = c.at([0, 0, h]).map((v, i) => v - ax.at[i])
      const k = dot(w, ax.dir)
      assert.ok(Math.hypot(...w.map((v, i) => v - k * ax.dir[i])) < 0.05, `at ${h}`)
    }
    assert.ok(looksOut(P, N, ax))
  }
  const cross = c.list.regions.find((r) => r.kind === 'round' && line(r.axis, c.way([0, 1, 0])) < 2)
  assert.ok(!looksOut(over(c, [cross]).P, over(c, [cross]).N, { at: cross.at, dir: cross.axis }))
  assert.equal(axisFor(c.list.regions.filter((r) => r.kind === 'round'), ...['P', 'N'].map((k) => over(c, c.list.regions.filter((r) => r.kind === 'round'))[k])).why, 'axis')
})

test('a direction beside a coordinate axis is that axis', () => {
  assert.deepEqual(squared([0.001, 0, -1]).dir, [0, 0, 1])
  assert.deepEqual(squared([0.001, 0, -1], true).dir, [0, 0, -1])
  assert.equal(squared([0.1, 0, 0.99]).axis, null)
})

const F = { origin: [0, 0, 0], basisU: [1, 0, 0], basisV: [0, 1, 0], normal: [0, 0, 1] }
const box = (a, b, closed = true) => ({ closed, pieces: [[a, a, b, a], [b, a, b, b], [b, b, a, b], [a, b, a, a]].map(([x, y, z, w]) => ({ kind: 'line', a: [x, y], b: [z, w] })) })
/** Places round a square's sides, their normals out of it or into it. */
const round = (a, b, way) => {
  const P = []
  const N = []
  for (let i = 1; i < 10; i++) {
    const v = a + ((b - a) * i) / 10
    for (const [p, n] of [[[v, a, 0], [0, -1, 0]], [[v, b, 0], [0, 1, 0]], [[a, v, 0], [-1, 0, 0]], [[b, v, 0], [1, 0, 0]]]) P.push(...p), N.push(...n.map((x) => x * way))
  }
  return { P, N }
}

test('the chain walls stand on, and which side of it is solid', () => {
  const chains = [box(0, 40), box(10, 20)]
  const outer = round(0, 40, 1)
  const [o] = chainsUnder(chains, outer.P, outer.N, F, { band: 1, tol: 0.4 })
  assert.equal(o.chain, chains[0])
  assert.ok(o.out && o.solid.every((v) => v > 0 && v < 40))
  // A pocket's walls look into its hollow.
  const inner = round(10, 20, -1)
  const [i, more] = chainsUnder(chains, inner.P, inner.N, F, { band: 1, tol: 0.4 })
  assert.equal(more, undefined)
  assert.ok(!i.out && i.hollow.every((v) => v > 10 && v < 20))
  assert.equal(chainsUnder(chains, outer.P, outer.N, F, { at: 5, band: 1, tol: 0.4 }).length, 0)
  const under = (c) => [{ chain: c }]
  assert.equal(cleanest([{ at: 1, under: under(box(0, 1, false)) }, { at: 2, under: under({ closed: true, pieces: Array(9) }) }, { at: 3, under: under(box(0, 1)) }]).at, 3)
  assert.equal(cleanest([{ at: 1, under: [] }]), null)
})

test('an outline open where nothing was scanned is closed straight across, each of several by itself', () => {
  assert.deepEqual(bridged([[[0, 0], [40, 0]]]), { lines: [{ a: [0, 0], b: [40, 0] }], gap: 40 })
  assert.equal(bridged([[[0, 0], [4, 0]], [[20, 0], [24, 0]]]).gap, 8)
  // A flange's bore seen half way down, its rim to the table: both go on down, and are joined square.
  assert.deepEqual(joined([8, 13, 0, -1], [30, 0, 0, -1]), [{ a: [8, 13], b: [8, 0] }, { a: [8, 0], b: [30, 0] }])
  // Two edges that would meet do.
  assert.deepEqual(joined([0, 5, 0, -1], [5, 0, -1, 0]), [{ a: [0, 5], b: [0, 0] }, { a: [0, 0], b: [5, 0] }])
  // One outline seen in two halves.
  assert.equal(bridged([[[0, 0], [40, 0]], [[0, 2], [40, 2]]]).gap, 4)
})

test('a cut goes on where it opens, and stops on a floor', () => {
  const bounds = { min: [0, 0, 0], max: [10, 10, 6] }
  const up = [0, 0, 1]
  // Through a plate whose underside was not seen; a floor below, looking up; and an end in the middle, with nothing seen.
  assert.deepEqual(opensAt({ lo: 0.05, hi: 6, loOn: null, hiOn: { normal: up } }, up, bounds), [1, 1])
  assert.deepEqual(opensAt({ lo: 2, hi: 6, loOn: { normal: up }, hiOn: { normal: up } }, up, bounds), [0, 1])
  assert.deepEqual(opensAt({ lo: 3, hi: 6, loOn: null, hiOn: { normal: up } }, up, bounds), [0, 1])
  // The shaft's cross hole ends in no flat face: its edges say it is open.
  const { regions } = cut('shaft').list
  const cross = regions.filter((r) => r.kind === 'round').sort((a, b) => a.r - b.r)[0]
  assert.ok(Math.abs(cross.r - 2) < 0.05)
  assert.equal(allRims([cross]), true)
  assert.deepEqual(opensAt({ lo: 2, hi: 4, loOn: null, hiOn: null }, up, bounds, true), [1, 1])
})

test('of a cut through a shaft the outline is taken and a cross hole left out', () => {
  const line = (a, b) => ({ kind: 'line', a, b })
  const outline = { closed: true, pieces: [line([-8, 0], [8, 0]), line([8, 0], [8, 40]), line([8, 40], [-8, 40]), line([-8, 40], [-8, 0])] }
  const hole = { closed: true, pieces: [{ kind: 'circle', center: [0, 20], radius: 2 }] }
  const places = Array.from({ length: 80 }, (_, i) => [8, i / 2 + 0.2])
  const got = turnedUnder([hole, outline], places, { min: [0.2, -0.2], max: [100, 40.2] }, 0.3)
  assert.equal(got.length, 1)
  assert.equal(got[0].chain, outline)
  assert.equal(got[0].seat[0], 8)
})

test('how a face’s walls stand to it: down to its own step, or up from a pocket’s floor', () => {
  // A bar 8 mm thick on a plate that goes 20 down at one end; and a strip of a wall, as wide as it is low.
  const bar = [{ lo: -8, hi: 0, area: 560 }, { lo: -8.2, hi: 0, area: 574 }, { lo: -20, hi: 0, area: 560 }, { lo: -0.2, hi: 0, area: 14 }]
  const got = standing(bar, 0)
  assert.equal(got.basin, false)
  assert.ok(Math.abs(got.floor + 8.2) < 0.01)
  assert.deepEqual(standing([{ lo: -6, hi: 0, area: 480 }, { lo: -5.95, hi: 0, area: 300 }], 0), { basin: false, floor: null })
  assert.equal(standing([{ lo: 0.4, hi: 5.8, area: 480 }, { lo: 0, hi: 0.2, area: 5 }, { lo: -11.6, hi: 5.7, area: 250 }], 0).basin, true)
})

test('a half profile is closed on its axis', () => {
  const { lines } = closedOnAxis([[[10, 0], [0.01, 50]]])
  assert.deepEqual(lines, [{ a: [10, 0], b: [0, 0] }, { a: [0, 0], b: [0, 50], axis: true }])
  assert.deepEqual(closedOnAxis([]).lines, [])
  // Two runs of one outline, a millimetre between them not seen.
  const two = closedOnAxis([[[10, 0], [10, 5]], [[10, 6], [0, 9]]])
  assert.deepEqual(two.lines[0], { a: [10, 5], b: [10, 6] })
  assert.equal(two.gap, 11)
  // A hollow part's: its end not seen, closed across the wall and not to the axis.
  assert.deepEqual(closedOnAxis([[[10, 0], [8, 0]]], 0.05, { corners: [[10, 9], [8, 9]] }).lines, [{ a: [10, 0], b: [8, 0] }])
  // Cut out of a body it goes on where it opens.
  const bore = closedOnAxis([[[5, 0], [5, 8]]], 0.05, { cut: true, grow: [1, 0] })
  assert.deepEqual(bore.lines.at(-1), { a: [0, -1], b: [0, 8], axis: true })
  assert.ok(bore.lines.some((l) => l.a[1] === 0 && l.b[1] === -1 && l.b[0] === 5))
  // A wall by itself, and one that is cut out, go to the axis.
  assert.equal(closedOnAxis([[[30, 0], [30, 8]]], 0.05, { corners: [[30, 0], [30, 8]] }).lines.length, 3)
  assert.equal(closedOnAxis([[[10, 0], [8, 0]]], 0.05, { corners: [[10, 9], [8, 9]], cut: true }).lines.length, 3)
  assert.deepEqual(stationsOf(0, 10, 3, 0), [0, 5, 10])
})

test('a box from its top and the walls beside it, a pocket from its floor', async () => {
  const c = cut('block')
  const byId = (id) => c.list.regions.find((r) => r.id === id)
  const flats = c.list.regions.filter((r) => r.kind === 'flat')
  const { P } = over(c, c.list.regions)
  const bounds = { min: [0, 1, 2].map((k) => Math.min(...P.filter((_, i) => i % 3 === k))), max: [0, 1, 2].map((k) => Math.max(...P.filter((_, i) => i % 3 === k))) }
  const about = { regionOf: byId, placesOf: async (ids) => c.work.places(ids, 2000), caps: flats, bounds, reach: 1.5 }
  const up = c.way([0, 0, 1])
  const looksUp = (z) => flats.filter((r) => angleBetween(r.normal, up) < 1 && Math.abs(dot(r.at.map((v, i) => v - c.at([0, 0, z])[i]), up)) < 0.2).sort((a, b) => b.area - a.area)[0]
  const sizes = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1]].sort((x, y) => x - y)
  const b = await boxOf(looksUp(14), about)
  assert.equal(b.cut, false)
  // One of its sides was scanned twice, 0.35 mm apart.
  assert.ok(Math.abs(sizes(b)[0] - 30) < 0.4 && Math.abs(sizes(b)[1] - 50) < 0.06, String(sizes(b)))
  assert.ok(Math.abs(b.max[2] - b.min[2] - 14) < 0.2 && !b.endOn && b.unseen === 0, JSON.stringify(b))
  const corner = cornersAt(b, b.max[2])
  assert.ok(corner.every((p) => Math.abs(dot(p.map((v, i) => v - c.at([0, 0, 14])[i]), up)) < 0.03))
  const pocket = await boxOf(looksUp(10), about)
  assert.equal(pocket.cut, true)
  assert.ok(Math.abs(sizes(pocket)[0] - 10) < 0.1 && Math.abs(sizes(pocket)[1] - 12) < 0.1 && Math.abs(pocket.max[2] - pocket.min[2] - 4) < 0.05, JSON.stringify(pocket))
  // It opens at the block's top: cut on past it.
  assert.ok(pocket.through && pocket.endOn && !oddBox(pocket))
  // A face that stands alone is no box's.
  assert.equal((await boxOf({ ...looksUp(14), near: [] }, about)).why, 'walls')
})
