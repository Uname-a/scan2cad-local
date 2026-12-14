// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// GPU.md GP14: the k nearest of every point of a scanned surface: the service's CPU grid, and the same search on the
// card by way 1 (the engine's browser page, the points fetched from the service over HTTP) and way 3 (WebGPU in Node,
// Dawn). node scripts/gpu-cloud-bench/bench.mjs [millions,...] [ways: cpu,page,node]
// Way 3 needs Dawn's bindings, which the app does not carry yet: npm install --no-save webgpu@0.6.2 in this folder.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { K, REACH, cardGrid, meanDistances, runOnDevice } from './kernel.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(here, '..', '..')
const [sizes = '2', ways = 'cpu,page'] = process.argv.slice(2)
const { gridFor, spacingOf } = await import(pathToFileURL(path.join(repo, 'server/src/cloud/grid.js')).href)
const sec = (ms) => (ms / 1000).toFixed(2)

/** A scanned surface: points spread over a lumpy egg 120 × 80 × 60 mm, scattered 0.02 mm, a few strays off it. */
function cloud(n) {
  const P = new Float32Array(n * 3)
  let seed = 12345
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < n; i++) {
    // An even spread over the sphere, then pushed out to the egg.
    const z = 2 * rnd() - 1, ph = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z)
    const x = s * Math.cos(ph), y = s * Math.sin(ph)
    const r = 1 + 0.25 * Math.exp(-((x - 0.6) ** 2 + (y - 0.5) ** 2 + z ** 2) / 0.05) + 0.15 * Math.exp(-((x + 0.3) ** 2 + y ** 2 + (z - 0.8) ** 2) / 0.08)
    const off = i % 997 === 0 ? 1 + 3 * rnd() : 0.02 * (rnd() - 0.5) * 2
    P[i * 3] = x * (60 * r + off) + 200; P[i * 3 + 1] = y * (40 * r + off) - 50; P[i * 3 + 2] = z * (30 * r + off) + 10
  }
  return { count: n, positions: P }
}

/** The CPU route as strayPoints walks it: cell by cell, k nearest, mean distance in doubles. */
function cpuMeans(c, grid) {
  const n = c.count, idx = new Int32Array(K), d2 = new Float64Array(K), md = new Float64Array(n)
  for (let t = 0; t < n; t++) {
    const i = grid.order[t]
    const f = grid.knn(i, K, idx, d2, REACH)
    if (f < K) { md[i] = Infinity; continue }
    let s = 0
    for (let a = 0; a < K; a++) s += Math.sqrt(d2[a])
    md[i] = s / K
  }
  return md
}

function compare(a, b) {
  let worst = 0, inf = 0, differ = 0
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) { if (Number.isFinite(a[i]) !== Number.isFinite(b[i])) differ++; else inf++; continue }
    const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d
  }
  return `worst ${worst.toExponential(1)} mm, ${differ} differ in having k, ${inf} with fewer than k both ways`
}

// Way 1: a page in the service's own headless browser, the buffers fetched from here and the answer posted back.
async function wayPage(g, P) {
  const b = await import(pathToFileURL(path.join(repo, 'server/src/browser.js')).href)
  const bufs = { pos: g.pos, orig: g.orig, slotOf: g.slotOf, table: g.table }
  let answer = null, timing = null
  const got = new Promise((resolve) => { answer = resolve })
  const server = http.createServer((req, res) => {
    if (req.url === '/') return res.end(`<!DOCTYPE html><meta charset="utf-8"><script type="module">
      import { runOnDevice } from '/kernel.mjs'
      const t0 = performance.now()
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } })
      const setup = performance.now() - t0
      const meta = await (await fetch('/meta')).json()
      const t1 = performance.now()
      const arr = async (name, T) => new T(await (await fetch('/buf/' + name)).arrayBuffer())
      const g = { ...meta, pos: await arr('pos', Float32Array), orig: await arr('orig', Uint32Array), slotOf: await arr('slotOf', Uint32Array), table: await arr('table', Int32Array) }
      const fetched = performance.now() - t1
      const { nbrs, t } = await runOnDevice(device, g)
      const t2 = performance.now()
      await fetch('/answer', { method: 'POST', body: nbrs })
      await fetch('/timing', { method: 'POST', body: JSON.stringify({ setup, fetched, ...t, posted: performance.now() - t2, adapter: adapter.info?.vendor + ' ' + adapter.info?.architecture }) })
    </script>`)
    if (req.url === '/kernel.mjs') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(path.join(here, 'kernel.mjs'))) }
    if (req.url === '/meta') return res.end(JSON.stringify({ mask: g.mask, cell: g.cell, lo: g.lo, n: g.n }))
    if (req.url.startsWith('/buf/')) { const a = bufs[req.url.slice(5)]; res.setHeader('content-type', 'application/octet-stream'); return res.end(Buffer.from(a.buffer, a.byteOffset, a.byteLength)) }
    if (req.method === 'POST') {
      const parts = []
      req.on('data', (c) => parts.push(c))
      req.on('end', () => {
        const all = Buffer.concat(parts)
        if (req.url === '/answer') answer(new Uint32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength)))
        else timing = JSON.parse(all.toString())
        res.end('ok')
      })
      return
    }
    res.statusCode = 404; res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gp14-'))
  const host = new b.BrowserHost({ settings: { get: () => ({ engine: { showWindow: false, browserPath: '', graphics: 'auto' } }) }, profile })
  try {
    const t0 = performance.now()
    await host.open(`http://127.0.0.1:${server.address().port}/`)
    const opened = performance.now() - t0
    const nbrs = await got
    for (let i = 0; i < 100 && !timing; i++) await new Promise((r) => setTimeout(r, 50))
    const total = performance.now() - t0
    const md = meanDistances(P, g.n, nbrs)
    return { md, line: `browser opened ${sec(opened)} s; in the page: device ${sec(timing.setup)} s, points fetched ${sec(timing.fetched)} s, uploaded ${sec(timing.upload)} s, search ${sec(timing.compute)} s, read back ${sec(timing.readback)} s, posted ${sec(timing.posted)} s; all ${sec(total)} s (${timing.adapter})` }
  } finally {
    await host.stop().catch(() => {})
    server.close()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
}

// Way 3: WebGPU in Node, Dawn's bindings.
async function wayNode(g, P) {
  const t0 = performance.now()
  const { create, globals } = await import('webgpu')
  Object.assign(globalThis, globals)
  const gpu = create([])
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } })
  const setup = performance.now() - t0
  const { nbrs, t } = await runOnDevice(device, g)
  const total = performance.now() - t0
  device.destroy()
  return { md: meanDistances(P, g.n, nbrs), line: `device ${sec(setup)} s, uploaded ${sec(t.upload)} s, search ${sec(t.compute)} s, read back ${sec(t.readback)} s; all ${sec(total)} s (${adapter.info?.vendor} ${adapter.info?.architecture})` }
}

for (const m of sizes.split(',').map(Number)) {
  const n = Math.round(m * 1e6)
  const c = cloud(n)
  let a = performance.now()
  const spacing = spacingOf(c.positions, n)
  const grid = gridFor(c, spacing)
  const gridS = performance.now() - a
  console.log(`== ${n.toLocaleString('en')} points, spacing ${spacing.toFixed(4)} mm; the service's grid built in ${sec(gridS)} s`)
  a = performance.now()
  const cpu = cpuMeans(c, grid)
  console.log(`  processor (the service's Grid.knn, one thread): ${sec(performance.now() - a)} s`)
  a = performance.now()
  const g = cardGrid(grid)
  console.log(`  the card's grid from it: ${sec(performance.now() - a)} s, ${((g.pos.byteLength + g.orig.byteLength + g.slotOf.byteLength + g.table.byteLength) / 2 ** 20).toFixed(0)} MB to send`)
  for (const way of ways.split(',')) {
    if (way === 'cpu') continue
    try {
      const r = way === 'page' ? await wayPage(g, c.positions) : await wayNode(g, c.positions)
      console.log(`  ${way === 'page' ? 'way 1, the engine browser' : 'way 3, WebGPU in Node'}: ${r.line}; ${compare(cpu, r.md)}`)
    } catch (e) {
      console.log(`  ${way} failed:`, e.message)
    }
  }
}
