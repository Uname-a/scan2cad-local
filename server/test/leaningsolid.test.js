// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLeaning, buildOutlines, circleOf, clockOf, closedBy, drawOutline, drilledAfter, fitsOver, followed, goesOn, isTurned, leaningParameters, leaningWords, leanOf, leansOf, outlineLeans, outlinesOf, piecesLeft, pullOf, sameFaces, standOnRoof, standsAlone, standsBefore, straightBand, wallLeans, wallsOf } from '../src/leaningsolid.js'

const square = (h, [u, v] = [0, 0]) => {
  const out = []
  for (const [a, b] of [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]]) for (let k = 0; k < 10; k++) out.push([u + a[0] + ((b[0] - a[0]) * k) / 10, v + a[1] + ((b[1] - a[1]) * k) / 10])
  return out
}
const lean = (deg, dz) => dz * Math.tan((deg * Math.PI) / 180)

test('the height a slab is cut at: clear of the rounds at its ends, its middle where nothing is clear', () => {
  // 16 mm in 16 bins, a 1 mm round at the foot, 3 mm of rounds at the top.
  const counts = [90, 2, 1, 0, 2, 1, 3, 0, 1, 2, 0, 1, 2, 60, 80, 95]
  assert.deepEqual(straightBand(counts, 0, 16), [1, 13])
  assert.deepEqual(straightBand(null, 0, 16), [4, 12])
  assert.deepEqual(straightBand([], 4, 8), [5, 7])
})

test('the outlines of a cut: what lies in what, specks and open chains left out', () => {
  const o = outlinesOf([
    { index: 0, closed: true, points: square(20) },
    { index: 1, closed: true, points: square(8, [5, 0]) },
    { index: 2, closed: true, points: square(3, [5, 0]) },
    { index: 3, closed: true, points: square(0.5, [-15, 0]) },
    { index: 4, closed: false, points: square(30) },
  ])
  assert.deepEqual(o.map((x) => [x.index, x.depth, Math.round(x.area)]), [[0, 0, 1600], [1, 1, 256], [2, 2, 36]])
  assert.ok(Math.abs(o[1].middle[0] - 5) < 1e-6)
})

test('an outline goes on up the part by its walls’ lean, a solid drawing in and a hollow opening', () => {
  const [a] = outlinesOf([{ index: 0, closed: true, points: square(20) }])
  const at = (h, depth = 0) => ({ ...outlinesOf([{ index: 0, closed: true, points: square(h) }])[0], depth })
  assert.ok(goesOn(a, at(20 - lean(2, 8)), 8, 2))
  assert.ok(!goesOn(a, at(19), 8, 2), 'a step of 0.7 mm is another outline')
  assert.ok(goesOn({ ...a, depth: 1 }, at(20 + lean(2, 8), 1), 8, -2))
  assert.ok(!goesOn(a, at(20 - lean(2, 8), 1), 8, 2), 'a hollow is not the solid round it')
})

/** Three slabs: a 14 mm base with a hollow in its upper 8 mm, a boss on it. */
const slabs = () => [
  { lo: 0, hi: 6, cut: 3, band: [1, 5], outlines: outlinesOf([{ index: 0, closed: true, points: square(20) }]) },
  { lo: 6, hi: 14, cut: 10, band: [7, 13], outlines: outlinesOf([{ index: 0, closed: true, points: square(20 - lean(2, 7)) }, { index: 1, closed: true, points: square(5, [10, 0]) }]) },
  { lo: 14, hi: 22, cut: 18, band: [15, 21], outlines: outlinesOf([{ index: 0, closed: true, points: square(4, [-10, 0]) }]) },
]

test('each outline followed over its whole height and cut where it runs straight the furthest', () => {
  const f = followed(slabs(), () => 2)
  assert.deepEqual(f.map((c) => [c.depth, c.lo, c.hi, c.cut, c.slab]), [[0, 0, 14, 10, 1], [1, 6, 14, 10, 1], [0, 14, 22, 18, 2]])
})

test('a slab too thin to say how its walls lean goes on as the one below it leaned', () => {
  const [low] = slabs()
  const over = (cut, h) => ({ lo: cut - 0.4, hi: cut + 0.4, cut, band: [cut - 0.2, cut + 0.2], outlines: outlinesOf([{ index: 0, closed: true, points: square(h) }]) })
  const up = [{ ...low, hi: 14 }, over(14.4, 20 - lean(3, 11.4))]
  assert.equal(followed(up, (o) => (o === up[0].outlines[0] ? 3 : null)).length, 1)
  assert.equal(followed(up, () => null).length, 2, 'where nothing says so it is another outline')
})

test('something cut out of a side is a notch in the whole outline, wherever up the part that is whole', () => {
  const along = Array.from({ length: 80 }, (_, k) => -20 + k / 2)
  const block = (cut) => outlinesOf([{ index: 0, closed: true, points: [...along.map((x) => [x, cut && x >= 10 && x < 14 ? -17 : -20]), ...along.map((y) => [20, y]), ...along.map((x) => [-x, 20]), ...along.map((y) => [-20, -y])] }])
  const slab = (lo, hi, cut) => ({ lo, hi, cut: (lo + hi) / 2, band: [lo + 1, hi - 1], outlines: block(cut) })
  const of = (...cuts) => followed(cuts.map((c, k) => slab(4 * k, 4 * k + 4, c))).map((c) => [c.lo, c.hi, c.slab, (c.notches ?? []).map((x) => [x.lo, x.hi])])
  assert.deepEqual(of(false, true, false), [[0, 12, 0, [[4, 8]]]])
  assert.deepEqual(of(false, true, true), [[0, 12, 0, [[4, 12]]]])
  assert.deepEqual(of(true, false, false), [[0, 12, 1, [[0, 4]]]])
  assert.deepEqual(of(true, true), [[0, 8, 0, []]], 'all the way up it is the outline')
  assert.equal(followed([slab(0, 4, false), slab(4, 8, true)], () => 0, { notch: false }).length, 2)
  // Another notch over part of its height leaves it one.
  const both = block(true)
  both[0].points = both[0].points.map(([u, v]) => [u, v === 20 && u >= -14 && u < -8 ? 16 : v])
  const two = followed([slab(0, 4, false), slab(4, 8, true), { ...slab(8, 12, true), outlines: both }, slab(12, 16, true)])
  assert.deepEqual(two.map((c) => c.notches.map((x) => [x.lo, x.hi])), [[[4, 16], [8, 12]]])
})

test('one boss of two that touch does not go on as the two', () => {
  const two = outlinesOf([{ index: 0, closed: true, points: [[-10, -2], [0, -2], [0, -8], [16, -8], [16, 8], [0, 8], [0, 2], [-10, 2]].flatMap(([x, y], k, ps) => Array.from({ length: 8 }, (_, j) => [x + ((ps[(k + 1) % 8][0] - x) * j) / 8, y + ((ps[(k + 1) % 8][1] - y) * j) / 8])) }])[0]
  const high = outlinesOf([{ index: 0, closed: true, points: square(8, [8, 0]) }])[0]
  assert.equal(goesOn(two, high, 4, 0), false)
  assert.equal(goesOn(high, high, 4, 0), true)
  // A notch 4 mm wide and 3 deep in one wall of 40.
  const side = (y, xs) => xs.map((x) => [x, y])
  const along = Array.from({ length: 80 }, (_, k) => -20 + k / 2)
  const block = (notch) => outlinesOf([{ index: 0, closed: true, points: [...along.map((x) => [x, notch && x >= 10 && x < 14 ? -17 : -20]), ...along.map((y) => [20, y]), ...side(20, along.map((x) => -x)), ...along.map((y) => [-20, -y])] }])[0]
  assert.equal(goesOn(block(false), block(true), 4, 0), false)
  assert.equal(goesOn(block(true), block(true), 4, 0), true)
})

test('a boss taller than the pocket it stands in is one boss, joined after the pocket is cut, its bore after that', () => {
  const slab = (lo, hi, ...hs) => ({ lo, hi, cut: (lo + hi) / 2, band: [lo + 1, hi - 1], outlines: outlinesOf(hs.map((h, index) => ({ index, closed: true, points: square(h) }))) })
  // The bore is blind: in the slab over the rim alone, where the boss stands on its own.
  const f = followed([slab(0, 6, 30), slab(6, 12, 30, 20, 8), slab(12, 24, 8, 3)])
  assert.deepEqual(f.map((c) => [c.depth, c.lo, c.hi]), [[0, 0, 12], [1, 6, 12], [2, 6, 24], [3, 12, 24]])
})

test('a hollow is cut out past its end only where that is open: not over the ledge round a narrower one', () => {
  const of = (...hs) => outlinesOf(hs.map(([h, at], index) => ({ index, closed: true, points: square(h, at) })))
  const [wide, narrow] = [of([20], [12])[1], of([20], [6])[1]]
  assert.equal(closedBy(wide, of([20], [6])), true, 'the ledge under a wide pocket')
  assert.equal(closedBy(narrow, of([20], [12])), false, 'into the wide one over it')
  assert.equal(closedBy(wide, of([20])), true, 'its floor')
  assert.equal(closedBy(wide, of([5])), true, 'its mouth, a boss standing in the middle of it whose foot would go too')
  assert.equal(closedBy(wide, of([40])), true)
  assert.equal(closedBy(wide, []), false)
  // A rib 2 mm thick right across it, each half of the hollow going on beside it.
  const half = (sign) => ({ index: sign, closed: true, points: square(1, [0, 0]).map(([u, v]) => [sign * (6.5 + 5.5 * u), 12 * v]) })
  assert.equal(closedBy(wide, outlinesOf([{ index: 0, closed: true, points: square(20) }, half(1), half(-1)])), true, 'the top of a rib')
})

test('it stands alone where it fits nearly all of the scan and lacks nothing the scan has', () => {
  assert.deepEqual([[99.9, 0], [97.5], [98.9, 1], [96.4, 0]].map(([withinT, missed]) => standsAlone({ withinT, missed })), [true, true, false, false])
})

test('what stands past an end face is built on it where the part fits better for it', async () => {
  const s = stand()
  let fit = 90
  const scan = { ...s.scan, axisLevels: async (i, lo, hi) => ({ slabs: hi - lo < 9 ? [{ lo, hi }] : [{ lo: 0, hi: 6 }, { lo: 6, hi: 14 }] }) }
  const base = { ...s, scan, ends: [ends[0], ends[1], { lo: 0, hi: 14 }], body: 'Body moulded' }
  const m = await buildLeaning({ ...base, bounds: { min: [-20, -20, 0], max: [20, 20, 22] }, score: async () => (fit += 1) })
  assert.equal(m.words, 'pulled along Z, drafted 2°: a base, 1 boss, 1 hollow')
  assert.deepEqual(m.items.at(-1).name, 'Roof boss')
  const low = stand()
  const none = await buildLeaning({ ...base, ...low, scan, bounds: { min: [-20, -20, -0.2], max: [20, 20, 14.3] }, score: async () => assert.fail('nothing stands there') })
  assert.equal(none.items.length, 2)
})

test('a hole through the part is drilled after; one that ends on a floor is a hollow', () => {
  const ring = (r, at) => Array.from({ length: 40 }, (_, k) => [at[0] + r * Math.cos((k * Math.PI) / 20), at[1] + r * Math.sin((k * Math.PI) / 20)])
  const slab = (...rings) => ({ outlines: outlinesOf([{ index: 0, closed: true, points: square(20) }, ...rings.map((points, k) => ({ index: k + 1, closed: true, points }))]) })
  const [through, blind] = [{ at: [-10, 0], radius: 3 }, { at: [10, 0], radius: 3.5 }]
  const cuts = [slab(ring(3, through.at)), slab(ring(3, through.at), ring(3.5, blind.at))]
  assert.deepEqual([...drilledAfter(cuts, [through, blind])].map((o) => Math.round(o.middle[0])), [-10, -10])
  assert.equal(drilledAfter(cuts, [{ at: [0, 5], radius: 2 }]).size, 0)
})

test('a moulded shell gives way only to a solid that fits clearly better, and a part is turned where its revolve fits', () => {
  assert.deepEqual([[], [{ axis: 'turned', withinT: 80.5 }], [{ axis: 'x', withinT: 95 }, { axis: 'turned', withinT: 95.5 }], [{ axis: 'turned', withinT: 98, missed: 1 }]].map(isTurned), [false, false, true, false])
  assert.deepEqual([[96, 60], [96, 91], [94, 91], [80, 90]].map(([l, s]) => fitsOver(l, s)), [true, true, false, false])
})

test('beside a revolve it wants points, not tenths, or something the revolve lacks; beside a profile only the better fit', () => {
  const before = (leaning, other, turned) => standsBefore({ withinT: leaning[0], missed: leaning[1] }, { withinT: other[0], missed: other[1] }, { turned })
  assert.deepEqual([before([99.9], [99.7], true), before([99.9], [94.9], true), before([98], [96, 1], true), before([95], [96, 1], true), before([98, 1], [96, 1], true)], [true, false, false, true, true])
  assert.deepEqual([before([97.1], [97]), before([97], [97.1]), before([98, 1], [96]), before([98, 1], [96, 2])], [false, true, true, false])
})

test('the pull: the axis most of whose walls lean, none where they stand upright', async () => {
  const wall = (draftDeg, area = 200) => ({ draftDeg, area })
  const read = (z) => async (pull) => (pull[2] ? z : [wall(0.02), wall(0.05), wall(2, 30), wall(40)])
  const leaning = [wall(2.02), wall(1.98), wall(2.1), wall(0.1, 100)]
  assert.equal((await pullOf(read(leaning))).i, 2)
  assert.equal(await pullOf(read([wall(0.02), wall(0.03), wall(2.1), wall(0.1)])), null)
  assert.equal(await pullOf(async () => null), null)
})

const side = (k, x, y) => ({ index: k, fingerprint: `f${k}`, kind: 'plane', normal: [x, y, 0], centroid: [x * 20, y * 20, 5], area: 400 })
const sides = [side(0, 1, 0), side(1, -1, 0), side(2, 0, 1), side(3, 0, -1)]
const top = { index: 9, kind: 'plane', normal: [0, 0, 1], centroid: [0, 0, 10], area: 1600 }

/** A scan of a drafted square block 40 wide at its foot, 10 high, turned inside out where it is a hollow; each point off by the noise, its normal bent by it. */
function scanOf({ deg, noise = 0, hollow = false, round = false }) {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise
  const [positions, normals] = [[], []]
  for (let h = 0.25; h < 10; h += 0.5)
    for (let t = -19.75; t < 20; t += 0.5)
      for (const k of [0, 1, 2, 3]) {
        const [c, s] = round ? [Math.cos((t + 20 * k) / 12.7), Math.sin((t + 20 * k) / 12.7)] : [[1, 0], [0, 1], [-1, 0], [0, -1]][k]
        const d = 20 + (hollow ? 1 : -1) * lean(deg, h) + rnd()
        const along = round ? 0 : t
        positions.push(d * c - along * s, d * s + along * c, h)
        const n = [c + 3 * rnd(), s + 3 * rnd(), Math.abs(3 * rnd())]
        const len = Math.hypot(...n) * (hollow ? -1 : 1)
        normals.push(n[0] / len, n[1] / len, n[2] / len)
      }
  return { count: positions.length / 3, positions, normals }
}

test('a wall’s lean by where its points lie, whatever noise does to the way they face', () => {
  const walls = wallsOf([...sides, top], 2, 10)
  assert.equal(walls.length, 4, 'the ends of the body are no walls')
  assert.deepEqual(walls[0].wall.plane, { at: [20, 0], normal: [1, 0], half: 20 })
  // Drawn at 5 mm up, where the sides stand 20 - tan(2°)·5 out.
  const at = (h, deg) => walls.map(({ wall: { plane } }) => ({ plane: { ...plane, at: plane.at.map((v) => (v / 20) * (20 - lean(deg, h))) } }))
  for (const noise of [0, 0.05, 0.1]) for (const l of wallLeans(scanOf({ deg: 2, noise }), 2, at(5, 2), { lo: 1, hi: 9, cut: 5 })) assert.ok(Math.abs(l.deg - 2) < 0.1, `${l.deg} at ${noise}`)
  for (const l of wallLeans(scanOf({ deg: 2, noise: 0.05, hollow: true }), 2, at(5, -2), { lo: 1, hi: 9, cut: 5, hollow: true })) assert.ok(Math.abs(l.deg + 2) < 0.1, `${l.deg}: a hollow opens`)
  assert.deepEqual(wallLeans(scanOf({ deg: 2, hollow: true }), 2, at(5, -2), { lo: 1, hi: 9, cut: 5 }), [null, null, null, null], 'the skin of a hollow is not the solid’s')
  assert.deepEqual(wallLeans(null, 2, at(5, 2), { lo: 1, hi: 9, cut: 5 }), [null, null, null, null])
})

test('a round wall’s lean, whole and a part of one; an outline’s, all its walls together', () => {
  const r = 20 - lean(3, 5)
  const face = (area, centroid) => ({ index: 0, kind: 'cylinder', side: 'boss', radius: r, center: [0, 0, 5], centroid, area })
  const cloud = scanOf({ deg: 3, noise: 0.05, round: true })
  for (const f of [face(2 * Math.PI * r * 10, [0, 0, 5]), face((Math.PI / 2) * r * 10, [15, 0, 5])]) {
    const [l] = wallLeans(cloud, 2, wallsOf([f], 2, 10).map((w) => w.wall), { lo: 1, hi: 9, cut: 5 })
    assert.ok(Math.abs(l.deg - 3) < 0.1, `${l.deg}`)
  }
  const points = square(20 - lean(2, 5))
  for (const ps of [points, [...points].reverse()]) {
    const [l] = outlineLeans(scanOf({ deg: 2, noise: 0.05 }), 2, [{ points: ps, cut: 5, lo: 1, hi: 9, hollow: false }])
    assert.ok(Math.abs(l.deg - 2) < 0.1, `${l.deg}`)
  }
  assert.equal(leanOf([[0, 0], [1, 0]]), null, 'too few to say')
})

test('the walls’ lean: one number for those alike, another for those that are not, a corner as the most', () => {
  const corner = { index: 4, fingerprint: 'f4', kind: 'cylinder', side: 'boss', radius: 1, center: [19, 19, 5], centroid: [19.6, 19.6, 5], area: 15 }
  const say = (...degs) => degs.map((deg) => ({ deg, sigmaDeg: 0.02, n: 400 }))
  const one = leansOf(wallsOf([...sides, corner], 2, 10), say(1.92, 1.97, 2.02, 2.08, 5))
  assert.deepEqual(one.groups.map((g) => [g.deg, g.faces.length]), [[2, 5]])
  const two = leansOf(wallsOf(sides, 2, 10), say(2, 2.05, 5, 0.03))
  assert.deepEqual(two.groups.map((g) => [g.deg, g.faces.map((f) => f.index)]), [[2, [0, 1]], [5, [2]]], 'the upright one is left upright')
  assert.equal(leansOf(wallsOf(sides, 2, 10), say(0.05, 0.05, 0.05, 0.05)), null)
  assert.equal(leansOf(wallsOf(sides, 2, 10), [null, null, null, null]), null)
  // A small part's walls, all under what a wall takes to say its own: they say it where the scan is sure of it.
  const small = wallsOf(sides.map((f) => ({ ...f, area: 12 })), 2, 10)
  assert.deepEqual(leansOf(small, say(2, 2.02, 1.98, 2).map((l) => ({ ...l, sigmaDeg: 0.05 }))).groups.map((g) => [g.deg, g.faces.length]), [[2, 4]])
  assert.equal(leansOf(small, say(2, 2.02, 1.98, 2).map((l) => ({ ...l, sigmaDeg: 0.4 }))), null)
})

test('an outline’s sketch: the first cut where it is walls and corners, else the one that comes out with the fewest pieces', async () => {
  const line = (id, a, b) => ({ id, kind: 'line', a, b })
  const loop = (...ps) => {
    const entities = ps.map((p, k) => line(k + 1, p, ps[(k + 1) % ps.length]))
    return { sketch: { entities, constraints: entities.map((e, k) => ({ kind: 'coincident', p: { entity: e.id, at: 'b' }, q: { entity: entities[(k + 1) % entities.length].id, at: 'a' } })) }, regions: [{ key: 'r', area: 1 }] }
  }
  const tidy = loop([0, 0], [40, 0], [40, 20], [0, 20])
  // A corner's round fitted as facets, one more of them at the first cut than at the third.
  const facets = loop([0, 0], [35, 0], [38.5, 1.8], [40, 5], [40, 20], [0, 20])
  const more = loop([0, 0], [35, 0], [37, 0.6], [39, 2.3], [40, 5], [40, 20], [0, 20])
  assert.deepEqual([tidy, facets, { ...tidy, regions: [{}, {}] }].map((l) => piecesLeft(l).tidy), [true, false, false])
  const run = async (fits) => {
    const asked = []
    const cuts = fits.map((f, k) => async () => f && { section: k, chains: [0] })
    const got = await drawOutline({ tryCall: async (tool) => (asked.push(tool), { json: {} }), fitProfile: async (name, id) => (asked.push(id), fits[id]), sketch: 'S', cuts })
    return [fits.indexOf(got), asked]
  }
  const gone = 'reverse_feature_remove'
  assert.deepEqual(await run([tidy, facets, facets]), [0, [0]])
  assert.deepEqual(await run([more, facets, tidy]), [2, [0, gone, 1, gone, 2]])
  assert.deepEqual(await run([more, facets, more]), [1, [0, gone, 1, gone, 2, gone, 1]], 'fitted again where it came out best')
  assert.deepEqual(await run([facets, null, null]), [0, [0, gone, 0]])
  assert.equal(await drawOutline({ tryCall: async () => null, fitProfile: async () => null, sketch: 'S', cuts: [async () => null, async () => ({ section: 1 })] }), null)
})

test('a round outline is the circle it is; a square with round corners is none', () => {
  const ring = Array.from({ length: 90 }, (_, k) => [3 + (6 + 0.05 * Math.sin(k * 7)) * Math.cos(k / 14.3), -2 + (6 + 0.05 * Math.sin(k * 7)) * Math.sin(k / 14.3)])
  const c = circleOf(ring, 0.15)
  assert.ok(Math.hypot(c.center[0] - 3, c.center[1] + 2) < 0.02 && Math.abs(c.r - 6) < 0.02, JSON.stringify(c))
  assert.equal(circleOf(square(5), 0.15), null)
  assert.equal(circleOf(ring.slice(0, 5), 0.15), null)
})

/** An engine that says yes, and a scan of the three slabs above; fail: the name of a feature it refuses. */
function stand({ fail = null, edges = [], check = {}, faces = sides } = {}) {
  const added = []
  const removed = []
  let live = []
  const cuts = slabs()
  const tryCall = async (name, args) => {
    if (name === 'section_cut') return { json: { section: { id: cuts.findIndex((s) => Math.abs(s.cut - args.offset) < 0.6) + 1 } } }
    if (name === 'section_get') return { json: { chains: cuts[args.section - 1].outlines.map((o) => ({ index: o.index, closed: true, world: o.points.map(([u, v]) => [u, v, 0]) })) } }
    if (name === 'reverse_feature_add') {
      if (args.feature.name === fail) return null
      added.push(args.feature)
      live.push(args.feature.name)
      return { json: { id: added.length, status: 'ok' } }
    }
    if (name === 'reverse_feature_remove') return (removed.push(args.feature), (live = live.filter((n) => n !== args.feature)), { json: {} })
    if (name === 'reverse_body_describe') return { json: { bodies: [{ faceList: faces }] } }
    if (name === 'reverse_body_check') return { json: { bodies: [{ ok: true, solids: 1, ...check }] } }
    if (name === 'scan_draft') return { json: { patches: args.pull[2] ? sides.map(() => ({ draftDeg: 2, area: 200 })) : [] } }
    if (name === 'reverse_body_fillet_read') return { json: { edges } }
    if (name === 'history_checkpoint') return { json: { checkpoint: [...live] } }
    if (name === 'history_restore') return ((live = [...args.checkpoint]), { json: {} })
    return { json: {} }
  }
  const scan = { axisLevels: async (i, lo, hi) => ({ slabs: cuts.filter((s) => s.lo >= lo - 0.1 && s.hi <= hi + 0.1).map(({ lo: a, hi: b }) => ({ lo: a, hi: b })) }), leanBins: async () => null, wallLeans: async (i, walls, { hollow }) => walls.map(() => ({ deg: hollow ? -2 : 2, sigmaDeg: 0.01, n: 500 })), outlineLeans: async (i, outlines) => outlines.map((o) => ({ deg: o.hollow ? -2 : 2 })) }
  const sketches = []
  const fitProfile = async (name, id, opts) => (sketches.push([name, id, opts.chains]), live.push(name), { regions: [{ area: 100 }], frame: { origin: [0, 0, cuts[id - 1].cut], normal: [0, 0, 1] } })
  return { added, removed, sketches, tryCall, scan, fitProfile, live: () => live }
}
const ends = [{ lo: -20, hi: 20 }, { lo: -20, hi: 20 }, { lo: 0, hi: 22 }]

test('a solid moulded part: each outline over its whole height, drafted, the bosses joined and the hollows cut', async () => {
  const s = stand()
  const m = await buildLeaning({ ...s, ends, body: 'Body moulded' })
  assert.deepEqual(s.sketches, [['Sketch base', 2, [0]], ['Sketch boss', 3, [0]], ['Sketch hollow', 2, [1]]])
  assert.deepEqual(s.added.map((f) => [f.kind, f.name]), [['extrude', 'Body moulded'], ['draft', 'Draft base'], ['extrude', 'Boss'], ['draft', 'Draft boss'], ['extrude', 'Hollow'], ['draft', 'Draft hollow'], ['boolean', 'Bosses joined'], ['boolean', 'Hollows cut']])
  const by = (n) => s.added.find((f) => f.name === n)
  assert.deepEqual([by('Body moulded').extent.from, by('Body moulded').extent.to], [-10, 4])
  assert.deepEqual([by('Hollow').extent.from, by('Hollow').extent.to], [-4, 5], 'from its floor to past its mouth')
  assert.deepEqual([by('Bosses joined').op, by('Hollows cut').op], ['join', 'cut'])
  assert.deepEqual([by('Draft base').neutral.point, by('Draft base').angleDeg], [[0, 0, 10], 2])
  assert.equal(leaningWords(m), 'pulled along Z, drafted 2°: a base, 1 boss, 1 hollow')
  assert.deepEqual(s.removed, [])
})

test('drafts a tenth of a degree apart are the one they were drawn at', async () => {
  const s = stand()
  const wallLeans = async (i, walls, { hollow }) => walls.map(() => ({ deg: hollow ? -2.1 : 2, sigmaDeg: 0.01, n: 500 }))
  const m = await buildLeaning({ ...s, scan: { ...s.scan, wallLeans }, ends, body: 'Body moulded' })
  assert.deepEqual(m.items.map((x) => x.drafts[0].deg), [[2], [2], [-2]])
  assert.equal(s.added.find((f) => f.name === 'Draft hollow').angleDeg, -2)
})

test('its numbers: one draft for all the walls drawn at one angle, the levels, the hollow past its mouth', async () => {
  const m = await buildLeaning({ ...stand(), ends, body: 'Body moulded' })
  const p = leaningParameters(m)
  assert.deepEqual(p.parameters.map((x) => [x.name, x.expression, x.kind]), [['z_level_1', '0', undefined], ['z_level_2', '6', undefined], ['z_level_3', '14', undefined], ['z_level_4', '22', undefined], ['draft', '2', 'angle']])
  const of = (n) => p.updates.find((u) => u.feature === n).set.exprs
  assert.deepEqual(of('Body moulded'), { 'extent.from': 'z_level_1 - 10', 'extent.to': 'z_level_3 - 10' })
  assert.deepEqual(of('Hollow'), { 'extent.from': 'z_level_2 - 10', 'extent.to': 'z_level_3 + 1 - 10' })
  assert.deepEqual(of('Draft boss'), { angleDeg: 'draft' })
  const two = leaningParameters({ i: 2, items: [{ feature: 'A', lo: 0, hi: 5, o: -2, sg: -1, past: [0, 0], drafts: [{ feature: 'Draft A', deg: [2] }, { feature: 'Draft A 2', deg: [-5] }] }] })
  assert.deepEqual(two.updates.map((u) => u.set.exprs), [{ 'extent.from': '(-2) - (z_level_2)', 'extent.to': '(-2) - (z_level_1)' }, { angleDeg: 'draft_1' }, { angleDeg: '-draft_2' }])
})

test('walls at different angles: a draft each, so that each has its number', async () => {
  const s = stand()
  const wallLeans = async (i, walls, { hollow }) => walls.map((w, k) => ({ deg: hollow ? -2 : k === 2 ? 5 : 2, sigmaDeg: 0.01, n: 500 }))
  const m = await buildLeaning({ ...s, scan: { ...s.scan, wallLeans }, ends, body: 'Body moulded' })
  assert.deepEqual(s.added.filter((f) => /^Draft base/.test(f.name)).map((f) => [f.name, f.angleDeg, f.faces, f.groups]), [['Draft base', 2, ['f0', 'f1', 'f3'], undefined], ['Draft base 2', 5, ['f2'], undefined]])
  assert.deepEqual(leaningParameters(m).updates.filter((u) => /^Draft/.test(u.feature)).map((u) => u.set.exprs.angleDeg), ['draft_1', 'draft_2', 'draft_1', 'draft_2', '-draft_1'])
  // The faces numbered anew after the first: the one that looks the same way and lies nearest.
  const f = (index, x, nx) => ({ index, kind: 'plane', normal: [nx, 0, 0], centroid: [x, 0, 5] })
  assert.deepEqual(sameFaces([f(2, 20, 1)], [f(0, 19, -1), f(5, 19.8, 1), f(7, -20, 1)]).map((x) => x.index), [5])
})

test('walls that will not lean are left upright and said so, the rest built', async () => {
  const s = stand({ fail: 'Draft boss' })
  const m = await buildLeaning({ ...s, ends, body: 'Body moulded' })
  assert.equal(m.words, 'pulled along Z, drafted 2°: a base, 1 boss, 1 hollow; walls that would not lean left upright (boss)')
  assert.deepEqual(m.items.map((x) => x.drafts.length), [1, 0, 1])
})

test('what steps in over the base is a step, not a boss', async () => {
  const s = stand()
  assert.equal(leaningWords({ i: 2, items: [{}, { step: true }, { hollow: true }, {}].map((x) => ({ ...x, drafts: [] })) }), 'along Z: a base, 1 step, 1 boss, 1 hollow')
  assert.deepEqual((await buildLeaning({ ...s, ends, body: 'B' })).items.map((x) => x.step), [false, false, false])
})

test('it is not rounded, and taken off, where it lies far behind what is built already', async () => {
  const edges = [{ mid: [0, 0, 5], radius: 1, round: true, radii: [1, 1] }]
  for (const [best, kept] of [[95, false], [80, true]]) {
    const s = stand({ edges })
    const m = await buildLeaning({ ...s, ends, body: 'Body moulded', score: async () => 40, best })
    assert.equal(m !== null, kept)
    assert.equal(s.added.some((f) => f.kind === 'fillet'), kept)
    assert.equal(s.live().length > 0, kept)
  }
})

test('the largest round the kernel would not build is told: its edge stays sharp', async () => {
  const edges = [[3, 0], [1.002, 4]].map(([radius, x]) => ({ mid: [x, 0, 5], radius, round: true, radii: [radius, radius] }))
  const sharp = async (fail) => (await buildLeaning({ ...stand({ edges, fail }), ends, body: 'Body moulded' })).sharp
  assert.deepEqual([await sharp(null), await sharp('Round R1.00'), await sharp('Round R3.00')], [0, 1.002, 3])
})

test('what will not build leaves nothing behind', async () => {
  for (const fail of ['Hollow', 'Boss', 'Hollows cut']) {
    const s = stand({ fail })
    assert.equal(await buildLeaning({ ...s, ends, body: 'Body moulded' }), null, fail)
    assert.deepEqual(s.live(), [], fail)
  }
})

test('a solid the engine finds unsound is let go whole, and one whose base falls in pieces before anything stands on it', async () => {
  for (const check of [{ ok: false }, { solids: 2 }]) {
    const s = stand({ check })
    const said = []
    assert.equal(await buildLeaning({ ...s, ends, body: 'Body moulded', log: (m) => said.push(m) }), null)
    assert.deepEqual(s.live(), [])
    assert.match(said[0], /unsound/)
  }
  const s = stand({ faces: [] })
  assert.equal(await buildLeaning({ ...s, ends, body: 'Body moulded' }), null)
  assert.deepEqual([s.added.map((f) => f.name), s.live()], [['Body moulded'], []])
})

test('it is let go when its time is up: nothing left behind before its body stands, its edges left sharp after', async () => {
  // A clock that is up after so many looks at it.
  const after = (n) => ({ over: () => --n < 0 })
  for (const n of [0, 2, 4, 5]) {
    const s = stand()
    const said = []
    assert.equal(await buildLeaning({ ...s, ends, body: 'Body moulded', clock: after(n), log: (m) => said.push(m) }), null, String(n))
    assert.deepEqual(s.live(), [])
    assert.equal(said.length, 1)
  }
  let t = 0
  const c = clockOf(1000, () => t)
  assert.equal(c.over(), false)
  t = 1001
  assert.equal(c.over(), true)
})

test('an outline the scan leaves open is none to follow', async () => {
  const s = stand()
  const tryCall = async (name, args) => (name === 'section_get' ? { json: { chains: [{ index: 0, closed: false, world: [[0, 0, 0]] }] } } : s.tryCall(name, args))
  assert.equal(await buildOutlines({ ...s, tryCall, i: 2, lo: 0, hi: 22, body: 'B' }), null)
  assert.deepEqual(s.added, [])
})

test('what stands on a cover’s roof: joined to it, and taken back where the part fits no better', async () => {
  const s = stand()
  const on = (score) => standOnRoof({ ...s, i: 2, roofAt: 14, endAt: 22, body: 'Body shell', withinT: 96, score: async () => score })
  const kept = await on(99)
  assert.deepEqual(kept.features, ['Sketch roof boss', 'Roof boss', 'Draft roof boss', 'Roof bosses joined'])
  assert.deepEqual([s.added.at(-1).body, s.added.at(-1).tool], ['Body shell', 'Roof boss'])
  assert.equal(kept.withinT, 99)
  const had = [...s.live()]
  assert.equal(await on(96), null)
  assert.deepEqual(s.live(), had)
  assert.equal(await standOnRoof({ ...s, i: 2, roofAt: 21.8, endAt: 22, body: 'Body shell', withinT: 96, score: async () => 99 }), null, 'a roof’s scatter is nothing standing on it')
})
