// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heightSurface, readHeights, surfaceAt } from '../src/heightgrid.js'
import { readTree } from '../src/cadscript.js'

const dome = (x, y) => 16 + 3 * Math.exp(-(x * x) / 648 - (y * y) / 288)
const box = { min: [-35, -22.5, 0], max: [35, 22.5, 21] }
/** An engine whose sheet is the dome, over |x| ≤ ex and |y| ≤ ey; what it was asked, in calls. */
function probe({ ex = 40, ey = 40, axis = 2, fails = false } = {}) {
  const calls = []
  const call = async (name, args) => {
    calls.push([name, args])
    if (name !== 'reverse_body_probe') return { json: {} }
    if (fails) return { json: { rays: args.rays.map(() => ({ hits: [] })) } }
    const [a, b] = [(axis + 1) % 3, (axis + 2) % 3]
    return { json: { rays: args.rays.map((r) => ({ hits: Math.abs(r.from[a]) > ex || Math.abs(r.from[b]) > ey ? [] : [{ at: [0, 1, 2].map((k) => (k === axis ? dome(r.from[a], r.from[b]) : r.from[k])) }] })) } }
  }
  return { call, calls }
}

test('a sheet read as heights over the part, and drawn again through them to a micron', async () => {
  const { call, calls } = probe()
  const g = await readHeights(call, { sheet: 4, axis: 2, box })
  assert.deepEqual([g.axis, g.us[0], g.us.at(-1), g.vs[0], g.vs.at(-1)], [2, -37, 37, -24.5, 24.5])
  assert.equal(calls.length, Math.ceil((g.us.length * g.vs.length) / 200))
  assert.deepEqual([calls[0][1].bodies, calls[0][1].rays[0].dir], [[4], [0, 0, -1]])
  const q = heightSurface(g)
  assert.deepEqual([q.poles.length, q.poles[0].length, q.knotsU.length], [q.nu, q.nv, q.nu + 4])
  let worst = 0
  for (let s = 0; s <= 1; s += 0.037) for (let t = 0; t <= 1; t += 0.041) {
    const p = surfaceAt(q, s, t)
    assert.ok(Math.abs(p[0] - (-37 + 74 * s)) < 1e-4, 'x runs evenly')
    worst = Math.max(worst, Math.abs(p[2] - dome(p[0], p[1])))
  }
  assert.ok(worst < 0.002, `${worst}`)
  assert.ok(Math.abs(surfaceAt(q, 1, 1)[2] - dome(37, 24.5)) < 1e-4, 'its corner is the grid’s')
})

test('along another axis; past the sheet’s edge it goes on as it runs; mostly off the sheet it is none', async () => {
  const x = await readHeights(probe({ axis: 0 }).call, { sheet: 4, axis: 0, box: { min: [0, -35, -22.5], max: [21, 35, 22.5] } })
  const p = surfaceAt(heightSurface(x), 0.5, 0.5)
  assert.ok(Math.abs(p[0] - 19) < 0.01 && Math.abs(p[1]) < 1e-6, p.join())
  const g = await readHeights(probe({ ex: 35.5, ey: 23 }).call, { sheet: 4, axis: 2, box })
  assert.ok(Math.abs(g.h[0][10] - dome(-37, 0)) < 0.1, `${g.h[0][10]}`)
  assert.ok(g.h.flat().every(Number.isFinite))
  assert.equal(await readHeights(probe({ ex: 10, ey: 10 }).call, { sheet: 4, axis: 2, box }), null)
  assert.equal(await readHeights(probe({ fails: true }).call, { sheet: 4, axis: 2, box }), null)
})

test('the tree’s split by a fitted surface carries its heights; one it cannot tell does not', async () => {
  const features = (over = {}, split = {}) => [
    { id: 2, kind: 'extrude', name: 'Body' },
    { id: 4, kind: 'surface', name: 'Roof', fit: { normal: [0, 0, 1] }, regionBox: { normal: { dir: [0, 0, 1] } }, ...over },
    { id: 5, kind: 'split', name: 'Top', body: 2, tools: [4], keep: 'largest', ...split },
  ]
  const read = async (fs) => {
    const p = probe()
    const call = async (name, args) => (name === 'reverse_feature_list' ? { json: { features: fs } } : name === 'reverse_body_describe' ? { json: { bodies: [{ id: 2, name: 'Solid 1', bounds: box }] } } : p.call(name, args))
    return (await readTree(call)).features.find((f) => f.kind === 'split').heights
  }
  const h = await read(features())
  assert.deepEqual([h.axis, h.away], [2, 1])
  assert.equal((await read(features({ regionBox: { normal: { dir: [0, 0, -1] } } }))).away, -1)
  for (const fs of [features({ fit: { normal: [0, 0.5, 0.8] } }), features({ regionBox: null }), features({}, { keep: 'smallest' }), features({}, { within: 0.5 }), features({}, { tools: [4, 9] })]) assert.equal(await read(fs), undefined)
})
