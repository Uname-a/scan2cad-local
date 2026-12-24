// SPDX-License-Identifier: AGPL-3.0-only
// A selection of points gone on from the one before it (cloud/selectkept.js, growmask.js, selectsession.js) takes the
// very points the whole of it worked out from its first shape does; and the page asks for one at a time, of those
// pressed meanwhile the last (public/clean/lastonly.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addStep, cleanDir, previewSelection, readState, replay, resultFile, viewOf } from '../src/cloud/clean.js'
import { Grid } from '../src/cloud/grid.js'
import { itemMask } from '../src/cloud/item.js'
import { checkSelection, countSet, selectionMask } from '../src/cloud/select.js'
import { Kept, tooLarge } from '../src/cloud/selectkept.js'
import { SelectSession } from '../src/cloud/selectsession.js'
import { readCloud, writeCloud } from '../src/cloud/store.js'
import { LastOnly, bytesOf } from '../public/clean/lastonly.js'
import { MOST_TIMES, resized } from '../public/clean/resized.js'
import { rng } from '../bench/shapes.js'

/** Two boxes' skins and a ball, scattered a little, in two scans, with specks about them; or, even, on a whole grid. */
function cloudOf(seed, { even = false, normals = false } = {}) {
  const r = rng(seed)
  const P = []
  const N = []
  const S = []
  const put = (p, n, k) => {
    P.push(...(even ? p.map(Math.round) : p.map((v) => v + r.gauss() * 0.03)))
    N.push(...n)
    S.push(k)
  }
  for (const [at, w, k] of [[[0, 0, 0], 14, 0], [[24, 3, 1], 9, 1]]) for (let a = 0; a < 3; a++) for (const side of [0, 1]) for (let i = 0; i < 9 * w; i++) {
    const p = [r() * w, r() * w, r() * w]
    p[a] = side * w
    const n = [0, 0, 0]
    n[a] = side ? 1 : -1
    put(p.map((v, q) => v + at[q]), n, k)
  }
  for (let i = 0; i < 900; i++) {
    const n = [r.gauss(), r.gauss(), r.gauss()]
    const l = Math.hypot(...n)
    put(n.map((v, q) => (v / l) * 5 + [7, 7, 30][q]), n.map((v) => v / l), 1)
  }
  for (let i = 0; i < 60; i++) put([r() * 60 - 10, r() * 40 - 10, r() * 50 - 5], [0, 0, 1], i % 2)
  return { count: S.length, positions: Float32Array.from(P), scan: Uint8Array.from(S), ...(normals ? { normals: Float32Array.from(N) } : {}) }
}

/** Grown and shrunk as before growmask.js: each point's neighbours asked of the grid. */
function byEveryPoint(cloud, of, by, want) {
  const P = cloud.positions
  const g = new Grid(P, cloud.count, by)
  return of.map((v, i) => {
    let hit = v === want
    if (!hit) g.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], by, (j) => (of[j] === want ? !(hit = true) : undefined))
    return hit ? want : 1 - want
  })
}

/** The old way whole: a selection's points from its parts, every point asked. done: the parts worked out this way before. */
function oldWay(sel, cloud, done) {
  const key = JSON.stringify(sel)
  if (!done.has(key)) done.set(key, afresh(sel, cloud, done))
  return done.get(key)
}
function afresh(sel, cloud, done) {
  let mask
  if (sel.kind === 'grow' || sel.kind === 'shrink') mask = byEveryPoint(cloud, oldWay(sel.of, cloud, done), sel.by, sel.kind === 'grow' ? 1 : 0)
  else if (sel.kind === 'item') mask = itemMask(cloud, sel.point).mask
  else if (sel.kind === 'many') mask = sel.parts.map((p) => oldWay(p, cloud, done)).reduce((a, b) => a.map((v, i) => (sel.op === 'and' ? v & b[i] : v | b[i])))
  else return selectionMask(sel, cloud)
  if (sel.invert) mask = mask.map((v) => v ^ 1)
  if (sel.shown) {
    const on = selectionMask({ kind: 'all', shown: sel.shown }, cloud)
    mask = mask.map((v, i) => v & on[i])
  }
  return mask
}

const matrix = [1 / 40, 0, 0, 0, 0, 1 / 40, 0, 0, 0, 0, -1 / 100, 0, 0, 0, 0, 1]
const rect = { kind: 'screen', shape: 'rect', points: [[0.1, 0], [0.7, 0.4]], matrix, through: false, viewport: [800, 700] }
const lasso = { kind: 'screen', shape: 'polygon', points: Array.from({ length: 40 }, (_, i) => [0.2 + 0.3 * Math.cos(i / 6.4), 0.2 + 0.2 * Math.sin(i / 6.4)]), matrix, through: true }
const others = (s) => ({ kind: 'many', op: 'or', parts: [s], invert: true })
const grow = (of, by = 1.2) => ({ kind: 'grow', of, by })
const shrink = (of, by = 1.2) => ({ kind: 'shrink', of, by })

/** The steps of the page in a row, each made from the one before. */
function stepsOf(cloud, shown) {
  const on = (s) => (shown ? { ...s, shown } : s)
  const item = (i) => on({ kind: 'item', point: [...cloud.positions.subarray(3 * i, 3 * i + 3)] })
  const out = [item(3)]
  const go = (fn) => out.push(fn(out.at(-1)))
  go(grow)
  go(grow)
  go(shrink)
  go((s) => ({ kind: 'many', op: 'or', parts: [s, on(rect)] }))
  go(others)
  go((s) => s.parts[0])
  go((s) => ({ ...s, parts: [...s.parts, on(lasso)] }))
  go((s) => ({ ...s, parts: [...s.parts, item(2100), on({ kind: 'sphere', centre: [7, 7, 30], radius: 4 })] }))
  go((s) => ({ kind: 'many', op: 'and', parts: [s, others(on({ kind: 'box', min: [0, 0, 0], max: [6, 20, 60] }))] }))
  go(shrink)
  go((s) => grow(s, 2))
  go((s) => grow(grow(grow(s))))
  // Taken back to an earlier one, and gone on from there another way.
  out.push(shrink(shrink(out[2])))
  go(others)
  go(shrink)
  return out
}

test('gone on from the one before, a selection takes the very points it takes worked out whole', () => {
  let some = 0
  for (const [seed, how] of [[1, {}], [2, { normals: true }], [3, { even: true }]]) {
    const cloud = cloudOf(seed, how)
    const done = new Map()
    for (const shown of [null, { scans: [1] }, { plane: { point: [0, 0, 8], normal: [0, 0.2, 1] } }]) {
      const kept = new Kept(cloud)
      // And with room for next to nothing, everything let go again and again.
      const room = new Kept(cloud).bytes + 3 * cloud.count
      const tight = new Kept(cloud, room)
      stepsOf(cloud, shown).forEach((step, k) => {
        // As the page sends it: with something hidden now, the whole of it on what is shown.
        const sel = checkSelection(shown ? { kind: 'many', op: 'or', parts: [step], shown } : step)
        const want = oldWay(sel, cloud, done)
        some += countSet(want) > 0 && countSet(want) < cloud.count ? 1 : 0
        for (const [name, by] of [['kept', kept], ...(k % 4 ? [] : [['tight', tight]]), ...(k === 13 ? [['whole', null]] : [])]) assert.deepEqual(selectionMask(sel, cloud, by), want, `cloud ${seed}, ${JSON.stringify(shown)}, step ${k}, ${name}`)
      })
      assert.ok(tight.bytes <= room, 'let go')
    }
  }
  assert.ok(some > 100, `${some} selections neither nothing nor all`)
})

test('a row of Grows and Shrinks is one selection, however long, and takes what each made round the one before takes', () => {
  const cloud = cloudOf(1)
  const kept = new Kept(cloud)
  let row = { kind: 'sphere', centre: [0, 0, 14], radius: 5 }
  let nested = checkSelection(row)
  let want = selectionMask(row, cloud)
  // As pressed: many of one, some of the other, back and forth, and by another distance.
  const presses = [...Array(9).fill(['grow', 1.8]), ...Array(3).fill(['shrink', 1.8]), ['grow', 1.8], ['shrink', 1.8], ...Array(60).fill(['grow', 1.8]), ['grow', 0.7]]
  let changed = 0
  presses.forEach(([kind, by], k) => {
    const before = countSet(want)
    row = resized(row, kind, { by })
    nested = { kind, of: nested, by }
    want = byEveryPoint(cloud, want, by, kind === 'grow' ? 1 : 0)
    changed += countSet(want) !== before ? 1 : 0
    assert.deepEqual(selectionMask(row, cloud, kept), want, `press ${k}`)
    if (k % 20 === 0) assert.deepEqual(selectionMask(nested, cloud), want)
  })
  assert.deepEqual(selectionMask(row, cloud), want, 'and worked out whole')
  assert.ok(changed > 14 && countSet(want) > 100 && countSet(want) < cloud.count, `${changed} of the presses changed it, to ${countSet(want)} of ${cloud.count}`)
  let deep = 0
  for (let s = row; s.of; s = s.of) deep++
  assert.equal(deep, 6)
  // Turned round, or only what is shown of it, is not grown on in place.
  for (const s of [{ ...row, invert: true }, { ...row, shown: { scans: [0] } }]) assert.equal(resized(s, 'grow', { by: 0.7 }).of, s)
  for (const s of [{ ...row, times: 9, invert: true }, { ...row, times: 9, shown: { scans: [0] } }]) assert.deepEqual(selectionMask(s, cloud, kept), selectionMask(s, cloud))
  // Pressed on and on: over once all of it is taken, past what one says as well.
  for (let k = 0; k < MOST_TIMES + 5; k++) row = resized(row, 'grow', { by: 3 })
  assert.equal(row.of.times, MOST_TIMES)
  assert.equal(row.times, 5)
  const all = selectionMask(row, cloud, kept)
  assert.ok(countSet(all) > countSet(want), 'and more is reached by more')
  assert.throws(() => checkSelection({ ...row, times: 1.5 }), /1 to 1000 times/)
})

test('made of very many kinds of step it is taken, however many (W80); the words where it is not say what to do', () => {
  const cloud = cloudOf(1)
  let s = { kind: 'box', min: [0, 0, 0], max: [9, 9, 9] }
  const more = () => (s = { kind: 'many', op: 'and', parts: [{ kind: 'many', op: 'or', parts: [s, rect] }, others(lasso)] })
  for (let k = 0; k < 99; k++) more()
  assert.ok(countSet(selectionMask(s, cloud)) > 0)
  for (let k = 0; k < 200; k++) more()
  assert.ok(countSet(selectionMask(s, cloud)) > 0)
  // Not one on another, but each inside the shape joined to the next: nothing the page makes.
  for (let k = 0; k < 210; k++) s = { kind: 'many', op: 'or', parts: [rect, s] }
  assert.throws(() => checkSelection(s), /too many steps.*clear it, and go on from there/)
})

test('points exactly the distance apart are reached, by any width of cell', () => {
  const cloud = cloudOf(5, { even: true })
  for (const by of [1, 2, 3, 0.5, 7]) for (const kind of ['grow', 'shrink']) {
    const of = { kind: 'box', min: [-20, -20, -20], max: [9, 20, 60] }
    assert.deepEqual(selectionMask({ kind, of, by }, cloud), byEveryPoint(cloud, selectionMask(of, cloud), by, kind === 'grow' ? 1 : 0), `${kind} by ${by}`)
  }
})

test('a cleanup’s cloud is held between selections, read again when it changes, and let go', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-select-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-select-'))
  try {
    for (const [d, seed] of [[dir, 1], [other, 2]]) {
      fs.mkdirSync(cleanDir(d), { recursive: true })
      writeCloud(resultFile(d), cloudOf(seed), {})
    }
    const s = new SelectSession({ restMs: 150 })
    const same = async (d, selection, box = null) => assert.deepEqual(await s.select(d, { selection, first: 1000, box }), previewSelection(d, selection, 1000, box))
    assert.equal(s.held, false)
    const [item, grown, more] = stepsOf(cloudOf(1), null)
    assert.equal(await s.prepare(dir, 1.2), true)
    await same(dir, item)
    // Asked together: the plain shape has a worker of its own, the others take their turn; one given up is not answered.
    const stop = new AbortController()
    const gone = assert.rejects(Promise.all([s.select(dir, { selection: grown, first: 10, box: null }), s.select(dir, { selection: more, first: 10, box: null }, { signal: stop.signal })]), /Cancelled/)
    stop.abort()
    await Promise.all([gone, same(dir, rect), same(dir, grown, { min: [0, 0, 0], max: [14, 14, 3] })])
    // A refusal is of that one alone.
    await assert.rejects(s.select(dir, { selection: { kind: 'blob' }, first: 10, box: null }), /Not a kind of selection/)
    await same(dir, more)
    writeCloud(resultFile(dir), cloudOf(4), {})
    await same(dir, more)
    // Another cleanup takes its place; the one asked before is still answered.
    await Promise.all([same(dir, grown), same(other, grown)])
    assert.equal(s.held, true)
    await new Promise((r) => setTimeout(r, 400))
    assert.equal(s.held, false, 'let go after a rest')
    await same(other, more)
    s.close()
    assert.equal(s.held, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(other, { recursive: true, force: true })
  }
})

/** A box's skin and a strip off its foot whose normals go on from its side's: held one by them, folded without them. */
function stripped(seed = 6) {
  const r = rng(seed)
  const P = []
  const N = []
  const put = (x, y, z, n) => {
    P.push(x + r.gauss() * 0.02, y + r.gauss() * 0.02, z + r.gauss() * 0.02)
    N.push(...n)
  }
  for (let a = -10; a <= 10; a += 0.4) {
    for (let b = -10; b <= 10; b += 0.4) put(a, b, 15, [0, 0, 1])
    for (let z = 0; z < 15; z += 0.4) for (const s of [-1, 1]) {
      put(s * 10, a, z, [s, 0, 0])
      put(a, s * 10, z, [0, s, 0])
    }
    if (Math.abs(a) < 8) for (let x = 10.2; x < 40 - 4 * r(); x += 0.4) put(x, a, 0, [1, 0, 0])
  }
  const count = P.length / 3
  return { count, positions: Float32Array.from(P), normals: Float32Array.from(N), scan: new Uint8Array(count) }
}

test('what the view shows and counts is what the step takes, on a cloud with normals', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-select-'))
  const s = new SelectSession()
  try {
    fs.mkdirSync(cleanDir(dir), { recursive: true })
    const cloud = stripped()
    writeCloud(resultFile(dir), cloud, {})
    const item = { kind: 'item', point: [0, 0, 15] }
    const bare = countSet(selectionMask(item, { ...cloud, normals: null }))
    assert.notEqual(countSet(selectionMask(item, cloud)), bare, 'the normals make the difference here')
    // A shape first: the cloud is held without its normals until an Item asks for them.
    for (const selection of [rect, item, grow(item), { kind: 'many', op: 'or', parts: [rect, item], invert: true }]) {
      const want = selectionMask(selection, cloud)
      for (const [how, got] of [['held', await s.select(dir, { selection, first: Infinity, box: null })], ['afresh', previewSelection(dir, selection, Infinity)]]) {
        assert.deepEqual(got.first, want, `${selection.kind}, ${how}`)
        assert.equal(got.count, countSet(want))
      }
    }
    // And by the step itself.
    const shown = await s.select(dir, { selection: item, first: Infinity, box: null })
    const { state } = addStep(readState(dir), { op: 'delete', params: { selection: item } })
    replay(dir, state, { from: { current: { steps: [] }, step: state.steps[0] } })
    const left = readCloud(resultFile(dir))
    assert.equal(left.count, cloud.count - shown.count)
    const stay = Array.from({ length: cloud.count }, (_, i) => i).filter((i) => !shown.first[i])
    assert.deepEqual([...left.positions], stay.flatMap((i) => [...cloud.positions.subarray(3 * i, 3 * i + 3)]))
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pressed while one is worked out: one question more, for the last of them, and no old answer', async () => {
  const runs = []
  const ask = new LastOnly((what, signal) => new Promise((resolve, reject) => runs.push({ what, signal, resolve, reject })))
  const turn = () => new Promise((r) => setTimeout(r, 0))
  const grows = [1, 2, 3, 4, 5].map((n) => ask.ask(n))
  assert.deepEqual(runs.map((r) => r.what), [1])
  runs[0].resolve('one')
  await turn()
  assert.deepEqual(runs.map((r) => r.what), [1, 5], 'the four pressed meanwhile are one')
  runs[1].resolve('five')
  assert.deepEqual(await Promise.all(grows), [null, null, null, null, 'five'])
  // An error counts only for the last one asked.
  const [a, b] = [ask.ask(6), ask.ask(7)]
  runs[2].reject(new Error('old'))
  assert.equal(await a, null)
  await turn()
  runs[3].reject(new Error('refused'))
  await assert.rejects(b, /refused/)
  // Let go: the one running is given up, and the next does not wait for it.
  const c = ask.ask(8)
  ask.drop()
  assert.equal(await c, null)
  assert.ok(runs[4].signal.aborted)
  const d = ask.ask(9)
  assert.equal(runs.at(-1).what, 9)
  runs[4].resolve('late')
  await turn()
  // Of another cleanup: nor does that.
  const e = ask.ask(10, 'another')
  assert.equal(await d, null)
  runs.at(-1).resolve('ten')
  assert.equal(await e, 'ten')
  assert.deepEqual(bytesOf(Buffer.from([0, 1, 255]).toString('base64')), Uint8Array.of(0, 1, 255))
})

test('a scan too large for all a selection goes on from is known by its points, and the page is told', () => {
  assert.equal(tooLarge(2_880_632, true), false)
  assert.equal(tooLarge(11_400_000, true), false)
  assert.equal(tooLarge(11_600_000, true), true)
  assert.equal(tooLarge(11_600_000, false), false)
  assert.equal(tooLarge(14_000_000, false), true)
  const state = { steps: [], undo: [], redo: [], scans: [{ normals: true }], current: { count: 12_000_000 } }
  assert.equal(viewOf(state).large, true)
  assert.equal(viewOf({ ...state, current: null }).large, false)
})
