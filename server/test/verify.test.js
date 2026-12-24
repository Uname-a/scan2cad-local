// SPDX-License-Identifier: AGPL-3.0-only
// The exported STL checked on its own (verify.js): closed or not, edges shared
// by more than two triangles, triangles of no area, the volume, and corners a
// float's jitter apart welded into one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { toRunMatrix } from '../src/scanframe.js'
import { checkStl, readStl } from '../src/verify.js'

/** A binary STL of the triangles (nine numbers each). */
function stl(tris) {
  const buf = Buffer.alloc(84 + tris.length * 50)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((v, k) => buf.writeFloatLE(v, 84 + i * 50 + 12 + k * 4)))
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's2c-verify-')), 'part.stl')
  fs.writeFileSync(f, buf)
  return f
}

/** A 10 × 20 × 30 box, wound outward: twelve triangles. */
function box(sx = 10, sy = 20, sz = 30) {
  const c = (i) => [i & 1 ? sx : 0, i & 2 ? sy : 0, i & 4 ? sz : 0]
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  return quads.flatMap(([a, b, d, e]) => [[...c(a), ...c(b), ...c(d)], [...c(a), ...c(d), ...c(e)]])
}

test('a closed box: manifold, its volume, its bounds', () => {
  const r = checkStl(stl(box()))
  assert.equal(r.triangles, 12)
  assert.equal(r.vertices, 8)
  assert.equal(r.manifold, true)
  assert.equal(r.boundaryEdges, 0)
  assert.ok(Math.abs(r.volume - 6000) < 1e-6)
  assert.deepEqual(r.bounds, { min: [0, 0, 0], max: [10, 20, 30] })
})

test('a face taken off leaves four open edges; a fin makes an edge three triangles share', () => {
  const open = checkStl(stl(box().slice(2)))
  assert.equal(open.manifold, false)
  assert.equal(open.boundaryEdges, 4)
  const fin = checkStl(stl([...box(), [0, 0, 0, 10, 0, 0, 5, -5, 0]]))
  assert.equal(fin.nonManifoldEdges, 1)
  // The fin's other two edges are open.
  assert.equal(fin.boundaryEdges, 2)
})

test('a triangle with two corners in one place has no area and is counted, not used', () => {
  const r = checkStl(stl([...box(), [1, 1, 1, 1, 1, 1, 2, 2, 2]]))
  assert.equal(r.degenerate, 1)
  assert.equal(r.manifold, true)
})

test('corners a float32 jitter apart weld into one vertex; a micrometre apart they stay two', () => {
  const tris = box()
  tris[0][0] += 1e-5
  assert.equal(checkStl(stl(tris)).vertices, 8)
  const apart = box()
  apart[0][0] += 0.002
  assert.equal(checkStl(stl(apart)).manifold, false)
})

test('readStl: an ASCII file as written, and a binary one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-verify-'))
  const f = path.join(dir, 'a.stl')
  fs.writeFileSync(f, 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0.1 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a\n')
  assert.deepEqual(readStl(fs.readFileSync(f)), [[0.1, 0, 0, 1, 0, 0, 0, 1, 0]])
  assert.equal(readStl(fs.readFileSync(stl(box()))).length, 12)
})

test('a file in the scanner’s axes: its sides in the run’s too, for the page', () => {
  const file = stl(box())
  assert.equal('runSize' in checkStl(file), false)
  const { min, max } = checkStl(file).bounds
  // A quarter turn about Z and a shift: X and Y change places.
  const turned = checkStl(file, toRunMatrix({ rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [5, -3, 8] }))
  const sides = max.map((v, i) => v - min[i])
  assert.deepEqual(turned.runSize.map((v) => +v.toFixed(6)), [sides[1], sides[0], sides[2]])
  assert.deepEqual(turned.bounds, { min, max })
  // An eighth of a turn: the box round the turned part, not the box turned.
  const c = Math.SQRT1_2
  const across = checkStl(file, toRunMatrix({ rotation: [c, -c, 0, c, c, 0, 0, 0, 1], translation: [0, 0, 0] })).runSize
  assert.ok(Math.abs(across[0] - c * (sides[0] + sides[1])) < 1e-6)
})
