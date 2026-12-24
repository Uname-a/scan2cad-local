// SPDX-License-Identifier: AGPL-3.0-only
// The slice at the cutting plane, laid flat (CLEANUP.md K87): two layers a set
// way apart are seen that way apart, each point with its scan, and the mesh is
// a line where it is cut.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sliceOf } from '../src/cloud/slice.js'
import { resultFile } from '../src/cloud/clean.js'
import { writeCloud } from '../src/cloud/store.js'
import { cutLine, flatAxes, fromFlat, nearestFlat, toFlat } from '../public/clean/slicemath.js'

test('the flat has its own axes, right-handed, Z up where it can be, and gives a place back', () => {
  for (const normal of [[1, 0, 0], [0, -2, 0], [0, 0, 1], [0.3, 0.4, 0.8]]) {
    const { n, u, v } = flatAxes(normal)
    for (const a of [n, u, v]) assert.ok(Math.abs(Math.hypot(...a) - 1) < 1e-12)
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    assert.ok(c.every((x, i) => Math.abs(x - n[i]) < 1e-12))
    const slab = { point: [1, 2, 3], u, v }
    const back = toFlat(slab, fromFlat(slab, [4, -5]))
    assert.ok(Math.abs(back[0] - 4) < 1e-9 && Math.abs(back[1] + 5) < 1e-9)
  }
  assert.deepEqual(flatAxes([0, -1, 0]).v.map((x) => x + 0), [0, 0, 1])
})

test('two layers 0.4 mm apart are 0.4 mm apart in the slab, each with its scan; what is off the plane is not in it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slice-'))
  fs.mkdirSync(path.join(dir, 'clean'), { recursive: true })
  const P = []
  const K = []
  for (let x = 0; x <= 20; x++) for (let y = -10; y <= 10; y++) for (const k of [0, 1]) {
    P.push(x, y, k * 0.4)
    K.push(k)
  }
  writeCloud(resultFile(dir), { positions: Float32Array.from(P), scan: Uint8Array.from(K), count: K.length })
  const r = sliceOf(dir, { point: [0, 0, 0], normal: [0, 1, 0], thick: 0.5 })
  assert.equal(r.count, 42)
  assert.equal(r.flat.length, 84)
  for (let i = 0; i < r.count; i++) assert.ok(Math.abs(r.flat[2 * i + 1] - 0.4 * r.scan[i]) < 1e-6)
  const near = nearestFlat(r.flat, [r.flat[0] + 0.1, r.flat[1]], 1)
  assert.equal(near, 0)
  assert.equal(nearestFlat(r.flat, [500, 0], 1), -1)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('the plane cuts a triangle in one piece, and one it does not meet in none', () => {
  const corners = Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 5, 1, 0, 5, 0, 1, 5])
  const at = { point: [5, 0, 0], normal: [1, 0, 0] }
  const l = cutLine(corners.subarray(0, 9), { ...at, ...flatAxes(at.normal) })
  assert.equal(l.length, 4)
  assert.ok(Math.abs(Math.hypot(l[0] - l[2], l[1] - l[3]) - 5) < 1e-6)
  assert.equal(cutLine(corners.subarray(9), { ...at, ...flatAxes(at.normal) }).length, 0)
})
