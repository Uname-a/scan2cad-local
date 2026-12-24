// SPDX-License-Identifier: AGPL-3.0-only
// Where an unsure place is looked at from (public/clean/findway.js, CLEANUP.md K81).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { middleOf, wayTo } from '../public/clean/findway.js'

/** Points on the faces of a box, a mm apart. */
function shell(min, max, step = 1) {
  const P = []
  for (let a = 0; a < 3; a++) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3]
    for (const at of [min[a], max[a]])
      for (let i = min[b]; i <= max[b]; i += step)
        for (let j = min[c]; j <= max[c]; j += step) {
          const p = []
          p[a] = at
          p[b] = i
          p[c] = j
          P.push(...p)
        }
  }
  return Float32Array.from(P)
}
const both = (a, b) => Float32Array.from([...a, ...b])
const wall = shell([0, 0, 0], [100, 20, 60])

test('a thing nothing hides is looked at the usual way: the front, right and above', () => {
  const it = shell([40, -12, 20], [60, -2, 40])
  const way = wayTo(it, both(wall, it), 120)
  assert.ok(way.dir[1] < 0 && way.dir[0] > 0 && way.dir[2] > 0, String(way.dir))
  assert.deepEqual(way.at.map(Math.round), [50, -7, 30])
  assert.ok(way.reach >= middleOf(it).radius && way.reach < 40, String(way.reach))
})

test('a thing behind the part is not looked at through it, one under it not from above', () => {
  const behind = shell([40, 26, 20], [60, 36, 40])
  assert.ok(wayTo(behind, both(wall, behind), 120).dir[1] > -0.1)
  const under = shell([45, 5, -14], [55, 15, -4])
  assert.ok(wayTo(under, both(shell([0, -40, 0], [100, 60, 10]), under), 160).dir[2] <= 0)
})

test('one place alone, and a view with no points yet', () => {
  const way = wayTo(Float32Array.from([5, 6, 7]), new Float32Array(0), 100)
  assert.deepEqual(way.at, [5, 6, 7])
  assert.ok(way.reach > 0 && way.dir.every(Number.isFinite))
})

test('quick on a full view', () => {
  const n = 600_000
  const cloud = Float32Array.from({ length: 3 * n }, (_, i) => Math.sin(i * 12.9898) * 100)
  const t = performance.now()
  wayTo(shell([40, -12, 20], [60, -2, 40]), cloud, 350)
  assert.ok(performance.now() - t < 3000)
})
