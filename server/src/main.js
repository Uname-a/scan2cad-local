#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Run the service without the desktop shell: `npm start` (or node src/main.js).
// The Banana Scan page then runs in a Chrome or Edge the service starts itself.
// --open opens the UI in the default browser.

import { spawn } from 'node:child_process'
import { startService } from './service.js'

const svc = await startService()
if (process.argv.includes('--open')) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', svc.url]] : process.platform === 'darwin' ? ['open', [svc.url]] : ['xdg-open', [svc.url]]
  spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref()
}
const stop = async () => {
  await svc.close().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
