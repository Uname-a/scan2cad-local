// SPDX-License-Identifier: AGPL-3.0-only
// A CAD part or another scan as Studio's reference, and the scan laid on it (PARITY.md X9, src/studioref.js): which way
// round, by pairs of places alone, by three faces as datums; how it lies then, and its mirror image; what is refused.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after as then, placed } from '../public/studio/rigid.js'
import { readFaces } from '../src/measured.js'
import { packFaces } from '../src/stepfaces.js'
import { layOnReference, lieOnReference, readReference } from '../src/studioref.js'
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

test('which way round the scan lies, with nothing said: near enough to be fitted closely', () => {
  const got = layOnReference({ file, scan, how: 'rough' })
  assert.ok(off(got.move) < 1, String(off(got.move)))
  const small = writeStl(path.join(dir, 'small.stl'), trianglesOf(null).map((t) => t.map((p) => p.map((v) => v / 25.4))))
  assert.equal(layOnReference({ file, scan: { stl: small, move: null }, how: 'rough' }), null, 'a scan in inches is not found')
})

test('by three pairs alone', () => {
  const pairs = [[60, 0, 0], [0, 40, 20], [34, 14, 20]].map((p) => ({ scan: placed(lies, p), reference: p }))
  assert.ok(off(layOnReference({ file, scan, how: 'points', pairs }).move) < 1e-6)
  assert.throws(() => layOnReference({ file, scan, how: 'points', pairs: [0, 1, 2].map((i) => ({ scan: [i, 0, 0], reference: [i, 0, 0] })) }), /line/)
})

test('how the scan lies on it, and whether its mirror image would lie closer', () => {
  const home = { stl: scan.stl, move: layOnReference({ file, scan, how: 'points', pairs: [[60, 0, 0], [0, 40, 20], [34, 14, 20]].map((p) => ({ scan: placed(lies, p), reference: p })) }).move }
  const got = lieOnReference({ file, scan: home, tol: 0.1, mirror: true })
  assert.deepEqual([got.near, got.within, got.mirrored, got.either], [100, 100, undefined, undefined])
  // The part of the other hand, lying as near as it goes with its arms swapped for one another's place.
  const other = writeStl(path.join(dir, 'other-hand.stl'), trianglesOf(null).map((t) => t.map(([x, y, z]) => [x, y, x > 21 && y > 7 ? z * 0.8 : z]).map(([x, y, z]) => [x, y, H - z])).map(([a, b, c]) => [a, c, b]))
  const lopsided = writeStl(path.join(dir, 'lopsided.stl'), trianglesOf(null).map((t) => t.map(([x, y, z]) => [x, y, x > 21 && y > 7 ? z * 0.8 : z])))
  return readReference({ from: lopsided, file: path.join(dir, 'lopsided.bin') }).then(() => {
    const seen = lieOnReference({ file: path.join(dir, 'lopsided.bin'), scan: { stl: other, move: null }, tol: 0.1, mirror: true })
    assert.ok(seen.within < 97 && seen.mirrored > 99, JSON.stringify(seen))
    assert.equal(lieOnReference({ file: path.join(dir, 'lopsided.bin'), scan: { stl: lopsided, move: null }, tol: 0.1, mirror: true }).mirrored, undefined)
  })
})

test('a hand told by little of the part, and one the scan cannot tell', async () => {
  // A block with a rib over a corner of its top, which alone says which hand it is; far: one over the other corner too, heights in mm.
  const block = (h, far = 0, side = 1) => {
    const box = (lo, hi) => [0, 1, 2].flatMap((a) => [0, 1].flatMap((s) => {
      const at = (u, v) => { const p = [0, 0, 0]; p[a] = (s ? hi : lo)[a]; p[(a + 1) % 3] = (u ? hi : lo)[(a + 1) % 3]; p[(a + 2) % 3] = (v ? hi : lo)[(a + 2) % 3]; return p }
      const q = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
      return s ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[2], q[1]], [q[0], q[3], q[2]]]
    }))
    const tris = [...box([0, 0, 0], [60, 30, 20]), ...box([60, 0, 0], [80, 30, 8]), ...box([5, 3, 20], [25, 9, 20 + h]), ...(far ? box([5, 21, 20], [25, 27, 20 + far]) : [])]
    return side > 0 ? tris : tris.map((t) => t.map(([x, y, z]) => [x, 30 - y, z])).map(([a, b, c]) => [a, c, b])
  }
  const seen = async (h, ...scanned) => {
    await readReference({ from: writeStl(path.join(dir, 'hand-ref.stl'), block(h)), file: path.join(dir, 'hand.bin') })
    return lieOnReference({ file: path.join(dir, 'hand.bin'), scan: { stl: writeStl(path.join(dir, 'hand-scan.stl'), block(...scanned)), move: null }, tol: 0.1, mirror: true })
  }
  const other = await seen(1, 1, 0, -1)
  assert.ok(other.within > 94 && other.mirrored > 99, JSON.stringify(other))
  const right = await seen(1, 1)
  assert.deepEqual([right.mirrored, right.either], [undefined, undefined])
  // A rib 0.24 mm high, and a scan that has something of it on either side.
  const unsure = await seen(0.24, 0.18, 0.15)
  assert.deepEqual([unsure.mirrored, unsure.either], [undefined, true], JSON.stringify(unsure))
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

test('another scan as the reference, in a unit of its own; a file with no triangles is none', async () => {
  const out = path.join(dir, 'mesh.bin')
  const from = writeStl(path.join(dir, 'other.stl'), trianglesOf(null))
  const got = await readReference({ from, file: out })
  assert.deepEqual([got.faces, got.flat, got.size], [1, false, [60, 40, 20]])
  assert.equal(readFaces(out).indices.length / 3, got.triangles)
  assert.ok(off(layOnReference({ file: out, scan, how: 'rough' }).move) < 1)
  assert.deepEqual((await readReference({ from, file: out, scale: 25.4 })).size, [1524, 1016, 508])
  const points = path.join(dir, 'points.ply')
  fs.writeFileSync(points, 'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 1 1\n')
  await assert.rejects(readReference({ from: points, file: out }), { code: 'bad' })
})
