// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A program of the person's own, run when a part finishes (PLAN PRO-5): for
// their own post-processing — a copy to the server, a CAM step, a print. It
// is picked in the desktop app's own file dialog (File → Run a program when a
// part finishes…) and kept in the app's settings folder apart from the
// service's settings, so no page and no request can set it: off until the
// person picks one.
//
// Run with the part's folder, its job id, how it came out and its name, as
// arguments and as SCAN2CAD_* variables; not waited for, its output in the
// app's log.

const fs = require('node:fs')
const path = require('node:path')

/** The statuses a part is finished in, a change made included. */
const FINISHED = new Set(['done', 'target_reached', 'not_done', 'changed'])

/** The program kept: { program } or null. */
function readOnFinish(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'))
    return typeof v?.program === 'string' && v.program ? { program: v.program } : null
  } catch {
    return null
  }
}

function writeOnFinish(file, program) {
  if (!program) fs.rmSync(file, { force: true })
  else fs.writeFileSync(file, JSON.stringify({ program }, null, 2))
}

/**
 * How to start it: { file, args, options }. A batch file goes through cmd
 * (its arguments quoted for it), a PowerShell script through PowerShell, the
 * rest as they are.
 *
 * cmd expands %…% on its command line before it reads the quotes, so a part
 * named with a %VAR:~n,1% that gives a quote could end the quoting and run a
 * command of its own; a line break ends the command line there. No quoting
 * stops that, so an argument holding a % or a control character is passed to
 * a batch file empty, in its place: its value is in the SCAN2CAD_* variables,
 * which cmd does not expand twice (AUDIT-2026-11-30 S10).
 */
function commandFor(program, args, { platform = process.platform, comspec = process.env.ComSpec } = {}) {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(program)) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`
    const safe = args.map((a) => (/[%\x00-\x1f]/.test(String(a)) ? '' : a))
    return { file: comspec || 'cmd.exe', args: ['/d', '/s', '/c', `"${[program, ...safe].map(q).join(' ')}"`], options: { windowsVerbatimArguments: true } }
  }
  if (platform === 'win32' && /\.ps1$/i.test(program)) return { file: 'powershell.exe', args: ['-NoProfile', '-File', program, ...args], options: {} }
  return { file: program, args, options: {} }
}

/**
 * The part a queue's message says was just made (server/src/jobs.js: one 'finished' event as a run or change ends,
 * outcome 'made'), or null. A job's record saved for anything else — a rename, a hint, the clean-up, a part from weeks
 * ago after a restart — is no finish (AUDIT-2026-11-30 J6).
 */
function madePart(msg) {
  return msg?.type === 'finished' && msg.outcome === 'made' ? (msg.job ?? null) : null
}

/** A part just made worth a run (madePart), told once per finish. Returns the run's { args, env } or null. */
function runFor(j, told, jobsDir) {
  if (!j || !FINISHED.has(j.status)) return null
  const key = `${j.status}/${j.finished ?? ''}`
  if (told.get(j.id) === key) return null
  told.set(j.id, key)
  const out = path.join(jobsDir, j.id, 'out')
  return { args: [out, j.id, j.status, j.name], env: { SCAN2CAD_OUT: out, SCAN2CAD_JOB: j.id, SCAN2CAD_STATUS: j.status, SCAN2CAD_NAME: j.name } }
}

module.exports = { FINISHED, readOnFinish, writeOnFinish, commandFor, madePart, runFor }
