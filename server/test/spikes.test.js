// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Spikes taken off a mesh (CLEANUP.md K71): stray vertices out of a sphere
// and into it put back; a box's corners and edges, a sphere's own surface
// and an open sheet's rim left where they are.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { despike, despikeStl, weldStl } from '../src/cloud/spikes.js'
import { writeMeshStl } from '../src/closecloud.js'

/** An icosahedron split `times` times onto a sphere of radius r: { positions, triangles }. */
function icosphere(r, times) {
  const t = (1 + Math.sqrt(5)) / 2
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  const unit = (p) => {
    const l = Math.hypot(...p)
    return p.map((x) => x / l)
  }
  V = V.map(unit)
  for (let s = 0; s < times; s++) {
    const mid = new Map()
    const at = (a, b) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`
      if (!mid.has(k)) {
        mid.set(k, V.length)
        V.push(unit(V[a].map((x, i) => (x + V[b][i]) / 2)))
      }
      return mid.get(k)
    }
    F = F.flatMap(([a, b, c]) => {
      const ab = at(a, b)
      const bc = at(b, c)
      const ca = at(c, a)
      return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]
    })
  }
  return { positions: Float32Array.from(V.flat().map((x) => x * r)), triangles: Uint32Array.from(F.flat()) }
}

/** A box w × d × h, each face a grid of cells of size s, its corners shared: { positions, triangles }. */
function box(w, d, h, s) {
  const key = new Map()
  const P = []
  const T = []
  const vert = (x, y, z) => {
    const k = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`
    if (!key.has(k)) {
      key.set(k, P.length / 3)
      P.push(x, y, z)
    }
    return key.get(k)
  }
  // Each face: an origin and two edges along it, turned so its triangles face out.
  const faces = [
    [[0, 0, 0], [0, d, 0], [w, 0, 0]],
    [[0, 0, h], [w, 0, 0], [0, d, 0]],
    [[0, 0, 0], [w, 0, 0], [0, 0, h]],
    [[0, d, 0], [0, 0, h], [w, 0, 0]],
    [[0, 0, 0], [0, 0, h], [0, d, 0]],
    [[w, 0, 0], [0, d, 0], [0, 0, h]],
  ]
  for (const [o, u, v] of faces) {
    const nu = Math.round(Math.hypot(...u) / s)
    const nv = Math.round(Math.hypot(...v) / s)
    const p = (i, j) => vert(...o.map((x, a) => x + (u[a] * i) / nu + (v[a] * j) / nv))
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) T.push(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j), p(i + 1, j + 1), p(i, j + 1))
  }
  return { positions: Float32Array.from(P), triangles: Uint32Array.from(T) }
}

test('spikes out of a sphere and pits into it put back; its own surface left', () => {
  const m = icosphere(20, 4)
  const before = Float32Array.from(m.positions)
  const nv = m.positions.length / 3
  // Five vertices pulled out 4 mm along their normal (the triangles about 1.4 mm), two pushed in 4 mm.
  const pulled = [10, 400, 900, 1500, 2300]
  const pushed = [600, 2000]
  for (const [list, by] of [[pulled, 4], [pushed, -4]]) for (const v of list) for (let a = 0; a < 3; a++) m.positions[3 * v + a] *= 1 + by / 20
  const did = despike(m)
  assert.equal(did.moved, pulled.length + pushed.length, JSON.stringify(did))
  for (const v of [...pulled, ...pushed]) {
    const r = Math.hypot(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2])
    assert.ok(Math.abs(r - 20) < 0.1, `vertex ${v} at radius ${r}`)
  }
  // Every other vertex where it was.
  let off = 0
  for (let v = 0; v < nv; v++) if (![...pulled, ...pushed].includes(v) && Math.hypot(m.positions[3 * v] - before[3 * v], m.positions[3 * v + 1] - before[3 * v + 1], m.positions[3 * v + 2] - before[3 * v + 2]) > 1e-6) off++
  assert.equal(off, 0)
  // The sphere untouched: nothing moved.
  assert.equal(despike(icosphere(20, 4)).moved, 0)
})

test('a box’s corners and edges are not spikes; a spike on its face is', () => {
  const m = box(30, 20, 10, 1)
  assert.equal(despike(box(30, 20, 10, 1)).moved, 0)
  // A vertex of the top face's middle raised 3 mm.
  let top = -1
  for (let v = 0; v < m.positions.length / 3; v++) if (m.positions[3 * v] === 15 && m.positions[3 * v + 1] === 10 && m.positions[3 * v + 2] === 10) top = v
  assert.ok(top >= 0)
  m.positions[3 * top + 2] = 13
  assert.equal(despike(m).moved, 1)
  assert.ok(Math.abs(m.positions[3 * top + 2] - 10) < 1e-5)
})

test('an open sheet’s rim is left, and the file round trip joins its corners', () => {
  // A 10 × 10 sheet, one corner vertex of it raised far (a rim vertex: never moved) and one inside.
  const P = []
  const T = []
  for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) P.push(i, j, 0)
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) {
    const a = j * 11 + i
    T.push(a, a + 1, a + 12, a, a + 12, a + 11)
  }
  P[2] = 6
  P[3 * 60 + 2] = 4
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spikes-'))
  try {
    const f = path.join(dir, 'a.stl')
    const g = path.join(dir, 'b.stl')
    writeMeshStl(f, { positions: Float32Array.from(P), triangles: Uint32Array.from(T) })
    const did = despikeStl(f, g)
    assert.equal(did.vertices, 121)
    assert.equal(did.moved, 1)
    const back = weldStl(fs.readFileSync(g))
    let rimStill = false
    let insideFlat = true
    for (let v = 0; v < back.positions.length / 3; v++) {
      const [x, y, z] = [back.positions[3 * v], back.positions[3 * v + 1], back.positions[3 * v + 2]]
      if (x === 0 && y === 0) rimStill = z === 6
      if (x === 5 && y === 5) insideFlat = Math.abs(z) < 1e-6
    }
    assert.ok(rimStill && insideFlat)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
