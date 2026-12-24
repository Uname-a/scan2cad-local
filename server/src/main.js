#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Run the service without the desktop shell: `npm start` (or node src/main.js).
// The Banana Scan page then runs in a Chrome or Edge the service starts itself.
// --open opens the UI in the default browser. The API needs the launch's
// token: the address printed carries it (SCANLOCAL_API_TOKEN sets it; none
// leaves the API open, for development only).

import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { startService, newApiToken } from './service.js'
import { redirectPage } from './browser.js'

const apiToken = process.env.SCANLOCAL_API_TOKEN === 'none' ? null : process.env.SCANLOCAL_API_TOKEN || newApiToken()
// The page on a name of this launch's own (AUDIT-2026-11-30 S5): the token's cookie is kept for that name alone, not
// for 127.0.0.1, where every program serving a page on this computer would be sent it.
const pageName = `s2c-${crypto.randomBytes(8).toString('hex')}.localhost`
const svc = await startService({ apiToken, pageName })
const open = apiToken ? `${svc.pageUrl}?t=${apiToken}` : svc.pageUrl
console.log(`Open ${open}`)
if (apiToken) console.log(`A browser that cannot open a .localhost address: ${svc.url}?t=${apiToken} (the token's cookie is then sent to every program serving a page on 127.0.0.1)`)
let page = null
if (process.argv.includes('--open')) {
  // The browser is started on a file that leads to the address, not on the address: a command line is read by any
  // user of the computer on Linux and macOS (AUDIT-2026-11-30 S6).
  page = redirectPage(open)
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', page.file]] : process.platform === 'darwin' ? ['open', [page.file]] : ['xdg-open', [page.file]]
  spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref()
  setTimeout(() => page.remove(), 120000).unref()
}
const stop = async () => {
  page?.remove()
  // Its own browser is asked to close, then made to (browser.js stop): given the time for both, or it would be left running.
  await svc.close({ stopMs: 8000 }).catch(() => {})
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
