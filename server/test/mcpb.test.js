// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scan2CAD Local as a Claude Desktop extension (mcpb.js): the bundle's zip and
// manifest, and its entry carrying stdio to and from the server it starts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawn } from 'node:child_process'
import { makeBundle, bundleManifest, proxySource } from '../src/mcpb.js'

/** A zip's files by name, read from its local headers. */
function unzip(buf) {
  const out = {}
  let at = 0
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8)
    const size = buf.readUInt32LE(at + 18)
    const nameLen = buf.readUInt16LE(at + 26)
    const extra = buf.readUInt16LE(at + 28)
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen)
    const data = buf.subarray(at + 30 + nameLen + extra, at + 30 + nameLen + extra + size)
    out[name] = method === 8 ? zlib.inflateRawSync(data) : data
    at += 30 + nameLen + extra + size
  }
  return out
}

/** The proxy run with the input given; its output and exit code. */
function runProxy(dir, input) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(dir, 'server', 'index.cjs')], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('close', (code) => resolve({ out, err, code }))
    child.stdin.end(input)
  })
}

test('the bundle: a zip with the manifest at its root and the entry it names', () => {
  const files = unzip(makeBundle({ command: 'C:\\Program Files\\Scan2CAD Local\\scan2cad-mcp.cmd', args: [], version: '0.10.0' }))
  assert.deepEqual(Object.keys(files).sort(), ['manifest.json', 'server/index.cjs'])
  const m = JSON.parse(files['manifest.json'])
  for (const k of ['manifest_version', 'name', 'version', 'description', 'author', 'server']) assert.ok(m[k], `${k} given`)
  assert.equal(m.author.name, 'Scan2CAD Local')
  assert.equal(m.server.type, 'node')
  assert.equal(m.server.entry_point, 'server/index.cjs')
  assert.deepEqual(m.server.mcp_config, { command: 'node', args: ['${__dirname}/server/index.cjs'] })
  assert.match(String(files['server/index.cjs']), /const COMMAND = "C:\\\\Program Files\\\\Scan2CAD Local\\\\scan2cad-mcp\.cmd"/)
  assert.equal(bundleManifest({ version: 'dev' }).version, '0.0.0')
  assert.throws(() => makeBundle({ command: '' }), /No MCP server/)
})

// Claude Desktop's nodeHost.js, in short: the real handles carry nothing;
// stdin's methods and the writes are replaced by ones over a message port.
const HOST = `
const { Readable } = require('node:stream')
const input = new Readable({ read() {} })
for (const k of ['read', 'push', 'pause', 'resume', 'pipe', 'unpipe', 'on', 'once', 'removeListener', 'setEncoding', 'destroy']) process.stdin[k] = input[k].bind(input)
const take = (type) => (chunk, enc, cb) => {
  if (chunk.length) process.send({ type, content: String(chunk) })
  const done = typeof enc === 'function' ? enc : cb
  if (done) process.nextTick(done)
  return true
}
process.stdout.write = take('stdout')
process.stderr.write = take('stderr')
process.on('message', (m) => input.push(m + String.fromCharCode(10)))
import(require('node:url').pathToFileURL(process.argv[2]).href)
`

test('the entry works where stdio is only JavaScript streams, as in Claude Desktop', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpb-'))
  try {
    fs.mkdirSync(path.join(dir, 'server'))
    const entry = path.join(dir, 'server', 'index.cjs')
    const answer = "process.stdin.on('data', (d) => { process.stderr.write('heard'); process.stdout.write('answer to ' + d) })"
    fs.writeFileSync(entry, proxySource({ command: process.execPath, args: ['-e', answer] }))
    fs.writeFileSync(path.join(dir, 'host.cjs'), HOST)
    const got = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(dir, 'host.cjs'), entry], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
      const out = { stdout: '', stderr: '' }
      const timer = setTimeout(() => child.kill(), 10000)
      child.on('message', (m) => {
        out[m.type] += m.content
        if (out.stdout.endsWith('\n') && out.stderr) child.kill()
      })
      child.on('exit', () => {
        clearTimeout(timer)
        resolve(out)
      })
      child.send('{"id":0,"method":"initialize"}')
    })
    assert.deepEqual(got, { stdout: 'answer to {"id":0,"method":"initialize"}\n', stderr: 'heard' })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('the entry carries stdin and stdout through, and the exit code back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpb-'))
  try {
    fs.mkdirSync(path.join(dir, 'server'))
    const echo = "process.stdin.pipe(process.stdout); process.stdin.on('end', () => process.exit(3))"
    fs.writeFileSync(path.join(dir, 'server', 'index.cjs'), proxySource({ command: process.execPath, args: ['-e', echo] }))
    const r = await runProxy(dir, '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n')
    assert.equal(r.out, '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n')
    assert.equal(r.code, 3)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a .cmd launcher in a folder with spaces, as in Program Files, runs through the shell', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpb cmd '))
  try {
    fs.mkdirSync(path.join(dir, 'server'))
    const js = path.join(dir, 'echo it.cjs')
    fs.writeFileSync(js, "process.stdin.pipe(process.stdout); process.stdin.on('end', () => process.exit(0))")
    const cmd = path.join(dir, 'scan2cad mcp.cmd')
    fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`)
    fs.writeFileSync(path.join(dir, 'server', 'index.cjs'), proxySource({ command: cmd }))
    const r = await runProxy(dir, 'hello\n')
    assert.equal(r.out.trim(), 'hello')
    assert.equal(r.code, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a launcher that is not there is said, and the entry stops', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpb-'))
  try {
    fs.mkdirSync(path.join(dir, 'server'))
    fs.writeFileSync(path.join(dir, 'server', 'index.cjs'), proxySource({ command: path.join(dir, 'gone', 'scan2cad-mcp') }))
    const r = await runProxy(dir, '')
    assert.equal(r.code, 1)
    assert.match(r.err, /Scan2CAD Local could not be started .*Make the extension again/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
