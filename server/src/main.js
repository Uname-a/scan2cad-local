#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Run the service without the desktop shell: `npm start` (or node src/main.js).
// The Banana Scan page then runs in a Chrome or Edge the service starts itself.
// --open opens the UI in the default browser. The API needs the launch's
// token: the address printed carries it (SCANLOCAL_API_TOKEN sets it; none
// leaves the API open, for development only).

import { spawn } from 'node:child_process'
import { startService, newApiToken } from './service.js'

const apiToken = process.env.SCANLOCAL_API_TOKEN === 'none' ? null : process.env.SCANLOCAL_API_TOKEN || newApiToken()
const svc = await startService({ apiToken })
const open = apiToken ? `${svc.url}?t=${apiToken}` : svc.url
console.log(`Open ${open}`)
if (process.argv.includes('--open')) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', open]] : process.platform === 'darwin' ? ['open', [open]] : ['xdg-open', [open]]
  spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref()
}
const stop = async () => {
  await svc.close().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
