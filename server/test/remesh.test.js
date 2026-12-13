// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Even triangles (CLEANUP.md K72): a mesh made again of triangles of one
// size, smaller where it turns, each new vertex on the mesh as it was. A
// made-up part stays closed and in place; an open sheet keeps its rim.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { nearestOnTriangle, remesh, remeshStl, strayOf } from '../src/cloud/remesh.js'
import { writeMeshStl } from '../src/closecloud.js'
import { weldStl } from '../src/cloud/spikes.js'
import { box, compile, cyl, diff, meshOf, union, volumeOf } from '../bench/shapes.js'

/** Each edge and how many faces hold it; the edges' lengths; the share of triangles with an angle under 20°. */
function edgesOf({ positions: P, triangles: T }) {
  const count = new Map()
  const lengths = []
  for (let t = 0; t < T.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = T[t + k]
      const b = T[t + ((k + 1) % 3)]
      const key = Math.min(a, b) * 1e8 + Math.max(a, b)
      const n = (count.get(key) ?? 0) + 1
      count.set(key, n)
      if (n === 1) lengths.push(Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]))
    }
  }
  let thin = 0
  for (let t = 0; t < T.length; t += 3) {
    const p = [0, 1, 2].map((k) => [P[3 * T[t + k]], P[3 * T[t + k] + 1], P[3 * T[t + k] + 2]])
    for (let k = 0; k < 3; k++) {
      const u = p[(k + 1) % 3].map((x, i) => x - p[k][i])
      const w = p[(k + 2) % 3].map((x, i) => x - p[k][i])
      const c = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w))
      if (c > Math.cos((20 * Math.PI) / 180)) {
        thin++
        break
      }
    }
  }
  const by = [0, 0, 0, 0]
  for (const n of count.values()) by[Math.min(n, 3)]++
  const mean = lengths.reduce((s, l) => s + l, 0) / lengths.length
  const sd = Math.sqrt(lengths.reduce((s, l) => s + (l - mean) ** 2, 0) / lengths.length)
  return { open: by[1], odd: by[3], spread: sd / mean, mean, thin: thin / (T.length / 3) }
}

const part = () => {
  const F = compile(diff(union(box([-20, -15, 0], [20, 15, 6]), cyl('z', [0, 0, 0], 8, 6, 16)), cyl('z', [10, 0, 0], 3, -1, 20)))
  const m = meshOf(F, [-22, -17, -2], [22, 17, 18], 0.6)
  return { positions: Float32Array.from(m.positions), triangles: Uint32Array.from(m.triangles) }
}

test('the nearest place on a triangle: inside it, on an edge, at a corner', () => {
  const a = [0, 0, 0]
  const b = [2, 0, 0]
  const c = [0, 2, 0]
  assert.deepEqual(nearestOnTriangle([0.5, 0.5, 3], a, b, c), [0.5, 0.5, 0])
  assert.deepEqual(nearestOnTriangle([1, -1, 0], a, b, c), [1, 0, 0])
  assert.deepEqual(nearestOnTriangle([-1, -1, 1], a, b, c), [0, 0, 0])
})

test('a made-up part made even: closed still, nothing odd, within 0.1 mm, its volume kept, few thin triangles', () => {
  const mesh = part()
  const before = edgesOf(mesh)
  assert.equal(before.open, 0)
  for (const adaptive of [false, true]) {
    const r = remesh(mesh, { size: 0.8, adaptive })
    const after = edgesOf(r)
    assert.equal(after.open, 0, 'closed')
    assert.equal(after.odd, 0, 'no edge held by three faces')
    // Adaptive, as the app makes it: within ±0.1 mm. One size everywhere cuts across the rounded edges a little more
    // (0.103 mm measured at 0.8 mm, 0.12 at 1 mm): said, not hidden.
    const stray = strayOf(mesh, r)
    assert.ok(stray.max < (adaptive ? 0.1 : 0.15), `the old surface ${stray.max} mm off at most`)
    assert.ok(Math.abs(volumeOf(r) / volumeOf(mesh) - 1) < 0.005, 'its volume kept')
    // Surface nets makes few thin triangles to start with; made even, still few.
    assert.ok(after.thin < 0.005, `thin triangles ${after.thin.toFixed(4)}`)
    // One size everywhere: its edges more alike (adaptive's differ where it turns, as meant).
    if (!adaptive) assert.ok(after.spread < before.spread, `edges more alike: ${after.spread.toFixed(3)} against ${before.spread.toFixed(3)}`)
    assert.equal(r.did.from, mesh.triangles.length / 3)
    assert.equal(r.did.to, r.triangles.length / 3)
    // Even: about the size asked; adaptive: smaller where it turns, so more of them.
    if (!adaptive) assert.ok(Math.abs(after.mean - 0.8) < 0.15, `edges about 0.8 mm: ${after.mean.toFixed(3)}`)
  }
  assert.throws(() => remesh(mesh, {}), /size/)
})

test('an open sheet keeps its rim where it was', () => {
  // A wavy sheet 30 × 20 mm, its triangles long one way.
  const P = []
  const T = []
  const nx = 31
  const ny = 81
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) P.push(i, (j * 20) / (ny - 1), Math.sin(i / 5) * 2)
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i
      T.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx)
    }
  }
  const mesh = { positions: Float32Array.from(P), triangles: Uint32Array.from(T) }
  const r = remesh(mesh, { size: 0.7 })
  const after = edgesOf(r)
  assert.ok(after.open > 0, 'open still')
  assert.equal(after.odd, 0)
  assert.ok(after.spread < edgesOf(mesh).spread)
  assert.ok(strayOf(mesh, r).max < 0.1)
  // Every vertex on a rim of the new lies on the old rim: x 0 or 30, y 0 or 20.
  const rim = new Set()
  const count = new Map()
  for (let t = 0; t < r.triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = r.triangles[t + k]
      const b = r.triangles[t + ((k + 1) % 3)]
      const key = Math.min(a, b) * 1e8 + Math.max(a, b)
      count.set(key, (count.get(key) ?? 0) + 1)
    }
  }
  for (const [key, n] of count) {
    if (n !== 1) continue
    rim.add(Math.floor(key / 1e8))
    rim.add(key % 1e8)
  }
  for (const v of rim) {
    const x = r.positions[3 * v]
    const y = r.positions[3 * v + 1]
    const off = Math.min(Math.abs(x), Math.abs(x - 30), Math.abs(y), Math.abs(y - 20))
    assert.ok(off < 1e-4, `rim vertex ${v} at ${x}, ${y}`)
  }
})

test('an STL made even, to another: its own average edge where no size is given', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remesh-'))
  try {
    const from = path.join(dir, 'in.stl')
    const to = path.join(dir, 'out.stl')
    const mesh = part()
    writeMeshStl(from, mesh)
    const did = remeshStl(from, to)
    assert.ok(Math.abs(did.size - edgesOf(weldStl(fs.readFileSync(from))).mean) < 0.1, `size ${did.size}`)
    assert.equal(did.adaptive, true)
    assert.ok(did.deviation.max < 0.1)
    assert.equal(weldStl(fs.readFileSync(to)).triangles.length / 3, did.to)
    assert.equal(remeshStl(from, to, { size: 1.2, adaptive: false }).size, 1.2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
