// SPDX-License-Identifier: AGPL-3.0-only
// The engine's page lost in the middle of a run (engine.js call, AUDIT-2026-11-30 J11): a call is sent again only to
// the page that held the session; to a page loaded afresh, holding nothing, it is not, and nor is anything after it
// until a scan or project is opened again. A stand-in for the engine's server: no engine, no browser.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-enginepage-'))
process.env.SCANLOCAL_DATA_DIR = tmp
process.env.SCANLOCAL_CONFIG_DIR = path.join(tmp, 'config')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { Engine, PageLostError, errorOf } = await import('../src/engine.js')

const reply = (json, isError = false) => ({ content: [{ type: 'text', text: JSON.stringify(json) }], isError })
const gone = () => reply({ error: { code: 'unavailable', message: 'No Banana Scan page is connected; bananascan_open opens one.' } }, true)

/**
 * An engine whose server answers as `answer(name, args, n)` says, the page paired again by `repair` (the page's
 * status then: since, and the session it holds).
 */
function engineWith(answer, repair = () => ({ connected: true, page: { since: 'T2' }, session: { scan: null } })) {
  const engine = new Engine({ settings: { get: () => ({ engine: { consent: true, token: 't' } }) }, pageHost: { stop: async () => {} }, outDir: path.join(tmp, 'out') })
  const sent = []
  engine.client = { callTool: async ({ name, arguments: args }) => (sent.push(name), answer(name, args, sent.filter((n) => n === name).length)) }
  engine.lastStatus = { connected: true, page: { since: 'T1' }, session: { scan: 'part.stl' } }
  engine.ensurePage = async () => {
    engine.lastStatus = repair()
    return engine.lastStatus
  }
  return { engine, sent }
}

test('a page lost while it held the part: the call is not sent to the fresh page, nor any after it until a session is opened (AUDIT-2026-11-30 J11)', async () => {
  const { engine, sent } = engineWith((name, args, n) => (name === 'reverse_feature_add' && n === 1 ? gone() : reply({ ok: true, name })))
  await engine.call('scan_open', { path: 'x.stl' })
  assert.equal(engine.holds, true)
  await assert.rejects(engine.call('reverse_feature_add', {}), (err) => err instanceof PageLostError && err.code === 'page_lost' && /checkpoint is kept/.test(err.message))
  assert.deepEqual(sent, ['scan_open', 'reverse_feature_add'], 'not sent again to the page that holds nothing')
  // The model's next calls: refused at once, nothing sent; the status still answers.
  await assert.rejects(engine.call('session_state', {}), { code: 'page_lost' })
  await engine.call('bananascan_status', {})
  assert.deepEqual(sent.slice(2), ['bananascan_status'])
  // The next run opens its own session: calls go through again.
  await engine.call('session_reset', { discard: true })
  await engine.call('project_load', { path: 'checkpoint.bananascan', discard: true })
  assert.equal((await engine.call('session_state', {})).json.ok, true)
  assert.equal(engine.lost, null)
})

test('the same page back (a dropped link, not a reload), or nothing open yet: the call is sent again as before', async () => {
  const same = engineWith((name, args, n) => (name === 'reverse_feature_add' && n === 1 ? gone() : reply({ ok: true })), () => ({ connected: true, page: { since: 'T1' } }))
  await same.engine.call('scan_open', {})
  assert.equal((await same.engine.call('reverse_feature_add', {})).json.ok, true)
  assert.deepEqual(same.sent, ['scan_open', 'reverse_feature_add', 'reverse_feature_add'])
  // Before any scan is open there is nothing to lose: reading a guide is sent again to the new page.
  const early = engineWith((name, args, n) => (n === 1 ? gone() : reply({ ok: true })))
  assert.equal((await early.engine.call('guide_read', {})).json.ok, true)
  // An engine that does not say when its page loaded: a page holding no scan is a fresh one.
  const old = engineWith((name, args, n) => (name === 'scan_query' && n === 1 ? gone() : reply({ ok: true })), () => ({ connected: true, page: {}, session: { scan: null } }))
  old.engine.lastStatus = { connected: true, page: {} }
  await old.engine.call('scan_open', {})
  await assert.rejects(old.engine.call('scan_query', {}), { code: 'page_lost' })
})

test('the page reloaded between two calls, as the engine says in its answer: that answer is no answer about the part', async () => {
  const { engine } = engineWith((name) =>
    name === 'section_cut'
      ? reply({ pageReloaded: 'The Banana Scan page reloaded at 10:00 and holds nothing now: what the page held before is gone, unless it was saved.', ok: true })
      : name === 'scan_qa'
        ? reply({ error: { code: 'no_scan', message: 'No scan is open — The Banana Scan page reloaded at 10:00 and holds nothing now' } }, true)
        : reply({ ok: true }),
  )
  await engine.call('scan_open', {})
  await assert.rejects(engine.call('section_cut', {}), { code: 'page_lost' })
  await engine.call('scan_open', {})
  await assert.rejects(engine.call('scan_qa', {}), { code: 'page_lost' })
  // Stopped on purpose (an engine update, Stop engine): the next page starts clean, nothing held against it.
  await engine.stop()
  assert.equal(engine.lost, null)
  assert.equal(engine.holds, false)
})

test("the engine's refusal as text, \"code: message\": its code read, a lost page paired again, the pairing words cut (CLEANUP.md K77)", async () => {
  // As the engine's server writes it (its mcp.js failure), the pairing link and token after.
  const help = 'No Banana Scan page is connected; bananascan_open opens one. Open Banana Scan — http://127.0.0.1:7680/ — in Chrome and open this pairing link once: http://127.0.0.1:7680/#agent=7680:SECRET — or enter port 7680 and token SECRET.'
  const goneText = () => ({ content: [{ type: 'text', text: `unavailable: ${help}` }], isError: true })
  const e = errorOf({ json: null, text: `unavailable: ${help}` })
  assert.equal(e.code, 'unavailable')
  assert.equal(e.message, 'unavailable: No Banana Scan page is connected.')
  assert.equal(errorOf({ json: null, text: 'Something went wrong' }).code, 'error')
  assert.equal(errorOf({ json: { error: { code: 'busy', message: 'Busy' } }, text: '' }).code, 'busy')
  // Before any scan is open: paired again and sent again, as with the JSON answer.
  const early = engineWith((name, args, n) => (n === 1 ? goneText() : reply({ ok: true })))
  assert.equal((await early.engine.call('scan_open', {})).json.ok, true)
  assert.deepEqual(early.sent, ['scan_open', 'scan_open'])
  // Lost twice: the error says so without the token.
  const twice = engineWith(() => goneText())
  await assert.rejects(twice.engine.call('scan_open', {}), (err) => err.code === 'unavailable' && !/SECRET/.test(err.message))
})

test('a comparison asked at a tolerance is counted at it, by itself and in a batch; a range given stays', async () => {
  const sent = []
  const { engine } = engineWith((name, args) => (sent.push(args), reply({ ok: true })))
  await engine.call('reverse_body_compare', { tolerance: 0.3, detail: 'score' })
  await engine.call('reverse_body_compare', { tolerance: 0.3, range: 0.05 })
  await engine.call('reverse_body_compare', { detail: 'score' })
  await engine.call('reverse_body_review', { tolerance: 0.3 })
  await engine.call('bananascan_batch', { calls: [{ tool: 'reverse_body_compare', arguments: { tolerance: 0.2 } }, { tool: 'scan_query' }] })
  assert.deepEqual(sent, [
    { tolerance: 0.3, detail: 'score', range: 0.3 },
    { tolerance: 0.3, range: 0.05 },
    { detail: 'score' },
    { tolerance: 0.3 },
    { calls: [{ tool: 'reverse_body_compare', arguments: { tolerance: 0.2, range: 0.2 } }, { tool: 'scan_query' }] },
  ])
})

test('a part saved with features this engine does not know: said as the app’s own, to update it, nothing of it changed', async () => {
  const newer = 'This project was saved by a newer version of Banana Scan — please reload the app to open it. It has a feature "even network", which this version does not know.'
  const { engine } = engineWith((name) => (name === 'project_load' ? { content: [{ type: 'text', text: `invalid_params: ${newer}` }], isError: true } : reply({ ok: true })))
  await assert.rejects(engine.call('project_load', { path: 'part.zip' }), (err) => err.code === 'newer_project' && /update the app/.test(err.message) && !/Banana|reload/.test(err.message))
  // Any other refusal keeps the engine's words.
  const { engine: other } = engineWith(() => ({ content: [{ type: 'text', text: 'invalid_params: The file is damaged.' }], isError: true }))
  await assert.rejects(other.call('project_load', { path: 'part.zip' }), /damaged/)
})
