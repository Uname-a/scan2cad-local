// SPDX-License-Identifier: AGPL-3.0-only
// The cleanups' neighbour searches and the closed skin's winding number on the
// graphics card (GPU.md GP15, GP17): what a search hands on is Grid.knn's own,
// and the skin the processor's own, to the last bit, whether the card answers
// well, wrongly, late, in part or not at all. The card is a stand-in here (it
// asks the service for work over HTTP as cardpage.js does, and searches in
// single precision); the real page on this computer's card where
// SCANLOCAL_CARD_TEST=1 asks for it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { CardHost } from '../src/cloud/cardhost.js'
import { CLOSE, NONE, UNSURE, WIND_NODE, WIND_POINT } from '../src/cloud/cardpage.js'
import { BrowserHost } from '../src/browser.js'
import { box, cyl, rng, union } from '../bench/shapes.js'
import { makeScan } from '../bench/parts.js'

/** An egg's skin with a few points off it, and some right on top of one another. */
function egg(n, seed = 3) {
  const r = rng(seed)
  const P = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const z = 2 * r() - 1
    const a = 2 * Math.PI * r()
    const s = Math.sqrt(1 - z * z)
    const off = i % 97 ? 0.02 * (r() - 0.5) : 1 + 3 * r()
    P.set([200 + s * Math.cos(a) * (30 + off), s * Math.sin(a) * (20 + off) - 50, z * (15 + off)], 3 * i)
  }
  for (let i = 1; i < 40; i++) P.copyWithin(3 * i, 0, 3)
  return P
}
/** A flat sheet on an even grid: nearly every distance is another's too. */
function sheet(m, step) {
  const P = new Float32Array(3 * m * m)
  for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) P.set([i * step, j * step, 0], 3 * (i * m + j))
  return P
}

/** The stand-in: takes searches as the page does. wrong(job, part, answers) may spoil a part's answers or throw; hello: what it says it has. */
function standIn({ hello = { info: { vendor: 'stand-in' } }, wrong = () => {}, mute = false } = {}) {
  const seen = { opened: 0, closed: 0, searches: 0, sent: 0 }
  let open = false
  const page = async (url) => {
    const at = (p) => new URL(p, url)
    await fetch(at('hello'), { method: 'POST', body: JSON.stringify(hello) })
    if (!hello.info) return
    let cloud = null
    while (open) {
      const r = await fetch(at('next'))
      if (r.status === 204) continue
      if (r.status !== 200) return
      const job = await r.json()
      seen.searches++
      const data = async (name, Type) => new Type(await (await fetch(at(`data/${job.id}/${name}`))).arrayBuffer())
      try {
        if (cloud?.id !== job.cloud) {
          cloud = { id: job.cloud }
          if (job.kind === 'wind') Object.assign(cloud, { nodes: await data('nodes', Uint32Array), points: await data('points', Float32Array) })
          else Object.assign(cloud, { pos: await data('pos', Float32Array), slotOf: await data('slotOf', Uint32Array), table: await data('table', Int32Array) })
          seen.sent++
        }
        const list = job.listed ? await data('list', Uint32Array) : null
        if (mute) continue
        for (let part = 0; part * job.part < job.count; part++) {
          const from = part * job.part
          const m = Math.min(job.part, job.count - from)
          const answers = job.kind === 'wind' ? new Float32Array(m) : new Uint32Array(m * job.keep).fill(NONE)
          for (let q = 0; q < m; q++) {
            const t = list ? list[from + q] : from + q
            if (job.kind === 'wind') answers[q] = winding(cloud, job, t)
            else nearest(cloud, job, t, answers, q * job.keep)
          }
          wrong(job, part, answers)
          if ((await fetch(at(`answer/${job.id}/${part}`), { method: 'POST', body: answers })).status !== 200) break
        }
        await fetch(at(`done/${job.id}`), { method: 'POST', body: JSON.stringify({ ms: 1 }) })
      } catch (e) {
        await fetch(at(`failed/${job.id}`), { method: 'POST', body: JSON.stringify({ why: e.message }) })
      }
    }
  }
  return {
    seen,
    open: async (url) => {
      open = true
      seen.opened++
      page(url).catch(() => {})
    },
    close: async () => {
      open = false
      seen.closed++
    },
  }
}

/** The kernel's walk of the tree: the winding number at a node of the grid. */
function winding({ nodes, points }, { step, nodes: count, nx, ny, times }, t) {
  const F = new Float32Array(nodes.buffer)
  const I = new Int32Array(nodes.buffer)
  const at = [t % nx, Math.floor(t / nx) % ny, Math.floor(t / (nx * ny))].map((v) => v * times)
  let w = 0
  const add = (m, e) => {
    const d2 = Math.max(e[0] ** 2 + e[1] ** 2 + e[2] ** 2, 1e-18)
    w += (m[0] * e[0] + m[1] * e[1] + m[2] * e[2]) / (4 * Math.PI * d2 * Math.sqrt(d2))
  }
  for (let q = 0; q < count; ) {
    const o = q * WIND_NODE
    const away = [0, 1, 2].map((a) => (I[o + a] - at[a]) * step)
    const e = away.map((v, a) => v + F[o + 4 + a])
    const own = nodes[o + 11]
    if (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 > F[o + 7]) add(F.subarray(o + 8, o + 11), e)
    else if (own) for (let u = own >>> 5; u < (own >>> 5) + (own & 31); u++) add(points.subarray(u * WIND_POINT + 3, u * WIND_POINT + 6), away.map((v, a) => v + points[u * WIND_POINT + a]))
    else {
      q++
      continue
    }
    q = nodes[o + 3]
  }
  return w
}

/** The kernel's search, in single precision, every cell within reach read. */
function nearest({ pos, slotOf, table }, { mask, keep, reach }, t, out, at) {
  const f = Math.fround
  const s0 = 5 * slotOf[t]
  const near = []
  for (let dz = -reach; dz <= reach; dz++) for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const x = table[s0] + dx
    const y = table[s0 + 1] + dy
    const z = table[s0 + 2] + dz
    let s = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    while (table[5 * s + 3] >= 0 && !(table[5 * s] === x && table[5 * s + 1] === y && table[5 * s + 2] === z)) s = (s + 1) & mask
    if (table[5 * s + 3] < 0) continue
    for (let u = table[5 * s + 3], e = u + table[5 * s + 4]; u < e; u++) {
      if (u === t) continue
      const a = f(pos[3 * u] - pos[3 * t])
      const b = f(pos[3 * u + 1] - pos[3 * t + 1])
      const c = f(pos[3 * u + 2] - pos[3 * t + 2])
      near.push([f(f(f(a * a) + f(b * b)) + f(c * c)), u])
    }
  }
  near.sort((p, q) => p[0] - q[0])
  for (let a = 0; a < Math.min(keep, near.length); a++) out[at + a] = near[a][1]
}

const search = (data, host = null, file = './cardsearch.js') =>
  new Promise((resolve, reject) => {
    const w = new Worker(new URL(file, import.meta.url), { workerData: { reach: 3, only: null, ...data, card: Boolean(host) } })
    w.on('message', (m) => {
      if (m.card) return host.handle(w, m.card)
      host?.drop(w)
      resolve(m.result)
    })
    w.once('error', reject)
    w.once('exit', (c) => reject(new Error(`the worker stopped (${c})`)))
  })

async function same(data, host) {
  const want = await search(data)
  const got = await search(data, host)
  assert.equal(got.twice, 0, 'no point handed on twice')
  assert.deepEqual(got.order, want.order)
  assert.deepEqual(got.found, want.found)
  assert.deepEqual(got.idx, want.idx)
  assert.deepEqual(got.d2, want.d2)
  return got
}

const CLOUDS = {
  egg: { positions: egg(6000), cell: 0.8, k: 8 },
  'egg, k 12, half of it': { positions: egg(6000), cell: 0.8, k: 12, only: Uint8Array.from({ length: 6000 }, (_, i) => i % 2) },
  // Cells too small for k within reach: some points find fewer.
  'egg, few within reach': { positions: egg(3000), cell: 0.3, k: 16, reach: 2 },
  sheet: { positions: sheet(60, 0.25), cell: 0.6, k: 8, reach: 4 },
  'sheet off the binary grid': { positions: sheet(60, 0.1), cell: 0.21, k: 12 },
}

test('the card\'s neighbours are the processor\'s, to the last bit, ties and all', async () => {
  const card = standIn()
  const host = new CardHost({ ...card, idleMs: 700 })
  try {
    for (const [name, data] of Object.entries(CLOUDS)) {
      const got = await same(data, host)
      assert.match(got.words, /^Neighbours searched on the graphics card \(1 search, /, name)
    }
    assert.equal(card.seen.searches, Object.keys(CLOUDS).length)
    // Let go after a while without a search, and opened again for the next.
    while (host.server) await new Promise((r) => setTimeout(r, 20))
    assert.equal(card.seen.closed, 1)
    await same(CLOUDS.egg, host)
    assert.equal(card.seen.opened, 2)
  } finally {
    await host.stop()
  }
})

test('a card that answers wrongly, breaks off or is not there: the processor does the search, and the log says so', async () => {
  const said = []
  const cases = {
    'answered wrongly': { wrong: (_job, _part, a) => a.fill(1) },
    // Every point's nearest left out: the rest are neighbours, only not the nearest.
    'the nearest left out': { wrong: (job, _part, a) => { for (let q = 0; q < a.length; q += job.keep) a[q] = a[q + job.keep - 1] } },
    'answers that are no points': { wrong: (_job, _part, a) => a.fill(4e9) },
    'the driver fell over': { wrong: () => { throw new Error('the driver fell over') } },
    'no adapter here': { hello: { why: 'no adapter here' } },
  }
  for (const [name, how] of Object.entries(cases)) {
    const host = new CardHost({ ...standIn(how), log: (l) => said.push(l) })
    try {
      const got = await same(CLOUDS.egg, host)
      assert.match(got.words, /^Neighbours searched on the processor: /, name)
      if (name === 'no adapter here') {
        assert.equal(host.wanted(), false, 'not asked again in this launch')
        assert.ok(said.some((l) => l.includes('Cleanups work on the processor: no adapter here')))
      } else assert.match(got.words, name.startsWith('the driver') ? /fell over/ : /answered wrongly/, name)
    } finally {
      await host.stop()
    }
  }
})

test('failed twice, the card is left alone; one good search between starts the count again', async () => {
  let bad = true
  const host = new CardHost(standIn({ wrong: () => { if (bad) throw new Error('lost') } }))
  try {
    await same(CLOUDS.egg, host)
    assert.equal(host.wanted(), true)
    bad = false
    await same(CLOUDS.egg, host)
    bad = true
    await same(CLOUDS.egg, host)
    assert.equal(host.wanted(), true)
    await same(CLOUDS.egg, host)
    assert.equal(host.wanted(), false)
  } finally {
    await host.stop()
  }
})

test('a cleanup cancelled while the card works lets the next one have it; the service stopping lets a waiting one go on', async () => {
  const slow = standIn({ mute: true })
  const host = new CardHost(slow)
  try {
    const w = new Worker(new URL('./cardsearch.js', import.meta.url), { workerData: { reach: 3, only: null, ...CLOUDS.egg, card: true } })
    const asked = new Promise((r) => w.on('message', (m) => m.card && (host.handle(w, m.card), r())))
    await asked
    while (!host.current) await new Promise((r) => setTimeout(r, 10))
    await w.terminate()
    host.drop(w)
    assert.equal(host.current, null)
    // A second one, never answered: the service stops, and it is done on the processor.
    const second = same(CLOUDS.egg, host)
    while (!host.current) await new Promise((r) => setTimeout(r, 10))
    await host.stop()
    assert.match((await second).words, /on the processor: the service is stopping/)
  } finally {
    await host.stop()
  }
})

test('the card\'s page answers only its own address', async () => {
  let url = null
  const card = standIn()
  const host = new CardHost({ open: async (u) => ((url = u), card.open(u)), close: card.close })
  try {
    await same(CLOUDS.sheet, host)
    const { origin, pathname } = new URL(url)
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}\/$/)
    for (const p of ['/', '/x/', '/x/next', `${pathname.slice(0, -2)}/page.js`]) assert.equal((await fetch(origin + p)).status, 404, p)
    assert.equal((await fetch(url)).status, 200)
    assert.equal((await fetch(new URL('data/none/pos', url))).status, 410)
  } finally {
    await host.stop()
  }
})

/** A stepped block standing on a peg, its underside never scanned: a side to close. */
const standing = () => {
  const part = union(union(box([-9, -7, 4], [9, 7, 10]), box([-9, -7, 9], [2, 7, 15])), cyl('z', [0, 0, 0], 5, 0, 5))
  const s = makeScan({ part, bounds: [[-9, -7, 0], [9, 7, 15]], cell: 0.6, hidden: [{ normal: [0, 0, -1], minDot: 0.9 }], markers: [], pose: { rotate: [12, 20, -30], move: [140, -60, 25] }, seed: 5 })
  return { positions: Float32Array.from(s.positions), normals: Float32Array.from(s.normals), count: s.positions.length / 3 }
}
const shut = (data, host, floor) => search({ data, floor }, host, './cardclose.js')
const sameSkin = ({ words: _, ...got }, { words: __, ...want }) => assert.deepEqual(got, want)

test('a cloud closed with the card is closed as without it, though every reading is off by nearly all it may be and some are left unsure', async () => {
  const data = standing()
  const want = await shut(data)
  assert.ok(want.openArea > 50, 'a side was never scanned')
  assert.equal(want.words, null)
  let readings = 0
  const card = standIn({
    wrong: (job, _, answers) => {
      readings += answers.length
      for (let q = 0; q < answers.length; q++) answers[q] = q % 41 === 7 ? UNSURE : answers[q] + (q % 2 ? 0.95 : -0.95) * CLOSE
    },
  })
  const host = new CardHost(card)
  try {
    const got = await shut(data, host)
    sameSkin(got, want)
    assert.match(got.words, /^Inside and outside told on the graphics card \(2 readings, [\d,]+ places, /)
    assert.equal(card.seen.sent, 1, 'the tree was sent once')
    assert.ok(readings > 1000)
    // Too few places to be worth it: the card is not asked.
    const small = await shut(data, host, 1e9)
    sameSkin(small, want)
    assert.equal(small.words, null)
    assert.equal(card.seen.searches, 2)
  } finally {
    await host.stop()
  }
})

test('a cloud closed where the card answers wrongly, or breaks off between its readings, is closed as without it', async () => {
  const data = standing()
  const want = await shut(data)
  for (const [wrong, why] of [
    [(_, __, answers) => answers.fill(0.2), /^Inside and outside told on the processor: the graphics card answered wrongly$/],
    [(job) => {
      if (job.listed) throw new Error('the card was lost')
    }, /^Inside and outside told on the graphics card \(1 reading, [\d,]+ places, [\d.]+ s\), then on the processor: the card was lost$/],
  ]) {
    const host = new CardHost(standIn({ wrong }))
    try {
      const got = await shut(data, host)
      sameSkin(got, want)
      assert.match(got.words, why)
    } finally {
      await host.stop()
    }
  }
})

test('on this computer\'s own card', { skip: process.env.SCANLOCAL_CARD_TEST === '1' ? false : 'SCANLOCAL_CARD_TEST=1 runs it' }, async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-card-'))
  const browser = new BrowserHost({ settings: { get: () => ({ engine: { showWindow: false, browserPath: '', graphics: 'auto' } }) }, profile })
  const host = new CardHost({ open: (u) => browser.open(u), close: () => browser.stop() })
  try {
    for (const data of Object.values(CLOUDS)) assert.match((await same(data, host)).words, /on the graphics card \(1 search, /)
    const got = await shut(standing(), host)
    sameSkin(got, await shut(standing()))
    assert.match(got.words, /on the graphics card \(2 readings, /)
  } finally {
    await host.stop()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
