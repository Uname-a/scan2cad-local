// SPDX-License-Identifier: AGPL-3.0-only
// The tray icon's decisions (desktop/tray.cjs, AUDIT F11): closing the window
// hides it to the tray while there is work, the tray says what the queue does,
// Linux gets a tray only where its desktop shows one, and "start with Windows"
// is a login item that starts the app in the tray.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { trayQueueAction, queueReady, queueStartedAtTime, windowCloseAction, queueSummary, sameSummary, trayWanted, loginItemSupported, loginItem, loginItemOn, TRAY_START_ARG, shouldTellTray } = require('../../desktop/tray.cjs')

test('closing the window: to the tray while scans run or the inbox is on; asked without a tray; closed otherwise', () => {
  assert.equal(windowCloseAction({ hasTray: true, active: 1 }), 'hide')
  // The inbox alone: asked once (PLAN UX-8), then as the person said.
  assert.equal(windowCloseAction({ hasTray: true, active: 0, inboxOn: true }), 'ask-tray', 'not said yet: asked')
  assert.equal(windowCloseAction({ hasTray: true, active: 0, inboxOn: true, onClose: 'tray' }), 'hide', 'the inbox has work to do with no window')
  assert.equal(windowCloseAction({ hasTray: true, active: 0, inboxOn: true, onClose: 'quit' }), 'close', 'the person would rather it quit')
  assert.equal(windowCloseAction({ hasTray: true, active: 1, inboxOn: true, onClose: 'quit' }), 'hide', 'a scan running is never quit by it')
  assert.equal(windowCloseAction({ hasTray: true, active: 0, inboxOn: false }), 'close', 'nothing to do: closes and quits, as before')
  assert.equal(windowCloseAction({ hasTray: false, active: 2, inboxOn: true }), 'ask', 'no tray: the question of A15')
  assert.equal(windowCloseAction({ hasTray: false, active: 0, inboxOn: true }), 'close', 'no tray: as before the tray')
  assert.equal(windowCloseAction({ hasTray: true, active: 3, inboxOn: true, confirmed: true }), 'close', 'quit was said: never held up')
})

test('the queue as the tray says it: the scan building, its stage, and how many wait', () => {
  const list = [
    { id: 'a', name: 'bracket', status: 'running', stage: 'model' },
    { id: 'b', name: 'lid', status: 'queued' },
    { id: 'c', name: 'hinge', status: 'queued' },
    { id: 'd', name: 'clip', status: 'waiting', stage: 'axes' },
    { id: 'e', name: 'old', status: 'done' },
  ]
  assert.deepEqual(queueSummary(list), { running: { id: 'a', name: 'bracket', stage: 'model' }, queued: 2, waiting: 1, paused: false, runAt: null })
  // One that waits for an OK to a paid AI model waits for the person, not its turn.
  assert.deepEqual(queueSummary([...list, { id: 'f', name: 'box', status: 'queued', asks: ['OpenRouter · m'] }]), { running: { id: 'a', name: 'bracket', stage: 'model' }, queued: 2, waiting: 2, paused: false, runAt: null })
  assert.deepEqual(queueSummary([]), { running: null, queued: 0, waiting: 0, paused: false, runAt: null })
  assert.deepEqual(queueSummary(undefined), { running: null, queued: 0, waiting: 0, paused: false, runAt: null })
  assert.deepEqual(queueSummary([{ id: 'x', status: 'running' }]).running, { id: 'x', name: 'x', stage: null }, 'no name or stage yet')
  assert.deepEqual(queueSummary([], { paused: true, runAt: '2026-11-21T22:00:00.000Z' }), { running: null, queued: 0, waiting: 0, paused: true, runAt: '2026-11-21T22:00:00.000Z' }, 'the hold, when the service gives it')
})

test('the tray menu is built again only when what it says changes, not for each bit of progress', () => {
  const a = queueSummary([{ id: 'a', name: 'p', status: 'running', stage: 'model', progress: 40 }])
  const b = queueSummary([{ id: 'a', name: 'p', status: 'running', stage: 'model', progress: 41 }])
  const c = queueSummary([{ id: 'a', name: 'p', status: 'running', stage: 'export', progress: 80 }])
  assert.ok(sameSummary(a, b))
  assert.ok(!sameSummary(a, c))
  assert.ok(!sameSummary(a, null), 'the first time')
})

test('a tray on Windows and macOS; on Linux where the desktop shows one; SCANLOCAL_TRAY says so either way', () => {
  assert.equal(trayWanted('win32', {}), true)
  assert.equal(trayWanted('darwin', {}), true)
  assert.equal(trayWanted('linux', { XDG_CURRENT_DESKTOP: 'KDE' }), true)
  assert.equal(trayWanted('linux', { XDG_CURRENT_DESKTOP: 'X-Cinnamon' }), true)
  assert.equal(trayWanted('linux', { XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }), false, 'GNOME shows none without an extension')
  assert.equal(trayWanted('linux', { XDG_CURRENT_DESKTOP: 'Unity:Unity7:ubuntu' }), true)
  assert.equal(trayWanted('linux', {}), false, 'no desktop named: as before the tray')
  assert.equal(trayWanted('linux', { XDG_CURRENT_DESKTOP: 'GNOME', SCANLOCAL_TRAY: '1' }), true)
  assert.equal(trayWanted('win32', { SCANLOCAL_TRAY: '0' }), false)
  assert.equal(trayWanted('freebsd', {}), false)
})

test('start with Windows: a login item that starts this executable in the tray, offered where Electron has login items', () => {
  assert.equal(TRAY_START_ARG, '--tray')
  assert.equal(loginItemSupported('win32'), true)
  assert.equal(loginItemSupported('darwin'), true)
  assert.equal(loginItemSupported('linux'), false)
  const exe = 'C:\\Users\\x\\AppData\\Local\\Programs\\Scan2CAD Local\\Scan2CAD Local.exe'
  assert.deepEqual(loginItem({ execPath: exe, packaged: true, appPath: 'ignored' }), { path: exe, args: ['--tray'] })
  // From the sources: Electron with the app's folder first, not quoted by us (Electron quotes what needs it).
  assert.deepEqual(loginItem({ execPath: 'C:\\e\\electron.exe', packaged: false, appPath: 'C:\\my src\\desktop' }), { path: 'C:\\e\\electron.exe', args: ['C:\\my src\\desktop', '--tray'] })
})

test('the login item read back: openAtLogin for the app id, launchItems for a login item of its own name', () => {
  const installed = { path: 'x', args: ['--tray'] }
  assert.equal(loginItemOn({ openAtLogin: true, launchItems: [] }, installed), true)
  assert.equal(loginItemOn({ openAtLogin: false, launchItems: [{ name: 'local.scan2cad.app' }] }, installed), false)
  const copy = { ...installed, name: 'Scan2CAD Local (t34)' }
  assert.equal(loginItemOn({ openAtLogin: false, launchItems: [{ name: 'Scan2CAD Local (t34)', enabled: true }] }, copy), true)
  assert.equal(loginItemOn({ openAtLogin: true, launchItems: [{ name: 'Discord' }] }, copy), false, "the installed app's says nothing of the copy's")
  assert.equal(loginItemOn(undefined, copy), false)
})

test("a second copy with a profile of its own never turns the installed app's login item on or off", () => {
  const item = loginItem({ execPath: 'C:\\e\\electron.exe', packaged: false, appPath: 'C:\\src\\desktop', separateProfile: 'C:\\tmp\\t34\\userdata' })
  assert.equal(item.name, 'Scan2CAD Local (userdata)', 'a Windows path, read on any platform')
  assert.equal(loginItem({ execPath: 'x', packaged: true, appPath: 'y', separateProfile: '/tmp/t34/userdata/' }).name, 'Scan2CAD Local (userdata)', 'a POSIX path')
  assert.equal(loginItem({ execPath: 'x', packaged: true, appPath: 'y' }).name, undefined, "the installed app: Electron's default name, its app id")
})

test('the tray is explained once, the first time the window hides to it', () => {
  assert.equal(shouldTellTray({}), true)
  assert.equal(shouldTellTray(null), true)
  assert.equal(shouldTellTray({ trayNoticeShown: true }), false)
})

test('the tray pauses a queue at work, resumes a held one, and says when a set time started it', () => {
  const run = { id: 'a', status: 'running', name: 'a.stl' }
  const wait = { id: 'b', status: 'queued', name: 'b.stl' }
  assert.equal(trayQueueAction(queueSummary([run, wait])), 'pause')
  assert.equal(trayQueueAction(queueSummary([wait], { paused: true })), 'resume')
  assert.equal(trayQueueAction(queueSummary([wait], { paused: true, runAt: '2026-11-21T22:00:00.000Z' })), 'resume')
  assert.equal(trayQueueAction(queueSummary([{ id: 'c', status: 'done' }])), null, 'nothing to act on')
  const held = { paused: true, runAt: '2026-11-21T22:00:00.000Z', running: null, order: ['b'] }
  assert.equal(queueStartedAtTime(held, { paused: false, runAt: null, running: 'b', order: [] }), true)
  assert.equal(queueStartedAtTime(held, { paused: true, runAt: null, running: null, order: ['b'] }), false, 'changed to a plain pause')
  assert.equal(queueStartedAtTime({ paused: true, runAt: null, order: ['b'] }, { paused: false, runAt: null, running: 'b', order: [] }), false, 'resumed by hand')
  assert.equal(queueStartedAtTime(held, { paused: false, runAt: null, running: null, order: [] }), false, 'nothing in it')
  assert.equal(queueStartedAtTime(held, { paused: false, runAt: null, running: null, order: ['b'], asks: ['b'] }), false, 'only a part that waits for an OK')
  assert.deepEqual([queueReady({ order: ['b', 'c'], asks: ['b'] }), queueReady({ order: ['b'] }), queueReady(null)], [1, 1, 0])
})
