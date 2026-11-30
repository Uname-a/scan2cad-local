// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The built-in route's candidates read against the scan (AUDIT-2026-11-30 V10): a profile of several solids, which the
// engine's comparison refuses by its name, read with its pieces together, and the refusal kept out of the part's
// warnings. And a model on the app's own runner created under its own provider (M4): its calls cost $0, known.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createLlm } from '../src/llm.js'
import { PROVIDERS } from '../src/providers.js'
import { localLlmConfig, scoreBody, solidsInRefusal } from '../src/pipeline.js'

const REFUSAL = 'invalid_input: Body x made 2 bodies — give 2 for all its pieces in a boolean, or one of: 2 (Solid 1), 2.0009765625 (Solid 2).'

test('the pieces a refusal lists, and nothing from any other refusal', () => {
  assert.deepEqual(solidsInRefusal(REFUSAL), [2, 2.0009765625])
  assert.deepEqual(solidsInRefusal('invalid_input: Tabs is 3 bodies — give 4 for all its pieces in a boolean, or one of: 4 (Solid 1), 4.5 (Tab, left), 4.75 (Solid 3).'), [4, 4.5, 4.75])
  assert.equal(solidsInRefusal('not_found: There is no body 7 — there are 2 (Solid 1)'), null)
  assert.equal(solidsInRefusal(undefined), null)
})

/** The pipeline's tryCall over a stand-in engine: refusals go to the warnings unless quiet, as pipeline.js does. */
function engineOf(answer) {
  const warnings = []
  const calls = []
  const tryCall = async (tool, args, { quiet = false, refused = null } = {}) => {
    calls.push(args.bodies)
    try {
      return answer(args)
    } catch (err) {
      refused?.(err)
      if (!quiet) warnings.push(`${tool}: ${err.message}`)
      return null
    }
  }
  return { tryCall, warnings, calls }
}

test('a candidate of two solids is read with its pieces together, its refusal not a warning of the part', async () => {
  const e = engineOf(({ bodies }) => {
    if (bodies[0] === 'Body x') throw new Error(REFUSAL)
    return { json: { read: 1000, within: 900, rms: 0.05 } }
  })
  const r = await scoreBody(e.tryCall, 'Body x', 0.1)
  assert.deepEqual(r, { withinT: 90, rms: 0.05, several: 2 })
  assert.deepEqual(e.calls, [['Body x'], [2, 2.0009765625]])
  assert.deepEqual(e.warnings, [])
})

test('a candidate of one solid is read by its name; one the comparison refuses otherwise scores nothing, quietly', async () => {
  const one = engineOf(() => ({ json: { read: 100, within: 50, rms: 0.2 } }))
  assert.deepEqual(await scoreBody(one.tryCall, 'Body z', 0.1), { withinT: 50, rms: 0.2 })
  assert.equal(one.calls.length, 1)
  const gone = engineOf(() => {
    throw new Error('not_found: There is no body Body y')
  })
  assert.deepEqual(await scoreBody(gone.tryCall, 'Body y', 0.1), { withinT: -1, rms: Infinity })
  assert.equal(gone.calls.length, 1)
  assert.deepEqual(gone.warnings, [])
})

// A stand-in for the app's own model runner: answers a turn and says nothing of its cost.
const server = http.createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }))
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
after(() => server.close())

test('a model on the built-in runner is created as a local one: its calls cost $0, known (AUDIT-2026-11-30 M4)', async () => {
  const s = { llm: { provider: 'local', vision: true, maxOutputTokens: 8000 } }
  const local = { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'qwen3-8b', vision: false, contextTokens: 16000 }
  const cfg = localLlmConfig(s, local)
  assert.equal(cfg.provider, 'local')
  assert.equal(PROVIDERS[cfg.provider].local, true, 'a local provider: the hour-long call limit, not the cloud’s 15 minutes')
  assert.equal(cfg.maxOutputTokens, 4000)
  assert.equal(cfg.vision, false)
  const r = await createLlm(cfg).chat({ system: 'x', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [] })
  assert.equal(r.usage.cost, 0)
  // Another runtime on this computer keeps its own provider, as before.
  assert.equal(localLlmConfig({ llm: { provider: 'ollama' } }, local).provider, 'ollama')
})
