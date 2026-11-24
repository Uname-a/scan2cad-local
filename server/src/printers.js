// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Printers on the person's own network (ROADMAP D7): a sliced job (slicing.js)
// sent to OctoPrint, to Klipper's Moonraker, to PrusaLink, or into a Bambu
// printer's storage in its LAN mode. A printer is started only where the
// person says so at that send; a Bambu's is started on its own screen.
//
// A printer's key goes to the address it was saved for and nowhere else: a
// redirect is refused, and http:// is taken for an address on the person's own
// network alone. A Bambu's certificate is its own maker's: the one first seen
// is kept, and another is refused until the person tests the printer again.

import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createHash, randomBytes } from 'node:crypto'
import { SLICERS } from './slicing.js'

/** The kinds of printer: what each takes, and whether a send can start it. */
export const KINDS = {
  octoprint: { name: 'OctoPrint', takes: 'gcode', start: true, key: true },
  moonraker: { name: 'Klipper (Moonraker)', takes: 'gcode', start: true, key: false },
  prusalink: { name: 'PrusaLink', takes: 'gcode', start: true, key: true },
  bambu: { name: 'Bambu Lab (LAN)', takes: 'project', start: false, key: true },
}
export const MAX_PRINTERS = 30
const ASK_MS = 10_000
/** A send given up after this long with nothing moving. */
const SEND_MS = 60_000
const FTPS_PORT = 990

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status, code: 'printer' })

/** Whether a host is on the person's own network, by its name or number: where http:// is the rule. */
export function ownNetwork(host) {
  const h = String(host).replace(/^\[|\]$/g, '').toLowerCase()
  if (net.isIPv4(h)) {
    const [a, b] = h.split('.').map(Number)
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  if (net.isIPv6(h)) return h === '::1' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h)
  return /^[a-z0-9-]+$/.test(h) || /\.(local|lan|home|home\.arpa|internal|localhost)$/.test(h)
}

/** An address as kept: http(s)://host[:port][/path], or a host alone for a Bambu. Throws where it cannot be used. */
export function cleanAddress(kind, text) {
  const given = String(text ?? '').trim()
  if (!given) throw bad('Give the printer’s address, e.g. 192.168.1.40.')
  if (kind === 'bambu') {
    const host = given.replace(/^\w+:\/\//, '').replace(/\/+$/, '')
    if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) throw bad(`"${given}" is not an address: give the printer’s number on your network, e.g. 192.168.1.40.`)
    if (!ownNetwork(host.split(':')[0])) throw bad('A Bambu printer is reached on your own network: give its number there, e.g. 192.168.1.40.')
    return host
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(given) && !/^https?:/i.test(given)) throw bad(`"${given}" is not an address.`)
  let u
  try {
    u = new URL(/^https?:\/\//i.test(given) ? given : `http://${given}`)
  } catch {
    throw bad(`"${given}" is not an address.`)
  }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) throw bad(`"${given}" is not an address.`)
  if (u.username || u.password) throw bad('Give the key in its own box, not in the address.')
  if (u.protocol === 'http:' && !ownNetwork(u.hostname)) throw bad(`${u.host} is not on your own network: the key and the part would go there unencrypted. Give an https:// address.`)
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
}

const TEXT = { name: 60, machine: 200, process: 200, filament: 200, plate: 40, slicer: 20, cert: 100 }
const oneLine = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '')

/** The printers as held: each with a name, a kind and an address that can be used; the rest dropped. Never a key. */
export function keptPrinters(v) {
  const out = []
  const seen = new Set()
  for (const p of Array.isArray(v) ? v : []) {
    if (p === null || typeof p !== 'object' || !KINDS[p.kind] || typeof p.id !== 'string' || !/^[a-z0-9]{6,20}$/.test(p.id) || seen.has(p.id)) continue
    let address
    try {
      address = cleanAddress(p.kind, p.address)
    } catch {
      continue
    }
    const t = Object.fromEntries(Object.entries(TEXT).map(([k, n]) => [k, oneLine(p[k], n)]))
    if (!t.name) continue
    if (t.slicer && !SLICERS.includes(t.slicer)) t.slicer = ''
    seen.add(p.id)
    out.push({ id: p.id, kind: p.kind, address, ...t })
    if (out.length >= MAX_PRINTERS) break
  }
  return out
}
export const newPrinterId = () => randomBytes(5).toString('hex')

// ---- Asking and sending over HTTP

const md5 = (s) => createHash('md5').update(s).digest('hex')
/** An answer to a Digest challenge (PrusaLink's), or null where it is none this app can answer. */
export function digestAnswer(challenge, { method, uri, user, password, cnonce = randomBytes(8).toString('hex') }) {
  const text = [challenge].flat().find((c) => /^digest /i.test(c ?? ''))
  if (!text) return null
  const of = (k) => text.match(new RegExp(`[ ,]${k}="?([^",]*)"?`, 'i'))?.[1]
  const realm = of('realm') ?? ''
  const nonce = of('nonce')
  if (!nonce || !/^(md5)?$/i.test(of('algorithm') ?? '')) return null
  const a1 = md5(`${user}:${realm}:${password}`)
  const a2 = md5(`${method}:${uri}`)
  const qop = (text.match(/qop="([^"]*)"/i)?.[1] ?? '').split(',').map((q) => q.trim()).includes('auth')
  const opaque = of('opaque')
  const nc = '00000001'
  const response = qop ? md5(`${a1}:${nonce}:${nc}:${cnonce}:auth:${a2}`) : md5(`${a1}:${nonce}:${a2}`)
  return `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"${opaque ? `, opaque="${opaque}"` : ''}${qop ? `, qop=auth, nc=${nc}, cnonce="${cnonce}"` : ''}`
}

/** What a request that never got an answer means, in words. */
function unreachable(err, where) {
  const why = { ECONNREFUSED: 'nothing answers there', ENOTFOUND: 'there is no such name on the network', EAI_AGAIN: 'there is no such name on the network', EHOSTUNREACH: 'it cannot be reached', ENETUNREACH: 'it cannot be reached', ETIMEDOUT: 'it did not answer in time', ECONNRESET: 'it closed the connection' }[err.code]
  if (/^ERR_SSL/.test(err.code ?? '')) return bad(`${where} answers, but not over a secure connection.`, 502)
  return bad(`${where}: ${why ?? err.message}.`, 502)
}

/**
 * One request: { status, headers, body (text, 8 MB at most: a printer's list of files) }. body: a Buffer, or pieces of text and { file } streamed
 * in turn. Redirects are answers like any other, never followed.
 */
function request(url, { method = 'GET', headers = {}, body = null, ms = ASK_MS, signal } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const pieces = body === null ? [] : Array.isArray(body) ? body : [body]
    const size = pieces.reduce((n, p) => n + (p.file ? fs.statSync(p.file).size : Buffer.byteLength(p)), 0)
    const req = (u.protocol === 'https:' ? https : http).request(u, { agent: false, method, headers: { ...headers, ...(body === null ? {} : { 'Content-Length': size }) }, signal }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (d) => text.length < 8e6 && (text += d))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
      res.on('error', reject)
    })
    req.setTimeout(ms, () => req.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })))
    req.on('error', (err) => reject(signal?.aborted ? Object.assign(new Error('Cancelled'), { code: 'cancelled' }) : unreachable(err, u.host)))
    ;(async () => {
      for (const p of pieces) {
        if (p.file) await pipeline(fs.createReadStream(p.file), req, { end: false })
        else req.write(p)
      }
      req.end()
    })().catch((err) => req.destroy(err))
  })
}

const keyOf = (key) => (key ? { 'X-Api-Key': key } : {})
function jsonOf(r) {
  try {
    return JSON.parse(r.body)
  } catch {
    return null
  }
}
/** An answer that is no success, in words. */
function refused(p, r, doing) {
  const own = jsonOf(r)
  const said = oneLine(own?.error?.message ?? (typeof own?.error === 'string' ? own.error : null) ?? own?.message ?? '', 200)
  if (r.status === 401 || r.status === 403) return bad(`${p.name} did not take the key: check it in Settings › Printers.`, 502)
  if (r.status >= 300 && r.status < 400) return bad(`${p.name} sent the request elsewhere, which is not followed: give the address it answers at itself.`, 502)
  if (r.status === 409) return bad(`${p.name} is busy, or prints a file of that name now${said ? `: ${said}` : ''}.`, 502)
  if (r.status === 413 || r.status === 507) return bad(`${p.name} has no room for the file.`, 502)
  return bad(`${p.name} would not ${doing} (${r.status}${said ? `: ${said}` : ''}).`, 502)
}

/** A multipart form with the file streamed: { headers, body }. */
function form(fields, file, name) {
  const b = `----scan2cad${randomBytes(12).toString('hex')}`
  const head = Object.entries(fields).map(([k, v]) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('')
  return { headers: { 'Content-Type': `multipart/form-data; boundary=${b}` }, body: [`${head}--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`, { file }, `\r\n--${b}--\r\n`] }
}

/** A request to PrusaLink: with the key as a key, else as the password it also is (user "maker"), where it asks for one. */
async function prusa(p, key, pathname, opts = {}) {
  const url = new URL(p.address + pathname)
  const uri = url.pathname + url.search
  const method = opts.method ?? 'GET'
  // A question first: a file is not sent to be told the key is needed another way.
  const ask = await request(`${p.address}/api/version`, { headers: keyOf(key), signal: opts.signal })
  let auth = keyOf(key)
  if (ask.status === 401) {
    const answer = digestAnswer(ask.headers['www-authenticate'], { method, uri, user: 'maker', password: key })
    if (!answer) return ask
    auth = { Authorization: answer }
  } else if (ask.status !== 200) return ask
  else if (pathname === '/api/version') return ask
  return request(url, { ...opts, headers: { ...opts.headers, ...auth } })
}

// ---- Bambu: implicit FTPS on port 990, user bblp, the access code its password

/** An FTPS session with a printer: { send(cmd), upload(name, file), cert, close() }. pin: the certificate it must have. */
async function ftps(p, code, { pin = '', signal } = {}) {
  const [host, port] = p.address.split(':')
  const options = { host, port: Number(port) || FTPS_PORT, rejectUnauthorized: false, maxVersion: 'TLSv1.2', servername: net.isIP(host) ? '' : host }
  const socket = tls.connect(options)
  let buffer = ''
  let waiting = null
  let failed = null
  const stop = (err) => {
    failed ??= err
    waiting?.reject(failed)
    waiting = null
    socket.destroy()
  }
  const onAbort = () => stop(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
  signal?.addEventListener('abort', onAbort, { once: true })
  socket.setTimeout(SEND_MS, () => stop(unreachable({ code: 'ETIMEDOUT' }, p.address)))
  socket.on('error', (err) => stop(unreachable(err, p.address)))
  socket.on('close', () => stop(unreachable({ code: 'ECONNRESET' }, p.address)))
  // A reply is one line, or "ddd-" to "ddd ".
  const next = () => {
    const m = buffer.match(/^(?:(\d{3})-[\s\S]*?\r?\n\1|(\d{3})) ([^\r\n]*)\r?\n/)
    if (!m || !waiting) return
    buffer = buffer.slice(m[0].length)
    const w = waiting
    waiting = null
    w.resolve({ code: Number(m[1] ?? m[2]), text: m[3] })
  }
  const reply = (ms = SEND_MS) =>
    new Promise((resolve, reject) => {
      if (failed) return reject(failed)
      // No limit of its own (0): the socket's holds.
      const timer = ms ? setTimeout(() => stop(unreachable({ code: 'ETIMEDOUT' }, p.address)), ms) : null
      const settle = (f) => (v) => (clearTimeout(timer), f(v))
      waiting = { resolve: settle(resolve), reject: settle(reject) }
      next()
    })
  const send = (cmd) => {
    const r = reply()
    if (!failed) socket.write(`${cmd}\r\n`)
    return r
  }
  const close = () => {
    signal?.removeEventListener('abort', onAbort)
    failed ??= new Error('closed')
    socket.destroy()
  }
  try {
    await new Promise((resolve, reject) => {
      if (signal?.aborted) onAbort()
      if (failed) return reject(failed)
      const timer = setTimeout(() => reject(unreachable({ code: 'ETIMEDOUT' }, p.address)), ASK_MS)
      waiting = { resolve, reject: (e) => (clearTimeout(timer), reject(e)) }
      socket.once('secureConnect', () => {
        clearTimeout(timer)
        waiting = null
        resolve()
      })
    })
    const cert = socket.getPeerCertificate()?.fingerprint256 ?? ''
    // Before the access code is given to it.
    if (pin && cert !== pin) throw bad(`${p.name} answers with another certificate than before: it was reset, or another machine is at its address. Test it in Settings › Printers if you know why.`, 502)
    socket.setEncoding('utf8')
    socket.on('data', (d) => {
      buffer = (buffer + d).slice(-65536)
      next()
    })
    const hello = await reply(ASK_MS)
    if (hello.code !== 220) throw bad(`${p.name} did not answer as a Bambu printer does (${hello.code}).`, 502)
    const user = await send('USER bblp')
    const pass = user.code === 230 ? user : await send(`PASS ${code}`)
    if (pass.code !== 230) throw bad(`${p.name} did not take the access code. Check it on the printer’s screen, and that LAN Only mode and Developer mode are on.`, 502)
    for (const c of ['PBSZ 0', 'PROT P', 'TYPE I']) await send(c)
    const upload = async (name, file) => {
      const pasv = await send('PASV')
      const at = pasv.code === 227 ? pasv.text.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/) : null
      if (!at) throw bad(`${p.name} would not take a file (${pasv.code} ${pasv.text}).`, 502)
      // Its own address always, whatever number it says, and the control connection's session, which it asks for.
      const data = tls.connect({ ...options, port: Number(at[5]) * 256 + Number(at[6]), session: socket.getSession() })
      data.on('error', () => {})
      data.on('data', () => {})
      try {
        const go = await send(`STOR ${name}`)
        if (go.code !== 150 && go.code !== 125) throw bad(`${p.name} would not take the file (${go.code} ${go.text}). Is its storage in, and not full?`, 502)
        const done = reply(0)
        done.catch(() => {})
        // The control connection lies quiet while the file goes: what ends the send is the file's own connection.
        socket.setTimeout(0)
        data.setTimeout(SEND_MS, () => data.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })))
        await pipeline(fs.createReadStream(file), data)
        socket.setTimeout(SEND_MS)
        const end = await done
        if (end.code !== 226 && end.code !== 250) throw bad(`${p.name} did not keep the file (${end.code} ${end.text}).`, 502)
      } catch (err) {
        throw err.code && !err.status && err.code !== 'cancelled' ? unreachable(err, p.address) : err
      } finally {
        data.destroy()
      }
    }
    return { send, upload, cert, close }
  } catch (err) {
    close()
    throw err
  }
}

// ---- The two things asked of a printer

/** Whether a printer is there and takes the key: { says } (what it calls itself), and a Bambu's cert to keep. Throws why not. */
export async function testPrinter(p, key, { signal } = {}) {
  if (p.kind === 'bambu') {
    if (!key) throw bad('Give the printer’s access code: on its screen under Settings › LAN Only.')
    const s = await ftps(p, key, { signal })
    try {
      return { says: 'Bambu Lab', cert: s.cert }
    } finally {
      s.close()
    }
  }
  if (p.kind === 'octoprint') {
    if (!key) throw bad('Give OctoPrint’s API key: in OctoPrint under Settings › Application Keys or API.')
    const r = await request(`${p.address}/api/version`, { headers: keyOf(key), signal })
    if (r.status !== 200) throw refused(p, r, 'answer')
    const j = jsonOf(r)
    if (!j?.server && !j?.text) throw bad(`${p.address} answers, but not as OctoPrint.`, 502)
    return { says: j.text ?? `OctoPrint ${j.server}` }
  }
  if (p.kind === 'moonraker') {
    const r = await request(`${p.address}/server/info`, { headers: keyOf(key), signal })
    if (r.status !== 200) throw refused(p, r, 'answer')
    const j = jsonOf(r)?.result
    if (!j || !('klippy_state' in j)) throw bad(`${p.address} answers, but not as Moonraker. Its port is often 7125.`, 502)
    return { says: `Moonraker ${j.moonraker_version ?? ''}`.trim(), state: String(j.klippy_state) }
  }
  const r = await prusa(p, key ?? '', '/api/version', { signal })
  if (r.status !== 200) throw refused(p, r, 'answer')
  const j = jsonOf(r)
  if (!j?.text && !j?.api) throw bad(`${p.address} answers, but not as PrusaLink.`, 502)
  return { says: [j.text, j.printer].filter((x) => typeof x === 'string' && x).join(', ') || 'PrusaLink' }
}

/** A name for the file on the printer: letters a printer's own storage takes, and no path; with its number from the second. */
export function printName(base, kind, n = 1) {
  const b = String(base).normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+|[._]+$/g, '').slice(0, 60) || 'part'
  return `${b}${n > 1 ? `-${n}` : ''}${kind === 'bambu' ? '.gcode.3mf' : '.gcode'}`
}

/** Names tried for one file before the printer's own answer to the last is taken. */
const NAMES = 50
/**
 * A name the printer has no file of: a printer writes over a file of the same name without asking, and it may be another's.
 * taken(name): whether it has one, true or false, or null where it does not say — that name is taken as free, as a slicer's is.
 */
export async function freeName(base, kind, taken) {
  for (let n = 1; n <= NAMES; n++) {
    const name = printName(base, kind, n)
    if ((await taken(name)) !== true) return name
  }
  throw bad(`The printer has ${NAMES} files named ${printName(base, kind)} and the like: remove some there.`, 409)
}
/** The names of the files a Moonraker printer has, in lower case; null where it does not list them. */
async function moonrakerFiles(p, key, signal) {
  const r = await request(`${p.address}/server/files/list?root=gcodes`, { headers: keyOf(key), signal })
  const j = r.status === 200 ? jsonOf(r) : null
  const list = j?.result ?? j
  return Array.isArray(list) ? new Set(list.map((f) => String(f?.path ?? '').toLowerCase())) : null
}
/** Whether a printer has a file, by the answer to a question about it. */
const has = (r) => (r.status === 200 ? true : r.status === 404 ? false : null)

/** A sliced job sent: { name, started, cert? }. start: start the print too, where the printer is one that can be. */
export async function sendToPrinter(p, key, { file, base, start = false, signal }) {
  const begin = Boolean(start) && KINDS[p.kind].start
  if (p.kind === 'bambu') {
    const s = await ftps(p, key ?? '', { pin: p.cert, signal })
    try {
      // FTP's SIZE: 213 with the size, 550 where there is none.
      const name = await freeName(base, p.kind, async (x) => ({ 213: true, 550: false })[(await s.send(`SIZE ${x}`)).code] ?? null)
      await s.upload(name, file)
      return { name, started: false, cert: s.cert }
    } finally {
      s.close()
    }
  }
  if (p.kind === 'octoprint') {
    const name = await freeName(base, p.kind, async (x) => has(await request(`${p.address}/api/files/local/${encodeURIComponent(x)}`, { headers: keyOf(key), signal })))
    const f = form({ select: 'false', print: String(begin) }, file, name)
    const r = await request(`${p.address}/api/files/local`, { method: 'POST', ...f, headers: { ...f.headers, ...keyOf(key) }, ms: SEND_MS, signal })
    if (r.status !== 200 && r.status !== 201) throw refused(p, r, 'take the file')
    return { name, started: begin && jsonOf(r)?.effectivePrint !== false }
  }
  if (p.kind === 'moonraker') {
    // Its list of files: its metadata is missing too for a file not read yet.
    const names = await moonrakerFiles(p, key, signal)
    const name = await freeName(base, p.kind, async (x) => names?.has(x.toLowerCase()) ?? null)
    const f = form({ root: 'gcodes', print: String(begin) }, file, name)
    const r = await request(`${p.address}/server/files/upload`, { method: 'POST', ...f, headers: { ...f.headers, ...keyOf(key) }, ms: SEND_MS, signal })
    if (r.status !== 200 && r.status !== 201) throw refused(p, r, 'take the file')
    const j = jsonOf(r)
    const said = j?.result ?? j
    return { name, started: begin && said?.print_started !== false && said?.print_queued !== true }
  }
  const listed = await prusa(p, key ?? '', '/api/v1/storage', { signal })
  if (listed.status === 401 || listed.status === 403) throw refused(p, listed, 'take the file')
  const stores = jsonOf(listed)?.storage_list ?? []
  const store = stores.find((s) => s?.available && !s.read_only) ?? { path: '/usb' }
  const at = `/${String(store.path).replace(/^\/+|\/+$/g, '')}`
  const name = await freeName(base, p.kind, async (x) => has(await prusa(p, key ?? '', `/api/v1/files${at}/${encodeURIComponent(x)}`, { signal })))
  const r = await prusa(p, key ?? '', `/api/v1/files${at}/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Print-After-Upload': begin ? '?1' : '?0', Overwrite: '?0' }, body: [{ file }], ms: SEND_MS, signal })
  if (r.status !== 200 && r.status !== 201 && r.status !== 204) throw refused(p, r, 'take the file')
  return { name, started: begin }
}

/** A part's sliced job in its folder: where it is kept. */
export const printDir = (jobDir) => path.join(jobDir, 'print')
