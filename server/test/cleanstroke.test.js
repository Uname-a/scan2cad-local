// SPDX-License-Identifier: AGPL-3.0-only
// A brush's stroke on a cleanup: its places kept as many as it needs and no more (public/mesh/stroke.js), and on the
// mesh smoothed as one region, all of it (cloud/smoothplaces.js, meshops.js 'smooth', CLEANUP.md K18).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MESH_OPS, checkMeshStep } from '../src/cloud/meshops.js'
import { withinSpheres } from '../src/cloud/smoothplaces.js'
import { selectionMask } from '../src/cloud/select.js'
import { MOST_PLACES, addPlace, smoothKeys } from '../public/mesh/stroke.js'
import { rng } from '../bench/shapes.js'

test('a stroke takes a place only where it adds something, and says when it is full', () => {
  const centres = []
  assert.equal(addPlace(centres, [0, 0, 0], 2), 'added')
  assert.equal(addPlace(centres, [1.3, 0, 0], 2), 'near')
  assert.equal(addPlace(centres, [1.5, 0, 0], 2), 'added')
  // Back over where it has been: nothing new; a little beside it: a place of its own.
  for (let k = 0; k < 50; k++) addPlace(centres, [k % 2 ? 0.1 : 1.6, 0, 0], 2)
  assert.equal(centres.length, 2)
  assert.equal(addPlace(centres, [1.2, 1.2, 0], 2), 'near', 'nearer the last than 0.7 of the brush')
  assert.equal(addPlace(centres, [-0.2, 1.2, 0], 2), 'added')
  const long = []
  for (let k = 0; k < MOST_PLACES; k++) assert.equal(addPlace(long, [2 * k, 0, 0], 2), 'added')
  assert.equal(addPlace(long, [-10, 0, 0], 2), 'full')
  assert.equal(addPlace(long, [4, 0, 0], 2), 'near')
  assert.equal(long.length, MOST_PLACES)
  // As long as a stroke can be, the step takes it whole.
  assert.equal(checkMeshStep('smooth', { spheres: long.map((c) => ({ centre: c, radius: 2 })) }).spheres.length, MOST_PLACES)
  assert.throws(() => checkMeshStep('smooth', { spheres: [...long, [0, 9, 0]].map((c) => ({ centre: c, radius: 2 })) }), /1 to 3600 places/)
  assert.throws(() => checkMeshStep('smooth', { spheres: [] }), /places/)
})

test('the vertices within a stroke are those within any of its places', () => {
  const r = rng(5)
  const P = Float32Array.from({ length: 9000 }, () => r() * 40 - 20)
  P[4] = NaN
  for (const spheres of [
    [{ centre: [0, 0, 0], radius: 3 }],
    Array.from({ length: 60 }, () => ({ centre: [r() * 50 - 25, r() * 50 - 25, r() * 50 - 25], radius: 0.5 + r() * 4 })),
    [{ centre: [500, 0, 0], radius: 1 }],
  ]) {
    const want = []
    for (let v = 0; v < 3000; v++) if (spheres.some((s) => Math.hypot(...s.centre.map((c, a) => P[3 * v + a] - c)) <= s.radius)) want.push(v)
    assert.deepEqual([...withinSpheres(P, 3000, spheres)], want)
  }
})

test('a stroke on the points is one pass over them, and takes what its dabs one by one take (C8)', () => {
  const r = rng(7)
  const n = 200_000
  const P = Float32Array.from({ length: 3 * n }, () => r() * 100 - 50)
  let reads = 0
  const cloud = { count: n, positions: new Proxy(P, { get: (t, k) => (typeof k === 'string' && k.length < 8 && !Number.isNaN(Number(k)) ? (reads++, t[k]) : Reflect.get(t, k)) }) }
  const dabs = Array.from({ length: 600 }, (_, i) => ({ kind: 'sphere', centre: [40 * Math.cos(i / 40), 40 * Math.sin(i / 40), i / 30 - 10], radius: 1.5 }))
  const groups = []
  for (let i = 0; i < dabs.length; i += 60) groups.push({ kind: 'many', op: 'or', parts: dabs.slice(i, i + 60) })
  const stroke = { kind: 'many', op: 'or', parts: groups }
  const got = selectionMask(stroke, cloud)
  assert.ok(reads <= 4 * n, `${reads / (3 * n)} passes`)
  const want = new Uint8Array(n)
  for (const d of dabs) for (let i = 0; i < n; i++) if ((P[3 * i] - d.centre[0]) ** 2 + (P[3 * i + 1] - d.centre[1]) ** 2 + (P[3 * i + 2] - d.centre[2]) ** 2 <= d.radius ** 2) want[i] = 1
  assert.ok(want.some(Boolean))
  assert.ok(Buffer.from(got).equals(Buffer.from(want)))
  // Inverted as a whole, and joined with what is not a dab.
  const plain = { count: n, positions: P }
  assert.ok(selectionMask({ ...stroke, invert: true }, plain).every((v, i) => v === 1 - want[i]))
  const box = { kind: 'box', min: [-50, -50, -50], max: [0, 0, 0] }
  const both = selectionMask({ kind: 'many', op: 'or', parts: [box, stroke] }, plain)
  assert.ok(both.every((v, i) => v === (want[i] || (P[3 * i] <= 0 && P[3 * i + 1] <= 0 && P[3 * i + 2] <= 0) ? 1 : 0)))
  assert.equal(selectionMask({ kind: 'many', op: 'or', parts: [dabs[0], { ...dabs[0], invert: true }] }, plain).every(Boolean), true, 'an inverted one is no dab')
})

test('a stroke is one pass of the engine, by the vertices it covers; a place at a time where they cannot be told', async () => {
  const p = checkMeshStep('smooth', { spheres: [[0, 0, 0], [2, 0, 0], [4, 0, 0]].map((c) => ({ centre: c, radius: 2 })) })
  const run = async (within) => {
    const calls = []
    const did = await MESH_OPS.smooth.apply({ call: async (...a) => calls.push(a), mesh: { spacing: 0.3 }, within }, p)
    return { did, calls }
  }
  const one = await run(async (spheres) => (assert.equal(spheres.length, 3), Uint32Array.from([4, 7, 9])))
  assert.deepEqual(one.calls, [['mesh_smooth', { size: 1.8, limit: 0.05, keepEdges: true, region: { vertices: [4, 7, 9] } }]])
  assert.deepEqual(one.did, { size: 1.8, places: 3 })
  assert.equal((await run(async () => null)).calls.length, 3)
  await assert.rejects(run(async () => new Uint32Array(0)), /Nothing of the mesh/)
})

test('how long a stroke takes is said before it where the last change to the mesh took long', () => {
  assert.doesNotMatch(smoothKeys(undefined), /a stroke/)
  assert.doesNotMatch(smoothKeys(4000), /a stroke/)
  assert.match(smoothKeys(202_000), /^Drag smooths the mesh, about 3 minutes a stroke on this one/)
})
