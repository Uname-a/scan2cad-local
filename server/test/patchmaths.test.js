// SPDX-License-Identifier: AGPL-3.0-only
// One fitted surface worked out in the page (public/studio/patchmaths.js, PARITY.md X23).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alongEdge, besideOf, fitPatch, flowFor, heightAt, heldWhy, knotsOf, layOf, netFor, netLines, probedRows, reachFor, shortOf, turnTo, turnedLay, vertexPast, weigh } from '../public/studio/patchmaths.js'
import { before, placed, pointed } from '../public/studio/rigid.js'

/** A wavy sheet of 60 × 30 mm, leaned over, with a scatter that is the same every run. */
function sheet(wave = (x, y) => 2 * Math.cos(x / 9) + 0.01 * y * y, scatter = 0) {
  const P = []
  let seed = 7
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const [c, s] = [Math.cos(0.4), Math.sin(0.4)]
  for (let x = -30; x <= 30; x++) for (let y = -15; y <= 15; y++) {
    const h = wave(x, y) + scatter * random()
    P.push(x + 100, y * c - h * s, y * s + h * c)
  }
  return Float32Array.from(P)
}

test('a B-spline’s weights at a place are none below nothing and make one together, at its ends the end height’s alone', () => {
  const K = knotsOf(7, [0, 10])
  const W = new Float64Array(4)
  for (const x of [0, 0.1, 2.5, 5, 9.99, 10]) {
    const first = weigh(K, 7, x, W)
    assert.ok(first >= 0 && first <= 3 && W.every((w) => w >= -1e-12))
    assert.ok(Math.abs(W.reduce((a, b) => a + b) - 1) < 1e-12, String(x))
  }
  assert.equal(weigh(K, 7, 10, W), 3)
  assert.deepEqual([...W], [0, 0, 0, 1])
})

test('a leaned sheet is laid along its long way, facing out, and a finer net lies nearer', () => {
  const P = sheet()
  const lay = layOf(P, { out: [0, -Math.sin(0.4), Math.cos(0.4)] })
  assert.ok(Math.abs(lay.u[0]) > 0.99 && lay.n[2] > 0.8)
  const [coarse, fine] = [{ u: 4, v: 4 }, { u: 14, v: 5 }].map((net) => fitPatch(P, { net, lay, smooth: 1e-6 }))
  assert.deepEqual([fine.net, coarse.net], [{ u: 14, v: 5 }, { u: 4, v: 4 }])
  assert.ok(coarse.rms > 0.3 && fine.rms < 0.02, `${coarse.rms} ${fine.rms}`)
  assert.ok(fine.worst >= fine.rms && fine.misses.length === P.length / 3)
})

test('scatter is not followed, and what is read of a flat sheet is flat past its edge too', () => {
  const flat = fitPatch(sheet(() => 0, 0.05), { net: { u: 6, v: 6 }, reach: 40 })
  assert.ok(flat.rms > 0.02 && flat.rms < 0.035, String(flat.rms))
  const [[u0, u1], [v0, v1]] = flat.ranges
  for (const [x, y] of [[u0, v0], [u1, v1], [0, 0]]) assert.ok(Math.abs(heightAt(flat, x, y)) < 0.15)
  assert.ok(Math.abs(u1 - u0 - 60 * 1.4) < 0.5)
})

test('the net it draws: a line a knot between the ends each way, and its border; too few places, no surface', () => {
  const got = fitPatch(sheet(), { net: { u: 8, v: 5 } })
  const { border, lines } = netLines(got, 10)
  assert.deepEqual([border.length, lines.length, lines[0].length], [4, 8 - 4 + 5 - 4, 11])
  assert.equal(fitPatch(new Float32Array(30), { net: { u: 4, v: 4 } }), null)
  // A flat sheet needs no more than the least; a wavy one more along its waves than its short way.
  assert.deepEqual(netFor(sheet(() => 0, 0.05)), { u: 4, v: 4 })
  const wavy = netFor(sheet())
  assert.ok(wavy.u >= 8 && wavy.u > wavy.v, JSON.stringify(wavy))
})

test('its edge dragged says how far it goes past the region, never less than to it', () => {
  // 100 mm of region with 10 %: 5 mm either side.
  assert.equal(reachFor([-55, 55], 10, 60), 20)
  assert.equal(reachFor([-55, 55], 10, 30), 0)
})

test('the net turns about the region’s middle, and a place says how far round it lies', () => {
  const P = sheet()
  const own = layOf(P)
  const to = turnedLay(own, 30)
  assert.ok(Math.abs(to.u.reduce((s, v, i) => s + v * own.u[i], 0) - Math.cos(Math.PI / 6)) < 1e-9)
  assert.deepEqual(to.n, own.n)
  assert.equal(Math.round(turnTo(own, own.at.map((v, i) => v + 5 * to.u[i]))), 30)
  // Its other end is the same line.
  assert.equal(Math.round(turnTo(own, own.at.map((v, i) => v - 5 * to.u[i]))), 30)
})

test('as the scan runs: waves lying across the region at 40° have the net turned to them, a dome leaves it', () => {
  const deg = 40
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const P = sheet((x, y) => 2 * Math.cos((x * c + y * s) / 5))
  const lay = layOf(P)
  const got = flowFor(P, { reach: 0, lay })
  // The region's own long way is one of its sides', whichever way round: turned, a line runs along the waves or across them.
  const to = turnedLay(lay, got).u
  const across = Math.abs(to[0] * c + (to[1] * Math.cos(0.4) + to[2] * Math.sin(0.4)) * s)
  assert.ok(across > Math.cos(0.05) || across < Math.sin(0.05), `${got}°: ${across}`)
  assert.equal(flowFor(sheet((x, y) => 6 - (x * x + y * y) / 200), { reach: 0 }), 0)
})

test('an edge’s places lie on it, their way out square to the patch, and it is held to the face most of them lie by', () => {
  const patch = fitPatch(sheet((x) => x * x / 200), { net: { u: 6, v: 4 }, reach: 0 })
  const along = alongEdge(patch, 'u1')
  assert.equal(along.length, 9)
  // At x = 30 the sheet slopes by 0.3: its way out leans back that much, whichever end is u1.
  const lean = along[4].normal.reduce((q, v, i) => q + v * patch.lay.n[i], 0)
  assert.ok(Math.abs(Math.acos(lean) - Math.atan(0.3)) < 0.01, String(lean))
  // Reaching past its region, it still ends where the region does when it is held.
  const far = fitPatch(sheet((x) => x * x / 200), { net: { u: 6, v: 4 }, reach: 20 })
  const out = (places) => places[4].at.reduce((q, v, i) => q + (v - patch.lay.at[i]) * patch.lay.u[i], 0)
  assert.ok(Math.abs(out(alongEdge(far, 'u1', { reach: far.reach })) - out(along)) < 1e-6)
  assert.ok(out(alongEdge(far, 'u1')) > out(along) + 1)
  const by = (body, face, distance, normal) => ({ body, name: 'Wall', face, distance, normal })
  const found = along.map((p, i) => (i < 6 ? by(3, 2, 0.1, p.normal.map((v) => -v)) : by(3, 5, 0.05, [1, 0, 0])))
  const held = besideOf(along, found, 1)
  assert.deepEqual([held.body, held.face, held.mode], [3, 2, 'tangent'])
  // Square to it, it is held to touch; too far off or by no one face, to none.
  assert.equal(besideOf(along, along.map(() => by(1, 0, 0.1, patch.lay.u)), 1).mode, 'contact')
  assert.equal(besideOf(along, found, 0.01), null)
  assert.equal(besideOf(along, along.map((_, i) => by(1, i, 0.1, [0, 0, 1])), 1), null)
})

test('why an edge is not held is told by the box’s own number of it', () => {
  assert.deepEqual(heldWhy('The face edge u0 is to be tangent to stands along the surface’s height direction there, and a surface of heights cannot follow it.'), { edge: 1, why: 'square' })
  assert.deepEqual(heldWhy('The face the edge v1 is held to ends before it: 57 % of the edge has no face beside it.'), { edge: 4, why: 'short' })
  assert.deepEqual(heldWhy('The edge u0 cannot be held on that face.'), { edge: 1, why: 'away' })
  assert.equal(heldWhy('The kernel did not answer.'), null)
})

test('a place the engine cannot measure from is left out, the others beside it read', async () => {
  const asked = []
  const probe = async (places) => (asked.push(places.length), places.includes(5) ? null : places.map((p) => ({ distance: p })))
  assert.deepEqual(await probedRows([[1, 2], [3, 4]], probe), [[{ distance: 1 }, { distance: 2 }], [{ distance: 3 }, { distance: 4 }]])
  assert.deepEqual(asked.splice(0), [4])
  assert.deepEqual(await probedRows([[1, 2], [5, 4]], probe), [[{ distance: 1 }, { distance: 2 }], [{}, { distance: 4 }]])
  assert.deepEqual(asked, [4, 2, 2, 1, 1])
})

test('a region that ends short of the face its edge is held to is carried onto it by one vertex of the scan', () => {
  const along = [0, 1, 2].map((y) => ({ at: [10, y, 0], normal: [0, 0, 1], out: [1, 0, 0] }))
  // The face begins 0.2 to 0.3 mm past the edge.
  assert.ok(Math.abs(shortOf(along, [[10.2, 0, 0], [10.3, 1, 0], [10.2, 2, 0]]) - 0.36) < 1e-9)
  // On it, or past its beginning, nothing is wanting.
  assert.equal(shortOf(along, along.map((p) => p.at)), 0)
  assert.equal(shortOf(along, [[9.5, 0, 0], null, [9.5, 2, 0]]), 0)
  const cloud = Float32Array.from([10.35, 1, 0, 10.6, 1, 0, 10.45, 1.9, 0, 10.42, 1, -3, 40, 1, 0])
  // Never one that stops short, however near, nor one of the part's other skin.
  assert.equal(vertexPast(cloud, along[1], 0.4, 4), 2)
  assert.equal(vertexPast(cloud, along[1], 5, 2), null)
  // The scan aligned since its points were read: the place is looked for where they lie.
  const m = { r: [0, -1, 0, 1, 0, 0, 0, 0, 1], t: [5, 6, 7] }
  const { at, normal, out } = along[1]
  const now = { at: placed(m, at), normal: pointed(m, normal), out: pointed(m, out) }
  assert.equal(vertexPast(cloud, now, 0.4, 4), null)
  assert.equal(vertexPast(cloud, before(m, now), 0.4, 4), 2)
  assert.deepEqual(before(null, along[1]), { at, normal, out })
})
