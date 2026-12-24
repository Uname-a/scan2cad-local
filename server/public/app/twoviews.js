// SPDX-License-Identifier: AGPL-3.0-only
// Two versions of a part, or two runs, in two live views (STUDIO.md W57): side
// by side, or one over the other with a line to drag between them. Opened from
// Versions and from "Compare with another run", over the main view, which is
// not touched. One canvas and one camera draw both (twoparts.js says where), so
// they cannot get out of step, and it takes one graphics context, not two; that
// one is given back when the window closes.

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { STLLoader } from '../vendor/three/STLLoader.js'
import { $, api, esc, mmText, state } from './core.js'
import { colourOf, defaultRange, legendGradient, readingGrid, refine, surfaceArea } from '../deviation.js'
import { dateTimeText } from '../format.js'
import { t } from '../i18n.js'
import { lenAsIs, tu } from '../lengths.js'
import { driveByMouse } from '../navmouse.js'
import { keyAction, styleName } from '../navstyles.js'
import { acrossView, holdLine, howTheyLie, oneScale, panes, sideFiles } from '../twoparts.js'
import { cubeFor, standardViews } from '../viewcube.js'

const FOV = 35
/** Each part's own colour, in the plain look and on its tag. */
const COLOURS = { a: '#1f6feb', b: '#e8883a' }

/** The window as it is open: { sides, view, scale }, or null. A load ending after it closed, or was opened again, finds another. */
let now = null
// How it was last looked at, for the next time it opens.
let mode = 'beside'
let look = 'deviation'
let line = 0.5

/** The one 3D view of both: el its element. parts: { a, b }, each { group, mesh }, set by show(). */
function makeView(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setScissorTest(true)
  const canvas = renderer.domElement
  el.prepend(canvas)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100000)
  camera.up.set(0, 0, 1)
  const scenes = {}
  const suns = []
  for (const k of ['a', 'b']) {
    scenes[k] = new THREE.Scene()
    scenes[k].add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    scenes[k].add(sun)
    suns.push(sun)
  }
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  // The wheel zooms at the pointer: across the half it is over, not across the canvas both halves are on.
  const zoomAt = controls._updateZoomParameters
  controls._updateZoomParameters = (x, y) => {
    const r = canvas.getBoundingClientRect()
    zoomAt.call(controls, r.left + acrossView(mode, r.width, x - r.left) * r.width, y)
  }
  let parts = {}
  let gone = false
  let frame = 0
  let cube = null

  const size = () => [el.clientWidth || 1, el.clientHeight || 1]
  function draw() {
    if (gone) return
    const [w, h] = size()
    const at = panes(mode, w, h, line)
    for (const s of suns) s.position.copy(camera.position)
    for (const k of ['a', 'b']) {
      const [vx, vy, vw, vh] = at[k].view
      const [sx, sy, sw, sh] = at[k].shown
      renderer.setViewport(vx, vy, vw, vh)
      renderer.setScissor(sx, sy, sw, sh)
      renderer.render(scenes[k], camera)
    }
    cube?.sync()
  }
  /** The camera's shape as a half of the view, or the whole, has it. */
  function shape() {
    const [w, h] = size()
    renderer.setSize(w, h, false)
    camera.aspect = panes(mode, w, h).aspect
    // Taller than wide, the angle is held across, as in the main view (viewer.js).
    const tall = camera.aspect < 1
    camera.fov = tall ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / camera.aspect)) : FOV
    camera.updateProjectionMatrix()
    draw()
  }
  function fit() {
    views.stop()
    const box = new THREE.Box3()
    for (const p of Object.values(parts)) box.expandByObject(p.group)
    if (box.isEmpty()) return
    const centre = box.getCenter(new THREE.Vector3())
    const far = (box.getSize(new THREE.Vector3()).length() / 2 / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 1.05
    camera.up.set(0, 0, 1)
    camera.position.copy(centre).addScaledVector(new THREE.Vector3(1, -1.4, 0.9).normalize(), far)
    camera.near = far / 100
    camera.far = far * 100
    camera.updateProjectionMatrix()
    controls.target.copy(centre)
    controls.update()
    draw()
  }
  const views = standardViews({ camera, controls, fit, draw })
  cube = cubeFor(el, { camera, controls, fit, draw, views })
  const mouse = driveByMouse(controls, canvas, el, { onPress: () => views.stop(), fit })
  mouse.setStyle(styleName(state?.settings?.ui?.mouseStyle))
  controls.addEventListener('change', draw)
  const sizer = new ResizeObserver(shape)
  sizer.observe(el)
  const loop = () => {
    frame = requestAnimationFrame(loop)
    controls.update()
  }
  loop()

  const dropParts = () => {
    for (const p of Object.values(parts))
      p.group.traverse((o) => {
        o.geometry?.dispose()
        o.material?.dispose()
      })
    parts = {}
  }
  return {
    canvas,
    draw,
    shape,
    fit,
    /** Both parts in, and in view: { a, b }, each { group, mesh }. */
    show(next) {
      parts = next
      for (const k of ['a', 'b']) scenes[k].add(next[k].group)
      shape()
      fit()
    },
    /** The keys' moves (navstyles.js keyAction), as the main view has them (viewer.js nudge). */
    act({ view, fit: whole, turn, pan, zoom, roll }) {
      if (view) return views.view(view)
      if (whole) return fit()
      views.stop()
      if (roll) {
        camera.up.applyAxisAngle(controls.target.clone().sub(camera.position).normalize(), THREE.MathUtils.degToRad(roll)).normalize()
        camera.lookAt(controls.target)
      }
      if (turn) {
        controls._rotateLeft(THREE.MathUtils.degToRad(turn[0]))
        controls._rotateUp(THREE.MathUtils.degToRad(turn[1]))
      }
      if (pan) controls._pan(pan[0], pan[1])
      const was = controls.zoomToCursor
      controls.zoomToCursor = false
      if (zoom === 'in') controls._dollyIn(0.8)
      else if (zoom) controls._dollyOut(0.8)
      controls.update()
      controls.zoomToCursor = was
      draw()
    },
    dispose() {
      gone = true
      cancelAnimationFrame(frame)
      sizer.disconnect()
      cube.dispose()
      views.dispose()
      controls.dispose()
      dropParts()
      renderer.dispose()
      // Given back now, not when the browser next tidies up.
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}

/** A part made to draw from its STL, its readings (x y z d each) at each corner where it has them. */
function makePart(stl, readings, facts, matrix) {
  let geometry = new STLLoader().parse(stl)
  // Written in the scanner's coordinates: back to the run's axes, where its readings are.
  if (facts.toRun) geometry.applyMatrix4(new THREE.Matrix4().set(...facts.toRun))
  let atCorner = null
  let values = null
  if (readings?.length) {
    // Split fine enough to carry the readings' colours, as the main view does (viewer.js readPart).
    const pos = geometry.getAttribute('position').array
    const area = surfaceArea(pos)
    const spacing = Math.sqrt(area / (readings.length / 4))
    const fine = refine(pos, geometry.getAttribute('normal').array, Math.max(2 * spacing, Math.sqrt((2.5 * area) / 350000)))
    geometry.dispose()
    geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(fine.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(fine.normals, 3))
    const radius = 1.6 * spacing
    const grid = readingGrid(readings, radius)
    atCorner = Float32Array.from({ length: fine.positions.length / 3 }, (_, i) => grid.at(fine.positions[3 * i], fine.positions[3 * i + 1], fine.positions[3 * i + 2], radius))
    values = Float32Array.from({ length: readings.length / 4 }, (_, i) => readings[4 * i + 3])
  } else geometry.computeVertexNormals()
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').array.length), 3))
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.65, side: THREE.DoubleSide }))
  const group = new THREE.Group()
  group.add(mesh)
  if (matrix) {
    group.matrixAutoUpdate = false
    group.matrix.set(...matrix)
    group.matrixWorldNeedsUpdate = true
  }
  return { group, mesh, atCorner, values }
}

/** Both in the colours of the look: the deviation's on the one scale (grey where there is no reading), or each its own. */
function paint() {
  const { parts, scale, view } = now
  for (const k of ['a', 'b']) {
    const { mesh, atCorner } = parts[k]
    const col = mesh.geometry.getAttribute('color')
    const own = new THREE.Color(COLOURS[k]).toArray()
    const read = look === 'deviation' && scale
    for (let i = 0; i < col.count; i++) col.setXYZ(i, ...(read ? colourOf(atCorner ? atCorner[i] : NaN, scale.T, scale.R) : own))
    col.needsUpdate = true
  }
  view.draw()
}

/** The buttons, the line, the tags and the scale as the window is now looked at. */
function sync() {
  $('#tv-view').classList.toggle('over', mode === 'over')
  for (const b of document.querySelectorAll('[data-tv-mode]')) b.setAttribute('aria-pressed', String(b.dataset.tvMode === mode))
  const scale = now?.scale ?? null
  $('#tv-look').hidden = !scale
  for (const b of document.querySelectorAll('[data-tv-look]')) b.setAttribute('aria-pressed', String(b.dataset.tvLook === look))
  const el = $('#tv-line')
  el.style.left = mode === 'over' ? `${line * 100}%` : '50%'
  el.setAttribute('aria-valuenow', String(Math.round(line * 100)))
  // Side by side it is only a rule between the two: nothing to stop at with the keyboard.
  el.tabIndex = mode === 'over' ? 0 : -1
  $('#tv-scale').hidden = !(scale && look === 'deviation')
  if (scale) {
    const { T, R } = scale
    $('#tv-bar').style.background = legendGradient(T, R)
    $('#tv-ticks').innerHTML = [-R, -T, T, R].map((v) => `<span style="left:${(((v + R) / (2 * R)) * 100).toFixed(2)}%">${esc(mmText(v))}</span>`).join('')
  }
}

function setMode(next) {
  mode = next
  sync()
  now?.view.shape()
}
function setLine(at) {
  line = holdLine(at)
  sync()
  now?.view.draw()
}

/** Which one a side is, when it was made, and how well it fits. */
function writeTag(k, side, facts) {
  const fit = Number.isFinite(facts.withinT) ? tu('{pct} % within ±{T} mm', { pct: facts.withinT, T: lenAsIs(facts.T) }) : t('Its fit is not known.')
  const el = $(`#tv-tag-${k}`)
  el.style.setProperty('--tv', COLOURS[k])
  el.innerHTML = `<b>${esc(side.title)}</b> <span class="dim small">${esc(facts.finished ? dateTimeText(facts.finished) : '')}</span><br>${esc(fit)}`
}

/** What must be said of the two: how they lie to each other, and what the colours cannot say. */
function noteOf(facts, lie, scale) {
  const say = []
  if (lie.kind === 'other') say.push(t('These two were not built on the same scan, or it was read in other units. Each is shown in its own axes, so where one lies against the other says nothing.'))
  if (lie.kind === 'unknown') say.push(t('Whether these two lie in the same axes is not known. Each is shown in its own.'))
  if (lie.kind === 'moved') say.push(t('The two were built in different axes. The second is turned to the first here, by the scan they share.'))
  if (scale && !scale.sameT) say.push(tu('They were held to different tolerances. The colours of both use the tighter, ±{T} mm.', { T: lenAsIs(scale.T) }))
  if (!facts.a.readings || !facts.b.readings) say.push(scale ? t('One of them has no readings against the scan kept, so it is grey.') : t('Neither has readings against the scan kept, so there are no deviation colours.'))
  return say.join(' ')
}

const bytes = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(t('A part’s file could not be read. Close this and open it again.'))
  return r.arrayBuffer()
}

/** Open the window on two parts: sides [first, second], each { job, n: 'now' or a version's number, title }. */
export async function openTwo([a, b]) {
  close()
  const mine = (now = { view: null, parts: null, scale: null })
  const dlg = $('#tv-dlg')
  for (const k of ['a', 'b']) $(`#tv-tag-${k}`).hidden = true
  $('#tv-note').hidden = true
  $('#tv-say').textContent = t('Loading the two parts…')
  sync()
  if (!dlg.open) dlg.showModal()
  try {
    const facts = {}
    ;[facts.a, facts.b] = await Promise.all([a, b].map((s) => api(sideFiles(s).facts)))
    const files = [sideFiles(a, facts.a), sideFiles(b, facts.b)]
    const got = await Promise.all(files.flatMap((f) => [bytes(f.part), f.readings ? bytes(f.readings) : null]))
    if (now !== mine) return
    const lie = howTheyLie(facts.a, facts.b)
    const floats = (x) => (x ? new Float32Array(x) : null)
    const view = (mine.view = makeView($('#tv-view')))
    view.canvas.addEventListener('webglcontextlost', () => {
      if (now === mine) $('#tv-say').textContent = t('The graphics driver stopped this view. Close it and open it again.')
    })
    mine.parts = { a: makePart(got[0], floats(got[1]), facts.a, null), b: makePart(got[2], floats(got[3]), facts.b, lie.matrix) }
    mine.scale = oneScale({ values: mine.parts.a.values, T: facts.a.T }, { values: mine.parts.b.values, T: facts.b.T }, defaultRange)
    view.show(mine.parts)
    writeTag('a', a, facts.a)
    writeTag('b', b, facts.b)
    for (const k of ['a', 'b']) $(`#tv-tag-${k}`).hidden = false
    const note = noteOf(facts, lie, mine.scale)
    $('#tv-note').textContent = note
    $('#tv-note').hidden = !note
    $('#tv-say').textContent = ''
    sync()
    paint()
  } catch (err) {
    if (now === mine) $('#tv-say').textContent = err.message
  }
}

/** The view and its graphics context let go; the main view was never touched. */
function close() {
  now?.view?.dispose()
  now = null
}

$('#tv-dlg').addEventListener('close', close)
$('#tv-fit').onclick = () => now?.view?.fit()
for (const b of document.querySelectorAll('[data-tv-mode]')) b.onclick = () => setMode(b.dataset.tvMode)
for (const b of document.querySelectorAll('[data-tv-look]'))
  b.onclick = () => {
    look = b.dataset.tvLook
    sync()
    if (now?.parts) paint()
  }

// The line dragged, or moved with the arrow keys.
{
  const el = $('#tv-line')
  let held = null
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || mode !== 'over') return
    held = e.pointerId
    try {
      el.setPointerCapture(held)
    } catch {
      /* a made-up event */
    }
    e.preventDefault()
    el.focus()
  })
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held) return
    const r = $('#tv-view').getBoundingClientRect()
    setLine((e.clientX - r.left) / r.width)
  })
  for (const ended of ['pointerup', 'pointercancel']) el.addEventListener(ended, () => (held = null))
  el.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -0.02, ArrowDown: -0.02, ArrowRight: 0.02, ArrowUp: 0.02 }[e.key]
    const to = { Home: 0, End: 1 }[e.key]
    if ((by === undefined && to === undefined) || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    e.stopPropagation()
    setLine(to ?? line + by)
  })
}

// The view keys, as the main view's (app/view.js): of the CAD program chosen in Settings.
let chord = { key: '', at: 0 }
$('#tv-dlg').addEventListener('keydown', (e) => {
  if (!now?.parts || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
  const act = keyAction(styleName(state?.settings?.ui?.mouseStyle), e, performance.now() - chord.at < 1500 ? chord.key : '')
  chord = act?.chord ? { key: act.chord, at: performance.now() } : { key: '', at: 0 }
  if (!act) return
  e.preventDefault()
  if (!act.chord) now.view.act(act)
})
