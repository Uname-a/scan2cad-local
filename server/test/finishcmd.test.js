// SPDX-License-Identifier: AGPL-3.0-only
// The person's program run when a part finishes (desktop/finishcmd.cjs): kept
// apart from the service's settings, started the right way for its kind, and
// run once per finish.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { commandFor, madePart, readOnFinish, runFor, writeOnFinish } = require('../../desktop/finishcmd.cjs')
const { noticeOf } = require('../../desktop/runstate.cjs')

test('kept, read back, and dropped', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's2c-fin-')), 'on-finish.json')
  assert.equal(readOnFinish(f), null)
  writeOnFinish(f, 'C:\\tools\\post.cmd')
  assert.deepEqual(readOnFinish(f), { program: 'C:\\tools\\post.cmd' })
  writeOnFinish(f, null)
  assert.equal(readOnFinish(f), null)
})

test('a batch file through cmd, its arguments quoted; a PowerShell script through PowerShell; the rest as it is', () => {
  const c = commandFor('C:\\My Tools\\post.cmd', ['C:\\jobs\\J1\\out', 'J1', 'done', 'bracket "v2".stl'], { platform: 'win32', comspec: 'C:\\Windows\\system32\\cmd.exe' })
  assert.equal(c.file, 'C:\\Windows\\system32\\cmd.exe')
  assert.deepEqual(c.args.slice(0, 3), ['/d', '/s', '/c'])
  assert.equal(c.args[3], '""C:\\My Tools\\post.cmd" "C:\\jobs\\J1\\out" "J1" "done" "bracket ""v2"".stl""')
  assert.equal(c.options.windowsVerbatimArguments, true)
  assert.deepEqual(commandFor('C:\\t\\p.ps1', ['x'], { platform: 'win32' }).args, ['-NoProfile', '-File', 'C:\\t\\p.ps1', 'x'])
  assert.deepEqual(commandFor('/usr/local/bin/post', ['x'], { platform: 'linux' }), { file: '/usr/local/bin/post', args: ['x'], options: {} })
})

test('a batch file never gets a % or a line break on its command line: the name stays in SCAN2CAD_NAME (AUDIT-2026-11-30 S10)', () => {
  const at = { platform: 'win32', comspec: 'cmd.exe' }
  const evil = 'x%CMDCMDLINE:~0,1% & calc & %CMDCMDLINE:~0,1%.stl'
  const c = commandFor('C:\\t\\post.bat', ['C:\\jobs\\J1\\out', 'J1', 'done', evil], at)
  assert.equal(c.args[3], '""C:\\t\\post.bat" "C:\\jobs\\J1\\out" "J1" "done" """')
  assert.ok(!c.args[3].includes('%') && !c.args[3].includes('calc'))
  assert.equal(commandFor('C:\\t\\post.cmd', ['out', 'J1', 'done', 'a\r\nb.stl'], at).args[3], '""C:\\t\\post.cmd" "out" "J1" "done" """')
  // Its place kept, so %4 is still the name's place; the name itself in the environment, which cmd does not expand twice.
  const run = runFor({ id: 'J1', name: evil, status: 'done', finished: 't' }, new Map(), '/jobs')
  assert.equal(run.env.SCAN2CAD_NAME, evil)
  // A program in a folder with % in its name is the person's own pick: kept. PowerShell and the rest get the name as it is.
  assert.match(commandFor('C:\\50%\\post.cmd', ['x'], at).args[3], /^""C:\\50%\\post\.cmd" "x""$/)
  assert.equal(commandFor('C:\\t\\p.ps1', [evil], at).args.at(-1), evil)
})

test('once per finish: a part finished, then changed, runs twice; running or failed, never', () => {
  const told = new Map()
  const j = { id: 'J1', name: 'bracket.stl', status: 'done', finished: 't1' }
  const run = runFor(j, told, '/jobs')
  assert.deepEqual(run.args, [path.join('/jobs', 'J1', 'out'), 'J1', 'done', 'bracket.stl'])
  assert.equal(run.env.SCAN2CAD_STATUS, 'done')
  assert.equal(runFor(j, told, '/jobs'), null)
  assert.ok(runFor({ ...j, status: 'changed', finished: 't2' }, told, '/jobs'))
  assert.equal(runFor({ ...j, id: 'J2', status: 'running' }, told, '/jobs'), null)
  assert.equal(runFor({ ...j, id: 'J3', status: 'failed' }, told, '/jobs'), null)
})

test('only the queue saying a part was just made counts: a record saved for a rename, a hint or the clean-up is no finish (AUDIT-2026-11-30 J6)', () => {
  const j = { id: 'J1', name: 'bracket.stl', status: 'done', finished: 'weeks ago' }
  // After a restart, a rename of a part from weeks ago: its record saved, nothing run, nothing told.
  assert.equal(madePart({ type: 'job', job: j }), null)
  assert.equal(runFor(madePart({ type: 'job', job: j }), new Map(), '/jobs'), null)
  assert.equal(noticeOf({ type: 'job', job: j }), null)
  // The queue: a part made.
  assert.equal(madePart({ type: 'finished', outcome: 'made', job: j }), j)
  assert.equal(noticeOf({ type: 'finished', outcome: 'made', job: j }), 'done')
  // Waiting for its axes, a run failed, a change not made: told; cancelled, paused, the app quitting: not; none runs the program.
  assert.equal(noticeOf({ type: 'finished', outcome: 'waiting', job: { ...j, status: 'waiting' } }), 'waiting')
  assert.equal(noticeOf({ type: 'finished', outcome: 'byhand', job: { ...j, status: 'byhand' } }), 'byhand')
  assert.equal(noticeOf({ type: 'finished', outcome: 'failed', job: { ...j, error: 'The change was not made: x' } }), 'failed')
  for (const outcome of ['cancelled', 'paused', 'stopped']) assert.equal(noticeOf({ type: 'finished', outcome, job: j }), null)
  for (const outcome of ['waiting', 'failed', 'cancelled']) assert.equal(madePart({ type: 'finished', outcome, job: j }), null)
})
