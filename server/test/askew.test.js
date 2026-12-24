// SPDX-License-Identifier: AGPL-3.0-only
// A scan lying askew told from a part whose walls lean by a draft (src/askew.js; STUDIO.md W44), and the axes laid by
// faces picked on it (public/axes.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askewOf, turnedAlign } from '../src/askew.js'
import { flatFaceAt, isIdentity, layAxes, onLaid, rows, turnDeg } from '../public/axes.js'

const rad = (deg) => (deg * Math.PI) / 180
const near = (a, b, by = 1e-3) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${a} against ${b}`))
const apply = (R, v) => R.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
/** The rotation by deg about X, then about Y, as rows. */
const tilt = (dx, dy) => {
  const [a, b] = [rad(dx), rad(dy)]
  const X = [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]]
  const Y = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]]
  return Y.map((r) => [0, 1, 2].map((k) => r[0] * X[0][k] + r[1] * X[1][k] + r[2] * X[2][k]))
}
const box = [[[1, 0, 0], 300], [[-1, 0, 0], 300], [[0, 1, 0], 500], [[0, -1, 0], 500], [[0, 0, 1], 800], [[0, 0, -1], 800]]
const regions = (list, R = tilt(0, 0)) => ({ faces: list.map(([n, area]) => ({ kind: 'plane', normal: apply(R, n), area })), rounds: [] })
/** The bench's moulded cover, as its regions.json has it: every wall drafted 1.5°, outside and in, its ribs square. */
const cover = [
  [[0, -1, 0.026], 1114.4], [[0, 1, 0.026], 1096.4], [[0, -1, -0.026], 884.6], [[0, 1, -0.026], 884.2],
  [[1, 0, 0.026], 708.3], [[-1, 0, 0.026], 707.8], [[1, 0, -0.026], 547.1], [[-1, 0, -0.026], 547],
  [[0.03, 0.038, 0.999], 385.5], [[-0.067, 0.02, 0.998], 269], [[0, -1, 0], 660.2], [[0, 1, 0], 661.4], [[1, 0, 0], 780.9], [[-1, 0, 0], 780.2],
]

test('walls that lean by a draft are no scan lying askew, though the largest face leans', () => {
  assert.equal(askewOf(regions(cover)).deg, 0)
  // A block's four walls drafted, nothing else read: half lean one way, half the other.
  const walls = [[[Math.cos(rad(2)), 0, Math.sin(rad(2))], 300], [[-Math.cos(rad(2)), 0, Math.sin(rad(2))], 310]]
  assert.equal(askewOf(regions(walls)).deg, 0)
  // One sloping top on a square block.
  assert.equal(askewOf(regions([...box.filter(([n]) => n[2] !== 1), [apply(tilt(0, 4), [0, 0, 1]), 900]])).deg, 0)
})

test('what the engine said of its alignment is said again of the part as the person turned it', () => {
  // The engine laid it 3° askew, the largest face square to Z; turned on its side and square, that face looks along Y.
  const side = regions([[[0, 1, 0], 800], [[0, -1, 0], 790], [[0, 0, 1], 300], [[1, 0, 0], 200], [[0.7, 0.7, 0], 90]], tilt(0.02, 0))
  const now = turnedAlign(side, 'turned by 3°')
  assert.equal(now.largestTiltDeg, 0.02)
  assert.match(now.note, /laid by the person's choice of axes: turned by 3°\. So laid, its largest flat face \(nearest square to Y, 800 mm²\) stands 0\.02° off square; the faces square to each axis lean off it by X 0°, Y 0\.02°, Z 0\.02°, by area\./)
  // No faces read: the turn alone, and no tilt from before it.
  assert.deepEqual(Object.keys(turnedAlign(null, 'turned by 3°')), ['note'])
})

test('a scan that lies askew leans whole, and is stood square by the axes said', () => {
  const R = tilt(3, -1.5)
  for (const part of [box, cover]) {
    const a = askewOf(regions(part, R))
    assert.ok(Math.abs(a.deg - 3.35) < 0.1, `${a.deg}`)
    // What was the part's own up and long side are those again.
    near(apply(rows(a), apply(R, [0, 0, 1])), [0, 0, 1], 2e-3)
    near(apply(rows(a), apply(R, [1, 0, 0])), [1, 0, 0], 2e-3)
  }
})

/** A drafted cover open below, its top a dome whose flat pieces read every way: outside and inside walls d° drafted, and what it is given besides. */
const domed = (d, more = []) => [
  ...[[1, 0, 700], [-1, 0, 700], [0, 1, 1000], [0, -1, 1000]].flatMap(([x, y, area]) => [
    [[x * Math.cos(rad(d)), y * Math.cos(rad(d)), Math.sin(rad(d))], area],
    [[-x * Math.cos(rad(d)), -y * Math.cos(rad(d)), -Math.sin(rad(d))], 0.8 * area],
  ]),
  ...[[5, 2], [-4, 3], [1, -6], [-7, -5], [3, 7]].map(([x, y]) => [apply(tilt(x, y), [0, 0, 1]), 200]),
  ...more,
]
const ribs = [[[1, 0, 0], 300], [[-1, 0, 0], 300], [[0, 1, 0], 400], [[0, -1, 0], 400]]

test('a heavily drafted cover lying askew is told by its bosses or its ribs, and one that stands square is not (STUDIO.md W79)', () => {
  for (const d of [2, 3, 5])
    for (const [dx, dy] of [[2, 0], [0, -1.5], [3, 0], [2, 2], [d, 0]]) {
      const R = tilt(dx, dy)
      const boss = { ...regions(domed(d), R), rounds: [{ axis: apply(R, [0, 0, 1]), area: 90 }] }
      for (const [scan, by] of [[boss, 'boss'], [regions(domed(d, ribs), R), 'ribs']]) {
        const a = askewOf(scan)
        assert.ok(Math.abs(a.deg - Math.hypot(dx, dy)) < 0.1, `${d}° drafted, laid ${dx}, ${dy}, by its ${by}: ${a.deg}`)
        near(apply(rows(a), apply(R, [0, 0, 1])), [0, 0, 1], 2e-3)
      }
    }
  const boss = [{ axis: [0, 0, 1], area: 90 }]
  for (const d of [1.5, 3, 5]) for (const more of [[], ribs]) for (const rounds of [[], boss]) assert.equal(askewOf({ ...regions(domed(d, more)), rounds }).deg, 0)
  // Nothing on it without a draft: its walls alone could as well be drafted unevenly.
  assert.equal(askewOf(regions(domed(3), tilt(2, 0))).deg, 0)
})

test('a drafted part that stands square under a sloping lid, or with an upright back, is no scan lying askew', () => {
  const lid = (deg) => [[apply(tilt(0, deg), [0, 0, 1]), 2400], [apply(tilt(0, deg), [0, 0, -1]), 2000]]
  const walls = domed(3).slice(0, 8)
  assert.equal(askewOf(regions([...walls, ...lid(3)])).deg, 0)
  // Its back upright, its front leaning 4°, inside as outside: even about 2°, and a boss that stands square.
  const wall = (x, d) => [[[x * Math.cos(rad(d)), 0, Math.sin(rad(d))], 700], [[-x * Math.cos(rad(d)), 0, -Math.sin(rad(d))], 560]]
  const uneven = regions([...wall(1, 4), ...wall(-1, 0), ...domed(2).slice(4)])
  assert.equal(askewOf(uneven).deg, 0)
  assert.equal(askewOf({ ...uneven, rounds: [{ axis: [0, 0, 1], area: 90 }] }).deg, 0)
})

test('a turned part’s axis counts as its faces do; chamfers and slopes do not', () => {
  const R = tilt(3, 0)
  const shaft = { faces: [], rounds: [{ axis: apply(R, [0, 0, -1]), area: 900 }] }
  assert.equal(askewOf(shaft).deg, 3)
  assert.equal(askewOf({ faces: [{ normal: [0, 0.7071, 0.7071], area: 900 }], rounds: [] }), null)
  // The bench's stepped shaft: its small cross hole stands 13° round from the axes, as it may.
  const cross = (deg) => askewOf({ faces: [{ normal: [0, 0, 1], area: 500 }], rounds: [{ axis: [0, 0, 1], area: 1800 }, { axis: [Math.sin(rad(deg)), Math.cos(rad(deg)), 0], area: 143 }] }).deg
  assert.deepEqual([cross(13.3), cross(6)], [0, 0])
  assert.equal(askewOf(null), null)
})

test('a face picked lies flat, on the side it looks to, the part turned no further than that takes', () => {
  const R = tilt(3, 0)
  const top = layAxes(apply(R, [0, 0, 1]))
  near(apply(rows(top), apply(R, [0, 0, 1])), [0, 0, 1])
  assert.ok(Math.abs(turnDeg(top) - 3) < 1e-6)
  const bottom = layAxes(apply(R, [0, 0, -1]))
  near(apply(rows(bottom), apply(R, [0, 0, -1])), [0, 0, -1])
  assert.ok(Math.abs(turnDeg(bottom) - 3) < 1e-6)
  // A wall picked: the part is laid down on it.
  for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
    const o = layAxes(n)
    near(apply(rows(o), n), [0, 0, -1])
    const [a, b, c] = rows(o)
    near([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], c)
  }
})

test('a second face looks to the front; one that looks as the first does is refused', () => {
  const R = tilt(2, 1)
  const o = layAxes(apply(R, [0, 0, -1]), apply(R, [1, 0, 0]))
  near(apply(rows(o), apply(R, [0, 0, -1])), [0, 0, -1])
  near(apply(rows(o), apply(R, [1, 0, 0])), [0, -1, 0])
  assert.equal(layAxes([0, 0, -1], [0, 0.1, 0.995]), null)
  // Up and the long side turned after it, on the axes laid.
  const upsideDown = onLaid(o, { up: '-z', x: '+x' })
  near(apply(rows(upsideDown), apply(R, [0, 0, -1])), [0, 0, 1])
  near(rows(onLaid(o, { up: '+z', x: '+x' })).flat(), rows(o).flat())
  assert.equal(isIdentity({ up: '+z', x: '+x' }), true)
})

test('the flat face a click lands on: the nearest, a little off it still, none beside them all', () => {
  const face = (id, z, area) => ({ id, kind: 'plane', normal: [0, 0, 1], point: [0, 0, z], tol: 0.05, area, box: { min: [-10, -10, z], max: [10, 10, z] } })
  const list = [face('a', 0, 100), face('b', 0.25, 50), { ...face('c', 5, 900), kind: 'freeform' }]
  assert.equal(flatFaceAt([1, 1, 0.02], list).id, 'a')
  assert.equal(flatFaceAt([1, 1, 0.22], list).id, 'b')
  assert.equal(flatFaceAt([1, 1, 5], list), null)
  assert.equal(flatFaceAt([20, 1, 0], list), null)
  assert.equal(flatFaceAt([1, 1, 0], null), null)
})
