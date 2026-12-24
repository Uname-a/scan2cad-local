// SPDX-License-Identifier: AGPL-3.0-only
// The mesh's triangles selected and taken off (STUDIO.md W11): what a shape takes of a mesh, seen only or through; the
// step that keeps the shape and finds the triangles again on a mesh made otherwise; the holes it leaves told from the
// openings there were; the plane's cut as it stands.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MESH_OPS, checkMeshStep, rimNumbers } from '../src/cloud/meshops.js'
import { checkSelection } from '../src/cloud/select.js'
import { evenFlat, evenFlatStl } from '../src/cloud/capflat.js'
import { newRims, stlPositions, takeTriangles, takeTrianglesApart } from '../src/cloud/triangles.js'
import { boxOf } from '../public/clean/meshfind.js'
import { distance2, nearestTriangle, pickAgain, pickMesh, pickTriangles } from '../public/clean/meshpick.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-triangles-'))

/** A sheet of n × n squares, 20 mm across, at a height z, facing up (or down); two triangles a square. */
function sheet(n, z, up = true) {
  const out = []
  const s = 20 / n
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [x, y] = [-10 + i * s, -10 + j * s]
      const [a, b, c, d] = [[x, y, z], [x + s, y, z], [x + s, y + s, z], [x, y + s, z]]
      for (const t of up ? [[a, b, c], [a, c, d]] : [[a, c, b], [a, d, c]]) out.push(...t.flat())
    }
  return out
}
const meshOf = (...parts) => pickMesh(Float32Array.from(parts.flat()))
const count = (mask) => mask.reduce((a, v) => a + v, 0)
/** A camera looking down from +z: −1 … 1 on screen is −50 … 50 mm. */
const down = [1 / 50, 0, 0, 0, 0, 1 / 50, 0, 0, 0, 0, -1 / 100, 0, 0, 0, 0, 1]
/** The same from 100 mm up, in perspective. */
const eye = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1.02, -1, 0, 0, 100 * 1.02 - 2, 100]
const rect = (h, more) => ({ kind: 'screen', shape: 'rect', points: [[-h, -h], [h, h]], matrix: down, through: true, ...more })

function writeStl(file, P) {
  const n = P.length / 9
  const buf = Buffer.alloc(84 + 50 * n)
  buf.writeUInt32LE(n, 80)
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) buf.writeFloatLE(P[9 * t + k], 96 + 50 * t + 4 * k)
  fs.writeFileSync(file, buf)
}

test('a shape takes the triangles whose middle is in it: front and back, or only what is seen', () => {
  const m = meshOf(sheet(20, 10), sheet(20, 0), sheet(20, -10, false))
  const layers = (mask) => [0, 800, 1600].map((o) => count(mask.subarray(o, o + 800)))
  // 10 × 10 mm in the middle: a hundred squares of 1 mm.
  assert.deepEqual(layers(pickTriangles(m, rect(0.1))), [200, 200, 200])
  assert.deepEqual(layers(pickTriangles(m, rect(0.1, { through: false, viewport: [800, 800] }))), [200, 0, 0], 'the nearest hides the rest')
  const seen = pickTriangles(m, { ...rect(0.1), matrix: eye, through: false, viewport: [800, 800] })
  assert.ok(count(seen) > 0 && layers(seen)[1] === 0 && layers(seen)[2] === 0, 'in perspective too')
  // What the plane hides is neither taken nor in the way.
  const plane = { point: [0, 0, 5], normal: [0, 0, -1] }
  assert.deepEqual(layers(pickTriangles(m, rect(0.1, { through: false, viewport: [800, 800], shown: { plane } }))), [0, 200, 0])
  assert.deepEqual(layers(pickTriangles(m, { kind: 'all', shown: { plane } })), [0, 800, 800])
  assert.deepEqual(layers(pickTriangles(m, rect(0.1, { invert: true, shown: { plane } }))), [0, 600, 600])
})

test('a thin wall’s far side is not seen, the back of an open mesh looked into is', () => {
  const thin = meshOf(sheet(20, 0), sheet(20, -0.05, false))
  const seen = { through: false, viewport: [800, 800] }
  const wall = pickTriangles(thin, rect(0.1, seen))
  assert.deepEqual([count(wall.subarray(0, 800)), count(wall.subarray(800))], [200, 0])
  assert.equal(count(pickTriangles(meshOf(sheet(20, 0, false)), rect(0.1, seen))), 200)
})

test('piece, brush, grow and shrink, and shapes added and taken away', () => {
  const m = meshOf(sheet(20, 0), sheet(20, 10))
  const piece = pickTriangles(m, { kind: 'piece', point: [3.2, 1.1, 10.4] })
  assert.deepEqual([count(piece.subarray(0, 800)), count(piece.subarray(800))], [0, 800])
  assert.equal(count(pickTriangles(m, { kind: 'piece', point: [3, 1, 40] })), 0, 'a click off the mesh takes nothing')
  // A brush smaller than the triangles takes the one it paints on.
  assert.equal(count(pickTriangles(meshOf(sheet(1, 0)), { kind: 'sphere', centre: [5, -8, 0], radius: 0.5 })), 1)
  const a = rect(0.1, { shown: { plane: { point: [0, 0, 5], normal: [0, 0, -1] } } })
  // A square of 10 × 10 mm with a ring of neighbours is 12 × 12, but for the two corners its diagonals do not reach.
  const grown = pickTriangles(m, { kind: 'grow', of: a, rings: 1 })
  assert.equal(count(grown), 286)
  assert.ok(count(pickTriangles(m, { kind: 'shrink', of: a, rings: 1 })) < 200)
  const both = { kind: 'many', op: 'or', parts: [a, piece && { kind: 'piece', point: [0, 0, 10] }] }
  assert.equal(count(pickTriangles(m, both)), 1000)
  const less = { kind: 'many', op: 'and', parts: [both, { kind: 'many', op: 'or', parts: [rect(0.1)], invert: true }] }
  const mask = pickTriangles(m, less)
  assert.equal(count(mask), 600)
  // Counted from the one before, it is the same.
  assert.deepEqual(pickAgain(m, less, { sel: both, mask: pickTriangles(m, both) }), mask)
  const longer = { ...both, parts: [...both.parts, rect(0.2)] }
  assert.deepEqual(pickAgain(m, longer, { sel: both, mask: pickTriangles(m, both) }), pickTriangles(m, longer))
  assert.deepEqual(boxOf(m, piece).size.size, [20, 20, 0])
})

test('a place’s distance from a triangle: inside it, off a side, off a corner', () => {
  const P = [0, 0, 0, 10, 0, 0, 0, 10, 0]
  assert.equal(distance2(P, 0, 2, 2, 3), 9)
  assert.equal(distance2(P, 0, 5, -2, 0), 4)
  assert.equal(distance2(P, 0, -3, -4, 0), 25)
  assert.ok(Math.abs(distance2(P, 0, 10, 10, 0) - 50) < 1e-9)
  assert.equal(nearestTriangle(meshOf(P), [0, 0, 9]), -1)
})

test('a step keeps the shape, and takes the same place off a mesh made otherwise', async () => {
  const params = checkMeshStep('delete', { selection: rect(0.1, { shown: { scans: [0], plane: { point: [0, 0, -5], normal: [0, 0, 2] } } }), fill: true })
  assert.deepEqual(params.selection.shown, { plane: { point: [0, 0, -5], normal: [0, 0, 1] } }, 'a mesh is of no scan')
  assert.deepEqual(checkMeshStep('delete', JSON.parse(JSON.stringify(params))), params)
  const area = {}
  for (const n of [20, 40, 80]) {
    const [from, to] = ['in', 'out'].map((w) => path.join(tmp, `${w}${n}.stl`))
    writeStl(from, sheet(n, 0))
    const did = n === 40 ? await takeTrianglesApart({ from, to, selection: params.selection, rims: true }) : takeTriangles({ from, to, selection: params.selection, rims: true })
    assert.equal(did.removed, (2 * n * n) / 4)
    assert.equal(did.left, did.before - did.removed)
    assert.equal(did.rims.length, 1)
    assert.ok(did.rims[0].whole && Math.abs(did.rims[0].perimeter - 40) < 1e-6)
    const P = stlPositions(fs.readFileSync(to))
    area[n] = (P.length / 9) * (200 / (n * n))
    for (let t = 0; t < P.length; t += 9) assert.ok(Math.abs((P[t] + P[t + 3] + P[t + 6]) / 3) > 5 || Math.abs((P[t + 1] + P[t + 4] + P[t + 7]) / 3) > 5)
  }
  assert.deepEqual(area, { 20: 300, 40: 300, 80: 300 })
  const from = path.join(tmp, 'in20.stl')
  assert.equal(takeTriangles({ from, to: path.join(tmp, 'k.stl'), selection: params.selection, keep: true }).left, 200)
  assert.throws(() => takeTriangles({ from, to: path.join(tmp, 'x.stl'), selection: { kind: 'all' } }), /all of the mesh/)
  await assert.rejects(takeTrianglesApart({ from, to: path.join(tmp, 'x.stl'), selection: rect(0.0001), keep: true }), /nothing of the mesh/)
  assert.ok(!fs.existsSync(path.join(tmp, 'x.stl')))
})

test('the hole a delete makes is told from an opening it makes larger', () => {
  const m = meshOf(sheet(20, 0))
  const rims = (sel) => newRims(m, pickTriangles(m, sel))
  const box = (x0, x1) => ({ kind: 'box', min: [x0, -2, -1], max: [x1, 2, 1] })
  assert.deepEqual(rims(box(-2, 2)).map((r) => [r.whole, r.edges, Math.round(r.perimeter)]), [[true, 16, 16]])
  assert.deepEqual(rims(box(6, 20)).map((r) => r.whole), [false], 'cut in from the sheet’s edge')
  // A band right across leaves two sheets, each with an edge of its own that was there in part.
  assert.deepEqual(rims({ kind: 'box', min: [-2, -20, -1], max: [2, 20, 1] }).map((r) => r.whole), [false, false])
  // The engine's numbers of them: by the length round, then the nearest.
  const list = [{ number: 1, perimeter: 16.01, centre: [9, 0, 0] }, { number: 2, perimeter: 16, centre: [0, 0.1, 0] }, { number: 3, perimeter: 80, centre: [0, 0, 0] }]
  assert.deepEqual(rimNumbers([{ perimeter: 16, centre: [0, 0, 0] }], list), [2])
  assert.deepEqual(rimNumbers([{ perimeter: 30, centre: [0, 0, 0] }], list), [])
})

test('a hole that pinches to a corner is two rims, as the engine counts them', () => {
  const m = meshOf(sheet(10, 0))
  // Two squares that touch at a corner: 4 sides of 2 mm each.
  const gone = new Uint8Array(m.count)
  for (const [i, j] of [[4, 4], [5, 5]]) gone.fill(1, 2 * (10 * i + j), 2 * (10 * i + j) + 2)
  const rims = newRims(m, gone)
  assert.deepEqual(rims.map((r) => [r.edges, Math.round(r.perimeter), r.whole]), [[4, 8, true], [4, 8, true]])
  assert.deepEqual(rims.map((r) => r.centre.map((v) => Math.round(v) || 0)).sort((a, b) => a[0] - b[0]), [[-1, -1, 0], [1, 1, 0]])
})

test('what the steps ask of the engine: the new holes filled alone, any plane cut at', async () => {
  const calls = []
  const call = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'mesh_fill_holes_preview') return { json: { list: [{ number: 4, perimeter: 16, centre: [0, 0, 0] }, { number: 5, perimeter: 80, centre: [0, 0, 0] }] } }
    return { json: { element: { id: 7 } } }
  }
  const took = []
  const take = async (selection, how) => {
    took.push(how)
    return { removed: 32, rims: [{ whole: true, perimeter: 16, centre: [0, 0, 0] }, { whole: false, perimeter: 80, centre: [0, 0, 0] }] }
  }
  const sel = { kind: 'all' }
  assert.deepEqual(await MESH_OPS.delete.apply({ call, take }, checkMeshStep('delete', { selection: sel })), { removed: 32 })
  assert.deepEqual(calls, [], 'left open: nothing asked')
  assert.deepEqual(await MESH_OPS.delete.apply({ call, take }, checkMeshStep('delete', { selection: sel, fill: true })), { removed: 32, filled: 1, leftOpen: 1 })
  assert.deepEqual(calls.at(-1), ['mesh_fill_holes', { patch: 'tangent', holes: [4] }])
  assert.deepEqual(await MESH_OPS.keep.apply({ call, take }, checkMeshStep('keep', { selection: sel })), { removed: 32 })
  assert.deepEqual(took, [{ rims: false }, { rims: true }, { keep: true }])
  calls.length = 0
  await MESH_OPS.cut.apply({ call }, checkMeshStep('cut', { point: [1, 2, 3], normal: [0, -4, 0], cap: false }))
  assert.deepEqual(calls, [['mesh_cut', { plane: 'XZ', offset: 2, keep: 'minus', cap: false }]])
  await MESH_OPS.cut.apply({ call }, checkMeshStep('cut', { point: [1, 2, 3], normal: [3, 0, 4] }))
  assert.deepEqual(calls.slice(1), [
    ['element_construct', { kind: 'plane', method: 'plane-coords', params: { nx: 0.6, ny: 0, nz: 0.8, px: 1, py: 2, pz: 3 }, name: 'Cut' }],
    ['mesh_cut', { plane: 7, offset: 0, keep: 'plus', cap: true }],
  ])
  // W69: a cut that is closed has its flat face drawn over, where the cut is; one left open has none.
  const flat = []
  const ctx = { call, flatten: async (plane) => flat.push([plane.point, plane.normal]) }
  await MESH_OPS.cut.apply(ctx, checkMeshStep('cut', { point: [1, 2, 3], normal: [0, 0, 1] }))
  await MESH_OPS.cut.apply(ctx, checkMeshStep('cut', { plane: 'XZ', offset: 2 }))
  await MESH_OPS.cut.apply(ctx, checkMeshStep('cut', { plane: 'XZ', offset: 2, cap: false }))
  assert.deepEqual(flat, [[[1, 2, 3], [0, 0, 1]], [[0, 2, 0], [0, 1, 0]]])
  assert.throws(() => checkMeshStep('cut', { point: [0, 0], normal: [0, 0, 1] }), /Point/)
  assert.throws(() => checkMeshStep('delete', {}), /selection is needed/)
  for (const kind of ['scan', 'item', 'connected']) assert.throws(() => checkSelection({ kind, scan: 0, point: [0, 0, 0] }, 0, 'triangles'), /triangles/)
  assert.deepEqual(checkSelection({ kind: 'grow', of: sel, rings: 2 }, 0, 'triangles'), { kind: 'grow', of: { kind: 'all', invert: false }, rings: 2, invert: false })
  assert.throws(() => checkSelection({ kind: 'grow', of: sel, rings: 2 }), /Grow or shrink by over 0/)
})

test('the flat face a cut is closed with: no triangle without area left, its rim, area and facing kept (W69)', () => {
  // A square of 10 mm, four corners in a line along each side, closed as a fan from one corner: the triangles along the
  // two sides that meet there have no area. Beside it a wall down from one side, and a flat sheet off the plane.
  const ring = []
  for (const [x, y, dx, dy] of [[0, 0, 1, 0], [10, 0, 0, 1], [10, 10, -1, 0], [0, 10, 0, -1]]) for (let k = 0; k < 4; k++) ring.push([x + 2.5 * k * dx, y + 2.5 * k * dy, 5])
  const fan = []
  for (let k = 1; k + 1 < ring.length; k++) fan.push(...ring[0], ...ring[k], ...ring[k + 1])
  const wall = []
  for (let k = 0; k < 4; k++) wall.push(...ring[k + 1], ...ring[k], ...[ring[k][0], 0, 0])
  const P = Float32Array.from([...fan, ...wall, ...sheet(2, -3)])
  const before = P.slice()
  const area = (Q, t) => {
    const [ax, ay, , bx, by, , cx, cy] = Q.subarray(9 * t, 9 * t + 9)
    return ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2
  }
  const n = fan.length / 9
  const all = (Q) => Array.from({ length: n }, (_, t) => area(Q, t))
  assert.equal(all(P).filter((a) => a === 0).length, 6)
  const file = path.join(tmp, 'cap.stl')
  writeStl(file, P)
  const changed = evenFlat(P, { point: [3, 3, 5], normal: [0, 0, -2] })
  assert.ok(changed.length && changed.every((t) => t < n), 'only the face')
  assert.ok(all(P).every((a) => a > 0.1), 'none without area, none turned over: ' + all(P))
  assert.ok(Math.abs(all(P).reduce((a, v) => a + v, 0) - 100) < 1e-4)
  assert.deepEqual(P.slice(9 * n), before.slice(9 * n))
  // The same open edges as before: closed to the same rim.
  const rim = (Q) => {
    const edges = new Map()
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
      const [a, b] = [k, (k + 1) % 3].map((i) => Q.slice(9 * t + 3 * i, 9 * t + 3 * i + 3).join())
      const e = [a, b].sort().join('|')
      edges.set(e, (edges.get(e) ?? 0) + 1)
    }
    return [...edges].filter(([, c]) => c === 1).map(([e]) => e).sort()
  }
  assert.equal(rim(before).length, 16)
  assert.deepEqual(rim(P), rim(before))
  // On a file: written where some changed, and nothing on a plane where the mesh has none.
  const to = path.join(tmp, 'cap-even.stl')
  assert.equal(evenFlatStl(file, to, { point: [0, 0, 5], normal: [0, 0, 1] }).changed, changed.length)
  assert.deepEqual(stlPositions(fs.readFileSync(to)), P)
  fs.rmSync(to)
  assert.equal(evenFlatStl(file, to, { point: [0, 0, 2], normal: [0, 0, 1] }).changed, 0)
  assert.equal(fs.existsSync(to), false)
})
