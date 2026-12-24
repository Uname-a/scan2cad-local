// SPDX-License-Identifier: AGPL-3.0-only
// The first scan, led (CAPTURE.md Y98): a walk through it, a step at a time,
// each shown on a recorded scan played back (../firstscan.js), so it can be
// practised with no scanner on the desk. The scan grows as the scanner passes,
// what is seen enough apart from what is thin, with how far the scanner is and
// how much of its view it knows already. Played on the made-up recording, or on
// a scan of the person's own whose frames its program saved: its points and the
// path its check gives, both only read. three.js as the marker view has it.

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { ENOUGH, FAR_MM, KNOWN, NEAR_MM, madeRecording, player, thinned } from '../firstscan.js'
import { driveByMouse } from '../navmouse.js'
import { $, api, esc } from './core.js'
import { language, t } from '../i18n.js'
import { len, tu, unitWord } from '../lengths.js'
import { fail } from '../ui.js'
import { mouseStyle } from './view.js'

/** Frames played in a second, and how long the one that went too quick is held, ms: it is one frame, and it is what to see. */
const PACE = 14
const HOLD_MS = 1800
const COLOURS = { none: '#ced4da', thin: '#f08c00', enough: '#2f9e44' }
const STATES = {
  good: { colour: '#2f9e44', say: () => t('Good') },
  near: { colour: '#e03131', say: () => t('Too near: further away') },
  far: { colour: '#1c7ed6', say: () => t('Too far: come closer') },
  quick: { colour: '#f08c00', say: () => t('Too quick: slower') },
  lost: { colour: '#c2255c', say: () => t('Lost: go back to what is scanned') },
}

/** The steps: play, the stretch of the made-up recording it is shown on; go, a button of its own: [its words, what it does]. */
const STEPS = [
  {
    title: () => t('Let the scanner warm up'),
    text: () => [t('Switch it on and leave it ten minutes before you scan anything you want to measure. While it warms, its cameras move a little, and sizes with them.'), t('Beside “Scan with” this window shows the scanner’s temperature while it is connected, and says so when it is too far from the one it was calibrated at.')],
  },
  {
    title: () => t('Stick the markers'),
    text: () => [t('The scanner finds its place by the marker dots: five of them in view wherever it looks. Spread them unevenly, never in rows, on the part or on a mat the part does not move on.'), t('A shiny, clear or dark part wants a light coat of scanning spray first.')],
    go: [() => t('Where do the markers go?'), () => $('#mk-dlg').showModal()],
  },
  {
    title: () => t('Keep the distance'),
    text: () => [tu('Hold the scanner {near} to {far} mm from the part. Nearer or further, it reads nothing, or reads it badly.', { near: len(NEAR_MM), far: len(FAR_MM) }), t('Play it: the scanner goes too near, then too far, and the cone says so.')],
    play: 'distance',
  },
  {
    title: () => t('Go slowly, from what is scanned to what is not'),
    text: () => [t('Each new view must hold a good part of what was scanned before: that is how the scanner knows where it is. Move on by a third of a view at most.'), t('Play it: it goes well along the plate until the scanner is swung to the far end in one go.')],
    play: 'slowly',
  },
  {
    title: () => t('When it loses its place'),
    text: () => [t('Do not search on: go back to a spot scanned already, hold still there until the scan grows again, then go on slowly.'), t('Play it: nothing is taken while it is lost, and it goes on once the first boss is in view again.')],
    play: 'lost',
  },
  {
    title: () => t('Know when it is enough'),
    text: () => [t('Look for what is thin or missing before you put the scanner down: the sides, from low down, and into the holes, from straight above. Slowly once from every side does more than quickly three times.'), t('Play it: orange turns green as each place has been seen often enough.')],
    play: 'enough',
  },
  {
    title: () => t('Turn the part over'),
    text: () => [t('What it stood on stays grey, seen here from below: no scan sees that. Lay the part on another side and scan it again as a second scan, with some of the first in it. Here, tick both as “A piece” and take them as one part.')],
    play: 'end',
  },
  {
    title: () => t('Take it into the app'),
    text: () => [t('Stop the scan and have the scanner’s program fuse it. Press “Scan with” here first, and the scan comes in by itself the moment it is fused; “What is still missing?” under it says what it lacks.')],
  },
]

let view = null
/** The recordings read, by key: '' the made-up one. */
const recordings = new Map()
let step = 0

function makeView() {
  const el = $('#fs-view')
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
  const v = { el, renderer, scene, camera, controls, group, frame: 0, playing: false, until: 0 }
  v.mouse = driveByMouse(controls, renderer.domElement, el, { fit: () => fit(v) })
  const size = () => {
    const [w, h] = [el.clientWidth || 1, el.clientHeight || 1]
    renderer.setSize(w, h, false)
    renderer.domElement.style.width = renderer.domElement.style.height = '100%'
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(size).observe(el)
  size()
  let last = 0
  const tick = (at) => {
    if (!$('#fs-dlg').open) {
      v.frame = 0
      setPlaying(v, false)
      return
    }
    v.frame = requestAnimationFrame(tick)
    if (v.playing && at - last >= (v.held ? HOLD_MS : 1000 / PACE)) {
      last = at
      const was = v.play.now?.state
      if (v.play.at >= v.until) setPlaying(v, false)
      else showFrame(v, v.play.at + 1)
      v.held = v.playing && v.play.now.state === 'quick' && was !== 'quick'
    }
    controls.update()
    renderer.render(scene, camera)
  }
  v.start = () => {
    if (!v.frame) v.frame = requestAnimationFrame(tick)
  }
  return v
}

function setPlaying(v, on) {
  v.playing = on
  $('#fs-play').textContent = on ? t('Pause') : t('Play')
}

/** The recording drawn afresh: its points, all grey, and the scanner's cone. */
function load(v, rec) {
  for (const o of [...v.group.children]) {
    o.geometry?.dispose()
    o.material?.dispose()
    v.group.remove(o)
  }
  v.rec = rec
  v.play = player(rec)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(rec.pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rec.pos.length), 3))
  geo.computeBoundingBox()
  v.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }))
  // The cone: its tip the scanner, its ring where it looks.
  const ring = 48
  v.cone = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: STATES.good.colour }))
  v.cone.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2 * (ring + 8)), 3))
  v.cone.frustumCulled = false
  v.ring = ring
  v.group.add(v.points, v.cone)
  $('#fs-slide').max = String(rec.path.length - 1)
  v.below = false
  fit(v)
}

function drawCone(v, state) {
  const [, cx, cy, cz, lx, ly, lz] = v.rec.path[v.play.at]
  const tip = new THREE.Vector3(cx, cy, cz)
  const at = new THREE.Vector3(lx, ly, lz)
  const way = at.clone().sub(tip)
  const r = way.length() * 0.38
  way.normalize()
  const u = new THREE.Vector3(0, 0, 1).cross(way)
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0)
  u.normalize()
  const w = way.clone().cross(u)
  const on = (i) => at.clone().addScaledVector(u, r * Math.cos((2 * Math.PI * i) / v.ring)).addScaledVector(w, r * Math.sin((2 * Math.PI * i) / v.ring))
  const pts = []
  for (let i = 0; i < v.ring; i++) pts.push(on(i), on(i + 1))
  for (let i = 0; i < 8; i++) pts.push(tip, on((i * v.ring) / 8))
  const pos = v.cone.geometry.getAttribute('position')
  pts.forEach((p, i) => pos.setXYZ(i, p.x, p.y, p.z))
  pos.needsUpdate = true
  v.cone.material.color.set(STATES[state].colour)
}

/** The recording at frame k: the points coloured, the cone, and what the scanner would say. */
function showFrame(v, k) {
  const now = v.play.to(k)
  const col = v.points.geometry.getAttribute('color')
  const of = Object.fromEntries(Object.entries(COLOURS).map(([key, c]) => [key, new THREE.Color(c)]))
  const { counts } = v.play
  for (let i = 0; i < counts.length; i++) {
    const c = counts[i] >= ENOUGH ? of.enough : counts[i] ? of.thin : of.none
    // Shaded a little by which way it faces, so its shape is read.
    const s = 0.75 + 0.25 * Math.abs(v.rec.nor[3 * i] * 0.35 - v.rec.nor[3 * i + 1] * 0.45 + v.rec.nor[3 * i + 2] * 0.82)
    col.setXYZ(i, c.r * s, c.g * s, c.b * s)
  }
  col.needsUpdate = true
  drawCone(v, now.state)
  $('#fs-slide').value = String(now.k)
  const s = STATES[now.state]
  $('#fs-now').innerHTML = `<b style="color:${s.colour}">${esc(s.say())}</b>`
  const pct = (x) => new Intl.NumberFormat(language(), { style: 'percent', maximumFractionDigits: 0 }).format(x)
  $('#fs-mm').textContent = now.mm === null ? '—' : `${len(Math.round(now.mm))} ${unitWord()}`
  $('#fs-known').textContent = now.state === 'lost' ? '—' : pct(now.known)
  $('#fs-known').classList.toggle('bad-text', now.state === 'quick')
  $('#fs-seen').textContent = pct(v.play.seen / counts.length)
}

/** The whole of it in view, from above, or from below (what it stood on). */
function fit(v, from = 0.55) {
  if (!v.rec) return
  const box = v.points.geometry.boundingBox.clone()
  for (const f of v.rec.path) box.expandByPoint(new THREE.Vector3(f[1], f[2], f[3]))
  const c = v.points.geometry.boundingBox.getCenter(new THREE.Vector3())
  const span = box.getSize(new THREE.Vector3()).length() * 0.75 || 100
  const d = span / 2 / (Math.tan((v.camera.fov * Math.PI) / 360) * Math.min(1, v.camera.aspect))
  v.controls.target.copy(c)
  v.camera.position.copy(c).add(new THREE.Vector3(0.5, -0.8, from).normalize().multiplyScalar(d))
  v.camera.near = Math.max(0.05, d / 2000)
  v.camera.far = d * 50
  v.camera.updateProjectionMatrix()
}

/** Step k of the walk, the recording at its stretch's start: the made-up one's own, or the whole of a person's. */
function showStep(k) {
  step = Math.max(0, Math.min(STEPS.length - 1, k))
  const s = STEPS[step]
  $('#fs-step').textContent = t('Step {n} of {m}', { n: step + 1, m: STEPS.length })
  $('#fs-what').textContent = s.title()
  // What the made-up recording shows at this step is not what a scan of the person's own does.
  const own = Boolean(view?.want) && s.play && s.play !== 'end'
  $('#fs-text').innerHTML = (own ? s.text().slice(0, 1) : s.text()).map((x) => `<p>${esc(x)}</p>`).join('')
  $('#fs-go').hidden = !s.go
  if (s.go) $('#fs-go').textContent = s.go[0]()
  $('#fs-prev').disabled = !step
  $('#fs-next').textContent = step === STEPS.length - 1 ? t('Done') : t('Next')
  const v = view
  if (!v?.rec) return
  const end = v.rec.path.length - 1
  const [a, b] = s.play === 'end' ? [end, end] : (v.rec.parts?.[s.play] ?? (s.play ? [0, end] : [0, 0]))
  v.until = b
  v.from = a
  setPlaying(v, false)
  showFrame(v, a)
  const below = s.play === 'end'
  if (below !== Boolean(v.below)) fit(v, below ? -0.6 : undefined)
  v.below = below
}

/** The recordings to choose from: the made-up one, and the person's own scans whose frames were kept. */
function fillChoice(scans) {
  const own = scans.filter((s) => s.fusable && s.kind === 'cloud')
  const seen = new Set()
  $('#fs-which').innerHTML = `<option value="">${esc(t('A made-up scan, for practice'))}</option>${own
    .filter((s) => !seen.has(`${s.addon}/${s.project.id}`) && seen.add(`${s.addon}/${s.project.id}`))
    .map((s) => `<option value="${esc(`${s.addon}/${s.project.id}/${s.rel}`)}">${esc(s.project.name)}</option>`)
    .join('')}`
  $('#fs-which-row').hidden = !own.length
}

/** A person's own scan as a recording: the points of its cloud, and the path its frames were taken along. */
async function ownRecording(key) {
  const [addon, project, ...rel] = key.split('/')
  const at = `/api/scanners/${encodeURIComponent(addon)}`
  const { path } = await api(`${at}/check`, { method: 'POST', body: JSON.stringify({ project }) })
  if (!path?.length) throw new Error(t('No path of the scanner is kept with this scan.'))
  const res = await fetch(`${at}/points/${encodeURIComponent(project)}?rel=${encodeURIComponent(rel.join('/'))}`)
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
  const n = Number(res.headers.get('X-Count'))
  const all = new Float32Array(await res.arrayBuffer())
  return thinned({ pos: all.slice(0, 3 * n), nor: all.slice(3 * n, 6 * n), path })
}

async function choose(key) {
  const v = view
  v.want = key
  if (!recordings.has(key)) {
    $('#fs-busy').textContent = key ? t('Reading the scan and where the scanner was…') : ''
    try {
      recordings.set(key, key ? await ownRecording(key) : thinned(madeRecording()))
    } finally {
      $('#fs-busy').textContent = ''
    }
  }
  if (v.want !== key) return
  load(v, recordings.get(key))
  showStep(step)
}

/** The walk opened, at its first step. scans: the scans listed (scanners.js). */
export async function openFirstScan(scans = []) {
  $('#fs-dlg').showModal()
  view ??= makeView()
  view.mouse.setStyle(mouseStyle())
  $('#fs-key').innerHTML = [[COLOURS.none, t('Not scanned')], [COLOURS.thin, t('Thin')], [COLOURS.enough, t('Enough')]].map(([c, w]) => `<span><i style="background:${c}"></i>${esc(w)}</span>`).join('')
  $('#fs-known').title = t('Under {pct} % the next move may lose the scanner’s place', { pct: KNOWN * 100 })
  fillChoice(scans)
  $('#fs-which').value = ''
  step = 0
  await choose('')
  view.start()
}

$('#fs-play').onclick = () => {
  const v = view
  if (!v?.rec) return
  // At the end of its stretch, or before a step with none: played from its start; with none of its own, the whole.
  if (!v.playing) {
    if (v.until <= v.from) [v.from, v.until] = [0, v.rec.path.length - 1]
    if (v.play.at >= v.until || v.play.at < v.from) showFrame(v, v.from)
  }
  setPlaying(v, !v.playing)
}
$('#fs-slide').oninput = () => {
  if (!view?.rec) return
  setPlaying(view, false)
  view.until = view.rec.path.length - 1
  showFrame(view, Number($('#fs-slide').value))
}
$('#fs-prev').onclick = () => showStep(step - 1)
$('#fs-next').onclick = () => (step === STEPS.length - 1 ? $('#fs-dlg').close() : showStep(step + 1))
$('#fs-go').onclick = () => STEPS[step].go?.[1]()
$('#fs-which').onchange = () => {
  const key = $('#fs-which').value
  choose(key).catch((err) => {
    fail(err)
    $('#fs-which').value = ''
    choose('').catch(fail)
  })
}
