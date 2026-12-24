// SPDX-License-Identifier: AGPL-3.0-only
// The windows as they were left (STUDIO.md W55): where a kept window opens on the screens there are now, when its
// place is written (desktop/windowplace.cjs), and the part shown at a start (public/app/lastpart.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { firstShown } from '../public/app/lastpart.js'

const { placeWindow, besideOthers, keepPlace } = createRequire(import.meta.url)('../../desktop/windowplace.cjs')

const USUAL = { width: 1360, height: 900 }
const MAIN = { x: 0, y: 0, width: 1920, height: 1040 }
const RIGHT = { x: 1920, y: 0, width: 2560, height: 1400 }
const LEFT = { x: -1920, y: 0, width: 1920, height: 1040 }

test('nothing kept, or nothing sound: the usual size, for Electron to centre', () => {
  for (const bad of [undefined, null, 'x', 5, [], {}, { x: 1, y: 2 }, { x: '1', y: 2, width: 900, height: 700 }, { x: 0, y: 0, width: 0, height: 700 }, { x: 1e300, y: 0, width: 900, height: 700 }, { x: null, y: 0, width: 900, height: 700 }]) {
    assert.deepEqual(placeWindow(bad, [MAIN], USUAL), { ...USUAL, maximized: false }, JSON.stringify(bad))
  }
})

test('on a screen that is still there: exactly where it was, on whichever side, and across two', () => {
  for (const at of [
    { x: 100, y: 50, width: 1000, height: 800 },
    { x: 2500, y: 300, width: 1700, height: 1000 },
    { x: -1800, y: 20, width: 1200, height: 900 },
    { x: 1500, y: 100, width: 1000, height: 800 },
    // Put to a side of the screen by Windows, its unseen border over the edge.
    { x: -7, y: 0, width: 974, height: 1047 },
  ]) assert.deepEqual(placeWindow({ ...at, maximized: false }, [MAIN, RIGHT, LEFT], USUAL), { ...at, maximized: false })
})

test('its screen gone: whole in the middle of the main one, no larger than that', () => {
  assert.deepEqual(placeWindow({ x: 2500, y: 300, width: 1000, height: 800 }, [MAIN], USUAL), { x: 460, y: 120, width: 1000, height: 800, maximized: false })
  assert.deepEqual(placeWindow({ x: 2000, y: 10, width: 2400, height: 1300 }, [MAIN], USUAL), { ...MAIN, maximized: false })
})

test('a smaller screen than before, or a window partly off it: moved whole onto the one it is most on', () => {
  assert.deepEqual(placeWindow({ x: 1000, y: 400, width: 1200, height: 900 }, [MAIN], USUAL), { x: 720, y: 140, width: 1200, height: 900, maximized: false })
  assert.deepEqual(placeWindow({ x: 100, y: -300, width: 800, height: 600 }, [MAIN], USUAL), { x: 100, y: 0, width: 800, height: 600, maximized: false })
  const small = { x: 0, y: 0, width: 1280, height: 680 }
  assert.deepEqual(placeWindow({ x: 100, y: 50, width: 1700, height: 950 }, [small], USUAL), { ...small, maximized: false })
})

test('maximised: on the screen it filled, with a size to go back to there; that screen gone, on the main one', () => {
  const at = { x: 100, y: 50, width: 1000, height: 800 }
  assert.deepEqual(placeWindow({ ...at, maximized: true, screen: MAIN }, [MAIN, RIGHT], USUAL), { ...at, maximized: true })
  assert.deepEqual(placeWindow({ ...at, maximized: true, screen: RIGHT }, [MAIN, RIGHT], USUAL), { x: 1920, y: 50, width: 1000, height: 800, maximized: true })
  assert.deepEqual(placeWindow({ ...at, maximized: true, screen: RIGHT }, [MAIN], USUAL), { ...at, maximized: true })
  assert.deepEqual(placeWindow({ ...at, maximized: true, screen: 'x' }, [MAIN], USUAL), { ...at, maximized: true })
})

test('a second Studio window steps aside of the first, and stands where it was left when there is none', () => {
  const at = { x: 100, y: 50, width: 1000, height: 800, maximized: false }
  assert.deepEqual(besideOthers(at, []), at)
  assert.deepEqual(besideOthers(at, [{ x: 100, y: 50, width: 1000, height: 800 }, { x: 132, y: 82, width: 1000, height: 800 }]), { ...at, x: 164, y: 114 })
  assert.deepEqual(besideOthers({ ...USUAL, maximized: false }, [at]), { ...USUAL, maximized: false })
})

/** A stand-in for Electron's window. */
class Win extends EventEmitter {
  at = { x: 10, y: 20, width: 1000, height: 800 }
  max = false
  min = false
  gone = false
  isDestroyed = () => this.gone
  isMinimized = () => this.min
  isMaximized = () => this.max
  isFullScreen = () => false
  getNormalBounds = () => ({ x: 10, y: 20, width: 1000, height: 800 })
  getBounds() {
    if (this.gone) throw new Error('Object has been destroyed')
    return { ...this.at }
  }
  move(x) {
    this.at.x = x
    this.emit('move')
  }
}

test('a place is written once the window stands still, not at every pixel, and at once as it closes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const win = new Win()
  const saved = []
  const keeper = keepPlace(win, { save: (s) => saved.push(s), screenOf: () => MAIN, wait: 500 })
  win.move(11)
  t.mock.timers.tick(1000)
  assert.equal(saved.length, 0, 'the app itself placing it is no change')
  keeper.begin()
  for (let x = 12; x < 60; x++) {
    win.move(x)
    t.mock.timers.tick(20)
  }
  assert.equal(saved.length, 0, 'still moving')
  t.mock.timers.tick(500)
  assert.deepEqual(saved, [{ x: 59, y: 20, width: 1000, height: 800, maximized: false }])
  // Minimised: Windows says it is at -32000.
  win.min = true
  win.move(-32000)
  t.mock.timers.tick(500)
  assert.equal(saved.length, 1)
  win.min = false
  win.max = true
  win.emit('maximize')
  win.gone = true
  win.emit('closed')
  assert.deepEqual(saved[1], { x: 10, y: 20, width: 1000, height: 800, maximized: true, screen: MAIN })
  t.mock.timers.tick(1000)
  assert.equal(saved.length, 2)
})

test('a window nobody moved is not written, so one whose screen is unplugged goes back to it later', () => {
  const win = new Win()
  const saved = []
  const keeper = keepPlace(win, { save: (s) => saved.push(s), screenOf: () => MAIN })
  keeper.begin()
  keeper.flush()
  win.emit('closed')
  assert.deepEqual(saved, [])
})

test('the part a start shows: the one asked for, one cut short, the one last shown, else the first', () => {
  const jobs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(firstShown(jobs, null, null), 'a')
  assert.equal(firstShown(jobs, null, 'b'), 'b')
  assert.equal(firstShown(jobs, null, 'deleted'), 'a')
  assert.equal(firstShown(jobs, 'c', 'b'), 'c')
  assert.equal(firstShown([...jobs, { id: 'd', interrupted: true }], null, 'b'), 'd')
  assert.equal(firstShown([], null, 'b'), null)
})
