// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scan2CAD Local as a Claude Desktop extension (mcpb.js): the bundle's zip and
// manifest, and its entry passing stdio straight through to the server it starts.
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
    child.on('exit', (code) => resolve({ out, err, code }))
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

test('the entry passes stdin and stdout straight through, and the exit code back', async () => {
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
