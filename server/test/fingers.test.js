// SPDX-License-Identifier: AGPL-3.0-only
// Fingers and the pen over a view (public/fingers.js, STUDIO.md W64): what one, two and three come to, and when a
// drawing under way is called off.
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.PointerEvent = class extends Event {
  constructor(type, props = {}) {
    super(type, { bubbles: true, cancelable: true })
    for (const [k, v] of Object.entries(props)) if (!(k in Event.prototype)) this[k] = v
  }
}
globalThis.window = new EventTarget()
// A frame, when the test says so.
let due = null
globalThis.requestAnimationFrame = (fn) => ((due = fn), 1)
globalThis.cancelAnimationFrame = () => (due = null)
const drawn = () => due?.()
const { PointerEvent } = globalThis
const { fingerTeller, isEraser, onLongPress, takeFingers } = await import('../public/fingers.js')
const { howOf, leftDoes } = await import('../public/clean/viewmouse.js')

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`)

test('one finger is the tool’s; the second begins, and one left does nothing until all are up', () => {
  const f = fingerTeller()
  assert.equal(f.down(1, 100, 100), 'one')
  f.move(1, 120, 100)
  assert.equal(f.step(), null)
  assert.equal(f.up(1), 'one')
  assert.equal(f.down(2, 100, 100), 'one')
  assert.equal(f.down(3, 200, 100), 'begin')
  assert.equal(f.down(4, 300, 100), 'more')
  assert.equal(f.up(4), null)
  assert.equal(f.up(2), null)
  assert.equal(f.several(), true)
  f.move(3, 260, 180)
  assert.equal(f.step(), null)
  assert.equal(f.down(5, 100, 100), 'more', 'a finger put back goes on moving the view')
  assert.equal(f.up(5), null)
  assert.equal(f.up(3), 'end')
  assert.equal(f.several(), false)
  assert.equal(f.up(9), null, 'one never seen')
})

test('two fingers together pan; apart they zoom about the place between', () => {
  const f = fingerTeller()
  f.down(1, 100, 100)
  f.down(2, 200, 100)
  // A quick swipe, each finger's move on its own: together, they neither turn nor zoom.
  f.move(1, 110, 180)
  f.move(2, 210, 180)
  assert.deepEqual(f.step(), { by: [10, 80], zoom: 1, twist: 0, at: [160, 180], count: 2 })
  assert.equal(f.step(), null, 'nothing since')
  f.move(2, 310, 180)
  const c = f.step()
  near(c.zoom, 2)
  assert.deepEqual(c.at, [210, 180])
  assert.equal(c.count, 2)
})

test('turned about each other they turn the view, past 8°; almost on one another they say nothing of it', () => {
  const f = fingerTeller()
  f.down(1, 0, 0)
  f.down(2, 100, 0)
  const at = (deg) => {
    f.move(2, 100 * Math.cos((deg * Math.PI) / 180), 100 * Math.sin((deg * Math.PI) / 180))
    return f.step().twist
  }
  assert.equal(at(5), 0)
  assert.equal(at(10), 0)
  near(at(20), (10 * Math.PI) / 180)
  near(at(15), (-5 * Math.PI) / 180)
  const g = fingerTeller()
  g.down(1, 0, 0)
  g.down(2, 10, 0)
  g.move(2, 0, 10)
  const m = g.step()
  assert.deepEqual([m.zoom, m.twist], [1, 0])
})

test('three fingers are counted, and only their place together', () => {
  const f = fingerTeller()
  f.down(1, 0, 0)
  f.down(2, 90, 0)
  f.down(3, 180, 0)
  f.move(3, 210, 60)
  const m = f.step()
  assert.deepEqual(m, { by: [10, 20], zoom: 1, twist: 0, at: [100, 20], count: 3 })
})

test('the pen’s eraser end, by its button or its buttons; and what it, the switch and the keys take away', () => {
  assert.equal(isEraser({ pointerType: 'pen', button: 5, buttons: 0 }), true)
  assert.equal(isEraser({ pointerType: 'pen', button: -1, buttons: 32 }), true)
  assert.equal(isEraser({ pointerType: 'pen', button: 0, buttons: 1 }), false)
  assert.equal(isEraser({ pointerType: 'mouse', button: 5, buttons: 32 }), false)
  assert.equal(howOf({}), 'add')
  assert.equal(howOf({}, true), 'remove')
  assert.equal(howOf({ pointerType: 'pen', button: 5 }), 'remove')
  assert.equal(howOf({ altKey: true }), 'remove')
  assert.equal(howOf({ ctrlKey: true, shiftKey: true }), 'remove')
  assert.equal(howOf({ ctrlKey: true }), 'add')
  assert.equal(leftDoes({}, true), 'draw')
  assert.equal(leftDoes({ ctrlKey: true }, true), 'turn')
  assert.equal(leftDoes({ shiftKey: true }, true), 'pan')
})

/** A view with a tool on it that writes down what reaches it. */
function view(more = {}) {
  const el = new EventTarget()
  const seen = []
  const moves = []
  takeFingers(el, { begin: () => seen.push('begin'), move: (m) => moves.push(m), end: () => seen.push('end'), ...more })
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) el.addEventListener(type, (e) => seen.push(`${type.slice(7)} ${e.pointerId}`), true)
  const send = (type, id, x = 0, y = 0, props = {}) => el.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, clientX: x, clientY: y, ...props }))
  return { el, seen, moves, send }
}

test('a second finger calls the drawing off, and the tool sees nothing more until all are up', () => {
  const v = view()
  v.send('down', 1, 100, 100)
  v.send('move', 1, 110, 100)
  v.send('down', 2, 200, 100)
  v.send('move', 1, 110, 130)
  v.send('move', 2, 200, 130)
  assert.equal(v.moves.length, 0, 'once a frame')
  drawn()
  v.send('up', 2)
  v.send('move', 1, 150, 150)
  v.send('up', 1)
  assert.deepEqual(v.seen, ['down 1', 'move 1', 'cancel 1', 'begin', 'end'])
  assert.equal(v.moves.length, 1)
  v.send('down', 1, 5, 5)
  v.send('up', 1)
  assert.deepEqual(v.seen.slice(5), ['down 1', 'up 1'], 'the next finger draws again')
})

test('the mouse goes by untouched, and a finger on a control is not the view’s', () => {
  const v = view({ counts: (e) => !e.onControl })
  v.send('down', 7, 0, 0, { pointerType: 'mouse', isPrimary: true })
  v.send('move', 7, 5, 5, { pointerType: 'mouse' })
  v.send('up', 7, 5, 5, { pointerType: 'mouse' })
  v.send('down', 1, 0, 0, { onControl: true })
  v.send('down', 2, 50, 50)
  assert.deepEqual(v.seen, ['down 7', 'move 7', 'up 7', 'down 1', 'down 2'])
})

test('a hand resting beside the pen neither draws nor moves the view', () => {
  const v = view()
  const pen = { pointerType: 'pen', isPrimary: true }
  v.send('down', 1, 300, 300)
  v.send('down', 9, 10, 10, pen)
  v.send('move', 1, 310, 300)
  v.send('down', 2, 320, 320)
  v.send('move', 9, 20, 20, pen)
  v.send('up', 1)
  v.send('up', 2)
  v.send('up', 9, 20, 20, pen)
  assert.deepEqual(v.seen, ['down 1', 'cancel 1', 'down 9', 'move 9', 'up 9'])
  assert.equal(v.moves.length, 0)
})

test('a finger held still opens the menu, once, and its release is no click; moved or joined by another it does not', async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const el = new EventTarget()
  const [asked, seen] = [[], []]
  takeFingers(el, { move() {} })
  onLongPress(el, (at) => asked.push(at))
  for (const type of ['pointerdown', 'pointerup', 'pointercancel']) el.addEventListener(type, () => seen.push(type.slice(7)))
  const send = (type, id, x, y) => el.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y }))
  send('down', 1, 40, 50)
  await wait(620)
  drawn()
  send('up', 1, 40, 50)
  assert.deepEqual(asked, [{ clientX: 40, clientY: 50 }])
  assert.deepEqual(seen, ['down', 'cancel'])
  send('down', 1, 40, 50)
  send('move', 1, 60, 50)
  await wait(620)
  drawn()
  send('up', 1, 60, 50)
  send('down', 1, 40, 50)
  send('down', 2, 140, 50)
  await wait(620)
  drawn()
  send('up', 2, 140, 50)
  send('up', 1, 40, 50)
  assert.equal(asked.length, 1)
})
