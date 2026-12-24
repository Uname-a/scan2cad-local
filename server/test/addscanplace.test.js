// SPDX-License-Identifier: AGPL-3.0-only
// A scan added to a part already built (ROADMAP.md B8): placed on the first, refused where nothing holds it, read
// against the part, and its new surface written out.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PARTS, makeScan, makeSecond } from '../bench/parts.js'
import { compile, meshOf } from '../bench/shapes.js'
import { vertexNormals } from '../src/cloud/files.js'
import { applyTo, compose, invert, poseFrom, posed, turnOf } from '../src/cloud/register.js'
import { evenly, placeAdded } from '../src/cloud/placeadded.js'
import { readAdded, writeAdded } from '../src/cloud/addedread.js'
import { stlCorners } from '../src/verify.js'

const D = Math.PI / 180
/** A bench pose as 16 numbers (turned about x, y, z in turn, then moved: parts.js). */
function pose({ rotate: [a, b, c], move }) {
  const about = (axis, t) => {
    const [u, w] = [(axis + 1) % 3, (axis + 2) % 3]
    const M = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    M[3 * u + u] = M[3 * w + w] = Math.cos(t * D)
    M[3 * u + w] = -Math.sin(t * D)
    M[3 * w + u] = Math.sin(t * D)
    return poseFrom(M, [0, 0, 0])
  }
  const T = compose(about(2, c), compose(about(1, b), about(0, a)))
  return poseFrom([T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]], move)
}
const cloud = (s) => {
  const n = s.positions.length / 3
  return { P: Float32Array.from(s.positions), N: vertexNormals(s.positions, s.triangles, n), T: Uint32Array.from(s.triangles), n }
}
const moved = (c, T) => {
  const m = posed(c.P, c.n, T, c.N)
  return { ...c, P: m.positions, N: m.normals }
}
const plate = { ...PARTS.plate, cell: 0.5 }
const soupOf = (part) => {
  const m = meshOf(compile(part), plate.bounds[0], plate.bounds[1], 0.8)
  const out = new Float32Array(3 * m.triangles.length)
  m.triangles.forEach((v, k) => out.set([0, 1, 2].map((a) => m.positions[3 * v + a]), 3 * k))
  return out
}
// The first scan in the part's own axes, as a run squares it to them.
const first = evenly(moved(cloud(makeScan(plate)), invert(pose(plate.pose))))
const soup = soupOf(plate.part)
/** How far the plate's box ends from itself (mm), the second scan placed: the bare plate is the same part turned over. */
const boxOff = (T, second) => {
  const P = compose(T, pose(second.pose))
  const at = [-40, 40].flatMap((x) => [-25, 25].flatMap((y) => [0, 6].map((z) => [x, y, z])))
  return Math.max(...at.map((c) => Math.min(...at.map((d) => Math.hypot(...applyTo(P, ...c).map((v, a) => v - d[a]))))))
}
/** How far the second scan ends from where it truly lies: { turn (degrees), move (mm) }. */
const offBy = (T, second) => {
  const P = compose(T, pose(second.pose))
  return { turn: turnOf(P), move: Math.hypot(...applyTo(P, 0, 0, 0)) }
}

const UNDER = { hidden: [{ normal: [0, 0, 1], minDot: 0.9 }], markers: [], pose: { rotate: [-150, 20, 10], move: [10, 20, 300] }, seed: 12 }

test('a plate stood on its edge: placed on the first scan by both faces, and fits the part', () => {
  const second = cloud(makeSecond(plate))
  const r = placeAdded({ first, second: evenly(second), soup })
  assert.equal(r.why, null)
  assert.equal(r.source, 'shape')
  assert.ok(boxOff(r.T, plate.second) < 0.05, `${boxOff(r.T, plate.second)} mm`)

  const at = moved(second, r.T)
  const read = readAdded({ ...at, first, soup, tolerance: 0.1, gate: 1, area: 10000 })
  assert.ok(read.fresh > 0.25, `the underside is new: ${read.fresh}`)
  assert.ok(read.within > 0.95, `and on the part: ${read.within}`)
  assert.deepEqual(read.places, [])

  // Its new surface alone is written, held by points of the first scan the engine leaves out as doubled.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-added-'))
  const w = writeAdded(path.join(dir, 'new.stl'), { ...at, first, gate: 1 })
  assert.ok(w.added > 0.2 * (at.T.length / 3) && w.added < 0.6 * (at.T.length / 3), `${w.added} of ${at.T.length / 3}`)
  assert.equal(w.holds.length, 3)
  const corners = stlCorners(fs.readFileSync(path.join(dir, 'new.stl')))
  let low = 0
  for (let t = 0; t < w.added; t++) if (corners[9 * t + 2] < 0.6) low++
  assert.ok(low > 0.9 * w.added, 'all but the seam is the underside')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a plate turned over shares only its walls: refused, for it could slide through its thickness', () => {
  const r = placeAdded({ first, second: evenly(cloud(makeSecond(plate, UNDER))), soup })
  assert.equal(r.placed, false)
  assert.equal(r.why, 'loose')
  assert.ok(r.loose.some((l) => l.how === 'along' && l.axis === 'Z'), JSON.stringify(r.loose))
})

test('the same, with what calipers read across it: placed as far from the first as they say', () => {
  const second = evenly(cloud(makeSecond(plate, UNDER)))
  const r = placeAdded({ first, second, soup, across: 6 })
  assert.equal(r.why, null)
  assert.equal(r.source, 'shape')
  assert.deepEqual(r.across, { mm: 6, axis: 'Z' })
  assert.deepEqual(r.loose, [])
  assert.ok(boxOff(r.T, UNDER) < 0.05, `${boxOff(r.T, UNDER)} mm`)
  // The thickness is the figure given, whatever the scan's walls would let it be.
  const thick = placeAdded({ first, second, soup, across: 6.3 })
  assert.ok(Math.abs(boxOff(thick.T, UNDER) - 0.3) < 0.05, `${boxOff(thick.T, UNDER)} mm`)
  // Thinner than either scan's walls are high: another part's figure, or a slip of the pen.
  const wrong = placeAdded({ first, second, soup, across: 4 })
  assert.deepEqual([wrong.placed, wrong.why], [false, 'across'])
  assert.ok(wrong.least > 5.5 && wrong.least < 6.3, `${wrong.least}`)
})

test('the same, with four points picked half a millimetre off: placed, and said to lie by them alone through its thickness', () => {
  const second = evenly(cloud(makeSecond(plate, UNDER)))
  const there = pose(UNDER.pose)
  const off = [[0.3, -0.2, 0.3], [-0.3, 0.2, 0.2], [0.2, 0.3, -0.4], [-0.2, -0.3, 0.3]]
  const pairs = [[-40, 25, 3], [40, 25, 3], [40, -25, 3], [-40, -25, 3]].map((p, i) => ({ other: applyTo(there, ...p), mesh: p.map((v, a) => v + off[i][a]) }))
  const r = placeAdded({ first, second, soup, pairs })
  assert.equal(r.source, 'points')
  assert.ok(r.loose.some((l) => l.how === 'along' && l.axis === 'Z'), JSON.stringify(r.loose))
  assert.ok(offBy(r.T, UNDER).move < 0.6, JSON.stringify(offBy(r.T, UNDER)))
  // With the calipers' figure too, that way is held by it.
  const both = placeAdded({ first, second, soup, pairs, across: 6 })
  assert.deepEqual(both.loose, [])
  assert.ok(offBy(both.T, UNDER).move < 0.05 && offBy(both.T, UNDER).turn < 0.1, JSON.stringify(offBy(both.T, UNDER)))
})

test('the same, with corners picked on its two faces, each seen on one scan alone: never laid face on face', () => {
  const second = evenly(cloud(makeSecond(plate, UNDER)))
  const there = pose(UNDER.pose)
  // The under face's corners on the new scan, the top face's above them on the part: a whole thickness off.
  const pairs = [[-40, 25], [40, 25], [40, -25], [-40, -25]].map(([x, y]) => ({ other: applyTo(there, x, y, 0), mesh: [x, y, 6] }))
  const r = placeAdded({ first, second, soup, pairs })
  assert.deepEqual([r.placed, r.why], [false, 'conflict'])
})

test('a patch asked for again on a plate whose two faces are alike: laid the way that shows the patch', () => {
  const patch = { min: [14, -7, 5.9], max: [30, 7, 6.1] }
  const holed = { ...plate, hidden: [{ box: { min: [14, -7, 5], max: [30, 7, 7] } }], markers: [] }
  const has = evenly(moved(cloud(makeScan(holed)), invert(pose(plate.pose))))
  const again = { hidden: [{ normal: [0, 0, -1], minDot: 0.9 }], markers: [], pose: { rotate: [15, 25, 70], move: [5, 9, 200] }, seed: 6 }
  const second = evenly(cloud(makeSecond({ ...plate, markers: [] }, again)))
  const r = placeAdded({ first: has, second, soup, asked: [patch] })
  assert.equal(r.why, null)
  assert.ok(boxOff(r.T, again) < 0.05, `${boxOff(r.T, again)} mm`)
  let shown = 0
  for (let i = 0; i < second.n; i++) if (applyTo(r.T, second.P[3 * i], second.P[3 * i + 1], second.P[3 * i + 2]).every((x, k) => x >= patch.min[k] && x <= patch.max[k])) shown++
  assert.ok(shown > 100, `${shown} points on the patch`)
})

test('the same, with marker dots both scans have: placed by them', () => {
  const spots = [[-40, 5, 3], [40, -5, 2.5], [5, 25, 3.5], [-10, -25, 2]]
  const there = pose(UNDER.pose)
  const r = placeAdded({ first, second: evenly(cloud(makeSecond(plate, UNDER))), soup, dots: { first: spots, second: spots.map((p) => applyTo(there, ...p)) } })
  assert.equal(r.why, null)
  assert.equal(r.source, 'markers')
  assert.ok(r.dots >= 4)
  assert.ok(offBy(r.T, UNDER).turn < 0.1 && offBy(r.T, UNDER).move < 0.05, JSON.stringify(offBy(r.T, UNDER)))
})

test('another part altogether is refused', () => {
  const other = { ...PARTS.bracket, cell: 0.6 }
  const r = placeAdded({ first, second: evenly(cloud(makeScan(other))), soup })
  assert.equal(r.placed, false)
  assert.ok(['little', 'conflict', 'nothing', 'loose'].includes(r.why), r.why)
})

test('where the scan shows otherwise than the part, the place is told, with how far off', () => {
  // The part built half a millimetre too thin from below: what nobody saw was guessed wrong.
  const thin = Float32Array.from(soup)
  for (let i = 2; i < thin.length; i += 3) if (thin[i] < 0.2) thin[i] += 0.5
  const second = cloud(makeSecond(plate))
  const at = moved(second, invert(pose(plate.second.pose)))
  const read = readAdded({ ...at, first, soup: thin, tolerance: 0.1, gate: 1, area: 10000 })
  assert.equal(read.places.length, 1)
  const [p] = read.places
  assert.ok(p.area > 1000, `${p.area}`)
  assert.ok(Math.abs(p.mean - 0.5) < 0.1, `outside the part by half a millimetre: ${p.mean}`)
  assert.ok(Math.abs(p.at[2]) < 0.3)
})
