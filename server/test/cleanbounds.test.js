// SPDX-License-Identifier: AGPL-3.0-only
// The work a cleanup's step can make is bounded, and what the page asks for can be stopped (AUDIT-2026-11-30 C1): the
// same points as testing each one, in a time that does not run away; a stopped or endless request lets the cleanup go.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Nearby } from '../src/cloud/nearby.js'
import { Grid } from '../src/cloud/grid.js'
import { strayPoints } from '../src/cloud/filters.js'
import { Reach } from '../src/cloud/growmask.js'
import { components } from '../src/cloud/clusters.js'
import { OPS } from '../src/cloud/ops.js'
import { apart, givenUp, limitFor } from '../src/cloud/work.js'
import { CleanWork } from '../src/cloud/cleanwork.js'
import { CleanJobs } from '../src/cloud/cleanjobs.js'
import { SelectSession } from '../src/cloud/selectsession.js'
import { importScans, readState, replay, resultFile, scanFile, writeState } from '../src/cloud/clean.js'
import { readCloud, writeCloud } from '../src/cloud/store.js'
import { initStop, workOf } from '../public/clean/stopwork.js'

/** Numbers 0…1, the same each run. */
const random = (s) => () => (s = (s * 48271) % 2147483647) / 2147483647

/** Two sheets L mm wide, far (mm) apart, n points in all. */
function sheets(n, L, far, seed = 5) {
  const rnd = random(seed)
  const P = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) P.set([rnd() * L, rnd() * L, (i % 2) * far + rnd() * 0.02], 3 * i)
  return { positions: P, count: n }
}
const d2 = (P, i, j) => (P[3 * i] - P[3 * j]) ** 2 + (P[3 * i + 1] - P[3 * j + 1]) ** 2 + (P[3 * i + 2] - P[3 * j + 2]) ** 2
const timed = (fn) => {
  const t = performance.now()
  const r = fn()
  return [r, performance.now() - t]
}
const settled = () => new Promise((go) => setImmediate(go))

test('how many points lie within a distance: as counted one by one, repeated points too', () => {
  const { positions: P, count: n } = sheets(3000, 40, 9)
  for (let i = 0; i < 300; i++) P.copyWithin(3 * i, 0, 3)
  const tree = new Nearby(P.slice())
  for (let k = 0; k < 60; k++) {
    const [r, i] = [[0.01, 1, 6, 30, 90][k % 5], (k * 97) % n]
    const [x, y, z] = [P[3 * i] + (k % 3) * 20, P[3 * i + 1], P[3 * i + 2]]
    let c = 0
    for (let j = 0; j < n; j++) if ((P[3 * j] - x) ** 2 + (P[3 * j + 1] - y) ** 2 + (P[3 * j + 2] - z) ** 2 <= r * r) c++
    assert.equal(tree.count(x, y, z, r), c)
    assert.equal(tree.count(x, y, z, r, 7), Math.min(c, 7))
    assert.equal(tree.any(x, y, z, r), c > 0)
  }
  assert.equal(new Nearby(new Float32Array(0)).any(0, 0, 0, 1), false)
})

test('a grid searched far wider than its cells: the same points, and no more work than the cloud has', () => {
  const { positions: P, count: n } = sheets(2000, 20, 5)
  const grid = new Grid(P, n, 0.05)
  const got = []
  const [, ms] = timed(() => {
    for (let k = 0; k < 20; k++) grid.near(P[3 * k], P[3 * k + 1], P[3 * k + 2], k < 10 ? 50 : 8, (j) => void got.push(j))
  })
  let want = 0
  for (let k = 0; k < 20; k++) for (let j = 0; j < n; j++) if (d2(P, k, j) <= (k < 10 ? 50 : 8) ** 2) want++
  assert.equal(got.length, want)
  assert.ok(ms < 1500, `${Math.round(ms)} ms`)
  // Points a billion cells apart: found where they are.
  const far = new Grid(Float32Array.from([0, 0, 0, 1e7, 0, 0, 1e7, 1, 0]), 3, 1e-4)
  const near = []
  far.near(1e7, 0, 0, 2, (j) => void near.push(j))
  assert.deepEqual(near.sort(), [1, 2])
})

test('stray points by a radius many times the spacing: the ones counting finds, in seconds', () => {
  const few = sheets(4000, 60, 30)
  few.positions.set([500, 500, 500, 501, 500, 500], 0)
  const { mask } = strayPoints(few, { sigma: 1e6, radius: 20, minNeighbours: 5 })
  for (let i = 0; i < few.count; i++) {
    let c = -1
    for (let j = 0; j < few.count && c < 5; j++) if (d2(few.positions, i, j) <= 400) c++
    assert.equal(mask[i], c < 5 ? 1 : 0)
  }
  const [r, ms] = timed(() => strayPoints(sheets(60000, 200, 40), { radius: 50, minNeighbours: 200 }))
  assert.equal(r.mask.length, 60000)
  assert.ok(ms < 20000, `${Math.round(ms)} ms`)
})

test('grown and shrunk by a distance many times the spacing: the ones testing each finds, in a moment', () => {
  // Two sheets a little further apart than the distance: every point of one was tested against thousands of the other.
  const big = sheets(200000, 200, 50.5)
  const mask = Uint8Array.from({ length: big.count }, (_, i) => (i % 2 || big.positions[3 * i] < 10 ? 1 : 0))
  // Sorted beforehand: the sorting is the same whatever the distance.
  const reach = new Reach(big.positions, big.count, 50)
  for (const want of [1, 0]) {
    const out = new Uint8Array(big.count)
    const [, ms] = timed(() => reach.spread(mask, want, out))
    const others = []
    for (let i = 0; i < big.count; i++) if (mask[i] === want) others.push(i)
    for (let i = 7; i < big.count; i += 6007) if (mask[i] !== want) assert.equal(out[i], others.some((j) => d2(big.positions, i, j) <= 2500) ? want : 1 - want)
    assert.ok(ms < 1500, `${Math.round(ms)} ms`)
  }
})

test('pieces told apart by a gap many times the spacing: one where they are within it, two where not', () => {
  for (const [far, sizes] of [[51, [100000, 100000]], [49.9, [200000]]]) {
    const [r, ms] = timed(() => components(sheets(200000, 60, far), 50))
    assert.deepEqual([...r.sizes], sizes)
    assert.ok(ms < 4000, `${Math.round(ms)} ms`)
  }
})

test('scaled to nothing or to miles: refused, said plainly; an ordinary scale and one undone are not', () => {
  const scaled = (cloud, x) => OPS.scale.apply(cloud, OPS.scale.check({ factor: x }))
  const cloud = sheets(50, 100, 5)
  assert.ok(scaled(cloud, 0.001).cloud.count)
  const small = scaled(cloud, 0.001).cloud
  assert.throws(() => scaled(small, 0.001), /mm across: a cleanup works on scans from 0\.01 mm to 10 km/)
  assert.ok(scaled(small, 1000).cloud.count)
  assert.throws(() => scaled(scaled(cloud, 1000).cloud, 1000), /10 km/)
})

/** A cleanup of one sheet's points in a scratch folder. */
function cleanup(t, n = 3000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-bounds-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  fs.mkdirSync(path.join(dir, 'out'))
  const { positions: P } = sheets(n, 20, 0)
  const file = path.join(dir, 'part.xyz')
  fs.writeFileSync(file, Array.from({ length: n }, (_, i) => `${P[3 * i]} ${P[3 * i + 1]} ${P[3 * i + 2]}`).join('\n'))
  writeState(dir, { ...readState(dir), scans: importScans(dir, [file], { units: 'mm' }) })
  const said = []
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'part' }), dirOf: () => dir, log: (_, l) => said.push(l) })
  // No picture for the list, a worker of its own.
  clean.pictures = { file: () => Promise.reject(new Error('none')) }
  return { dir, clean, said }
}
const half = { op: 'delete', params: { selection: { kind: 'box', min: [-1, -1, -1], max: [10, 21, 1] } } }

test('marker sizes a markers step would not take: refused before any looking', (t) => {
  const { clean, dir } = cleanup(t)
  clean.work = new CleanWork({ run: () => assert.fail('looked') })
  for (const bad of [{ sizes: [1e-6] }, { sizes: Array(9).fill(6) }, { sizes: 'all' }, { find: ['luck'] }]) assert.throws(() => clean.analyse('j', 'dots', bad), /Marker sizes|Find them by/)
  // By their markers, two scans of the same points.
  const cloud = readCloud(scanFile(dir, 0))
  writeCloud(scanFile(dir, 1), cloud)
  const one = readState(dir)
  const state = { ...one, scans: [one.scans[0], { ...one.scans[0], k: 1 }] }
  state.current = replay(dir, state)
  writeState(dir, state)
  assert.throws(() => clean.align('j', { how: 'markers', sizes: [1e-6] }), /Marker sizes/)
})

test('one worker a cleanup at a time, another cleanup beside it; given up in the line, it is never begun', async () => {
  const begun = []
  const end = {}
  const work = new CleanWork({ run: (task) => (begun.push(task), new Promise((go) => (end[task] = go))) })
  const a = work.ask('x', 'a', {})
  const b = work.ask('x', 'b', {})
  const gone = new AbortController()
  const c = work.ask('x', 'c', {}, { signal: gone.signal })
  const d = work.ask('y', 'd', {})
  assert.deepEqual(begun, ['a', 'd'])
  gone.abort()
  await assert.rejects(c, { code: 'cancelled' })
  end.a(1)
  assert.equal(await a, 1)
  await settled()
  assert.deepEqual(begun, ['a', 'd', 'b'])
  end.b(2)
  end.d(4)
  assert.deepEqual(await Promise.all([b, d]), [2, 4])
  assert.equal(work.stop('x'), false)
})

test('a step stopped: said so, the cleanup as it was, and the next one played', async (t) => {
  const { dir, clean, said } = cleanup(t)
  await clean.change('j', (s) => s)
  const before = fs.readFileSync(path.join(dir, 'clean', 'clean.json'), 'utf8')
  const step = clean.addStep('j', half)
  const waits = clean.points('j')
  const both = Promise.all([assert.rejects(step, { code: 'stopped', status: 409, message: 'Stopped. The cleanup is as it was before.' }), assert.rejects(waits, { code: 'stopped' })])
  while (!clean.stop('j').stopped) await settled()
  // The points had their turn asked for first: stopped both, whichever was going.
  while (clean.locks.size) {
    clean.stop('j')
    await settled()
  }
  await both
  assert.equal(fs.readFileSync(path.join(dir, 'clean', 'clean.json'), 'utf8'), before)
  assert.equal(clean.view('j').ready, true)
  assert.equal(clean.view('j').steps.length, 0)
  assert.match(said.join('\n'), /Stopped by you/)
  assert.deepEqual(clean.stop('j'), { stopped: false })
  assert.ok((await clean.addStep('j', half)).current.count < 3000)
})

test('a request that never gets further is stopped by itself, said why, and lets the cleanup go', async (t) => {
  const { clean } = cleanup(t)
  // Its time a thousandth of a second: none is done in that.
  clean.work = new CleanWork({ run: (task, args, o) => apart(task, args, { ...o, limit: 1 }) })
  await assert.rejects(clean.addStep('j', half), (err) => err.code === 'slow' && err.status === 409 && /as it was before\. Thin the points/.test(err.message))
  assert.equal(clean.locks.size, 0)
  clean.work = new CleanWork()
  assert.ok((await clean.addStep('j', half)).current.count < 3000)
  // 20 million points, stray points on which take about four minutes, have an hour and more a step.
  assert.equal(limitFor(20e6), 70 * 60_000)
  assert.match(givenUp('slow', limitFor(20e6)).message, /70 minutes/)
})

test('a selection worked out is stopped too, or past its time, and the next is answered', async (t) => {
  const { dir, clean } = cleanup(t)
  await clean.change('j', (s) => s)
  const session = new SelectSession()
  t.after(() => session.close())
  const box = { selection: half.params.selection, first: 10, box: null }
  const one = session.select(dir, box)
  assert.equal(session.stop('elsewhere'), false)
  assert.equal(session.stop(dir), true)
  await assert.rejects(one, { code: 'stopped' })
  await assert.rejects(session.select(dir, box, { limit: 1 }), { code: 'slow' })
  assert.ok((await session.select(dir, box)).count > 0)
  assert.ok(fs.existsSync(resultFile(dir)))
})

test('the page: Stop is there while something of the cleanup shown takes long, and asks for it to be given up', async () => {
  assert.equal(workOf('/api/jobs/a-1/clean/steps'), 'a-1')
  for (const u of ['/api/jobs/a-1/clean', '/api/jobs/a-1/clean/ai/words', '/api/jobs/a-1/clean/stop', '/api/state']) assert.equal(workOf(u), null)
  const button = { hidden: true, disabled: false }
  const asked = []
  let now = 0
  let end
  let look
  const ask = initStop(button, { shown: () => 'a', now: () => now, later: (fn) => (look = fn), ask: (url) => (asked.push(url), url.endsWith('/stop') ? Promise.resolve({}) : new Promise((go) => (end = go))) })
  const step = ask('/api/jobs/a/clean/steps')
  assert.equal(button.hidden, true)
  now = 1500
  look()
  assert.equal(button.hidden, false)
  await button.onclick()
  assert.equal(asked.at(-1), '/api/jobs/a/clean/stop')
  end('done')
  assert.equal(await step, 'done')
  assert.equal(button.hidden, true)
})
