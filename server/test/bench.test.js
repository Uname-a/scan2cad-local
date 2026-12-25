// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { box, cyl, diff, compile, meshOf, volumeOf, sampleSurface, inRegion, rotationOf, applyRot } from '../bench/shapes.js'
import { holesThrough, meshFromIndexed, thickness, gap, extent, diameter, spacing, distanceTo, fitCircle, meshVolume } from '../bench/measure.js'
import { PARTS, makeScan, posedDim, truthOf } from '../bench/parts.js'
import { drawPart, pngOf } from '../bench/photo.js'
import { measureDim, scoreDims, scoreHoles } from '../bench/score.js'
import { table } from '../bench/table.js'
import { cleanPhoto } from '../src/photos.js'

const z = [0, 0, 1]
const plate = (r = 3) => diff(box([-20, -10, 0], [20, 10, 5]), cyl('z', [-12, 0, 0], r, -1, 6), cyl('z', [12, 0, 0], r, -1, 6))
const meshed = (part, h = 0.25) => meshFromIndexed(meshOf(compile(part), [-20, -10, 0], [20, 10, 5], h))

test('a meshed part winds outward and keeps its volume', () => {
  const m = meshOf(compile(plate()), [-20, -10, 0], [20, 10, 5], 0.25)
  const want = 40 * 20 * 5 - 2 * Math.PI * 9 * 5
  const got = volumeOf(m)
  assert.ok(got > 0)
  assert.ok(Math.abs(got - want) / want < 0.003, `${got} vs ${want}`)
})

test('sizes measured on a mesh: thickness, gap, extent, diameter, spacing', () => {
  const M = meshed(plate())
  assert.ok(Math.abs(thickness(M, [0, 0, 2.5], z) - 5) < 0.005)
  assert.ok(Math.abs(extent(M, [0, 5, 2.5], [1, 0, 0]) - 40) < 0.005)
  // Through the hole along x: the empty stretch is the hole's width.
  assert.ok(Math.abs(gap(M, [-12, 0, 2.5], [1, 0, 0]) - 6) < 0.02)
  const d = diameter(M, [-12, 0, 2.5], z, { expect: 6 })
  assert.ok(Math.abs(d.diameter - 6) < 0.02)
  assert.ok(Math.hypot(d.centre[0] + 12, d.centre[1]) < 0.01)
  assert.ok(Math.abs(spacing(M, { at: [-12, 0, 2.5], axis: z, expect: 6 }, { at: [12, 0, 2.5], axis: z, expect: 6 }) - 24) < 0.01)
  // A boss from outside.
  const B = meshFromIndexed(meshOf(compile(cyl('z', [0, 0, 0], 7, 0, 10)), [-7, -7, 0], [7, 7, 10], 0.25))
  assert.ok(Math.abs(diameter(B, [0, 0, 5], z, { side: 'outer', expect: 14 }).diameter - 14) < 0.02)
  // Nothing there: no diameter.
  assert.equal(diameter(M, [0, 0, 2.5], z, { expect: 6 }), null)
})

test('a circle fitted through points, a stray point dropped', () => {
  const pts = Array.from({ length: 40 }, (_, i) => [3 + 5 * Math.cos(i / 6), -2 + 5 * Math.sin(i / 6)])
  pts.push([3, 9])
  const c = fitCircle(pts)
  assert.ok(Math.abs(c.r - 5) < 1e-6 && Math.abs(c.cx - 3) < 1e-6 && Math.abs(c.cy + 2) < 1e-6)
})

test('distance from points to a mesh, and nothing past its reach', () => {
  const M = meshed(box([-20, -10, 0], [20, 10, 5]))
  const near = distanceTo(M, 2)
  assert.ok(Math.abs(near([0, 0, 6]) - 1) < 1e-3)
  assert.equal(near([0, 0, 2.5]), Infinity) // inside, 2.5 from the nearest face: past reach
  assert.equal(near([0, 0, 9]), Infinity)
  assert.ok(Math.abs(meshVolume(M) - 4000) < 5)
})

test('sizes scored: right sizes pass, a wrong hole fails, the alignment undone', () => {
  const ref = { dims: [
    { name: 'Thickness', kind: 'thickness', at: [0, 0, 2.5], dir: z, value: 5 },
    { name: 'Hole', kind: 'diameter', side: 'inner', at: [-12, 0, 2.5], axis: z, value: 6 },
    { name: 'Spacing', kind: 'spacing', a: { at: [-12, 0, 2.5], axis: z }, b: { at: [12, 0, 2.5], axis: z }, value: 24 },
    { name: 'Calipers to come', kind: 'thickness', at: [5, 5, 2.5], dir: z, value: null },
  ] }
  const good = scoreDims(meshed(plate()), ref, { T: 0.05 })
  assert.deepEqual(good.map((d) => d.pass), [true, true, true, null])
  assert.ok(Math.abs(good[3].measured - 5) < 0.01)
  const bad = scoreDims(meshed(plate(3.2)), ref, { T: 0.05 })
  assert.equal(bad[1].pass, false)
  assert.ok(Math.abs(bad[1].error - 0.4) < 0.03)
  // The model in a run's axes: the scan turned and moved by the alignment.
  const R = rotationOf([30, -20, 65])
  const t = [5, -7, 40]
  const m = meshOf(compile(plate()), [-20, -10, 0], [20, 10, 5], 0.25)
  const P = m.positions
  for (let i = 0; i < P.length; i += 3) {
    const q = applyRot(R, [P[i], P[i + 1], P[i + 2]])
    for (let k = 0; k < 3; k++) P[i + k] = q[k] + t[k]
  }
  const turned = scoreDims(meshFromIndexed(m), ref, { T: 0.05, frame: { rotation: R, translation: t, mmPerUnit: 1 } })
  assert.deepEqual(turned.map((d) => d.pass), [true, true, true, null])
})

test('a part in inches: sizes in its units, measured on a model in millimetres', () => {
  const ref = { dims: [{ name: 'Thickness', kind: 'thickness', at: [0, 0, 0.1], dir: z, value: 5 / 25.4 }] }
  const s = scoreDims(meshed(plate()), ref, { T: 0.05, frame: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 25.4 } })
  assert.equal(s[0].pass, true)
})

test('a made scan: the faces it stood on left open, dots proud, noise, moved where it sat', () => {
  const def = {
    part: plate(),
    bounds: [[-20, -10, 0], [20, 10, 5]],
    cell: 0.3,
    hidden: [{ normal: [0, 0, -1], minDot: 0.9 }],
    markers: [{ at: [0, 5, 5], normal: z, d: 6 }],
    pose: { rotate: [0, 0, 0], move: [0, 0, 100] },
    seed: 3,
    dims: [],
  }
  const s = makeScan(def)
  const P = s.positions
  let low = 0
  let dot = 0
  let flatTop = []
  for (let i = 0; i < P.length; i += 3) {
    const zz = P[i + 2] - 100
    if (zz < 0.2) low++
    const r = Math.hypot(P[i], P[i + 1] - 5)
    if (r < 2 && zz > 4.5) dot = Math.max(dot, zz)
    if (Math.hypot(P[i], P[i + 1] + 5) < 2 && zz > 4.5) flatTop.push(zz - 5)
  }
  // The bottom face is gone; only the rim of the sides reaches down there.
  assert.ok(low < 0.05 * (P.length / 3), `${low} low points`)
  assert.ok(dot > 5.06 && dot < 5.2, `dot top ${dot}`)
  const sd = Math.sqrt(flatTop.reduce((a, x) => a + x * x, 0) / flatTop.length)
  assert.ok(sd > 0.005 && sd < 0.03, `noise ${sd}`)
  const truth = truthOf(def, 1)
  assert.ok(truth.some((t) => t.where === 'hidden') && truth.some((t) => t.where === 'seen'))
})

test('regions the scanner did not see, and dimensions moved with the part', () => {
  assert.equal(inRegion([0, 0, 0], [0, 0, -1], [{ normal: [0, 0, -1] }]), true)
  assert.equal(inRegion([0, 0, 0], [0, 0, 1], [{ normal: [0, 0, -1] }]), false)
  assert.equal(inRegion([0, 0, 5], [1, 0, 0], [{ inCyl: { axis: 'z', at: [0, 0, 0], r: 2, from: 4, to: 6 } }]), true)
  const d = posedDim({ kind: 'diameter', at: [1, 0, 0], axis: z }, { rotate: [0, 0, 90], move: [10, 0, 0] })
  assert.ok(Math.hypot(d.at[0] - 10, d.at[1] - 1, d.at[2]) < 1e-9)
  assert.ok(Math.abs(d.axis[2] - 1) < 1e-9)
})

test('the true surface sampled: only the part\'s outside, not inner faces', () => {
  const { points } = sampleSurface(plate(), 1)
  const F = compile(plate())
  assert.ok(points.length > 500)
  assert.ok(points.every((p) => Math.abs(F(...p)) < 1e-6))
  // The holes' cylinder caps (outside the plate) are not kept.
  assert.ok(!points.some((p) => p[2] < -0.5 || p[2] > 5.5))
})

test('results as a table, one run and two compared', () => {
  const part = (cost) => ({ part: 'plate', status: 'done', seconds: 125, cost: cost === null ? null : { usd: cost, known: true }, dims: [{ name: 'Hole', value: 6.6, measured: 6.5, error: -0.1, tol: 0.05, pass: false }], surface: { fit: 0.98, cover: { seen: 0.97, hidden: 0.5 }, volume: { error: 0.012 } } })
  const one = table([{ label: 'a', model: 'built-in', parts: [part(null)] }])
  assert.match(one, /plate\s+done\s+0\/1/)
  assert.match(one, /Hole — 6.6 wanted, 6.5 measured/)
  // Holes counted: right, closed by skins, and not counted (a run kept from before).
  const holes = (h) => table([{ label: 'a', model: 'built-in', parts: [{ ...part(null), holes: h }] }])
  assert.match(one, /\s—\s+98\.0 %/)
  assert.match(holes({ through: 5, wanted: 5, skins: 0, pass: true }), /\s5\/5\s+98\.0 %/)
  const shut = holes({ through: 1, wanted: 7, skins: 6, pass: false })
  assert.match(shut, /\s1\/7 \(6 skins\)\s/)
  assert.match(shut, /Holes that are not as the part has them:\n {2}plate: 1 holes go through, 7 should — 6 walls of the model too thin to be any/)
  const two = table([{ label: 'a', model: 'x', parts: [part(null)] }, { label: 'b', model: 'y', parts: [part(0.5)] }])
  assert.match(two, /b\s+plate/)
  assert.match(two, /\$0\.50/)
})

test('harder shapes: planes, a turned profile, a wall, a thread', async () => {
  const { plane, inter, revolve, shell, thread, polygonDistance } = await import('../bench/shapes.js')
  // A unit square's distance field.
  const sq = [[0, 0], [1, 0], [1, 1], [0, 1]]
  assert.ok(Math.abs(polygonDistance(sq, 0.5, 0.5) + 0.5) < 1e-12)
  assert.ok(Math.abs(polygonDistance(sq, 2, 0.5) - 1) < 1e-12)
  // A chamfered block: the corner cut by a 45° plane.
  const F = compile(inter(box([0, 0, 0], [10, 10, 10]), plane([10, 0, 9], [1, 0, 1])))
  assert.ok(F(9.8, 5, 9.8) > 0 && F(5, 5, 5) < 0)
  // A turned cup's wall, 1 mm.
  const cup = compile(shell(revolve('z', [0, 0, 0], [[0, 0], [5, 0], [5, 10], [0, 10]]), 1))
  assert.ok(cup(4.5, 0, 5) < 0 && cup(3, 0, 5) > 0)
  // A thread meshed and measured: crest and root round its axis.
  const t = thread('z', [0, 0, 0], { from: 0, to: 12, major: 10, pitch: 1.5 })
  const M = meshFromIndexed(meshOf(compile(t), [-5, -5, 0], [5, 5, 12], 0.15))
  const crest = diameter(M, [0, 0, 6], z, { side: 'outer', expect: 10, rays: 360, pick: 'max' }).diameter
  const root = diameter(M, [0, 0, 6], z, { side: 'outer', expect: 10, rays: 360, pick: 'min' }).diameter
  assert.ok(Math.abs(crest - 10) < 0.1, `crest ${crest}`)
  assert.ok(Math.abs(root - (10 - 2 * 0.6134 * 1.5)) < 0.15, `root ${root}`)
})

test('a scan with a side scanned twice: the faces there doubled, the passes apart', () => {
  const def = { part: box([-10, -5, 0], [10, 5, 4]), bounds: [[-10, -5, 0], [10, 5, 4]], cell: 0.3, hidden: [], markers: [], pose: { rotate: [0, 0, 0], move: [0, 0, 0] }, seed: 9, dims: [] }
  const once = makeScan(def)
  const twice = makeScan({ ...def, doubled: { region: { box: { min: [0, 4.5, -1], max: [11, 6, 5] } }, offset: 0.35 } })
  assert.ok(twice.triangles.length > once.triangles.length)
  const P = twice.positions
  let out = 0
  for (let i = 0; i < P.length; i += 3) if (P[i + 1] > 5.25) out++
  assert.ok(out > 50, `${out} points out on the second pass`)
})

test('the parts with a photo: it shows what the scan does not, and the size that tells is missing without it (ROADMAP A10)', () => {
  for (const [id, size] of [['linklug', 'Lug there, its width'], ['hexplate', 'Pocket, across flats']]) {
    const def = PARTS[id]
    const dim = def.dims.find((d) => d.name === size)
    const whole = meshFromIndexed(meshOf(compile(def.part), ...def.bounds, 0.5))
    assert.ok(Math.abs(measureDim(whole, dim) - dim.value) <= dim.tol, `${id}: ${measureDim(whole, dim)}`)
    // Where the size is, the scan has nothing: broken off, or the face stood on.
    const said = measureDim(meshFromIndexed(id === 'linklug' ? meshOf(compile(PARTS.link.part), ...def.bounds, 0.5) : meshOf(compile(diff(box(...def.bounds), cyl('z', [0, 0, 0], 4.2, -1, 9))), ...def.bounds, 0.5)), dim)
    assert.ok(said === null || Math.abs(said - dim.value) > dim.tol, `${id} without it: ${said}`)
    const [{ from, up }] = def.photos
    const png = pngOf(drawPart(def, { from, up, width: 80, height: 60 }))
    const kept = cleanPhoto(png)
    assert.deepEqual([kept.mime, kept.width, kept.height], ['image/png', 80, 60])
  }
})

test('the holes that go through a model counted by its Euler number: a skin over one closes it, however thin', () => {
  const M = meshed(plate(), 0.5)
  assert.equal(holesThrough(M), 2)
  assert.deepEqual(scoreHoles(M, { through: 2 }), { through: 2, wanted: 2, skins: 0, pass: true })
  assert.equal(scoreHoles(M, {}).pass, null)
  // A skin 1.1 µm thick over one of them, as the bench flange had over six on 24 Dec: every size still right.
  const blind = meshed(diff(box([-20, -10, 0], [20, 10, 5]), cyl('z', [-12, 0, 0], 3, -1, 6), cyl('z', [12, 0, 0], 3, -1, 4)), 0.5)
  const lidded = blind.map((v, i) => (i % 3 === 2 && v > 3.4 && v < 4.4 && Math.hypot(blind[i - 2] - 12, blind[i - 1]) < 3.3 ? 5 - 0.0011 : v))
  const h = scoreHoles(lidded, { through: 2 })
  assert.deepEqual([h.through, h.skins, h.pass], [1, 1, false])
  // Not closed: no count.
  assert.equal(holesThrough(M.slice(9)), null)
  // Two parts apart have as many as both.
  const apart = new Float64Array(2 * M.length)
  apart.set(M)
  apart.set(M.map((v, i) => (i % 3 === 0 ? v + 100 : v)), M.length)
  assert.equal(holesThrough(apart), 4)
})

test('each bench part says how many holes go through it, as its true shape has them', () => {
  for (const [id, def] of Object.entries(PARTS)) {
    assert.ok(Number.isInteger(def.through), id)
    // Coarse cells keep it quick; the wedge's edge has a corner two sheets meet at, which is counted wrong.
    if (['wedge', 'housing', 'flange'].includes(id)) continue
    assert.equal(holesThrough(meshFromIndexed(meshOf(compile(def.part), ...def.bounds, 1.5 * def.cell))), def.through, id)
  }
})

test('a real capture held against the figures kept: a figure two points under is worse, no part is, a longer run is only said (K80)', async () => {
  const { figuresOf, heldAgainst } = await import('../bench/captures.js')
  // f3759c9c as it was lost: 83.4 % within T, built by its poorer profile at 22.1.
  const kept = figuresOf({ within: 83.4, cover: [0.6832, 0.8132], fit: [0.5632, 0.6722], seconds: 400 })
  assert.deepEqual(kept, { within: 83.4, cover: [68.3, 81.3], fit: [56.3, 67.2], seconds: 400 })
  const lost = heldAgainst(kept, figuresOf({ within: 22.1, cover: [0.169, 0.346], fit: [0.176, 0.365], seconds: 419 }))
  assert.deepEqual([lost.worse.length, lost.better, lost.said], [5, [], []])
  assert.equal(lost.worse[0], 'within T: 22.1, kept 83.4')
  // What another sample of the part would move, and a slow computer.
  const same = heldAgainst(kept, { within: 82.9, cover: [67.9, 81.3], fit: [55.4, 69.2], seconds: 900 })
  assert.deepEqual(same, { worse: [], better: ['fit 0.25: 69.2, kept 67.2'], said: ['900 s, kept 400 s'] })
  // Stopped with no part; a figure lost; a capture never kept.
  assert.deepEqual(heldAgainst(kept, figuresOf({ error: 'stopped after 40 min' })).worse, ['no part: stopped after 40 min'])
  assert.deepEqual(heldAgainst(kept, { ...kept, within: null }).worse, ['within T: none, kept 83.4'])
  assert.deepEqual(heldAgainst(undefined, kept), { worse: [], better: [], said: ['no figures kept to hold it against'] })
})
