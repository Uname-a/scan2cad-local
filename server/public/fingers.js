// SPDX-License-Identifier: AGPL-3.0-only
// Fingers and the pen over a view (STUDIO.md W64). One finger is what the
// tool in hand makes of it; a second one down calls that off, without a mark,
// and the fingers move the view until all of them are up: together they pan,
// apart or closer they zoom, turned about each other they turn the view round,
// and three turn it any way. A finger held still opens the menu a right click
// opens. Used by every 3D view (navmouse.js) and the sketch's sheet (sketcher.js).

/** A press held this long, ms, and moved less than this, px, is a long one: as the browser's own. */
const HOLD_MS = 500
const HOLD_SLOP = 10
/** Fingers turned about each other less than this, radians, are a pinch or a pan done by a hand: 8°. */
const TWIST_FROM = (8 * Math.PI) / 180
/** Two fingers nearer than this, px, say nothing sure of how far apart they go, nor of how they turn. */
const NEAR = 24

const middle = (pts) => [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length)

/**
 * What the fingers on a view come to. down(id, x, y): 'one' (the tool's), 'begin' (the second: the tool is called off),
 * 'more'; move(id, x, y) where one is now; step(): what they have moved the view by since the last step { by: [px, px],
 * zoom (over 1: nearer), twist (radians, clockwise on the screen), at: [x, y] the place between them, count }, or null:
 * asked for once a frame, since each finger's move comes on its own, and two going together would seem to turn; up(id): 'end' at the last of several, 'one' where there was only
 * one, or null. Down to one finger again, that one does nothing: several() holds until all are up.
 */
export function fingerTeller() {
  const at = new Map()
  /** Where they were at the last step. */
  let last = []
  let several = false
  // How far the two have turned about each other, before it counts.
  let twisted = 0
  const again = () => {
    twisted = 0
    last = [...at.values()]
  }
  return {
    several: () => several,
    has: (id) => at.has(id),
    ids: () => [...at.keys()],
    down(id, x, y) {
      at.set(id, [x, y])
      again()
      if (at.size === 1) return 'one'
      const first = !several
      several = true
      return first ? 'begin' : 'more'
    },
    move(id, x, y) {
      if (at.has(id)) at.set(id, [x, y])
    },
    step() {
      const [was, now] = [last, [...at.values()]]
      if (!several || now.length < 2 || now.every((p, i) => p === was[i])) return null
      last = now
      const [a, b] = [middle(was), middle(now)]
      const out = { by: [b[0] - a[0], b[1] - a[1]], zoom: 1, twist: 0, at: b, count: now.length }
      if (now.length !== 2) return out
      const span = (p) => [p[1][0] - p[0][0], p[1][1] - p[0][1]]
      const [u, v] = [span(was), span(now)]
      const [l, m] = [Math.hypot(...u), Math.hypot(...v)]
      if (l < NEAR || m < NEAR) return out
      out.zoom = m / l
      const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])
      if (Math.abs(twisted) >= TWIST_FROM) out.twist = turn
      else twisted += turn
      return out
    },
    up(id) {
      if (!at.delete(id)) return null
      again()
      if (at.size) return null
      const ended = several ? 'end' : 'one'
      several = false
      return ended
    },
    clear() {
      at.clear()
      several = false
      again()
    },
  }
}

/** Whether a pen's press, move or release is its eraser end's. */
export const isEraser = (e) => e.pointerType === 'pen' && (e.button === 5 || Boolean((e.buttons ?? 0) & 32))

/** The presses called off here, so that this module's own listeners know them from the browser's. */
const made = new WeakSet()
/** A press under way called off, for whoever has it: as when the system takes the pointer. */
function callOff({ id, target, x, y, type = 'touch' }) {
  const e = new PointerEvent('pointercancel', { pointerId: id, pointerType: type, isPrimary: true, clientX: x, clientY: y, bubbles: true, composed: true })
  made.add(e)
  target.dispatchEvent(e)
}

/**
 * The fingers over el, taken before any listener added to it later: counts(e) says whether a press is on the view (not on
 * a button over it); begin() as the second comes down, move(m) as fingerTeller has it, end() when all are up.
 * While a pen is down, or once one comes, a hand resting on the screen does nothing.
 */
export function takeFingers(el, { counts = () => true, begin = () => {}, move, end = () => {} }) {
  const tell = fingerTeller()
  /** Each finger's press, to call it off by. */
  const presses = new Map()
  /** A hand's, beside a pen. */
  const resting = new Set()
  const pens = new Set()
  const on = (what, fn) => el.addEventListener(what, fn, true)
  const hold = (id) => {
    try {
      el.setPointerCapture(id)
    } catch {
      /* a made-up event, or gone already */
    }
  }
  const drop = () => {
    tell.clear()
    presses.clear()
  }
  let frame = 0
  const step = () => {
    frame = 0
    const m = tell.step()
    if (m) move(m)
  }
  /** What they have moved so far, before one comes or goes. */
  const settle = () => {
    cancelAnimationFrame(frame)
    step()
  }
  on('pointerdown', (e) => {
    if (e.pointerType === 'pen' && counts(e)) {
      pens.add(e.pointerId)
      if (!presses.size) return
      const [several, all] = [tell.several(), [...presses.values()]]
      drop()
      for (const p of all) resting.add(p.id)
      if (several) end()
      else all.forEach(callOff)
      return
    }
    if (e.pointerType !== 'touch') return
    // The first finger of all: none before it is down any more, whatever was missed of them.
    if (e.isPrimary) {
      if (tell.several()) end()
      drop()
      resting.clear()
    }
    if (!counts(e) && !tell.several()) return
    if (pens.size) {
      resting.add(e.pointerId)
      return e.stopImmediatePropagation()
    }
    settle()
    const before = [...presses.values()]
    presses.set(e.pointerId, { id: e.pointerId, target: e.target, x: e.clientX, y: e.clientY })
    const what = tell.down(e.pointerId, e.clientX, e.clientY)
    if (what === 'one') return
    e.stopImmediatePropagation()
    if (what === 'begin') {
      before.forEach(callOff)
      begin()
    }
    for (const id of tell.ids()) hold(id)
  })
  on('pointermove', (e) => {
    if (resting.has(e.pointerId)) return e.stopImmediatePropagation()
    if (!tell.has(e.pointerId)) return
    tell.move(e.pointerId, e.clientX, e.clientY)
    if (!tell.several()) return
    e.stopImmediatePropagation()
    frame ||= requestAnimationFrame(step)
  })
  for (const ended of ['pointerup', 'pointercancel']) {
    on(ended, (e) => {
      if (made.has(e)) return
      if (resting.delete(e.pointerId)) return e.stopImmediatePropagation()
      if (!tell.has(e.pointerId)) return
      if (tell.several()) e.stopImmediatePropagation()
      settle()
      presses.delete(e.pointerId)
      if (tell.up(e.pointerId) === 'end') end()
    })
    // A pen let go of beside the view is up too.
    window.addEventListener(ended, (e) => pens.delete(e.pointerId), true)
  }
}

/** Where a press is the control's own, not the view's. */
const CONTROLS = 'button, a, summary, label, input, select, textarea'

/** open({ clientX, clientY }) at a finger held still on el, where when() allows; what the finger had begun there is called off. */
export function onLongPress(el, open, when = () => true) {
  let press = null
  let timer = 0
  let frame = 0
  // The finger that opened it, until it is up: its release is no click.
  let held = null
  const on = (what, fn) => el.addEventListener(what, fn, true)
  const drop = () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    press = null
  }
  const opens = () => {
    const p = press
    drop()
    if (!p || !when()) return
    callOff(p)
    held = p.id
    open({ clientX: p.x, clientY: p.y })
  }
  on('pointerdown', (e) => {
    drop()
    if (e.pointerType !== 'touch' || !e.isPrimary || e.target.closest?.(CONTROLS)) return
    held = null
    press = { id: e.pointerId, target: e.target, x: e.clientX, y: e.clientY }
    // At the next frame: a view slow to draw may have a move of the finger waiting, which comes before it.
    timer = setTimeout(() => (frame = requestAnimationFrame(opens)), HOLD_MS)
  })
  on('pointermove', (e) => {
    if (e.pointerId === held) return e.stopImmediatePropagation()
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > HOLD_SLOP) drop()
  })
  for (const ended of ['pointerup', 'pointercancel']) {
    on(ended, (e) => {
      drop()
      if (e.pointerId !== held) return
      held = null
      if (!made.has(e)) e.stopImmediatePropagation()
    })
  }
}
