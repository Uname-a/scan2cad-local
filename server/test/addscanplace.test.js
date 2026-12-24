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
