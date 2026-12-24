// SPDX-License-Identifier: AGPL-3.0-only
// The mouse moving a three.js view as a CAD program does (navstyles.js), for
// every 3D view the app has (viewer.js, app/markerview.js): OrbitControls does
// the moving, but which drag turns, pans or zooms is decided here, from the
// buttons and keys held, and asked again as they change mid-drag (so FreeCAD's
// middle + left chord turns). Two fingers move it whatever tool is in hand
// (fingers.js).

import { takeFingers } from './fingers.js'
import { DEFAULT_STYLE, dragAction, styleName, styleOf } from './navstyles.js'

/**
 * controls: the view's OrbitControls; canvas: its renderer's canvas; el: the element round it (the wheel is turned
 * round there, before OrbitControls reads it). onPress: called at each press (a tween stopped); fit: the view's fit,
 * for a double-click of the wheel. Returns { setStyle(name) }; until it is called, the default style's drags.
 */
export function driveByMouse(controls, canvas, el, { onPress = () => {}, fit = () => {} } = {}) {
  let style = DEFAULT_STYLE
  controls.mouseButtons = { LEFT: null, MIDDLE: null, RIGHT: null }
  const STATES = { turn: 0, zoom: 1, pan: 2 }
  let dragging = null
  // A drag begun over the view (moves with buttons held from elsewhere are not one).
  let pressed = false
  const startDrag = (action, e) => {
    dragging = action
    if (action === 'turn') controls._handleMouseDownRotate(e)
    else if (action === 'pan') controls._handleMouseDownPan(e)
    else if (action === 'zoom') controls._handleMouseDownDolly(e)
    controls.state = action ? STATES[action] : -1
  }
  let lastMiddle = { t: 0, x: 0, y: 0 }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return
    onPress()
    // A double-click of the wheel fits (Fusion, SolidWorks).
    if (e.button === 1) {
      const now = performance.now()
      if (styleOf(style).wheelDoubleClickFits && now - lastMiddle.t < 400 && Math.hypot(e.clientX - lastMiddle.x, e.clientY - lastMiddle.y) < 6) {
        lastMiddle = { t: 0, x: 0, y: 0 }
        startDrag(null, e)
        fit()
        return
      }
      lastMiddle = { t: now, x: e.clientX, y: e.clientY }
    }
    pressed = true
    startDrag(dragAction(style, e), e)
  })
  // Fingers: two pan it together, zoom it apart about the place between them, turn it round as they turn; three turn it
  // any way. By OrbitControls' own ways in, as its one finger is.
  takeFingers(el, {
    counts: (e) => e.target === canvas,
    begin() {
      onPress()
      controls.dispatchEvent({ type: 'start' })
    },
    move({ by, zoom, twist, at, count }) {
      if (!controls.enabled) return
      if (count > 2) {
        const angle = (2 * Math.PI * controls.rotateSpeed) / canvas.clientHeight
        controls._rotateLeft(by[0] * angle)
        controls._rotateUp(by[1] * angle)
        controls.update()
        return
      }
      controls._pan(by[0], by[1])
      // The part turns with the fingers: seen from below, the other way round.
      const { position, up } = controls.object
      if (twist) controls._rotateLeft(position.clone().sub(controls.target).dot(up) < 0 ? twist : -twist)
      // About the place between them in every mouse style.
      const atPointer = controls.zoomToCursor
      controls.zoomToCursor = true
      if (zoom !== 1) {
        controls._dollyOut(zoom)
        controls._updateZoomParameters(at[0], at[1])
      }
      controls.update()
      controls.zoomToCursor = atPointer
    },
    end: () => controls.dispatchEvent({ type: 'end' }),
  })
  // The middle button over the view moves it: not the browser's autoscroll,
  // which also swallows the next press (so a double-click never came).
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault()
  })
  // A button pressed or let go while another is held comes as a move.
  canvas.addEventListener('pointermove', (e) => {
    if (!pressed || e.pointerType === 'touch' || !e.buttons) return
    const action = dragAction(style, e)
    if (action !== dragging) startDrag(action, e)
  })
  for (const ended of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(ended, () => {
      pressed = false
      dragging = null
    })
  }
  // SolidWorks: the wheel rolled away from you zooms out. The wheel turned
  // round before OrbitControls reads it.
  const flipped = new WeakSet()
  el.addEventListener(
    'wheel',
    (e) => {
      if (flipped.has(e) || !styleOf(style).wheelAwayZoomsOut || e.target !== canvas) return
      e.preventDefault()
      e.stopPropagation()
      const turned = new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: -e.deltaY, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey, bubbles: true, cancelable: true })
      flipped.add(turned)
      canvas.dispatchEvent(turned)
    },
    { capture: true, passive: false },
  )

  /** The mouse as the named CAD program's (navstyles.js MOUSE_STYLES). */
  function setStyle(name) {
    style = styleName(name)
    controls.zoomToCursor = styleOf(style).zoomAtPointer
    // Where the right button does nothing, its menu is not offered over the
    // view either (FreeCAD's middle + right chord turns).
    canvas.oncontextmenu = style === 'scan2cad' ? null : (e) => e.preventDefault()
  }

  return { setStyle }
}
