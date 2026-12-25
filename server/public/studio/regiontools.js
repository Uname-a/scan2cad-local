// SPDX-License-Identifier: AGPL-3.0-only
// The selecting tools on Studio's scan (PARITY.md X3): what is drawn over the
// view made into a selection, the way the cleanup page has it (../clean/) — a
// shape adds, with Ctrl + Shift it takes away, and the view moves under every
// tool: Ctrl + drag turns, Shift + drag moves, the wheel and the other buttons
// as always. And Flood: a click takes the face it is on, the wheel changing how
// far a face may bend while the button is held.

import * as THREE from 'three'
import { leftDoes, leftMoves, howOf } from '../mesh/viewmouse.js'
import { addPlace } from '../mesh/stroke.js'
import { mark } from '../i18n.js'
import { fail } from '../ui.js'
import { columns } from './rigid.js'
import { choose, edit, hitAt, now, pickedRegions } from './regions.js'
import { moved } from './scan.js'
import { emit, on, session } from './session.js'
import { picking, viewer } from './view.js'

/** The tools, by name: their words for the strip. */
export const TOOLS = {
  flood: mark('Click a face: all that is joined to it without a crease is selected. Hold the button and turn the wheel for the angle.'),
  brush: mark('Paint over the scan. The wheel zooms; the size is beside this.'),
  rect: mark('Drag a rectangle over what is to be selected.'),
  lasso: mark('Drag a line round what is to be selected.'),
  polygon: mark('Click the corners; a double click ends it, Esc lets it go.'),
  piece: mark('Click a piece: all that hangs together with it is selected.'),
  line: mark('Drag a line across the region picked, or click its corners and double click to end it. What lies behind is split with it. Esc lets it go.'),
}
/** What is held: tool (null: a click picks a region), deg: how far a face may turn from a triangle to the next (Flood), size: the brush's radius, px, through: what lies behind is taken too; done: called with what the brush painted selected, once a stroke ends (the smooth brush, meshform.js); may: whether a stroke can begin, or says why not. */
export const held = { tool: null, deg: 5, size: 24, through: false, done: null, may: null }
export function hold(tool) {
  // The smooth brush stays in the hand until its box is closed.
  if (held.done) return
  held.tool = held.tool === tool ? null : tool
  drop()
  emit('regions')
}
export function setHeld(next) {
  Object.assign(held, next)
  emit('regions')
}

/** What is being drawn: at: places on the canvas, −1 to 1; how: it adds or takes away; flood: the place clicked. */
let draft = null
let cursor = null
let sheet = null

const at = (e) => {
  const r = viewer().canvas.getBoundingClientRect()
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]
}
/** The shape drawn, as the worker finds triangles by it: through the view and to where the scan lies. */
function onScreen(shape, points) {
  const { canvas, onScreen: matrixOf } = viewer()
  const lies = moved()
  return { kind: 'screen', shape, points, matrix: matrixOf(lies ? columns(lies) : null), through: held.through, viewport: [canvas.clientWidth, canvas.clientHeight] }
}

/** Painted as the brush goes: one asked for at a time, what was painted meanwhile with the next. */
let painting = false
async function paint(stroke) {
  if (painting) return
  painting = true
  try {
    while (stroke.wait.length) {
      const parts = stroke.wait.splice(0, 60).map((centre) => ({ kind: 'sphere', centre, radius: stroke.radius }))
      await choose(parts.length > 1 ? { kind: 'many', op: 'or', parts } : parts[0], stroke.how)
    }
  } catch (err) {
    fail(err)
  } finally {
    painting = false
  }
  if (stroke.over) held.done?.()
}
/** Flooded again with the angle as it is now. */
let flooding = null
let again = false
async function flood(f) {
  if (flooding) return void (again = true)
  do {
    again = false
    flooding = choose({ kind: 'flood', point: f.point, deg: held.deg }, f.how, { again: f.done })
    f.done = true
    await flooding.catch(fail)
  } while (again)
  flooding = null
}

function drop() {
  draft = null
  draw()
}
/** The region picked parted along a line, and the line let go; one that parted nothing is drawn again. */
async function split(pts) {
  const some = pickedRegions()
  const got = some.length === 1 ? await edit({ do: 'split', id: some[0].id, line: onScreen('line', pts) }).catch(fail) : true
  if (got && held.tool === 'line') hold('line')
}
function finish() {
  // The double click that ends it has put its place twice.
  const pts = (draft?.at ?? []).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1])
  const { how } = draft
  drop()
  if (held.tool === 'line') return pts.length > 1 ? split(pts) : undefined
  if (pts.length > 2) choose(onScreen('polygon', pts), how).catch(fail)
}

/** The shape in hand over the view, and the brush's size round the pointer. */
function draw() {
  if (!sheet) return
  const c = viewer().canvas
  if (sheet.width !== c.clientWidth || sheet.height !== c.clientHeight) Object.assign(sheet, { width: c.clientWidth, height: c.clientHeight })
  const g = sheet.getContext('2d')
  g.clearRect(0, 0, sheet.width, sheet.height)
  if (!working()) return
  const px = ([x, y]) => [((x + 1) / 2) * sheet.width, ((1 - y) / 2) * sheet.height]
  Object.assign(g, { strokeStyle: '#ff7a00', fillStyle: 'rgba(255,122,0,0.12)', lineWidth: 1.5 })
  if (held.tool === 'brush' && cursor) {
    g.beginPath()
    g.arc(...px(cursor), held.size, 0, 2 * Math.PI)
    g.fill()
    g.stroke()
  }
  if (!draft?.at) return
  let pts = [...draft.at]
  if (held.tool === 'rect') {
    const [a, b] = [pts[0], cursor ?? pts[0]]
    pts = [a, [b[0], a[1]], b, [a[0], b[1]]]
  } else if (cornered() && cursor) pts.push(cursor)
  g.beginPath()
  pts.map(px).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  if (held.tool !== 'line') {
    g.closePath()
    g.fill()
  }
  g.stroke()
  if (cornered()) for (const [x, y] of draft.at.map(px)) g.strokeRect(x - 3, y - 3, 6, 6)
}

/** Drawn by its corners, click by click. */
const cornered = () => held.tool === 'polygon' || held.tool === 'line'

/** Whether a tool is held that works now: the tab open, nothing else asking for a click. */
const working = () => Boolean(now.tab && held.tool && viewer() && session.state && !session.ended && !picking())

/** Esc: the shape in hand let go, then the tool. True where there was one. */
export function letGo() {
  if (!working()) return false
  if (draft?.at?.length) drop()
  else hold(held.tool)
  return true
}

/** Over the view's element el, before its canvas hears of it. */
export function initRegionTools(el) {
  if (!viewer()) return
  const { canvas, controls } = viewer()
  sheet = document.createElement('canvas')
  sheet.className = 'rg-sheet'
  el.append(sheet)
  // Beside the shape the left button moves the view, as on the cleanup page.
  leftMoves(controls, canvas, (e) => {
    const does = working() ? leftDoes(e, true) : 'draw'
    return does === 'draw' ? null : does
  })
  const hear = (what, fn, more = {}) => el.addEventListener(what, fn, { capture: true, ...more })
  const ours = (e) => working() && e.target === canvas && e.isPrimary
  hear('pointerdown', (e) => {
    if (!ours(e) || e.button !== 0 || leftDoes(e, true) !== 'draw') return
    e.stopPropagation()
    if (held.may && !held.may()) return
    if (!cornered()) el.setPointerCapture(e.pointerId)
    const how = held.done ? 'add' : howOf(e)
    const { tool } = held
    if (cornered()) {
      draft ??= { at: [], how }
      draft.at.push(at(e))
      return draw()
    }
    if (tool === 'rect' || tool === 'lasso') return void (draft = { at: [at(e)], how })
    const hit = hitAt(e)
    if (!hit) return
    if (tool === 'piece') return void choose({ kind: 'piece', point: hit.point }, how).catch(fail)
    if (tool === 'flood') return void flood((draft = { flood: true, point: hit.point, how }))
    const per = viewer().camera.mmPerPixel(new THREE.Vector3(...hit.at), canvas.clientHeight)
    draft = { stroke: true, centres: [hit.point], wait: [hit.point], radius: held.size * per, how }
    paint(draft)
  })
  hear('pointermove', (e) => {
    if (!working()) return
    cursor = e.target === canvas || draft ? at(e) : null
    if (!draft) return held.tool === 'brush' ? draw() : undefined
    if (!cornered()) e.stopPropagation()
    if (draft.stroke) {
      const hit = hitAt(e)
      if (hit && addPlace(draft.centres, hit.point, draft.radius) === 'added') {
        draft.wait.push(hit.point)
        paint(draft)
      }
    } else if (held.tool === 'lasso') {
      const last = draft.at.at(-1)
      if (Math.hypot((cursor[0] - last[0]) * canvas.clientWidth, (cursor[1] - last[1]) * canvas.clientHeight) > 6) draft.at.push(cursor)
    }
    draw()
  })
  hear('pointerup', (e) => {
    if (!working() || !draft || held.tool === 'polygon') return
    if (held.tool === 'line') {
      // Dragged: the line from where the button went down to where it was let go.
      const [a, b] = [draft.at.at(-1), at(e)]
      if (draft.at.length === 1 && Math.hypot((a[0] - b[0]) * canvas.clientWidth, (a[1] - b[1]) * canvas.clientHeight) > 12) {
        drop()
        split([a, b])
      }
      return
    }
    e.stopPropagation()
    const { at: pts, how } = draft
    const end = at(e)
    if (draft.stroke) {
      draft.over = true
      if (!painting) held.done?.()
    }
    drop()
    if (held.tool === 'lasso' && pts.length > 2) choose(onScreen('polygon', pts), how).catch(fail)
    if (held.tool === 'rect' && Math.abs(end[0] - pts[0][0]) * canvas.clientWidth > 6 && Math.abs(end[1] - pts[0][1]) * canvas.clientHeight > 6) choose(onScreen('rect', [pts[0], end]), how).catch(fail)
  })
  hear('pointercancel', drop)
  hear('dblclick', (e) => {
    if (!working() || !cornered() || !draft) return
    e.stopPropagation()
    finish()
  })
  hear('wheel', (e) => {
    if (!working() || !draft?.flood) return
    e.stopPropagation()
    e.preventDefault()
    // Finer where the angle is small.
    const by = held.deg < 5 || (held.deg === 5 && e.deltaY > 0) ? 0.5 : held.deg < 15 ? 1 : 2
    held.deg = Math.min(45, Math.max(0.5, held.deg - Math.sign(e.deltaY) * by))
    emit('regions')
    flood(draft)
  }, { passive: false })
  el.addEventListener('pointerleave', () => {
    cursor = null
    draw()
  })
  controls.addEventListener('change', () => {
    // A shape half drawn is of the view it was drawn in.
    if (draft?.at?.length && cornered()) drop()
  })
  on('line', () => held.tool === 'line' || hold('line'))
  for (const what of ['regions', 'shown', 'ended']) on(what, () => (working() ? el.classList.add('rg-held') : (el.classList.remove('rg-held'), draw())))
}

