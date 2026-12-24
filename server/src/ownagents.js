// SPDX-License-Identifier: AGPL-3.0-only
// The AI apps the person already has, to model with on their own plan in
// place of an API key (ROADMAP D10): Claude Code, Claude Desktop and Codex.
// Looked for on this computer, and the app's MCP server (external.js
// mcpSetup) put in each by its own command, at the person's click and no
// other time:
//
//   claude mcp add --scope user scan2cad -- <this install's server>
//   codex mcp add scan2cad -- <this install's server>
//
// Claude Desktop has no such command: it opens an extension made for this
// install (mcpb.js), and the person says yes there.
//
// The agents' files are never written here. Before their command changes one,
// a copy is kept beside it (<file>.before-scan2cad), readable by this user
// only. Every command is a program and a list of words, never a line for a
// shell; npm's .cmd files, which only a shell can run, are read for the
// program they start. Asked of an agent: its version, its entry of ours, and
// whether it is signed in — by the command's exit code alone, what it prints
// dropped. No session is started, and no login read or kept.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { writeFileAtomic } from './atomic.js'
import { openWindow, terminalOf } from './terminal.js'

/** The server's name in each agent. */
export const NAME = 'scan2cad'

/** The agents, in the order shown. download: where one not found is had. */
export const AGENTS = {
  'claude-code': { name: 'Claude Code', maker: 'Anthropic', program: 'claude', download: 'https://code.claude.com/docs/en/setup' },
  'claude-desktop': { name: 'Claude Desktop', maker: 'Anthropic', program: null, download: 'https://claude.com/download' },
  codex: { name: 'Codex', maker: 'OpenAI', program: 'codex', download: 'https://learn.chatgpt.com/docs/codex/cli' },
}

/**
 * Which agents the app may open for a job in a terminal window (open below). Claude Code's waits for Anthropic's
 * answer (FEATURES.md, "To ask, before D10 is released"): its pages do not say whether an app may start the person's
 * own Claude Code. Until then its row gives the words to paste. Not a setting: nobody switches it on but a release.
 */
export const MAY_OPEN = { 'claude-code': false, codex: true }

/** What an agent opened for a job is given of the app's: the job taken up, its long calls waited for, and the scan's four tools. */
export const JOB_TOOLS = ['scan2cad_join', 'scan2cad_wait', 'scan2cad_result', 'banana', 'banana_batch', 'banana_tools', 'finish']

/** What the person would ask their agent for a job. Its id alone, no name of theirs: these are words on a command line. */
export const requestFor = (job) => `Take up the job ${job} waiting in Scan2CAD Local: call scan2cad_join with it, read the brief whole and follow it, then call finish once.`

/** Whether a file is there, a name Windows gives an app (wt.exe) too: that one exists only unfollowed. */
const there = (file) => {
  try {
    fs.lstatSync(file)
    return true
  } catch {
    return false
  }
}

/** `claude auth status` is asked of a version known to have it: an older one could take the words for a prompt. */
const AUTH_SINCE = [2, 1, 268]

const refuse = (message, code = 'agent') => Object.assign(new Error(message), { status: 409, code })

/** The environment an agent is run in: the person's, less what is this app's own (its tokens among it). */
export function agentEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^(SCANLOCAL_|SCAN2CAD_|BANANA_SCAN_|ELECTRON_|CLAUDECODE$|CLAUDE_CODE_ENTRYPOINT$)/i.test(k)))
}

/** An environment variable, whatever the case Windows has its name in. */
const from = (env, name) => env[name] ?? env[Object.keys(env).find((k) => k.toUpperCase() === name)]

/**
 * A program and its words, run without a shell: { code, out, err }, code null when it did not end in time or could not
 * be started. hush: what it prints is not taken in at all.
 */
export function runTool({ file, args }, { env, cwd, timeoutMs = 45000, hush = false } = {}) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(file, args, { env, cwd, windowsHide: true, stdio: ['ignore', hush ? 'ignore' : 'pipe', hush ? 'ignore' : 'pipe'] })
    } catch (err) {
      return resolve({ code: null, out: '', err: err.message })
    }
    const got = { out: '', err: '' }
    const take = (k) => (d) => (got[k] = (got[k] + d).slice(-20000))
    child.stdout?.setEncoding('utf8').on('data', take('out'))
    child.stderr?.setEncoding('utf8').on('data', take('err'))
    const timer = setTimeout(() => {
      got.err = `it did not answer in ${Math.round(timeoutMs / 1000)} s`
      child.kill()
      resolve({ code: null, ...got })
    }, timeoutMs)
    child.on('error', (err) => (clearTimeout(timer), resolve({ code: null, out: '', err: err.message })))
    child.on('close', (code) => (clearTimeout(timer), resolve({ code, ...got })))
  })
}

/**
 * What an npm .cmd file starts, as a program and its first words, or null: the .exe it names, or the .js with the Node
 * beside it, else the one on the PATH. Node runs no .cmd without a shell, and a shell would read the words again.
 */
export function shimTarget(file, { read = (f) => fs.readFileSync(f, 'utf8'), exists = fs.existsSync, node = 'node' } = {}) {
  let text
  try {
    text = read(file)
  } catch {
    return null
  }
  const dir = path.win32.dirname(file)
  for (const m of text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|[cm]?js))"/gi)) {
    const target = path.win32.join(dir, m[1])
    if (/(^|\\)node\.exe$/i.test(target) || !exists(target)) continue
    if (/\.exe$/i.test(target)) return { file: target, args: [] }
    const beside = path.win32.join(dir, 'node.exe')
    return { file: exists(beside) ? beside : node, args: [target] }
  }
  return null
}

/** Where the agents and their files are, for an environment. */
export function places({ env, home, platform }) {
  const win = platform === 'win32'
  const p = win ? path.win32 : path.posix
  const roaming = from(env, 'APPDATA') || p.join(home, 'AppData', 'Roaming')
  const localData = from(env, 'LOCALAPPDATA') || p.join(home, 'AppData', 'Local')
  const onPath = String(from(env, 'PATH') ?? '').split(win ? ';' : ':').map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter((d) => p.isAbsolute(d))
  // Where their installers put them, for a program started before the PATH was changed.
  const usual = win ? [p.join(home, '.local', 'bin'), p.join(roaming, 'npm')] : [p.join(home, '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin', p.join(home, '.npm-global', 'bin')]
  const packaged = p.join(localData, 'Packages', 'Claude_pzs8sxrjxfjjc')
  const store = win
    ? [p.join(roaming, 'Claude'), p.join(packaged, 'LocalCache', 'Roaming', 'Claude')]
    : platform === 'darwin'
      ? [p.join(home, 'Library', 'Application Support', 'Claude')]
      : [p.join(from(env, 'XDG_CONFIG_HOME') || p.join(home, '.config'), 'Claude')]
  return {
    p,
    folders: [...new Set([...onPath, ...usual])],
    // Claude Desktop itself: its program or its package.
    desktop: win ? [p.join(localData, 'AnthropicClaude', 'claude.exe'), packaged] : platform === 'darwin' ? ['/Applications/Claude.app', p.join(home, 'Applications', 'Claude.app')] : ['/usr/bin/claude-desktop', '/usr/local/bin/claude-desktop'],
    extensions: store.map((d) => p.join(d, 'Claude Extensions')),
    config: {
      'claude-code': from(env, 'CLAUDE_CONFIG_DIR') ? p.join(from(env, 'CLAUDE_CONFIG_DIR'), '.claude.json') : p.join(home, '.claude.json'),
      codex: p.join(from(env, 'CODEX_HOME') || p.join(home, '.codex'), 'config.toml'),
    },
  }
}

/** An agent's command-line program as { file, args }, { file, only: 'shell' } where only a shell could run it, or null. */
export function findProgram(name, { env, home, platform, exists = fs.existsSync, read } = {}) {
  const at = places({ env, home, platform })
  if (platform !== 'win32') {
    const file = at.folders.map((d) => at.p.join(d, name)).find(exists)
    return file ? { file, args: [] } : null
  }
  // Claude Desktop's own claude.exe, and the name Windows gives it, are the window, not the command line.
  const folders = at.folders.filter((d) => !(name === 'claude' && /\\(AnthropicClaude|WindowsApps)(\\|$)/i.test(d)))
  let shell = null
  for (const d of folders) {
    const exe = at.p.join(d, `${name}.exe`)
    if (exists(exe)) return { file: exe, args: [] }
    const cmd = at.p.join(d, `${name}.cmd`)
    if (!exists(cmd)) continue
    const node = folders.map((x) => at.p.join(x, 'node.exe')).find(exists)
    const target = shimTarget(cmd, { exists, ...(read ? { read } : {}), ...(node ? { node } : {}) })
    if (target) return target
    shell ??= { file: cmd, args: [], only: 'shell' }
  }
  return shell
}

/** `claude mcp get`'s text: { command, args (one string), scope }. */
export function parseClaudeEntry(text) {
  const line = (name) => text.match(new RegExp(`^\\s*${name}:[ \\t]*(.*)$`, 'm'))?.[1].trim() ?? ''
  const command = line('Command')
  return command ? { command, args: line('Args'), scope: line('Scope') } : null
}

/** `codex mcp get --json`'s answer in the same shape. */
export function parseCodexEntry(text) {
  try {
    const v = JSON.parse(text.slice(text.indexOf('{')))
    const at = v.transport ?? v
    return typeof at.command === 'string' ? { command: at.command, args: (at.args ?? []).join(' '), scope: '' } : { command: String(at.url ?? '?'), args: '', scope: '' }
  } catch {
    return null
  }
}

/** Whose an entry is: 'yes', this install's server; 'old', this app's from another place; 'other', another program's. */
export function entryState(entry, { command, args = [] }, platform = process.platform) {
  const plain = (s) => (platform === 'win32' ? String(s).replaceAll('/', '\\').toLowerCase() : String(s)).replaceAll('"', '').trim()
  if (plain(entry.command) === plain(command) && plain(entry.args) === plain(args.join(' '))) return 'yes'
  return /(^|[\\/])scan2cad-mcp(\.cmd|\.mjs)?["']?$/i.test(entry.args || entry.command) ? 'old' : 'other'
}

/** The server's own name for a client's (MCP clientInfo.name): one of AGENTS, or null with the name cut to something fit to show. */
export function clientOf(name) {
  const n = String(name ?? '').replace(/[^\p{L}\p{N} ._/()-]/gu, '').trim().slice(0, 60)
  if (!n) return null
  const id = /claude[-_ ]?code/i.test(n) ? 'claude-code' : /codex/i.test(n) ? 'codex' : /claude/i.test(n) ? 'claude-desktop' : null
  return { id, name: id ? AGENTS[id].name : n }
}

/** What went wrong in one line, of a command's output. */
const lastLine = (r) => (r.err || r.out).trim().split(/\r?\n/).filter(Boolean).at(-1)?.slice(0, 300) || (r.code === null ? 'it did not answer' : `it ended with ${r.code}`)

/**
 * The app's MCP server started as an agent would start it, and asked for its tools: how many it offers. Rejects with
 * why not. The server starts no app and no engine for this.
 */
export async function probeServer({ command, args = [] }, { env, cwd, timeoutMs = 30000 } = {}) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const transport = new StdioClientTransport({ command, args, env, cwd, stderr: 'pipe' })
  let said = ''
  transport.stderr?.on('data', (d) => (said = (said + d).slice(-2000)))
  const client = new Client({ name: 'scan2cad-check', version: '1.0.0' })
  try {
    await client.connect(transport, { timeout: timeoutMs })
    const { tools } = await client.listTools(undefined, { timeout: timeoutMs })
    if (!tools.some((x) => x.name === 'scan2cad_join') || !tools.some((x) => x.name === 'finish')) throw new Error('its tools are not Scan2CAD Local’s')
    return tools.length
  } catch (err) {
    throw new Error(said.trim().split(/\r?\n/).at(-1)?.slice(0, 300) || err.message, { cause: err })
  } finally {
    await client.close().catch(() => {})
  }
}

export class OwnAgents {
  #turn = Promise.resolve()

  /**
   * setup(): this install's server (external.js mcpSetup). dir: a folder of the app's own, for agents.json (when each
   * agent was last heard from) and as the folder the commands run in, where no project of the person's is.
   * mayOpen, terminal, window: MAY_OPEN, the computer's terminal (terminal.js) and how it is opened, others in the tests.
   */
  constructor({ dir, setup, env = process.env, home = os.homedir(), platform = process.platform, exists = fs.existsSync, run = runTool, probe = probeServer, mayOpen = MAY_OPEN, terminal = undefined, window = openWindow, consent = () => true, log = () => {} }) {
    Object.assign(this, { dir, setup, env, home, platform, exists, run, probe, mayOpen, window, consent, log })
    this.terminal = terminal === undefined ? terminalOf({ env, platform, there }) : terminal
    this.file = path.join(dir, 'agents.json')
    // connected: as each was last found, so that a part's page can offer them without asking them all again.
    this.kept = { seen: {}, connected: {} }
    try {
      const v = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      for (const k of ['seen', 'connected']) if (v?.[k] && typeof v[k] === 'object') this.kept[k] = v[k]
    } catch {
      /* none heard from yet */
    }
  }

  #at() {
    return places(this)
  }

  /** One thing at a time: two commands at once could each write the same file. */
  #alone(work) {
    const mine = this.#turn.then(work)
    this.#turn = mine.catch(() => {})
    return mine
  }

  #cwd() {
    const d = path.join(this.dir, 'agents')
    fs.mkdirSync(d, { recursive: true })
    return d
  }

  #ask(program, words, opts) {
    return this.run({ file: program.file, args: [...program.args, ...words] }, { env: agentEnv(this.env), cwd: this.#cwd(), ...opts })
  }

  /** The agent's program, or null; one only a shell can run is found, but never run. */
  program(id) {
    const name = AGENTS[id]?.program
    return name ? findProgram(name, this) : null
  }

  /** An agent of this id called: when, kept for its row. True when it is the first this app has heard of it. */
  heard(id) {
    if (!AGENTS[id]) return false
    const first = !this.kept.seen[id]
    const now = new Date()
    // Written at most once a minute: an agent calls many times.
    if (first || now - new Date(this.kept.seen[id]) > 60000) {
      this.kept.seen[id] = now.toISOString()
      this.#save()
    }
    return first
  }

  #save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      writeFileAtomic(this.file, JSON.stringify(this.kept, null, 2), { mode: 0o600 })
    } catch (err) {
      this.log(`What the agents' connections are could not be kept: ${err.message}`)
    }
  }

  /** The command that connects an agent, as the person would type it: shown before it is run, and to copy. */
  command(id) {
    const { command, args } = this.setup()
    const q = (s) => (/[\s"]/.test(s) ? `"${s}"` : s)
    const words = [command, ...args].map(q).join(' ')
    return id === 'claude-code' ? `claude mcp add --scope user ${NAME} -- ${words}` : id === 'codex' ? `codex mcp add ${NAME} -- ${words}` : ''
  }

  /** Our entry in an agent: { state: 'no' | 'yes' | 'old' | 'other' | 'unknown', why? }. */
  async #entry(id, program) {
    const claude = id === 'claude-code'
    const r = await this.#ask(program, claude ? ['mcp', 'get', NAME] : ['mcp', 'get', NAME, '--json'])
    if (r.code !== 0) return /no .*(server|named)|not found/i.test(`${r.out}\n${r.err}`) ? { state: 'no' } : { state: 'unknown', why: lastLine(r) }
    const entry = claude ? parseClaudeEntry(r.out) : parseCodexEntry(r.out)
    if (!entry) return { state: 'unknown', why: 'its answer could not be read' }
    return { state: entryState(entry, this.setup(), this.platform), at: entry.args || entry.command, entry }
  }

  /** Whether an agent is signed in: true, false, or null where it cannot be asked. Its exit code alone is read. */
  async #signedIn(id, program) {
    if (id === 'claude-code') {
      const v = (await this.#ask(program, ['--version'], { timeoutMs: 15000 })).out.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)
      const i = v ? [0, 1, 2].find((k) => v[k] !== AUTH_SINCE[k]) : 0
      if (!v || (i !== undefined && v[i] < AUTH_SINCE[i])) return null
    }
    const { code } = await this.#ask(program, id === 'claude-code' ? ['auth', 'status'] : ['login', 'status'], { timeoutMs: 15000, hush: true })
    return code === 0 ? true : code === 1 ? false : null
  }

  /** The extension Claude Desktop has of ours (mcpb.js): its state by the server its own file names. */
  #extension() {
    for (const dir of this.#at().extensions) {
      let names
      try {
        names = fs.readdirSync(dir)
      } catch {
        continue
      }
      const own = names.find((n) => /scan2cad-local/i.test(n))
      if (!own) continue
      try {
        const text = fs.readFileSync(path.join(dir, own, 'server', 'index.cjs'), 'utf8')
        const [command, args] = ['COMMAND', 'ARGS'].map((k) => JSON.parse(text.match(new RegExp(`^const ${k} = (.*)$`, 'm'))[1]))
        return { state: entryState({ command, args: args.join(' ') }, this.setup(), this.platform), at: args.join(' ') || command }
      } catch {
        return { state: 'unknown', why: 'its extension could not be read' }
      }
    }
    return { state: 'no' }
  }

  /** An agent's row: { id, name, maker, found, entry, why?, at?, signedIn, lastSeen, command, download, copy }. */
  async #row(id) {
    const a = AGENTS[id]
    const row = { id, name: a.name, maker: a.maker, download: a.download, command: this.command(id), found: false, entry: 'no', signedIn: null, lastSeen: this.kept.seen[id] ?? null, copy: null, opens: this.opens(id) }
    if (id === 'claude-desktop') {
      const e = this.#extension()
      return { ...row, found: e.state !== 'no' || this.#at().desktop.some(this.exists), entry: e.state, at: e.at, why: e.why }
    }
    const program = this.program(id)
    if (!program) return row
    const copy = this.#copyOf(id)
    row.copy = this.exists(copy) ? copy : null
    if (program.only) return { ...row, found: true, entry: 'unknown', byHand: true }
    const e = await this.#entry(id, program)
    if (e.state !== 'unknown' && (e.state === 'yes') !== (this.kept.connected[id] === true)) {
      this.kept.connected[id] = e.state === 'yes'
      this.#save()
    }
    return { ...row, found: true, entry: e.state, at: e.at, why: e.why, signedIn: await this.#signedIn(id, program) }
  }

  /** Every agent's row, asked of the agents now. */
  list() {
    return this.#alone(() => Promise.all(Object.keys(AGENTS).map((id) => this.#row(id))))
  }

  #copyOf(id) {
    return `${this.#at().config[id]}.before-scan2cad`
  }

  /** The agent's settings file as it stands copied beside it, before its command changes it. fresh: over an older copy. */
  #keepCopy(id, fresh) {
    const file = this.#at().config[id]
    const copy = this.#copyOf(id)
    if (!this.exists(file) || (!fresh && this.exists(copy))) return
    try {
      fs.copyFileSync(file, copy)
      fs.chmodSync(copy, 0o600)
    } catch (err) {
      throw refuse(`A copy of ${file} could not be kept, so nothing was changed: ${err.message}`)
    }
  }

  #runnable(id) {
    const a = AGENTS[id]
    if (!a?.program) throw Object.assign(new Error('No such agent'), { status: 404 })
    const program = this.program(id)
    if (!program) throw refuse(`${a.name} was not found on this computer.`, 'not-found')
    if (program.only) throw refuse(`${a.name} is installed in a way this app cannot run. Paste the command in a terminal instead.`, 'by-hand')
    return program
  }

  /** The server put in an agent by its own command, then checked. An entry of this app's from another place is taken out first. */
  connect(id) {
    return this.#alone(async () => {
      const program = this.#runnable(id)
      const { name } = AGENTS[id]
      const was = await this.#entry(id, program)
      if (was.state === 'other') throw refuse(`${name} has another server called ${NAME} already (${was.at}). It is not this app's, so it is left alone: take it out there first.`, 'other')
      if (was.state === 'unknown') throw refuse(`${name} could not be asked what it has: ${was.why}`)
      if (was.state !== 'yes') {
        const claude = id === 'claude-code'
        const { command, args } = this.setup()
        const add = (words) => this.#ask(program, claude ? ['mcp', 'add', '--scope', 'user', NAME, '--', ...words] : ['mcp', 'add', NAME, '--', ...words])
        this.#keepCopy(id, was.state === 'no')
        if (was.state === 'old') await this.#takeOut(id, program)
        const r = await add([command, ...args])
        const now = r.code === 0 ? await this.#entry(id, program) : null
        if (now?.state !== 'yes') {
          // The entry it had is put back: a mend that failed leaves what was there.
          if (was.state === 'old' && r.code !== 0) await add([was.entry.command, ...(was.entry.args ? [was.entry.args] : [])])
          throw refuse(`${name} did not take it: ${r.code === 0 ? (now.why ?? 'its entry is not the one asked for') : lastLine(r)}`)
        }
        this.log(`Connected ${name}${was.state === 'old' ? ': its entry pointed to another install' : ''}`)
      }
      return this.#checked(await this.#row(id))
    })
  }

  async #takeOut(id, program) {
    const r = await this.#ask(program, id === 'claude-code' ? ['mcp', 'remove', '--scope', 'user', NAME] : ['mcp', 'remove', NAME])
    if (r.code !== 0) throw refuse(`${AGENTS[id].name} did not take the old entry out: ${lastLine(r)}`)
  }

  /** The server taken out of an agent again. The copy of its settings goes with it where they are again as they were. */
  disconnect(id) {
    return this.#alone(async () => {
      const program = this.#runnable(id)
      const { name } = AGENTS[id]
      const was = await this.#entry(id, program)
      if (was.state === 'other') throw refuse(`The server called ${NAME} in ${name} is not this app's: it is left alone.`, 'other')
      if (was.state === 'unknown') throw refuse(`${name} could not be asked what it has: ${was.why}`)
      if (was.state !== 'no') {
        await this.#takeOut(id, program)
        const now = await this.#entry(id, program)
        if (now.state !== 'no') throw refuse(`${name} still has it: take it out there.`)
        this.log(`Disconnected ${name}`)
      }
      const copy = this.#copyOf(id)
      try {
        if (fs.readFileSync(copy).equals(fs.readFileSync(this.#at().config[id]))) fs.rmSync(copy)
      } catch {
        /* no copy, or none to compare it with */
      }
      delete this.kept.seen[id]
      this.#save()
      return this.#row(id)
    })
  }

  /** The row of a connected agent with what the check found: ready, or what to do in one line. */
  async #checked(row) {
    if (row.entry !== 'yes') return row
    try {
      const tools = await this.probe(this.setup(), { env: agentEnv(this.env), cwd: this.#cwd() })
      return { ...row, tools, ready: row.signedIn !== false && this.consent(), ...(this.consent() ? {} : { needs: 'consent' }), ...(row.signedIn === false ? { needs: 'sign-in' } : {}) }
    } catch (err) {
      this.log(`The check of ${row.name}'s connection failed: ${err.message}`)
      return { ...row, ready: false, needs: 'server', why: err.message }
    }
  }

  /** Whether the app opens this agent for a job: it may, there is a terminal, and its program can be run. */
  opens(id) {
    if (!this.mayOpen[id] || !this.terminal) return false
    const program = this.program(id)
    return Boolean(program && !program.only)
  }

  /** The agents a part's page may offer to open: [{ id, name }], by what was last found, none of them asked. */
  openers() {
    return Object.keys(AGENTS).filter((id) => this.kept.connected[id] === true && this.opens(id)).map((id) => ({ id, name: AGENTS[id].name }))
  }

  /**
   * An agent opened for a job, in a terminal window the person watches, with the request in it. Started with as little
   * as it has a way to say: Claude Code with this app's server and the job's tools alone; Codex, which cannot leave its
   * own servers out, with its commands held to reading.
   */
  open(id, job) {
    return this.#alone(async () => {
      if (!/^[\w-]{1,64}$/.test(String(job))) throw Object.assign(new Error('No such job'), { status: 404 })
      if (AGENTS[id]?.program && !this.mayOpen[id]) throw refuse(`${AGENTS[id].name} is not opened by this app: ask it yourself, in its own window.`, 'not-opened')
      const program = this.#runnable(id)
      const { name } = AGENTS[id]
      if (!this.terminal) throw refuse(`No terminal window could be opened here: ask ${name} yourself, in its own window.`, 'not-opened')
      const entry = await this.#entry(id, program)
      if (entry.state !== 'yes') throw refuse(`${name} is not connected to this app: press Connect in Settings, AI model.`, 'not-connected')
      const dir = this.#cwd()
      let words
      if (id === 'claude-code') {
        const config = path.join(dir, 'claude-code.json')
        const { command, args } = this.setup()
        writeFileAtomic(config, JSON.stringify({ mcpServers: { [NAME]: { command, args } } }, null, 2), { mode: 0o600 })
        words = [requestFor(job), '--strict-mcp-config', '--mcp-config', config, '--tools=', '--allowedTools', JOB_TOOLS.map((x) => `mcp__${NAME}__${x}`).join(',')]
      } else words = ['--sandbox', 'read-only', '--cd', dir, requestFor(job)]
      const line = this.terminal.words(dir, program.file, [...program.args, ...words])
      if (!line) throw refuse(`${name} is in a folder whose name a terminal window cannot be given: ask it yourself, in its own window.`, 'not-opened')
      try {
        await this.window(this.terminal.file, line, { env: agentEnv(this.env), cwd: dir })
      } catch (err) {
        throw refuse(`No terminal window could be opened: ${err.message}`, 'not-opened')
      }
      this.log(`Opened ${name} for job ${job}, at the person's click`)
      return { ok: true }
    })
  }

  /** Whether what is connected works: the row, with the app's server started as the agent would start it. */
  check(id) {
    if (!AGENTS[id]) return Promise.reject(Object.assign(new Error('No such agent'), { status: 404 }))
    return this.#alone(async () => this.#checked(await this.#row(id)))
  }
}
