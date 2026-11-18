// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// API keys at rest: with the system's secure store only encrypted on disk,
// plain keys from before moved over, a key the store cannot read kept locked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-vault-'))
process.env.SCANLOCAL_DATA_DIR = tmp
delete process.env.OPENROUTER_API_KEY
const { Settings } = await import('../src/settings.js')

/** A stand-in for the system store: reversible, and visibly not the key. */
function fakeVault(secret = 'this-user') {
  return {
    kind: 'test',
    encrypt: (t) => Buffer.from(`${secret}:${t}`).toString('base64'),
    decrypt: (b) => {
      const s = Buffer.from(b, 'base64').toString()
      if (!s.startsWith(`${secret}:`)) throw new Error('not ours')
      return s.slice(secret.length + 1)
    },
  }
}

const KEY = 'sk-or-v1-secretsecret-wxyz'
const file = (n) => path.join(tmp, `${n}.json`)

test('with a vault a saved key is only encrypted on disk, and read back', () => {
  const f = file('a')
  const s = new Settings(f, { vault: fakeVault() })
  s.update({ keys: { openrouter: { apiKey: KEY } } })
  const disk = fs.readFileSync(f, 'utf8')
  assert.ok(!disk.includes(KEY), 'no plain key on disk')
  assert.ok(JSON.parse(disk).keys.openrouter.apiKeyEnc)
  assert.equal(s.keyFor('openrouter'), KEY, 'in memory as it is')
  const v = s.publicView()
  assert.equal(v.keys.openrouter.storage, 'system')
  assert.equal(v.keys.openrouter.last4, 'wxyz')
  assert.equal(v.vault, 'test')
  assert.ok(!JSON.stringify(v).includes('apiKeyEnc'))
  const again = new Settings(f, { vault: fakeVault() })
  assert.equal(again.keyFor('openrouter'), KEY)
  // Another save keeps it encrypted.
  again.update({ llm: { model: 'm' } })
  assert.ok(!fs.readFileSync(f, 'utf8').includes(KEY))
})

test('a plain key saved before is moved into the vault on the first start', () => {
  const f = file('b')
  new Settings(f).update({ keys: { openrouter: { apiKey: KEY } } })
  assert.ok(fs.readFileSync(f, 'utf8').includes(KEY), 'without a vault it is written as it is')
  assert.equal(new Settings(f).publicView().keys.openrouter.storage, 'plain')
  const s = new Settings(f, { vault: fakeVault() })
  assert.ok(!fs.readFileSync(f, 'utf8').includes(KEY), 'moved over')
  assert.equal(s.keyFor('openrouter'), KEY)
})

test('a key the vault cannot read is kept locked, never lost; a new key replaces it', () => {
  const f = file('c')
  new Settings(f, { vault: fakeVault('someone-else') }).update({ keys: { openrouter: { apiKey: KEY } } })
  const before = JSON.parse(fs.readFileSync(f, 'utf8')).keys.openrouter.apiKeyEnc
  for (const vault of [fakeVault(), null]) {
    const s = new Settings(f, { vault })
    assert.equal(s.keyFor('openrouter'), '')
    assert.equal(s.publicView().keys.openrouter.storage, 'locked')
    s.update({ llm: { model: 'm' } })
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).keys.openrouter.apiKeyEnc, before, 'kept as it was')
    assert.ok(!fs.readFileSync(f, 'utf8').includes('locked'))
  }
  const s = new Settings(f, { vault: fakeVault() })
  s.update({ keys: { openrouter: { apiKey: 'sk-new-1234' } } })
  assert.equal(new Settings(f, { vault: fakeVault() }).keyFor('openrouter'), 'sk-new-1234')
  s.update({ keys: { openrouter: { apiKey: null } } })
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).keys.openrouter.apiKeyEnc, undefined, 'removed')
  assert.equal(s.publicView().keys.openrouter.storage, 'none')
})

test('a key goes only to the address it was saved for: a new address without a key drops it (PLAN SEC-2)', () => {
  const f = file('e')
  const s = new Settings(f, { vault: fakeVault() })
  s.update({ keys: { openrouter: { apiKey: KEY } } })
  // The page sends the address with every save: the same one keeps the key, with or without a trailing slash.
  assert.equal(s.update({ keys: { openrouter: { apiKey: '', baseUrl: 'https://openrouter.ai/api/v1/' } } }).keyDropped, null)
  assert.equal(s.keyFor('openrouter'), KEY)
  // Another address, no key given: dropped, and said.
  const v = s.update({ keys: { openrouter: { apiKey: '', baseUrl: 'https://proxy.example/v1' } } })
  assert.deepEqual(v.keyDropped, { provider: 'openrouter', address: 'https://proxy.example/v1' })
  assert.equal(s.keyFor('openrouter'), '')
  assert.ok(!JSON.parse(fs.readFileSync(f, 'utf8')).keys.openrouter.apiKeyEnc, 'gone from disk too')
  // Another address with a key given beside it: kept, for that address.
  s.update({ keys: { openrouter: { apiKey: 'sk-proxy-1111', baseUrl: 'https://other.example/v1' } } })
  assert.equal(s.keyFor('openrouter'), 'sk-proxy-1111')
  // A key the vault cannot read is dropped with its address as well.
  new Settings(f, { vault: fakeVault('someone-else') }).update({ keys: { openrouter: { apiKey: KEY } } })
  const locked = new Settings(f, { vault: fakeVault() })
  assert.equal(locked.publicView().keys.openrouter.storage, 'locked')
  locked.update({ keys: { openrouter: { baseUrl: 'https://third.example/v1' } } })
  assert.equal(locked.publicView().keys.openrouter.storage, 'none')
})

test('a key from the environment goes to the provider’s own address alone', () => {
  process.env.OPENROUTER_API_KEY = 'sk-env-9876'
  try {
    const s = new Settings(file('g'), { vault: fakeVault() })
    assert.equal(s.keyFor('openrouter'), 'sk-env-9876')
    s.update({ keys: { openrouter: { baseUrl: 'https://proxy.example/v1' } } })
    assert.equal(s.keyFor('openrouter'), '', 'not sent elsewhere')
    assert.equal(s.publicView().keys.openrouter.storage, 'none')
    s.update({ keys: { openrouter: { baseUrl: '' } } })
    assert.equal(s.keyFor('openrouter'), 'sk-env-9876', 'back at its own address')
  } finally {
    delete process.env.OPENROUTER_API_KEY
  }
})

test('a key from the environment says so', () => {
  process.env.OPENROUTER_API_KEY = 'sk-env-9876'
  try {
    const v = new Settings(file('d'), { vault: fakeVault() }).publicView()
    assert.equal(v.keys.openrouter.storage, 'env')
    assert.equal(v.keys.openrouter.fromEnv, true)
  } finally {
    delete process.env.OPENROUTER_API_KEY
  }
})
