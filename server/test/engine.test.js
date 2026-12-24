// SPDX-License-Identifier: AGPL-3.0-only
// The engine, for real: Banana Scan's agent server (engine/mcp) started as the service starts it, on a port of its
// own, serving the built page and answering over MCP; then, when a Chrome or Edge is here, the page paired in a
// headless browser and asked for its status. Skipped when engine/ is not built (the plain test job); the engine job
// in CI sets SCANLOCAL_REQUIRE_ENGINE=1, so there a missing build fails instead of passing quietly.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-engine-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_CONFIG_DIR = path.join(tmp, 'config')
const { ENGINE_DIST, MCP_BIN } = await import('../src/config.js')
const { Engine } = await import('../src/engine.js')
const { BrowserHost, findBrowser } = await import('../src/browser.js')
const { engineTool } = await import('../src/agent.js')
const { reviewTools } = await import('../src/enginetools.js')

const built = fs.existsSync(MCP_BIN) && fs.existsSync(path.join(ENGINE_DIST, 'index.html'))
const required = process.env.SCANLOCAL_REQUIRE_ENGINE === '1'
const skip = !built && !required && 'engine/ is not built (scripts/setup.sh)'
const skipPage = skip || (!findBrowser() && 'no Chrome or Edge here')

/** A free port on loopback — never the installed app's 7417 or 8470. */
async function freePort() {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer()
      s.once('error', reject)
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port
        s.close(() => resolve(p))
      })
    })
    if (port !== 7417 && port !== 8470) return port
  }
}

// The engine's settings as the service keeps them: a token of this run's own, and the page's consent given. The page
// drawn in software, as every start was before GPU.md GP3: the round stopped at its 0.001 s limit below is stopped by
// the engine's check of a step in play, every 20 ms or so, and on CI's runner without a card the page left to draw as
// it likes lets that round build between two checks, so the limit never stops it. GP3's own tests are in
// enginegraphics.test.js, and a runner without a card draws in SwiftShader either way.
const engineSettings = { token: crypto.randomBytes(16).toString('hex'), consent: true, showWindow: false, graphics: 'software' }
const settings = { get: () => ({ engine: engineSettings }) }

let engine = null
let browser = null
after(async () => {
  await browser?.stop().catch(() => {})
  await engine?.client?.close().catch(() => {})
  // On Windows Chrome lets go of its profile a moment after it exits.
  await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
})

test('the engine server starts on its own port, serves the page and answers its status', { skip, timeout: 120000 }, async () => {
  assert.ok(built, `the engine is built: ${MCP_BIN} and ${path.join(ENGINE_DIST, 'index.html')}`)
  const port = await freePort()
  browser = new BrowserHost({ settings, log: () => {} })
  engine = new Engine({ settings, port, outDir: path.join(tmp, 'engine-out'), pageHost: browser })
  await engine.start()
  assert.ok(engine.hasTool('bananascan_status'), 'the server lists its tools')
  assert.ok(engine.tools.size > 20, `the full tool list (${engine.tools.size})`)
  const st = await engine.status()
  assert.equal(typeof st, 'object')
  assert.equal(st.connected, false, 'no page yet')
  const page = await fetch(`http://127.0.0.1:${port}/`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<html/i, 'the built Banana Scan page is served')
})

test('a headless browser opens the page and it pairs with the server', { skip: skipPage, timeout: 180000 }, async () => {
  assert.ok(engine?.client, 'the server from the test before is up')
  const st = await engine.ensurePage({ timeoutMs: 120000 })
  assert.equal(st.connected, true)
  assert.ok(engine.tools.size > 20)
  const again = await engine.status()
  assert.equal(again.connected, true, 'and stays connected')
})

// PLAN SEC-4: a tool of a newer engine that takes a file, or opens the session, stops here until someone has looked at it.
test('every tool the pinned engine lists is as reviewed in enginetools.js', { skip: skipPage }, () => {
  assert.ok(engine.hasTool('reverse_export_step'), "the page's tools are listed, the plugins' too")
  assert.deepEqual(reviewTools(engine.tools.values()), [], 'look at each in server/src/enginetools.js (REVIEWED): what it reads, writes or opens')
})

/** A 20 mm cube as an ASCII STL. */
function cubeStl() {
  const v = (i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1].map((x) => x * 20).join(' ')
  const tris = [[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]]
  return `solid c\n${tris.map((t) => `facet normal 0 0 0\nouter loop\n${t.map((i) => `vertex ${v(i)}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid c\n`
}

// PLAN SEC-3 and BUG-4, with the engine itself: it takes a relative path from the folder it last opened from, here another job's.
test("the model's relative path stays in its job, wherever the engine takes one from; a file with no path goes into the engine's own folder", { skip: skipPage, timeout: 120000 }, async () => {
  const jobs = path.join(tmp, 'jobs')
  const [a, b] = ['a', 'b'].map((id) => path.join(jobs, id))
  for (const d of [a, b]) fs.mkdirSync(path.join(d, 'input'), { recursive: true })
  const scan = path.join(b, 'input', 'cube.stl')
  fs.writeFileSync(scan, cubeStl())
  await engine.call('scan_open', { path: scan, discard: true })
  assert.equal(path.resolve((await engine.status()).server.relativeTo), path.join(b, 'input'), "the engine's own relative paths are job b's")
  const banana = (tool, args) => engineTool({ engine, job: { dir: a }, name: 'banana', args: { tool, arguments: args } })
  const saved = await banana('project_save', { path: 'model.bananascan' })
  assert.ok(!saved.isError, saved.content)
  assert.ok(fs.existsSync(path.join(a, 'input', 'model.bananascan')), "in job a's folder")
  assert.ok((await banana('project_save', { path: '../out/model.bananascan' })).isError)
  fs.writeFileSync(path.join(b, 'input', 'notes.md'), 'of job b')
  assert.ok((await banana('bananascan_read', { path: path.join(b, 'input', 'notes.md') })).isError)
  assert.deepEqual(fs.readdirSync(path.join(b, 'input')).sort(), ['cube.stl', 'notes.md'])
  assert.deepEqual(fs.readdirSync(b), ['input'])
  await engine.call('project_save', {})
  assert.deepEqual(fs.readdirSync(jobs).sort(), ['a', 'b'], 'nothing loose in the jobs folder')
  assert.equal(fs.readdirSync(engine.outDir).filter((f) => f.endsWith('.bananascan')).length, 1)
})

// SCANRULER-0.15.md SR3: an extrude between two planes, or up to one, ends in the scripts where the engine ends it —
// the sketch to one side of both planes or on one of them, the plane behind the sketch.
test('an extrude between two planes or up to one has the ends the engine builds it with', { skip: skipPage, timeout: 300000 }, async () => {
  const { readTree, scriptPlan } = await import('../src/cadscript.js')
  const call = (tool, args) => engine.call(tool, args)
  const z = (offset) => ({ kind: 'world', axis: 'z', offset })
  const added = await call('reverse_feature_add', { feature: { kind: 'sketch', name: 'Ends', plane: z(2), sketch: { shapes: [{ kind: 'rectangle', from: [0, 0, 2], to: [10, 10, 2], world: true }] } }, detail: 'none' })
  assert.equal(added.json?.status ?? 'ok', 'ok', added.text)
  // Each: the extent, and the part's ends along Z as the engine has to build it (the sketch is at z 2).
  const cases = [
    ['Past both', { kind: 'betweenPlanes', a: z(4), b: z(7) }, [4, 7]],
    ['On one', { kind: 'betweenPlanes', a: z(2), b: z(6) }, [2, 6]],
    ['Behind', { kind: 'toPlane', from: 0, plane: z(-1) }, [-1, 2]],
    ['Behind, from before', { kind: 'toPlane', from: 1, plane: z(-1) }, [-1, 3]],
    ['Before, from behind', { kind: 'toPlane', from: -1, plane: z(5) }, [1, 5]],
  ]
  for (const [name, extent] of cases) {
    const r = await call('reverse_feature_add', { feature: { kind: 'extrude', name, sketchId: 'Ends', regions: 'all', extent, op: 'new' }, detail: 'brief' })
    assert.equal(r.json?.status ?? 'ok', 'ok', `${name}: ${r.text}`)
  }
  const plan = scriptPlan(await readTree(call))
  assert.deepEqual(plan.missed, [])
  const tree = (await call('reverse_feature_list', { detail: 'full' })).json
  for (const [name, , ends] of cases) {
    const step = plan.steps.find((s) => s.name === name)
    assert.deepEqual([2 + step.from, 2 + step.to], ends, `${name}, in the scripts`)
    const body = tree.features.find((f) => f.name === name)?.result?.bodies?.[0]
    const bounds = (await call('reverse_body_describe', { body })).json?.bodies?.[0]?.bounds
    assert.deepEqual([bounds?.min[2], bounds?.max[2]], ends, `${name}, in the engine`)
  }
})

// SCANRULER-0.15.md SR4: a round past its time limit, as the engine really answers it — the call fails, the round is
// left suppressed — is taken off the tree, and the same round given its time builds.
test('a round stopped at its time limit is taken off the tree, and builds when given its time', { skip: skipPage, timeout: 300000 }, async () => {
  const { addEdgeFeature } = await import('../src/rounds.js')
  const said = []
  const tryCall = async (tool, args) => {
    try {
      return await engine.call(tool, args)
    } catch (err) {
      said.push(err.message)
      return null
    }
  }
  const body = (await engine.call('reverse_feature_list', {})).json.features.find((f) => f.name === 'Past both').bodies[0]
  // All twelve edges of the slab from z 4 to 7: the four round its foot and its top, and the four up its corners.
  const middles = [4, 7].flatMap((h) => [[5, 0, h], [5, 10, h], [0, 5, h], [10, 5, h]]).concat([[0, 0, 5.5], [10, 0, 5.5], [0, 10, 5.5], [10, 10, 5.5]])
  const round = { kind: 'fillet', name: 'Round R1', body, edges: middles.map((at) => ({ through: { at } })), radius: 1 }
  const names = async () => (await engine.call('reverse_feature_list', {})).json.features.map((f) => f.name)
  // The engine looks at the step in play every 20 ms or so, and a round this small can build between two looks, which no
  // limit stops: it is taken off then and tried again, at another radius, as one built before is there at once. About
  // every other try is stopped; none of a hundred is the fault looked for.
  let first
  for (let i = 0; i < 100; i++) {
    first = await addEdgeFeature(tryCall, { ...round, radius: 0.5 + i * 0.004 }, { limit: 0.001 })
    if (first.answer?.json?.status !== 'ok') break
    await engine.call('reverse_feature_remove', { feature: 'Round R1', detail: 'none' })
  }
  assert.deepEqual(first, { stopped: true })
  assert.match(said[0], /Round R1 .*did not build within .*\(limit\).*suppressed/)
  assert.ok(!(await names()).includes('Round R1'), 'taken off the tree')
  const built = await addEdgeFeature(tryCall, round)
  assert.equal(built.answer?.json?.status, 'ok', said.join('\n'))
  assert.ok((await names()).includes('Round R1'))
})

// Last, for the page is loaded anew. A person can switch them on in the engine's own window, and the model then has them.
test('the workspaces in beta, once switched on in the engine page, are as reviewed too', { skip: skipPage, timeout: 180000 }, async () => {
  const beta = () => [...engine.tools.keys()].filter((n) => /^(texture|stl2cad)_/.test(n))
  assert.deepEqual(beta(), [], 'not there unless switched on')
  await browser.evaluate("localStorage.setItem('bananascan.beta', 'all'); location.reload()")
  for (let i = 0; i < 90 && !beta().length; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    await engine.status().catch(() => {})
  }
  assert.ok(beta().length > 20, 'their tools are listed')
  assert.deepEqual(reviewTools(engine.tools.values()), [])
})
