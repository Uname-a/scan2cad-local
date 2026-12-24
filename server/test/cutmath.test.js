// SPDX-License-Identifier: AGPL-3.0-only
// The cutaway worked out (public/cutmath.js; STUDIO.md W43): the plane from a
// face clicked, the handle's drag turned into a place, the part's section with
// its holes and its gaps, the scan's own line, and the cuts kept part by part.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { alongLine } from '../public/boxdrag.js'
import { cutOnFace, cutsKept, draggedTo, edgeOn, fromBehind, insideOf, movedTo, planeOf, reachOf, scanLine, sectionOf, spacingOf, tidyCut } from '../public/cutmath.js'

const near = (a, b, by = 1e-9) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < by, `${a} for ${b}`))
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)

/** A box's twelve triangles, x y z a corner; turned inside out where asked. */
function boxOf([x0, y0, z0], [x1, y1, z1], inward = false) {
  const c = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  return quads.flatMap((q) => {
    const [a, b, d, e] = (inward ? q.toReversed() : q).map(c)
    return [a, b, d, a, d, e]
  })
}
const soup = (...boxes) => Float32Array.from(boxes.flat(2))
const lengthOf = (l) => Array.from({ length: l.length / 4 }, (_, i) => Math.hypot(l[4 * i] - l[4 * i + 2], l[4 * i + 1] - l[4 * i + 3])).reduce((a, b) => a + b, 0)
const at = (plane, p) => [dot(p, plane.u), dot(p, plane.v)]

test('a cut is made whole, or is none', () => {
  assert.deepEqual(tidyCut({ axis: 'x', at: '3', flip: 1 }), { axis: 'x', at: 3, flip: true })
  assert.equal(tidyCut(null), null)
  assert.equal(tidyCut({ axis: 'w', at: 1 }), null)
  assert.equal(tidyCut({ axis: 'x', at: null }), null)
  assert.equal(tidyCut({ axis: 'face', from: [0, 0, 0], into: [0, 0, 0], at: 0 }), null)
  assert.deepEqual(tidyCut({ axis: 'face', from: [1, 2, 3], into: [0, 0, -2], at: 1 }), { axis: 'face', from: [1, 2, 3], into: [0, 0, -1], at: 1, flip: false })
})

test('the plane of a cut: its direction, its place, and two axes of its own square to both', () => {
  const x = planeOf({ axis: 'x', at: 4, flip: false })
  assert.deepEqual([x.dir, x.off, x.keep], [[1, 0, 0], 4, -1])
  assert.equal(planeOf({ axis: 'z', at: 4, flip: true }).keep, 1)
  for (const cut of [{ axis: 'x', at: 1 }, { axis: 'y', at: 1 }, { axis: 'z', at: 1 }, { axis: 'face', from: [1, 2, 3], into: [0.6, 0, 0.8], at: 0 }]) {
    const { dir, u, v } = planeOf(cut)
    near([dot(u, u), dot(v, v), dot(u, v), dot(u, dir), dot(v, dir)], [1, 1, 0, 0, 0])
  }
})

test('where bodies run into each other the cut is filled, one inside another too; a hollow stays empty', () => {
  const plane = planeOf({ axis: 'x', at: 5, flip: false })
  // Two boxes that share a part, a third within the first, and a hollow in the second.
  const parts = [boxOf([0, 0, 0], [10, 10, 10]), boxOf([0, 6, 0], [10, 20, 10]), boxOf([2, 1, 1], [8, 3, 3]), boxOf([1, 14, 2], [9, 18, 8], true)]
  const s = sectionOf(soup(...parts), null, plane, 30)
  assert.equal(s.wound, true)
  for (const [y, yes] of [[4, true], [8, true], [2, true], [12, true], [16, false], [21, false]]) assert.equal(insideOf(s, at(plane, [5, y, 2.5])), yes, `at y ${y}`)
  // A triangle turned the other way: no round to count, an odd number of sides as before.
  const side = parts[0].toSpliced(12, 3, parts[0][12], parts[0][14], parts[0][13])
  const askew = sectionOf(soup(side), null, planeOf({ axis: 'z', at: 5 }), 30)
  assert.equal(askew.wound, false)
  assert.equal(insideOf(askew, at(planeOf({ axis: 'z', at: 5 }), [5, 5, 5])), true)
})

test('the plane set on a face clicked goes into the part, whichever way the file has the face', () => {
  // Looked at from above and in front: the top of a slope.
  const sight = [0, 1, -1]
  const into = [0, 0.6, -0.8]
  for (const n of [[0, -0.6, 0.8], [0, 0.6, -0.8], [0, -6, 8]]) {
    const cut = cutOnFace([5, 0, 10], n, sight)
    near(cut.into, into)
    assert.deepEqual([cut.axis, cut.from, cut.at, cut.flip], ['face', [5, 0, 10], 0, true])
    // The place clicked is on the plane; one deeper is kept, one outside goes.
    const p = planeOf(cut)
    const past = (q) => p.keep * (dot(p.dir, q) - p.off)
    near([past([5, 0, 10])], [0])
    assert.ok(past([5, 6, 2]) > 0 && past([5, -6, 18]) < 0)
  }
  // Square to an axis but for its last digits: square to it.
  assert.deepEqual(cutOnFace([0, 0, 0], [0.000002, 0, 1], [0, 0, -1]).into, [0, 0, -1])
  assert.equal(cutOnFace([0, 0, 0], [0, 0, 0], sight), null)
})

test('how far a cut goes: the whole of the part, in the cut’s own millimetres', () => {
  const box = { min: [-10, -20, 0], max: [30, 20, 16] }
  assert.deepEqual(reachOf({ axis: 'x', at: 3 }, box), { min: -10, max: 30, step: 0.05 })
  // From a face on the top, going down: from the face to the bottom, wherever the plane is now.
  const top = cutOnFace([0, 0, 16], [0, 0, 1], [0, 0, -1])
  assert.deepEqual(reachOf(top, box), { min: 0, max: 16, step: 0.02 })
  assert.deepEqual(reachOf({ ...top, at: 9 }, box), { min: 0, max: 16, step: 0.02 })
  const reach = reachOf(top, box)
  assert.equal(movedTo(top, 99, reach).at, 16)
  assert.equal(movedTo(top, -1, reach).at, 0)
  assert.equal(movedTo(top, NaN, reach), top)
})

test('the handle dragged: the pointer’s way along the plane’s direction, to the step, held to the part', () => {
  const box = { min: [-10, -20, 0], max: [30, 20, 16] }
  const cut = { axis: 'x', at: 5, flip: false }
  const reach = reachOf(cut, box)
  // Seen from the front, the pointer gone from over x = 5 to over x = 12.32.
  const line = { point: [5, 0, 20], dir: planeOf(cut).dir }
  const seen = (x) => alongLine({ origin: [x, -100, 20], dir: [0, 1, 0] }, line)
  assert.equal(draggedTo(cut, seen(12.32) - seen(5), reach).at, 12.3)
  assert.equal(draggedTo(cut, seen(200) - seen(5), reach).at, 30)
  assert.equal(draggedTo(cut, seen(-200) - seen(5), reach).at, -10)
  // On a face, deeper is further along.
  const slope = { axis: 'face', from: [0, 0, 16], into: [0, 0.6, -0.8], at: 2, flip: true }
  near([draggedTo(slope, 3, reachOf(slope, box)).at], [5])
})

test('the section of a hollow box: its wall filled, its hollow not', () => {
  const p = soup(boxOf([0, 0, 0], [20, 10, 8]), boxOf([2, 2, 2], [18, 8, 6], true))
  for (const cut of [{ axis: 'x', at: 7, flip: false }, { axis: 'x', at: 7, flip: true }]) {
    const plane = planeOf(cut)
    const s = sectionOf(p, null, plane, 24)
    assert.ok(s.filled)
    assert.equal(s.closers.length, 0)
    near([lengthOf(s.lines)], [2 * (10 + 8) + 2 * (6 + 4)], 1e-6)
    assert.equal(insideOf(s, at(plane, [7, 1, 4])), true, 'in the wall')
    assert.equal(insideOf(s, at(plane, [7, 5, 4])), false, 'in the hollow')
    assert.equal(insideOf(s, at(plane, [7, 11, 4])), false, 'beside the part')
  }
  // Its corners given by number, the same.
  const index = Uint32Array.from({ length: p.length / 3 }, (_, i) => i)
  assert.equal(sectionOf(p, index, planeOf({ axis: 'x', at: 7 }), 24).lines.length, sectionOf(p, null, planeOf({ axis: 'x', at: 7 }), 24).lines.length)
})

test('a plane on a face cuts nothing off it, and makes no cut face of it', () => {
  const p = soup(boxOf([0, 0, 0], [20, 10, 8]))
  const cut = cutOnFace([4, 4, 8.0000004], [0, 0, 1], [0, 0, -1])
  assert.equal(sectionOf(p, null, planeOf(cut), 24).filled, false)
  const deeper = planeOf({ ...cut, at: 1 })
  assert.equal(insideOf(sectionOf(p, null, deeper, 24), at(deeper, [4, 4, 7])), true)
  // Past the part: nothing.
  assert.equal(sectionOf(p, null, planeOf({ axis: 'z', at: 50 }), 24).lines.length, 0)
})

test('a mesh with a gap: shut straight across it, the line itself left open', () => {
  // The side at x = 20 taken out: its two triangles are the last of the box's.
  const whole = boxOf([0, 0, 0], [20, 10, 8])
  const plane = planeOf({ axis: 'z', at: 4, flip: false })
  const s = sectionOf(soup(whole.slice(0, -6)), null, plane, 24)
  assert.ok(s.filled)
  near([lengthOf(s.lines), lengthOf(s.closers)], [50, 10], 1e-6)
  assert.equal(insideOf(s, at(plane, [19, 5, 4])), true)
  assert.equal(insideOf(s, at(plane, [21, 5, 4])), false)
  // Loose triangles by the hundred are no part: only their lines are drawn.
  const shreds = Float32Array.from(Array.from({ length: 400 }, (_, i) => [3 * i, 0, 0, 3 * i + 1, 0, 0, 3 * i, 0, 8]).flat())
  assert.equal(sectionOf(shreds, null, plane, 1200).filled, false)
})

test('the scan’s own line from its points: along the walls, none where the scan is not', () => {
  // A square tube of points 0.5 mm apart, 20 across, the half of one wall not scanned.
  const p = []
  for (let z = 0; z <= 10; z += 0.5)
    for (let s = 0; s < 20; s += 0.5) {
      const shift = (z * 2) % 1 ? 0.1 : 0
      p.push(s + shift, 0, z, 20, s + shift, z, 20 - s - shift, 20, z)
      if (s < 10) p.push(0, 20 - s - shift, z)
    }
  const positions = Float32Array.from(p)
  const spacing = spacingOf(positions)
  assert.ok(spacing > 0.3 && spacing < 0.8, String(spacing))
  const plane = planeOf({ axis: 'z', at: 5.2, flip: false })
  const l = scanLine(positions, plane, spacing)
  assert.ok(Math.abs(lengthOf(l) - 70) < 3, String(lengthOf(l)))
  for (let i = 0; i < l.length; i += 2) {
    const q = [0, 1].map((k) => l[i] * plane.u[k] + l[i + 1] * plane.v[k])
    assert.ok(Math.min(Math.abs(q[0]), Math.abs(q[0] - 20), Math.abs(q[1]), Math.abs(q[1] - 20)) < 0.35, `${q} lies on a wall`)
    assert.ok(!(q[0] < 0.5 && q[1] < 9 && q[1] > 1), `${q} where nothing was scanned`)
  }
  assert.equal(scanLine(positions, planeOf({ axis: 'z', at: 40 }), spacing).length, 0)
  assert.equal(scanLine(new Float32Array(0), plane, spacingOf(new Float32Array(0))).length, 0)
})

test('each part’s cut is kept while the app runs, and let go when it is taken off', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  const cuts = cutsKept(storage, 'cuts')
  const slope = { axis: 'face', from: [1, 2, 3], into: [0, 0.6, -0.8], at: 2, flip: true }
  cuts.keep('a', { axis: 'y', at: 3, flip: true })
  cuts.keep('b', slope)
  assert.deepEqual(cuts.of('a'), { axis: 'y', at: 3, flip: true })
  assert.equal(cuts.of('c'), null)
  assert.equal(cuts.of('toString'), null)
  // The page loaded again.
  const again = cutsKept(storage, 'cuts')
  assert.deepEqual(again.of('b'), slope)
  again.keep('b', null)
  assert.equal(cutsKept(storage, 'cuts').of('b'), null)
  // No storage, or one that is full or spoilt: this page's memory.
  const bare = cutsKept({ getItem: () => '{', setItem: () => { throw new Error('full') } })
  bare.keep('a', slope)
  assert.deepEqual(bare.of('a'), slope)
})

test('a cut seen edge-on is told from one seen aslant, by how thin it is on the screen', () => {
  const plane = planeOf({ axis: 'y', at: 0 })
  // 30 by 20 mm across, 0.05 mm a pixel.
  const seen = (sight, px = 0.05, most) => edgeOn(plane, sight, [30, 20], px, most)
  assert.equal(seen([5, 0, 0]), true)
  assert.equal(seen([1, 0.005, 0]), true)
  assert.equal(seen([1, 0.05, 0]), false)
  assert.equal(seen([1, 0.05, 0], 1), true, 'small in the view, the same turn leaves it a line')
  assert.equal(seen([1, 0.005, 0], 0.001), false, 'and near by it opens')
  assert.equal(seen([1, 0.005, 0], 0.001, 900), true, 'but for what is in view')
  assert.equal(seen([0, 3, 0]), false)
})

test('a cut is seen from behind where what is left stands before it, on either side of the plane it leaves', () => {
  const [below, above] = [planeOf({ axis: 'y', at: 2 }), planeOf({ axis: 'y', at: 2, flip: true })]
  assert.deepEqual([fromBehind(below, [0.3, -1, 0]), fromBehind(above, [0.3, 1, 0])], [false, false], 'looked at from where the part was taken away')
  assert.deepEqual([fromBehind(below, [0.3, 1, 0]), fromBehind(above, [0.3, -1, 0])], [true, true])
  assert.equal(fromBehind(below, [1, 0, 0]), true, 'and edge-on')
})

test('three.js still names what a cut is read by as the cutaway expects, in what sends it and in what reads it', () => {
  // cutlayer.js has it read where a face covers the pixel; under another name the specks beside a cut seen edge-on are back.
  const three = fs.readFileSync(new URL('../public/vendor/three/three.module.min.js', import.meta.url), 'utf8')
  assert.equal(three.split('varying vec3 vClipPosition;').length - 1, 2)
})
