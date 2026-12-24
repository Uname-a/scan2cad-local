// SPDX-License-Identifier: AGPL-3.0-only
// Stand-ins for the claude and codex command lines, for the tests and for
// trying the pages (ownagents.js): real programs in a folder of their own,
// that keep their entries in a settings folder of their own as the real ones
// do and answer in the real ones' words (their documentation and codex's
// source, December 2026). Every call is written down, one JSON line each, in
// calls.jsonl. No test runs the person's own agents.

import fs from 'node:fs'
import path from 'node:path'

const SOURCE = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const [name, ...argv] = process.argv.slice(2)
const root = path.join(__dirname, '..')
const home = path.join(root, 'home')
fs.appendFileSync(path.join(root, 'calls.jsonl'), JSON.stringify({ name, argv, cwd: process.cwd(), token: process.env.SCANLOCAL_API_TOKEN ?? null }) + '\n')
const how = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'how.json'), 'utf8')) } catch { return {} } })()
const end = (code, out = '', err = '') => { process.stdout.write(out); process.stderr.write(err); process.exitCode = code }
const file = name === 'claude' ? path.join(home, '.claude.json') : path.join(home, '.codex', 'config.toml')
const read = () => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const [a, b] = argv
if (a === '--version') end(0, name === 'claude' ? (how.version ?? '2.1.320') + ' (Claude Code)\n' : 'codex-cli 0.150.0\n')
else if ((a === 'auth' || a === 'login') && b === 'status') end(how.signedOut ? 1 : 0, 'someone@example.com\n')
else if (a !== 'mcp') fs.writeFileSync(path.join(root, 'opened.json'), JSON.stringify({ name, argv, tty: Boolean(process.stdin.isTTY), cwd: process.cwd() }))
else if (name === 'claude') {
  const v = JSON.parse(read() || '{}')
  v.mcpServers ??= {}
  const key = argv.includes('--') ? argv[argv.indexOf('--') - 1] : argv.at(-1)
  const has = v.mcpServers[key]
  const save = () => fs.writeFileSync(file, JSON.stringify(v, null, 2))
  if (b === 'get') has ? end(0, key + ':\n  Scope: User config (available in all your projects)\n  Status: ✔ Connected\n  Type: stdio\n  Command: ' + has.command + '\n  Args: ' + has.args.join(' ') + '\n  Environment:\n\nTo remove this server, run: claude mcp remove "' + key + '" -s user\n') : end(1, '', 'No MCP server found with name: ' + key + '\n')
  else if (b === 'add') {
    if (how.refuseAdd) end(1, '', 'Your organization does not allow this server\n')
    else if (has) end(1, '', 'MCP server ' + key + ' already exists in user config\n')
    else { const [command, ...args] = argv.slice(argv.indexOf('--') + 1); v.mcpServers[key] = { type: 'stdio', command, args, env: {} }; save(); end(0, 'Added stdio MCP server ' + key + '\n') }
  } else if (b === 'remove') { delete v.mcpServers[key]; if (!Object.keys(v.mcpServers).length && !how.hadServers) delete v.mcpServers; save(); end(0, 'Removed MCP server ' + key + ' from user config\n') }
} else {
  const key = argv.includes('--') ? argv[argv.indexOf('--') - 1] : argv[2]
  const block = new RegExp('\n?\\[mcp_servers\\.' + key + '\\]\ncommand = (.*)\nargs = (.*)\n')
  const has = read().match(block)
  if (b === 'get') has ? end(0, JSON.stringify({ name: key, enabled: true, transport: { type: 'stdio', command: JSON.parse(has[1]), args: JSON.parse(has[2]), env: null } }, null, 2) + '\n') : end(1, '', "Error: No MCP server named '" + key + "' found.\n")
  else if (b === 'add') { const [command, ...args] = argv.slice(argv.indexOf('--') + 1); fs.writeFileSync(file, read().replace(block, '') + '\n[mcp_servers.' + key + ']\ncommand = ' + JSON.stringify(command) + '\nargs = ' + JSON.stringify(args) + '\n'); end(0, "Added global MCP server '" + key + "'.\n") }
  else if (b === 'remove') { fs.writeFileSync(file, read().replace(block, '')); end(0, "Removed global MCP server '" + key + "'.\n") }
}
`

/**
 * The stand-ins in root: { env, home, calls(), how(h), files }. env has nothing of this computer's own agents in it: its
 * PATH is the stand-ins' folder alone, and every folder an agent keeps things in is under root.
 */
export function fakeAgents(root, { agents = ['claude', 'codex'] } = {}) {
  const bin = path.join(root, 'bin dir')
  const home = path.join(root, 'home')
  fs.mkdirSync(bin, { recursive: true })
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
  fs.writeFileSync(path.join(bin, 'fake.cjs'), SOURCE)
  const files = { claude: path.join(home, '.claude.json'), codex: path.join(home, '.codex', 'config.toml') }
  fs.writeFileSync(files.claude, JSON.stringify({ numStartups: 3 }, null, 2))
  fs.writeFileSync(files.codex, 'model = "of-mine"\n')
  for (const name of agents) {
    // npm's .cmd, which the app reads for the program it starts; elsewhere a script of the shell's.
    fs.writeFileSync(path.join(bin, `${name}.js`), `process.argv.splice(2, 0, ${JSON.stringify(name)})\nrequire('./fake.cjs')\n`)
    if (process.platform === 'win32') fs.writeFileSync(path.join(bin, `${name}.cmd`), `@ECHO off\r\nGOTO start\r\n:start\r\nSET dp0=%~dp0\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\${name}.js" %*\r\n`)
    else fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${name}.js`)}" "$@"\n`, { mode: 0o755 })
  }
  // Only what a program needs to start, then the folders made here.
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|LANG)$/i.test(k))),
    PATH: [bin, path.dirname(process.execPath)].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
  }
  return {
    env,
    home,
    files,
    how: (h) => fs.writeFileSync(path.join(root, 'how.json'), JSON.stringify(h)),
    calls: () => (fs.existsSync(path.join(root, 'calls.jsonl')) ? fs.readFileSync(path.join(root, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    opened: () => JSON.parse(fs.readFileSync(path.join(root, 'opened.json'), 'utf8')),
  }
}
