// SPDX-License-Identifier: AGPL-3.0-only
// Triangles found among millions (STUDIO.md W42), here on a small mesh: what the tree gives is what trying every
// triangle gives, for a ray, a place and a brush; the worker's search goes on from the selection before it, and answers
// what one looked for afresh would; what the plane hides is left out of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../public/vendor/three/three.module.min.js'
import { boxOf, sameParts, selectOn, someOf } from '../public/clean/meshfind.js'
import { nearestTriangle, pickMesh, pickTriangles, stlTriangles } from '../public/clean/meshpick.js'
import { buildTree, firstMet, meets } from '../public/clean/meshtree.js'
import { resized } from '../public/clean/resized.js'
import { checkSelection } from '../src/cloud/select.js'

/** Numbers that look random and are the same each time. */
function numbers(seed) {
  let s = seed
  return () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff
}
/** A bumpy ball of about 20 mm, its triangles in no order, and a flat sheet of two large ones under it. */
function lump(n = 60) {
  const at = (i, j) => {
    const u = (i / n) * 2 * Math.PI
    const v = (j / n) * Math.PI
    const r = 20 + 1.5 * Math.sin(5 * u) * Math.sin(4 * v)
    return [r * Math.sin(v) * Math.cos(u), r * Math.sin(v) * Math.sin(u), r * Math.cos(v)]
  }
  const tris = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const [a, b, c, d] = [at(i, j), at((i + 1) % n, j), at((i + 1) % n, j + 1), at(i, j + 1)]
      if (j > 0) tris.push([a, d, b])
      if (j < n - 1) tris.push([b, d, c])
    }
  tris.push([[-40, -40, -30], [40, -40, -30], [40, 40, -30]], [[-40, -40, -30], [40, 40, -30], [-40, 40, -30]])
  const next = numbers(7)
  for (let i = tris.length - 1; i > 0; i--) {
    const k = Math.floor(next() * (i + 1))
    ;[tris[i], tris[k]] = [tris[k], tris[i]]
  }
  return Float32Array.from(tris.flat(2))
}
const plain = pickMesh(lump())
const treed = pickMesh(plain.positions)
treed.tree = buildTree(treed)
const count = (mask) => mask.reduce((a, v) => a + v, 0)
const screen = (h, more) => {
  const cam = new THREE.PerspectiveCamera(35, 1.25, 1, 1000)
  cam.position.set(30, -90, 60)
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld()
  const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
  return { kind: 'screen', shape: 'polygon', points: Array.from({ length: 40 }, (_, k) => [h * Math.cos(k / 6.4), h * Math.sin(k / 6.4)]), matrix: [...m.elements], through: false, viewport: [1000, 800], ...more }
}

test('the tree holds every triangle once, each in every box over it', () => {
  const { order, boxes } = treed.tree
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: treed.count }, (_, t) => t))
  const leaves = boxes.length / 12
  order.forEach((t, i) => {
    for (let node = leaves + Math.floor(i / 8); node > 0; node >>= 1)
      for (let k = 0; k < 9; k++) {
        const v = treed.positions[9 * t + k]
        assert.ok(v >= boxes[6 * node + (k % 3)] && v <= boxes[6 * node + 3 + (k % 3)])
      }
  })
  for (const n of [0, 1, 8, 9]) assert.equal(buildTree(pickMesh(plain.positions.subarray(0, 9 * n))).order.length, n)
  assert.equal(firstMet(buildTree(pickMesh(new Float32Array())), new Float32Array(), [0, 0, 9], [0, 0, -1]), null)
})

test('a ray meets the triangle it meets with every one tried, and as the page’s 3D library has it', () => {
  const next = numbers(3)
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(plain.positions, 3))
  const three = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
  let hits = 0
  for (let k = 0; k < 300; k++) {
    const from = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize().multiplyScalar(90)
    const to = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).multiplyScalar(60)
    const along = to.sub(from).normalize()
    // Every other ray sees only the half over a plane, as the cutting plane leaves it.
    const ok = k % 2 ? (x, y, z) => z >= 4 : () => true
    const got = firstMet(treed.tree, treed.positions, from.toArray(), along.toArray(), ok)
    let best = Infinity
    for (let t = 0; t < plain.count; t++) {
      const d = meets(plain.positions, 9 * t, ...from.toArray(), ...along.toArray())
      if (d >= 0 && d < best && ok(...from.clone().addScaledVector(along, d).toArray())) best = d
    }
    assert.equal(got?.distance ?? Infinity, best)
    const theirs = new THREE.Raycaster(from, along).intersectObject(three).find((h) => ok(...h.point.toArray()))
    assert.equal(Boolean(got), Boolean(theirs))
    if (!got) continue
    hits++
    assert.ok(Math.hypot(...got.point.map((v, a) => v - theirs.point.toArray()[a])) < 1e-4)
  }
  assert.ok(hits > 100, `${hits} of the rays met it`)
})

test('the nearest triangle and a brush’s dabs are the same through the tree', () => {
  const next = numbers(11)
  for (let k = 0; k < 200; k++) {
    const p = [0, 1, 2].map(() => (next() - 0.5) * 60)
    assert.equal(nearestTriangle(treed, p, 12), nearestTriangle(plain, p, 12))
    const dab = { kind: 'sphere', centre: p, radius: 0.2 + 8 * next() }
    assert.deepEqual(pickTriangles(treed, dab), pickTriangles(plain, dab))
  }
  // On a corner several triangles are as near: the first of them in the mesh, either way.
  for (let t = 0; t < 200; t++) assert.equal(nearestTriangle(treed, [...plain.positions.slice(9 * t, 9 * t + 3)]), nearestTriangle(plain, [...plain.positions.slice(9 * t, 9 * t + 3)]))
  // The dabs of a stroke are those of each, joined.
  const parts = Array.from({ length: 30 }, (_, k) => ({ kind: 'sphere', centre: [20 * Math.cos(k / 5), 20 * Math.sin(k / 5), 0], radius: 3 }))
  const each = parts.map((p) => pickTriangles(plain, p))
  assert.deepEqual(pickTriangles(treed, { kind: 'many', op: 'or', parts }), Uint8Array.from(each[0], (_, t) => (each.some((m) => m[t]) ? 1 : 0)))
})

test('the search goes on from the selection before it, sent as a copy, and answers what one afresh does', () => {
  const lasso = screen(0.3)
  const dab = { kind: 'sphere', centre: [0, 0, 20], radius: 6 }
  const steps = [
    lasso,
    { kind: 'many', op: 'or', parts: [lasso, dab] },
    { kind: 'many', op: 'or', parts: [lasso, dab, screen(0.1, { through: true })] },
  ]
  steps.push({ kind: 'grow', of: steps[2], rings: 1 })
  steps.push({ kind: 'grow', of: steps[3], rings: 1 })
  steps.push({ kind: 'shrink', of: steps[4], rings: 1 })
  steps.push({ kind: 'many', op: 'or', parts: [steps[5]], invert: true })
  const plane = { point: [0, 0, 3], normal: [0, 0, 1] }
  let was = null
  for (const hidden of [null, { plane }]) {
    for (const s of steps) {
      // As a message between the page and its worker has it.
      const sent = structuredClone(s)
      was = selectOn(treed, sent, hidden, was)
      const afresh = pickTriangles(plain, s)
      assert.deepEqual(was.mask, afresh, s.kind)
      const seen = hidden ? pickTriangles(plain, { kind: 'many', op: 'or', parts: [s], shown: hidden }) : afresh
      assert.deepEqual(was.shown, seen)
      assert.equal(was.count, count(seen))
    }
  }
  const again = sameParts(structuredClone(steps[4]), steps[3])
  assert.equal(again.of, steps[3], 'the part counted already is known again')
})

test('a row of Grows on the mesh is one selection, gone on from ring by ring', () => {
  let row = screen(0.1)
  let nested = row
  let was = selectOn(treed, structuredClone(row), null, null)
  for (const kind of [...Array(50).fill('grow'), ...Array(20).fill('shrink'), ...Array(3).fill('grow')]) {
    row = resized(row, kind, { rings: 1 })
    nested = { kind, of: nested, rings: 1 }
    const old = was
    was = selectOn(treed, structuredClone(row), null, was)
    if (row.times > 1) assert.equal(was.sel.of, old.sel.of, 'gone on from')
  }
  assert.equal(row.times, 3)
  assert.deepEqual(was.mask, pickTriangles(plain, nested))
  assert.deepEqual(pickTriangles(plain, row), was.mask)
  assert.ok(count(was.mask) > 0 && count(was.mask) < plain.count, String(count(was.mask)))
  assert.equal(checkSelection(row, 0, 'triangles').times, 3)
})

test('a selection’s box, and the share of a large one a plane is fitted to', () => {
  const mask = new Uint8Array(plain.count).fill(1)
  const b = boxOf(plain, mask)
  assert.equal(b.count, plain.count)
  assert.deepEqual([b.size.min[2], b.size.max[0], b.size.size[1]], [-30, 40, 80])
  assert.deepEqual(boxOf(plain, new Uint8Array(plain.count)), { count: 0, size: null })
  assert.deepEqual(someOf(plain, mask, plain.count), plain.positions)
  const some = someOf(plain, mask, plain.count, 1000)
  assert.equal(some.length % 9, 0)
  assert.ok(some.length / 9 <= 1000 && some.length / 9 > 500 && some.slice(-9).some((v) => v), 'every eighth, none left empty')
})

test('a mesh’s file read: a binary STL, and nothing else', () => {
  const file = new ArrayBuffer(134)
  const v = new DataView(file)
  v.setUint32(80, 1, true)
  for (let k = 0; k < 9; k++) v.setFloat32(96 + 4 * k, k, true)
  assert.deepEqual([...stlTriangles(file)], [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.throws(() => stlTriangles(file.slice(0, 100)), /not a binary STL/)
})
