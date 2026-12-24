// SPDX-License-Identifier: AGPL-3.0-only
// Updates in the app (desktop/updates.cjs, AUDIT F1 L8): the signed manifest, its signature by a built-in key or the
// spare, the installer's SHA-512, what is refused and said, and an update that waits until no scan runs. Every key
// here is made in the test and thrown away.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const U = require('../../desktop/updates.cjs')

const pair = () => crypto.generateKeyPairSync('ed25519')
const current = pair()
const spare = pair()
const stranger = pair()
const config = U.readUpdateConfig({ feed: '', keys: { current: U.publicKeyText(current.publicKey), spare: U.publicKeyText(spare.publicKey) } })

const sha = (buf) => crypto.createHash('sha512').update(buf).digest('base64')
const installer = Buffer.from('MZ pretend installer '.repeat(5000))
const payload = (over = {}) => ({
  app: 'scan2cad-local',
  version: '0.6.0',
  released: '2026-11-20',
  notes: '- **Updates in the app**: a new version is ready.',
  link: 'https://example.com/scan2cad/0.6.0',
  files: {
    'win-nsis': { name: 'Scan2CAD-Local-Setup-0.6.0.exe', size: installer.length, sha512: sha(installer) },
    'linux-appimage': { name: 'Scan2CAD-Local-0.6.0-x86_64.AppImage', size: installer.length, sha512: sha(installer) },
    'linux-deb': { name: 'Scan2CAD-Local-0.6.0-amd64.deb', size: installer.length, sha512: sha(installer) },
  },
  ...over,
})
const signed = (p = payload(), keys = [current.privateKey]) => JSON.stringify(U.signManifest(p, keys))

test('versions compare by number, a release newer than its pre-releases', () => {
  assert.ok(U.compareVersions('0.6.0', '0.5.0') > 0)
  assert.ok(U.compareVersions('0.10.0', '0.9.9') > 0)
  assert.ok(U.compareVersions('1.0.0-beta.2', '1.0.0-beta.10') < 0)
  assert.ok(U.compareVersions('1.0.0', '1.0.0-rc.1') > 0)
  assert.equal(U.compareVersions('v0.5.0', '0.5.0'), 0)
  assert.equal(U.parseVersion('0.5'), null)
  assert.throws(() => U.compareVersions('soon', '0.5.0'))
})

test('no key filled in: not set up, nothing to check; a slot holding something else is named, never used', () => {
  const empty = U.readUpdateConfig({ feed: '', keys: { current: '', spare: '' } })
  assert.equal(empty.keys.length, 0)
  assert.equal(empty.setUp, false)
  // The file in the repository: public keys only, each one usable, and never a private key.
  const text = fs.readFileSync(new URL('../../desktop/update-keys.json', import.meta.url), 'utf8')
  assert.doesNotMatch(text, /PRIVATE KEY|BEGIN /)
  assert.deepEqual(U.readUpdateConfig(JSON.parse(text)).problems, [])
  const odd = U.readUpdateConfig({ keys: { current: 'not a key', spare: U.publicKeyText(spare.publicKey) } })
  assert.equal(odd.setUp, true)
  assert.deepEqual(
    odd.keys.map((k) => k.slot),
    ['spare'],
  )
  assert.match(odd.problems[0], /current/)
  // An RSA key is not an Ed25519 key.
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  assert.equal(U.publicKeyFrom(rsa), null)
  assert.equal(config.keys.length, 2)
})

test('the feed: https, or http on this computer alone; Settings first, else the built-in one', () => {
  assert.ok(U.feedAllowed('https://updates.example.com/scan2cad/latest.json'))
  assert.ok(U.feedAllowed('http://127.0.0.1:8599/latest.json'))
  assert.ok(!U.feedAllowed('http://updates.example.com/latest.json'))
  assert.ok(!U.feedAllowed('https://user:pw@example.com/latest.json'))
  assert.ok(!U.feedAllowed('file:///C:/latest.json'))
  assert.equal(U.feedUrl('', 'https://a.example/latest.json'), 'https://a.example/latest.json')
  assert.equal(U.feedUrl(' https://b.example/l.json ', 'https://a.example/latest.json'), 'https://b.example/l.json')
  assert.equal(U.feedUrl('http://b.example/l.json', ''), '')
})

test('the built-in feed is the latest GitHub release, and the workflow names the installers at their own release', () => {
  const built = JSON.parse(fs.readFileSync(new URL('../../desktop/update-keys.json', import.meta.url), 'utf8'))
  const feed = U.feedUrl('', built.feed)
  const m = /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\/releases\/latest\/download\/latest\.json$/.exec(feed)
  assert.ok(m, feed)
  assert.equal(U.readUpdateConfig(built).setUp, true)
  // A download goes to the version's own release, which stays right once a newer one is the latest.
  const p = payload()
  p.files['win-nsis'].url = new URL(p.files['win-nsis'].name, `${m[1]}/releases/download/v${p.version}/`).href
  p.link = `${m[1]}/releases/tag/v${p.version}`
  assert.deepEqual(U.payloadProblems(p), [])
  assert.equal(U.pickFile(p, 'win-nsis', feed).url, `${m[1]}/releases/download/v0.6.0/Scan2CAD-Local-Setup-0.6.0.exe`)
  const yml = fs.readFileSync(new URL('../../.github/workflows/installers.yml', import.meta.url), 'utf8')
  assert.ok(yml.includes('base="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/download/v$v/"'))
  assert.ok(yml.includes('link="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/tag/v$v"'))
})

test('a manifest signed by the key in use, or by the spare, is taken', () => {
  const a = U.verifyManifest(signed(), config.keys)
  assert.equal(a.ok, true)
  assert.equal(a.payload.version, '0.6.0')
  assert.equal(a.slot, 'current')
  const b = U.verifyManifest(signed(payload(), [spare.privateKey]), config.keys)
  assert.equal(b.ok, true)
  assert.equal(b.slot, 'spare')
  // After a leak: the new release drops the old key, and what the leaked key signs is refused.
  const afterLeak = U.readUpdateConfig({ keys: { current: U.publicKeyText(spare.publicKey) } })
  assert.equal(U.verifyManifest(signed(), afterLeak.keys).reason, 'signature')
})

test('a manifest changed after signing, or signed by someone else, is refused before anything is downloaded', () => {
  const m = JSON.parse(signed())
  m.payload = m.payload.replace('0.6.0', '0.6.1')
  assert.deepEqual(U.verifyManifest(JSON.stringify(m), config.keys), { ok: false, reason: 'signature' })
  // The hash swapped for another file's: the payload changed, so the signature fails.
  const swapped = JSON.parse(signed())
  swapped.payload = swapped.payload.replace(sha(installer), sha(Buffer.from('evil')))
  assert.equal(U.verifyManifest(JSON.stringify(swapped), config.keys).reason, 'signature')
  assert.equal(U.verifyManifest(signed(payload(), [stranger.privateKey]), config.keys).reason, 'signature')
  // A stranger's signature labelled with our key's id.
  const forged = JSON.parse(signed(payload(), [stranger.privateKey]))
  forged.signatures[0].keyId = config.keys[0].id
  assert.equal(U.verifyManifest(JSON.stringify(forged), config.keys).reason, 'signature')
  // Our key's signature over the bare payload, made for something else: not a manifest's (SIGN_CONTEXT).
  const text = JSON.stringify(payload())
  const bare = { format: U.FORMAT, payload: text, signatures: [{ keyId: config.keys[0].id, sig: crypto.sign(null, Buffer.from(text), current.privateKey).toString('base64') }] }
  assert.equal(U.verifyManifest(JSON.stringify(bare), config.keys).reason, 'signature')
  assert.equal(U.verifyManifest(JSON.stringify({ ...JSON.parse(signed()), signatures: [{ keyId: config.keys[0].id, sig: 'AAAA' }] }), config.keys).reason, 'signature')
})

test('not a manifest, another app\'s, or signed with wrong fields: refused, each said', () => {
  assert.equal(U.verifyManifest('<html>404</html>', config.keys).reason, 'format')
  assert.equal(U.verifyManifest(JSON.stringify({ payload: '{}' }), config.keys).reason, 'format')
  assert.equal(U.verifyManifest(signed(payload({ app: 'another-app' })), config.keys).reason, 'app')
  const bad = U.verifyManifest(
    signed(payload({ files: { 'win-nsis': { name: '../../evil.exe', size: 10, sha512: 'x' } } })),
    config.keys,
  )
  assert.equal(bad.reason, 'damaged')
  assert.match(bad.detail, /win-nsis\.name/)
  assert.match(bad.detail, /win-nsis\.sha512/)
  assert.equal(U.verifyManifest(signed(payload({ files: { 'win-nsis': { ...payload().files['win-nsis'], name: 'setup.bat' } } })), config.keys).reason, 'damaged')
  assert.equal(U.verifyManifest(signed(payload({ version: 'latest' })), config.keys).reason, 'damaged')
  assert.equal(U.verifyManifest(signed(payload({ link: 'javascript:alert(1)' })), config.keys).reason, 'damaged')
})

test('how each copy is updated, and the installer\'s file for it', () => {
  assert.equal(U.installKind({ platform: 'win32', packaged: true }), 'win-nsis')
  assert.equal(U.installKind({ platform: 'linux', packaged: true, env: { APPIMAGE: '/home/a/S.AppImage' } }), 'linux-appimage')
  assert.equal(U.installKind({ platform: 'linux', packaged: true, env: {} }), 'linux-deb')
  assert.equal(U.installKind({ platform: 'win32', packaged: false }), null)
  const f = U.pickFile(payload(), 'win-nsis', 'https://u.example/scan2cad/latest.json')
  assert.equal(f.url, 'https://u.example/scan2cad/Scan2CAD-Local-Setup-0.6.0.exe')
  assert.equal(f.install, true)
  assert.equal(U.pickFile(payload(), 'linux-deb', 'https://u.example/latest.json').install, false)
  assert.equal(U.pickFile(payload(), null, 'https://u.example/latest.json'), null)
  const abs = payload()
  abs.files['win-nsis'].url = 'https://github.com/o/r/releases/download/v0.6.0/Scan2CAD-Local-Setup-0.6.0.exe'
  assert.equal(U.pickFile(abs, 'win-nsis', 'https://u.example/latest.json').url, abs.files['win-nsis'].url)
})

test('checked at start and once a day, only while switched on', () => {
  const day = U.CHECK_EVERY_MS
  assert.equal(U.checkDue({ enabled: true, lastCheck: null, now: 5 }), true)
  assert.equal(U.checkDue({ enabled: false, lastCheck: null, now: 5 }), false)
  assert.equal(U.checkDue({ enabled: true, lastCheck: 1000, now: 1000 + day - 1 }), false)
  assert.equal(U.checkDue({ enabled: true, lastCheck: 1000, now: 1000 + day }), true)
  // Another channel chosen since: checked at once, unless checking is off.
  assert.equal(U.checkDue({ enabled: true, lastCheck: 1000, now: 1001, changed: true }), true)
  assert.equal(U.checkDue({ enabled: false, lastCheck: 1000, now: 1001, changed: true }), false)
  // The clock set back: checked rather than never again.
  assert.equal(U.checkDue({ enabled: true, lastCheck: 1000 + day, now: 1000 }), true)
})

test('never mid-run: a ready update waits while a scan runs or waits in the queue', () => {
  assert.equal(U.installAction({ ready: true, active: 0 }), 'install')
  assert.equal(U.installAction({ ready: true, active: 1 }), 'wait')
  assert.equal(U.installAction({ ready: false, active: 0 }), 'none')
  assert.deepEqual(U.installPlan({ kind: 'win-nsis', file: 'C:\\u\\setup.exe', relaunch: true }), { run: 'C:\\u\\setup.exe', args: ['/S', '--updated', '--force-run'] })
  assert.deepEqual(U.installPlan({ kind: 'win-nsis', file: 'C:\\u\\setup.exe', relaunch: false }).args, ['/S', '--updated'])
  assert.deepEqual(U.installPlan({ kind: 'linux-appimage', file: '/u/n.AppImage', target: '/a/S.AppImage', relaunch: false }), { replace: '/a/S.AppImage', from: '/u/n.AppImage', relaunch: false })
  assert.equal(U.installPlan({ kind: 'linux-deb', file: '/u/n.deb' }), null)
})

// A feed of the test's own on 127.0.0.1: the manifest and the installer, each swappable.
let server
let base
let tmp
const served = {}
before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-updates-'))
  server = http.createServer((req, res) => {
    const body = served[req.url]
    if (body === undefined) return res.writeHead(404).end('not here')
    res.writeHead(200).end(body)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

function updater(name, over = {}) {
  const states = []
  const u = new U.Updater({ current: '0.5.0', config, kind: 'win-nsis', dir: path.join(tmp, name), fetch, onChange: (s) => states.push(s.status), ...over })
  return { u, states }
}
const serve = (manifest, file = installer) => {
  served['/latest.json'] = manifest
  served['/Scan2CAD-Local-Setup-0.6.0.exe'] = file
}

test('a newer signed version is downloaded, checked against its SHA-512 and kept as ready', async () => {
  serve(signed())
  const { u, states } = updater('good')
  await u.check(`${base}/latest.json`)
  assert.equal(u.state.status, 'ready')
  assert.equal(u.state.version, '0.6.0')
  assert.match(u.state.notes, /Updates in the app/)
  assert.deepEqual([...new Set(states)], ['checking', 'downloading', 'ready'])
  assert.ok(fs.existsSync(path.join(tmp, 'good', 'Scan2CAD-Local-Setup-0.6.0.exe')))
  assert.ok(!fs.existsSync(path.join(tmp, 'good', 'Scan2CAD-Local-Setup-0.6.0.exe.part')))
  assert.equal((await u.readyFile()).name, 'Scan2CAD-Local-Setup-0.6.0.exe')
  // Checked again a day later: the same version, not downloaded again.
  served['/Scan2CAD-Local-Setup-0.6.0.exe'] = Buffer.from('gone')
  await u.check(`${base}/latest.json`)
  assert.equal(u.state.status, 'ready')
  // The next launch finds the file it fetched and uses it again once it checks out.
  const again = updater('good')
  await again.u.check(`${base}/latest.json`)
  assert.equal(again.u.state.status, 'ready')
  assert.ok(!again.states.includes('downloading'))
})

test('a file whose SHA-512 is not the signed one is refused and deleted, never kept', async () => {
  const tampered = Buffer.from(installer)
  tampered[100] ^= 1
  serve(signed(), tampered)
  const { u } = updater('tampered')
  await u.check(`${base}/latest.json`)
  assert.equal(u.state.status, 'refused')
  assert.equal(u.state.reason, 'hash')
  assert.equal(await u.readyFile(), null)
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'tampered')), [])
  // Cut short (a dropped connection, a truncated file): refused by its size, deleted, nothing ready to install.
  serve(signed(), installer.subarray(0, installer.length - 1))
  const short = updater('short')
  await short.u.check(`${base}/latest.json`)
  assert.deepEqual([short.u.state.status, short.u.state.reason], ['refused', 'size'])
  assert.equal(short.u.ready, false)
  assert.equal(await short.u.readyFile(), null)
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'short')), [])
  // Longer than signed: stopped as it comes in.
  serve(signed(), Buffer.concat([installer, Buffer.from('more')]))
  const longer = updater('longer')
  await longer.u.check(`${base}/latest.json`)
  assert.equal(longer.u.state.status, 'error')
  assert.match(longer.u.state.error, /larger than the signed/)
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'longer')), [])
})

test('a tampered manifest is refused and nothing is downloaded', async () => {
  const m = JSON.parse(signed())
  m.payload = m.payload.replace('"0.6.0"', '"0.7.0"')
  serve(JSON.stringify(m))
  const { u, states } = updater('badsig')
  await u.check(`${base}/latest.json`)
  assert.deepEqual(u.view().status, 'refused')
  assert.equal(u.state.reason, 'signature')
  assert.ok(!states.includes('downloading'))
  assert.ok(!fs.existsSync(path.join(tmp, 'badsig')))
})

test('the installer changed on disk after it was checked: refused at install, deleted', async () => {
  serve(signed())
  const { u } = updater('ondisk')
  await u.check(`${base}/latest.json`)
  const f = path.join(tmp, 'ondisk', 'Scan2CAD-Local-Setup-0.6.0.exe')
  fs.appendFileSync(f, 'x')
  assert.equal(await u.readyFile(), null)
  assert.equal(u.state.status, 'refused')
  assert.equal(u.state.reason, 'size')
  assert.ok(!fs.existsSync(f))
})

test('up to date, an older manifest, not set up, the feed unreachable, and the .deb told with a link', async () => {
  serve(signed(payload({ version: '0.5.0' })))
  const same = updater('same')
  await same.u.check(`${base}/latest.json`)
  assert.equal(same.u.state.status, 'current')
  // An old signed manifest served again (a rollback): nothing offered.
  serve(signed(payload({ version: '0.4.0' })))
  await same.u.check(`${base}/latest.json`)
  assert.equal(same.u.state.status, 'current')

  const none = updater('none', { config: U.readUpdateConfig({ keys: {} }) })
  assert.equal(none.u.view().status, 'not-set-up')
  await none.u.check(`${base}/latest.json`)
  assert.equal(none.u.state.status, 'not-set-up')
  const nofeed = updater('nofeed')
  await nofeed.u.check('')
  assert.deepEqual([nofeed.u.state.status, nofeed.u.state.missing], ['not-set-up', 'feed'])

  const down = updater('down')
  await down.u.check(`${base}/nothing.json`)
  assert.equal(down.u.state.status, 'error')
  assert.match(down.u.state.error, /404/)

  serve(signed())
  const deb = updater('deb', { kind: 'linux-deb' })
  await deb.u.check(`${base}/latest.json`)
  assert.equal(deb.u.state.status, 'available')
  assert.equal(deb.u.state.link, 'https://example.com/scan2cad/0.6.0')
  assert.ok(!fs.existsSync(path.join(tmp, 'deb')))
  // From the sources: told, never installed.
  const src = updater('src', { kind: null })
  await src.u.check(`${base}/latest.json`)
  assert.equal(src.u.state.status, 'available')
})

test('a list past its end date is not taken for "up to date" (S14); one without a date, or with a newer version in it, as before', async () => {
  const at = Date.parse('2026-12-24T12:00:00Z')
  const on = (extra) => serve(signed(payload({ version: '0.5.0', ...extra })))
  const u = (name, over) => updater(name, { now: () => at, ...over }).u
  on({ signed: '2026-12-01', expires: '2026-12-24' })
  const good = u('dated')
  await good.check(`${base}/latest.json`)
  assert.equal(good.state.status, 'current', 'its last day still counts')
  on({ signed: '2026-09-01', expires: '2026-12-23' })
  await good.check(`${base}/latest.json`)
  assert.deepEqual([good.state.status, good.state.signed, good.state.until], ['stale', '2026-09-01', '2026-12-23'])
  const said = U.manualMessage(good.view(), en)
  assert.equal(said.type, 'warning')
  assert.match(said.detail, /only good until 2026-12-23/)
  on({})
  await good.check(`${base}/latest.json`)
  assert.equal(good.state.status, 'current')
  // What it does offer is signed: taken.
  serve(signed(payload({ signed: '2026-09-01', expires: '2026-12-23' })))
  const newer = u('stale-newer')
  await newer.check(`${base}/latest.json`)
  assert.equal(newer.state.status, 'ready')
  for (const bad of ['soon', '2026-02-30', '2026-12-24T00:00:00Z', 7, null]) assert.deepEqual(U.payloadProblems(payload({ expires: bad })), ['expires'], String(bad))
})

test('a copy made before the end date reads a list that has one', () => {
  // The fields 0.6.0 to 0.12.0 look at (payloadProblems then): none of them is the new ones, and unknown ones were let be.
  const now = U.dated(payload())
  const before = payload()
  for (const k of Object.keys(before)) assert.deepEqual(now[k], before[k])
  assert.deepEqual(Object.keys(now).filter((k) => !(k in before)), ['signed', 'expires'])
  assert.equal(JSON.parse(signed(now)).format, U.FORMAT, 'the envelope is the same')
  assert.equal((Date.parse(now.expires) - Date.parse(now.signed)) / 864e5, U.LIST_HOLDS_DAYS)
})

test('two checks at once are one', async () => {
  serve(signed())
  let calls = 0
  const { u } = updater('once', {
    fetch: (...a) => {
      calls++
      return fetch(...a)
    },
  })
  await Promise.all([u.check(`${base}/latest.json`), u.check(`${base}/latest.json`)])
  assert.equal(calls, 2, 'the manifest and the installer, once each')
})

// ---- The beta channel and Help → Check for updates… (PLAN PRO-4).

const betaRelease = (version = '0.7.0-beta.1', over = {}) => ({
  channel: 'beta',
  version,
  notes: '- A beta.',
  files: { 'win-nsis': { name: `Scan2CAD-Local-Setup-${version}.exe`, size: installer.length, sha512: sha(installer) } },
  ...over,
})
const withBeta = (over = {}, beta = betaRelease()) => payload({ beta, ...over })

test('the channel: stable takes the stable release alone, beta the newer of the two', () => {
  const p = withBeta()
  assert.equal(U.verifyManifest(signed(p), config.keys).ok, true)
  assert.equal(U.pickRelease(p).version, '0.6.0')
  assert.deepEqual([U.pickRelease(p, 'stable').version, U.pickRelease(p, 'stable').channel], ['0.6.0', 'stable'])
  assert.deepEqual([U.pickRelease(p, 'beta').version, U.pickRelease(p, 'beta').channel], ['0.7.0-beta.1', 'beta'])
  // The release the beta led to is out: the tester moves on to it.
  assert.deepEqual([U.pickRelease(withBeta({ version: '0.7.0' }), 'beta').version, U.pickRelease(withBeta({ version: '0.7.0' }), 'beta').channel], ['0.7.0', 'stable'])
  // No beta: the same for both. A value the settings do not know is stable.
  assert.equal(U.pickRelease(payload(), 'beta').version, '0.6.0')
  assert.equal(U.pickRelease(p, 'nightly').version, '0.6.0')
  // A pre-release in the stable place, marked or not, is never a stable copy's.
  assert.equal(U.pickRelease(payload({ version: '0.7.0-rc.1' }), 'stable'), null)
  assert.equal(U.pickRelease(payload({ version: '0.7.0-rc.1', channel: 'beta' }), 'stable'), null)
  assert.equal(U.pickRelease(payload({ version: '0.7.0-rc.1' }), 'beta').version, '0.7.0-rc.1')
})

test('a beta is signed with the rest of the manifest, and its fields are checked the same', () => {
  // Added or changed after signing: refused.
  const m = JSON.parse(signed())
  m.payload = JSON.stringify(withBeta())
  assert.equal(U.verifyManifest(JSON.stringify(m), config.keys).reason, 'signature')
  const bad = (p) => U.verifyManifest(signed(p), config.keys)
  assert.match(bad(withBeta({}, betaRelease('0.7.0'))).detail, /beta\.version/)
  assert.match(bad(withBeta({}, betaRelease(undefined, { channel: undefined }))).detail, /beta\.channel/)
  assert.match(bad(withBeta({}, betaRelease(undefined, { files: { 'win-nsis': { name: '../x.exe', size: 1, sha512: 'x' } } }))).detail, /beta\.win-nsis\.name/)
  assert.match(bad(withBeta({}, betaRelease(undefined, { beta: betaRelease() }))).detail, /beta\.beta/)
  assert.match(bad(payload({ channel: 'nightly' })).detail, /channel/)
  assert.equal(bad(payload({ beta: null })).reason, 'damaged')
})

test('a copy made before there were channels reads the stable release and not the beta', () => {
  // What those copies read: the payload's own version, notes and files (0.10.0's updates.cjs).
  const p = JSON.parse(JSON.parse(signed(withBeta())).payload)
  assert.equal(p.version, '0.6.0')
  assert.equal(U.pickFile(p, 'win-nsis', 'https://u.example/latest.json').name, 'Scan2CAD-Local-Setup-0.6.0.exe')
})

test('the updater downloads the beta on the beta channel, the stable release on the stable one', async () => {
  serve(signed(withBeta()))
  served['/Scan2CAD-Local-Setup-0.7.0-beta.1.exe'] = installer
  const feed = `${base}/latest.json`
  const stable = updater('ch-stable')
  await stable.u.check(feed)
  assert.deepEqual([stable.u.state.status, stable.u.state.version, stable.u.state.channel], ['ready', '0.6.0', 'stable'])
  const beta = updater('ch-beta')
  await beta.u.check(feed, 'beta')
  assert.deepEqual([beta.u.state.status, beta.u.state.version, beta.u.state.channel], ['ready', '0.7.0-beta.1', 'beta'])
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'ch-beta')), ['Scan2CAD-Local-Setup-0.7.0-beta.1.exe'])
  // A stable copy that has the stable release is not told of the beta.
  const has = updater('ch-has', { current: '0.6.0' })
  await has.u.check(feed, 'stable')
  assert.equal(has.u.state.status, 'current')
  // A beta newer than the stable release stays, back on stable, until a newer one is out.
  const onBeta = updater('ch-onbeta', { current: '0.7.0-beta.1' })
  await onBeta.u.check(feed, 'stable')
  assert.equal(onBeta.u.state.status, 'current')
  serve(signed(payload({ version: '0.7.0' })))
  await onBeta.u.check(feed, 'stable')
  assert.deepEqual([onBeta.u.state.status, onBeta.u.state.version], ['ready', '0.7.0'])
})

test('back on stable, a beta downloaded before is let go and never installed', async () => {
  serve(signed(withBeta()))
  served['/Scan2CAD-Local-Setup-0.7.0-beta.1.exe'] = installer
  const { u } = updater('ch-back', { current: '0.6.0' })
  await u.check(`${base}/latest.json`, 'beta')
  u.keepChannel('beta')
  assert.equal(u.ready, true)
  u.keepChannel('stable')
  assert.deepEqual([u.ready, u.state.status], [false, 'idle'])
  assert.equal(await u.readyFile(), null)
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'ch-back')), [])
  // A stable update that waits is not a beta's: kept whichever channel is chosen.
  serve(signed())
  const s = updater('ch-kept')
  await s.u.check(`${base}/latest.json`, 'beta')
  s.u.keepChannel('stable')
  assert.equal(s.u.ready, true)
  // The feed gone meanwhile: the beta is not brought back by a failed check either.
  serve(signed(withBeta()))
  const g = updater('ch-gone', { current: '0.6.0' })
  await g.u.check(`${base}/latest.json`, 'beta')
  await g.u.check(`${base}/nothing.json`, 'stable')
  assert.deepEqual([g.u.ready, g.u.state.status], [false, 'error'])
})

test('a check of the other channel asked during one: made after it, not joined to it', async () => {
  serve(signed(withBeta()))
  served['/Scan2CAD-Local-Setup-0.7.0-beta.1.exe'] = installer
  const { u } = updater('ch-both', { current: '0.6.0' })
  const first = u.check(`${base}/latest.json`, 'beta')
  const second = u.check(`${base}/latest.json`, 'stable')
  assert.notEqual(first, second)
  await Promise.all([first, second])
  assert.deepEqual([u.state.status, u.ready, u.channel, u.busy], ['current', false, 'stable', null])
})

test('the setting: stable unless beta is chosen; anything else is stable', async () => {
  const { DEFAULTS, checkValues } = await import('../src/settings.js')
  assert.equal(DEFAULTS.updates.channel, 'stable')
  const held = (channel) => checkValues({ ...structuredClone(DEFAULTS), updates: { check: true, feed: '', channel } }).updates.channel
  assert.equal(held('beta'), 'beta')
  for (const v of ['nightly', '', null, undefined, 3]) assert.equal(held(v), 'stable')
})

const en = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])))
/** The check asked from the menu, with what it showed; choose: the button taken on the last message. */
async function byHand(u, feed, { channel, active = 0, choose = (m) => m.action } = {}) {
  const shown = []
  const chosen = await U.manualCheck({
    updater: u,
    feed,
    channel,
    active: () => active,
    t: en,
    show: (m, signal) => {
      shown.push({ ...m, signal })
      return Promise.resolve(choose(m))
    },
  })
  return { shown, chosen }
}

test('Check for updates…: the latest version, a ready one with its notes, and not twice downloaded', async () => {
  serve(signed(payload({ version: '0.5.0' })))
  const feed = `${base}/latest.json`
  const { u } = updater('hand')
  const none = await byHand(u, feed)
  assert.equal(none.shown.length, 1)
  assert.equal(none.shown[0].message, 'You have the latest version (0.5.0).')
  assert.equal(none.chosen, null)
  serve(signed())
  const got = await byHand(u, feed)
  // Said as the download starts, taken down as it ends, then said as ready.
  assert.deepEqual(got.shown.map((m) => m.message), ['Version 0.6.0 is out', 'Version 0.6.0 is ready'])
  assert.equal(got.shown[0].signal.aborted, true)
  assert.match(got.shown[1].detail, /It installs when you restart the app\.\n\n- Updates in the app: a new version is ready\./)
  assert.equal(got.chosen, 'restart')
  const again = await byHand(u, feed, { active: 2, choose: () => null })
  assert.deepEqual(again.shown.map((m) => m.message), ['Version 0.6.0 is ready'])
  assert.match(again.shown[0].detail, /once no scan is running or waiting/)
  assert.equal(again.chosen, null)
  assert.equal(u.watchers.size, 0)
  // The beta channel, from the menu.
  serve(signed(withBeta()))
  served['/Scan2CAD-Local-Setup-0.7.0-beta.1.exe'] = installer
  const b = await byHand(updater('hand-beta').u, feed, { channel: 'beta' })
  assert.equal(b.shown.at(-1).message, 'Version 0.7.0-beta.1 is ready')
})

test('Check for updates…: the feed not reached, a refused list or file, a failed download, not set up, the .deb', async () => {
  const feed = `${base}/latest.json`
  const down = await byHand(updater('h-down').u, `${base}/nothing.json`)
  assert.deepEqual([down.shown[0].type, down.shown[0].message], ['warning', 'The update address could not be reached'])
  assert.match(down.shown[0].detail, /internet connection.*\n\nHTTP 404/s)
  const m = JSON.parse(signed())
  m.payload = m.payload.replace('"0.6.0"', '"0.7.0"')
  serve(JSON.stringify(m))
  const refused = await byHand(updater('h-sig').u, feed)
  assert.equal(refused.shown[0].message, 'The update was refused')
  assert.match(refused.shown[0].detail, /not signed by the app’s maker/)
  serve(signed(), Buffer.alloc(installer.length))
  const file = await byHand(updater('h-file').u, feed)
  assert.match(file.shown.at(-1).detail, /^Version 0\.6\.0 refused: the downloaded file/)
  assert.equal(file.chosen, null)
  serve(signed())
  delete served['/Scan2CAD-Local-Setup-0.6.0.exe']
  const cut = await byHand(updater('h-cut').u, feed)
  assert.equal(cut.shown.at(-1).message, 'Version 0.6.0 could not be downloaded')
  const unset = await byHand(updater('h-none', { config: U.readUpdateConfig({ keys: {} }) }).u, feed)
  assert.match(unset.shown[0].detail, /not set up/)
  assert.match((await byHand(updater('h-nofeed').u, '')).shown[0].detail, /Settings → Updates/)
  const deb = await byHand(updater('h-deb', { kind: 'linux-deb' }).u, feed)
  assert.deepEqual([deb.shown[0].message, deb.chosen], ['Version 0.6.0 is out', 'link'])
})

test('a long changelog section is cut to what a message box holds, and says where the rest is', () => {
  const notes = Array.from({ length: 60 }, (_, i) => `- **Item ${i}** with \`code\`.`).join('\n')
  const brief = U.notesBrief(notes)
  assert.equal(brief.cut, true)
  assert.equal(brief.text.split('\n').length, 20)
  assert.ok(brief.text.startsWith('- Item 0 with code.'))
  assert.deepEqual(U.notesBrief('- One.'), { text: '- One.', cut: false })
  assert.deepEqual(U.notesBrief(undefined), { text: '', cut: false })
  assert.equal(U.notesBrief('x'.repeat(5000)).text.length, 1200)
  const m = U.manualMessage({ status: 'ready', version: '0.6.0', notes }, en)
  assert.match(m.detail, /Everything that changed is under Settings → Updates\.$/)
})

test('the notes: the version\'s own section of the changelog, not a later one\'s', () => {
  const text = '# Changelog\n\n## Unreleased\n\n- next\n\n## 0.6.0-beta.1 — 2026-11-19\n\n- beta\n\n## 0.6.0 — 2026-11-20\n\n- **Updates** in the app.\n- More.\n\n## 0.5.0 — 2026-11-17\n\n- old\n'
  assert.equal(U.changelogSection(text, '0.6.0'), '- **Updates** in the app.\n- More.')
  assert.equal(U.changelogSection(text, '0.5.0'), '- old')
  assert.equal(U.changelogSection(text, '0.7.0'), '')
})

test('the release side: a key made outside the repository, the manifest built from the installers, signed and checked', async () => {
  const { spawnSync } = await import('node:child_process')
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-release-'))
  try {
    const keysFile = path.join(work, 'update-keys.json')
    fs.writeFileSync(keysFile, JSON.stringify({ feed: '', keys: { current: '', spare: '' } }))
    const env = { ...process.env, SCANLOCAL_UPDATE_KEYS_FILE: keysFile, UPDATE_KEY_PASSPHRASE: 'a test passphrase only' }
    const node = (script, args, extra = {}) => spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { env: { ...env, ...extra }, encoding: 'utf8' })
    // Never into the repository.
    const inRepo = node('make-update-key.mjs', ['--out', path.join(root, 'keys-here')])
    assert.notEqual(inRepo.status, 0)
    assert.match(inRepo.stderr, /inside the repository/)
    assert.ok(!fs.existsSync(path.join(root, 'keys-here')))
    const made = node('make-update-key.mjs', ['--out', path.join(work, 'keys')])
    assert.equal(made.status, 0, made.stderr)
    assert.doesNotMatch(made.stdout, /PRIVATE KEY/)
    const pem = fs.readFileSync(path.join(work, 'keys', 'scan2cad-update-current.pem'), 'utf8')
    assert.match(pem, /BEGIN ENCRYPTED PRIVATE KEY/)
    const keys = U.readUpdateConfig(JSON.parse(fs.readFileSync(keysFile, 'utf8')))
    assert.deepEqual(
      keys.keys.map((k) => k.slot),
      ['current', 'spare'],
    )
    // A filled slot is never replaced.
    assert.match(node('make-update-key.mjs', ['--out', path.join(work, 'keys2'), '--slot', 'spare']).stderr, /already has a spare key/)

    const dist = path.join(work, 'dist')
    fs.mkdirSync(dist)
    fs.writeFileSync(path.join(dist, 'Scan2CAD-Local-Setup-0.6.0.exe'), installer)
    fs.writeFileSync(path.join(dist, 'Scan2CAD-Local-Setup-0.6.0.exe.blockmap'), 'x')
    fs.writeFileSync(path.join(dist, 'Scan2CAD-Local-0.6.0-x86_64.AppImage'), installer)
    fs.writeFileSync(path.join(dist, 'Scan2CAD-Local-Setup-0.5.0.exe'), 'old')
    const log = path.join(work, 'CHANGELOG.md')
    fs.writeFileSync(log, '## 0.6.0 — 2026-11-20\n\n- Updates.\n\n## 0.5.0\n\n- old\n')
    const unsigned = path.join(work, 'latest.unsigned.json')
    const built = node('update-manifest.mjs', ['build', '--dir', dist, '--version', '0.6.0', '--changelog', log, '--out', unsigned])
    assert.equal(built.status, 0, built.stderr)
    const p = JSON.parse(fs.readFileSync(unsigned, 'utf8'))
    assert.deepEqual(Object.keys(p.files).sort(), ['linux-appimage', 'win-nsis'])
    assert.equal(p.files['win-nsis'].sha512, sha(installer))
    assert.equal(p.notes, '- Updates.')

    const latest = path.join(work, 'latest.json')
    const signedOut = node('update-manifest.mjs', ['sign', '--in', unsigned, '--key', path.join(work, 'keys', 'scan2cad-update-current.pem'), '--out', latest, '--dir', dist])
    assert.equal(signedOut.status, 0, signedOut.stderr)
    const first = U.verifyManifest(fs.readFileSync(latest, 'utf8'), keys.keys)
    assert.equal(first.ok, true)
    assert.equal(first.payload.expires, U.dated({}).expires)
    assert.match(signedOut.stdout, /holds until \d{4}-\d\d-\d\d/)
    // Signed again before it ends, nothing else changed; never a list no key of the app's signed.
    const renewed = path.join(work, 'renewed.json')
    const again = node('update-manifest.mjs', ['renew', '--in', latest, '--key', path.join(work, 'keys', 'scan2cad-update-current.pem'), '--out', renewed, '--days', '200'])
    assert.equal(again.status, 0, again.stderr)
    const r = U.verifyManifest(fs.readFileSync(renewed, 'utf8'), keys.keys).payload
    assert.equal(r.expires, U.dated({}, { days: 200 }).expires)
    assert.deepEqual({ ...r, signed: 0, expires: 0 }, { ...first.payload, signed: 0, expires: 0 })
    assert.match(node('update-manifest.mjs', ['renew', '--in', unsigned, '--key', path.join(work, 'keys', 'scan2cad-update-current.pem'), '--out', renewed]).stderr, /refused \(format\)/)
    assert.match(node('update-manifest.mjs', ['sign', '--in', unsigned, '--key', path.join(work, 'keys', 'scan2cad-update-current.pem'), '--out', renewed, '--days', '0']).stderr, /--days: a whole number/)
    // A beta: built marked so, signed only beside the published stable release, whose files stay as they were.
    const betaDist = path.join(work, 'beta')
    fs.mkdirSync(betaDist)
    fs.writeFileSync(path.join(betaDist, 'Scan2CAD-Local-Setup-0.7.0-beta.1.exe'), installer)
    const key = path.join(work, 'keys', 'scan2cad-update-current.pem')
    const betaUnsigned = path.join(work, 'beta.unsigned.json')
    assert.equal(node('update-manifest.mjs', ['build', '--dir', betaDist, '--version', '0.7.0-beta.1', '--changelog', log, '--out', betaUnsigned]).status, 0)
    assert.equal(JSON.parse(fs.readFileSync(betaUnsigned, 'utf8')).channel, 'beta')
    // The release of the same number does not take the beta's installer for its own.
    assert.match(node('update-manifest.mjs', ['build', '--dir', betaDist, '--version', '0.7.0', '--changelog', log, '--out', path.join(work, 'x.json')]).stderr, /no installer for 0\.7\.0/)
    assert.match(node('update-manifest.mjs', ['sign', '--in', betaUnsigned, '--key', key, '--out', path.join(work, 'x.json')]).stderr, /is a beta: --with/)
    const both = path.join(work, 'both.json')
    const betaSigned = node('update-manifest.mjs', ['sign', '--in', betaUnsigned, '--key', key, '--out', both, '--with', latest, '--dir', betaDist])
    assert.equal(betaSigned.status, 0, betaSigned.stderr)
    const bothRead = U.verifyManifest(fs.readFileSync(both, 'utf8'), keys.keys)
    assert.equal(bothRead.ok, true)
    assert.deepEqual([U.pickRelease(bothRead.payload).version, U.pickRelease(bothRead.payload, 'beta').version], ['0.6.0', '0.7.0-beta.1'])
    assert.deepEqual(bothRead.payload.files, p.files)
    // A stable release after it keeps the beta while it is the newer one.
    const kept = path.join(work, 'kept.json')
    assert.equal(node('update-manifest.mjs', ['sign', '--in', unsigned, '--key', key, '--out', kept, '--with', both]).status, 0)
    assert.equal(U.verifyManifest(fs.readFileSync(kept, 'utf8'), keys.keys).payload.beta.version, '0.7.0-beta.1')
    // Not beside a manifest changed since it was signed.
    const forged = path.join(work, 'forged.json')
    fs.writeFileSync(forged, fs.readFileSync(latest, 'utf8').replace('0.6.0', '0.6.9'))
    assert.match(node('update-manifest.mjs', ['sign', '--in', betaUnsigned, '--key', key, '--out', path.join(work, 'x.json'), '--with', forged]).stderr, /refused \(signature\)/)
    // The wrong passphrase, and a key the app does not carry: refused.
    assert.match(node('update-manifest.mjs', ['sign', '--in', unsigned, '--key', path.join(work, 'keys', 'scan2cad-update-current.pem'), '--out', latest], { UPDATE_KEY_PASSPHRASE: 'wrong one here' }).stderr, /wrong passphrase/)
    const strangerPem = path.join(work, 'stranger.pem')
    fs.writeFileSync(strangerPem, stranger.privateKey.export({ format: 'pem', type: 'pkcs8' }))
    assert.match(node('update-manifest.mjs', ['sign', '--in', unsigned, '--key', strangerPem, '--out', path.join(work, 'x.json')]).stderr, /not a key in desktop\/update-keys.json/)
    // An installer changed after signing: verify says so.
    fs.appendFileSync(path.join(dist, 'Scan2CAD-Local-0.6.0-x86_64.AppImage'), 'x')
    assert.match(node('update-manifest.mjs', ['verify', '--in', latest, '--dir', dist]).stderr, /linux-appimage .*: size/)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
})
