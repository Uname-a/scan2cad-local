// SPDX-License-Identifier: AGPL-3.0-only
// How long a program's first thread has worked, for the engine's page
// (pagewatch.js): in Chromium that thread is the page's own. A page that says
// nothing is at work where its time grows, and stopped for good where it does
// not, whatever its other threads do.

import { execFile } from 'node:child_process'
import fs from 'node:fs'

/** Linux counts a thread's time in hundredths of a second (USER_HZ). */
const TICKS = 100

/** The first thread's seconds from /proc/<pid>/task/<pid>/stat: user and system time, after the name in brackets. */
export function procSeconds(stat) {
  const f = String(stat).slice(String(stat).lastIndexOf(')') + 2).split(' ')
  const ticks = Number(f[11]) + Number(f[12])
  return Number.isFinite(ticks) ? ticks / TICKS : null
}

/** Seconds of processor time of the process's first thread; null where it cannot be read (macOS, a process gone). */
export async function firstThreadSeconds(pid, { platform = process.platform, timeoutMs = 20000 } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (platform === 'linux') {
    try {
      return procSeconds(fs.readFileSync(`/proc/${pid}/task/${pid}/stat`, 'utf8'))
    } catch {
      return null
    }
  }
  if (platform !== 'win32') return null
  const script = `$ErrorActionPreference='Stop'; $t = (Get-Process -Id ${pid}).Threads | Sort-Object StartTime | Select-Object -First 1; $t.TotalProcessorTime.Ticks`
  return new Promise((resolve) => {
    // Its own end too: a program told to stop may leave its output open.
    setTimeout(() => resolve(null), timeoutMs + 1000).unref()
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: timeoutMs }, (err, out) => {
      const ticks = Number(String(out).trim() || NaN)
      resolve(err || !Number.isFinite(ticks) ? null : ticks / 1e7)
    })
  })
}
