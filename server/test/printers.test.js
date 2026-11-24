// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Printers on the network (src/printers.js), against pretend ones on this computer: what each is sent, what each
// refuses, and that a key goes to the printer's own address alone.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { cleanAddress, digestAnswer, freeName, keptPrinters, newPrinterId, ownNetwork, printName, sendToPrinter, testPrinter } from '../src/printers.js'
import { Settings } from '../src/settings.js'
import { exportSettings, importSettings } from '../src/settingsio.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-printers-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const GCODE = path.join(tmp, 'part.gcode')
// Larger than a socket's buffer, so it is written in turns.
fs.writeFileSync(GCODE, Buffer.alloc(700_000, 'G1 X1 Y1\n'))

/** A pretend printer over HTTP: answers by `on`, keeps what it was sent. */
async function pretend(on) {
  const got = []
  const server = http.createServer((req, res) => {
    const parts = []
    req.on('data', (d) => parts.push(d))
    req.on('end', () => {
      const r = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(parts) }
      got.push(r)
      const a = on(r) ?? { status: 404 }
      res.writeHead(a.status ?? 200, { 'Content-Type': 'application/json', ...a.headers })
      res.end(a.json === undefined ? '' : JSON.stringify(a.json))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { got, address: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }
}
const job = (over) => ({ file: GCODE, base: 'bracket', ...over })

test('an address is on the person’s own network, or https', () => {
  for (const h of ['192.168.1.40', '10.0.0.2', '172.20.1.1', '127.0.0.1', '169.254.3.4', 'octopi', 'octopi.local', 'ender.lan', '[fd00::1]', '[::1]']) assert.ok(ownNetwork(h), h)
  for (const h of ['8.8.8.8', '172.32.0.1', 'example.com', '192.169.1.1', '[2001:db8::1]']) assert.ok(!ownNetwork(h), h)
  assert.equal(cleanAddress('octoprint', ' 192.168.1.40 '), 'http://192.168.1.40')
  assert.equal(cleanAddress('octoprint', 'https://print.example.com/octo/'), 'https://print.example.com/octo')
  assert.equal(cleanAddress('moonraker', 'http://octopi.local:7125/'), 'http://octopi.local:7125')
  assert.equal(cleanAddress('bambu', 'ftps://192.168.1.9/'), '192.168.1.9')
  assert.throws(() => cleanAddress('octoprint', 'http://example.com'), /unencrypted/)
  assert.throws(() => cleanAddress('octoprint', 'http://key@octopi.local'), /own box/)
  assert.throws(() => cleanAddress('octoprint', 'file:///etc/passwd'), /not an address/)
  assert.throws(() => cleanAddress('octoprint', ''), /Give the printer/)
  assert.throws(() => cleanAddress('bambu', '8.8.8.8'), /own network/)
  assert.throws(() => cleanAddress('bambu', 'a b'), /not an address/)
})

test('a file’s name on the printer: no path, nothing a printer’s storage refuses', () => {
  assert.equal(printName('My part (é) 2', 'octoprint'), 'My_part_e_2.gcode')
  assert.equal(printName('../../x', 'bambu'), 'x.gcode.3mf')
  assert.equal(printName('***', 'moonraker'), 'part.gcode')
  assert.ok(printName('a'.repeat(300), 'octoprint').length < 70)
})

test('a file there already is never written over: the next number is taken', async () => {
  const asked = []
  const on = (names, unknown = false) => async (x) => {
    asked.push(x)
    return unknown ? null : names.includes(x)
  }
  assert.equal(await freeName('plate', 'moonraker', on([])), 'plate.gcode')
  assert.equal(await freeName('plate', 'moonraker', on(['plate.gcode', 'plate-2.gcode'])), 'plate-3.gcode')
  assert.equal(await freeName('plate', 'bambu', on(['plate.gcode.3mf'])), 'plate-2.gcode.3mf')
  // One that does not say: as a slicer would.
  assert.equal(await freeName('plate', 'octoprint', on([], true)), 'plate.gcode')
  await assert.rejects(freeName('plate', 'octoprint', async () => true), /remove some there/)
})

test('each kind of printer is asked first, and a file of that name is left as it is', async () => {
  const mine = '/api/files/local/bracket.gcode'
  const octo = await pretend((r) => (r.method === 'GET' ? (r.url === mine ? { json: {} } : { status: 404 }) : { status: 201, json: {} }))
  const moon = await pretend((r) => (r.method === 'GET' ? (r.url === '/server/files/list?root=gcodes' ? { json: { result: [{ path: 'Bracket.gcode' }, { path: 'old/bracket-2.gcode' }] } } : { status: 404 }) : { status: 201, json: {} }))
  const link = await pretend((r) => {
    if (r.url === '/api/version') return { json: { api: '2' } }
    if (r.url === '/api/v1/storage') return { json: { storage_list: [{ path: '/usb', available: true }] } }
    return r.method === 'PUT' ? { status: 201 } : r.url.endsWith('/bracket.gcode') ? { json: {} } : { status: 404 }
  })
  const bambu = await pretendBambu({ have: ['bracket.gcode.3mf'] })
  try {
    assert.equal((await sendToPrinter({ name: 'O', kind: 'octoprint', address: octo.address }, 'K', job())).name, 'bracket-2.gcode')
    assert.match(octo.got.at(-1).body.toString('latin1'), /filename="bracket-2\.gcode"/)
    assert.equal((await sendToPrinter({ name: 'M', kind: 'moonraker', address: moon.address }, '', job())).name, 'bracket-2.gcode')
    assert.equal((await sendToPrinter({ name: 'L', kind: 'prusalink', address: link.address }, 'K', job())).name, 'bracket-2.gcode')
    const put = link.got.find((r) => r.method === 'PUT')
    assert.deepEqual([put.url, put.headers.overwrite], ['/api/v1/files/usb/bracket-2.gcode', '?0'])
    assert.equal((await sendToPrinter({ name: 'B', kind: 'bambu', address: bambu.address, cert: '' }, '12345678', job())).name, 'bracket-2.gcode.3mf')
    assert.deepEqual(Object.keys(bambu.state.files), ['bracket-2.gcode.3mf'])
  } finally {
    for (const p of [octo, moon, link, bambu]) await p.close()
  }
})

test('OctoPrint: tried with its key, the file put there, started only where said', async () => {
  const p = await pretend((r) => {
    if (r.headers['x-api-key'] !== 'K1') return { status: 403, json: { error: 'no' } }
    if (r.url === '/api/version') return { json: { server: '1.11', text: 'OctoPrint 1.11' } }
    if (r.url === '/api/files/local') return { status: 201, json: { done: true, effectivePrint: /name="print"\r\n\r\ntrue/.test(r.body.toString('latin1')) } }
  })
  try {
    const one = { name: 'Ender', kind: 'octoprint', address: p.address }
    assert.deepEqual(await testPrinter(one, 'K1'), { says: 'OctoPrint 1.11' })
    await assert.rejects(testPrinter(one, 'K2'), /Ender did not take the key/)
    await assert.rejects(testPrinter(one, ''), /API key/)
    assert.deepEqual(await sendToPrinter(one, 'K1', job()), { name: 'bracket.gcode', started: false })
    const up = p.got.at(-1)
    const body = up.body.toString('latin1')
    assert.equal(up.body.length, Number(up.headers['content-length']))
    assert.match(body, /name="print"\r\n\r\nfalse\r\n/)
    assert.match(body, /name="file"; filename="bracket\.gcode"/)
    assert.ok(up.body.includes(fs.readFileSync(GCODE)), 'the whole file')
    assert.deepEqual(await sendToPrinter(one, 'K1', job({ start: true })), { name: 'bracket.gcode', started: true })
    await assert.rejects(sendToPrinter(one, 'K2', job()), /did not take the key/)
  } finally {
    await p.close()
  }
})

test('Moonraker: no key asked, a queued print is not a started one, not ready is said', async () => {
  let answer = { print_started: true, print_queued: false }
  const p = await pretend((r) => {
    if (r.url === '/server/info') return { json: { result: { klippy_state: 'shutdown', moonraker_version: 'v0.9' } } }
    if (r.url === '/server/files/upload') return { status: 201, json: answer }
  })
  try {
    const one = { name: 'X-Plus', kind: 'moonraker', address: p.address }
    assert.deepEqual(await testPrinter(one, ''), { says: 'Moonraker v0.9', state: 'shutdown' })
    assert.equal(p.got[0].headers['x-api-key'], undefined)
    assert.equal((await sendToPrinter(one, '', job({ start: true }))).started, true)
    assert.match(p.got.at(-1).body.toString('latin1'), /name="root"\r\n\r\ngcodes\r\n[\s\S]*name="print"\r\n\r\ntrue/)
    answer = { print_started: false, print_queued: true }
    assert.equal((await sendToPrinter(one, '', job({ start: true }))).started, false)
  } finally {
    await p.close()
  }
})

test('PrusaLink: by its key, or by digest where it asks; put where its storage is', async () => {
  const digest = 'Digest realm="Printer API", nonce="abc123", algorithm=MD5, qop="auth"'
  let keyOnly = true
  const ok = (r) => {
    if (keyOnly) return r.headers['x-api-key'] === 'K'
    const want = digestAnswer(digest, { method: r.method, uri: r.url, user: 'maker', password: 'K', cnonce: r.headers.authorization?.match(/cnonce="(\w+)"/)?.[1] ?? '' })
    return r.headers.authorization === want
  }
  const p = await pretend((r) => {
    if (!ok(r)) return { status: 401, headers: { 'WWW-Authenticate': digest } }
    if (r.url === '/api/version') return { json: { api: '2.0', text: 'PrusaLink', printer: 'MK4S' } }
    if (r.url === '/api/v1/storage') return { json: { storage_list: [{ path: '/local', available: true, read_only: true }, { path: '/usb/', available: true, read_only: false }] } }
    if (r.method === 'PUT' && r.url === '/api/v1/files/usb/bracket.gcode') return { status: 201 }
  })
  try {
    const one = { name: 'MK4', kind: 'prusalink', address: p.address }
    for (const way of [true, false]) {
      keyOnly = way
      assert.deepEqual(await testPrinter(one, 'K'), { says: 'PrusaLink, MK4S' })
      assert.deepEqual(await sendToPrinter(one, 'K', job()), { name: 'bracket.gcode', started: false })
      const put = p.got.at(-1)
      assert.equal(put.headers['print-after-upload'], '?0')
      assert.deepEqual(put.body, fs.readFileSync(GCODE))
      await sendToPrinter(one, 'K', job({ start: true }))
      assert.equal(p.got.at(-1).headers['print-after-upload'], '?1')
      await assert.rejects(testPrinter(one, 'wrong'), /did not take the key/)
      // The file is never sent to be told the key is wrong.
      const before = p.got.length
      await assert.rejects(sendToPrinter(one, 'wrong', job()), /did not take the key/)
      assert.ok(p.got.slice(before).every((r) => r.body.length === 0))
    }
  } finally {
    await p.close()
  }
})

test('the digest is RFC 2617’s own example, and one it cannot answer is said so', () => {
  const c = 'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"'
  const a = digestAnswer(c, { method: 'GET', uri: '/dir/index.html', user: 'Mufasa', password: 'Circle Of Life', cnonce: '0a4f113b' })
  assert.match(a, /response="6629fae49393a05397450978507c4ef1"/)
  assert.equal(digestAnswer('Basic realm="x"', { method: 'GET', uri: '/', user: 'a', password: 'b' }), null)
  assert.equal(digestAnswer('Digest realm="x", nonce="1", algorithm=SHA-256', { method: 'GET', uri: '/', user: 'a', password: 'b' }), null)
})

test('a redirect is not followed, nothing there is said so, and neither takes the key along', async () => {
  const other = await pretend(() => ({ json: { text: 'OctoPrint', server: '1' } }))
  const p = await pretend(() => ({ status: 302, headers: { Location: `${other.address}/api/version` } }))
  try {
    await assert.rejects(testPrinter({ name: 'P', kind: 'octoprint', address: p.address }, 'K'), /not followed/)
    assert.equal(other.got.length, 0)
    await assert.rejects(testPrinter({ name: 'P', kind: 'moonraker', address: other.address }, 'K'), /not as Moonraker/)
  } finally {
    await p.close()
    await other.close()
  }
  await assert.rejects(testPrinter({ name: 'P', kind: 'octoprint', address: p.address }, 'K'), /nothing answers there/)
})

// ---- A pretend Bambu: implicit FTPS with a certificate of its own making

/** A self-signed certificate, made here: no key is kept in the repository. */
function selfSigned() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]))
  const der = (tag, ...parts) => {
    const b = Buffer.concat(parts)
    return Buffer.concat([Buffer.from([tag]), len(b.length), b])
  }
  const sha256rsa = der(0x30, Buffer.from('06092a864886f70d01010b0500', 'hex'))
  const name = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from('pretend')))))
  const time = (d) => der(0x17, Buffer.from(d))
  const tbs = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.concat([Buffer.from([1]), crypto.randomBytes(8)])), sha256rsa, name, der(0x30, time('250101000000Z'), time('491231000000Z')), name, publicKey.export({ type: 'spki', format: 'der' }))
  const cert = der(0x30, tbs, sha256rsa, der(0x03, Buffer.from([0]), crypto.sign('sha256', tbs, privateKey)))
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` }
}

async function pretendBambu({ code = '12345678', full = false, have = [] } = {}) {
  const pem = selfSigned()
  const state = { commands: [], files: {}, resumed: [] }
  const sockets = new Set()
  const opts = { ...pem, maxVersion: 'TLSv1.2' }
  const server = tls.createServer(opts, (s) => {
    sockets.add(s)
    s.on('error', () => {})
    let wanted = null
    let name = null
    const finish = (data) => {
      const parts = []
      state.resumed.push(data.isSessionReused())
      data.on('data', (d) => parts.push(d))
      data.on('end', () => {
        state.files[name] = Buffer.concat(parts)
        s.write('226 Transfer complete.\r\n')
        data.end()
      })
      data.on('error', () => {})
    }
    s.write('220-Welcome\r\n220 to the printer\r\n')
    let buffer = ''
    s.on('data', async (d) => {
      buffer += d
      let at
      while ((at = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, at)
        buffer = buffer.slice(at + 2)
        state.commands.push(line)
        const [cmd, arg] = [line.split(' ')[0], line.split(' ').slice(1).join(' ')]
        if (cmd === 'USER') s.write('331 password\r\n')
        else if (cmd === 'PASS') s.write(arg === code ? '230 in\r\n' : '530 no\r\n')
        else if (cmd === 'SIZE') s.write(have.includes(arg) ? '213 100\r\n' : '550 no such file\r\n')
        else if (cmd === 'PASV') {
          // Its sessions are the control's: a resumed one is told by the ticket keys shared.
          const data = tls.createServer({ ...opts, ticketKeys: server.getTicketKeys() }, (x) => {
            x.on('error', () => {})
            sockets.add(x)
            if (name) finish(x)
            else wanted = x
          })
          data.on('connection', () => data.close())
          data.on('tlsClientError', () => {})
          await new Promise((r) => data.listen(0, '127.0.0.1', r))
          const port = data.address().port
          // A number of its own that is not reached: the printer's address is used.
          s.write(`227 Entering Passive Mode (0,0,0,0,${port >> 8},${port & 255}).\r\n`)
        } else if (cmd === 'STOR') {
          if (full) s.write('552 no room\r\n')
          else {
            name = arg
            s.write('150 go on\r\n')
            if (wanted) finish(wanted)
          }
        } else s.write('200 ok\r\n')
      }
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    state,
    address: `127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((r) => {
        for (const s of sockets) s.destroy()
        server.close(r)
      }),
  }
}

test('a Bambu: the sliced project put in its storage over implicit FTPS, never started', async () => {
  const p = await pretendBambu()
  try {
    const one = { name: 'H2D', kind: 'bambu', address: p.address, cert: '' }
    const seen = await testPrinter(one, '12345678')
    assert.match(seen.cert, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
    const r = await sendToPrinter({ ...one, cert: seen.cert }, '12345678', job({ start: true }))
    assert.deepEqual(r, { name: 'bracket.gcode.3mf', started: false, cert: seen.cert })
    assert.deepEqual(p.state.files['bracket.gcode.3mf'], fs.readFileSync(GCODE))
    assert.ok(p.state.resumed[0], 'the data connection goes on the control’s session')
    assert.ok(p.state.commands.includes('PROT P'))
    await assert.rejects(testPrinter(one, 'wrong'), /access code/)
    await assert.rejects(testPrinter(one, ''), /access code/)
  } finally {
    await p.close()
  }
})

test('a Bambu with another certificate than before is given no access code', async () => {
  const p = await pretendBambu()
  try {
    await assert.rejects(sendToPrinter({ name: 'H2D', kind: 'bambu', address: p.address, cert: 'AA:BB' }, '12345678', job()), /another certificate/)
    assert.ok(!p.state.commands.some((c) => /^(USER|PASS)/.test(c)))
  } finally {
    await p.close()
  }
})

test('a Bambu with no room, one that is none, and none there', async () => {
  const p = await pretendBambu({ full: true })
  await assert.rejects(sendToPrinter({ name: 'H2D', kind: 'bambu', address: p.address, cert: '' }, '12345678', job()), /would not take the file \(552/)
  await p.close()
  await assert.rejects(testPrinter({ name: 'H2D', kind: 'bambu', address: p.address }, '1'), /nothing answers there/)
  let there = null
  const plain = net.createServer((s) => {
    there = s
    s.on('error', () => {})
    s.end('220 plain\r\n')
  })
  await new Promise((r) => plain.listen(0, '127.0.0.1', r))
  await assert.rejects(testPrinter({ name: 'H2D', kind: 'bambu', address: `127.0.0.1:${plain.address().port}` }, '1'), /not over a secure/)
  there.destroy()
  await new Promise((r) => plain.close(r))
})

// ---- Kept in the settings

test('printers kept: checked, keys among the keys, never shown, dropped with the address', () => {
  const file = path.join(tmp, 'settings.json')
  const vault = { kind: 'test', encrypt: (t) => Buffer.from(t).toString('base64'), decrypt: (b) => Buffer.from(b, 'base64').toString() }
  const s = new Settings(file, { vault })
  const p = s.savePrinter({ name: ' Ender ', kind: 'octoprint', address: 'octopi.local', key: 'SECRET-1', slicer: 'orca', machine: 'M' })
  assert.deepEqual([p.name, p.address, p.slicer], ['Ender', 'http://octopi.local', 'orca'])
  assert.equal(s.keyFor(`printer-${p.id}`), 'SECRET-1')
  const view = s.publicView()
  assert.equal(view.printers[0].hasKey, true)
  assert.ok(!JSON.stringify(view).includes('SECRET-1'))
  assert.ok(!fs.readFileSync(file, 'utf8').includes('SECRET-1'))
  // Read again, with the key; changed but for its address, the key stays; the process last used beside it.
  const again = new Settings(file, { vault })
  again.savePrinter({ id: p.id, process: '0.2' })
  assert.equal(again.keyFor(`printer-${p.id}`), 'SECRET-1')
  assert.equal(again.printer(p.id).process, '0.2')
  // A key is for one address.
  again.keepPrinterCert(p.id, 'AA')
  again.savePrinter({ id: p.id, address: '192.168.1.2' })
  assert.equal(again.keyFor(`printer-${p.id}`), '')
  assert.equal(again.printer(p.id).cert, '')
  assert.throws(() => again.savePrinter({ id: p.id, address: 'http://example.com' }), /unencrypted/)
  assert.throws(() => again.savePrinter({ name: '', kind: 'octoprint', address: 'octopi' }), /name/)
  assert.throws(() => again.savePrinter({ id: 'nope00', name: 'x' }), /no such printer/)
  // A patch from Settings, and a settings file from elsewhere, change none.
  again.update({ printers: [] })
  assert.equal(again.get().printers.length, 1)
  assert.equal(exportSettings(again).settings.printers, undefined)
  importSettings(again, { ...exportSettings(again), settings: { printers: [{ id: 'abcdef', kind: 'octoprint', name: 'x', address: 'octopi' }] } })
  assert.equal(again.get().printers[0].name, 'Ender')
  again.reset()
  assert.equal(again.get().printers.length, 1)
  again.savePrinter({ id: p.id, key: 'SECRET-2' })
  again.removePrinter(p.id)
  assert.equal(again.get().printers.length, 0)
  assert.ok(!(`printer-${p.id}` in again.get().keys))
})

test('printers read from a file: only whole ones, each id once', () => {
  const ok = { id: newPrinterId(), kind: 'moonraker', name: 'Q', address: '10.0.0.3:7125', slicer: 'nonsense', cert: 5 }
  const kept = keptPrinters([ok, ok, null, 3, { ...ok, id: 'x' }, { ...ok, id: 'abcdefg', kind: 'toaster' }, { ...ok, id: 'abcdefh', address: 'http://8.8.8.8' }, { ...ok, id: 'abcdefi', name: '' }])
  assert.deepEqual(kept, [{ id: ok.id, kind: 'moonraker', address: 'http://10.0.0.3:7125', name: 'Q', machine: '', process: '', filament: '', plate: '', slicer: '', cert: '' }])
  assert.deepEqual(keptPrinters('no'), [])
})
