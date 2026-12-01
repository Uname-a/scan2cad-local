// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The "Clean the scan" workspace (CLEANUP.md K1, K3, K4): a cleanup job's
// cloud in a 3D view of its own, with what the scan can be coloured by (its
// colour, height, which scan, how far apart its points lie, how rough), a
// rectangle, lasso and polygon to select with — seen only or through — sent
// to the service as their shape and camera and applied there to every point,
// a cutting plane moved and turned by a gizmo, two panes side by side to pick
// matching points in two scans, and the list of steps: each switched off,
// moved, taken out, undone. The view holds an even sample of the cloud and,
// zoomed in, loads the points of the place it looks at.

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { TransformControls } from '../vendor/three/TransformControls.js'
import { $, api, esc } from '../app/core.js'
import { t, tn } from '../i18n.js'
import { fail } from '../ui.js'
import { spanOf } from './attrs.js'

/** How many points the view holds: an even sample of a larger cloud. */
const SAMPLE = 600_000
/** Each scan's colour when coloured by scan. */
const PALETTE = [[0.95, 0.6, 0.2], [0.3, 0.6, 0.95], [0.45, 0.8, 0.4], [0.85, 0.4, 0.75], [0.95, 0.85, 0.3], [0.4, 0.85, 0.85], [0.9, 0.35, 0.35], [0.65, 0.65, 0.65]]
const PICKED = [1, 0.42, 0]
const GREY = [0.72, 0.72, 0.74]

let job = null
let view = null
/** The points shown: { count, total, positions, colors, scan, bounds }, and the box they were loaded for (null: the whole). */
let sample = null
let sampleBox = null
let sel = null
let selMask = null
let selCount = 0
let tool = 'orbit'
let colourBy = 'colour'
let attrs = null
let worker = null
let loading = 0
const main = { el: null }
const other = { el: null }
let plane = null
let split = false
const pairs = { a: [], b: [] }

const fmt = (n) => Number(n).toLocaleString()

// ---------------------------------------------------------------- panes

function makePane(p, el) {
  p.el = el
  p.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true })
  p.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  p.renderer.localClippingEnabled = true
  el.prepend(p.renderer.domElement)
  p.scene = new THREE.Scene()
  p.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1e6)
  p.camera.up.set(0, 0, 1)
  p.controls = new OrbitControls(p.camera, p.renderer.domElement)
  p.controls.enableDamping = true
  p.layers = []
  p.marks = new THREE.Group()
  p.scene.add(p.marks)
  const axes = new THREE.AxesHelper(10)
  p.axes = axes
  p.scene.add(axes)
  new ResizeObserver(() => size(p)).observe(el)
  size(p)
}

function size(p) {
  const w = Math.max(1, p.el.clientWidth)
  const h = Math.max(1, p.el.clientHeight)
  p.renderer.setSize(w, h, false)
  p.camera.aspect = w / h
  p.camera.updateProjectionMatrix()
  const draw = $('#cl-draw')
  if (p === main && draw) {
    draw.width = w
    draw.height = h
  }
}

function frame() {
  if (!job || $('#d-clean').hidden) return requestAnimationFrame(frame)
  for (const p of split ? [main, other] : [main]) {
    if (!p.renderer) continue
    p.controls.update()
    p.renderer.render(p.scene, p.camera)
  }
  requestAnimationFrame(frame)
}

/** The camera turned to see the box whole, from the front and above. */
function fit(p, b) {
  const c = new THREE.Vector3(...b.min.map((v, a) => (v + b.max[a]) / 2))
  const r = Math.max(1, Math.hypot(...b.size) / 2)
  const d = r / Math.sin((p.camera.fov * Math.PI) / 360)
  p.camera.position.copy(c).add(new THREE.Vector3(0.6, -1, 0.7).normalize().multiplyScalar(d))
  p.camera.near = d / 1000
  p.camera.far = d * 20
  p.camera.updateProjectionMatrix()
  p.controls.target.copy(c)
  p.axes.scale.setScalar(r / 4)
}

// ---------------------------------------------------------------- points

/** The points as the service packs them (cleanjobs.js packPoints). */
function unpack(buf) {
  const dv = new DataView(buf)
  const count = dv.getUint32(0, true)
  const total = dv.getUint32(4, true)
  const flags = dv.getUint32(8, true)
  let o = 12
  const positions = new Float32Array(buf, o, count * 3)
  o += count * 12
  let colors = null
  if (flags & 1) {
    colors = new Uint8Array(buf, o, count * 3)
    o += (count * 3 + 3) & ~3
  }
  const scan = flags & 2 ? new Uint8Array(buf, o, count) : null
  return { count, total, positions, colors, scan }
}

async function loadPoints(box = null) {
  const ticket = ++loading
  const q = new URLSearchParams({ max_points: String(SAMPLE) })
  if (box) {
    q.set('min', box.min.join(','))
    q.set('max', box.max.join(','))
  }
  const res = await fetch(`/api/jobs/${job.id}/clean/points?${q}`)
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
  const got = unpack(await res.arrayBuffer())
  if (ticket !== loading) return false
  sample = got
  sampleBox = box
  attrs = null
  selMask = null
  if (sel) await preview()
  build()
  return true
}

/** Each scan's points as a layer of its own (shown or hidden, and in a pane of its own side by side). */
function build() {
  for (const p of [main, other]) {
    if (!p.scene) continue
    for (const l of p.layers) {
      p.scene.remove(l.points)
      l.points.geometry.dispose()
    }
    p.layers = []
  }
  const scans = view.scans.length
  const per = Array.from({ length: Math.max(1, scans) }, () => [])
  for (let i = 0; i < sample.count; i++) per[sample.scan ? sample.scan[i] : 0]?.push(i)
  const mat = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true })
  per.forEach((list, k) => {
    if (!list.length) return
    const idx = Uint32Array.from(list)
    const pos = new Float32Array(idx.length * 3)
    for (let j = 0; j < idx.length; j++) pos.set(sample.positions.subarray(3 * idx[j], 3 * idx[j] + 3), 3 * j)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(idx.length * 3), 3))
    for (const p of [main, other]) {
      if (!p.scene) continue
      const points = new THREE.Points(g, mat)
      p.scene.add(points)
      p.layers.push({ k, idx, points })
    }
  })
  main.material = mat
  clip()
  showScans()
  paint()
}

/** Each point's colour as the view is coloured, then the selection over it. */
function paint() {
  if (!sample) return
  const base = baseColours()
  for (const p of [main, other]) {
    for (const l of p.layers ?? []) {
      const c = l.points.geometry.getAttribute('color')
      for (let j = 0; j < l.idx.length; j++) {
        const i = l.idx[j]
        const picked = selMask && i < selMask.length && selMask[i]
        c.array[3 * j] = picked ? PICKED[0] : base[3 * i]
        c.array[3 * j + 1] = picked ? PICKED[1] : base[3 * i + 1]
        c.array[3 * j + 2] = picked ? PICKED[2] : base[3 * i + 2]
      }
      c.needsUpdate = true
      l.points.visible = split ? l.k === Number((p === main ? $('#cl-pane-a') : $('#cl-pane-b')).value) : view.scans.find((s) => s.k === l.k)?.visible !== false
    }
  }
  status()
}

/** A blue → green → yellow → red scale, 0 … 1. */
function ramp(x, out, o) {
  const v = Math.max(0, Math.min(1, x))
  out[o] = v < 0.5 ? 0.1 : Math.min(1, (v - 0.5) * 2.2 + 0.1)
  out[o + 1] = v < 0.5 ? 0.35 + v * 1.2 : 1 - (v - 0.5) * 1.6
  out[o + 2] = v < 0.5 ? 1 - v * 1.8 : 0.1
}

function baseColours() {
  const n = sample.count
  const out = new Float32Array(n * 3)
  const values = colourBy === 'spacing' ? attrs?.spacing : colourBy === 'roughness' ? attrs?.roughness : null
  if ((colourBy === 'spacing' || colourBy === 'roughness') && !values) {
    workAttrs()
    for (let i = 0; i < n * 3; i++) out[i] = GREY[i % 3]
    return out
  }
  const [lo, hi] = values ? spanOf(values) : colourBy === 'height' ? [view.current.bounds.min[2], view.current.bounds.max[2]] : [0, 1]
  for (let i = 0; i < n; i++) {
    if (colourBy === 'colour') {
      if (sample.colors) for (let a = 0; a < 3; a++) out[3 * i + a] = sample.colors[3 * i + a] / 255
      else out.set(GREY, 3 * i)
    } else if (colourBy === 'scan') out.set(PALETTE[(sample.scan?.[i] ?? 0) % PALETTE.length], 3 * i)
    else if (colourBy === 'height') ramp((sample.positions[3 * i + 2] - lo) / (hi - lo || 1), out, 3 * i)
    else if (Number.isFinite(values[i])) ramp((values[i] - lo) / (hi - lo), out, 3 * i)
    else out.set(GREY, 3 * i)
  }
  legend(lo, hi)
  return out
}

function legend(lo, hi) {
  const el = $('#cl-legend')
  const mm = (v) => `${Number(v.toPrecision(3))} mm`
  el.textContent =
    colourBy === 'height'
      ? t('Blue low, red high: {lo} to {hi}.', { lo: mm(lo), hi: mm(hi) })
      : colourBy === 'spacing'
        ? t('How far apart the points lie: blue close ({lo}), red far ({hi}). Thin or doubled places stand out.', { lo: mm(lo), hi: mm(hi) })
        : colourBy === 'roughness'
          ? t('How rough the surface is: blue smooth ({lo}), red rough ({hi}). Noise and loose bits stand out.', { lo: mm(lo), hi: mm(hi) })
          : colourBy === 'scan'
            ? t('Each scan in a colour of its own.')
            : sample?.colors
              ? ''
              : t('This scan has no colour of its own.')
}

/** Spacing and roughness worked out on the sample, in a worker; painted when they come. */
function workAttrs() {
  if (worker?.busy === sample) return
  worker ??= Object.assign(new Worker(new URL('./attrs.worker.js', import.meta.url), { type: 'module' }), { busy: null })
  const mine = sample
  worker.busy = mine
  $('#cl-legend').textContent = t('Working it out on {n} points…', { n: fmt(mine.count) })
  worker.onmessage = (e) => {
    worker.busy = null
    if (mine !== sample) return
    if (e.data.error) return fail(e.data.error)
    attrs = { spacing: e.data.spacing, roughness: e.data.roughness }
    paint()
  }
  worker.postMessage({ positions: mine.positions.slice(), count: mine.count })
}

function status() {
  const s = []
  if (sample) s.push(sampleBox ? t('{n} of the {total} points here', { n: fmt(sample.count), total: fmt(sample.total) }) : sample.count < sample.total ? t('{n} of {total} points shown', { n: fmt(sample.count), total: fmt(sample.total) }) : tn(sample.total, '{n} point', '{n} points', { n: fmt(sample.total) }))
  if (sel) s.push(tn(selCount, '{n} selected', '{n} selected', { n: fmt(selCount) }))
  if (split) s.push(t('Pairs picked: {a} and {b}', { a: pairs.a.length, b: pairs.b.length }))
  $('#cl-status').textContent = s.join(' · ')
  for (const id of ['#cl-delete', '#cl-keep', '#cl-invert', '#cl-clear']) $(id).disabled = !sel
}

// ---------------------------------------------------------------- selecting

/** Where on screen, in normalised device coordinates, a pointer is. */
function ndc(e) {
  const r = main.el.getBoundingClientRect()
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]
}

function screenSelection(shape, points) {
  const m = new THREE.Matrix4().multiplyMatrices(main.camera.projectionMatrix, main.camera.matrixWorldInverse)
  return { kind: 'screen', shape, points, matrix: [...m.elements], through: $('#cl-through').checked, viewport: [main.el.clientWidth, main.el.clientHeight] }
}

/** The selection made so far, joined with a new one: replace, add (shift) or take away (ctrl). */
function compose(next, how) {
  if (!sel || how === 'replace') return next
  if (how === 'add') return { kind: 'many', op: 'or', parts: [sel, next] }
  return { kind: 'many', op: 'and', parts: [sel, { ...next, invert: !next.invert }] }
}

async function choose(next, how) {
  sel = compose(next, how)
  await preview()
}

/** The selection measured over every point by the service; the sample's points it takes marked. */
async function preview() {
  if (!sel) {
    selMask = null
    selCount = 0
    return paint()
  }
  try {
    const r = await api(`/api/jobs/${job.id}/clean/select`, { method: 'POST', body: JSON.stringify({ selection: sel, first: sample.count, box: sampleBox }) })
    selMask = Uint8Array.from(atob(r.first), (c) => c.charCodeAt(0))
    selCount = r.count
  } catch (err) {
    sel = null
    selMask = null
    fail(err)
  }
  paint()
}

function clearSelection() {
  sel = null
  selMask = null
  selCount = 0
  paint()
}

/** The drawing over the view: a rectangle dragged, a lasso drawn, a polygon clicked corner by corner. */
const drawing = { pts: [], start: null, how: 'replace' }

function drawShape(cursor = null) {
  const c = $('#cl-draw')
  const g = c.getContext('2d')
  g.clearRect(0, 0, c.width, c.height)
  const px = ([x, y]) => [((x + 1) / 2) * c.width, ((1 - y) / 2) * c.height]
  g.strokeStyle = '#ff7a00'
  g.fillStyle = 'rgba(255,122,0,0.12)'
  g.lineWidth = 1.5
  if (tool === 'rect' && drawing.start && cursor) {
    const [a, b] = [px(drawing.start), px(cursor)]
    g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1])
    g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1])
    return
  }
  const pts = cursor ? [...drawing.pts, cursor] : drawing.pts
  if (pts.length < 2) return
  g.beginPath()
  pts.map(px).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fill()
  g.stroke()
}

const howOf = (e) => (e.shiftKey ? 'add' : e.ctrlKey || e.metaKey || e.altKey ? 'remove' : 'replace')

function finishPolygon() {
  const pts = drawing.pts
  drawing.pts = []
  drawShape()
  if (pts.length >= 3) choose(screenSelection('polygon', pts), drawing.how)
}

function initDrawing() {
  const c = $('#cl-draw')
  c.addEventListener('pointerdown', (e) => {
    if (tool === 'orbit' || split) return
    c.setPointerCapture(e.pointerId)
    const p = ndc(e)
    drawing.how = howOf(e)
    if (tool === 'polygon') {
      drawing.pts.push(p)
      return drawShape(p)
    }
    drawing.start = p
    drawing.pts = [p]
  })
  c.addEventListener('pointermove', (e) => {
    if (tool === 'orbit' || split) return
    const p = ndc(e)
    if (tool === 'polygon') return drawing.pts.length && drawShape(p)
    if (!drawing.start) return
    if (tool === 'lasso') {
      const last = drawing.pts.at(-1)
      if (Math.hypot((p[0] - last[0]) * c.width, (p[1] - last[1]) * c.height) > 6) drawing.pts.push(p)
    }
    drawShape(p)
  })
  c.addEventListener('pointerup', (e) => {
    if (tool === 'orbit' || tool === 'polygon' || !drawing.start || split) return
    const p = ndc(e)
    const start = drawing.start
    const pts = drawing.pts
    drawing.start = null
    drawing.pts = []
    drawShape()
    if (tool === 'rect' && Math.abs(p[0] - start[0]) * c.width > 6 && Math.abs(p[1] - start[1]) * c.height > 6) choose(screenSelection('rect', [start, p]), drawing.how)
    if (tool === 'lasso' && pts.length >= 3) choose(screenSelection('polygon', pts), drawing.how)
  })
  c.addEventListener('dblclick', () => tool === 'polygon' && finishPolygon())
}

function setTool(name) {
  tool = name
  for (const b of document.querySelectorAll('[data-cl-tool]')) b.setAttribute('aria-pressed', String(b.dataset.clTool === name))
  const drawn = name !== 'orbit' && !split
  $('#cl-draw').classList.toggle('on', drawn)
  main.controls.enabled = !drawn
  drawing.pts = []
  drawing.start = null
  drawShape()
}

// ---------------------------------------------------------------- the cutting plane

/** The plane shown, its gizmo, and the view cut by it: what is behind its arrow is hidden. */
function togglePlane() {
  if (plane) {
    main.scene.remove(plane.mesh, plane.gizmo.getHelper())
    plane.gizmo.detach()
    plane.gizmo.dispose()
    plane = null
  } else {
    const b = view.current.bounds
    const r = Math.max(1, Math.hypot(...b.size))
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r, r), new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }))
    mesh.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), r / 6, 0xff7a00))
    mesh.position.set(...b.min.map((v, a) => (v + b.max[a]) / 2))
    const gizmo = new TransformControls(main.camera, main.renderer.domElement)
    gizmo.attach(mesh)
    gizmo.addEventListener('dragging-changed', (e) => (main.controls.enabled = !e.value && tool === 'orbit'))
    gizmo.addEventListener('objectChange', clip)
    main.scene.add(mesh, gizmo.getHelper())
    plane = { mesh, gizmo, cut: new THREE.Plane() }
  }
  $('#cl-plane').setAttribute('aria-pressed', String(Boolean(plane)))
  $('#cl-plane-acts').hidden = !plane
  clip()
}

/** The plane as it stands: { point, normal } (the side its arrow points to is kept). */
function planeNow() {
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(plane.mesh.quaternion).normalize()
  return { point: plane.mesh.position.toArray(), normal: n.toArray() }
}

function clip() {
  if (!main.material) return
  if (plane && $('#cl-cut').checked) {
    const { point, normal } = planeNow()
    plane.cut.setFromNormalAndCoplanarPoint(new THREE.Vector3(...normal), new THREE.Vector3(...point))
    main.material.clippingPlanes = [plane.cut]
  } else main.material.clippingPlanes = []
  main.material.needsUpdate = true
}

// ---------------------------------------------------------------- two panes

function toggleSplit() {
  split = !split
  $('#cl-split').setAttribute('aria-pressed', String(split))
  $('#cl-view-b').hidden = !split
  $('#cl-pairs').hidden = !split
  if (split && !other.renderer) {
    makePane(other, $('#cl-view-b'))
    other.renderer.domElement.addEventListener('pointerdown', (e) => pickStart(other, e))
    other.renderer.domElement.addEventListener('pointerup', (e) => pickEnd(other, e))
    build()
  }
  const opts = view.scans.map((s) => `<option value="${s.k}">${esc(s.name)}</option>`).join('')
  $('#cl-pane-a').innerHTML = opts
  $('#cl-pane-b').innerHTML = opts
  if (view.scans.length > 1) $('#cl-pane-b').value = String(view.scans[1].k)
  if (split) {
    fit(other, view.current.bounds)
    size(main)
    size(other)
  }
  setTool(split ? 'orbit' : tool)
  paint()
}

/** A click (not a drag) in a pane picks the scan's point under it: the next pair's point there. */
const downAt = new Map()
function pickStart(p, e) {
  downAt.set(p, [e.clientX, e.clientY])
}
function pickEnd(p, e) {
  const d = downAt.get(p)
  if (!split || !d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 4) return
  const r = p.renderer.domElement.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  const spacing = view.scans[0]?.spacing || 0.5
  ray.params.Points.threshold = spacing * 2
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), p.camera)
  const hits = ray.intersectObjects(p.layers.filter((l) => l.points.visible).map((l) => l.points)).sort((a, b) => a.distanceToRay - b.distanceToRay || a.distance - b.distance)
  if (!hits.length) return
  const list = p === main ? pairs.a : pairs.b
  list.push(hits[0].point.toArray())
  const dot = new THREE.Mesh(new THREE.SphereGeometry(spacing * 2.5, 12, 8), new THREE.MeshBasicMaterial({ color: PALETTE[(list.length - 1) % PALETTE.length].map((v) => Math.round(v * 255)).reduce((s, v) => s * 256 + v, 0), depthTest: false }))
  dot.position.copy(hits[0].point)
  dot.renderOrder = 3
  p.marks.add(dot)
  status()
}

function clearPairs() {
  pairs.a = []
  pairs.b = []
  for (const p of [main, other]) p.marks?.clear()
  status()
}

// ---------------------------------------------------------------- the list

const opWords = (s) => (s.params?.note ? s.params.note : s.op === 'keep' ? t('Keep only the selection') : s.params?.selection?.kind === 'plane' ? t('Delete beyond a plane') : t('Delete the selection'))
const byWords = { app: () => t('by the app'), person: () => t('by you'), ai: () => t('by the AI model') }

function showSteps() {
  const did = new Map((view.current?.steps ?? []).map((s) => [s.id, s]))
  $('#cl-steps').innerHTML = view.steps.length
    ? view.steps
        .map((s, i) => {
          const d = did.get(s.id)
          const what = !s.enabled ? t('off') : d?.error ? t('not applied: {why}', { why: d.error }) : d ? t('−{n} points', { n: fmt(d.did?.removed ?? d.before - d.after) }) : ''
          return `<li data-step="${esc(s.id)}" class="${s.enabled ? '' : 'off'}"><label><input type="checkbox" data-on ${s.enabled ? 'checked' : ''}> <span>${esc(opWords(s))}</span></label> <span class="dim small">${esc(what)}<span class="eng"> · ${esc(byWords[s.by]?.() ?? '')}</span></span> <span class="clean-step-acts eng"><button type="button" class="icon" data-up ${i ? '' : 'disabled'} title="${esc(t('Earlier'))}">↑</button><button type="button" class="icon" data-down ${i < view.steps.length - 1 ? '' : 'disabled'} title="${esc(t('Later'))}">↓</button></span><button type="button" class="icon" data-remove title="${esc(t('Take this step out'))}">×</button></li>`
        })
        .join('')
    : `<li class="dim small">${esc(t('No steps yet: select what is not the part, then Delete.'))}</li>`
  $('#cl-undo').disabled = !view.canUndo
  $('#cl-redo').disabled = !view.canRedo
  $('#cl-lists').innerHTML = view.saved.map((s) => `<option>${esc(s.name)}</option>`).join('')
  $('#cl-use-list').disabled = !view.saved.length
  const out = job.outputs?.find?.((f) => /_clean\.ply$/i.test(f))
  $('#cl-save').hidden = !out
  if (out) $('#cl-save').href = `/api/jobs/${job.id}/out/${encodeURIComponent(out)}`
}

function showScans() {
  $('#cl-scans').innerHTML = view.scans
    .map((s) => {
      const c = PALETTE[s.k % PALETTE.length].map((v) => Math.round(v * 255)).join(',')
      return `<li><label><input type="checkbox" data-scan="${s.k}" ${s.visible !== false ? 'checked' : ''}> <i class="swatch" style="background:rgb(${c})"></i> ${esc(s.name)}</label> <span class="dim small">${esc(tn(s.count, '{n} point', '{n} points', { n: fmt(s.count) }))}${s.colors ? '' : ` · ${esc(t('no colour'))}`}</span></li>`
    })
    .join('')
}

/** The list changed on the service: shown, and the points loaded again where they changed. */
async function changed(promise) {
  try {
    const before = JSON.stringify([view.steps, view.current?.count])
    view = await promise
    showSteps()
    clearSelection()
    if (JSON.stringify([view.steps, view.current?.count]) !== before) await loadPoints(sampleBox)
  } catch (err) {
    fail(err)
  }
}

const post = (part, body = {}) => api(`/api/jobs/${job.id}/clean/${part}`, { method: 'POST', body: JSON.stringify(body) })

function addStep(op, params) {
  return changed(post('steps', { op, params }))
}

// ---------------------------------------------------------------- more detail where the view looks

let detailTimer = null
function maybeDetail() {
  clearTimeout(detailTimer)
  detailTimer = setTimeout(() => {
    if (!sample || split) return
    const b = view.current.bounds
    const whole = Math.max(...b.size)
    const d = main.camera.position.distanceTo(main.controls.target)
    const half = d * Math.tan((main.camera.fov * Math.PI) / 360) * Math.max(1, main.camera.aspect) * 1.15
    const small = 2 * half < whole * 0.4 && sample.total > SAMPLE
    if (small) {
      const t0 = main.controls.target
      const box = { min: [t0.x - half, t0.y - half, t0.z - half].map((v, a) => Math.max(v, b.min[a])), max: [t0.x + half, t0.y + half, t0.z + half].map((v, a) => Math.min(v, b.max[a])) }
      const same = sampleBox && box.min.every((v, a) => Math.abs(v - sampleBox.min[a]) < half * 0.25) && box.max.every((v, a) => Math.abs(v - sampleBox.max[a]) < half * 0.25)
      if (!same) loadPoints(box).catch(fail)
    } else if (sampleBox) loadPoints(null).catch(fail)
  }, 600)
}

// ---------------------------------------------------------------- the workspace

let ready = false
function init() {
  if (ready) return
  ready = true
  makePane(main, $('#cl-view'))
  initDrawing()
  main.renderer.domElement.addEventListener('pointerdown', (e) => pickStart(main, e))
  main.renderer.domElement.addEventListener('pointerup', (e) => pickEnd(main, e))
  main.controls.addEventListener('end', maybeDetail)
  requestAnimationFrame(frame)
  for (const b of document.querySelectorAll('[data-cl-tool]')) b.onclick = () => setTool(b.dataset.clTool)
  $('#cl-colour').onchange = () => {
    colourBy = $('#cl-colour').value
    paint()
  }
  $('#cl-delete').onclick = () => sel && addStep('delete', { selection: sel })
  $('#cl-keep').onclick = () => sel && addStep('keep', { selection: sel })
  $('#cl-invert').onclick = () => sel && ((sel = { ...sel, invert: !sel.invert }), preview())
  $('#cl-clear').onclick = clearSelection
  $('#cl-plane').onclick = togglePlane
  $('#cl-cut').onchange = clip
  $('#cl-plane-turn').onclick = () => plane && plane.gizmo.setMode(plane.gizmo.mode === 'rotate' ? 'translate' : 'rotate')
  $('#cl-plane-flip').onclick = () => {
    if (!plane) return
    plane.mesh.rotateX(Math.PI)
    clip()
  }
  // What the plane hides goes: the side away from its arrow.
  $('#cl-plane-del').onclick = () => {
    if (!plane) return
    const { point, normal } = planeNow()
    addStep('delete', { selection: { kind: 'plane', point, normal: normal.map((v) => -v) } })
  }
  $('#cl-split').onclick = toggleSplit
  $('#cl-pane-a').onchange = paint
  $('#cl-pane-b').onchange = paint
  $('#cl-pairs-clear').onclick = clearPairs
  $('#cl-undo').onclick = () => changed(post('undo'))
  $('#cl-redo').onclick = () => changed(post('redo'))
  $('#cl-keep-list').onclick = () => changed(post('lists', { name: $('#cl-list-name').value }))
  $('#cl-use-list').onclick = () => $('#cl-lists').value && changed(post(`lists/${encodeURIComponent($('#cl-lists').value)}`))
  $('#cl-whole').onclick = () => {
    fit(main, view.current.bounds)
    if (sampleBox) loadPoints(null).catch(fail)
  }
  $('#cl-scans').onchange = (e) => {
    const k = Number(e.target.dataset.scan)
    const s = view.scans.find((x) => x.k === k)
    if (!s) return
    s.visible = e.target.checked
    paint()
    api(`/api/jobs/${job.id}/clean/scans/${k}`, { method: 'PATCH', body: JSON.stringify({ visible: s.visible }) }).catch(fail)
  }
  $('#cl-steps').onclick = (e) => {
    const li = e.target.closest('[data-step]')
    if (!li) return
    const id = li.dataset.step
    const at = view.steps.findIndex((s) => s.id === id)
    if (e.target.matches('[data-remove]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'DELETE' }))
    else if (e.target.matches('[data-up]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ move: true, before: view.steps[at - 1]?.id ?? null }) }))
    else if (e.target.matches('[data-down]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ move: true, before: view.steps[at + 2]?.id ?? null }) }))
  }
  $('#cl-steps').onchange = (e) => {
    const li = e.target.closest('[data-step]')
    if (li && e.target.matches('[data-on]')) changed(api(`/api/jobs/${job.id}/clean/steps/${li.dataset.step}`, { method: 'PATCH', body: JSON.stringify({ enabled: e.target.checked }) }))
  }
  // Revo Scan's keys, where they mean the same here.
  document.addEventListener('keydown', (e) => {
    if (!job || $('#d-clean').hidden || e.target.closest?.('input, select, textarea, [contenteditable]')) return
    const k = e.key.toLowerCase()
    const ctrl = e.ctrlKey || e.metaKey
    let done = true
    if (ctrl && e.shiftKey && k === 'i') $('#cl-invert').click()
    else if (ctrl && e.shiftKey && k === 't') $('#cl-through').click()
    else if (ctrl && k === 'z') !$('#cl-undo').disabled && $('#cl-undo').click()
    else if (ctrl && k === 'y') !$('#cl-redo').disabled && $('#cl-redo').click()
    else if (ctrl) done = false
    else if (k === 'v') setTool('orbit')
    else if (k === 'm') setTool('rect')
    else if (k === 'u') setTool('lasso')
    else if (k === 'l') setTool('polygon')
    else if (k === 'c') togglePlane()
    else if (k === 'enter' && tool === 'polygon') finishPolygon()
    else if (k === 'escape') {
      if (drawing.pts.length) {
        drawing.pts = []
        drawShape()
      } else clearSelection()
    } else if ((k === 'delete' || k === 'backspace') && sel) $('#cl-delete').click()
    else done = false
    if (done) e.preventDefault()
  })
}

/** The workspace shown for a cleanup job (and the part's own view hidden), or put away for any other. */
export async function showClean(j) {
  const box = $('#d-clean')
  const isClean = j?.purpose === 'clean'
  box.hidden = !isClean
  if (!isClean) {
    job = null
    return
  }
  const fresh = job?.id !== j.id || job?.finished !== j.finished
  job = j
  const busy = ['queued', 'running'].includes(j.status)
  $('#cl-busy').hidden = !busy
  $('#cl-main').hidden = busy
  if (busy || !fresh) return
  init()
  try {
    view = await api(`/api/jobs/${j.id}/clean`)
    if (job?.id !== j.id) return
    if (!view.ready) {
      $('#cl-busy').hidden = false
      $('#cl-main').hidden = true
      $('#cl-busy').textContent = t('Its scans are not read yet: build it to read them.')
      return
    }
    sel = null
    clearPairs()
    showSteps()
    await loadPoints(null)
    fit(main, view.current.bounds)
  } catch (err) {
    fail(err)
  }
}
