// SPDX-License-Identifier: AGPL-3.0-only
// Very many selections one on another (STUDIO.md W80): written as a row (public/clean/selectrow.js) they take the very
// points and triangles they take one inside another, and are neither refused nor worked out again from the first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSelection, countSet, goesBy, madeOf, selectionMask } from '../src/cloud/select.js'
import { Kept } from '../src/cloud/selectkept.js'
import { pickMesh, pickTriangles } from '../public/mesh/meshpick.js'
import { selectOn } from '../public/mesh/meshfind.js'
import { FOLD_AT, MOST_ROW, folded, stepsOf } from '../public/clean/selectrow.js'
import { resized } from '../public/clean/resized.js'
import { rng } from '../bench/shapes.js'

const r = rng(4)
const cloud = { count: 6000, positions: Float32Array.from({ length: 18000 }, () => r() * 40), scan: Uint8Array.from({ length: 6000 }, (_, i) => i % 2) }
// A flat sheet of squares, two triangles each.
const N = 40
const mesh = pickMesh(Float32Array.from(Array.from({ length: N * N * 2 }, (_, t) => {
  const [x, y] = [(t >> 1) % N, Math.floor(t / 2 / N)]
  return t % 2 ? [x + 1, y, 5, x + 1, y + 1, 5, x, y + 1, 5] : [x, y, 5, x + 1, y, 5, x, y + 1, 5]
}).flat()))

const others = (s) => ({ kind: 'many', op: 'or', parts: [s], invert: true })
const near = (k) => ({ kind: 'sphere', centre: [20 + 17 * Math.cos(k * 2.4), 20 + 17 * Math.sin(k * 2.4), 5], radius: 5 })
const box = (k) => ({ kind: 'box', min: [k % 37, 0, 0], max: [(k % 37) + 3, 40, 40] })

/** The k-th thing pressed, on the selection before it: added, taken away, grown, shrunk, turned round, some hidden. */
function pressed(sel, k, how) {
  switch (k % 9) {
    case 1:
    case 6:
      return { kind: 'many', op: 'and', parts: [sel, others(near(k))] }
    case 3:
      return resized(sel, 'grow', how)
    case 4:
      return resized(sel, k % 2 ? 'shrink' : 'grow', how)
    case 7:
      return k % 5 ? { kind: 'many', op: 'or', parts: [sel, { ...box(k), shown: { plane: { point: [0, 15, 0], normal: [0, 1, 0] } } }] } : others(sel)
    case 8:
      return k % 4 ? { kind: 'many', op: 'or', parts: [sel, near(k), box(k)] } : { kind: 'many', op: 'or', parts: [sel], shown: { plane: { point: [0, 0, 0], normal: [1, 0.2, 0] } } }
    default:
      return { kind: 'many', op: 'or', parts: [sel, near(k)] }
  }
}

/** The masks of `many` presses each worked out from the one before it by hand of the plain kinds, never deep. */
function stepByStep(first, many, how, maskOf, size) {
  const out = [maskOf(first)]
  for (let k = 1; k < many; k++) {
    // The one before stands in as nothing at all, and its points are joined in after.
    const { then } = stepsOf(pressed({ kind: 'all' }, k, how))
    const s = then.at(-1)
    let m = out.at(-1).slice()
    if (s.kind === 'many') {
      for (const p of s.parts) {
        const part = maskOf(p)
        for (let i = 0; i < size; i++) m[i] = s.op === 'and' ? m[i] & part[i] : m[i] | part[i]
      }
    } else m = how.grown(m, s)
    if (s.invert) for (let i = 0; i < size; i++) m[i] ^= 1
    if (s.shown) {
      const on = maskOf({ kind: 'all', shown: s.shown })
      for (let i = 0; i < size; i++) m[i] &= on[i]
    }
    out.push(m)
  }
  return out
}

test('hundreds of selections of points, one on another, take what each takes made on the one before', () => {
  const by = { by: 1.5 }
  const P = cloud.positions
  const grown = (m, { kind }) => {
    const want = kind === 'grow' ? 1 : 0
    return m.map((v, i) => {
      if (v === want) return v
      for (let j = 0; j < cloud.count; j++) if (m[j] === want && (P[3 * i] - P[3 * j]) ** 2 + (P[3 * i + 1] - P[3 * j + 1]) ** 2 + (P[3 * i + 2] - P[3 * j + 2]) ** 2 <= 2.25) return want
      return v
    })
  }
  const MANY = 330
  const want = stepByStep(near(0), MANY, { ...by, grown }, (s) => selectionMask(s, cloud), cloud.count)
  const kept = new Kept(cloud)
  let sel = near(0)
  let some = 0
  for (let k = 1; k < MANY; k++) {
    sel = folded(pressed(sel, k, by))
    assert.deepEqual(selectionMask(sel, cloud, kept), want[k], `press ${k}`)
    const n = countSet(want[k])
    some += n > 0 && n < cloud.count ? 1 : 0
  }
  assert.equal(sel.kind, 'row')
  assert.ok(some > MANY / 2, `${some} neither nothing nor all`)
  assert.deepEqual(selectionMask(sel, cloud), want.at(-1), 'and worked out whole')
  // Kept as a step and read back, it is the same; checked again, no other.
  const again = checkSelection(JSON.parse(JSON.stringify(sel)))
  assert.deepEqual(checkSelection(again), again)
  assert.deepEqual(selectionMask(again, cloud), want.at(-1))
  assert.ok(madeOf(sel, ['grow']) && !madeOf(sel, ['item']))
  assert.deepEqual(goesBy(folded(pressed({ ...sel, then: [...sel.then, { kind: 'many', op: 'or', parts: [{ kind: 'item', point: [1, 1, 1] }] }] }, 1, by))), ['normals'])
})

test('a step added to a long row is the one worked out', () => {
  const kept = new Kept(cloud)
  let sel = near(0)
  for (let k = 1; k < 200; k++) sel = folded(pressed(sel, k, { by: 1.5 }))
  const first = selectionMask(sel, cloud, kept)
  let asked = 0
  const watched = new Proxy(cloud.positions, { get: (P, i) => (typeof i === 'string' && /^\d+$/.test(i) ? (asked++, P[i]) : P[i]) })
  const next = folded({ kind: 'many', op: 'or', parts: [sel, box(3)] })
  const got = selectionMask(next, { ...cloud, positions: watched }, kept)
  assert.deepEqual(got, Uint8Array.from(first, (v, i) => v | selectionMask(box(3), cloud)[i]))
  assert.ok(asked <= 3 * cloud.count * 2, `the points were looked through once: ${asked} numbers read`)
})

test('hundreds of selections of triangles too, on the page and as the step that keeps them', () => {
  const rings = { rings: 1 }
  const grown = (m, s) => {
    const of = mesh.corners.of
    let out = m
    for (let n = 0; n < (s.rings ?? 1) * (s.times ?? 1); n++) {
      const want = s.kind === 'grow' ? 1 : 0
      const on = new Set()
      out.forEach((v, t) => v === want && [0, 1, 2].forEach((c) => on.add(of[3 * t + c])))
      out = out.map((v, t) => (v === want || [0, 1, 2].some((c) => on.has(of[3 * t + c])) ? want : v))
    }
    return out
  }
  const MANY = 400
  const want = stepByStep(near(0), MANY, { ...rings, grown }, (s) => pickTriangles(mesh, s), mesh.count)
  let sel = near(0)
  let was = null
  for (let k = 1; k < MANY; k++) {
    sel = folded(pressed(sel, k, rings))
    // As a message between the page and its worker has it.
    was = selectOn(mesh, structuredClone(sel), null, was)
    assert.deepEqual(was.mask, want[k], `press ${k}`)
  }
  assert.deepEqual(pickTriangles(mesh, checkSelection(sel, 0, 'triangles')), want.at(-1))
})

test('thousands are a row on a row, still to be sent, kept and read; a row that is none is refused', () => {
  let sel = near(0)
  const MANY = 5000
  for (let k = 1; k < MANY; k++) sel = folded(k % 2 ? { kind: 'many', op: 'or', parts: [sel, near(k)] } : { kind: 'many', op: 'and', parts: [sel, others(near(k))] })
  let deep = 0
  let steps = 0
  for (let s = sel; s.kind === 'row'; s = s.of) {
    deep++
    steps += s.then.length
    assert.ok(s.then.length <= MOST_ROW)
  }
  assert.equal(steps, MANY - 1)
  assert.equal(deep, 5)
  const sent = structuredClone(JSON.parse(JSON.stringify(sel)))
  assert.equal(countSet(selectionMask(sent, cloud)), countSet(selectionMask(sel, cloud)))
  // Few are left as they are.
  let few = near(0)
  for (let k = 1; k <= FOLD_AT; k++) few = { kind: 'many', op: 'or', parts: [few, near(k)] }
  assert.equal(folded(few), few)
  assert.equal(folded(null), null)
  const row = (then) => ({ kind: 'row', of: { kind: 'all' }, then })
  assert.throws(() => checkSelection(row([])), /1 to 1000 steps/)
  assert.throws(() => checkSelection(row([{ kind: 'box', min: [0, 0, 0], max: [1, 1, 1] }])), /steps are each/)
  assert.throws(() => checkSelection(row([{ kind: 'many' }])), /steps are each/)
  assert.throws(() => checkSelection(row([null])), /steps are each/)
  assert.throws(() => checkSelection(row([{ kind: 'grow', by: 90 }])), /at most 50 mm/)
  assert.throws(() => checkSelection({ kind: 'row', of: null, then: [{ kind: 'grow', by: 1 }] }), /selection is needed/)
})
