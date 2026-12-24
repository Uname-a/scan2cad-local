// SPDX-License-Identifier: AGPL-3.0-only
// What a program's first thread has worked, for the engine's page
// (pagewatch.js): in Chromium that thread is the page's own. A page that says
// nothing is at work where its time grows, and stopped for good where it does
// not, whatever its other threads do.
//
// A thread that does no work may also be one the computer gives no turn: other
// programs take the whole processor, or its memory is being fetched from the
// disk (the computer just awake). So its state is read beside its time. One
// that is stopped for good waits for something; one that is ready to run, or
// waits for memory, only has to be given its turn. And one that waits may wait
// for a helper that is given none, or that is at work: another thread of the
// program, or the browser's own drawing process.

import { execFile } from 'node:child_process'
import fs from 'node:fs'

/** Linux counts a thread's time in hundredths of a second (USER_HZ). */
const TICKS = 100
/** Less work than this between two looks is none, s: Windows counts in steps of 0.016. */
const NO_WORK_S = 0.03
/** The share of one core's time under which a program whose threads want to run is held to be given no turn. */
const FED = 0.1
/** The share over which the drawing process is held to be at work for the page. A frozen page's goes on drawing what moves by itself, and in the app's window it draws the app too: 0.03 to 0.3 of a core, measured. */
const DRAWS = 0.5

/**
 * A line of Linux's stat, of a program (/proc/<pid>/stat) or of one thread (/proc/<pid>/task/<tid>/stat), by proc(5):
 * "pid (name) state ppid …", utime and stime its 14th and 15th fields. The name stands in brackets as it is, and may
 * hold spaces, brackets and new lines, so what follows it is counted from the last bracket. { state, seconds }, or null.
 */
export function procStat(stat) {
  const line = String(stat)
  const end = line.lastIndexOf(')')
  if (end < 0) return null
  const f = line.slice(end + 1).trim().split(/\s+/)
  const seconds = (Number(f[11]) + Number(f[12])) / TICKS
  return /^[A-Za-z]$/.test(f[0]) && Number.isFinite(seconds) ? { state: f[0], seconds } : null
}

/** The same look by Linux's own list (proc: its folder, a test's own). */
function lookLinux(pid, beside, proc) {
  const read = (file) => procStat(fs.readFileSync(`${proc}/${file}/stat`, 'utf8'))
  /** The threads but the first that are ready to run. */
  const wanting = (id) => fs.readdirSync(`${proc}/${id}/task`).some((tid) => {
    try {
      return Number(tid) !== id && read(`${id}/task/${tid}`)?.state === 'R'
    } catch {
      // Ended since it was listed.
      return false
    }
  })
  try {
    const first = read(`${pid}/task/${pid}`)
    const whole = read(String(pid))
    if (!first || !whole) return null
    const look = { pid, worked: first.seconds, all: whole.seconds, turn: first.state !== 'S', wanting: wanting(pid), beside: 0 }
    if (!beside) return look
    try {
      const other = read(String(beside))
      return { ...look, beside: other?.seconds ?? 0, wanting: look.wanting || other?.state === 'R' || wanting(beside) }
    } catch {
      return look
    }
  } catch {
    return null
  }
}

/** The answer of the script below read: "worked state reason all wanting beside wanting", times in ticks of 100 ns. Null where it is not one. */
export function windowsLook(pid, out) {
  const f = String(out).trim().split(/\s+/)
  const [worked, all, beside] = [f[0], f[3], f[5]].map((v) => Number(v || NaN) / 1e7)
  if (f.length !== 7 || ![worked, all, beside].every(Number.isFinite)) return null
  // Waiting for memory, or put aside by Windows: it goes on by itself.
  const turn = f[1] !== 'Wait' || ['FreePage', 'PageIn', 'PageOut', 'SystemAllocation', 'VirtualMemory', 'Suspended'].includes(f[2])
  return { pid, worked, all, turn, wanting: Number(f[4]) + Number(f[6]) > 0, beside }
}

const SCRIPT = (pid, beside) => `$ErrorActionPreference='Stop'
function Wanting($threads) { @($threads | Where-Object { 'Ready','Standby','Transition' -contains [string]$_.ThreadState }).Count }
$p = Get-Process -Id ${pid}
$first = $p.Threads | Sort-Object StartTime | Select-Object -First 1
$state = [string]$first.ThreadState
$reason = if ($state -eq 'Wait') { [string]$first.WaitReason } else { '-' }
$beside = '0 0'
if (${beside || 0}) { try { $o = Get-Process -Id ${beside || 0}; $beside = "$($o.TotalProcessorTime.Ticks) $(Wanting $o.Threads)" } catch {} }
"$($first.TotalProcessorTime.Ticks) $state $reason $($p.TotalProcessorTime.Ticks) $(Wanting @($p.Threads | Where-Object { $_.Id -ne $first.Id })) $beside"`

/**
 * A look at a program: { pid, worked (its first thread's seconds of processor time), all (the whole program's), turn
 * (its first thread is running, or would be: it wants the processor, or memory), wanting (another of its threads does,
 * or one of the other program's), beside (the other program's seconds) }; null where it cannot be read (macOS, a program
 * gone). beside: the pid of another its first thread may wait for, the browser's drawing process.
 */
export async function threadLook(pid, { beside = null, platform = process.platform, timeoutMs = 20000, proc = '/proc' } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  const other = Number.isInteger(beside) && beside > 0 ? beside : null
  if (platform === 'linux') return lookLinux(pid, other, proc)
  if (platform !== 'win32') return null
  return new Promise((resolve) => {
    // Its own end too: a program told to stop may leave its output open.
    setTimeout(() => resolve(null), timeoutMs + 1000).unref()
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT(pid, other)], { windowsHide: true, timeout: timeoutMs }, (err, out) => resolve(err ? null : windowsLook(pid, out)))
  })
}

/**
 * Whether the first thread stood still for good between two looks, seconds apart: no work done, waiting for something at
 * both, and nobody it could be waiting for at work or kept from it. False where that cannot be told.
 */
export function stoodStill(before, after, seconds) {
  if (!before || !after || before.pid !== after.pid) return false
  if (after.worked - before.worked >= NO_WORK_S || before.turn || after.turn) return false
  const beside = after.beside - before.beside
  if (beside >= DRAWS * seconds) return false
  // Some thread wants to run, and the program is given next to nothing: the computer is taken up by others.
  const given = after.all - before.all + beside
  return !((before.wanting || after.wanting) && given < FED * seconds)
}
