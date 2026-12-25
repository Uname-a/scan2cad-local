// SPDX-License-Identifier: AGPL-3.0-only
// What each of Studio's views shows and how (PARITY.md X41): the looks, one thing alone and back, two views, what is
// kept with the part (public/studio/wearing.js, src/studioviews.js), and a scan's bends (public/studio/meshlook.js).
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { weld } from '../public/mesh/meshpick.js'
import { bendColour, bends, lookOf } from '../public/studio/meshlook.js'
import { alone, back, copyOf, described, plainView, read, setStyle, splitOf, styleOf, written } from '../public/studio/wearing.js'
import { VIEWS_FILE, keepViews, readViews } from '../src/studioviews.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)
const there = { bodies: [{ id: 64 }, { id: 65 }], elements: [{ id: 5 }, { id: 6 }], sketches: [{ id: 2 }], there: 10, faces: () => new Map([[64, [0, 1, 2]], [65, [3, 4]]]) }

test('a view as Studio opens with it wants nothing drawn otherwise', () => {
  const d = described(plainView(), there)
  assert.deepEqual([d.scan, d.styled, d.part], [null, { part: false, scan: false }, [{ faces: null, as: 'edges', colour: null, see: 1 }]])
  assert.deepEqual([d.elements.length, d.sketches.length], [2, 0])
})

test('a body and the scan in looks of their own, and back to the usual', () => {
  const v = plainView()
  setStyle(v, 'body', 65, { see: 0.4, colour: '#112233' })
  setStyle(v, 'element', 6, { colour: '#aabbcc' })
  setStyle(v, 'scan', 0, { as: 'curvature' })
  v.shown.scan = true
  const d = described(v, there)
  assert.deepEqual(d.part, [{ faces: [0, 1, 2], as: 'edges', colour: null, see: 1 }, { faces: [3, 4], as: 'edges', colour: '#112233', see: 0.4 }])
  assert.deepEqual([d.scan.as, d.styled, d.elements[1].style], ['curvature', { part: true, scan: true }, { colour: '#aabbcc' }])
  v.shown.hiddenBodies.add(64)
  assert.deepEqual(described(v, there).part.map((g) => g.faces), [[3, 4]])
  setStyle(v, 'body', 65, { see: 1, colour: null })
  setStyle(v, 'scan', 0, { as: 'points' })
  assert.deepEqual([styleOf(v, 'body', 65), v.shown.style.scan], [null, null])
  // What makes no sense is not taken.
  setStyle(v, 'body', 65, { as: 'glass', colour: 'red', see: -3 })
  assert.deepEqual(styleOf(v, 'body', 65), { see: 0.05 })
})

test('one thing alone, another alone, and all of it back with the looks given meanwhile', () => {
  const v = plainView()
  v.shown.sketches.add(2)
  v.shown.hiddenElements.add(6)
  alone(v, 'body', 64, { body: [64, 65], element: [5, 6] })
  assert.deepEqual([v.shown.scan, v.shown.elements, v.shown.sketches.size, [...v.shown.hiddenBodies]], [false, false, 0, [65]])
  alone(v, 'element', 5, { body: [64, 65], element: [5, 6] })
  assert.deepEqual([v.shown.part, [...v.shown.hiddenElements]], [false, [6]])
  setStyle(v, 'body', 64, { see: 0.5 })
  back(v)
  assert.deepEqual([v.shown.part, v.shown.elements, [...v.shown.sketches], [...v.shown.hiddenBodies], [...v.shown.hiddenElements]], [true, true, [2], [], [6]])
  assert.deepEqual([v.before, styleOf(v, 'body', 64)], [null, { see: 0.5 }])
})

test('two views begin with the scan at left and what was shown at right, each its own', () => {
  const v = plainView()
  const [left, right] = splitOf(v, { mesh: true })
  assert.deepEqual([left.shown.scan, left.shown.part, left.shown.style.scan, right.shown.scan, right.shown.part], [true, false, { as: 'smooth' }, false, true])
  setStyle(left, 'scan', 0, { as: 'curvature' })
  right.shown.hiddenBodies.add(64)
  assert.deepEqual([right.shown.style.scan, left.shown.hiddenBodies.size, v.shown.hiddenBodies.size], [null, 0, 0])
  assert.equal(described(left, there).part, null)
})

test('an open surface is shown in each view as that view has it, not in the one with the scan alone', () => {
  const of = { ...there, bodies: [{ id: 64, solid: true }, { id: 70, solid: false }, { id: 71, solid: false, visible: false }] }
  const [left, right] = splitOf(plainView())
  setStyle(right, 'body', 70, { see: 0.5 })
  assert.deepEqual([described(left, of).open.ids, described(right, of).open.ids, described(right, of).open.style[70]], [[], [70], { see: 0.5 }])
  right.shown.hiddenBodies.add(70)
  assert.deepEqual(described(right, of).open.ids, [])
})

test('kept with the part and read back; what was written wrongly is as Studio opens with it', () => {
  const v = copyOf(plainView())
  setStyle(v, 'scan', 0, { as: 'flat', see: 0.25 })
  v.shown.scan = true
  v.shown.sketches.add(2)
  v.look = 'deviation'
  const kept = JSON.parse(JSON.stringify(written(v)))
  assert.deepEqual(written(read(kept)), written(v))
  assert.deepEqual(written(read({ look: 'x', scan: 'yes', sketches: [1, 'a'], style: { scan: { as: 'no' }, body: { a: { see: 0.5 } } } })), { ...written(plainView()), sketches: [1] })
  const dir = tempDir('s2c-views-')
  assert.equal(readViews(dir), null)
  const doc = { last: { views: [kept], chosen: 0 }, named: [{ name: 'Inside', views: [kept, kept], chosen: 1 }] }
  keepViews(dir, doc)
  assert.deepEqual(readViews(dir), doc)
  for (const wrong of [{ last: {} }, { named: [{ views: [kept] }] }, { named: [{ name: 'x', views: [] }] }, { named: 3 }]) assert.throws(() => keepViews(dir, wrong), { code: 'bad' })
  assert.throws(() => keepViews(dir, { last: { views: [{ note: 'x'.repeat(5e5) }] } }), { code: 'bad' })
  assert.ok(fs.existsSync(path.join(dir, VIEWS_FILE)))
})

/** A ball of radius r as triangles, its places moved off it by up to noise. */
function ball(r, noise = 0, inward = false) {
  const [n, m] = [48, 96]
  let seed = 1
  const off = Array.from({ length: (n + 1) * m }, () => r + noise * (((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1))
  const at = (i, j) => {
    const [a, b, R] = [(Math.PI * i) / n, (2 * Math.PI * (j % m)) / m, i % n ? off[i * m + (j % m)] : r]
    return [R * Math.sin(a) * Math.cos(b), R * Math.sin(a) * Math.sin(b), R * Math.cos(a)].map(Math.fround)
  }
  const P = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      for (const t of [[0, 1, 2], [0, 2, 3]]) {
        const c = t.map((k) => q[k])
        if (new Set(c.map(String)).size === 3) P.push(...(inward ? c.reverse() : c).flat())
      }
    }
  return Float32Array.from(P)
}
test('how a scan bends: a ball by its radius, noise and all, a hollow the other way', () => {
  const middle = (P) => [...bends(P, weld(P).of, weld(P).count)].sort((a, b) => a - b)[weld(P).count >> 1]
  assert.ok(Math.abs(middle(ball(10)) - 0.1) < 0.005, String(middle(ball(10))))
  assert.ok(Math.abs(middle(ball(10, 0.02)) - 0.1) < 0.02, String(middle(ball(10, 0.02))))
  assert.ok(Math.abs(middle(ball(20, 0, true)) + 0.05) < 0.005)
  const P = ball(10)
  const got = lookOf(P, weld(P))
  assert.deepEqual([got.normals.length, got.colours.length], [P.length, P.length])
  // A corner's normal is the way out there.
  const [p, k] = [P.slice(9000, 9003), got.normals.slice(9000, 9003)]
  assert.ok(p.every((v, i) => Math.abs(v / 10 - k[i] / 32767) < 0.02))
  assert.ok(bendColour(1)[0] > bendColour(1)[2] && bendColour(-1)[2] > bendColour(-1)[0])
})
