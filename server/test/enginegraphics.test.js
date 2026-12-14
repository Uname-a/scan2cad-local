// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The engine's page on the graphics card (GPU.md GP3, GP4): the service's browser is no longer forced to draw in
// software, what the page draws with is said in the log, and a page that does not come up on the card is started
// once more in software. A stand-in for the engine's server and the browser: neither is started.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { browserArgs, cardName, graphicsWords, softwareRenderer, softwareWanted } from '../src/browser.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-enginegraphics-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_CONFIG_DIR = path.join(tmp, 'config')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { Engine } = await import('../src/engine.js')

// As the browsers said them on 13 December 2026 (this computer; Intel, AMD and Apple as their drivers write them).
const NVIDIA = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti (0x00002C05) Direct3D11 vs_5_0 ps_5_0, D3D11)'
const SWIFTSHADER = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'

test("the browser draws on the card unless software is asked for; SwiftShader stays allowed where there is no card", () => {
  const card = browserArgs({ profile: 'p', showWindow: false })
  assert.ok(card.includes('--enable-unsafe-swiftshader'))
  assert.ok(!card.some((a) => a.startsWith('--use-angle')), card.join(' '))
  const soft = browserArgs({ profile: 'p', showWindow: false, software: true })
  assert.ok(soft.includes('--use-angle=swiftshader'))
  assert.ok(soft.includes('--enable-unsafe-swiftshader'))
  // Asked for by the environment, in any case; anything else is the card.
  assert.equal(softwareWanted({ SCANLOCAL_ENGINE_GRAPHICS: 'Software' }), true)
  assert.equal(softwareWanted({ SCANLOCAL_ENGINE_GRAPHICS: 'card' }), false)
  assert.equal(softwareWanted({}), false)
})

test("a card's name read off its WebGL renderer, for every maker's way of writing it", () => {
  const names = {
    [NVIDIA]: 'NVIDIA GeForce RTX 5070 Ti',
    'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'Intel Iris Xe Graphics',
    'ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'AMD Radeon RX 7800 XT',
    // The Steam Deck: AMD on Linux, its driver's words in brackets with commas of their own.
    'ANGLE (AMD, AMD Custom GPU 0405 (radeonsi, vangogh, LLVM 15.0.7, DRM 3.54, 6.1.52-valve16-1-neptune-61), OpenGL 4.6)': 'AMD Custom GPU 0405',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)': 'Apple M2',
    [SWIFTSHADER]: 'SwiftShader',
    'Apple M2': 'Apple M2',
  }
  for (const [renderer, name] of Object.entries(names)) assert.equal(cardName(renderer), name, renderer)
  assert.equal(cardName(''), null)
  assert.ok(softwareRenderer(SWIFTSHADER))
  assert.ok(softwareRenderer('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)'))
  assert.ok(!softwareRenderer(NVIDIA))
})

test('what the page draws with, in a line: the card, software, or not read', () => {
  assert.deepEqual(graphicsWords({ webgpu: { vendor: 'nvidia', architecture: 'blackwell', fallback: false }, webgl: NVIDIA }), {
    card: true,
    line: "Engine graphics: NVIDIA GeForce RTX 5070 Ti; WebGPU on nvidia blackwell, for the engine's searches",
  })
  assert.deepEqual(graphicsWords({ webgpu: null, webgl: SWIFTSHADER }), {
    card: false,
    line: "Engine graphics: software (SwiftShader); no WebGPU adapter, so the engine's searches run on the processor",
  })
  // WebGL on the card but WebGPU refused, or given only its software fallback: the searches are on the processor.
  const noAdapter = graphicsWords({ webgpu: { vendor: 'google', architecture: 'swiftshader', fallback: true }, webgl: NVIDIA })
  assert.equal(noAdapter.card, false)
  assert.match(noAdapter.line, /^Engine graphics: NVIDIA GeForce RTX 5070 Ti; no WebGPU adapter/)
  assert.deepEqual(graphicsWords(null), { card: null, line: 'Engine graphics: not read (the page did not answer)' })
})

/**
 * An engine whose page comes up only drawing in software (`cardWorks` false), or on the card. The page's host
 * stands in for BrowserHost: it records each open and whether it was in software.
 */
function engineWith({ cardWorks, probe = { webgpu: { vendor: 'nvidia', architecture: 'blackwell', fallback: false }, webgl: NVIDIA }, hostCanFallBack = true }) {
  const lines = []
  const opened = []
  const host = {
    software: false,
    open: async () => opened.push(host.software ? 'software' : 'card'),
    acceptAgentWarning: async () => 'none',
    evaluate: async () => (host.software ? { webgpu: null, webgl: SWIFTSHADER } : probe),
    stop: async () => {},
    ...(hostCanFallBack
      ? {
          useSoftware: async () => {
            host.software = true
          },
        }
      : {}),
  }
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: host, log: (l) => lines.push(l), outDir: path.join(tmp, 'out') })
  const up = () => opened.length > 0 && (cardWorks || host.software)
  engine.client = {
    callTool: async ({ name }) => ({ content: [{ type: 'text', text: JSON.stringify(name === 'bananascan_status' ? { connected: up(), page: { version: '0.15.0' } } : {}) }] }),
    listTools: async () => ({ tools: [{ name: 'scan_open' }] }),
  }
  return { engine, lines, opened, host }
}

test('a page that comes up on the card says so, and is not started again', async () => {
  const { engine, lines, opened } = engineWith({ cardWorks: true })
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.deepEqual(opened, ['card'])
  assert.ok(lines.includes("Engine graphics: NVIDIA GeForce RTX 5070 Ti; WebGPU on nvidia blackwell, for the engine's searches"), lines.join('\n'))
  assert.equal(engine.graphics.card, true)
  assert.equal(engine.graphics.webgpu.vendor, 'nvidia')
})

test('a page that does not come up on the card is started once more in software, and says so', async () => {
  const { engine, lines, opened } = engineWith({ cardWorks: false })
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.deepEqual(opened, ['card', 'software'])
  assert.ok(lines.includes('The engine page did not come up on the graphics card: starting it again, drawing in software'), lines.join('\n'))
  assert.ok(lines.some((l) => /^Engine graphics: software \(SwiftShader\)/.test(l)), lines.join('\n'))
  assert.equal(engine.graphics.card, false)
})

test("a page that does not come up in software either fails as before; a host that cannot change its drawing is not asked to", async () => {
  const stuck = engineWith({ cardWorks: false })
  stuck.engine.client.callTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ connected: false }) }] })
  await assert.rejects(stuck.engine.ensurePage({ timeoutMs: 1200 }), { code: 'no_page' })
  assert.deepEqual(stuck.opened, ['card', 'software'])
  // The desktop app's engine window: its drawing is the app's, chosen as it starts.
  const app = engineWith({ cardWorks: false, hostCanFallBack: false })
  await assert.rejects(app.engine.ensurePage({ timeoutMs: 1200 }), { code: 'no_page' })
  assert.deepEqual(app.opened, ['card'])
})

test('a page whose graphics cannot be read still pairs, and the log says it was not read', async () => {
  const { engine, lines, host } = engineWith({ cardWorks: true })
  host.evaluate = async () => {
    throw new Error('the page went away')
  }
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.ok(lines.includes('Engine graphics: not read (the page did not answer)'), lines.join('\n'))
  assert.equal(engine.graphics.card, null)
})
