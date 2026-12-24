// SPDX-License-Identifier: AGPL-3.0-only
// A project's marker layout check shown on the part (CAPTURE.md Y66): the scan's
// points in grey, each marker a dot coloured by how well its frames read it
// (green well, yellow fairly, red poorly, grey too seldom in view to say), and
// each finding numbered where it is: a group laid out as another with a line to
// the other, dots in a row along their line; the dots of each ringed (too close,
// a stretch with too few), and where one more marker settles it as a blue cross.
// A finding picked in the list, or its number on the part, is brought to the
// middle and drawn over the rest. three.js as the results page's view has it,
// turned with the mouse as the CAD program chosen in Settings (navmouse.js).

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { driveByMouse } from '../navmouse.js'
import { $, esc } from './core.js'
import { t } from '../i18n.js'
import { saySizes } from '../lengths.js'
import { fail } from '../ui.js'
import { mouseStyle } from './view.js'

const GRADES = [
  { colour: '#2f9e44', say: () => t('Read well') },
  { colour: '#f0b400', say: () => t('Read fairly') },
  { colour: '#e03131', say: () => t('Read poorly') },
  { colour: '#495057', say: () => t('Too seldom in view to say') },
]
const FINDING = '#d6336c'
const ADD = '#1c7ed6'
const LIGHT = new THREE.Vector3(0.35, -0.45, 0.82).normalize()

let view = null

/** The dialog's view, made on first use and kept: { renderer, scene, camera, controls, group }. */
function makeView() {
  const el = $('#ml-view')
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.prepend(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100000)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4))
  const sun = new THREE.DirectionalLight(0xffffff, 1.2)
  sun.position.copy(LIGHT)
  scene.add(sun)
  const group = new THREE.Group()
  scene.add(group)
  const v = { el, renderer, scene, camera, controls, group, frame: 0, labels: [], findings: [], picked: -1 }
  v.mouse = driveByMouse(controls, renderer.domElement, el, { onPress: () => (v.fly = null), fit: () => fitAll(v) })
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
    if (!$('#ml-dlg').open) {
      v.frame = 0
      return
    }
    v.frame = requestAnimationFrame(tick)
    if (v.fly) fly(v)
    controls.update()
    renderer.render(scene, camera)
    placeLabels(v)
  }
  v.start = () => {
    if (!v.frame) v.frame = requestAnimationFrame(tick)
  }
  return v
}

/** The camera eased toward where a finding was picked: its target, then its distance. */
function fly(v) {
  const { to, dist } = v.fly
  const c = v.controls
  c.target.lerp(to, 0.18)
  const off = v.camera.position.clone().sub(c.target)
  off.setLength(off.length() + (dist - off.length()) * 0.18)
  v.camera.position.copy(c.target).add(off)
  if (c.target.distanceTo(to) < 0.05 && Math.abs(off.length() - dist) < 0.05) v.fly = null
}

/** Each finding's number kept over where it is on the part; hidden behind the camera. */
function placeLabels(v) {
  const w = v.el.clientWidth
  const h = v.el.clientHeight
  const p = new THREE.Vector3()
  for (const l of v.labels) {
    p.copy(l.at).project(v.camera)
    const on = p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05
    l.el.hidden = !on
    if (on) l.el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -50%)`
  }
}

/** Everything of the last project shown taken away: its geometries and materials let go. */
function clear(v) {
  for (const o of [...v.group.children]) {
    o.traverse((x) => {
      x.geometry?.dispose()
      x.material?.dispose()
    })
    v.group.remove(o)
  }
  for (const l of v.labels) l.el.remove()
  v.labels = []
  v.findings = []
  v.picked = -1
  v.fly = null
}

/** The scan's points (x, y, z then normals, float32, as the bridge sends them) in grey, shaded by a light from above. */
function pointsOf(buf, count) {
  const all = new Float32Array(buf)
  const n = count || all.length / 6
  const pos = all.subarray(0, 3 * n)
  const nor = all.subarray(3 * n, 6 * n)
  const col = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const x = nor[3 * i]
    const y = nor[3 * i + 1]
    const z = nor[3 * i + 2]
    const has = x || y || z
    const g = has ? 0.4 + 0.4 * Math.abs(x * LIGHT.x + y * LIGHT.y + z * LIGHT.z) : 0.7
    // A little blue in the grey, so the markers too seldom in view to say stand apart from the points.
    col[3 * i] = g * 0.9
    col[3 * i + 1] = g * 0.95
    col[3 * i + 2] = g
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingBox()
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }))
}

/** The markers as balls as wide as they are, each in its grade's colour. */
function markersOf(dots, r) {
  const geo = new THREE.SphereGeometry(r, 12, 8)
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.6 })
  const mesh = new THREE.InstancedMesh(geo, mat, dots.length)
  const m = new THREE.Matrix4()
  const c = new THREE.Color()
  dots.forEach((d, i) => {
    m.makeTranslation(d[0], d[1], d[2])
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, c.set(GRADES[d[3]]?.colour ?? GRADES[3].colour))
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  return mesh
}

const vec = (p) => new THREE.Vector3(p[0], p[1], p[2])

let ringPicture = null

/** A circle drawn once, white, to be tinted: the marks round markers. */
function ringTexture() {
  if (ringPicture) return ringPicture
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.strokeStyle = '#fff'
  g.lineWidth = 6
  g.beginPath()
  g.arc(32, 32, 27, 0, 2 * Math.PI)
  g.stroke()
  ringPicture = new THREE.CanvasTexture(c)
  return ringPicture
}

/** A ring of radius r round a place, always facing the camera, drawn over the points so it shows through the part. */
function ringAt(p, r, colour) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color: colour, transparent: true, depthTest: false }))
  s.position.copy(vec(p))
  s.scale.setScalar(2 * r)
  return s
}

/** One finding drawn: its marks in a group, faint until picked. */
function findingOf(f, dots, r) {
  const g = new THREE.Group()
  const line = new THREE.LineBasicMaterial({ color: FINDING, transparent: true, depthTest: false })
  const dotsAt = (ids) => (ids ?? []).map((i) => dots[i]).filter(Boolean)
  const mine = dotsAt(f.ids)
  for (const d of mine) g.add(ringAt(d, 1.7 * r, FINDING))
  if (f.kind === 'row' && mine.length > 1) {
    // The line the dots lie on: from the first to the last along it.
    const pts = mine.map(vec)
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length)
    let far = pts[0]
    for (const p of pts) if (p.distanceTo(c) > far.distanceTo(c)) far = p
    let other = far
    for (const p of pts) if (p.distanceTo(far) > other.distanceTo(far)) other = p
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([far, other]), line))
  }
  if (f.kind === 'look-alike' && f.rivalAt) {
    for (const d of dotsAt(f.rivalIds)) g.add(ringAt(d, 1.7 * r, FINDING))
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([vec(f.at), vec(f.rivalAt)]), new THREE.LineDashedMaterial({ color: FINDING, dashSize: 6, gapSize: 4, transparent: true, depthTest: false }))
    l.computeLineDistances()
    g.add(l)
  }
  if (f.add) {
    // Where one more marker settles it: a cross of three short bars.
    const a = vec(f.add)
    const L = 3 * r
    const cross = [new THREE.Vector3(L, 0, 0), new THREE.Vector3(0, L, 0), new THREE.Vector3(0, 0, L)].flatMap((d) => [a.clone().sub(d), a.clone().add(d)])
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cross), new THREE.LineBasicMaterial({ color: ADD, transparent: true, depthTest: false })))
    g.add(ringAt(f.add, 1.5 * r, ADD))
  }
  g.renderOrder = 3
  g.traverse((o) => (o.renderOrder = 3))
  return g
}

/** How far the camera stands for a span to fill the view across its narrower side. */
const away = (v, span) => span / 2 / (Math.tan((v.camera.fov * Math.PI) / 360) * Math.min(1, v.camera.aspect))

/** A finding drawn over the rest, the others' marks hidden and their numbers faint; -1: all alike. */
function pick(v, k, { go = true } = {}) {
  v.picked = k
  v.findings.forEach((g, j) => {
    g.visible = k < 0 || j === k
  })
  for (const [j, l] of v.labels.entries()) {
    l.el.classList.toggle('on', j === k)
    l.el.classList.toggle('off', k >= 0 && j !== k)
  }
  for (const li of $('#ml-list').querySelectorAll('li')) li.classList.toggle('on', Number(li.dataset.k) === k)
  if (go && k >= 0) {
    const f = v.list[k]
    const pts = [f.at, f.rivalAt, f.add, ...[...(f.ids ?? []), ...(f.rivalIds ?? [])].map((i) => v.dots[i])].filter(Boolean).map(vec)
    const box = new THREE.Box3().setFromPoints(pts)
    const span = Math.max(box.getSize(new THREE.Vector3()).length(), 60)
    v.fly = { to: box.getCenter(new THREE.Vector3()), dist: away(v, span) * 1.3 }
  }
}

/** The whole part in view, from the front and above. */
function fit(v, box) {
  const c = box.getCenter(new THREE.Vector3())
  const span = box.getSize(new THREE.Vector3()).length() || 100
  const d = away(v, span) * 1.1
  v.controls.target.copy(c)
  v.camera.position.copy(c).add(new THREE.Vector3(0.45, -0.75, 0.5).normalize().multiplyScalar(d))
  v.camera.near = Math.max(0.05, d / 2000)
  v.camera.far = d * 50
  v.camera.updateProjectionMatrix()
  v.fly = null
}

/**
 * The layout check `r` (the bridge's view) of scan `s` shown on the part: the dialog opened at once, the scan's
 * points read from the bridge and drawn under the markers when they come. Another reading drawn the same way (scanseen.js)
 * gives its own title, key ([{ grade, say }]) and the words for nothing found (none). s null: markers alone, no scan under
 * them; tools: what can be done with the one picked (markerframes.js): { html, ready(el), click(data-mf, picked, el) }.
 */
export async function showLayout(s, r, { title = null, key = null, none = null, tools = null } = {}) {
  const dlg = $('#ml-dlg')
  $('#ml-title').textContent = title ?? t('The markers on {name}', { name: s.project.name })
  $('#ml-key').innerHTML = key
    ? key.map((k) => `<span><i style="background:${GRADES[k.grade].colour}"></i>${esc(k.say)}</span>`).join('')
    : GRADES.map((g, i) => `<span><i style="background:${g.colour}"></i>${esc(g.say())} (${(r.dots ?? []).filter((d) => d[3] === i).length})</span>`).join('') +
    `<span><i class="ml-add" style="background:${ADD}"></i>${esc(t('One more marker here'))}</span>`
  $('#ml-list').innerHTML = r.findings.length
    ? r.findings.map((f, k) => `<li data-k="${k}" tabindex="0"><b>${k + 1}</b> ${esc(saySizes(t(f.say.key, f.say.vars)))}</li>`).join('')
    : `<li class="dim">${esc(none ?? t('Nothing in the layout to change.'))}</li>`
  const box = $('#ml-tools')
  box.hidden = !tools
  box.innerHTML = tools?.html ?? ''
  box.onclick = tools && ((e) => {
    const b = e.target.closest('[data-mf]')
    if (b?.tagName === 'BUTTON') tools.click(b.dataset.mf, view.picked, box)
  })
  tools?.ready(box)
  if (!dlg.open) dlg.showModal()
  view ??= makeView()
  const v = view
  v.mouse.setStyle(mouseStyle())
  clear(v)
  v.dots = r.dots ?? []
  v.list = r.findings
  const rad = Math.max(1, (r.markerMm ?? 6) / 2)
  if (v.dots.length) v.group.add(markersOf(v.dots, rad))
  v.findings = r.findings.map((f) => findingOf(f, v.dots, rad))
  for (const g of v.findings) v.group.add(g)
  v.labels = r.findings.map((f, k) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'ml-num'
    el.textContent = String(k + 1)
    el.onclick = () => pick(v, v.picked === k ? -1 : k)
    $('#ml-labels').append(el)
    return { el, at: vec(f.at) }
  })
  const markersBox = new THREE.Box3()
  for (const d of v.dots) markersBox.expandByPoint(vec(d))
  v.box = markersBox
  if (!markersBox.isEmpty()) fit(v, markersBox)
  v.start()
  if (!s) {
    v.want = null
    $('#ml-say').textContent = ''
    return
  }
  const want = `${s.addon}/${s.project.id}/${s.rel}`
  v.want = want
  $('#ml-say').textContent = t("Reading the scan’s points…")
  try {
    const res = await fetch(`/api/scanners/${encodeURIComponent(s.addon)}/points/${encodeURIComponent(s.project.id)}?rel=${encodeURIComponent(s.rel)}`)
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
    const count = Number(res.headers.get('X-Count'))
    const buf = await res.arrayBuffer()
    if (v.want !== want) return
    const pts = pointsOf(buf, count)
    v.group.add(pts)
    v.box = markersBox.isEmpty() ? pts.geometry.boundingBox : pts.geometry.boundingBox.clone().union(markersBox)
    fit(v, v.box)
    $('#ml-say').textContent = ''
  } catch (err) {
    if (v.want !== want) return
    $('#ml-say').textContent = ''
    fail(err)
  }
}

$('#ml-list').onclick = (e) => {
  const li = e.target.closest('li[data-k]')
  if (li && view) pick(view, view.picked === Number(li.dataset.k) ? -1 : Number(li.dataset.k))
}
$('#ml-list').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    e.target.closest('li[data-k]')?.click()
  }
}
/** The whole part in view again, every finding drawn. */
function fitAll(v) {
  if (v.box && !v.box.isEmpty()) fit(v, v.box)
  pick(v, -1, { go: false })
}

$('#ml-fit').onclick = () => view && fitAll(view)
