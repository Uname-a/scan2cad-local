// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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

const built = fs.existsSync(MCP_BIN) && fs.existsSync(path.join(ENGINE_DIST, 'index.html'))
const required = process.env.SCANLOCAL_REQUIRE_ENGINE === '1'
const skip = !built && !required && 'engine/ is not built (scripts/setup.sh)'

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

// The engine's settings as the service keeps them: a token of this run's own, and the page's consent given.
const engineSettings = { token: crypto.randomBytes(16).toString('hex'), consent: true, showWindow: false }
const settings = { get: () => ({ engine: engineSettings }) }

let engine = null
let browser = null
after(async () => {
  await browser?.stop().catch(() => {})
  await engine?.client?.close().catch(() => {})
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
})

test('the engine server starts on its own port, serves the page and answers its status', { skip, timeout: 120000 }, async () => {
  assert.ok(built, `the engine is built: ${MCP_BIN} and ${path.join(ENGINE_DIST, 'index.html')}`)
  const port = await freePort()
  browser = new BrowserHost({ settings, log: () => {} })
  engine = new Engine({ settings, port, outDir: path.join(tmp, 'jobs'), pageHost: browser })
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

test('a headless browser opens the page and it pairs with the server', { skip: skip || (!findBrowser() && 'no Chrome or Edge here'), timeout: 180000 }, async () => {
  assert.ok(engine?.client, 'the server from the test before is up')
  const st = await engine.ensurePage({ timeoutMs: 120000 })
  assert.equal(st.connected, true)
  assert.ok(engine.tools.size > 20)
  const again = await engine.status()
  assert.equal(again.connected, true, 'and stays connected')
})
