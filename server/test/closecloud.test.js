// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closeCloud, manifoldMesh, surfaceNets, withoutCrumbs } from '../src/closecloud.js'
import { localRadii, medianSpacing } from '../src/pointcloud.js'
import { box, cyl, diff, union, volumeOf } from '../bench/shapes.js'
import { makeScan } from '../bench/parts.js'

const cloudOf = (def) => {
  const s = makeScan(def)
  return { positions: Float32Array.from(s.positions), normals: Float32Array.from(s.normals), count: s.positions.length / 3 }
}
const at = { rotate: [0, 0, 0], move: [0, 0, 0] }

test('a part scanned standing on its end is closed across that end', () => {
  // A stepped peg, its bottom face never scanned: the wrap's ball would get in there.
  const def = { part: union(cyl('z', [0, 0, 0], 8, 0, 10), cyl('z', [0, 0, 0], 5, 9, 25)), bounds: [[-8, -8, 0], [8, 8, 25]], cell: 0.3, hidden: [{ normal: [0, 0, -1], minDot: 0.9 }], markers: [], pose: at, seed: 2 }
  const m = closeCloud(cloudOf(def))
  const want = Math.PI * 64 * 10 + Math.PI * 25 * 15
  const got = volumeOf(m)
  assert.ok(Math.abs(got - want) / want < 0.01, `${got} vs ${want}`)
  // About the unscanned Ø16 end's area was drawn where there were no points.
  assert.ok(m.inferredArea > 0.6 * Math.PI * 64 && m.inferredArea < 1.6 * Math.PI * 64, `inferred ${m.inferredArea}`)
  // The scan is left open there: what is left is the scanned surface, on it, its wall down to the rim and a little of
  // the end round it, which the rim's own points show.
  assert.ok(m.openArea > 0.8 * Math.PI * 64 && m.openArea < 1.2 * Math.PI * 64, `open ${m.openArea}`)
  const off = []
  let low = Infinity
  for (const v of m.scanned) {
    const [x, y, z] = m.positions.subarray(3 * v, 3 * v + 3)
    const r = Math.hypot(x, y)
    low = Math.min(low, z)
    off.push(Math.min(Math.abs(r - 8), Math.abs(z - 10), Math.abs(r - 5), Math.abs(z - 25), r > 6.5 ? Math.abs(z) : Infinity))
  }
  off.sort((a, b) => a - b)
  assert.ok(off[Math.floor(0.999 * off.length)] < 0.3, `${off[Math.floor(0.999 * off.length)]} mm off the surface that was scanned`)
  assert.ok(Math.abs(low) < 0.45, `the wall ends at z ${low}`)
})

test('an opening of two sides, a tilted rim, and gaps between passes', () => {
  // A block lying on its underside, one end against a fixture: both never scanned, meeting at an edge.
  const def = { part: box([-15, -10, 0], [15, 10, 12]), bounds: [[-15, -10, 0], [15, 10, 12]], cell: 0.3, hidden: [{ normal: [0, 0, -1], minDot: 0.9 }, { normal: [1, 0, 0], minDot: 0.9 }], markers: [], pose: { rotate: [20, -15, 40], move: [5, 6, 7] }, seed: 3 }
  const c = cloudOf(def)
  const m = closeCloud(c)
  const want = 30 * 20 + 20 * 12
  assert.ok(Math.abs(m.openArea - want) / want < 0.2, `open ${m.openArea} of ${want}`)
  // A gap 1.5 mm wide across the top, nothing a side: drawn over, as before.
  const gap = cloudOf({ ...def, hidden: [], pose: at })
  const keep = []
  for (let i = 0; i < gap.count; i++) if (!(gap.normals[3 * i + 2] > 0.9 && Math.abs(gap.positions[3 * i]) < 0.75)) keep.push(i)
  const some = { positions: Float32Array.from(keep.flatMap((i) => [...gap.positions.subarray(3 * i, 3 * i + 3)])), normals: Float32Array.from(keep.flatMap((i) => [...gap.normals.subarray(3 * i, 3 * i + 3)])), count: keep.length }
  const g = closeCloud(some, {})
  assert.equal(g.openArea, 0, `open ${g.openArea}`)
  assert.equal(g.scanned.length, g.triangles.length)
})

test('a part seen all round keeps its holes and draws nothing in', () => {
  const def = { part: diff(box([-15, -10, 0], [15, 10, 6]), cyl('z', [0, 0, 0], 4, -1, 7)), bounds: [[-15, -10, 0], [15, 10, 6]], cell: 0.3, hidden: [], markers: [], pose: at, seed: 4 }
  const m = closeCloud(cloudOf(def))
  const want = 30 * 20 * 6 - Math.PI * 16 * 6
  assert.ok(Math.abs(volumeOf(m) - want) / want < 0.01, `${volumeOf(m)} vs ${want}`)
  assert.ok(m.inferredArea < 5, `inferred ${m.inferredArea}`)
  assert.equal(m.openArea, 0)
  assert.equal(m.scanned.length, m.triangles.length)
})

test('points strewn at random: the scanned surface is kept whole, the side never scanned left open', () => {
  let s = 7
  const R = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
  for (const n of [3000, 20000]) {
    const P = []
    const N = []
    for (let i = 0; i < n; i++) {
      const u = 2 * Math.PI * R()
      const z = 2 * R() - 1
      const q = Math.sqrt(1 - z * z)
      if (20 * z < -14) continue // the ball's cap, never scanned
      const d = [q * Math.cos(u), q * Math.sin(u), z]
      P.push(...d.map((v) => 20 * v))
      N.push(...d)
    }
    const m = closeCloud({ positions: Float32Array.from(P), normals: Float32Array.from(N), count: P.length / 3 })
    const areaOf = (T) => {
      let a = 0
      for (let t = 0; t < T.length; t += 3) {
        const [o, p, q] = [0, 1, 2].map((k) => m.positions.subarray(3 * T[t + k], 3 * T[t + k] + 3))
        const e = p.map((v, i) => v - o[i])
        const f = q.map((v, i) => v - o[i])
        a += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2
      }
      return a
    }
    const seen = 4 * Math.PI * 400 - 2 * Math.PI * 20 * 6
    assert.ok(Math.abs(areaOf(m.scanned) - seen) / seen < 0.06, `${n} points: ${areaOf(m.scanned).toFixed(0)} kept of ${seen.toFixed(0)} scanned`)
    let low = 0
    for (const v of m.scanned) low = Math.min(low, m.positions[3 * v + 2])
    assert.ok(low > -16, `the skin runs on to z ${low}`)
  }
})

test('surface nets close a grid of signed values outward', () => {
  // A ball of radius 3 on a 0.25 grid.
  const h = 0.25
  const n = 33
  const o = [-4, -4, -4]
  const f = new Float32Array(n * n * n)
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f[(k * n + j) * n + i] = Math.hypot(o[0] + i * h, o[1] + j * h, o[2] + k * h) - 3
  const m = surfaceNets(f, [n, n, n], o, h)
  const v = volumeOf(m)
  assert.ok(Math.abs(v - (4 / 3) * Math.PI * 27) / v < 0.03, `${v}`)
})

test('two blocks meeting along an edge are made a manifold skin', () => {
  // Grid nodes inside two blocks that meet only along a line: the faces round it are checkerboards, where surface nets
  // gives edges four triangles share.
  const n = [12, 12, 8]
  const f = new Float32Array(n[0] * n[1] * n[2]).fill(1)
  const inside = (i, j) => (i >= 2 && i <= 5 && j >= 2 && j <= 5) || (i >= 6 && i <= 9 && j >= 6 && j <= 9)
  for (let k = 2; k <= 5; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) if (inside(i, j)) f[(k * n[1] + j) * n[0] + i] = -1
  const raw = surfaceNets(f, n, [0, 0, 0], 1)
  // Edges by how many triangles share them: by vertex, and with corners joined where they fall within 0.001 (as an
  // STL is read).
  const shared = ({ positions: Q, triangles: T }) => {
    const ids = new Map()
    const id = (v) => {
      const k = [0, 1, 2].map((a) => Math.round(Q[3 * v + a] * 1000)).join()
      if (!ids.has(k)) ids.set(k, ids.size)
      return ids.get(k)
    }
    const W = Array.from(T, id)
    const count = new Map()
    for (let t = 0; t < W.length; t += 3) for (let a = 0; a < 3; a++) {
      const [u, v] = [W[t + a], W[t + ((a + 1) % 3)]]
      const e = u < v ? `${u},${v}` : `${v},${u}`
      count.set(e, (count.get(e) ?? 0) + 1)
    }
    return [...count.values()].reduce((h, c) => ({ ...h, [c]: (h[c] ?? 0) + 1 }), {})
  }
  assert.ok(shared(raw)[4] > 0, 'the grid gives edges of four triangles here')
  const m = manifoldMesh(raw)
  assert.ok(m.split > 0)
  assert.deepEqual(Object.keys(shared(m)), ['2'], JSON.stringify(shared(m)))
  // The same solid, by its volume.
  assert.ok(Math.abs(volumeOf(m) - volumeOf(raw)) < 0.01 * volumeOf(raw), `${volumeOf(m)} against ${volumeOf(raw)}`)
})

// A closed tetrahedron of edge e at a point, as a piece of its own.
const tet = (at, e, base) => ({
  P: [at, [at[0] + e, at[1], at[2]], [at[0], at[1] + e, at[2]], [at[0], at[1], at[2] + e]].flat(),
  T: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3].map((i) => i + base),
})

test('crumbs apart from the skin, under 3 mm across, are taken; the skin and larger pieces stay (CLEANUP.md K45)', () => {
  const parts = [tet([0, 0, 0], 50, 0), tet([100, 0, 0], 1, 4), tet([200, 0, 0], 0.5, 8), tet([300, 0, 0], 5, 12)]
  const mesh = { positions: Float64Array.from(parts.flatMap((p) => p.P)), triangles: Uint32Array.from(parts.flatMap((p) => p.T)) }
  const out = withoutCrumbs(mesh)
  assert.equal(out.crumbs, 2)
  assert.deepEqual([...out.triangles], [...parts[0].T, ...parts[3].T])
  // A skin alone, however small, is never a crumb.
  assert.equal(withoutCrumbs({ positions: Float64Array.from(parts[2].P.map((x, i) => x)), triangles: Uint32Array.from(parts[0].T) }).crumbs, 0)
})

test('points along a line, none near another, get a cell no finer than the line over 20,000 (K77)', () => {
  // Their spacing is 0 (no neighbour found): the cell was a millionth of a millimetre, the run hours long.
  const n = 30
  const positions = new Float32Array(n * 3)
  const normals = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    positions[3 * i] = i * 2
    normals[3 * i + 2] = 1
  }
  const t = Date.now()
  const m = closeCloud({ positions, normals, count: n })
  assert.ok(m.cell >= 58 / 20000, `cell ${m.cell}`)
  assert.ok(Date.now() - t < 20000)
})

test('a skin of more than 2.1 million vertices: its edges are not taken for one another', () => {
  // Four corners past 2^21: numbered u × 2^32 + v, edges to neighbouring vertices came out the same number, and the
  // skin of a large part was split in thousands of places, some of its vertices no numbers.
  const base = 2 ** 21 + 10
  const a = tet([0, 0, 0], 10, base)
  const positions = new Float64Array(3 * (base + 4))
  positions.set(a.P, 3 * base)
  const m = manifoldMesh({ positions, triangles: Uint32Array.from(a.T) })
  assert.equal(m.split, 0)
  assert.equal(m.positions.length, 12)
  assert.ok(Math.abs(volumeOf(m) - 1000 / 6) < 1e-9)
})

test('the points\' spacing and reach handed on by the step before give the same skin', () => {
  const c = cloudOf({ part: cyl('z', [0, 0, 0], 6, 0, 9), bounds: [[-6, -6, 0], [6, 6, 9]], cell: 0.4, hidden: [{ normal: [0, 0, -1], minDot: 0.9 }], markers: [], pose: at, seed: 6 })
  const spacing = medianSpacing(c.positions, c.count)
  assert.deepEqual(closeCloud({ ...c, spacing, radii: localRadii(c.positions, c.count, 6) }), closeCloud(c))
})
