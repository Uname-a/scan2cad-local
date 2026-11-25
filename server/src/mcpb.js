// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Scan2CAD Local as a Claude Desktop extension (ROADMAP D6): an MCP Bundle
// (.mcpb, a zip with manifest.json at its root), opened in Claude Desktop to
// add the app's MCP server in one step, in place of editing its config file.
//
// The bundle holds no copy of the app. Its entry is a few lines of Node, run
// by the Node Claude Desktop carries, that start this install's own MCP
// server (external.js mcpSetup: the launcher beside the desktop app, or Node
// and bin/scan2cad-mcp.mjs) and carry stdio between the two. So it is
// written for this install, and made again from Settings after a move.
//
// Claude Desktop runs the entry in an Electron utility process: process.stdin
// and process.stdout there are its own streams over a message port, and the
// real handles carry nothing. A server that inherits those reads an empty
// stdin and stops at once, so it gets pipes and the entry copies.

import { zipFiles } from './zip.js'

/** The entry's source: start the command, stdio copied both ways, its exit ours. */
export function proxySource({ command, args = [] }) {
  return [
    '// Scan2CAD Local: starts the MCP server of the install this extension was made for, stdio copied both ways.',
    "'use strict'",
    "const { spawn } = require('node:child_process')",
    `const COMMAND = ${JSON.stringify(command)}`,
    `const ARGS = ${JSON.stringify(args)}`,
    // A .cmd or .bat runs only through the shell on Windows; its path quoted for the spaces in Program Files.
    "const viaShell = process.platform === 'win32' && /\\.(cmd|bat)$/i.test(COMMAND)",
    'const q = (s) => (/[\\s"&()^]/.test(s) ? `"${s.replace(/"/g, \'""\')}"` : s)',
    "const opts = { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }",
    'const child = viaShell ? spawn(q(COMMAND), ARGS.map(q), { ...opts, shell: true }) : spawn(COMMAND, ARGS, opts)',
    'let failed = false',
    "child.on('error', (err) => {",
    '  failed = true',
    "  process.stderr.write('Scan2CAD Local could not be started (' + COMMAND + '): ' + err.message + '. Make the extension again in Scan2CAD Local, Settings > AI model.\\n', () => process.exit(1))",
    '})',
    // The server gone with a message still on its way to it: its exit says so.
    "child.stdin.on('error', () => {})",
    'process.stdin.pipe(child.stdin)',
    'child.stdout.pipe(process.stdout, { end: false })',
    'child.stderr.pipe(process.stderr, { end: false })',
    // 'close', not 'exit': all the server wrote has been read by then, and goes out before we do.
    "child.on('close', (code, signal) => {",
    "  if (!failed) process.stdout.write('', () => process.exit(code ?? (signal ? 1 : 0)))",
    '})',
    "for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))",
    '',
  ].join('\n')
}

/** The manifest (MCPB manifest_version 0.3): a node server whose entry is the proxy. */
export function bundleManifest({ version }) {
  return {
    manifest_version: '0.3',
    name: 'scan2cad-local',
    display_name: 'Scan2CAD Local',
    version: /^\d+\.\d+\.\d+/.test(String(version)) ? String(version) : '0.0.0',
    description: 'Turn 3D scans into editable CAD with Scan2CAD Local on this computer: model a scan, take up a job waiting for your agent, change a part in words or numbers, read its report.',
    author: { name: 'Scan2CAD Local' },
    server: {
      type: 'node',
      entry_point: 'server/index.cjs',
      mcp_config: { command: 'node', args: ['${__dirname}/server/index.cjs'] },
    },
    compatibility: { platforms: ['win32', 'darwin', 'linux'], runtimes: { node: '>=18.0.0' } },
    keywords: ['3d scan', 'cad', 'step', 'reverse engineering'],
  }
}

/** The bundle, as one Buffer: manifest.json and server/index.cjs. */
export function makeBundle({ command, args = [], version }) {
  if (!command) throw new Error('No MCP server to start: the app could not find its own.')
  return zipFiles([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(bundleManifest({ version }), null, 2)) },
    { name: 'server/index.cjs', data: Buffer.from(proxySource({ command, args })) },
  ])
}
