// SPDX-License-Identifier: AGPL-3.0-only
// A CAD part or another scan as Studio's reference, and the scan laid on it (PARITY.md X9, src/studioref.js): by best
// fit, by pairs of places, by three faces as datums; what is refused; and what of it is kept with the part.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after as then, back, placed } from '../public/studio/rigid.js'
import { readFaces } from '../src/measured.js'
import { packFaces } from '../src/stepfaces.js'
import { dropReference, keepReference, layOnReference, poseGiven, readReference, referenceIn, REFERENCE_FILE, standsWith, stoodAt, toldOf } from '../src/studioref.js'
import { removeMade, tempDir } from './revoproject.js'

after(removeMade)
const dir = tempDir('s2c-reference-')

/** A bracket no way round is like another: an L pulled 20 mm, one arm longer, with a step on it. Its flat faces as rings of corners. */
const L = [[0, 0], [60, 0], [60, 8], [34, 8], [34, 14], [22, 14], [22, 8], [10, 8], [10, 40], [0, 40]]
const H = 20
/** The ends' triangles: the outline cut into boxes. */
const BOXES = [[0, 0, 60, 8], [22, 8, 34, 14], [0, 8, 10, 40]]
const quad = (a, b, c, d) => [a, b, c, a, c, d]
const faces = [
  { kind: 'plane', corners: BOXES.flatMap(([x, y, X, Y]) => quad([x, y, H], [X, y, H], [X, Y, H], [x, Y, H])), n: [0, 0, 1] },
  { kind: 'plane', corners: BOXES.flatMap(([x, y, X, Y]) => quad([x, y, 0], [x, Y, 0], [X, Y, 0], [X, y, 0])), n: [0, 0, -1] },
  ...L.map(([x, y], i) => {
    const [X, Y] = L[(i + 1) % L.length]
    const l = Math.hypot(X - x, Y - y)
    return { kind: 'plane', corners: quad([x, y, 0], [X, Y, 0], [X, Y, H], [x, y, H]), n: [(Y - y) / l, -(X - x) / l, 0] }
  }),
]
function writeReference(file) {
  const corners = faces.flatMap((f) => f.corners)
  let at = 0
  const list = faces.map((f) => {
    const n = f.corners.length / 3
    const area = Array.from({ length: n }, (_, k) => {
      const [a, b, c] = f.corners.slice(3 * k, 3 * k + 3)
      const [u, v] = [b, c].map((p) => p.map((x, i) => x - a[i]))
      return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    }).reduce((s, x) => s + x, 0)
    const out = { kind: f.kind, area, at: f.corners[0], way: f.n, meets: [], tris: [at, n] }
    at += n
    return out
  })
  fs.writeFileSync(file, packFaces({ faces: list, positions: Float32Array.from(corners.flat()), normals: Float32Array.from(faces.flatMap((f) => f.corners.flatMap(() => f.n))), indices: Uint32Array.from(corners, (_, i) => i), edges: new Float32Array(0) }))
  return file
}
function writeStl(file, triangles) {
  const b = Buffer.alloc(84 + 50 * triangles.length)
  b.writeUInt32LE(triangles.length, 80)
  triangles.forEach((t, i) => t.flat().forEach((v, k) => b.writeFloatLE(v, 96 + 50 * i + 4 * k)))
  fs.writeFileSync(file, b)
  return file
}
const trianglesOf = (move) => faces.flatMap((f) => Array.from({ length: f.corners.length / 3 }, (_, k) => f.corners.slice(3 * k, 3 * k + 3).map((p) => placed(move, p))))
const turn = (a, b, t) => {
  const [c, s, C, S] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
  return { r: [c * C, -s, c * S, s * C, c, s * S, -S, 0, C], t }
}
const file = writeReference(path.join(dir, 'ref.bin'))
const lies = turn(0.7, -0.4, [120, -35, 18])
const scan = { stl: writeStl(path.join(dir, 'scan.stl'), trianglesOf(lies)), move: null }
/** The most a corner of the bracket ends off its place. */
const off = (move, reference = null) => Math.max(...L.flatMap((p) => [0, H].map((z) => {
  const [a, b] = [placed(then(move, lies), [...p, z]), placed(reference, [...p, z])]
  return Math.hypot(...a.map((v, i) => v - b[i]))
})))

test('the scan laid by best fit, with nothing said of where it lies', () => {
  const got = layOnReference({ file, scan, how: 'best' })
  assert.ok(off(got.move) < 0.01, String(off(got.move)))
  assert.deepEqual([got.near, got.within], [100, 100])
})

test('by three pairs clicked a little off, then closely; by the pairs alone they are left apart', () => {
  const pairs = [[[60, 0, 0], [0.3, 0.2, -0.2]], [[0, 40, 20], [-0.2, 0.3, 0.1]], [[34, 14, 20], [0.1, -0.3, 0.2]]].map(([p, o]) => ({ scan: placed(lies, p), reference: p.map((v, i) => v + o[i]) }))
  const got = layOnReference({ file, scan, how: 'points', pairs })
  assert.ok(off(got.move) < 0.01, String(off(got.move)))
  assert.ok(got.pairs.every((v) => v > 0.2 && v < 0.6), String(got.pairs))
  const alone = layOnReference({ file, scan, how: 'points', pairs, close: false })
  assert.ok(off(alone.move) > 0.05 && alone.rms > got.rms)
  assert.throws(() => layOnReference({ file, scan, how: 'points', pairs: [0, 1, 2].map((i) => ({ scan: [i, 0, 0], reference: [i, 0, 0] })) }), /line/)
})

test('by three faces: a scan worn on another side is set by the three alone', () => {
  // The step's far side, 0.4 mm short: the best fit is pulled, the datums are not.
  const worn = trianglesOf(null).map((t) => t.map(([x, y, z]) => placed(lies, [x === 34 && y === 14 ? 33.6 : x === 60 ? 60.4 : x, y, z])))
  const s = { stl: writeStl(path.join(dir, 'worn.stl'), worn), move: null }
  const which = [1, 2, faces.length - 1]
  const got = layOnReference({ file, scan: s, how: 'datums', faces: which })
  assert.ok(off(got.move) < 0.01, String(off(got.move)))
  assert.throws(() => layOnReference({ file, scan: s, how: 'datums', faces: [1, 0, 2] }), { code: 'bad' })
  assert.throws(() => layOnReference({ file, scan: s, how: 'datums', faces: [1, 2] }), { code: 'bad' })
})

test('a reference moved from where its file has it: the scan goes there', () => {
  const pose = turn(-0.3, 0.2, [5, 6, 7])
  const p = [[60, 0, 0], [0, 40, 20], [34, 14, 20]]
  const got = layOnReference({ file, scan, pose, how: 'points', pairs: p.map((x) => ({ scan: placed(lies, x), reference: placed(pose, x) })) })
  assert.ok(off(got.move, pose) < 0.01, String(off(got.move, pose)))
})

test('another scan as the reference; a file with no triangles is none', async () => {
  const out = path.join(dir, 'mesh.bin')
  const got = await readReference({ from: writeStl(path.join(dir, 'other.stl'), trianglesOf(null)), file: out })
  assert.deepEqual([got.faces, got.flat, got.size], [1, false, [60, 40, 20]])
  assert.equal(readFaces(out).indices.length / 3, got.triangles)
  const moved = layOnReference({ file: out, scan, how: 'best' })
  assert.ok(off(moved.move) < 0.01)
  const points = path.join(dir, 'points.ply')
  fs.writeFileSync(points, 'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 1 1\n')
  await assert.rejects(readReference({ from: points, file: out }), { code: 'bad' })
})

test('one the scan was laid on goes along when that is aligned again, and back; one that was not stays', () => {
  const turn = (deg, t) => { const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]; return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t } }
  const near = (m, w) => assert.ok([...(m ?? { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }).r, ...(m?.t ?? [0, 0, 0])].every((v, i) => Math.abs(v - [...w.r, ...w.t][i]) < 1e-9), JSON.stringify([m, w]))
  const [A, B, C] = [null, turn(90, [10, 0, 0]), turn(30, [0, 5, 2])]
  const file = turn(0, [0, 0, 0])
  const at = (steps) => ({ steps })
  const step = (steps) => ({ steps, anew: true })
  let n = { name: 'x', pose: null, seq: 1 }
  // Not laid on: wherever the scan goes, as its file has it.
  n = standsWith(standsWith(n, A, at(0)), B, step(1))
  assert.deepEqual([n.pose, n.laid], [null, false])
  // The scan laid on it at B; aligned again to C it goes along by the same move; undone to B, and to A before it was laid on.
  n = stoodAt(n, B, null, true, at(1))
  n = standsWith(n, C, step(2))
  near(n.pose, then(C, back(B)))
  assert.equal(n.laid, true)
  n = standsWith(n, B, at(1))
  near(n.pose, file)
  assert.equal(standsWith(n, A, at(0)).laid, false)
  n = standsWith(n, structuredClone(C), at(2))
  near(n.pose, then(C, back(B)))
  assert.equal(n.places.length, 3)
  // Aligned again to where it lay before it was laid on: along; undone three times, as it stood then; done again, along.
  n = standsWith(n, A, step(3))
  near(n.pose, back(B))
  assert.equal(standsWith(n, A, at(5)).laid, true)
  n = standsWith(standsWith(standsWith(n, C, at(2)), B, at(1)), A, at(0))
  assert.deepEqual([n.pose, n.laid], [null, false])
  near(standsWith(n, A, at(3)).pose, back(B))
  // Aligned otherwise from there: what was undone is gone.
  assert.deepEqual(standsWith(n, C, step(1)).places.map((p) => [p.steps, p.laid]), [[0, false], [1, false]])
  // Kept and opened again, the steps count from none: aligned, and undone.
  n = standsWith(n, A, at(3))
  const later = (how) => ({ ...how, since: 'later' })
  const opened = standsWith(standsWith(n, A, later(at(0))), C, later(step(1)))
  near(opened.pose, then(C, back(B)))
  assert.equal(opened.places.length, 2)
  near(standsWith(opened, A, later(at(0))).pose, back(B))
  // Thrown away instead, the scan lies again where it was kept: at B, the reference as then.
  near(standsWith(n, B, later(at(0))).pose, file)
  // Moved itself to the scan: laid on. Back where its file has it: not.
  n = stoodAt(n, C, B)
  assert.equal(n.laid, true)
  assert.equal(stoodAt(n, C, null).laid, false)
  assert.deepEqual(Object.keys(toldOf(n)).sort(), ['laid', 'name', 'pose', 'seq'])
  for (let i = 0; i < 300; i++) n = stoodAt(n, turn(i, [i, 0, 0]), B, true, step(i + 4))
  assert.equal(n.places.length, 200)
  near(standsWith(n, turn(299, [299, 0, 0]), at(303)).pose, B)
  // One kept before this was known: laid on where it had been moved.
  assert.equal(standsWith({ name: 'x', pose: B, seq: 1 }, A).laid, true)
})

test('kept with the part, moved, and taken away', () => {
  assert.equal(referenceIn(dir), null)
  fs.copyFileSync(file, path.join(dir, REFERENCE_FILE))
  keepReference(dir, { name: 'bracket.step', pose: poseGiven(lies), seq: 1 })
  assert.deepEqual(referenceIn(dir).pose, lies)
  for (const wrong of [{}, { r: [1, 0, 0, 0, 1, 0, 0, 0, -1], t: [0, 0, 0] }, { r: [2, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }, { r: lies.r, t: [0, 0, 'x'] }]) assert.throws(() => poseGiven(wrong), { code: 'bad' })
  dropReference(dir)
  assert.equal(referenceIn(dir), null)
})
