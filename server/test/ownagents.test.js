// SPDX-License-Identifier: AGPL-3.0-only
// The person's own AI apps connected at a click (ownagents.js, ROADMAP D10):
// found on this computer, the app's server put in each by its own command,
// an old entry mended, somebody else's left alone, taken out again with the
// settings as they were, and opened for a job. Against stand-ins
// (fakeagents.js), never the agents of this computer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mcpSetup } from '../src/external.js'
import { MAY_OPEN, OwnAgents, clientOf, entryState, findProgram, parseClaudeEntry, places, probeServer, requestFor, shimTarget } from '../src/ownagents.js'
import { terminalOf } from '../src/terminal.js'
import { fakeAgents } from './fakeagents.js'

const OURS = { command: path.resolve('/opt/Scan2CAD Local/scan2cad-mcp.cmd'), args: [] }

function made(opts = {}, fakes) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-own-'))
  const fake = fakeAgents(root, fakes)
  const log = []
  const agents = new OwnAgents({ dir: path.join(root, 'config'), setup: () => OURS, env: { ...fake.env, SCANLOCAL_API_TOKEN: 'secret-of-the-app' }, home: fake.home, probe: async () => 20, terminal: null, log: (m) => log.push(m), ...opts })
  return { root, fake, agents, log, row: async (id) => (await agents.list()).find((r) => r.id === id) }
}

test('found or not, each asked of its own program, and nothing changed by asking', async () => {
  const { fake, agents, row } = made({}, { agents: ['claude'] })
  const before = fs.readFileSync(fake.files.claude, 'utf8')
  const rows = await agents.list()
  assert.deepEqual(rows.map((r) => [r.id, r.found, r.entry]), [['claude-code', true, 'no'], ['claude-desktop', false, 'no'], ['codex', false, 'no']])
  assert.equal(rows[0].signedIn, true)
  assert.match(rows[2].download, /^https:\/\//)
  assert.equal(fs.readFileSync(fake.files.claude, 'utf8'), before)
  // The words are the reading ones, in a folder of the app's own, with none of the app's own tokens.
  assert.deepEqual(fake.calls().map((c) => c.argv.join(' ')), ['mcp get scan2cad', '--version', 'auth status'])
  for (const c of fake.calls()) assert.deepEqual([path.basename(c.cwd), c.token], ['agents', null])
  // Signed out; and an older one, not asked in words it might take for a prompt.
  fake.how({ signedOut: true })
  assert.equal((await row('claude-code')).signedIn, false)
  fake.how({ signedOut: true, version: '2.0.14' })
  const n = fake.calls().length
  assert.equal((await row('claude-code')).signedIn, null)
  assert.ok(!fake.calls().slice(n).some((c) => c.argv[0] === 'auth'))
})

for (const [id, name] of [['claude-code', 'claude'], ['codex', 'codex']]) {
  test(`${name}: connected by its own command, a copy of its settings kept, checked, and taken out with the settings as they were`, async () => {
    const { fake, agents, log } = made()
    const file = fake.files[name]
    const before = fs.readFileSync(file, 'utf8')
    const r = await agents.connect(id)
    assert.deepEqual([r.entry, r.ready, r.tools], ['yes', true, 20])
    const add = fake.calls().find((c) => c.argv[1] === 'add').argv
    assert.deepEqual(add, [...(name === 'claude' ? ['mcp', 'add', '--scope', 'user', 'scan2cad', '--'] : ['mcp', 'add', 'scan2cad', '--']), OURS.command])
    assert.equal(fs.readFileSync(r.copy, 'utf8'), before)
    assert.equal(path.dirname(r.copy), path.dirname(file))
    // Pressed again: nothing to add.
    await agents.connect(id)
    assert.equal(fake.calls().filter((c) => c.argv[1] === 'add').length, 1)
    const off = await agents.disconnect(id)
    assert.deepEqual([off.entry, off.copy], ['no', null])
    assert.equal(fs.readFileSync(file, 'utf8'), before)
    assert.deepEqual(log, [`Connected ${r.name}`, `Disconnected ${r.name}`])
  })
}

test('an entry to an old install is mended; a mend refused leaves it; another program of that name is left alone', async () => {
  const { fake, agents, row } = made()
  const has = (command, args = []) => fs.writeFileSync(fake.files.claude, JSON.stringify({ mcpServers: { scan2cad: { command, args } } }))
  const entry = () => JSON.parse(fs.readFileSync(fake.files.claude, 'utf8')).mcpServers.scan2cad
  has('node', [path.resolve('/old/server/bin/scan2cad-mcp.mjs')])
  assert.equal((await row('claude-code')).entry, 'old')
  assert.equal((await agents.connect('claude-code')).entry, 'yes')
  assert.equal(entry().command, OURS.command)

  has('node', [path.resolve('/old place/scan2cad-mcp.mjs')])
  fake.how({ refuseAdd: true })
  await assert.rejects(agents.connect('claude-code'), /Your organization does not allow this server/)
  fake.how({})

  has('npx', ['-y', 'another-scan2cad'])
  const before = fs.readFileSync(fake.files.claude, 'utf8')
  assert.equal((await row('claude-code')).entry, 'other')
  await assert.rejects(agents.connect('claude-code'), { code: 'other' })
  await assert.rejects(agents.disconnect('claude-code'), { code: 'other' })
  assert.equal(fs.readFileSync(fake.files.claude, 'utf8'), before)
  await assert.rejects(agents.connect('claude-desktop'), { status: 404 })
})

test('a mend refused half way puts the old entry back', async () => {
  const seen = []
  const old = 'C:\\old place\\scan2cad-mcp.cmd'
  let at = old
  const run = async ({ args: all }) => {
    const args = all.slice(all.indexOf('mcp'))
    seen.push(args.slice(0, 2).join(' '))
    if (args[1] === 'get') return at ? { code: 0, out: `scan2cad:\n  Command: ${at}\n  Args: \n`, err: '' } : { code: 1, out: '', err: 'No MCP server found with name: scan2cad' }
    if (args[1] === 'remove') return (at = null), { code: 0, out: '', err: '' }
    if (args.at(-1) === OURS.command) return { code: 1, out: '', err: 'the disk is full' }
    return (at = args.at(-1)), { code: 0, out: '', err: '' }
  }
  const { agents } = made({ run })
  await assert.rejects(agents.connect('claude-code'), /the disk is full/)
  assert.equal(at, old)
  assert.deepEqual(seen, ['mcp get', 'mcp remove', 'mcp add', 'mcp add'])
})

test('what is not ready is said: signed out, the engine\'s note not agreed to, the app\'s server not starting', async () => {
  const { fake, agents } = made({ consent: () => false })
  assert.deepEqual((({ ready, needs }) => [ready, needs])(await agents.connect('codex')), [false, 'consent'])
  fake.how({ signedOut: true })
  assert.deepEqual((({ ready, needs }) => [ready, needs])(await agents.check('codex')), [false, 'sign-in'])
  agents.probe = async () => { throw new Error('gone') }
  assert.deepEqual((({ ready, needs, why }) => [ready, needs, why])(await agents.check('codex')), [false, 'server', 'gone'])
})

test('the app\'s own MCP server, started as an agent starts it, offers its tools', async () => {
  const { fake } = made()
  assert.ok((await probeServer({ ...mcpSetup(), command: process.execPath }, { env: fake.env })) > 10)
  await assert.rejects(probeServer({ command: process.execPath, args: ['-e', 'console.error("no such app"); process.exit(1)'] }, { env: fake.env }), /no such app/)
})

test('opened for a job in a terminal window: Codex with the request, its commands held to reading; Claude Code only once it may be', async () => {
  const opened = []
  const terminal = { file: 'term', words: (dir, program, args) => [program, ...args] }
  const { fake, agents, row } = made({ terminal, window: async (file, words, { env }) => opened.push({ file, words, env }) })
  await assert.rejects(agents.open('codex', 'job-1'), { code: 'not-connected' })
  await agents.connect('codex')
  await agents.connect('claude-code')
  assert.equal((await row('codex')).opens, true)
  assert.deepEqual(await agents.open('codex', 'job-1'), { ok: true })
  const { words, env } = opened[0]
  assert.equal(words.at(-1), requestFor('job-1'))
  assert.deepEqual(words.slice(-5, -2), ['--sandbox', 'read-only', '--cd'])
  assert.equal(env.SCANLOCAL_API_TOKEN, undefined)
  await assert.rejects(agents.open('codex', 'a"; calc'), { status: 404 })

  // Waits for Anthropic's answer: not opened, whatever is asked.
  assert.equal(MAY_OPEN['claude-code'], false)
  assert.equal((await row('claude-code')).opens, false)
  await assert.rejects(agents.open('claude-code', 'job-1'), { code: 'not-opened' })
  assert.equal(opened.length, 1)
  agents.mayOpen = { 'claude-code': true }
  await agents.open('claude-code', 'job-1')
  const w = opened[1].words
  assert.ok(w.includes('--strict-mcp-config') && w.includes('--tools='))
  assert.deepEqual(JSON.parse(fs.readFileSync(w[w.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.scan2cad.command, OURS.command)
  assert.ok(!w.some((x) => x === '-p' || x === '--print' || /dangerously/.test(x)))
  assert.ok(!fake.calls().some((c) => !['mcp', '--version', 'auth', 'login'].includes(c.argv[0])), 'no session of an agent was started')
})

test('a computer\'s terminals: Windows Terminal given no word it would lose, a Linux desktop\'s, none on a Mac', () => {
  const env = { LocalAppData: 'C:\\Users\\a b\\AppData\\Local' }
  const wt = terminalOf({ env, platform: 'win32', there: (f) => f.endsWith('\\wt.exe') })
  assert.deepEqual(wt.words('C:\\x y', 'codex.exe', ['say this']).slice(-3), ['--', 'codex.exe', 'say this'])
  for (const bad of ['', 'a;b', 'a"b', 'a\nb']) assert.equal(wt.words('C:\\x', 'codex.exe', [bad]), null)
  assert.equal(terminalOf({ env, platform: 'win32', there: () => false }), null)
  const lx = terminalOf({ env: { PATH: '/usr/bin' }, platform: 'linux', there: (f) => f === '/usr/bin/konsole' })
  assert.deepEqual([lx.file, lx.words('/w', 'codex', ['x'])], ['/usr/bin/konsole', ['--workdir', '/w', '-e', 'codex', 'x']])
  assert.equal(terminalOf({ env: {}, platform: 'darwin', there: () => true }), null)
})

test('the programs: npm\'s .cmd read for what it starts, Claude Desktop\'s own claude.exe passed by', () => {
  const env = { Path: 'C:\\Users\\a\\AppData\\Local\\AnthropicClaude;C:\\Users\\a\\AppData\\Local\\Microsoft\\WindowsApps;C:\\npm' }
  const files = new Set(['C:\\Users\\a\\AppData\\Local\\AnthropicClaude\\claude.exe', 'C:\\Users\\a\\AppData\\Local\\Microsoft\\WindowsApps\\claude.exe', 'C:\\npm\\claude.cmd', 'C:\\npm\\node_modules\\c\\cli.js'])
  const at = { env, home: 'C:\\Users\\a', platform: 'win32', exists: (f) => files.has(f), read: () => '"%_prog%"  "%dp0%\\node_modules\\c\\cli.js" %*' }
  assert.deepEqual(findProgram('claude', at), { file: 'node', args: ['C:\\npm\\node_modules\\c\\cli.js'] })
  assert.deepEqual(findProgram('claude', { ...at, read: () => 'python thing.py %*' }), { file: 'C:\\npm\\claude.cmd', args: [], only: 'shell' })
  assert.equal(findProgram('codex', at), null)
  assert.deepEqual(shimTarget('C:\\npm\\x.cmd', { read: () => '"%~dp0\\node_modules\\x\\x.exe" %*', exists: () => true }), { file: 'C:\\npm\\node_modules\\x\\x.exe', args: [] })
  assert.equal(places({ env: { CLAUDE_CONFIG_DIR: '/c', CODEX_HOME: '/d' }, home: '/h', platform: 'linux' }).config.codex, '/d/config.toml')
})

test('an entry read and told apart, and a caller\'s name made fit to show', () => {
  const setup = { command: 'node', args: ['C:\\a b\\bin\\scan2cad-mcp.mjs'] }
  const entry = parseClaudeEntry('scan2cad:\n  Scope: User config\n  Command: node\n  Args: C:/A b/bin/scan2cad-mcp.mjs\n')
  assert.equal(entryState(entry, setup, 'win32'), 'yes')
  assert.equal(entryState(entry, { command: 'D:\\x\\scan2cad-mcp.cmd' }, 'win32'), 'old')
  assert.equal(entryState({ command: 'npx', args: 'scan2cad-mcp-of-mine' }, setup, 'win32'), 'other')
  assert.deepEqual(['claude-code', 'codex-mcp-client', 'claude-ai', 'zed<script>', ''].map((n) => clientOf(n)?.name ?? null), ['Claude Code', 'Codex', 'Claude Desktop', 'zedscript', null])
})

test('Claude Desktop\'s extension: found by the server its own file starts', async () => {
  const { fake, row } = made()
  const dir = path.join(places({ env: fake.env, home: fake.home, platform: process.platform }).extensions[0], 'local.mcpb.scan2cad-local.scan2cad-local', 'server')
  fs.mkdirSync(dir, { recursive: true })
  const { proxySource } = await import('../src/mcpb.js')
  fs.writeFileSync(path.join(dir, 'index.cjs'), proxySource(OURS))
  assert.deepEqual((({ found, entry }) => [found, entry])(await row('claude-desktop')), [true, 'yes'])
  fs.writeFileSync(path.join(dir, 'index.cjs'), proxySource({ command: '/elsewhere/scan2cad-mcp' }))
  assert.equal((await row('claude-desktop')).entry, 'old')
})
