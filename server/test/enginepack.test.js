// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Engine updates (docs/engine-updates.md): the package read only as signed and as its index says, installed into a
// folder of its own, chosen at start while newer than the bundled engine, dropped for the one before when it does not
// start, and switched to in the service once nothing uses the engine. Small made-up engine folders, throwaway keys.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

// Before the service's modules read their folders: everything of theirs in a scratch folder.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-enginepack-'))
process.env.SCANLOCAL_DATA_DIR = path.join(tmp, 'data')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const { INDEX_FILE, MAGIC, REQUIRED, SIGN_CONTEXT, appAtLeast, chooseEngine, installPackage, markFailed, markProven, packFolder, readActive, readKeys, readPackage, safeRelPath, signIndex, useBundled } = await import('../src/enginepack.js')
const { EngineUpdates } = await import('../src/engineupdate.js')
const { pairOrFallBack } = await import('../src/engine.js')
let n = 0
const scratch = (name = 'd') => fs.mkdtempSync(path.join(tmp, `${name}-`))

const pair = () => crypto.generateKeyPairSync('ed25519')
const mine = pair()
const spare = pair()
const stranger = pair()
const b64 = (k) => k.export({ format: 'der', type: 'spki' }).toString('base64')
const KEYS_JSON = { current: b64(mine.publicKey), spare: b64(spare.publicKey) }
const KEYS = readKeys(KEYS_JSON)

const commitOf = (i) => crypto.createHash('sha1').update(`engine ${i}`).digest('hex')
/** A made-up engine folder: what an engine folder must hold, and a little more. */
function engineFolder(extra = {}) {
  const dir = scratch('src')
  for (const r of REQUIRED) {
    fs.mkdirSync(path.dirname(path.join(dir, r)), { recursive: true })
    fs.writeFileSync(path.join(dir, r), `${r} ${n++}\n`)
  }
  for (const [r, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, r)), { recursive: true })
    fs.writeFileSync(path.join(dir, r), text)
  }
  return dir
}
const meta = (i, over = {}) => ({ commit: commitOf(i), date: `2026-12-0${i}T10:00:00Z`, minApp: '0.11.0', repository: 'https://github.com/Uname-a/banana-scan.git', ...over })
async function packageFile(i, { keys = [mine.privateKey], over = {}, folder = engineFolder({ 'dist/assets/app.js': 'x'.repeat(1000) }) } = {}) {
  const { bytes } = await packFolder(folder, meta(i, over), { keys })
  const file = path.join(scratch('pkg'), `Banana-Scan-${i}.s2c-engine`)
  fs.writeFileSync(file, bytes)
  return file
}
/** A package put together by hand, its index whatever the test says (packFolder refuses wrong ones). */
function rawPackage(outer, bodies) {
  const index = Buffer.from(JSON.stringify(outer), 'utf8')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(index.length)
  return zlib.gzipSync(Buffer.concat([Buffer.from(MAGIC), len, index, ...bodies]))
}
const sha = (b) => crypto.createHash('sha512').update(b).digest('base64')
const filesOf = (bodies) => Object.entries(bodies).map(([p, b]) => ({ path: p, size: b.length, sha512: sha(b) }))
const required = () => Object.fromEntries(REQUIRED.map((r) => [r, Buffer.from(r)]))
const payloadWith = (bodies, over = {}) => ({ app: 'scan2cad-local', kind: 'banana-scan-engine', ...meta(1), files: filesOf(bodies), ...over })
async function refusedWith(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, err.message)
    return true
  })
}

test('a package signed with a key of the app reads back whole, and names the key', async () => {
  const folder = engineFolder({ 'dist/assets/a.js': 'console.log(1)', 'mcp/node_modules/x/index.js': 'module.exports = 1' })
  const { bytes, payload } = await packFolder(folder, meta(1), { keys: [spare.privateKey] })
  const r = await readPackage(bytes, KEYS)
  assert.equal(r.signer.slot, 'spare')
  assert.equal(r.payload.commit, commitOf(1))
  assert.deepEqual(r.payload.files.map((f) => f.path), payload.files.map((f) => f.path))
  const i = r.payload.files.findIndex((f) => f.path === 'dist/assets/a.js')
  assert.equal(r.body.subarray(r.offsets[i], r.offsets[i] + r.payload.files[i].size).toString(), 'console.log(1)')
})

test('unsigned, or signed by a key the app does not have: read, with no signer (the person is asked)', async () => {
  for (const keys of [[], [stranger.privateKey]]) {
    const { bytes } = await packFolder(engineFolder(), meta(1), { keys })
    assert.equal((await readPackage(bytes, KEYS)).signer, null)
  }
})

test('a signature of a key of the app that does not match is refused: the index changed, or a signature made for an app update', async () => {
  const bodies = required()
  const signed = signIndex(payloadWith(bodies), [mine.privateKey])
  const changed = { ...signed, payload: signed.payload.replace('0.11.0', '0.10.0') }
  await refusedWith(readPackage(rawPackage(changed, Object.values(bodies)), KEYS), 'signature')
  // The same key, the same text, signed as an update manifest is (desktop/updates.cjs's context): not an engine package's.
  const asUpdate = { ...signed, signatures: [{ keyId: signed.signatures[0].keyId, sig: crypto.sign(null, Buffer.from(`scan2cad-local update manifest v1\n${signed.payload}`), mine.privateKey).toString('base64') }] }
  await refusedWith(readPackage(rawPackage(asUpdate, Object.values(bodies)), KEYS), 'signature')
  assert.ok(SIGN_CONTEXT.includes('engine package'))
})

test('a file that is not as the index says, a path out of the folder, or no source: refused', async () => {
  const bodies = required()
  const outer = signIndex(payloadWith(bodies), [mine.privateKey])
  const tampered = Object.values(bodies).map((b, i) => (i === 0 ? Buffer.from(b.toString().toUpperCase()) : b))
  await refusedWith(readPackage(rawPackage(outer, tampered), KEYS), 'damaged')
  await refusedWith(readPackage(rawPackage(outer, Object.values(bodies).slice(1)), KEYS), 'damaged')
  for (const bad of ['../evil.js', 'dist/../../evil.js', '/etc/x', 'C:/x', 'dist\\x', 'mcp/con.js', 'dist/a.']) {
    assert.equal(safeRelPath(bad), false, bad)
    const b = { ...bodies, [bad]: Buffer.from('x') }
    await refusedWith(readPackage(rawPackage(signIndex(payloadWith(b), [mine.privateKey]), Object.values(b)), KEYS), 'damaged')
  }
  const noSource = Object.fromEntries(Object.entries(bodies).filter(([p]) => p !== 'engine-source.zip'))
  await refusedWith(readPackage(rawPackage(signIndex(payloadWith(noSource), [mine.privateKey]), Object.values(noSource)), KEYS), 'damaged')
  const half = scratch('half')
  fs.mkdirSync(path.join(half, 'dist'))
  fs.writeFileSync(path.join(half, 'dist', 'index.html'), '<html>')
  await assert.rejects(packFolder(half, meta(1)), /missing .*engine-source\.zip/)
  await refusedWith(readPackage(Buffer.from('not a package'), KEYS), 'format')
  await refusedWith(readPackage(zlib.gzipSync(Buffer.from('PK nothing')), KEYS), 'format')
})

test('installed into <engines>/<commit>, made active and not yet proven; unsigned only when allowed; never for an older app', async () => {
  const engines = scratch('engines')
  const at = { enginesDir: engines, keys: KEYS, appVersion: '0.12.0' }
  const unsigned = await packageFile(1, { keys: [] })
  await refusedWith(installPackage({ ...at, file: unsigned }), 'unsigned')
  assert.equal(fs.readdirSync(engines).length, 0, 'nothing written before the person said yes')
  const got = await installPackage({ ...at, file: unsigned, allowUnsigned: true })
  assert.equal(got.signed, null)
  assert.ok(fs.existsSync(path.join(engines, commitOf(1), 'dist', 'assets', 'app.js')))
  assert.ok(fs.existsSync(path.join(engines, commitOf(1), 'engine-source.zip')), 'its source with it')
  assert.deepEqual(readActive(engines), { active: commitOf(1), previous: null, proven: false, failed: {} })

  await refusedWith(installPackage({ ...at, file: await packageFile(2, { over: { minApp: '0.13.0' } }) }), 'app')
  await refusedWith(installPackage({ ...at, file: await packageFile(2), bundled: { commit: commitOf(9), date: '2026-12-05T00:00:00Z' } }), 'older')

  const signed = await installPackage({ ...at, file: await packageFile(3) })
  assert.equal(signed.signed, 'current')
  assert.deepEqual(readActive(engines), { active: commitOf(3), previous: commitOf(1), proven: false, failed: {} })
  // A third: the oldest is deleted, the one before kept to fall back to.
  await installPackage({ ...at, file: await packageFile(4) })
  assert.deepEqual(fs.readdirSync(engines).sort(), [commitOf(3), commitOf(4), 'active.json'].sort())
})

test('at start: the installed engine while newer than the bundled one and fit to run; else the bundled one, saying why', async () => {
  const engines = scratch('engines')
  const bundledDir = engineFolder({ 'ENGINE.json': JSON.stringify({ commit: commitOf(5), date: '2026-12-05T00:00:00Z' }) })
  const at = { enginesDir: engines, bundledDir, appVersion: '0.12.0' }
  assert.equal(chooseEngine(at).reason, 'none')
  await installPackage({ enginesDir: engines, keys: KEYS, appVersion: '0.12.0', file: await packageFile(6) })
  const c = chooseEngine(at)
  assert.equal(c.which, 'installed')
  assert.equal(c.dir, path.join(engines, commitOf(6)))
  assert.equal(c.proven, false)
  // An app update whose own engine is newer: it runs.
  const newer = engineFolder({ 'ENGINE.json': JSON.stringify({ commit: commitOf(7), date: '2026-12-07T00:00:00Z' }) })
  assert.equal(chooseEngine({ ...at, bundledDir: newer }).reason, 'older')
  assert.equal(chooseEngine({ ...at, appVersion: '0.10.9' }).reason, 'app')
  fs.rmSync(path.join(engines, commitOf(6), 'dist', 'index.html'))
  assert.equal(chooseEngine(at).reason, 'incomplete')
})

test('a failed first start falls back to the engine before it, else the bundled one; a proven engine is kept', async () => {
  const engines = scratch('engines')
  const bundledDir = engineFolder()
  const install = async (i) => installPackage({ enginesDir: engines, keys: KEYS, appVersion: '0.12.0', file: await packageFile(i) })
  await install(1)
  markProven(engines, commitOf(1))
  assert.equal(readActive(engines).proven, true)
  await install(2)
  assert.equal(markFailed(engines, commitOf(2), 'no page'), commitOf(1))
  assert.equal(chooseEngine({ enginesDir: engines, bundledDir, appVersion: '0.12.0' }).info.commit, commitOf(1))
  assert.equal(readActive(engines).failed[commitOf(2)], 'no page')
  assert.equal(markFailed(engines, commitOf(1), 'gone'), null)
  assert.equal(chooseEngine({ enginesDir: engines, bundledDir, appVersion: '0.12.0' }).which, 'bundled')
  // Installed again on purpose: tried again.
  await install(2)
  assert.equal(chooseEngine({ enginesDir: engines, bundledDir, appVersion: '0.12.0' }).info.commit, commitOf(2))
  useBundled(engines)
  assert.equal(chooseEngine({ enginesDir: engines, bundledDir, appVersion: '0.12.0' }).which, 'bundled')
})

test('an older package never replaces the engine update in use; the same one installs again (AUDIT-2026-11-30 S9)', async () => {
  const engines = scratch('engines')
  const at = { enginesDir: engines, keys: KEYS, appVersion: '0.12.0' }
  await installPackage({ ...at, file: await packageFile(3) })
  await refusedWith(installPackage({ ...at, file: await packageFile(2) }), 'older')
  assert.equal(readActive(engines).active, commitOf(3))
  // The same commit again (to repair its folder): let through.
  await installPackage({ ...at, file: await packageFile(3) })
  assert.equal(readActive(engines).active, commitOf(3))
  // After "Use the built-in engine", or when the one in use failed, nothing is in use to compare with.
  useBundled(engines)
  await installPackage({ ...at, file: await packageFile(2) })
  assert.equal(readActive(engines).active, commitOf(2))
})

test('at each start the installed engine is checked against its signed index: a changed file, or "signed" written by hand, does not pass (AUDIT-2026-11-30 S9)', async () => {
  const engines = scratch('engines')
  const bundledDir = engineFolder()
  const at = { enginesDir: engines, bundledDir, appVersion: '0.12.0', keys: KEYS }
  await installPackage({ enginesDir: engines, keys: KEYS, appVersion: '0.12.0', file: await packageFile(1, { keys: [] }), allowUnsigned: true })
  const dir = path.join(engines, commitOf(1))
  assert.ok(fs.existsSync(path.join(dir, INDEX_FILE)), 'the signed index kept beside the files')
  assert.equal(chooseEngine(at).info.signed, null)
  // ENGINE.json says signed, and a later date: the index says otherwise, and the index is what counts.
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'ENGINE.json'), 'utf8'))
  fs.writeFileSync(path.join(dir, 'ENGINE.json'), JSON.stringify({ ...info, signed: 'current', date: '2030-01-01T00:00:00Z' }))
  const c = chooseEngine(at)
  assert.equal(c.which, 'installed')
  assert.equal(c.info.signed, null)
  assert.equal(c.info.date, meta(1).date)
  // A signed one shows as signed only with the app's keys at hand.
  await installPackage({ enginesDir: engines, keys: KEYS, appVersion: '0.12.0', file: await packageFile(2) })
  assert.equal(chooseEngine(at).info.signed, 'current')
  assert.equal(chooseEngine({ ...at, keys: [] }).info.signed, null)
  // A file changed after the install: passed over for the bundled engine, and said why.
  fs.appendFileSync(path.join(engines, commitOf(2), 'dist', 'assets', 'app.js'), 'evil()')
  const changed = chooseEngine(at)
  assert.equal(changed.which, 'bundled')
  assert.equal(changed.reason, 'changed')
  assert.match(changed.problem, /dist\/assets\/app\.js was changed/)
  // The index swapped for one of another engine, or removed (an engine installed before the index was kept).
  fs.copyFileSync(path.join(dir, INDEX_FILE), path.join(engines, commitOf(2), INDEX_FILE))
  assert.match(chooseEngine(at).problem, /not this engine/)
  fs.rmSync(path.join(engines, commitOf(2), INDEX_FILE))
  assert.match(chooseEngine(at).problem, /no signed index/)
  // A package that brings its own ENGINE.json or index is refused: those are written at install.
  for (const own of ['ENGINE.json', INDEX_FILE]) {
    await assert.rejects(packFolder(engineFolder({ [own]: '{}' }), meta(5)), /written at install/)
    const b = { ...required(), [own]: Buffer.from('{}') }
    await refusedWith(readPackage(rawPackage(signIndex(payloadWith(b), [mine.privateKey]), Object.values(b)), KEYS), 'damaged')
  }
})

test('app versions: a pre-release runs an engine made for its release', () => {
  assert.ok(appAtLeast('0.12.0', '0.12.0'))
  assert.ok(appAtLeast('0.12.0-beta.1', '0.12.0'))
  assert.ok(appAtLeast('1.0.0', '0.99.9'))
  assert.ok(!appAtLeast('0.11.9', '0.12.0'))
  assert.ok(!appAtLeast('nonsense', '0.12.0'))
})

/** An engine as the service's: started from its folder (a folder named bad fails), paired through the real fallback. */
class FakeEngine {
  constructor(dir) {
    this.dir = dir
    this.client = null
    this.started = []
    this.stops = 0
    this.browser = { cleared: 0, clearCache: async () => this.browser.cleared++ }
  }
  async stop() {
    this.stops++
    this.client = null
  }
  ensurePage() {
    return pairOrFallBack(this, async () => {
      this.started.push(this.dir)
      if (fs.existsSync(path.join(this.dir, 'BAD'))) throw Object.assign(new Error('The Banana Scan page did not connect within 90 s.'), { code: 'no_page' })
      this.client = {}
      return { connected: true }
    })
  }
}

test('the service switches to an installed engine once nothing uses it, and back when it does not start', async () => {
  const engines = scratch('engines')
  const bundledDir = engineFolder()
  const engine = new FakeEngine(bundledDir)
  let busy = 'building'
  const told = []
  const u = new EngineUpdates({ engine, enginesDir: engines, bundledDir, appVersion: '0.12.0', keys: KEYS_JSON, busy: () => busy, log: () => {}, onChange: (v) => told.push(v.status) })
  u.start()
  await engine.ensurePage()
  assert.equal(u.view().running.which, 'bundled')

  const r = await u.install(await packageFile(1))
  assert.equal(r.ok, true)
  assert.equal(u.status, 'waiting', 'a part is being built: the engine is left as it is')
  assert.equal(u.view().waitingFor, 'building')
  assert.equal(engine.dir, bundledDir)
  busy = null
  await u.idle()
  assert.equal(u.status, 'idle')
  assert.equal(engine.dir, path.join(engines, commitOf(1)))
  assert.equal(engine.stops, 1, 'the old engine stopped')
  assert.ok(engine.browser.cleared >= 1, "the old page's files not taken from the cache")
  assert.equal(engine.started.at(-1), path.join(engines, commitOf(1)), 'and the new one started')
  assert.equal(readActive(engines).proven, true, 'paired: kept')
  assert.equal(u.view().running.which, 'installed')
  assert.ok(u.source().endsWith(path.join(commitOf(1), 'engine-source.zip')), 'its own source, for the running engine')

  // A second that does not pair: back to the first, and said.
  const bad = engineFolder({ BAD: 'x' })
  const r2 = await u.install(await packageFile(2, { folder: bad }))
  assert.equal(r2.ok, true)
  assert.equal(engine.dir, path.join(engines, commitOf(1)))
  assert.deepEqual(engine.started.slice(-2), [path.join(engines, commitOf(2)), path.join(engines, commitOf(1))])
  assert.equal(u.view().last.kind, 'fell-back')
  assert.equal(u.view().last.commit, commitOf(2))
  assert.equal(readActive(engines).failed[commitOf(2)] !== undefined, true)
  assert.equal(chooseEngine({ enginesDir: engines, bundledDir, appVersion: '0.12.0' }).info.commit, commitOf(1), 'the failed one is not chosen at the next start')

  // Unsigned: refused until the person says yes, and the running engine untouched.
  const stopsBefore = engine.stops
  const r3 = await u.install(await packageFile(3, { keys: [] }))
  assert.equal(r3.code, 'unsigned')
  assert.equal(engine.stops, stopsBefore)

  // Back to the built-in engine, as asked.
  await u.useBundled()
  assert.equal(engine.dir, bundledDir)
  assert.equal(u.view().running.which, 'bundled')
  assert.ok(told.includes('waiting') && told.includes('switching'))
})

test('the service: /api/engine-update reads what runs; a package is installed by the shell alone, unsigned only when allowed (AUDIT-2026-11-30 S2)', async () => {
  const { startService } = await import('../src/service.js')
  const engines = scratch('engines')
  const svc = await startService({ port: 0, log: () => {}, openInbox: false, engineKeys: KEYS_JSON, enginesDir: engines })
  after(() => svc.close())
  // No engine to start here: what a switch starts is the test's.
  svc.engine.ensurePage = async () => ({ connected: true })
  svc.engine.stop = async () => {}
  const base = svc.url.replace(/\/$/, '')
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const before = await (await fetch(`${base}/api/engine-update`)).json()
  assert.equal(before.running.which, 'bundled')
  const file = await packageFile(1, { keys: [] })
  // Over HTTP nothing is installed, the flag or not.
  for (const body of [{ file }, { file, allowUnsigned: true }]) assert.equal((await post('/api/engine-update/install', body)).status, 404)
  assert.equal((await (await fetch(`${base}/api/engine-update`)).json()).running.which, 'bundled')
  // As the shell does it (desktop main.cjs install-engine): refused unsigned, then installed once the person said yes.
  assert.equal((await svc.engineUpdates.install(file)).code, 'unsigned')
  assert.equal((await svc.engineUpdates.install(file, { allowUnsigned: true })).ok, true)
  const v = await (await fetch(`${base}/api/engine-update`)).json()
  assert.equal(v.running.which, 'installed')
  assert.equal(v.running.signed, null)
  assert.equal(svc.engine.dir, path.join(engines, commitOf(1)))
  assert.equal((await svc.engineUpdates.install(path.join(tmp, 'none.s2c-engine'))).code, 'missing')
  // A network path is never opened: Windows would sign in to that host.
  assert.equal((await svc.engineUpdates.install(['', '', 'host', 'share', 'x.s2c-engine'].join('\\'))).code, 'missing')
  assert.equal((await svc.engineUpdates.install('//host/share/x.s2c-engine')).code, 'missing')
})
