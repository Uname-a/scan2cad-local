// SPDX-License-Identifier: AGPL-3.0-only
// The window in a real browser (PLAN QA-1): the page as a client sees it, at the app's sizes, in both levels, with
// no script error and nothing refused by the page's security policy. Headless Chrome or Edge, driven over its
// DevTools pipe as the service drives the engine's page (browser.js), on made-up parts: no engine, no AI model.
//
// It runs where SCANLOCAL_UI_TEST=1 (CI's engine job, which has Chrome), and is skipped elsewhere: a browser and a
// few seconds of WebGL on every local run would be too much for a quick npm test.
//
// The sizes held (PLAN UX-1, UX-2): at 1280 × 800 a finished part shows its sentence, Save STEP, the whole 3D view
// and the tab row without the page scrolling; at the window's smallest, 760 × 560, the sentence, Save STEP and some
// of the 3D view, and another part two clicks away.
import { test as nodeTest, after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const WANTED = process.env.SCANLOCAL_UI_TEST === '1'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-window-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_PORT = '0'
const { findBrowser, PipeCdp } = await import('../src/browser.js')
const exe = WANTED ? findBrowser('') : null
if (WANTED && !exe) throw new Error('SCANLOCAL_UI_TEST=1, but no Chrome or Edge was found')
const skip = !WANTED ? 'the window test runs where SCANLOCAL_UI_TEST=1 (CI)' : false

// ---- Made-up parts: a cube's STL, its picture, a STEP, and what a finished run records.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
function cubeStl(size = 20) {
  const v = (x, y, z) => [x * size, y * size, z * size]
  const quads = [
    [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)],
    [v(0, 0, 1), v(0, 1, 1), v(1, 1, 1), v(1, 0, 1)],
    [v(0, 0, 0), v(0, 0, 1), v(1, 0, 1), v(1, 0, 0)],
    [v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)],
    [v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)],
    [v(1, 0, 0), v(1, 0, 1), v(1, 1, 1), v(1, 1, 0)],
  ]
  const tris = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]])
  const buf = Buffer.alloc(84 + tris.length * 50)
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach((t, i) => t.forEach((p, k) => p.forEach((n, j) => buf.writeFloatLE(n, 84 + i * 50 + 12 + k * 12 + j * 4))))
  return buf
}
const LONG = 'milwaukee-m12-charger-pegboard-adapter-left.stl'
/** A finished part given a true STEP of its cube, a tree, and the feature that made each face: the sketch's extrude all but the top, a cut the top. */
async function makeFeatures(dir, base) {
  const { OcctKernel } = await import('occt-wasm')
  const { readStepFaces } = await import('../src/stepfaces.js')
  const k = await OcctKernel.init()
  const step = k.exportStep(k.makeBox(20, 20, 20))
  k.releaseAll()
  fs.writeFileSync(path.join(dir, 'out', `${base}.step`), step)
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ ...result, step: { file: `${base}.step` } }))
  const { faces } = await readStepFaces(step)
  fs.writeFileSync(path.join(dir, 'made.json'), JSON.stringify(faces.map((f, index) => ({ index, kind: f.kind, centroid: f.at, area: f.area, normal: f.way, by: f.way[2] > 0.9 ? 3 : 2 }))))
  const row = (id, name, kind, more = {}) => ({ id, name, kind, status: 'ok', ...more })
  fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ features: [row(1, 'Outline', 'sketch', { dimensions: [] }), row(2, 'Block', 'extrude', { from: [1], value: 20, unit: 'mm', label: 'depth', editable: true }), row(3, 'Top cut', 'extrude'), row(4, 'Join', 'boolean')], parameters: [] }))
}
function makePart(jobsDir, i, name, { status = 'done', summary = {}, warnings = [] } = {}) {
  const id = `20261118-1200${String(i).padStart(2, '0')}-a${String(i).padStart(5, '0')}`
  const dir = path.join(jobsDir, id)
  const base = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '_')
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  // A scan, so the part can be put in the queue (the queue test holds it; nothing is built).
  fs.writeFileSync(path.join(dir, 'input', 'scan.stl'), cubeStl())
  fs.writeFileSync(path.join(dir, 'out', `${base}.stl`), cubeStl())
  fs.writeFileSync(path.join(dir, 'out', `${base}.step`), 'ISO-10303-21;\nEND-ISO-10303-21;\n')
  fs.writeFileSync(path.join(dir, 'out', `${base}_model.png`), PNG_1PX)
  const outputs = fs.readdirSync(path.join(dir, 'out'))
  const created = `2026-11-18T12:00:${String(i).padStart(2, '0')}.000Z`
  fs.writeFileSync(
    path.join(dir, 'job.json'),
    JSON.stringify({ id, name, status, stage: 'report', progress: 100, created, finished: created, outputs, result: { withinT: 97.9, T: 0.1, route: 'agent', manifold: true, warnings: 0, inferred: 1, ...summary }, hints: [], frame: null, source: 'upload' }),
  )
  fs.writeFileSync(
    path.join(dir, 'result.json'),
    JSON.stringify({
      id,
      name,
      route: 'agent',
      finished: created,
      tolerance: { T: 0.1 },
      review: { withinT: 97.9, rms: 0.06 },
      bands: { tolerable: { mm: 0.25, pct: 99.3 } },
      stl: { manifold: true },
      warnings,
      agent: {
        usage: { turns: 40, cost: 0.15, costKnown: true },
        finish: {
          status: 'met',
          summary: 'A plate with four holes.',
          inferred: [{ region: 'The underside', evidence: 'Not scanned; flat by the walls round it.', at: [10, 10, 0] }],
          choices: [{ built: 'the Ø6 bore runs through', other: 'blind, 12 mm deep', instruction: 'Make the Ø6 bore blind, 12 mm deep.' }],
          assumptions: ['T = ±0.1 mm: the source is a CAD tessellation (noise 0), so T is the process value the pipeline estimated, not the scatter.', 'Snapped the bore to Ø6.0 within T.'],
        },
      },
    }),
  )
  return id
}

// ---- The browser, over its DevTools pipe.
const ids = []
let changed
let svc
let proc
let cdp
let session
const problems = []
before(async () => {
  if (skip) return
  for (let i = 1; i <= 6; i++) ids.push(makePart(path.join(tmp, 'jobs'), i, i === 6 ? LONG : `part ${i}.stl`))
  await makeFeatures(path.join(tmp, 'jobs', ids[4]), 'part_5')
  // One the person changed, with angles still off: the oldest, so the last in the list.
  changed = makePart(path.join(tmp, 'jobs'), 0, 'changed.stl', { status: 'changed', summary: { withinT: 99.6, anglesOff: 3 } })
  const { startService } = await import('../src/service.js')
  svc = await startService({ port: 0, log: () => {}, openInbox: false })
  proc = spawn(exe, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${path.join(tmp, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  cdp = new PipeCdp(proc.stdio[3], proc.stdio[4])
  cdp.onEvent = (msg) => {
    if (msg.sessionId !== session) return
    const p = msg.params ?? {}
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`)
    else if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') problems.push(`console.error: ${(p.args ?? []).map((a) => a.value ?? a.description).join(' ')}`)
    // A missing reading answers 404 (the app asks for what a part may not have): not a fault of the page.
    else if (msg.method === 'Log.entryAdded' && p.entry?.level === 'error' && p.entry.source !== 'network') problems.push(`${p.entry.source}: ${p.entry.text}`)
  }
  for (let i = 0; i < 40; i++) {
    try {
      await cdp.send('Browser.getVersion', {}, undefined, 1000)
      break
    } catch {
      await new Promise((r) => setTimeout(r, 250))
    }
  }
  const { targetInfos } = await cdp.send('Target.getTargets')
  const page = targetInfos.find((t) => t.type === 'page')
  session = (await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable']) await send(m)
})
after(async () => {
  await cdp?.send('Browser.close', {}, undefined, 3000).catch(() => {})
  proc?.kill()
  await svc?.close()
})

// Every wait below is for the thing itself, with a limit no loaded machine should reach: a pass takes no longer for it.
const LIMIT = 60000
const send = (method, params = {}, timeoutMs = LIMIT) => cdp.send(method, params, session, timeoutMs)
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(`${expression.slice(0, 80)}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value
}
async function until(expression, what, ms = LIMIT) {
  const end = Date.now() + ms
  for (;;) {
    if (await js(expression)) return
    if (Date.now() > end) throw new Error(`Waited ${ms / 1000} s for ${what}`)
    await new Promise((r) => setTimeout(r, 150))
  }
}
/** The page drawn anew, twice over: what the last action asked for at the next frame is on screen. */
const drawn = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))')
async function size(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await until(`innerWidth === ${width} && innerHeight === ${height}`, `a window of ${width} × ${height}`)
  await new Promise((r) => setTimeout(r, 300))
  await drawn()
}
async function open(hash = '') {
  await send('Page.navigate', { url: `${svc.url}${hash}` })
  await until("document.readyState === 'complete' && !!document.querySelector('#jobs')", 'the page')
}
/** Where an element is on screen: its box, whether it is drawn, and whether it is the one under its own middle. */
const where = (sel) =>
  js(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 10))))
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, shown: r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden', onTop: !!top && (el === top || el.contains(top)), vh: innerHeight, vw: innerWidth }
  })()`)
const inView = (r) => r && r.shown && r.top >= 0 && r.bottom <= r.vh + 0.5 && r.left >= 0 && r.right <= r.vw + 0.5
// The model itself in the view: its size stands beside the name once it is there (detail.js select puts it away, view.js
// showSize brings it back). The note under the view may still be the part's before.
/** What of the part's page is there and what is not: said when a wait for it runs out. */
const partState = () =>
  js(`JSON.stringify({ loading: !!document.querySelector('#detail.loading'), size: document.querySelector('#d-size').hidden ? null : document.querySelector('#d-size').textContent, cover: !document.querySelector('#v-loading').hidden, note: document.querySelector('#v-note').textContent.slice(0, 60), hash: location.hash, notes: !!document.querySelector('#tour') })`)
const settle = async () => {
  await until("!document.querySelector('#detail.loading') && !document.querySelector('#d-size').hidden && document.querySelector('#v-loading').hidden && document.querySelector('#v-note').textContent.length > 0", 'the part in the 3D view').catch(async (err) => {
    throw new Error(`${err.message}: ${await partState().catch(() => 'the page does not answer')}`)
  })
  await drawn()
}
const level = async (l) => {
  await js(`document.querySelector('.level [data-level="${l}"]').click()`)
  await until(`document.body.dataset.level === '${l}'`, `the ${l} level`)
  await new Promise((r) => setTimeout(r, 200))
  await drawn()
}

/** A part taken out of the list; one just added may have a file still being read, which Windows will not move. */
async function gone(id) {
  for (const end = Date.now() + 10000; ; await new Promise((r) => setTimeout(r, 200))) {
    try {
      return svc.jobs.remove(id)
    } catch (err) {
      if (err.code !== 'busy' || Date.now() > end) throw err
    }
  }
}

/** After a test that failed part way: nothing in line, no scan it added, the page anew on a finished part in Simple. */
async function recover() {
  for (const j of svc.jobs.list()) {
    if (['queued', 'running'].includes(j.status)) svc.jobs.cancel(j.id)
    if (j.id !== changed && !ids.includes(j.id)) await gone(j.id)
  }
  svc.jobs.setQueue({ paused: false })
  svc.settings.update({ engine: { consent: true }, setup: { done: true, choice: 'skip' }, pipeline: { useLlm: false }, ui: { tour: { cad: true, clean: true } } })
  await size(1280, 800)
  await send('Page.navigate', { url: 'about:blank' })
  await open(`#job=${ids[5]}`)
  await settle()
  await level('simple')
}
/** A test of the page. One that fails leaves the page as the next expects it, so it does not take that one with it. */
const test = (name, opts, run) =>
  nodeTest(name, opts, async (t) => {
    try {
      await run(t)
    } catch (err) {
      await recover().catch((e) => t.diagnostic(`The page could not be put back: ${e.message}`))
      throw err
    }
  })

test('first run: the setup alone', { skip }, async () => {
  await size(1280, 800)
  await open()
  await until("document.body.classList.contains('first-run')", 'the setup')
  const setup = await where('#setup')
  assert.ok(setup.shown && setup.top >= 0 && setup.top < setup.vh / 2, `the setup is on screen (${Math.round(setup.top)}–${Math.round(setup.bottom)} of ${setup.vh})`)
  assert.equal(await js("getComputedStyle(document.querySelector('.side')).display"), 'none', 'nothing else beside it')
  // The smallest window: the setup has it whole, not the row the side would have (PLAN UX-10).
  await size(760, 560)
  const pane = await where('#pane')
  assert.ok(pane.height > 400, `the setup has the window (${Math.round(pane.height)} px)`)
  await size(1280, 800)
})

test('the first look round: three notes once, beside what they name, and again from Help', { skip }, async () => {
  // Seen for a cleanup already, so none comes over what the tests below try there.
  svc.settings.update({ engine: { consent: true }, setup: { done: true, choice: 'skip' }, pipeline: { useLlm: false }, ui: { tour: { clean: true } } })
  await size(1280, 800)
  await open(`#job=${ids[5]}`)
  await until("!!document.querySelector('#tour')", 'the notes by themselves')
  const over = () => js(`(() => {
    const box = (e) => e.getBoundingClientRect()
    const n = box(document.querySelector('#tour'))
    const rings = [...document.querySelectorAll('.tour-ring')].map(box)
    return { rings: rings.length, covers: rings.some((r) => n.left < r.right && n.right > r.left && n.top < r.bottom && n.bottom > r.top), whole: n.left >= 0 && n.top >= 0 && n.right <= innerWidth && n.bottom <= innerHeight, said: document.querySelector('#tour-n').textContent }
  })()`)
  for (let i = 1; i <= 3; i++) {
    const o = await over()
    assert.ok(o.rings > 0 && !o.covers && o.whole, `note ${i} stands beside what it names, whole in the window: ${JSON.stringify(o)}`)
    assert.equal(o.said, `${i} of 3`)
    await js("document.querySelector('#tour-next').click()")
  }
  assert.equal(await js("document.querySelectorAll('#tour, .tour-ring').length"), 0, 'gone after the last')
  await until("fetch('/api/state').then((r) => r.json()).then((s) => s.settings.ui.tour.cad)", 'kept as seen')
  await open()
  await open(`#job=${ids[5]}`)
  await settle()
  await until("document.querySelector('#v-loading').hidden", 'the part loaded')
  await new Promise((r) => setTimeout(r, 2500))
  assert.equal(await js("!!document.querySelector('#tour')"), false, 'not a second time')
  await js("document.querySelector('#h-tour').click()")
  assert.equal(await js("!!document.querySelector('#tour')"), true, 'again from Help')
  await js("document.querySelector('#tour-skip').click()")
})

test('a part drawn again while it loads: "Loading the part…" goes once it is there', { skip }, async () => {
  svc.settings.update({ engine: { consent: true }, setup: { done: true, choice: 'skip' }, pipeline: { useLlm: false }, ui: { tour: { cad: true, clean: true } } })
  await size(1280, 800)
  // The page anew: the test before left the second part on it, which a slow machine would take for the first one there.
  await send('Page.navigate', { url: 'about:blank' })
  await open(`#job=${ids[4]}`)
  await settle()
  // Its files slow to come, and its record read again meanwhile, as a change to it does.
  await js(`(() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('/out/') ? new Promise((r) => setTimeout(r, 700)).then(() => f(u, o)) : f(u, o)) })()`)
  // The cover is up for half a second: noted in the page, which a busy machine cannot make it miss.
  await js("(() => { const c = document.querySelector('#v-loading'); new MutationObserver(() => c.hidden || (window.coverSeen = true)).observe(c, { attributes: true }) })()")
  await js(`(async () => { location.hash = 'job=${ids[5]}'; await new Promise((r) => setTimeout(r, 60)); window.dispatchEvent(new HashChangeEvent('hashchange')) })()`)
  await until('window.coverSeen === true', 'the cover')
  await settle()
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(await js("document.querySelector('#v-loading').hidden"), true, 'and it stays away')
  await send('Page.navigate', { url: 'about:blank' })
})

test('a finished part at 1280 × 800: its sentence, Save STEP, the whole view and the request or the tabs, nothing scrolled', { skip }, async () => {
  svc.settings.update({ engine: { consent: true }, setup: { done: true, choice: 'skip' }, pipeline: { useLlm: false } })
  await size(1280, 800)
  await open(`#job=${ids[5]}`)
  await settle()
  for (const l of ['simple', 'engineer']) {
    await level(l)
    const scroll = await js('document.scrollingElement.scrollHeight - innerHeight')
    assert.ok(scroll <= 1, `${l}: the page itself does not scroll (${scroll} px)`)
    for (const sel of ['#d-verdict', '#d-save']) assert.ok(inView(await where(sel)), `${l}: ${sel} on screen`)
    const view = await where('#d-viewer')
    assert.ok(inView(view), `${l}: the whole 3D view on screen (${Math.round(view?.top)}–${Math.round(view?.bottom)} of ${view?.vh})`)
    assert.ok(view.height >= 280, `${l}: the view is a usable size (${Math.round(view.height)} px)`)
    // Simple has the request under the view, and no tabs (tabs.js).
    const under = l === 'simple' ? '.ask' : '#d-tabs'
    const it = await where(under)
    assert.ok(inView(it) && it.onTop, `${l}: ${under} on screen, under nothing (${Math.round(it?.top)}–${Math.round(it?.bottom)})`)
    assert.equal((await where('#d-tabs')).shown, l === 'engineer', `${l}: the tab row`)
  }
  await level('simple')
})

/** The heights a view is drawn at, frame by frame, from the page's start until `there` and a moment more. */
async function heights(sel, hash, there) {
  const source = `addEventListener('DOMContentLoaded', () => { const seen = (window.__heights = []); const look = () => { const h = Math.round(document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect().height ?? 0); if (h && seen.at(-1) !== h) seen.push(h); requestAnimationFrame(look) }; look() })`
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source })
  await send('Page.navigate', { url: 'about:blank' })
  await open(hash)
  await there()
  await new Promise((r) => setTimeout(r, 600))
  await drawn()
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  return js('window.__heights')
}
test('the 3D view keeps its height from the first frame, as the model and the words under it come in', { skip }, async () => {
  for (const l of ['engineer', 'simple']) {
    await level(l)
    const seen = await heights('#d-viewer', `#job=${ids[5]}`, settle)
    assert.equal(seen.length, 1, `${l}: ${seen.join(', ')} px`)
  }
})

test('the list: a long name whole (up to three lines, as wide fonts need), its picture one view of the part', { skip }, async () => {
  const name = await js(`(() => { const b = [...document.querySelectorAll('#jobs .job')].find((x) => x.textContent.includes(${JSON.stringify(LONG)})); const n = b?.querySelector('.jn'); return n && { cut: n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1, title: b.title || n.title } })()`)
  assert.ok(name, 'the long name is listed')
  assert.equal(name.cut, false, 'not cut')
  assert.match(name.title, /milwaukee-m12-charger-pegboard-adapter-left/)
})

test('the list as pictures and back; two parts in a group, which folds, one kept at the top (STUDIO.md W56, W58)', { skip }, async () => {
  const names = () => js("[...document.querySelectorAll('#jobs > li')].map((l) => (l.dataset.group ? `[${l.dataset.group}]` : (l.querySelector('.jn')?.textContent ?? '*')))")
  const before = await names()
  await js("document.querySelector('#j-pictures').click()")
  await until("document.querySelector('#jobs').classList.contains('grid')", 'the grid')
  // The made-up parts' sheet shows no part: their first letters in its place, two tiles across.
  await until("document.querySelectorAll('#jobs .ini').length > 2", 'the letters')
  const [one, two] = [await where('#jobs li:nth-child(1) .job'), await where('#jobs li:nth-child(2) .job')]
  assert.ok(one.shown && two.left > one.right && Math.abs(one.top - two.top) < 1, 'two side by side')
  await js("document.querySelector('#j-pictures').click()")
  await js("document.querySelector('#j-select').click()")
  for (const n of [2, 3]) await js(`document.querySelector('#jobs li:nth-child(${n}) .pick').click()`)
  await js("document.querySelector('#j-sel-group').click()")
  await until("document.querySelector('#ask-dlg').open", 'the group’s name asked')
  await js("document.querySelector('#ask-input').value = 'Miller'; document.querySelector('#ask-yes').click()")
  await until("!!document.querySelector('#jobs [data-group=miller]') && document.querySelector('#jobs-sel').hidden", 'the group')
  assert.deepEqual((await names()).slice(0, 5), [before[0], '[miller]', before[1], before[2], before[3]])
  await js("document.querySelector('#jobs .gfold').click()")
  assert.deepEqual((await names()).slice(0, 3), [before[0], '[miller]', before[3]], 'folded')
  await js("document.querySelector('#jobs .gfold').click()")
  await js("document.querySelector('#jobs li:nth-child(3) .pin').click()")
  await until("!!document.querySelector('#jobs li.pinned .job')", 'the pin')
  assert.deepEqual((await names()).slice(0, 3), ['*', before[1], before[0]], 'at the top')
  await js("fetch('/api/parts/place', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [...document.querySelectorAll('#jobs li[data-id]')].map((l) => l.dataset.id), group: '', pinned: false }) }).then((r) => r.status)")
  await until("!document.querySelector('#jobs .ghead')", 'the list as it was')
  assert.deepEqual(await names(), before)
})

test('Simple: the inferred regions and the choices first, the working notes folded', { skip }, async () => {
  const line = await js("({ said: document.querySelector('#d-assumed-go').textContent, marks: document.querySelector('#d-assumed-show').hidden })")
  assert.deepEqual(line, { said: '2 things the model assumed', marks: false })
  const notes = await js("(() => { const d = document.querySelector('#a-other')?.closest('details'); return { folded: !!d && !d.open, inferred: document.querySelector('#a-inferred').textContent } })()")
  assert.match(notes.inferred, /underside/)
  assert.equal(notes.folded, true, 'the other decisions sit under Details')
})

test('a part says the same of itself in the list and at its head; Simple names no switch it does not have', { skip }, async () => {
  await level('simple')
  await js(`document.querySelector('#jobs li[data-id="${changed}"] .job').click()`)
  await until("document.querySelector('#d-name').textContent === 'changed.stl' && !document.querySelector('#detail.loading')", 'the changed part')
  await settle()
  const said = await js(`({ badge: document.querySelector('#jobs li[data-id="${changed}"] .badge').textContent, head: document.querySelector('#d-verdict').textContent })`)
  assert.equal(said.badge, 'Good match')
  assert.ok(said.head.startsWith(said.badge), `the head and the list agree ("${said.head}")`)
  const words = await js("[...document.querySelectorAll('#detail *')].filter((e) => !e.children.length && e.getClientRects().length).map((e) => e.textContent).join(' ')")
  assert.doesNotMatch(words, /Inferred/)
})

test('Engineer: the panel beside the view, the open tool in it, the marks of a list by its button; stacked where there is no room', { skip }, async () => {
  await size(1366, 820)
  await level('engineer')
  await js(`document.querySelector('#jobs li[data-id="${ids[5]}"] .job').click()`)
  await until(`document.querySelector('#d-name').textContent === ${JSON.stringify(LONG)} && !document.querySelector('#detail.loading')`, 'the part')
  await settle()
  const view = await where('#d-viewer')
  const dock = await where('#d-dock')
  assert.ok(inView(view) && inView(dock) && dock.left >= view.right, `side by side (view to ${Math.round(view.right)}, panel from ${Math.round(dock.left)})`)
  assert.ok(view.height >= 480, `the view has the height (${Math.round(view.height)} px of ${view.vh})`)
  assert.equal(await js("(() => { const p = document.querySelector('#pane'); return p.scrollHeight - p.clientHeight })()"), 0, 'the pane does not scroll')
  await js(`document.querySelector('[data-tool="measure"]').click()`)
  const panel = await where('#v-panels')
  assert.ok(inView(panel) && panel.left >= dock.left - 1, 'the tool’s options at the top of the panel')
  assert.equal(await js("document.querySelector('#v-panel-h').textContent"), 'Measure')
  assert.equal((await where('#d-viewer')).height, view.height, 'the view as tall with a tool open')
  await js("document.querySelector('#v-panel-x').click()")
  assert.equal((await where('#v-panels')).shown, false, 'closed by its cross')
  await js(`document.querySelector('#d-stats [data-go="assumed"]').click()`)
  assert.deepEqual(await js("({ tab: document.querySelector('[data-dtab][aria-selected=true]').dataset.dtab, on: document.querySelector('#a-show').getAttribute('aria-pressed') })"), { tab: 'summary', on: 'true' })
  // Folded, the list is a strip and its parts are still a click away; the view is wider.
  await js("document.querySelector('#side-fold').click()")
  await until(`document.querySelector('#d-viewer').getBoundingClientRect().width > ${view.right - view.left + 100}`, 'the wider view')
  assert.ok(inView(await where('#jobs .job')), 'a part in the strip')
  await js("document.querySelector('#side-fold').click()")
  // No room for both: one over the other, and no wider than the pane.
  await size(1000, 780)
  await until("!document.body.classList.contains('bench')", 'the stacked page')
  assert.ok((await js("(() => { const p = document.querySelector('#pane'); return p.scrollWidth - p.clientWidth })()")) <= 0, 'nothing sideways')
  await level('simple')
})

test('Engineer: a feature picked in the list is lit on the part, and a face clicked on the part finds its feature', { skip }, async () => {
  await size(1366, 820)
  await level('engineer')
  await js(`document.querySelector('#jobs li[data-id="${ids[4]}"] .job').click()`)
  await until("document.querySelector('#d-name').textContent === 'part 5.stl' && !document.querySelector('#detail.loading')", 'the part')
  await settle()
  await until("!document.querySelector('[data-dtab=features]').hidden", 'its features')
  await js("document.querySelector('[data-dtab=features]').click()")
  const pick = (name) => js(`[...document.querySelectorAll('#t-features .fname')].find((b) => b.textContent === '${name}').click()`)
  const said = () => js("document.querySelector('#v-feature').hidden ? null : document.querySelector('#v-feature-text').textContent")
  const on = () => js("[...document.querySelectorAll('#t-features li.on .fname')].map((b) => b.textContent).join()")
  await pick('Block')
  // Picked while the part may still be loading: said in full once its faces are there.
  await until("document.querySelector('#v-feature-text').textContent === 'Block extrude · 5 faces'", 'its faces')
  assert.equal(await on(), 'Block')
  await pick('Outline')
  assert.deepEqual([await said(), await on()], ['Outline sketch · used by Block · 5 faces', 'Outline'])
  await pick('Join')
  assert.equal(await said(), 'Join combine · no face of its own on the finished part')
  await pick('Join')
  assert.deepEqual([await said(), await on()], [null, ''], 'the same one again lets it go')
  // From above, a click on the middle of the view is on the top.
  const click = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    await new Promise((r) => setTimeout(r, 200))
    await drawn()
  }
  await js("document.querySelector('#v-cube [data-view=top]').click(), document.querySelector('[data-dtab=summary]').click()")
  // The view turned is drawn at the next frame.
  await new Promise((r) => setTimeout(r, 400))
  await drawn()
  const v = await where('#d-viewer')
  await click((v.left + v.right) / 2 + 30, (v.top + v.bottom) / 2 + 30)
  assert.equal(await said(), 'Top cut extrude · 1 face')
  assert.ok((await where('#v-feature-list')).onTop, 'the way to its line in the list')
  await js("document.querySelector('#v-feature-list').click()")
  assert.deepEqual([await on(), await js("document.querySelector('#d-tree').closest('[data-dpane]').hidden"), (await where('#v-feature-list')).shown], ['Top cut', false, false])
  await click(v.left + 25, (v.top + v.bottom) / 2)
  assert.equal(await said(), null, 'a click beside the part lets it go')
  await pick('Block')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  assert.equal(await said(), null, 'and so does Escape')
  // A change that could not be made (STUDIO.md W54): why, in sight with the list scrolled down, and the number typed kept.
  const refused = await js(`(async () => {
    const [{ showTree, tree }, { detail }] = await Promise.all([import('/app/tree.js'), import('/app/core.js')])
    const field = document.querySelector('#d-tree input[data-type]')
    field.value = '7'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    tree.busy = true
    // As the service leaves it: the part as it stood, the run ended now.
    await showTree({ ...detail.job, finished: new Date().toISOString(), error: 'The change was not made: no.' })
    const list = document.querySelector('#d-tree').closest('[data-dpane]')
    list.scrollTop = 1e6
    const box = document.querySelector('#t-error')
    const r = box.getBoundingClientRect()
    const seen = { text: box.textContent, top: box.contains(document.elementFromPoint(r.left + 5, r.top + 5)), typed: field.isConnected && field.value, busy: tree.busy }
    document.querySelector('#t-discard').click()
    return { ...seen, after: box.hidden }
  })()`)
  assert.deepEqual(refused, { text: 'The change was not made: no.', top: true, typed: '7', busy: false, after: true })
  // Under the view in a small window: a name picked down the list brings the view back, a face clicked leaves it there.
  // A low window, so the page scrolls well past the view's top whatever fonts the system has; and the view is looked
  // for in the pane it scrolls in, which begins under the app's bar, not in the whole window.
  await size(1000, 600)
  await until("!document.body.classList.contains('bench')", 'the stacked page')
  await js("document.querySelector('#pane').scrollTop = 1e6")
  const inPane = "(() => { const [r, p] = ['#d-viewer', '#pane'].map((s) => document.querySelector(s).getBoundingClientRect()); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1 })()"
  assert.equal(await js(inPane), false, 'the view scrolled away')
  await pick('Block')
  await until(inPane, 'the view scrolled back')
  const w = await where('#d-viewer')
  await click((w.left + w.right) / 2 + 20, (w.top + w.bottom) / 2 + 20)
  assert.equal(await said(), 'Top cut extrude · 1 face')
  assert.ok(Math.abs((await where('#d-viewer')).top - w.top) < 5, 'the page stays with the view')
  await level('simple')
  assert.equal(await said(), null, 'nothing of it in Simple')
})

test('at 760 × 560: the sentence, Save STEP and some of the view; another part two clicks away', { skip }, async () => {
  await size(760, 560)
  await open(`#job=${ids[5]}`)
  await settle()
  for (const l of ['simple', 'engineer']) {
    await level(l)
    for (const sel of ['#d-verdict', '#d-save']) assert.ok(inView(await where(sel)), `${l}: ${sel} on screen`)
    const view = await where('#d-viewer')
    assert.ok(view.top < view.vh - 80, `${l}: the 3D view begins on screen (at ${Math.round(view.top)} of ${view.vh})`)
  }
  await level('simple')
  // The menus are within the window, scrolled where they are longer (PLAN UX-10).
  for (const menu of ['#d-more', '#v-more']) {
    await js(`document.querySelector('${menu} > button').click()`)
    const r = await where(`${menu} .menu-list`)
    assert.ok(r?.shown && r.left >= 0 && r.right <= r.vw && r.bottom <= r.vh, `${menu} within the window (${Math.round(r?.left)}–${Math.round(r?.right)}, to ${Math.round(r?.bottom)})`)
    await js('document.body.click()')
  }
  const toggle = await where('#side-toggle')
  assert.ok(inView(toggle) && toggle.onTop, 'Parts is on screen')
  await js("document.querySelector('#side-toggle').click()")
  const other = `#jobs li:nth-child(2) .job`
  // Within the list (it scrolls on its own), as a person would bring it up.
  await js(`document.querySelector(${JSON.stringify(other)}).scrollIntoView({ block: 'nearest' })`)
  const r = await where(other)
  assert.ok(inView(r) && r.onTop, 'the list opens over the page, another part on screen')
  const otherName = await js(`document.querySelector(${JSON.stringify(other)}).querySelector('.jn').textContent`)
  await js(`document.querySelector(${JSON.stringify(other)}).click()`)
  await until(`document.querySelector('#d-name').textContent === ${JSON.stringify(otherName)}`, 'the other part')
  assert.equal(await js("document.body.classList.contains('side-open')"), false, 'the list closes again')
})

test('Settings: opened, saved, closed', { skip }, async () => {
  await size(1280, 800)
  await js("document.querySelector('#btn-settings').click()")
  await until("document.querySelector('#settings').open", 'Settings')
  await js("document.querySelector('#s-save').click()")
  await until("!document.querySelector('#settings').open", 'Settings to close')
})

test('New scan: a drop opens it with what each file is taken for, then shows the scan, its settings folded; with that off it starts, and ticked, a drop goes straight in', { skip }, async () => {
  // Held: nothing is built here.
  svc.jobs.setQueue({ paused: true })
  await level('simple')
  const cube = cubeStl().toString('base64')
  const dropOn = (sel, names) =>
    js(`(() => {
      const bytes = Uint8Array.from(atob('${cube}'), (c) => c.charCodeAt(0))
      const dt = new DataTransfer()
      for (const n of ${JSON.stringify(names)}) dt.items.add(new File([/\\.stl$/.test(n) ? bytes : 'x'], n))
      document.querySelector('${sel}').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    })()`)
  const jobs = () => svc.jobs.list().map((j) => j.name)
  const before = jobs().length
  await dropOn('#pane', ['bracket.stl', 'bracket.step', 'notes.docx'])
  await until("document.querySelector('#new-dlg').open && document.querySelectorAll('#new-files li').length === 3", 'New scan with the files')
  assert.deepEqual(await js("[...document.querySelectorAll('#new-files li .dim')].map((e) => e.textContent.split(' · ')[0])"), ['Scan', 'CAD part to check against', 'Not used'])
  assert.equal(await js("document.querySelector('#new-go').textContent"), 'Next: look at the scan')
  assert.equal(jobs().length, before, 'nothing starts by itself')
  // Without the STEP and the notes, a second scan beside it: two parts, or one in pieces.
  await js("document.querySelector('[data-new-drop=\"2\"]').click()")
  await until("document.querySelectorAll('#new-files li').length === 2", 'the notes taken out')
  await js("document.querySelector('[data-new-drop=\"1\"]').click()")
  await until("document.querySelector('#new-go').textContent === 'Next: look at the scan'", 'the scan alone')
  await js("document.querySelector('#new-go').click()")
  // Shown before it runs (look.js), what was just answered folded, one button to build it.
  await until("!document.querySelector('#d-look').hidden && document.querySelector('#lk-facts').textContent.includes('triangles')", 'the scan shown')
  assert.deepEqual(await js("({ open: document.querySelector('#lk-set').open, start: document.querySelector('#lk-start').textContent, dlg: document.querySelector('#new-dlg').open })"), { open: false, start: 'Build this part', dlg: false })
  for (const l of ['simple', 'engineer']) {
    await level(l)
    const go = await where('#lk-start')
    assert.ok(inView(go) && go.onTop, `${l}: its button on screen`)
    const view = await where('#d-viewer')
    assert.ok(inView(view) && view.bottom - view.top >= 280, `${l}: the scan in view (${Math.round(view.top)}–${Math.round(view.bottom)})`)
    assert.equal(await js("document.querySelector('#d-dock').contains(document.querySelector('#d-look'))"), l === 'engineer', `${l}: where its panel stands`)
  }
  await level('simple')
  assert.equal(svc.jobs.list().find((j) => j.name === 'bracket.stl').status, 'draft', 'not started by itself')
  await js("document.querySelector('#lk-start').click()")
  await until("document.querySelector('#d-look').hidden", 'started')
  // Turned off, New scan's own button builds.
  await js(`import('/app/core.js').then(async (c) => { await c.api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { lookFirst: false } }) }); c.state.settings.pipeline.lookFirst = false })`)
  await dropOn('#pane', ['cover.stl', 'lid.stl'])
  await until("document.querySelector('#new-go').textContent === 'Build 2 parts'", 'both scans')
  assert.equal((await where('#next-pieces-row')).shown, true, 'one part in pieces is offered')
  await js("document.querySelector('#new-go').click()")
  await until(`[...document.querySelectorAll('#jobs .jn')].filter((e) => ['cover.stl', 'lid.stl'].includes(e.textContent)).length === 2`, 'both in the list')
  assert.equal(await js("document.querySelector('#new-dlg').open"), false)
  // Ticked, a drop goes straight in.
  await js("document.querySelector('#new-straight').click()")
  await dropOn('#pane', ['third.stl'])
  await until("[...document.querySelectorAll('#jobs .jn')].some((e) => e.textContent === 'third.stl')", 'the third, at once')
  assert.equal(await js("document.querySelector('#new-dlg').open"), false)
  await js("document.querySelector('#new-straight').click()")
  await until("!document.querySelector('#jobs .up, #d-upload:not([hidden])')", 'the uploads done')
  for (const j of svc.jobs.list().filter((x) => ['bracket.stl', 'cover.stl', 'lid.stl', 'third.stl'].includes(x.name))) {
    svc.jobs.cancel(j.id)
    await gone(j.id)
  }
  svc.jobs.setQueue({ paused: false })
})

test('the queue strip: held with parts waiting, then set for a time; waiting parts show their place, not an old run', { skip }, async () => {
  await size(1280, 800)
  assert.equal(await js("document.querySelector('#q-strip').hidden"), true, 'no queue: no strip')
  // Held first, so nothing is built (no engine here); two parts put in line.
  svc.jobs.setQueue({ paused: true })
  svc.jobs.start(ids[0])
  svc.jobs.start(ids[1])
  await open(`#job=${ids[1]}`)
  await until("!document.querySelector('#q-strip').hidden", 'the queue strip')
  const held = await js("({ cls: document.querySelector('#q-strip').className, title: document.querySelector('#q-title').textContent, main: document.querySelector('#q-main').textContent })")
  assert.match(held.cls, /\bpaused\b/)
  assert.match(held.title, /Paused · 2 waiting/)
  assert.equal(held.main, 'Resume')
  // A low window with the strip shown: the list keeps room for its parts (PLAN UX-10).
  await size(900, 650)
  const list = await where('#jobs')
  assert.ok(list.height >= 140, `the parts' list is ${Math.round(list.height)} px`)
  await size(1280, 800)
  // A part's own event may come before the queue's: its place follows.
  await until("[...document.querySelectorAll('#jobs .badge')].some((b) => b.textContent === '#2 in line')", 'the places in line')
  const badges = await js("[...document.querySelectorAll('#jobs .job')].map((b) => b.querySelector('.badge').textContent)")
  assert.ok(badges.includes('Next') && badges.includes('#2 in line'), `places in line shown (${badges.join(', ')})`)
  // A waiting part shows no earlier run's steps or time, only that it waits.
  await until("!document.querySelector('#detail.loading')", 'the waiting part')
  const steps = await js("({ done: document.querySelectorAll('#d-steps li.done').length, time: document.querySelector('#d-steps .run-time')?.textContent ?? '' })")
  assert.equal(steps.done, 0, 'no step ticked from an earlier run')
  assert.doesNotMatch(steps.time, /so far/)
  assert.match(steps.time, /paused/i)
  // Set for a time: the count, the time and how long until it.
  svc.jobs.setQueue({ runAt: '23:59' })
  await until("/\\bscheduled\\b/.test(document.querySelector('#q-strip').className)", 'the strip set for a time')
  const set = await js("({ title: document.querySelector('#q-title').textContent, sub: document.querySelector('#q-sub').textContent, main: document.querySelector('#q-main').textContent })")
  assert.match(set.title, /2 parts start at/)
  assert.match(set.sub, /^in /)
  assert.equal(set.main, 'Start now')
  // Back as it was: the two taken out of line, the queue released with nothing in it.
  for (const id of ids.slice(0, 2)) svc.jobs.cancel(id)
  svc.jobs.setQueue({ paused: false })
  await until("document.querySelector('#q-strip').hidden", 'the strip to go')
})

test('parts nobody pressed for that would use a paid AI model: said with the model in the list and in the part, let go one by one or all at once (STUDIO.md W77)', { skip }, async () => {
  await size(1280, 800)
  await level('simple')
  // A made-up model at an address that does not exist, never called: the queue is held all along.
  svc.jobs.setQueue({ paused: true })
  svc.settings.update({ keys: { custom: { baseUrl: 'https://models.invalid/v1', apiKey: 'made-up' } }, llm: { provider: 'custom', model: 'made-up' }, pipeline: { useLlm: true } })
  // Parts of its own: the tests after this one count what the others have in their logs.
  const mine = ['asks 1.stl', 'asks 2.stl', 'asks 3.stl'].map((name) => {
    const { id } = svc.jobs.create({ name })
    fs.writeFileSync(svc.jobs.inputPath(id, 'scan.stl'), cubeStl())
    svc.jobs.start(id)
    return id
  })
  const model = svc.jobs.summary(svc.jobs.get(mine[0])).asks[0]
  assert.match(model, /made-up$/)
  await open(`#job=${mine[0]}`)
  await until("document.querySelectorAll('#jobs .jask').length === 3 && !document.querySelector('#d-ask').hidden", 'the three asked about')
  await until("!document.querySelector('#detail.loading')", 'the part')
  const row = await js(`(() => {
    const li = [...document.querySelectorAll('#jobs li')].find((x) => x.querySelector('.jask') && x.textContent.includes('asks 1'))
    return { badge: li.querySelector('.badge').textContent, turn: li.querySelector('.badge').classList.contains('turn'), text: li.textContent, buttons: [...li.querySelectorAll('.jask button')].map((b) => b.textContent), bar: !!li.querySelector('.jbar') }
  })()`)
  assert.equal(row.badge, 'Your turn')
  assert.equal(row.turn, true)
  assert.ok(row.text.includes(`Costs money, waits for your OK: ${model}`), row.text)
  assert.deepEqual(row.buttons, [`Build with ${model}`, 'Use the built-in route'])
  assert.equal(row.bar, false, 'no progress for one that waits')
  const pane = await js("({ say: document.querySelector('#d-ask-say').textContent, buttons: [...document.querySelectorAll('#d-ask-acts button')].map((b) => b.textContent), progress: document.querySelector('#d-progress').hidden, cancel: document.querySelector('#d-cancel').hidden })")
  assert.ok(pane.say.includes(model) && /waits for your OK/.test(pane.say) && /costs money/.test(pane.say), pane.say)
  assert.deepEqual(pane.buttons, row.buttons)
  assert.deepEqual([pane.progress, pane.cancel], [true, false])
  for (const l of ['simple', 'engineer']) {
    await level(l)
    const go = await where('#d-ask-acts button')
    assert.ok(inView(go) && go.onTop, `${l}: its button on screen`)
    const all = await where('#q-asks-all')
    assert.ok(inView(all) && all.onTop, `${l}: the one for all on screen`)
    assert.ok((await where('#jobs')).height >= 140, `${l}: the list keeps room for its parts`)
  }
  await level('simple')
  assert.match(await js("document.querySelector('#q-asks-say').textContent"), /^3 parts wait for your OK/)
  // One by the built-in route, from its own pane; one press for the two left.
  await js("document.querySelector('#d-ask-acts [data-allow=\"builtin\"]').click()")
  await until("document.querySelector('#d-ask').hidden && document.querySelectorAll('#jobs .jask').length === 2", 'the first let go')
  assert.equal(svc.jobs.get(mine[0]).llm.provider, 'none')
  await js("document.querySelector('#q-asks-all').click()")
  await until("document.querySelector('#q-asks').hidden && !document.querySelector('#jobs .jask')", 'the others let go')
  assert.deepEqual(mine.slice(1).map((id) => svc.jobs.summary(svc.jobs.get(id)).pays), [[model], [model]])
  assert.equal(svc.jobs.running, null, 'the queue is held still: nothing ran')
  for (const id of mine) {
    svc.jobs.cancel(id)
    await gone(id)
  }
  svc.settings.update({ pipeline: { useLlm: false } })
  svc.jobs.setQueue({ paused: false })
  await until("document.querySelector('#q-strip').hidden", 'the strip to go')
})

test('the cleanup page: under the Rectangle tool a drag selects, Ctrl + drag turns the view and leaves the selection, Esc lets it go', { skip }, async () => {
  await size(1440, 900)
  // A flat cloud of 60 × 40 points; a cleanup's own run needs no engine.
  const job = svc.jobs.create({ name: 'sheet.xyz', purpose: 'clean' })
  const input = path.join(svc.jobs.dirOf(job.id), 'input')
  fs.mkdirSync(input, { recursive: true })
  fs.writeFileSync(path.join(input, 'sheet.xyz'), Array.from({ length: 2400 }, (_, i) => `${(i % 60) * 0.5} ${Math.floor(i / 60) * 0.5} ${(0.2 * Math.sin(i)).toFixed(3)}`).join('\n'))
  svc.jobs.start(job.id)
  for (const end = Date.now() + LIMIT; Date.now() < end && ['queued', 'running'].includes(svc.jobs.get(job.id).status); ) await new Promise((r) => setTimeout(r, 100))
  assert.equal(svc.jobs.get(job.id).status, 'done', svc.jobs.get(job.id).error ?? '')
  const tall = await heights('#cl-view', `#job=${job.id}`, () => until("!document.querySelector('#d-clean').hidden && !document.querySelector('#cl-main').hidden && /^2,400 points/.test(document.querySelector('#cl-status').textContent)", 'the cleanup page with its points'))
  assert.equal(tall.length, 1, `the view keeps its height as the points come in: ${tall.join(', ')} px`)
  const strip = await where('#cl-strip')
  assert.ok(inView(strip) && strip.onTop, 'the strip of tools on screen')
  const v = await where('#cl-view')
  const at = (x, y) => [v.left + (v.right - v.left) * x, v.top + (v.bottom - v.top) * y]
  const drag = async (from, to, modifiers = 0) => {
    const mouse = (type, [x, y], buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, modifiers })
    await mouse('mousePressed', from, 1)
    for (const k of [0.25, 0.5, 0.75, 1]) await mouse('mouseMoved', from.map((a, i) => a + (to[i] - a) * k), 1)
    await mouse('mouseReleased', to, 0)
  }
  const picked = () => js("document.querySelector('#cl-picked').hidden ? null : document.querySelector('#cl-picked-n').textContent")
  const turn = () => js("document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn')")
  await js("document.querySelector('[data-cl-tool=rect]').click()")
  assert.equal(await js("document.querySelector('[data-cl-tool=rect]').getAttribute('aria-pressed')"), 'true')
  assert.equal(await picked(), null)
  const before = await turn()
  await drag(at(0.4, 0.4), at(0.6, 0.6))
  await until("/^[\\d,.]+ points selected/.test(document.querySelector('#cl-picked-n').textContent) && !document.querySelector('#cl-picked').hidden", 'how many are selected')
  const count = await picked()
  assert.doesNotMatch(count, /^(0|2,400) /, 'some of them, not all')
  assert.equal(await turn(), before, 'the view stood still')
  await drag(at(0.4, 0.4), at(0.55, 0.45), 2)
  await until(`document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn') !== ${JSON.stringify(before)}`, 'the view turned')
  assert.equal(await picked(), count, 'the selection stays as the view turns')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until("document.querySelector('#cl-picked').hidden", 'the selection let go')
  // A key handler that answers false takes the letter away: nothing could be typed to the AI model.
  assert.equal(await js("document.querySelector('#cl-ai-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }))"), true, 'a letter typed to the AI model stays')
  svc.jobs.remove(job.id)
})

test('the cleanup page: what the one click was not sure of, one at a time in Simple, all listed in Engineer, settled by a click and taken back by Undo', { skip }, async () => {
  await size(1440, 900)
  const { rawCloud, writeCloudPly } = await import('../bench/rawclouds.js')
  const { box, cyl, diff } = await import('../bench/shapes.js')
  const { addStep, readState, replay, writeState } = await import('../src/cloud/clean.js')
  const { selfCheck } = await import('../src/cloud/selfcheck.js')
  // A plate, a block kept beside it, and one nearly its size taken: what its check of itself then says.
  const clouds = [diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9)), box([-16, 5, 0], [-4, 35, 10]), box([95, 0, 0], [135, 35, 10])].map((s, i) => rawCloud(s, { spacing: 1, seed: 32 + i, table: null }))
  const all = (k) => Float32Array.from(clouds.flatMap((c) => [...c[k].subarray(0, c.count * 3)]))
  const job = svc.jobs.create({ name: 'blocks.ply', purpose: 'clean' })
  const dir = svc.jobs.dirOf(job.id)
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'blocks.ply'), { positions: all('positions'), normals: all('normals'), count: clouds.reduce((n, c) => n + c.count, 0) }, { withNormals: true })
  svc.jobs.start(job.id)
  for (const end = Date.now() + LIMIT; Date.now() < end && ['queued', 'running'].includes(svc.jobs.get(job.id).status); ) await new Promise((r) => setTimeout(r, 100))
  assert.equal(svc.jobs.get(job.id).status, 'done', svc.jobs.get(job.id).error ?? '')
  let state = addStep(readState(dir), { op: 'isolate', params: { rate: 15, keep: [[0, 0, 4]], remove: [[110, 15, 10]] }, by: 'app' }).state
  state = { ...state, undo: [], current: replay(dir, state) }
  writeState(dir, state)
  const { unsure, partKept, tried } = selfCheck(dir, state)
  writeState(dir, { ...state, preset: { name: 'Standard', played: true, found: [], partKept, tried, unsure } })

  const answers = () => js(`fetch('/api/jobs/${job.id}/clean/findings').then((r) => r.json()).then((r) => r.findings.map((f) => [f.why, f.answered]))`)
  const lines = () => js("[...document.querySelectorAll('#cl-findings-list li')].map((li) => li.dataset.finding.replace(/-.*/, ''))")
  const turn = () => js("document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn')")
  const line = (why) => `li[data-finding^="${why}-"]`
  const press = async (what) => {
    const sel = `#cl-findings-list ${what}`
    await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'nearest' })`)
    const at = await where(sel)
    assert.ok(inView(at) && at.onTop, `${what} on screen`)
    await js(`document.querySelector(${JSON.stringify(sel)}).click()`)
  }
  const points = () => js("Number(/^[\\d,]+/.exec(document.querySelector('#cl-status').textContent)[0].replaceAll(',', ''))")
  // Its own count: the one before it is said till its points are in, and the view is fitted to them then.
  const there = () => until(`!document.querySelector('#cl-findings').hidden && document.querySelector('#cl-status').textContent.startsWith(${JSON.stringify(`${readState(dir).current.count.toLocaleString('en-US')} points`)})`, 'what it was not sure of')
  svc.settings.update({ engine: { consent: true }, setup: { done: true, choice: 'skip' }, ui: { tour: { cad: true, clean: true } } })
  await open(`#job=${job.id}`)
  await there()
  await level('simple')
  assert.deepEqual(await answers(), [['which', null], ['taken', null], ['apart', null]])
  assert.deepEqual(await lines(), ['which'], 'one at a time')
  assert.equal(await js("document.querySelector('#cl-findings-h').textContent"), '3 places it is not sure of')
  // Looked at from another side first: a click on the cube.
  let way = await turn()
  await js("document.querySelector('#cl-cube .vcube-body button').click()")
  await until(`document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn') !== ${JSON.stringify(way)}`, 'the cube turning the view')
  await new Promise((r) => setTimeout(r, 1000))
  way = await turn()
  await press('[data-find-show]')
  await until(`document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn') !== ${JSON.stringify(way)}`, 'the view turned to it')
  assert.equal(await js("document.querySelector('#cl-findings-list [data-find-show]')"), null, 'shown: no longer offered')
  await press('[data-answer=keep]')
  await until("document.querySelector('#cl-findings-list li')?.dataset.finding.startsWith('taken-')", 'the next one asked')
  assert.deepEqual(await answers(), [['which', 'keep'], ['taken', null], ['apart', null]])
  // Engineer: every one a line, the settled one with what was answered; a click turns the view and lights the line.
  await level('engineer')
  assert.deepEqual(await lines(), ['which', 'taken', 'apart'])
  assert.equal(await js(`document.querySelector('#cl-findings-list ${line('which')} .find-acts b').textContent`), 'this is the part')
  way = await turn()
  await press(`${line('apart')} [data-find-show]`)
  await until(`document.querySelector('#cl-findings-list ${line('apart')} [data-find-show]').getAttribute('aria-pressed') === 'true'`, 'the line pressed')
  assert.equal(await js("document.querySelectorAll('#cl-findings-list [aria-pressed=true]').length"), 1)
  await until(`document.querySelector('#cl-cube .vcube-body').style.getPropertyValue('--turn') !== ${JSON.stringify(way)}`, 'the view turned to the block')
  const before = await points()
  await press(`${line('taken')} [data-answer=keep]`)
  await until("document.querySelectorAll('#cl-findings-list li.settled').length === 2", 'the second settled')
  await until(`!document.querySelector('#cl-status').textContent.startsWith(${JSON.stringify(before.toLocaleString('en-US'))})`, 'the piece back')
  assert.ok((await points()) > before)
  // The AI model's second look (K36), its answers made up here: a place's step can be done only once it is shown.
  await js(`(() => { const real = window.fetch; window.fetch = (url, ...rest) => String(url).endsWith('/clean/ai/look') ? Promise.resolve(new Response(JSON.stringify({ items: [{ n: 1, what: 'dot', at: [10, 10, 8], reach: 3, is: 'marker', why: 'round and flat', step: { op: 'delete', params: { selection: { kind: 'sphere', centre: [10, 10, 8], radius: 3 } } } }, { n: 2, what: 'rough', at: [50, 30, 8], reach: 5, is: 'texture', why: 'even all over', step: null }] }), { headers: { 'content-type': 'application/json' } })) : real(url, ...rest) })()`)
  await js("document.querySelector('#cl-ai-look').onclick()")
  await until("document.querySelectorAll('#cl-ai-out [data-ai-place]').length === 2", 'the second look')
  assert.equal(await js("document.querySelector('#cl-ai-out [data-ai-do]')"), null, 'no Do it before its place is shown')
  await js("document.querySelector('#cl-ai-out [data-ai-place=\"0\"] [data-ai-show]').click()")
  await until("document.querySelectorAll('#cl-ai-out [data-ai-do]').length === 1", 'Do it, beside the place shown')
  assert.equal(await js("document.querySelectorAll('#cl-findings-list [aria-pressed=true]').length"), 0, 'one place shown at a time')
  const had = await js("document.querySelectorAll('#cl-steps [data-step]').length")
  await js("document.querySelector('#cl-ai-out [data-ai-do]').click()")
  await until(`document.querySelectorAll('#cl-steps [data-step]').length === ${had + 1}`, 'its step in the list')
  await until("document.querySelector('#cl-ai-out [data-ai-do]').disabled && document.querySelector('#cl-ai-out [data-ai-do]').textContent === 'Done'", 'the line saying so')
  await js("document.querySelector('#cl-ai-out [data-ai-next]').click()")
  await until("document.querySelector('#cl-ai-out [data-ai-place=\"1\"]').classList.contains('picked')", 'the next one shown')
  assert.equal(await js("document.querySelector('#cl-ai-out [data-ai-do]')"), null, 'nothing to do for a texture')
  await js("document.querySelector('#cl-undo').click()")
  await until(`document.querySelectorAll('#cl-steps [data-step]').length === ${had}`, 'its step taken back')
  // Undone, it is asked again; the page opened afresh, the first answer stands.
  await js("document.querySelector('#cl-undo').click()")
  await until("document.querySelectorAll('#cl-findings-list li.settled').length === 1", 'the second asked again')
  await send('Page.navigate', { url: 'about:blank' })
  await open(`#job=${job.id}`)
  await there()
  assert.deepEqual(await lines(), ['which', 'taken', 'apart'])
  assert.deepEqual(await answers(), [['which', 'keep'], ['taken', null], ['apart', null]])
  assert.deepEqual(problems, [])
  await level('simple')
  svc.jobs.remove(job.id)
})

test('Studio with no part to open, and with the engine not started: said, with what to do, at both sizes', { skip }, async () => {
  const cover = () =>
    js("({ title: document.querySelector('#st-cover-title').textContent, text: document.querySelector('#st-cover-text').textContent, acts: [...document.querySelectorAll('#st-cover-acts button')].map((b) => b.textContent), main: document.querySelector('#st-cover-acts .primary')?.textContent, held: document.querySelector('.st-work').inert, name: document.querySelector('#st-name').textContent })")
  const studio = async (hash, title) => {
    await send('Page.navigate', { url: 'about:blank' })
    await send('Page.navigate', { url: `${new URL('/studio.html', svc.url)}${hash}` })
    await until(`document.querySelector('#st-cover-title')?.textContent === '${title}'`, title)
    const card = await where('.st-card')
    assert.ok(inView(card) && card.onTop, 'what it says is on screen')
    assert.ok(inView(await where('#st-cover-acts .primary')), 'and its button')
    assert.ok((await js('Math.max(document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight)')) <= 0, 'nothing runs out of the window')
    return cover()
  }
  // Studio opens a part by its project; the engine never loads this one.
  const id = ids[3]
  fs.writeFileSync(path.join(tmp, 'jobs', id, 'out', 'part_4.bananascan'), 'x')
  svc.settings.update({ engine: { consent: false } })
  for (const [w, h] of [[1440, 900], [1100, 700]]) {
    await size(w, h)
    const none = await studio('', 'No part to open')
    assert.match(none.text, /finished part/)
    assert.deepEqual([none.acts, none.held], [['Back to the main window'], true])
    const off = await studio(`#job=${id}`, 'The engine is not started yet')
    assert.equal(off.name, 'part 4.stl')
    assert.match(off.text, /runs on this computer/)
    assert.deepEqual([off.main, off.acts.length, off.held], ['I understand — start the engine', 2, true])
    // A long reason in the line at the bottom ends in dots; it does not push the view and Update the part out of the window.
    const wide = await js("(() => { const el = document.querySelector('#st-picked'); el.textContent = 'The chain of 3 tangent edges does not round at 1.5 mm. '.repeat(20); const w = document.querySelector('.st-foot').getBoundingClientRect().width; el.textContent = ''; return w - innerWidth })()")
    assert.ok(wide <= 0, 'the foot is as wide as the window')
    assert.deepEqual(problems, [])
  }
  svc.settings.update({ engine: { consent: true } })
  await size(1280, 800)
  await open()
})

test('the activity of a part with none yet, picked after one that has: its own count, not the one before’s', { skip }, async () => {
  fs.writeFileSync(path.join(tmp, 'jobs', ids[0], 'log.jsonl'), Array.from({ length: 143 }, (_, n) => `${JSON.stringify({ t: '2026-11-18T12:00:00.000Z', msg: `line ${n}` })}\n`).join(''))
  const count = async (id) => {
    await open(`#job=${id}`)
    await until(`document.querySelector('#jobs .job.sel')?.closest('li').dataset.id === '${id}' && !document.querySelector('#detail.loading')`, 'the part')
    return js("[document.querySelector('#log-count').textContent, document.querySelectorAll('#d-log li').length]")
  }
  assert.deepEqual(await count(ids[0]), ['143 lines', 143])
  // By its line in the list, the page as it is.
  await js(`document.querySelector('#jobs li[data-id="${ids[2]}"] .job').click()`)
  await until(`document.querySelector('#jobs .job.sel')?.closest('li').dataset.id === '${ids[2]}' && !document.querySelector('#detail.loading')`, 'the other part')
  assert.deepEqual(await js("[document.querySelector('#log-count').textContent, ...[...document.querySelectorAll('#d-log li')].map((e) => e.textContent)]"), ['0 lines'])
})

test('the part last shown is shown at the next start; once it is gone, the first in the list', { skip }, async () => {
  const shown = "document.querySelector('#jobs .job.sel')?.closest('li').dataset.id"
  const start = async () => {
    // Off the page and back, as a start of the app: no part in the address.
    await send('Page.navigate', { url: 'about:blank' })
    await open()
    await until(`!!${shown} && !document.querySelector('#detail.loading')`, 'a part')
    return js(shown)
  }
  await open(`#job=${ids[1]}`)
  await until(`${shown} === '${ids[1]}' && !document.querySelector('#detail.loading')`, 'the part')
  assert.equal(await start(), ids[1])
  await js("localStorage.setItem('lastPart', 'gone')")
  assert.equal(await start(), await js("document.querySelector('#jobs li').dataset.id"))
})

test('no script error and nothing refused by the page’s policy, all along; no id used twice', { skip }, async () => {
  assert.deepEqual(problems, [])
  const twice = await js("(() => { const seen = new Set(), dup = []; for (const e of document.querySelectorAll('[id]')) { if (seen.has(e.id)) dup.push(e.id); seen.add(e.id) } return dup })()")
  assert.deepEqual(twice, [], 'each id once: a second one is never found by its script')
})
