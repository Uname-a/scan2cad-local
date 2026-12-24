// SPDX-License-Identifier: AGPL-3.0-only
// The sketch editor under a finger (public/sketcher.js, STUDIO.md W64): what is begun is seen from the first tap, and a
// finger held still is the right click, its release setting no place. The page is a made-up one: what the editor asks
// of its elements, no more.
import { test } from 'node:test'
import assert from 'node:assert/strict'

class Made extends EventTarget {
  hidden = false
  value = ''
  checked = false
  textContent = ''
  innerHTML = ''
  classList = { toggle() {}, add() {}, remove() {}, contains: () => false }
  style = {}
  dataset = {}
  setAttribute() {}
  setPointerCapture() {}
  before() {}
  closest() {
    return null
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 400, height: 400 }
  }
}
const there = new Map()
const el = (sel) => there.get(sel) ?? there.set(sel, new Made()).get(sel)
globalThis.document = Object.assign(new Made(), { querySelector: el, querySelectorAll: () => [], createElement: () => new Made(), documentElement: new Made(), body: new Made() })
globalThis.window = new EventTarget()
globalThis.matchMedia = () => new Made()
globalThis.ResizeObserver = class {
  observe() {}
}
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0)
globalThis.cancelAnimationFrame = clearTimeout
globalThis.PointerEvent = class extends Event {
  constructor(type, props = {}) {
    super(type, { bubbles: true, cancelable: true })
    for (const [k, v] of Object.entries(props)) if (!(k in Event.prototype)) this[k] = v
  }
}
const { PointerEvent } = globalThis
const { initSketcher, openSketch, sketchKey, sketchNow } = await import('../public/sketcher.js')

const frame = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }
const line = { id: 1, kind: 'line', a: [-10, 0], b: [10, 0] }
initSketcher({ open: async () => {}, solve: async () => ({ sheet: { frame, pieces: [{ ...line }], relations: [], loose: [] } }), show() {}, hide() {}, closed() {} })

const sheet = el('#sk-sheet')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const finger = (type, x, y) => sheet.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y }))
const tap = (x, y) => (finger('down', x, y), finger('up', x, y))
async function hold(x, y) {
  finger('down', x, y)
  await wait(620)
  // The hold opens a frame after its half second (fingers.js); on a busy machine both waits may end at once.
  await wait(20)
  finger('up', x, y)
}
const tool = (key) => sketchKey({ key, target: { tagName: 'BODY' }, preventDefault() {}, stopPropagation() {} })
const drawing = () => sheet.innerHTML.includes('sk-new')

test('a line begun with a tap is seen at once, and a finger held still lets go of it without a mark', async () => {
  await openSketch({ job: 'j', sketch: 's', name: 'S', T: 0.1 })
  tool('l')
  tap(100, 100)
  assert.ok(drawing())
  await hold(200, 150)
  assert.ok(!drawing())
  assert.deepEqual(sketchNow().ops, [])
})

test('a curve drawn with taps is ended by a finger held still, which adds no point to it', async () => {
  await openSketch({ job: 'j', sketch: 's', name: 'S', T: 0.1 })
  tool('u')
  tap(100, 100)
  tap(200, 60)
  tap(300, 100)
  assert.ok(drawing())
  await hold(350, 300)
  assert.ok(!drawing())
  const [op, ...more] = sketchNow().ops
  assert.equal(more.length, 0)
  assert.equal(op.add.entities[0].kind, 'spline')
  assert.equal(op.add.entities[0].pts.length, 3)
  // Windows’ own right click, sent as the finger is up, finds nothing left to end.
  sheet.dispatchEvent(new PointerEvent('contextmenu', { clientX: 350, clientY: 300 }))
  assert.equal(sketchNow().ops.length, 1)
})
