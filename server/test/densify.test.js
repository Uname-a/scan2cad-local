// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A sparse CAD export densified before modelling: the edge from scan_qa, made
// coarser past the triangle limit, and left alone for a real scan.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { densifyEdge, densifySparse } from '../src/densify.js'

// scan_qa's answer for milwaukee-m12-charger-pegboard-adapter.stl.
const sparse = { tessellation: { cad: true, sparse: true, spacing: 2.88, densifyTo: 1 } }

function engine(trianglesAt) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'mesh_densify') return { json: { report: { maxEdge: args.maxEdge, triangles: trianglesAt(args.maxEdge) } } }
    return { json: {} }
  }
  return { calls, tryCall }
}

test('densifies to scan_qa’s edge only when the mesh is a sparse tessellation', () => {
  assert.equal(densifyEdge(sparse), 1)
  assert.equal(densifyEdge({ tessellation: { cad: true, sparse: false, densifyTo: 1 } }), null)
  assert.equal(densifyEdge({ noise: { median: 0.02 } }), null)
  assert.equal(densifyEdge(null), null)
  assert.equal(densifyEdge({ tessellation: { sparse: true } }), null)
})

test('past the triangle limit the edge grows with the square root of the overshoot', () => {
  assert.equal(densifyEdge(sparse, 400000, 171776), 1)
  // Four times over: twice the edge, and a tenth more.
  assert.equal(densifyEdge(sparse, 400000, 1600000), 2.2)
})

test('the adapter: densified once, taken into use, and said in the prep', async () => {
  const { calls, tryCall } = engine(() => 171776)
  const logs = []
  const step = await densifySparse({ qa: sparse, maxTriangles: 400000, tryCall, log: (m) => logs.push(m) })
  assert.deepEqual(calls.map((c) => c[0]), ['mesh_densify', 'mesh_use_edited'])
  assert.equal(calls[0][1].maxEdge, 1)
  assert.match(step.step, /densified the CAD mesh to edges under 1 mm \(171,776 triangles\)/)
  assert.match(step.note, /2\.88 mm apart/)
  assert.match(logs[0], /Densified the CAD mesh/)
})

test('a large CAD part is densified again, coarser, inside the triangle limit', async () => {
  const { calls, tryCall } = engine((e) => Math.round(1600000 / (e * e)))
  const step = await densifySparse({ qa: sparse, maxTriangles: 400000, tryCall, log: () => {} })
  assert.deepEqual(calls.map((c) => c[0]), ['mesh_densify', 'mesh_discard_edited', 'mesh_densify', 'mesh_use_edited'])
  assert.equal(calls[2][1].maxEdge, 2.2)
  assert.ok(Math.round(1600000 / 2.2 ** 2) <= 400000)
  assert.match(step.step, /under 2\.2 mm/)
})

test('a scan, or an engine that refuses, is left as it is', async () => {
  const { calls, tryCall } = engine(() => 1000)
  assert.equal(await densifySparse({ qa: { noise: { median: 0.03 } }, maxTriangles: 400000, tryCall, log: () => {} }), null)
  assert.equal(calls.length, 0)
  const refused = async () => null
  assert.equal(await densifySparse({ qa: sparse, maxTriangles: 400000, tryCall: refused, log: () => {} }), null)
})
