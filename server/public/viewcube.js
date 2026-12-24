// SPDX-License-Identifier: AGPL-3.0-only
// The cube in a 3D view's corner (STUDIO.md W2): it turns as the part does, its
// faces named; a click on one looks at the part from that side, a drag on it
// turns the part, the house beside it is the home view. Drawn by the page
// itself (six buttons turned in space by the stylesheet), so a view needs no
// second graphics context for it.
//
// standardViews is the camera's side of it: the standard views, turned to
// smoothly, the same for every 3D view of the app (viewer.js; cubeFor for the
// others). Where each view looks from is navstyles.js VIEWS: Z up, the front
// seen from −Y.

import { t } from './i18n.js'
import { iconEl } from './icons.js'
import { VIEWS } from './navstyles.js'

/** The cube's faces, each with its name and what it does in the page's language. */
export const FACES = [
  { name: 'front', label: () => t('Front'), title: () => t('Look at the front') },
  { name: 'back', label: () => t('Back'), title: () => t('Look at the back') },
  { name: 'right', label: () => t('Right'), title: () => t('Look at the right side') },
  { name: 'left', label: () => t('Left'), title: () => t('Look at the left side') },
  { name: 'top', label: () => t('Top'), title: () => t('Look from above') },
  { name: 'bottom', label: () => t('Bottom'), title: () => t('Look from below') },
]
/** A press that moves this far, px, is a drag, not a click on a face. */
const DRAG = 4
/** How far a drag on the cube turns the part: degrees to a pixel, so that the cube goes about as far as the pointer. */
const TURN = 0.9

/**
 * The cube's turn on the screen for a camera, as a stylesheet's matrix. The front face lies in the page's own plane, so
 * the page's axes stand for the part's thus: right is X, down is −Z, toward the person is −Y.
 */
function turnOf(camera) {
  camera.updateMatrixWorld()
  const e = camera.matrixWorld.elements
  // Where an axis of the part's points on the screen: along the camera's right, up and back; the page's down is up turned round.
  const across = (k) => [e[k], -e[4 + k], e[8 + k]]
  const x = across(0)
  const y = across(2).map((v) => -v)
  const z = across(1).map((v) => -v)
  return `matrix3d(${[...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1].map((v) => +v.toFixed(5)).join(',')})`
}

/**
 * A small cube in a 3D view's corner that turns as the view does. host: a positioned element over the view.
 * onView(name): a face was clicked, name one of 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right'.
 * onHome(): the home button was clicked (the isometric view, fitted). onTurn(dx, dy): the cube was dragged by so many px.
 * Returns { el, sync(camera), dispose() }: call sync with the view's camera whenever it has moved.
 */
export function createViewCube(host, { onView = () => {}, onHome = () => {}, onTurn = () => {} } = {}) {
  const el = document.createElement('div')
  el.className = 'vcube'
  el.setAttribute('role', 'group')
  el.setAttribute('aria-label', t('Turn the view'))
  const home = document.createElement('button')
  home.type = 'button'
  home.className = 'vcube-home'
  home.title = t('Home view: the whole part, seen from the front, the right and above')
  home.setAttribute('aria-label', t('Home view'))
  home.append(iconEl('home', { size: 16 }))
  home.onclick = () => onHome()
  const room = document.createElement('div')
  room.className = 'vcube-room'
  const body = document.createElement('div')
  body.className = 'vcube-body'
  // A face turned away cannot be seen; the keyboard still gets to it, and its name is said here.
  const said = document.createElement('span')
  said.className = 'vcube-said'
  said.setAttribute('aria-hidden', 'true')
  for (const f of FACES) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `vcube-face ${f.name}`
    b.dataset.view = f.name
    b.textContent = f.label()
    b.title = f.title()
    b.onclick = () => onView(f.name)
    b.onfocus = () => (said.textContent = f.label())
    b.onblur = () => (said.textContent = '')
    body.append(b)
  }
  room.append(body)
  el.append(home, room, said)
  host.append(el)

  // A drag begun on the cube, followed wherever the pointer goes until it is let go.
  let press = null
  let dragged = false
  const move = (e) => {
    if (!press || e.pointerId !== press.id) return
    if (!press.on) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG) return
      press.on = dragged = true
      room.classList.add('dragging')
      // Held from here on: the view under the pointer neither lights nor picks what the drag passes over.
      try {
        room.setPointerCapture(press.id)
      } catch {
        /* a made-up event */
      }
    }
    const [dx, dy] = [e.clientX - press.x, e.clientY - press.y]
    press.x = e.clientX
    press.y = e.clientY
    if (dx || dy) onTurn(dx, dy)
  }
  const up = (e) => {
    if (!press || e.pointerId !== press.id) return
    press = null
    room.classList.remove('dragging')
    for (const [what, fn] of listening) window.removeEventListener(what, fn, true)
  }
  const listening = [
    ['pointermove', move],
    ['pointerup', up],
    ['pointercancel', up],
  ]
  room.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || press) return
    dragged = false
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false }
    for (const [what, fn] of listening) window.addEventListener(what, fn, true)
  })
  // The click a drag ends in is not one on a face. One by the keyboard (detail 0) always is.
  room.addEventListener(
    'click',
    (e) => {
      if (!dragged || e.detail === 0) return
      dragged = false
      e.stopPropagation()
      e.preventDefault()
    },
    true,
  )

  let now = ''
  return {
    el,
    sync(camera) {
      const next = turnOf(camera)
      if (next === now) return
      now = next
      // Each face turned on its own (style.css), not the box they are in: a box seen edge-on takes no clicks for what is in it.
      body.style.setProperty('--turn', next)
    },
    dispose() {
      if (press) up({ pointerId: press.id })
      el.remove()
    },
  }
}

/**
 * The standard views of a three.js camera on OrbitControls, Z up, turned to over a fifth of a second. fit(): the view's
 * own fit, done at once: it says what is looked at and from how far. draw(): draws the view, where it does not draw
 * every frame on its own. Returns { view(name), toPoint(point, dir, far), turn(dx, dy), stop(), dispose() }: name is one of navstyles.js VIEWS or
 * 'back' (its 'rear'); toPoint looks at a point from the way dir, so far off; turn takes the px of a drag, the part following it; stop leaves a turn under way where it is.
 */
export function standardViews({ camera, controls, fit, draw = () => {} }) {
  let tween = 0
  const stop = () => {
    cancelAnimationFrame(tween)
    tween = 0
  }
  // The person's own hand on the view goes before a turn under way.
  const canvas = controls.domElement
  canvas?.addEventListener('pointerdown', stop)
  canvas?.addEventListener('wheel', stop, { passive: true })

  /** Where the camera is from what it looks at: how far, its angle down from straight above, and round Z. */
  const place = () => {
    const [x, y, z] = ['x', 'y', 'z'].map((k) => camera.position[k] - controls.target[k])
    const far = Math.hypot(x, y, z) || 1
    return { far, down: Math.acos(Math.min(1, Math.max(-1, z / far))), round: Math.atan2(y, x) }
  }
  function view(name) {
    const dir = VIEWS[name === 'back' ? 'rear' : name]
    if (!dir) return
    stop()
    const target0 = controls.target.clone()
    const from = place()
    fit()
    camera.up.set(0, 0, 1) // a roll undone
    go(target0, from, controls.target.clone(), place().far, dir)
  }
  function toPoint(point, dir, far) {
    stop()
    camera.up.set(0, 0, 1)
    // Straight down or up, the camera's up stays Z, as the top and the bottom view have it.
    go(controls.target.clone(), place(), controls.target.clone().set(...point), far, Math.hypot(dir[0], dir[1]) < 1e-4 ? [0, -1e-4, dir[2]] : dir)
  }
  /** Over a fifth of a second to look at target1 from the way dir, so far off. */
  function go(target0, from, target1, far, dir) {
    const length = Math.hypot(...dir)
    const to = { far, down: Math.acos(dir[2] / length), round: Math.atan2(dir[1], dir[0]) }
    // Round the shorter way.
    const round = Math.atan2(Math.sin(to.round - from.round), Math.cos(to.round - from.round))
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches
    const t0 = performance.now()
    const step = () => {
      const k = quick ? 1 : Math.min(1, (performance.now() - t0) / 200)
      const e = k * k * (3 - 2 * k)
      const at = { far: from.far + (to.far - from.far) * e, down: from.down + (to.down - from.down) * e, round: from.round + round * e }
      controls.target.lerpVectors(target0, target1, e)
      const flat = at.far * Math.sin(at.down)
      camera.position.set(controls.target.x + flat * Math.cos(at.round), controls.target.y + flat * Math.sin(at.round), controls.target.z + at.far * Math.cos(at.down))
      controls.update()
      draw()
      tween = k < 1 ? requestAnimationFrame(step) : 0
    }
    step()
  }
  function turn(dx, dy) {
    stop()
    // As a drag of the view's own: OrbitControls' way in, as navmouse.js and viewer.js take it.
    controls._rotateLeft((dx * TURN * Math.PI) / 180)
    controls._rotateUp((dy * TURN * Math.PI) / 180)
    controls.update()
    draw()
  }
  return {
    view,
    toPoint,
    turn,
    stop,
    dispose() {
      stop()
      canvas?.removeEventListener('pointerdown', stop)
      canvas?.removeEventListener('wheel', stop)
    },
  }
}

/**
 * The cube tied to a three.js camera and OrbitControls: views by name (Z up as the part's view), home, turning. fit():
 * the view's own fit, done at once. draw(): draws the view, where it does not draw every frame on its own. views: its
 * standardViews, where the view has made them already.
 * Returns the cube, { el, sync(), view(name), toPoint(point, dir, far), dispose() }: call its sync() after each draw;
 * view turns to a standard view, for the view's own keys; toPoint as standardViews has it.
 */
export function cubeFor(host, { camera, controls, fit, draw, views = null }) {
  const own = views ?? standardViews({ camera, controls, fit, draw })
  const cube = createViewCube(host, { onView: own.view, onHome: () => own.view('iso'), onTurn: own.turn })
  cube.sync(camera)
  return {
    el: cube.el,
    sync: () => cube.sync(camera),
    view: own.view,
    toPoint: own.toPoint,
    dispose() {
      if (!views) own.dispose()
      cube.dispose()
    },
  }
}
