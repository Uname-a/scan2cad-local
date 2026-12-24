// SPDX-License-Identifier: AGPL-3.0-only
// The engine's page on the graphics card (GPU.md GP3, GP4): the service's browser is no longer forced to draw in
// software, what the page draws with is said in the log, and a page that does not come up on the card is started
// once more in software. A stand-in for the engine's server and the browser: neither is started.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BrowserHost, GRAPHICS_WATCH, browserArgs, cardName, graphicsChoice, graphicsRefusal, graphicsWords, softwareRenderer, softwareWanted, turbofanOff } from '../src/browser.js'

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
  // The compiler's top tier left out only where asked (STUDIO.md W68).
  assert.deepEqual([turbofanOff({}), turbofanOff({ SCANLOCAL_ENGINE_TURBOFAN: 'Off' }), turbofanOff({ SCANLOCAL_ENGINE_TURBOFAN: 'on' })], [false, true, false])
  const plain = browserArgs({ profile: 'p', showWindow: false, plain: true })
  assert.deepEqual(plain.filter((a) => !browserArgs({ profile: 'p', showWindow: false, plain: false }).includes(a)), ['--js-flags=--no-turbofan'])
  assert.equal(softwareWanted({}), false)
})

test('a browser started after a freeze has the compiler’s top tier off (STUDIO.md W88)', () => {
  const host = new BrowserHost({ settings: { get: () => ({ engine: {} }) }, profile: 'p' })
  assert.equal(host.withoutTurbofan, turbofanOff())
  host.plain = true
  assert.equal(host.withoutTurbofan, true)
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
function engineWith({ cardWorks, probe = { webgpu: { vendor: 'nvidia', architecture: 'blackwell', fallback: false }, webgl: NVIDIA }, hostCanFallBack = true, cards = [] }) {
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
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: host, log: (l) => lines.push(l), outDir: path.join(tmp, 'out'), hardware: async () => ({ gpus: cards }) })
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

test('the engine graphics setting: auto unless it says card or software; the environment over it (GP5)', () => {
  assert.equal(graphicsChoice({ engine: {} }, {}), 'auto')
  assert.equal(graphicsChoice({ engine: { graphics: 'card' } }, {}), 'card')
  assert.equal(graphicsChoice({ engine: { graphics: 'software' } }, {}), 'software')
  assert.equal(graphicsChoice({ engine: { graphics: 'fast' } }, {}), 'auto')
  assert.equal(graphicsChoice({ engine: { graphics: 'card' } }, { SCANLOCAL_ENGINE_GRAPHICS: 'software' }), 'software')
  // The service's own browser: software when asked, or after a fall back under auto; never moved off the card under card.
  const env = process.env.SCANLOCAL_ENGINE_GRAPHICS
  delete process.env.SCANLOCAL_ENGINE_GRAPHICS
  try {
    let graphics = 'auto'
    const host = new BrowserHost({ settings: { get: () => ({ engine: { graphics } }) }, profile: path.join(tmp, 'profile') })
    assert.equal(host.software, false)
    assert.equal(host.mayFallBack(), true)
    host.fellBack = true
    assert.equal(host.software, true)
    graphics = 'card'
    assert.equal(host.software, false)
    assert.equal(host.mayFallBack(), false)
    graphics = 'software'
    host.fellBack = false
    assert.equal(host.software, true)
  } finally {
    if (env !== undefined) process.env.SCANLOCAL_ENGINE_GRAPHICS = env
  }
})

test('a page that does not come up on the card is not moved to software when the setting asks for the card', async () => {
  const { engine, opened, host } = engineWith({ cardWorks: false })
  host.mayFallBack = () => false
  await assert.rejects(engine.ensurePage({ timeoutMs: 1200 }), { code: 'no_page' })
  assert.deepEqual(opened, ['card'])
})

/**
 * The page's watch run as the page would (GP4): a stand-in document, canvases and WebGL contexts, the watch's script
 * evaluated with them as its globals. Returns the stand-ins and a count() that reads the page's tally.
 */
function pageWithWatch() {
  class Canvas {
    constructor() {
      this.on = {}
    }
    addEventListener(type, fn) {
      ;(this.on[type] ??= []).push(fn)
    }
    fire(type) {
      for (const fn of this.on[type] ?? []) fn({ type })
    }
    getContext(type) {
      if (!/webgl/.test(type)) return { kind: '2d' }
      return (this.gl ??= new GL(this))
    }
  }
  class GL {
    constructor(canvas) {
      this.canvas = canvas
    }
    getExtension(name) {
      if (name !== 'WEBGL_lose_context') return null
      const canvas = this.canvas
      return (this.lose ??= { loseContext: () => canvas.fire('webglcontextlost'), restoreContext: () => {} })
    }
  }
  const lostDevices = []
  class Adapter {
    async requestDevice() {
      let fire
      const lost = new Promise((r) => (fire = r))
      lostDevices.push(fire)
      return { lost }
    }
  }
  const before = new Canvas()
  const g = { HTMLCanvasElement: Canvas, WebGLRenderingContext: GL, GPUAdapter: Adapter, document: { querySelectorAll: () => [before] } }
  g.globalThis = g
  const run = new Function('globalThis', 'HTMLCanvasElement', 'document', `return ${GRAPHICS_WATCH}`)
  const watch = () => run(g, Canvas, g.document)
  return { g, Canvas, Adapter, before, lostDevices, watch }
}

test("the page's watch counts graphics lost, not those let go on purpose, and is put in once (GP4)", async () => {
  const { Canvas, Adapter, before, lostDevices, watch } = pageWithWatch()
  assert.equal(watch(), 0)
  // A canvas made before the watch is heard; one made after with WebGL too; a 2D one never fires.
  before.fire('webglcontextlost')
  assert.equal(watch(), 1)
  const c = new Canvas()
  const gl = c.getContext('webgl2')
  c.fire('webglcontextlost')
  assert.equal(watch(), 2)
  // Let go by the page itself (a view closed, the graphics probe): not counted.
  gl.getExtension('WEBGL_lose_context').loseContext()
  assert.equal(watch(), 2)
  // Run again, the watch does not listen twice.
  c.fire('webglcontextlost')
  assert.equal(watch(), 3)
  // A WebGPU device lost by the driver is counted; one destroyed by the page is not.
  await new Adapter().requestDevice()
  await new Adapter().requestDevice()
  lostDevices[0]({ reason: 'unknown' })
  lostDevices[1]({ reason: 'destroyed' })
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(watch(), 4)
})

/** An engine whose page says `losses()` lost graphics to the watch, and the probe to anything else. */
function engineLosing({ hostCanFallBack = true } = {}) {
  const made = engineWith({ cardWorks: true, hostCanFallBack })
  let n = 0
  const probe = made.host.evaluate
  made.host.evaluate = async (expr) => (/__scan2cadGraphics/.test(expr) ? n : probe(expr))
  made.lose = (k = 1) => {
    n += k
  }
  return made
}

test('a page that lost its graphics twice is started again in software before the next run, and says so (GP4)', async () => {
  const { engine, lines, opened, lose } = engineLosing()
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.deepEqual(opened, ['card'])
  lose()
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.ok(lines.includes('The engine page lost its graphics context (1 time since it started)'), lines.join('\n'))
  assert.deepEqual(opened, ['card'], 'one loss is not enough')
  assert.equal(engine.graphics.lost, 1)
  lose()
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.ok(lines.includes('The engine page lost its graphics 2 times: starting it again, drawing in software'), lines.join('\n'))
  assert.deepEqual(opened, ['card', 'software'])
  assert.equal(engine.graphics.card, false)
  assert.equal(engine.graphicsLost, 0)
})

test("a host that cannot change its drawing, or a setting that asks for the card, is told what to do once, not moved (GP4, GP5)", async () => {
  // The desktop app's window: the setting is taken at the app's next start.
  const app = engineLosing({ hostCanFallBack: false })
  await app.engine.ensurePage({ timeoutMs: 1500 })
  app.lose(2)
  await app.engine.ensurePage({ timeoutMs: 1500 })
  await app.engine.ensurePage({ timeoutMs: 1500 })
  assert.deepEqual(app.opened, ['card'])
  const advice = app.lines.filter((l) => /Engine graphics: Software/.test(l))
  assert.deepEqual(advice, ['The engine page lost its graphics 2 times: Settings › Engine › Engine graphics: Software draws it on the processor once the app is started again'])
  const card = engineLosing()
  card.host.mayFallBack = () => false
  await card.engine.ensurePage({ timeoutMs: 1500 })
  card.lose(3)
  await card.engine.ensurePage({ timeoutMs: 1500 })
  assert.deepEqual(card.opened, ['card'])
  assert.ok(card.lines.some((l) => /^The engine page lost its graphics 3 times: Settings › Engine › Engine graphics: Software draws it on the processor$/.test(l)), card.lines.join('\n'))
})

// As this computer's Chrome and the system said them on 14 December 2026 (an RTX 2070 SUPER); the Iris Xe as the
// Windows registry writes an Intel card.
const RTX2070 = { vendor: 'nvidia', name: 'NVIDIA GeForce RTX 2070 SUPER', driver: '32.0.16.2147' }
const IRIS = { vendor: 'intel', name: 'Intel(R) Iris(R) Xe Graphics', driver: '31.0.101.2111' }
const SOFTWARE_FEATURES = { webgl: 'unavailable_software', webgpu: 'unavailable_software', gpu_compositing: 'disabled_software' }

test('a card the browser refused is named with its driver, in words a person can act on (GP24)', () => {
  const soft = { webgpu: null, webgl: SWIFTSHADER }
  const refused = graphicsRefusal({ g: soft, features: SOFTWARE_FEATURES, cards: [IRIS] })
  assert.deepEqual(refused, {
    kind: 'card',
    words: 'The browser would not draw on Intel(R) Iris(R) Xe Graphics (driver 31.0.101.2111): it refuses some graphics drivers, mostly older ones, and updating the driver may let it',
  })
  assert.equal(
    graphicsWords(soft, refused).line,
    "Engine graphics: software (SwiftShader); no WebGPU adapter, so the engine's searches run on the processor. The browser would not draw on Intel(R) Iris(R) Xe Graphics (driver 31.0.101.2111): it refuses some graphics drivers, mostly older ones, and updating the driver may let it",
  )
  // Software chosen (the setting, the environment, the app's own move), or no card the system knows: nothing refused.
  assert.equal(graphicsRefusal({ g: soft, features: SOFTWARE_FEATURES, cards: [IRIS], asked: true }), null)
  assert.equal(graphicsRefusal({ g: soft, features: SOFTWARE_FEATURES, cards: [] }), null)
  assert.equal(graphicsRefusal({ g: soft, features: SOFTWARE_FEATURES, cards: [{ vendor: 'other', name: 'Microsoft Hyper-V Video' }] }), null)
  // WebGL turned off though a renderer was read (the status alone says it); a card with no driver read is named alone.
  assert.equal(graphicsRefusal({ g: { webgpu: null, webgl: NVIDIA }, features: { webgl: 'unavailable_off' }, cards: [{ vendor: 'nvidia', name: 'NVIDIA GeForce RTX 2070 SUPER' }] }).words.startsWith('The browser would not draw on NVIDIA GeForce RTX 2070 SUPER:'), true)
})

test('WebGPU turned off for a card that draws WebGL is said, but not on Linux; a page on the card says nothing more (GP24)', () => {
  const noGpu = { webgpu: null, webgl: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 SUPER (0x00001E84) Direct3D11 vs_5_0 ps_5_0, D3D11)' }
  const features = { webgl: 'enabled', webgpu: 'unavailable_off' }
  assert.deepEqual(graphicsRefusal({ g: noGpu, features, cards: [RTX2070], platform: 'win32' }), {
    kind: 'webgpu',
    words: "The browser turned WebGPU off for NVIDIA GeForce RTX 2070 SUPER (driver 32.0.16.2147): updating the driver may give the engine's searches the card",
  })
  assert.equal(graphicsRefusal({ g: noGpu, features, cards: [RTX2070], platform: 'linux' }), null)
  // WebGPU not read as off (enabled, or no status): no reason to name.
  assert.equal(graphicsRefusal({ g: noGpu, features: { webgl: 'enabled', webgpu: 'enabled' }, cards: [RTX2070], platform: 'win32' }), null)
  assert.equal(graphicsRefusal({ g: noGpu, features: null, cards: [RTX2070], platform: 'win32' }), null)
  const onCard = { webgpu: { vendor: 'nvidia', architecture: 'turing', fallback: false }, webgl: noGpu.webgl }
  assert.equal(graphicsRefusal({ g: onCard, features: { webgl: 'enabled', webgpu: 'enabled' }, cards: [RTX2070] }), null)
})

test('the engine says which card the browser refused once the page pairs; not where software was chosen (GP24)', async () => {
  const soft = { webgpu: null, webgl: SWIFTSHADER }
  const { engine, lines, host } = engineWith({ cardWorks: true, probe: soft, cards: [IRIS] })
  host.gpuFeatures = async () => SOFTWARE_FEATURES
  host.softwareChosen = () => false
  await engine.ensurePage({ timeoutMs: 1500 })
  assert.ok(lines.some((l) => /^Engine graphics: software \(SwiftShader\); .*\. The browser would not draw on Intel\(R\) Iris\(R\) Xe Graphics \(driver 31\.0\.101\.2111\)/.test(l)), lines.join('\n'))
  assert.equal(engine.graphics.refused, 'card')
  // Chosen: the plain line, and the system's cards never read.
  let read = 0
  const chosen = engineWith({ cardWorks: true, probe: soft })
  chosen.engine.hardware = async () => {
    read++
    return { gpus: [IRIS] }
  }
  chosen.host.gpuFeatures = async () => SOFTWARE_FEATURES
  chosen.host.softwareChosen = () => true
  await chosen.engine.ensurePage({ timeoutMs: 1500 })
  assert.ok(chosen.lines.includes("Engine graphics: software (SwiftShader); no WebGPU adapter, so the engine's searches run on the processor"), chosen.lines.join('\n'))
  assert.equal(read, 0)
  assert.equal(chosen.engine.graphics.refused, undefined)
})

test("a deviation map's search said in the log, once a map: the card, or the processor and why (GP8)", async () => {
  const { mapSearchWords } = await import('../src/engine.js')
  assert.equal(mapSearchWords({ on: 'card', adapter: 'nvidia turing', seconds: 0.64 }), 'Deviation map: nearest faces searched on the graphics card (nvidia turing), the map in 0.64 s')
  assert.equal(
    mapSearchWords({ on: 'processor', why: 'the browser offered no WebGPU adapter', seconds: 12.34 }),
    'Deviation map: nearest faces searched on the processor, as the browser offered no WebGPU adapter, the map in 12.3 s',
  )
  assert.equal(mapSearchWords(undefined), null)
  assert.equal(mapSearchWords({ on: 'elsewhere' }), null)
  // Every answer that carries the map says it; the same map read again is not said twice. An engine that does not say
  // which ran (before Banana Scan has it) says nothing.
  const { engine, lines } = engineWith({ cardWorks: true })
  let search = { on: 'card', adapter: 'nvidia turing', seconds: 0.64 }
  engine.client.callTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ deviation: { map: 'ready', ...(search ? { search } : {}) } }) }] })
  await engine.call('deviation_measure')
  await engine.call('session_state')
  search = { on: 'processor', why: 'the scan has fewer than 100,000 vertices', seconds: 0.2 }
  await engine.call('deviation_measure')
  search = null
  await engine.call('deviation_measure')
  assert.deepEqual(
    lines.filter((l) => l.startsWith('Deviation map:')),
    [
      'Deviation map: nearest faces searched on the graphics card (nvidia turing), the map in 0.64 s',
      'Deviation map: nearest faces searched on the processor, as the scan has fewer than 100,000 vertices, the map in 0.20 s',
    ],
  )
})

test("the map on the reference says its search too, apart from the scan's map (GP10)", async () => {
  const { mapSearchWords } = await import('../src/engine.js')
  assert.equal(
    mapSearchWords({ on: 'card', adapter: 'nvidia turing', seconds: 0.54 }, 'reference'),
    'Deviation map on the reference: nearest scan faces searched on the graphics card (nvidia turing), the map in 0.54 s',
  )
  assert.equal(
    mapSearchWords({ on: 'card', adapter: 'nvidia turing', facing: 'the graphics card was lost', seconds: 15.5 }, 'reference'),
    "Deviation map on the reference: nearest scan faces searched on the graphics card (nvidia turing); those facing a reading's way on the processor, as the graphics card was lost, the map in 15.5 s",
  )
  const { engine, lines } = engineWith({ cardWorks: true })
  const scanMap = { on: 'card', adapter: 'nvidia turing', seconds: 0.64 }
  let onReference = { map: 'running' }
  engine.client.callTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ deviation: { map: 'ready', search: scanMap, on: 'reference', onReference } }) }] })
  await engine.call('deviation_measure')
  onReference = { spacing: 0.4, search: { on: 'processor', why: 'the reference is cut into fewer than 100,000 readings', seconds: 0.31 } }
  await engine.call('session_state')
  await engine.call('session_state')
  assert.deepEqual(
    lines.filter((l) => l.startsWith('Deviation map')),
    [
      'Deviation map: nearest faces searched on the graphics card (nvidia turing), the map in 0.64 s',
      'Deviation map on the reference: nearest scan faces searched on the processor, as the reference is cut into fewer than 100,000 readings, the map in 0.31 s',
    ],
  )
})

test("the fit says which search paired its samples, once a fit (GP11)", async () => {
  const { mapSearchWords } = await import('../src/engine.js')
  assert.equal(
    mapSearchWords({ on: 'card', adapter: 'nvidia turing', seconds: 2.18 }, 'fit'),
    'Alignment: nearest faces for its samples searched on the graphics card (nvidia turing), the fit in 2.18 s',
  )
  const { engine, lines } = engineWith({ cardWorks: true })
  const align = { source: 'auto', rms: 0.014, search: { on: 'card', adapter: 'nvidia turing', seconds: 2.18 } }
  engine.client.callTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ deviation: { align, map: 'idle' } }) }] })
  await engine.call('deviation_align')
  await engine.call('session_state')
  assert.deepEqual(lines.filter((l) => l.startsWith('Alignment:')), ['Alignment: nearest faces for its samples searched on the graphics card (nvidia turing), the fit in 2.18 s'])
})
