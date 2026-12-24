// SPDX-License-Identifier: AGPL-3.0-only
// A part deleted for good (docs/licensing-plan.md, section 11): the entries of the trash that were named and no other,
// links in them never followed; the engine's recovery copies with it; and a model on Ollama's servers not called local.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-forgood-'))
Object.assign(process.env, {
  SCANLOCAL_DATA_DIR: tmp,
  SCANLOCAL_JOBS_DIR: path.join(tmp, 'jobs'),
  SCANLOCAL_CONFIG_DIR: path.join(tmp, 'config'),
  SCANLOCAL_INBOX_DIR: path.join(tmp, 'inbox'),
  SCANLOCAL_PORT: '0',
})
const { deleteForGood, trashEntries } = await import('../src/forgood.js')
const { EngineCopies, forgetExpression } = await import('../src/enginecopies.js')
const { isCloudModel } = await import('../src/providers.js')
const { fallbackFor, runsHere } = await import('../src/llm.js')
const { costSource, paidModel } = await import('../src/cost.js')
const { isCloudModel: inPage, modelNext } = await import('../public/whichmodel.js')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

let n = 0
/** A parts' folder with a part in its trash, working files of a part still there, and what lies outside. */
function trashed() {
  const dir = path.join(tmp, `parts-${++n}`)
  const put = (rel, text = 'x') => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  put('.trash/gone1/job.json', JSON.stringify({ id: 'gone1', name: 'Bracket' }))
  put('.trash/gone1/deleted-at.txt', '2026-12-20T10:00:00.000Z')
  put('.trash/gone1/input/scan.stl', 'scan')
  put('.trash/gone1/out/part.step', 'step')
  put('.trash/here1~cleaned-20261222-100000/agent/view-1.png', 'picture')
  put('.trash/here1~cleaned-20261222-100000/deleted-at.txt', '2026-12-22T10:00:00.000Z')
  put('here1/job.json', JSON.stringify({ id: 'here1', name: 'Lid' }))
  put('here1/input/scan.stl', 'scan')
  put('outside/kept.stl', 'kept')
  return { dir, put, at: (rel) => path.join(dir, rel) }
}

test('the trash is listed by part, and only the entry named goes', () => {
  const { dir, at } = trashed()
  const list = trashEntries(dir, { nameOf: (id) => (id === 'here1' ? 'Lid' : null) })
  assert.deepEqual(list.map((e) => [e.id, e.kind, e.name]), [['here1~cleaned-20261222-100000', 'files', 'Lid'], ['gone1', 'part', 'Bracket']], 'the latest first')
  assert.ok(list.every((e) => e.bytes > 0))
  assert.deepEqual(deleteForGood(dir, ['gone1']), [{ id: 'gone1', name: 'Bracket' }])
  assert.deepEqual(fs.readdirSync(at('.trash')), ['here1~cleaned-20261222-100000'])
  assert.ok(fs.existsSync(at('here1/input/scan.stl')))
})

test('a name that is no entry deletes nothing, and one that has gone since refuses the rest too', () => {
  const { dir, at } = trashed()
  for (const bad of [['..'], ['../here1'], ['gone1/input'], [''], [], ['gone1', '.'], 'gone1', [7]]) assert.throws(() => deleteForGood(dir, bad), (e) => e.status === 400, JSON.stringify(bad))
  assert.throws(() => deleteForGood(dir, ['gone1', 'other']), (e) => e.status === 404)
  assert.throws(() => deleteForGood(dir, ['here1']), (e) => e.status === 404, 'a part not in the trash')
  assert.ok(fs.existsSync(at('.trash/gone1/input/scan.stl')))
  assert.ok(fs.existsSync(at('here1/job.json')))
})

test('a link in a part goes, what it points to stays; a read-only file goes', () => {
  const { dir, at } = trashed()
  // 'junction' is Windows' kind that needs no rights; elsewhere it is a plain symbolic link.
  fs.symlinkSync(at('outside'), at('.trash/gone1/input/linked'), 'junction')
  fs.chmodSync(at('.trash/gone1/out/part.step'), 0o400)
  deleteForGood(dir, ['gone1'])
  assert.ok(!fs.existsSync(at('.trash/gone1')) && !fs.existsSync(at('.trash/gone1~going')))
  assert.equal(fs.readFileSync(at('outside/kept.stl'), 'utf8'), 'kept')
  // An entry that is a link itself is no entry, nor is a trash that is one.
  fs.symlinkSync(at('outside'), at('.trash/linked'), 'junction')
  assert.ok(!trashEntries(dir).some((e) => e.id === 'linked'))
  assert.throws(() => deleteForGood(dir, ['linked']), (e) => e.status === 404)
  fs.renameSync(at('.trash'), at('moved'))
  fs.symlinkSync(at('moved'), at('.trash'), 'junction')
  assert.deepEqual(trashEntries(dir), [])
})

test("the engine's recovery copies: gone now with nothing at work, else as its page next opens", async () => {
  const file = path.join(tmp, 'copies', 'due.json')
  const asked = []
  const engine = {
    client: {},
    outDir: path.join(tmp, 'given'),
    browser: { alive: async () => true, evaluate: async (x) => (asked.push(JSON.parse(x.match(/\)\((\{.*\})\)$/)[1])), { gone: 1, held: 0 }) },
    call: async (name, args) => asked.push([name, args]),
  }
  let idle = true
  const copies = new EngineCopies({ engine, file, idle: () => idle, settleMs: 0 })
  assert.equal(await copies.forgetNow(), 'now')
  assert.deepEqual(asked.map((a) => (Array.isArray(a) ? a[0] : a.own)), [false, 'session_reset', true])
  assert.ok(!fs.existsSync(file))
  // A part being built: its session is left alone.
  idle = false
  asked.length = 0
  assert.equal(await copies.forgetNow(), 'later')
  assert.deepEqual(asked.map((a) => a.own), [false])
  assert.ok(fs.existsSync(file))
  // No page: nothing is started for it.
  engine.browser.alive = async () => false
  asked.length = 0
  assert.equal(await copies.forgetNow(), 'later')
  assert.deepEqual(asked, [])
  await copies.opened()
  assert.equal(asked[0].olderThanMs, 0)
  assert.ok(!fs.existsSync(file))
  // Nothing owed: only those older than the trash keeps a part.
  await copies.opened()
  assert.equal(asked[1].olderThanMs, 7 * 864e5)
  engine.browser.evaluate = async () => {
    throw new Error('gone')
  }
  assert.equal(await copies.forgetNow(), 'later')
  assert.ok(fs.existsSync(file), 'still owed')
  assert.doesNotThrow(() => new Function(`return ${forgetExpression()}`), 'an expression the page can run')
})

test("Ollama's cloud models are not on this computer, whatever their address", () => {
  for (const m of ['gpt-oss:120b-cloud', 'glm-4.6:cloud', 'kimi-k2:1t-cloud ']) {
    assert.ok(isCloudModel('ollama', m) && inPage('ollama', m), m)
    assert.ok(isCloudModel('custom', m), 'the same Ollama by its address')
  }
  for (const [p, m] of [['ollama', 'qwen3:14b'], ['ollama', 'cloudy:7b'], ['ollama', ''], ['ollama', undefined], ['lmstudio', 'x-cloud'], ['local', 'x-cloud']]) assert.ok(!isCloudModel(p, m) && !inPage(p, m), `${p} ${m}`)
  const s = { llm: { provider: 'ollama', model: 'gpt-oss:120b-cloud' }, pipeline: { useLlm: true }, keys: {}, fallback: { enabled: true, provider: 'ollama', model: 'glm-4.6:cloud' } }
  const settings = { get: () => s, baseUrlFor: () => 'http://127.0.0.1:11434/v1', keyFor: () => '' }
  assert.equal(runsHere(settings, 'ollama', s.llm.model), false)
  assert.equal(runsHere(settings, 'ollama', 'qwen3:14b'), true)
  assert.equal(paidModel(settings), true)
  assert.deepEqual(costSource(settings, 'ollama', s.llm.model), { source: 'none' })
  assert.equal(modelNext({ status: 'draft' }, { settings: s, providers: { ollama: { label: 'Ollama', local: true } } }).paid, true)
  // A model here, its fallback in Ollama's cloud: only where that was allowed.
  s.llm.model = 'qwen3:14b'
  assert.match(fallbackFor(settings).refused, /was not used: the model runs on this computer/)
})

test('the service: the trash read, an entry deleted for good, and what is owed kept', async () => {
  const { startService } = await import('../src/service.js')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false })
  try {
    const base = svc.url.replace(/\/$/, '')
    const bin = path.join(tmp, 'jobs', '.trash', 'old1')
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'job.json'), JSON.stringify({ id: 'old1', name: 'Old' }))
    const list = (await (await fetch(`${base}/api/trash`)).json()).entries
    assert.deepEqual(list.map((e) => e.name), ['Old'])
    const post = (body) => fetch(`${base}/api/trash/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await post({})).status, 400)
    assert.equal((await post({ ids: ['nope'] })).status, 404)
    assert.deepEqual(await (await post({ ids: ['old1'] })).json(), { gone: [{ id: 'old1', name: 'Old' }], copies: 'later' })
    assert.ok(!fs.existsSync(bin))
    assert.ok(fs.existsSync(path.join(tmp, 'config', 'engine-copies-to-delete.json')))
  } finally {
    await svc.close?.()
  }
})
