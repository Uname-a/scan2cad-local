// SPDX-License-Identifier: AGPL-3.0-only
// A scan's frames left out or put back by hand (CAPTURE.md Y119), Revo Scan's
// "Key Frames Edit": the scanner's path drawn over the scan's points, a dot a
// frame where its camera was, coloured by what fusion will do with it (as
// saved, placed again or left out by the check, left out or put back by
// hand). Frames are picked on the path (a click; Shift and a click for every
// frame between), with the slider through the scan in time, or by typing a
// stretch of numbers, then left out or put back. The choice is the service's,
// kept for the project (bridge.js, POST /api/scanners/<brand>/hand); the next
// fusion takes it with the check's steps ticked. A place marked on the scan's points is fused finer than the
// rest (Y21, finer.js). three.js as the marker view
// has it (markerview.js), turned with the mouse as the CAD program chosen.

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { driveByMouse } from '../navmouse.js'
import { $, api, esc } from './core.js'
import { t, tn } from '../i18n.js'
import { fail } from '../ui.js'
import { mouseStyle } from './view.js'
import { MAX_PLACES, placeWords, placesOf, pointAt } from './finer.js'
import { tu } from '../lengths.js'

/** What fusion does with a frame, its colour and its words; in the order the key lists them. */
const KINDS = {
  saved: { colour: '#1c7ed6', say: () => t('Fused as saved') },
  placed: { colour: '#7048e8', say: () => t('Placed again by the check') },
  checkOut: { colour: '#f08c00', say: () => t('Left out by the check') },
  handOut: { colour: '#e03131', say: () => t('Left out by hand') },
  kept: { colour: '#2f9e44', say: () => t('Put back by hand') },
}
const PICKED = '#fab005'
const LIGHT = new THREE.Vector3(0.35, -0.45, 0.82).normalize()
/** How near the pointer a frame's dot must be to be picked, in pixels. */
const REACH = 10

let view = null
const number = (n) => new Intl.NumberFormat(document.documentElement.lang || undefined).format(n)

/** The dialog's view, made on first use and kept. */
function makeView() {
  const el = $('#fp-view')
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.prepend(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100000)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  const group = new THREE.Group()
  scene.add(group)
  const v = { el, renderer, scene, camera, controls, group, frame: 0 }
  v.mouse = driveByMouse(controls, renderer.domElement, el, { fit: () => fit(v) })
  const size = () => {
    const w = el.clientWidth || 1
    const h = el.clientHeight || 1
    renderer.setSize(w, h, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(size).observe(el)
  size()
  const tick = () => {
    if (!$('#fp-dlg').open) {
      v.frame = 0
      return
    }
    v.frame = requestAnimationFrame(tick)
    controls.update()
    renderer.render(scene, camera)
  }
  v.start = () => {
    if (!v.frame) v.frame = requestAnimationFrame(tick)
  }
  // A click (not a drag) picks the frame nearest it; Shift and a click, every frame from the last picked to it.
  let down = null
  renderer.domElement.addEventListener('pointerdown', (e) => {
    down = e.button === 0 ? { x: e.clientX, y: e.clientY, at: performance.now() } : null
  })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || performance.now() - down.at > 600) return
    if (v.marking) return markAt(v, e)
    const k = nearest(v, e)
    if (k >= 0) pickAt(v, k, { extend: e.shiftKey })
  })
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons || v.marking) return
    const k = nearest(v, e)
    renderer.domElement.style.cursor = k >= 0 ? 'pointer' : ''
    $('#fp-say').textContent = k >= 0 ? t('Frame {n}', { n: v.path[k][0] }) : ''
  })
  return v
}

/** The index in the path of the frame whose dot is nearest the pointer, within REACH pixels; -1 for none. */
function nearest(v, e) {
  if (!v.path?.length) return -1
  const r = v.renderer.domElement.getBoundingClientRect()
  const x = e.clientX - r.left
  const y = e.clientY - r.top
  const p = new THREE.Vector3()
  let best = -1
  let bd = REACH * REACH
  for (const [k, f] of v.path.entries()) {
    p.set(f[1], f[2], f[3]).project(v.camera)
    if (p.z > 1) continue
    const d = (((p.x + 1) / 2) * r.width - x) ** 2 + (((1 - p.y) / 2) * r.height - y) ** 2
    if (d < bd) {
      bd = d
      best = k
    }
  }
  return best
}

/** Everything of the last project shown taken away. */
function clear(v) {
  for (const o of [...v.group.children]) {
    o.traverse((x) => {
      x.geometry?.dispose()
      x.material?.dispose()
    })
    v.group.remove(o)
  }
  v.dots = null
  v.picks = null
  v.points = null
  v.balls = null
}

/** Marking a place on or off: while on, a click is on the scan, not on a frame. */
function setMarking(v, on) {
  v.marking = on
  $('#fp-fine').setAttribute('aria-pressed', String(on))
  v.renderer.domElement.style.cursor = on ? 'crosshair' : ''
  $('#fp-say').textContent = on ? t('Click the scan where it is to be finer.') : ''
  if (on) fit(v)
}

/** The scan's point under a click made the middle of a place fused finer. */
function markAt(v, e) {
  const pos = v.points?.geometry.getAttribute('position')
  if (!pos) return
  const r = v.renderer.domElement.getBoundingClientRect()
  const p = new THREE.Vector3()
  const k = pointAt(pos.count, (i) => (p.fromBufferAttribute(pos, i).project(v.camera), p.z > 1 ? null : { x: ((p.x + 1) / 2) * r.width, y: ((1 - p.y) / 2) * r.height, depth: p.z }), e.clientX - r.left, e.clientY - r.top)
  if (k < 0) return
  if (v.fine.places.length >= MAX_PLACES) return fail(new Error(t('{n} places at most.', { n: MAX_PLACES })))
  const reach = Number($('#fp-fine-r').value)
  if (!(reach > 0 && reach <= 200)) return fail(new Error(tu('How far round the point: up to 200 mm.')))
  v.fine.places.push({ at: [0, 1, 2].map((a) => Number(pos.array[3 * k + a].toFixed(3))), r: reach })
  setMarking(v, false)
  drawFine(v)
  v.onFine()
}

/** The places marked finer: a clear ball round each, and the list with a way to take each off. */
function drawFine(v) {
  if (v.balls) {
    v.balls.traverse((x) => {
      x.geometry?.dispose()
      x.material?.dispose()
    })
    v.group.remove(v.balls)
  }
  v.balls = new THREE.Group()
  for (const { at, r } of v.fine.places) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), new THREE.MeshBasicMaterial({ color: KINDS.placed.colour, transparent: true, opacity: 0.25, depthWrite: false }))
    ball.position.set(...at)
    v.balls.add(ball)
  }
  v.group.add(v.balls)
  $('#fp-fine-list').innerHTML = v.fine.places.map((p, i) => `<li>${esc(placeWords(v.fine, p))} <button type="button" class="link small" data-fine="${i}">${esc(t('Take off'))}</button></li>`).join('')
}

/** The scan's points (x, y, z then normals, float32, as the bridge sends them) in grey, shaded by a light from above. */
function pointsOf(buf, count) {
  const all = new Float32Array(buf)
  const n = count || all.length / 6
  const pos = all.subarray(0, 3 * n)
  const nor = all.subarray(3 * n, 6 * n)
  const col = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const has = nor[3 * i] || nor[3 * i + 1] || nor[3 * i + 2]
    const g = has ? 0.45 + 0.35 * Math.abs(nor[3 * i] * LIGHT.x + nor[3 * i + 1] * LIGHT.y + nor[3 * i + 2] * LIGHT.z) : 0.7
    col.fill(g, 3 * i, 3 * i + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingBox()
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true }))
}

/** How far the camera stands for a span to fill the view across its narrower side. */
const away = (v, span) => span / 2 / (Math.tan((v.camera.fov * Math.PI) / 360) * Math.min(1, v.camera.aspect))

/** Everything in view: the scan and the scanner's path, or while a place is marked the scan alone; from the front and above. */
function fit(v) {
  const box = (v.marking && v.points?.geometry.boundingBox) || v.box
  if (!box || box.isEmpty()) return
  const c = box.getCenter(new THREE.Vector3())
  const span = box.getSize(new THREE.Vector3()).length() || 100
  const d = away(v, span) * 1.05
  v.controls.target.copy(c)
  v.camera.position.copy(c).add(new THREE.Vector3(0.45, -0.75, 0.5).normalize().multiplyScalar(d))
  v.camera.near = Math.max(0.05, d / 2000)
  v.camera.far = d * 50
  v.camera.updateProjectionMatrix()
}

/** Each frame's kind (KINDS), by the check's steps ticked and the hand choice. */
function kindsOf(v) {
  const range = (list) => {
    const s = new Set()
    for (const [a, b] of list ?? []) for (let id = a; id <= b; id++) s.add(id)
    return s
  }
  const out = range(v.hand.out)
  const kept = range(v.hand.kept)
  const checkOut = new Set()
  const placed = new Set()
  for (const s of v.steps) {
    if (v.off.has(s.id)) continue
    for (const id of s.frames ?? []) (s.kind === 'leave-out' ? checkOut : placed).add(id)
  }
  return v.path.map(([id]) => (out.has(id) ? 'handOut' : kept.has(id) ? 'kept' : checkOut.has(id) ? 'checkOut' : placed.has(id) ? 'placed' : 'saved'))
}

/** The dots coloured again, the picked ones drawn over them, and the counts said. */
function recolour(v) {
  const kinds = kindsOf(v)
  const col = v.dots.geometry.getAttribute('color')
  const c = new THREE.Color()
  kinds.forEach((k, i) => {
    c.set(KINDS[k].colour)
    col.setXYZ(i, c.r, c.g, c.b)
  })
  col.needsUpdate = true
  // The frames picked, larger, with a line to the middle of what each saw.
  if (v.picks) {
    v.picks.traverse((x) => {
      x.geometry?.dispose()
      x.material?.dispose()
    })
    v.group.remove(v.picks)
  }
  const sel = picked(v)
  v.picks = new THREE.Group()
  if (sel.length) {
    const at = sel.map((k) => new THREE.Vector3(v.path[k][1], v.path[k][2], v.path[k][3]))
    const dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(at), new THREE.PointsMaterial({ color: PICKED, size: 11, sizeAttenuation: false, depthTest: false, transparent: true }))
    const rays = sel.length <= 400 ? sel.flatMap((k) => [new THREE.Vector3(v.path[k][1], v.path[k][2], v.path[k][3]), new THREE.Vector3(v.path[k][4], v.path[k][5], v.path[k][6])]) : []
    v.picks.add(dots)
    if (rays.length) v.picks.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rays), new THREE.LineBasicMaterial({ color: PICKED, transparent: true, opacity: 0.5 })))
    dots.renderOrder = 4
  }
  v.group.add(v.picks)
  $('#fp-key').innerHTML = Object.entries(KINDS)
    .map(([k, d]) => `<span><i style="background:${d.colour}"></i>${esc(d.say())} (${number(kinds.filter((x) => x === k).length)})</span>`)
    .join('') + `<span><i style="background:${PICKED}"></i>${esc(t('Picked'))} (${number(sel.length)})</span>`
  sayPicked(v, sel)
  sayHand(v)
}

/** The path's indices picked: every frame whose number lies in the stretch typed. */
function picked(v) {
  const a = Number($('#fp-from').value)
  const b = Number($('#fp-to').value)
  if ($('#fp-from').value === '' || !Number.isFinite(a)) return []
  const lo = Math.min(a, Number.isFinite(b) && $('#fp-to').value !== '' ? b : a)
  const hi = Math.max(a, Number.isFinite(b) && $('#fp-to').value !== '' ? b : a)
  const out = []
  v.path.forEach((f, k) => {
    if (f[0] >= lo && f[0] <= hi) out.push(k)
  })
  return out
}

function sayPicked(v, sel) {
  $('#fp-leave').disabled = $('#fp-back').disabled = !sel.length
  $('#fp-picked').textContent = sel.length ? tn(sel.length, '{n} frame picked, from {first} to {last}.', '{n} frames picked, from {first} to {last}.', { n: number(sel.length), first: v.path[sel[0]][0], last: v.path[sel.at(-1)][0] }) : t('No frame picked.')
}

/** The hand choice in words: the stretches left out, and those put back against the check. */
function sayHand(v) {
  const list = (s) => s.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ')
  const h = v.hand
  const parts = []
  if (h.left) parts.push(tn(h.left, '{n} frame left out by hand: {list}.', '{n} frames left out by hand: {list}.', { n: number(h.left), list: list(h.out) }))
  if (h.back) parts.push(tn(h.back, '{n} frame the check leaves out put back: {list}.', '{n} frames the check leaves out put back: {list}.', { n: number(h.back), list: list(h.kept) }))
  $('#fp-hand').textContent = parts.length ? parts.join(' ') : t('No frame left out or put back by hand.')
  $('#fp-clear').hidden = !parts.length
}

/** Frame k of the path picked, alone or (extend) with every frame from the last picked to it; the slider follows. */
function pickAt(v, k, { extend = false } = {}) {
  const id = v.path[k][0]
  if (extend && $('#fp-from').value !== '') {
    $('#fp-to').value = String(id)
  } else {
    $('#fp-from').value = String(id)
    $('#fp-to').value = String(id)
  }
  $('#fp-slide').value = String(k)
  recolour(v)
}

/** The scanner's path: a thin line through the cameras in order, and a dot a frame. */
function pathOf(path) {
  const pts = path.map((f) => new THREE.Vector3(f[1], f[2], f[3]))
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x868e96, transparent: true, opacity: 0.6 }))
  const geo = new THREE.BufferGeometry().setFromPoints(pts)
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * pts.length), 3))
  const dots = new THREE.Points(geo, new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true }))
  return { line, dots }
}

/**
 * The frames of scan s's project shown along the scanner's path to be left out or put back by hand. check: the
 * bridge's check view (its path, steps and hand); off: the step ids unticked; onChange(hand): told each time the
 * choice changes, with the bridge's hand view. onFine(): told each time the places to
 * fuse finer (finer.js) change; marking: opened to mark one.
 */
export async function showFrames(s, check, { off = new Set(), onChange = () => {}, onFine = () => {}, marking = false } = {}) {
  const dlg = $('#fp-dlg')
  $('#fp-title').textContent = t('The frames of {name}', { name: s.project.name })
  $('#fp-say').textContent = ''
  dlg.showModal()
  view ??= makeView()
  const v = view
  v.mouse.setStyle(mouseStyle())
  clear(v)
  v.s = s
  v.path = check.path ?? []
  v.steps = check.steps ?? []
  v.off = off
  v.hand = check.hand ?? { out: [], kept: [], left: 0, back: 0 }
  v.onChange = onChange
  v.onFine = onFine
  v.fine = placesOf(`${s.addon}/${s.project.id}`, s.spacing)
  $('#fp-fine-mm').value = String(v.fine.spacing)
  setMarking(v, false)
  drawFine(v)
  const { line, dots } = pathOf(v.path)
  v.dots = dots
  v.group.add(line, dots)
  v.box = new THREE.Box3().setFromPoints(v.path.flatMap((f) => [new THREE.Vector3(f[1], f[2], f[3]), new THREE.Vector3(f[4], f[5], f[6])]))
  const first = v.path[0]?.[0] ?? 0
  const last = v.path.at(-1)?.[0] ?? 0
  for (const el of [$('#fp-from'), $('#fp-to')]) {
    el.min = String(first)
    el.max = String(last)
    el.value = ''
  }
  $('#fp-slide').max = String(Math.max(0, v.path.length - 1))
  $('#fp-slide').value = '0'
  $('#fp-span').textContent = t('Frames {first} to {last}, {n} with points.', { first, last, n: number(v.path.length) })
  recolour(v)
  fit(v)
  v.start()
  const want = `${s.addon}/${s.project.id}/${s.rel}`
  v.want = want
  $('#fp-say').textContent = t("Reading the scan’s points…")
  try {
    const res = await fetch(`/api/scanners/${encodeURIComponent(s.addon)}/points/${encodeURIComponent(s.project.id)}?rel=${encodeURIComponent(s.rel)}`)
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
    const count = Number(res.headers.get('X-Count'))
    const buf = await res.arrayBuffer()
    if (v.want !== want) return
    const pts = pointsOf(buf, count)
    v.group.add(pts)
    v.points = pts
    v.box = v.box.clone().union(pts.geometry.boundingBox)
    fit(v)
    $('#fp-say').textContent = ''
    if (marking) setMarking(v, true)
  } catch (err) {
    if (v.want !== want) return
    $('#fp-say').textContent = ''
    fail(err)
  }
}

/** The choice changed at the service: { leave } or { back } the stretch picked, or { clear: true }. */
async function change(body) {
  const v = view
  if (!v?.s) return
  for (const b of [$('#fp-leave'), $('#fp-back'), $('#fp-clear')]) b.disabled = true
  try {
    v.hand = await api(`/api/scanners/${encodeURIComponent(v.s.addon)}/hand`, { method: 'POST', body: JSON.stringify({ project: v.s.project.id, ...body }) })
    v.onChange(v.hand)
  } catch (err) {
    fail(err)
  } finally {
    $('#fp-clear').disabled = false
    recolour(v)
  }
}

const stretch = () => {
  const sel = view ? picked(view) : []
  return sel.length ? [[view.path[sel[0]][0], view.path[sel.at(-1)][0]]] : null
}
$('#fp-leave').onclick = () => {
  const s = stretch()
  if (s) change({ leave: s })
}
$('#fp-back').onclick = () => {
  const s = stretch()
  if (s) change({ back: s })
}
$('#fp-clear').onclick = () => change({ clear: true })
$('#fp-from').oninput = $('#fp-to').oninput = () => view && recolour(view)
$('#fp-slide').oninput = (e) => view?.path.length && pickAt(view, Number($('#fp-slide').value), { extend: e.shiftKey || $('#fp-slide').dataset.shift === '1' })
// Shift held while the slider moves stretches the pick (an input event carries no keys).
$('#fp-slide').onpointerdown = (e) => ($('#fp-slide').dataset.shift = e.shiftKey ? '1' : '')
$('#fp-slide').onkeydown = (e) => ($('#fp-slide').dataset.shift = e.shiftKey ? '1' : '')
$('#fp-fine').onclick = () => view && setMarking(view, !view.marking)
$('#fp-fine-mm').onchange = () => {
  const mm = Number($('#fp-fine-mm').value)
  if (!view?.fine) return
  if (mm >= 0.05 && mm <= 10) view.fine.spacing = mm
  else $('#fp-fine-mm').value = String(view.fine.spacing)
  drawFine(view)
  view.onFine()
}
$('#fp-fine-list').onclick = (e) => {
  const b = e.target.closest('[data-fine]')
  if (!b) return
  view.fine.places.splice(Number(b.dataset.fine), 1)
  drawFine(view)
  view.onFine()
}
$('#fp-fit').onclick = () => view && fit(view)
