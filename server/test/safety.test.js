// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Files kept safe: a model's removal stays in its own folder, damaged settings are moved aside rather than lost,
// job files are written whole or not at all, and the desktop's links are matched by origin, not by their first letters.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-safety-'))
process.env.SCANLOCAL_DATA_DIR = tmp
delete process.env.OPENROUTER_API_KEY
const { BuiltIn } = await import('../src/localModels.js')
const { Settings } = await import('../src/settings.js')
const { writeFileAtomic, copyFileAtomic } = await import('../src/atomic.js')
const { writeCheckpoint } = await import('../src/pipeline.js')
const require = createRequire(import.meta.url)
const { sameOrigin } = require('../../desktop/origin.cjs')

test('a model is removed only from its own folder in the models folder: never ".", "..", or a path', async () => {
  const root = fs.mkdtempSync(path.join(tmp, 'app-'))
  const models = path.join(root, 'models')
  fs.mkdirSync(path.join(models, 'qwen3-8b'), { recursive: true })
  fs.writeFileSync(path.join(models, 'qwen3-8b', 'm.gguf'), 'x')
  fs.writeFileSync(path.join(root, 'keep.txt'), 'the folder above the models')
  const rt = new BuiltIn({ binDir: root, modelsDir: models, extraDirs: [], logFile: path.join(root, 'l.log') })
  for (const id of ['..', '.', '...', '', '../models', 'qwen3-8b/..', null, undefined]) {
    await assert.rejects(rt.remove(id), /Only models downloaded by this app/, `${id} refused`)
  }
  assert.ok(fs.existsSync(path.join(root, 'keep.txt')), 'the folder above is untouched')
  assert.ok(fs.existsSync(path.join(models, 'qwen3-8b', 'm.gguf')), 'the models are untouched')
  await rt.remove('qwen3-8b')
  assert.ok(!fs.existsSync(path.join(models, 'qwen3-8b')), 'a real model is removed')
  assert.ok(fs.existsSync(models))
})

test('damaged settings are moved aside, keys and all, and the page is told; missing ones are simply the defaults', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'cfg-'))
  const f = path.join(dir, 'settings.json')
  const damaged = '{"keys":{"openrouter":{"apiKey":"sk-or-v1-kept"}}, "llm": {' // cut off mid-write
  fs.writeFileSync(f, damaged)
  const s = new Settings(f)
  const aside = fs.readdirSync(dir).filter((n) => /^settings\.damaged-.*\.json$/.test(n))
  assert.equal(aside.length, 1, 'the damaged file is kept')
  assert.equal(fs.readFileSync(path.join(dir, aside[0]), 'utf8'), damaged, 'as it was, byte for byte')
  assert.ok(JSON.parse(fs.readFileSync(f, 'utf8')).engine.token, 'new settings saved in its place')
  assert.equal(s.publicView().damaged.file, path.join(dir, aside[0]))
  // Valid JSON that is not settings (a list, null) is damaged too.
  fs.writeFileSync(f, 'null')
  assert.ok(new Settings(f).damaged)
  // None there: the defaults, nothing moved, nothing said.
  const fresh = new Settings(path.join(dir, 'none', 'settings.json'))
  assert.equal(fresh.publicView().damaged, null)
})

test('job files are written whole: no temporary files left, an old file replaced, a failed write leaves the old one', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
  const f = path.join(dir, 'job.json')
  writeFileAtomic(f, '{"a":1}')
  writeFileAtomic(f, '{"a":2}')
  assert.equal(fs.readFileSync(f, 'utf8'), '{"a":2}')
  assert.deepEqual(fs.readdirSync(dir), ['job.json'])
  // The rename refused (a folder stands where the file goes): the temporary file is cleaned up.
  fs.mkdirSync(path.join(dir, 'busy.json'))
  assert.throws(() => writeFileAtomic(path.join(dir, 'busy.json'), 'x'))
  assert.deepEqual(fs.readdirSync(dir).sort(), ['busy.json', 'job.json'])
  // A checkpoint, project and state, the same way.
  fs.writeFileSync(path.join(dir, 'p.bananascan'), 'project')
  writeCheckpoint(dir, { turns: 4 }, path.join(dir, 'p.bananascan'))
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'checkpoint.json'), 'utf8')).turns, 4)
  assert.equal(fs.readFileSync(path.join(dir, 'checkpoint.bananascan'), 'utf8'), 'project')
  copyFileAtomic(path.join(dir, 'p.bananascan'), path.join(dir, 'copy.bananascan'))
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith('.tmp')))
})

test('the desktop keeps a link in the app only when it is on the service itself', () => {
  const origin = 'http://127.0.0.1:8470'
  assert.ok(sameOrigin('http://127.0.0.1:8470/', origin))
  assert.ok(sameOrigin('http://127.0.0.1:8470/report/abc?x=1#y', origin))
  for (const u of [
    'http://127.0.0.1:8470@evil.example/', // the service's address as a user name
    'http://127.0.0.1:84700/', // another port that starts the same
    'http://127.0.0.1:8470.evil.example/',
    'https://127.0.0.1:8470/',
    'http://localhost:8470/',
    'javascript:alert(1)',
    'file:///C:/Windows/',
    'not a url',
  ]) {
    assert.equal(sameOrigin(u, origin), false, u)
  }
  assert.equal(sameOrigin('http://127.0.0.1:8470/', null), false, 'no origin yet: nothing is ours')
})
