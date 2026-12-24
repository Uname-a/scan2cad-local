// SPDX-License-Identifier: AGPL-3.0-only
// What is like the place clicked (CLEANUP.md K86): by colour, intensity,
// roughness and the way it faces, joined to the click or not; the same with
// what was kept from the click before as without.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labOf } from '../src/cloud/alike.js'
import { checkSelection, countSet, goesBy, selectionMask } from '../src/cloud/select.js'
import { Kept } from '../src/cloud/selectkept.js'

/** The same numbers every time. */
function dice(seed) {
  let a = seed
  return () => {
    a = (a * 1103515245 + 12345) % 2147483648
    return a / 2147483648
  }
}

/** A block 40 × 40 × 10 mm, its top and one side: x under 20 red, over it grey, with a red patch off by itself at x 32 … 38; the grey half rough. */
function block() {
  const r = dice(7)
  const g = () => (r() + r() + r() + r() - 2) / 1.2
  const out = { positions: [], normals: [], colors: [], intensity: [], where: [] }
  const add = (p, n, red, rough, where) => {
    const by = (rough ? 0.12 : 0.01) * g()
    out.positions.push(...p.map((x, a) => x + n[a] * by))
    out.normals.push(...n.map((x) => x + 0.05 * g()))
    for (const c of red ? [180, 40, 35] : [128, 128, 130]) out.colors.push(Math.round(c + 8 * g()))
    out.intensity.push((red ? 900 : 300) + 30 * g())
    out.where.push(where)
  }
  for (let x = 0.2; x < 40; x += 0.4) {
    for (let y = 0.2; y < 40; y += 0.4) {
      const patch = x > 32 && x < 38 && y > 17 && y < 23
      add([x, y, 10], [0, 0, 1], x < 20 || patch, x > 20, patch ? 'patch' : x < 20 ? 'red' : 'grey')
    }
    for (let z = 0.2; z < 10; z += 0.4) add([x, 0, z], [0, -1, 0], x < 20, x > 20, x < 20 ? 'red side' : 'grey side')
  }
  const { where } = out
  return { where, cloud: { count: where.length, positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), colors: Uint8Array.from(out.colors), intensity: Float32Array.from(out.intensity) } }
}
const { cloud, where } = block()
/** Of the points of each of these places, the share selected. */
const share = (mask, name) => {
  let [n, k] = [0, 0]
  where.forEach((w, i) => {
    if (w !== name) return
    n++
    k += mask[i]
  })
  return k / n
}

test('by colour: the red joined to the click, its side too, and not the patch by itself; with joined off, that too', () => {
  const sel = { kind: 'alike', point: [8, 20, 10], by: 'colour', within: 20 }
  const m = selectionMask(sel, cloud)
  for (const w of ['red', 'red side']) assert.ok(share(m, w) > 0.98, `${w} ${share(m, w)}`)
  for (const w of ['grey', 'grey side', 'patch']) assert.ok(share(m, w) < 0.01, `${w} ${share(m, w)}`)
  const all = selectionMask({ ...sel, joined: false }, cloud)
  assert.ok(share(all, 'patch') > 0.95)
  assert.ok(share(all, 'grey') < 0.01)
})

test('by intensity, by roughness and by the way it faces', () => {
  const bright = selectionMask({ kind: 'alike', point: [8, 20, 10], by: 'intensity', within: 20 }, cloud)
  assert.ok(share(bright, 'red') > 0.98 && share(bright, 'grey') < 0.02)
  const rough = selectionMask({ kind: 'alike', point: [30, 30, 10], by: 'rough', within: 100 }, cloud)
  assert.ok(share(rough, 'grey') > 0.9, String(share(rough, 'grey')))
  assert.ok(share(rough, 'red') < 0.05, String(share(rough, 'red')))
  const top = selectionMask({ kind: 'alike', point: [8, 20, 10], by: 'facing', within: 20 }, cloud)
  for (const w of ['red', 'grey', 'patch']) assert.ok(share(top, w) > 0.98)
  for (const w of ['red side', 'grey side']) assert.ok(share(top, w) < 0.02, `${w} ${share(top, w)}`)
  // With no normals of its own, by the points' planes: an edge is then met up to four points late (1.6 of the side's 10 mm).
  const bare = selectionMask({ kind: 'alike', point: [8, 20, 10], by: 'facing', within: 20 }, { ...cloud, normals: undefined })
  assert.ok(share(bare, 'red') > 0.95 && share(bare, 'red side') < 0.2, `${share(bare, 'red')} ${share(bare, 'red side')}`)
})

test('kept from the click before, the same points; what it goes by is said; what it cannot be is refused', () => {
  const kept = new Kept(cloud)
  for (const within of [10, 25, 60]) {
    const sel = { kind: 'alike', point: [30, 5, 10], by: 'colour', within }
    assert.deepEqual(selectionMask(sel, cloud, kept), selectionMask(sel, cloud))
  }
  assert.deepEqual(goesBy({ kind: 'many', parts: [{ kind: 'item' }, { kind: 'grow', of: { kind: 'alike', by: 'colour' } }] }).sort(), ['colors', 'normals'])
  assert.throws(() => checkSelection({ kind: 'alike', point: [0, 0, 0], by: 'taste' }), /Alike by/)
  assert.throws(() => checkSelection({ kind: 'alike', point: [0, 0, 0], by: 'facing', within: 200 }), /within/)
  assert.throws(() => checkSelection({ kind: 'alike', point: [0, 0, 0], by: 'facing' }, 0, 'triangles'), /triangles/)
  assert.throws(() => selectionMask({ kind: 'alike', point: [0, 0, 0], by: 'colour' }, { ...cloud, colors: undefined }), /no colour/)
  // Far from any point: nothing.
  assert.equal(countSet(selectionMask({ kind: 'alike', point: [500, 0, 0], by: 'colour' }, cloud)), 0)
  const [l, a, b] = labOf(255, 255, 255)
  assert.ok(Math.abs(l - 100) < 0.1 && Math.hypot(a, b) < 0.1)
})
