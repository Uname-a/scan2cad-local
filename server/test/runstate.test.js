// SPDX-License-Identifier: AGPL-3.0-only
// The desktop shell's decisions while scans run (desktop/runstate.cjs):
// closing asks first (AUDIT A15), the computer kept awake (R1), a crashed
// window reloaded but not forever (R9), developer tools for clients only on request (S13).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { activeJobs, closeAction, closeChoice, CLOSE_CHOICES, quitWhenIdle, PowerHold, CrashGuard, crashed, devToolsAllowed, launchToken, noticeOf, taskbarProgress } = require('../../desktop/runstate.cjs')

test('the jobs that count as working: running and queued, not waiting, finished or drafts', () => {
  const list = ['running', 'queued', 'waiting', 'done', 'failed', 'draft', 'cancelled', 'interrupted', 'not_done'].map((status, i) => ({ id: String(i), status }))
  assert.deepEqual(
    activeJobs(list).map((j) => j.status),
    ['running', 'queued'],
  )
  assert.deepEqual(activeJobs(undefined), [])
})

test('a part in the queue that waits for an OK to a paid AI model waits for the person: it holds nothing awake, and is told', () => {
  const asks = { id: 'a', status: 'queued', asks: ['OpenRouter · m'] }
  assert.deepEqual(activeJobs([asks, { id: 'b', status: 'queued', asks: null }]).map((j) => j.id), ['b'])
  assert.equal(taskbarProgress([asks]).mode, 'paused')
  assert.equal(noticeOf({ type: 'asks', id: 'a', job: asks }), 'asks')
  assert.equal(noticeOf({ type: 'job', job: asks }), null)
})

test('closing asks only while scans run, there is a window, and no one has said quit', () => {
  assert.equal(closeAction({ active: 0 }), 'quit')
  assert.equal(closeAction({ active: 2 }), 'ask')
  assert.equal(closeAction({ active: 2, confirmed: true }), 'quit', 'Quit now, the command line, or Windows shutting down')
  assert.equal(closeAction({ active: 1, hasWindow: false }), 'quit', 'no window to ask in: running hidden')
})

test('the question\'s buttons: keep running, quit, cancel; closing the box cancels', () => {
  assert.deepEqual(CLOSE_CHOICES, ['background', 'quit', 'cancel'])
  assert.equal(closeChoice(0), 'background')
  assert.equal(closeChoice(1), 'quit')
  assert.equal(closeChoice(2), 'cancel')
  assert.equal(closeChoice(7), 'cancel')
})

test('kept running in the background, the app quits once the queue is idle, unless a window was opened again', () => {
  assert.equal(quitWhenIdle({ background: true, hasWindow: false, active: 0 }), true)
  assert.equal(quitWhenIdle({ background: true, hasWindow: false, active: 1 }), false)
  assert.equal(quitWhenIdle({ background: true, hasWindow: true, active: 0 }), false)
  assert.equal(quitWhenIdle({ background: false, hasWindow: false, active: 0 }), false, 'started --hidden by the command line: it stays')
})

/** A stand-in for Electron's powerSaveBlocker. */
function fakeBlocker() {
  let next = 1
  const on = new Map()
  return {
    on,
    start(type) {
      const id = next++
      on.set(id, type)
      return id
    },
    stop(id) {
      on.delete(id)
    },
    isStarted(id) {
      return on.has(id)
    },
  }
}

test('the computer is held awake once while scans run and let go when the queue is idle', () => {
  const b = fakeBlocker()
  const told = []
  const hold = new PowerHold(b, (held) => told.push(held))
  hold.set(false)
  assert.equal(b.on.size, 0)
  hold.set(true)
  hold.set(true)
  assert.deepEqual([...b.on.values()], ['prevent-app-suspension'], 'one hold, whatever the number of updates')
  assert.equal(hold.held, true)
  hold.set(false)
  hold.set(false)
  assert.equal(b.on.size, 0)
  assert.equal(hold.held, false)
  assert.deepEqual(told, [true, false], 'each change told once')
  // Held again for the next batch.
  hold.set(true)
  assert.equal(b.on.size, 1)
})

test('a crashed window is reloaded, but not more than three times a minute', () => {
  const g = new CrashGuard({ limit: 3, windowMs: 60_000 })
  assert.equal(g.note(0), true)
  assert.equal(g.note(10_000), true)
  assert.equal(g.note(20_000), true)
  assert.equal(g.note(30_000), false, 'the fourth within the minute')
  // A minute after the earlier crashes, they no longer count.
  assert.equal(g.note(200_000), true)
  assert.equal(crashed({ reason: 'crashed' }), true)
  assert.equal(crashed({ reason: 'killed' }), true)
  assert.equal(crashed({ reason: 'oom' }), true)
  assert.equal(crashed({ reason: 'clean-exit' }), false)
})

test('reload and the developer tools: always from the sources, in an installed app only when asked for', () => {
  assert.equal(devToolsAllowed({ packaged: false }), true)
  assert.equal(devToolsAllowed({ packaged: true, env: {}, argv: ['Scan2CAD Local.exe'] }), false)
  assert.equal(devToolsAllowed({ packaged: true, env: {}, argv: ['Scan2CAD Local.exe', '--devtools'] }), true)
  assert.equal(devToolsAllowed({ packaged: true, env: { SCANLOCAL_DEVTOOLS: '1' }, argv: [] }), true)
  assert.equal(devToolsAllowed({ packaged: true, env: { SCANLOCAL_DEVTOOLS: '0' }, argv: [] }), false)
})

test('the API token: the environment’s from the sources or with the developer tools, else a new one (PLAN SEC-6)', () => {
  const make = () => 'made-now'
  const env = { SCANLOCAL_API_TOKEN: 'short' }
  assert.equal(launchToken({ devTools: true, env, make }), 'short')
  assert.equal(launchToken({ devTools: false, env, make }), 'made-now')
  assert.equal(launchToken({ devTools: true, env: {}, make }), 'made-now')
})
