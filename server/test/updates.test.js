// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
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
    assert.equal(U.verifyManifest(fs.readFileSync(latest, 'utf8'), keys.keys).ok, true)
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
