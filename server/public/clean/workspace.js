// SPDX-License-Identifier: AGPL-3.0-only
// The "Clean the scan" workspace (CLEANUP.md K1, K3, K4, phase 3): a cleanup job's
// cloud in a 3D view of its own, with what the scan can be coloured by (its
// colour, height, which scan, how far apart its points lie, how rough), a
// rectangle, lasso and polygon to select with — seen only or through — sent
// to the service as their shape and camera and applied there to every point,
// a cutting plane moved and turned by a gizmo, two panes side by side to pick
// matching points in two scans, and the list of steps: each switched off,
// moved, taken out, undone. Several scans are placed on one another — by
// their shape, by three points, by their marker dots, by hand — each proposal
// shown on the view first and kept only when asked. The view holds an even
// sample of the cloud and, zoomed in, loads the points of the place it looks at.

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { TransformControls } from '../vendor/three/TransformControls.js'
import { $, api as ask, esc, state } from '../app/core.js'
import { paidWords } from '../whichmodel.js'
import { mark, t, tn } from '../i18n.js'
import { areaNum, inches, len, lenAsIs, lenText, tnu, tu, volumeNum } from '../lengths.js'
import { fail, notify } from '../ui.js'
import { holdPlace, tell, write } from '../say.js'
import { spanOf } from './attrs.js'
import { initFindings, letFindingsGo, showFindings, showSecondLook } from './findings.js'
import { boxWanted } from './detail.js'
import { greyNow, onGrey } from './grey.js'
import { planeThrough } from '../mesh/plane3.js'
import { fitPlane, planeOfThree } from '../mesh/planefit.js'
import { paneMenu } from './menu.js'
import { isEraser } from '../fingers.js'
import { howOf, leftDoes, moveView } from '../mesh/viewmouse.js'
import { LevelDraw } from '../mesh/leveldraw.js'
import { MeshTriangles } from '../mesh/meshselect.js'
import { LastOnly, bytesOf } from './lastonly.js'
import { countWords } from './countline.js'
import { resized } from './resized.js'
import { folded } from './selectrow.js'
import { initStop } from './stopwork.js'
import { addPlace } from '../mesh/stroke.js'
import { meshColours, movedWords, pointColours, readMoved } from './movedlook.js'
import { wipeOver } from './wipe.js'
import { popMenu } from '../popmenu.js'
import { comparedOther, comparedWith, comparing, initKept, showKept } from './keptlists.js'
import { FIT_WORDS, copyNote, fitBeside, fitChanged, fitDid, fitFields, fitForget, fitFrom, fitRead, fitShown } from './fitform.js'
import { initMends, mendPressed, mendsFit, restOf, showMends } from './mendlist.js'
import { dropMeasures, initMeasure, measureAt, measured, measuresFit, measuring, unpickMeasure } from './measuretool.js'
import { initSlice, redrawSlice, sliceChanged } from './slicebox.js'
import { goToHole, holeRingsShown, initHoles, showHoles, showRings } from './holeslist.js'
import { initScansList, scanFiles, scanRows } from './scanslist.js'
import { alikeAt, alikeHeld, initAlike } from './alikebox.js'
import { initFold, makeRoom, unfold } from './planebox.js'
import { BRUSHES, CLICKS, SELECTS, ON_MESH, ON_POINTS, brushSize, initTakeAway, offered, setBrushSize, showStrip, stepBrush, takesAway, toolButton } from './strip.js'
import { followWork, initStages, newWork, showStage, stageNow } from './stages.js'
import { decorate } from '../icons.js'
import { styleName } from '../navstyles.js'
import { cubeFor } from '../viewcube.js'
import { readSize } from '../app/headsize.js'
import { boxText, scaleBar } from '../scalebar.js'

/** A request to the service, Stop shown while a cleanup's takes long (stopwork.js). */
const api = initStop($('#cl-stop'), { shown: () => job?.id, ask })

/** How many points the view holds: an even sample of a larger cloud. */
const SAMPLE = 600_000
/** Each scan's colour when coloured by scan. */
const PALETTE = [[0.95, 0.6, 0.2], [0.3, 0.6, 0.95], [0.45, 0.8, 0.4], [0.85, 0.4, 0.75], [0.95, 0.85, 0.3], [0.4, 0.85, 0.85], [0.9, 0.35, 0.35], [0.65, 0.65, 0.65]]
const PICKED = [1, 0.42, 0]
let GREY = greyNow()
onGrey(() => {
  GREY = greyNow()
  paint()
})

let job = null
let view = null
/** The points shown: { count, total, positions, colors, scan, bounds }, and the box they were loaded for (null: the whole). */
let sample = null
let sampleBox = null
let sel = null
let selMask = null
let selCount = 0
let selSize = null // the box of all that is selected, mm (CLEANUP.md K73)
/** The mesh shown, to select triangles of (W11), in a worker of its own (meshselect.js, W42). */
let triangles = null
/** How that mesh is drawn while the view moves (leveldraw.js, GPU.md GP27). */
let levels = null
let tool = 'orbit'
/** What the tools act on, 'points' or 'mesh' (STUDIO.md W7): the strip's switch, shown while there is a mesh. */
let target = 'points'
let cube = null
/** Three places clicked for the cutting plane, as they are clicked. */
let planePicks = []
let colourBy = 'colour'
let attrs = null
let worker = null
let loading = 0
const main = { el: null }
const other = { el: null }
let plane = null
let split = false
const pairs = { a: [], b: [] }
/** The pieces as last found ({ pieces, first: each of the sample's points' piece }), for the sample they were found on. */
let pieces = null
/** The marker dots as last found, each with keep (to take it) — and those the person added by clicking. */
let dots = null
let addedDots = []
/** Three points picked on the base, as they are picked. */
let basePicks = []
/** The part's axes being picked the 3-2-1 way (CLEANUP.md K28, K68): the flat, the line (a side face, two points
 * along an edge with Shift, or none), then the origin. */
let axesPicks = { flat: null, line: undefined, from: null }
const noAxes = () => ({ flat: null, line: undefined, from: null })
/** The step whose numbers the form shows to change, or null for a new one. */
let editing = null

const fmt = (n) => Number(n).toLocaleString()
/** A box's size across X, Y and Z (CLEANUP.md K73), as beside the part's name. */
const sizeText = boxText
/** A length to so many figures, with its unit. */
const figuresText = (v, n) => (inches() ? lenText(v) : `${Number(v.toPrecision(n))} mm`)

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
  // The mouse as in the part's own view (W5): the wheel, the middle and the right button by the style chosen in
  // Settings; the left turns, or moves with Shift, wherever the tool held leaves it to the view. The style is asked for
  // at each press and turn of the wheel, before they are read: right from the first, and as soon as it is changed.
  const style = () => p.mouse.setStyle(styleName(state?.settings?.ui?.mouseStyle))
  for (const e of ['pointerdown', 'wheel']) el.addEventListener(e, style, { capture: true, passive: true })
  p.mouse = moveView({
    controls: p.controls,
    canvas: p.renderer.domElement,
    el,
    fit: () => fit(p, view.current.bounds),
    left: (e) => (dragging || handleUnder(e) ? null : leftDoes(e, false)),
  })
  const whole = () => fit(p, view.current.bounds)
  paneMenu(el, { camera: p.camera, controls: p.controls, fit: whole, whole: p === main ? () => $('#cl-whole').click() : whole })
  p.layers = []
  p.marks = new THREE.Group()
  p.scene.add(p.marks)
  p.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(1, -1, 2)
  p.scene.add(sun)
  const axes = new THREE.AxesHelper(10)
  p.axes = axes
  p.bar = scaleBar(el)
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
    if (p === main && levels && !levels.ready(p.camera, p.renderer.domElement.height, performance.now())) {
      // At rest, drawn by a slow card: the picture there still holds.
    } else if (p === main && wipe?.on && beforeLayer && !split) drawWiped()
    else p.renderer.render(p.scene, p.camera)
    p.bar.sync(p.camera, p.controls.target, Boolean(sample))
  }
  cube?.sync()
  requestAnimationFrame(frame)
}

/** The line across the view (wipe.js), with the scan as read left of it and what the steps left right of it. */
let wipe = null
function drawWiped() {
  const { renderer, scene, camera, axes } = main
  const after = scene.children.filter((o) => o.visible && !o.isLight && o !== beforeLayer && o !== axes)
  const draw = (before) => {
    for (const o of after) o.visible = !before
    beforeLayer.visible = before
    renderer.render(scene, camera)
  }
  wipe.draw(renderer, () => draw(true), () => draw(false))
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
  if (scan) o += (count + 3) & ~3
  // How sure each point is, a scan fused from a scanner's frames (CAPTURE.md Y20): the frames' scatter, how many saw it.
  const scatter = flags & 4 ? new Float32Array(buf, o, count) : null
  const frames = flags & 4 ? new Uint16Array(buf, o + count * 4, count) : null
  return { count, total, positions, colors, scan, scatter, frames }
}

/** The box of the points last asked for: of what the view holds, or will once they come. */
let askedBox = null
async function loadPoints(box = null) {
  if (!job) return false
  const ticket = ++loading
  askedBox = box
  const q = new URLSearchParams({ max_points: String(SAMPLE) })
  if (box) {
    q.set('min', box.min.join(','))
    q.set('max', box.max.join(','))
  }
  let got
  try {
    const res = await fetch(`/api/jobs/${job.id}/clean/points?${q}`)
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
    got = unpack(await res.arrayBuffer())
  } catch (err) {
    if (ticket === loading) throw err
  }
  if (ticket !== loading) return false
  sample = got
  sampleBox = box
  attrs = null
  selMask = null
  if (sel) await preview()
  if (ticket !== loading) return false
  build()
  readyPieces()
  return true
}

/** Each scan's points as a layer of its own (shown or hidden, and in a pane of its own side by side). */
function build() {
  stopMove()
  for (const p of [main, other]) {
    if (!p.scene) continue
    for (const l of p.layers) {
      p.scene.remove(l.points)
      l.points.geometry.dispose()
    }
    p.layers = []
  }
  // By each scan's number (k), which stays its own whatever is added or taken out.
  const per = new Map(view.scans.map((s) => [s.k, []]))
  for (let i = 0; i < sample.count; i++) per.get(sample.scan ? sample.scan[i] : view.scans[0].k)?.push(i)
  const mat = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true })
  for (const [k, list] of per) {
    if (!list.length) continue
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
  }
  main.material = mat
  clip()
  showScans()
  if (proposal) showProposal()
  paint()
}

/** Each point's colour as the view is coloured, then the selection over it. */
function paint() {
  if (!sample) return
  redrawSlice()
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
      l.points.visible = split ? l.k === Number((p === main ? $('#cl-pane-a') : $('#cl-pane-b')).value) : view.scans.find((s) => s.k === l.k)?.visible !== false && !(meshObj && $('#cl-show').value === 'mesh') && !($('#cl-compare').value === 'before' && beforeLayer)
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
  if (colourBy === 'gap') {
    // The gap to the nearest point of another scan (K29), worked out on the service for the points shown.
    if (gaps?.sample !== sample) {
      findGaps()
      for (let i = 0; i < n * 3; i++) out[i] = GREY[i % 3]
      return out
    }
    for (let i = 0; i < n; i++) {
      const v = gaps.values[i]
      if (Number.isFinite(v)) ramp(v / (2 * gaps.gate), out, 3 * i)
      else out.set(GREY, 3 * i)
    }
    const on = gaps.scans
      .filter((g) => view.scans.find((x) => x.k === g.k)?.visible !== false)
      .map((g) => `${view.scans.find((x) => x.k === g.k)?.name ?? g.k} ${Math.round(g.overlap * 100)} %`)
      .join(', ')
    $('#cl-legend').textContent = `${t('The gap to the nearest point of another scan: blue on it, red {mm} or more apart; grey where no other scan is near.', { mm: figuresText(2 * gaps.gate, 2) })} ${on ? t('On the others: {list}.', { list: on }) : ''}`
    return out
  }
  if (colourBy === 'moved') {
    if (moved?.sample !== sample) {
      findMoved()
      for (let i = 0; i < n * 3; i++) out[i] = GREY[i % 3]
      return out
    }
    $('#cl-legend').textContent = movedWords(moved, (v) => figuresText(v, 2))
    return pointColours(moved, ramp, GREY)
  }
  if (colourBy === 'sure') {
    // How sure each point is (CAPTURE.md Y20): how far the frames that saw it disagreed, blue none, red the sample's
    // 95th percentile or more; grey where one frame alone saw it, so nothing checked it.
    if (!sample.scatter) {
      for (let i = 0; i < n * 3; i++) out[i] = GREY[i % 3]
      $('#cl-legend').textContent = t('This scan does not keep how sure each point is: only a scan fused again here from its frames does.')
      return out
    }
    const seen = []
    for (let i = 0; i < n; i++) if (sample.frames[i] >= 2) seen.push(sample.scatter[i])
    seen.sort((a, b) => a - b)
    const hi = Math.max(0.001, seen.length ? seen[Math.floor(0.95 * (seen.length - 1))] : 0.001)
    for (let i = 0; i < n; i++) {
      if (sample.frames[i] >= 2) ramp(sample.scatter[i] / hi, out, 3 * i)
      else out.set(GREY, 3 * i)
    }
    const median = seen.length ? seen[Math.floor(0.5 * (seen.length - 1))] : null
    $('#cl-legend').textContent = t('How far the frames that saw each point disagreed: blue not at all, red {hi} or more (the median {median}); grey where one frame alone saw it.', { hi: figuresText(hi, 2), median: median === null ? '—' : figuresText(median, 2) })
    return out
  }
  if (colourBy === 'piece') {
    // Each piece its colour, the part first; the base and what is in no piece grey. Found on the service, once a sample.
    if (pieces?.sample !== sample) {
      findPieces()
      for (let i = 0; i < n * 3; i++) out[i] = GREY[i % 3]
      return out
    }
    for (let i = 0; i < n; i++) {
      const k = pieces.first[i]
      out.set(k === undefined || k === 65535 ? GREY : PALETTE[k % PALETTE.length], 3 * i)
    }
    $('#cl-legend').textContent = t('Each piece in a colour of its own, the largest orange; the base grey.')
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
  const mm = (v) => figuresText(v, 3)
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
  const onMesh = target === 'mesh'
  const counted = countWords({ mesh: onMesh && triangles && !split ? triangles.count : null, sample, place: Boolean(sampleBox) })
  const s = counted ? [counted] : []
  // The box of the points or the mesh, or of the selection, beside the count (CLEANUP.md K73).
  const box = onMesh && !split ? view?.mesh?.current?.box?.size : !sampleBox && sample?.total ? view?.current?.bounds?.size : null
  if (box && !sel) s.push(sizeText(box))
  if (split) s.push(t('Pairs picked: {a} and {b}', { a: pairs.a.length, b: pairs.b.length }))
  $('#cl-status').textContent = s.join(' · ')
  if (job && sample) readSize(sample.total ? view?.current?.bounds?.size : null)
  // How much is selected, over the strip (W8).
  $('#cl-picked').hidden = !sel || split
  write($('#cl-picked-n'), sel ? [onMesh ? tn(selCount, '{n} triangle selected', '{n} triangles selected', { n: fmt(selCount) }) : tn(selCount, '{n} point selected', '{n} points selected', { n: fmt(selCount) }), ...(selSize && selCount ? [sizeText(selSize.size)] : [])].join(' · ') : '')
  strip()
  // The selection still being worked out: said beside the count that is on the screen, which is the one before it (none yet: alone).
  const busy = Boolean(sel) && pending.said
  if (busy && !selCount) $('#cl-picked-n').textContent = ''
  write($('#cl-picked-w'), busy ? (pending.large ? t('working… This is a large scan, so selecting takes longer here.') : t('working…')) : '')
  for (const id of ['#cl-grow', '#cl-shrink']) $(id).setAttribute('aria-busy', String(busy))
  $('#cl-plane-fit').disabled = !sel || (!selCount && !busy)
  // What "Keep only" keeps and what goes, counted over every point.
  $('#cl-keep').title = !sel || !sample ? t('Keep what is selected and delete the rest') : shownNow() ? t('Keep the {n} selected and delete the rest of what is shown', { n: fmt(selCount) }) : t('Keep the {n} selected and delete the other {m}', { n: fmt(selCount), m: fmt(Math.max(0, (onMesh ? (triangles?.count ?? 0) : sampleBox ? view.current.count : sample.total) - selCount)) })
}

/** The strip as things stand (strip.js). */
const strip = () => showStrip({ tool, target, hasMesh: Boolean(meshObj), selected: Boolean(sel), split, took: view?.mesh?.current?.ms })

// ---------------------------------------------------------------- selecting

/** Where on screen, in normalised device coordinates, a pointer is. */
function ndc(e) {
  const r = main.el.getBoundingClientRect()
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]
}

/** Whether shapes take what lies behind too: the strip's Through. */
const through = () => $('#cl-through').getAttribute('aria-pressed') === 'true'

function screenSelection(shape, points) {
  main.camera.updateMatrixWorld()
  const m = new THREE.Matrix4().multiplyMatrices(main.camera.projectionMatrix, main.camera.matrixWorldInverse)
  return { kind: 'screen', shape, points, matrix: [...m.elements], through: through(), viewport: [main.el.clientWidth, main.el.clientHeight] }
}

/**
 * What the view shows of the points, as a selection keeps it (STUDIO.md W10; select.js): the scans switched on and the
 * plane's side kept, each only where something is hidden; null where all of it is shown. The mesh is of no scan: only
 * the plane hides any of it.
 */
function shownNow({ behindPlane = false } = {}) {
  const out = {}
  if (target !== 'mesh' && view.scans.some((s) => s.visible === false)) out.scans = view.scans.filter((s) => s.visible !== false).map((s) => s.k)
  if (!behindPlane && plane && $('#cl-cut').checked) out.plane = planeNow()
  return Object.keys(out).length ? out : null
}
const within = (s, shown) => (shown ? { ...s, shown } : s)
/** A selection with everything it is not selected instead, whatever it carries itself. */
const others = (s) => ({ kind: 'many', op: 'or', parts: [s], invert: true })

/**
 * The selection as it counts now, less what is no longer shown: a scan switched off after it was drawn, or a plane
 * moved over it, is left alone by Delete, and is back in it once shown again.
 */
const selNow = () => {
  const shown = sel && shownNow()
  return shown ? { kind: 'many', op: 'or', parts: [sel], shown } : sel
}

/** Joined into the parts of one that is of the same kind already, so many shapes drawn do not nest one in another. */
const joined = (op, a, b) => (a.kind === 'many' && (a.op ?? 'or') === op && !a.invert && !a.shown && a.parts.length < 64 ? { ...a, parts: [...a.parts, b] } : { kind: 'many', op, parts: [a, b] })

/** The selection made so far, joined with a new one, drawn on what is shown now: added to it, or taken away from it. */
function compose(next, how) {
  if (how === 'replace') return next
  if (how === 'remove') return sel ? folded(joined('and', sel, others(next))) : null
  return sel ? folded(joined('or', sel, next)) : next
}

async function choose(next, how, shown = shownNow()) {
  const before = sel
  sel = compose(within(next, shown), how)
  if ((await preview()) || sel) return
  // Refused: what was selected before it stays.
  sel = before
  if (sel) await preview()
}

/** The shown scans or the plane changed: what is selected counted again on what is shown. */
const shownChanged = () => (sel ? preview() : status())

/** A selection asked for and not answered yet: said beside the count after a moment, so a quick one does not flicker. */
const pending = { timer: null, slow: null, said: false, large: false }
/**
 * The cleanup said to be large: once, the first time a selection is waited for where the scan is too large for the
 * service to keep all the next one goes on from (view.large), or waited for this long (ms) where it has a million points.
 */
let largeSaid = null
const SLOW = 5000
function sayLarge() {
  pending.large = target !== 'mesh' && largeSaid !== job?.id
  if (pending.large) largeSaid = job.id
}
function waitOver() {
  clearTimeout(pending.timer)
  clearTimeout(pending.slow)
  pending.timer = pending.slow = null
  if (!pending.said) return
  pending.said = false
  status()
}

/** The selection worked out, on the points or the mesh, and shown. False where it was refused. */
let previews = 0
async function preview() {
  // Shapes drawn one after another: only the last one's answer is shown.
  const ticket = ++previews
  pending.timer ??= setTimeout(() => {
    pending.said = true
    pending.large = false
    if (view?.large) sayLarge()
    status()
  }, 150)
  pending.slow ??= setTimeout(() => {
    if (pending.large || !((view?.current?.count ?? 0) >= 1e6)) return
    sayLarge()
    if (pending.large) status()
  }, SLOW)
  finding = target === 'mesh' ? previewMesh(ticket) : previewPoints(ticket)
  const ok = await finding
  if (ticket === previews) waitOver()
  return ok
}

/** The points of a selection, asked of the service one at a time (lastonly.js). */
const askPoints = new LastOnly(({ url, body }, signal) => api(url, { method: 'POST', body: JSON.stringify(body), signal }))
const selectUrl = () => `/api/jobs/${job.id}/clean/select`
/** The selection the marks and the count on the screen are of. */
let shownSel = null

/** With Item or Piece in hand, the scan's pieces told apart, and it sorted for Grow, before the first click asks for them. */
function readyPieces() {
  if (job && sample && target === 'points' && (tool === 'item' || tool === 'piece')) api(selectUrl(), { method: 'POST', body: JSON.stringify({ prepare: true, by: growBy() }) }).catch(() => {})
}

/** The selection measured over every point by the service; the sample's points it takes marked. */
async function previewPoints(ticket) {
  if (!sel) {
    selMask = null
    selCount = 0
    paint()
    return true
  }
  let ok = true
  try {
    const r = await askPoints.ask({ url: selectUrl(), body: { selection: selNow(), first: sample.count, box: sampleBox } }, job.id)
    if (!r || ticket !== previews) return true
    selMask = bytesOf(r.first)
    selCount = r.count
    selSize = r.size ?? null
    shownSel = sel
    pending.said = false
  } catch (err) {
    if (ticket !== previews) return true
    ok = false
    // Refused: what is on the screen stays selected.
    sel = selMask ? shownSel : null
    if (!sel) {
      selMask = null
      selCount = 0
    }
    fail(err)
  }
  paint()
  return ok
}

/** The selection as it is being found: a button that acts on it waits for this. */
let finding = null
let acting = false
/** What acts on the selection waits until it is worked out, and pressed again meanwhile is done once: whether to go on. */
async function selected() {
  if (acting || !sel) return false
  acting = true
  try {
    let f
    do {
      f = finding
      await f
    } while (f !== finding)
  } finally {
    acting = false
  }
  return Boolean(sel)
}
/** The triangles selected found by the mesh's worker, less what the plane hides now, and lit (W11, W42). False where they could not be. */
async function previewMesh(ticket) {
  let ok = true
  let got = null
  try {
    if (sel && triangles) got = await triangles.select(sel, shownNow())
  } catch (err) {
    ok = false
    if (ticket === previews) {
      sel = null
      fail(err)
    }
  }
  if (ticket !== previews) return true
  pending.said = false
  selCount = got?.count ?? 0
  selSize = got?.size ?? null
  light(got?.mask ?? null)
  status()
  return ok
}

/** The triangles selected lit on the mesh in the selection's colour (meshselect.js), or none. */
const light = (mask) => triangles?.light(mask)

function clearSelection() {
  previews++
  askPoints.drop()
  sel = null
  selMask = null
  selCount = 0
  waitOver()
  light(null)
  paint()
}

/** The drawing over the view: a rectangle dragged, a lasso drawn, a polygon clicked corner by corner. */
const drawing = { pts: [], start: null, how: 'add', corners: [], cursor: null }

/**
 * A polygon's corners are kept on the scan, not on the screen: each at the depth of the surface under it (else of what
 * the view looks at), so the view can be turned, moved and zoomed between two corners and those set stay where they
 * were clicked. Every other shape is one drag, and lies on the screen as it is let go.
 */
function addCorner(e) {
  const p = ndc(e)
  main.camera.updateMatrixWorld()
  const at = pickAt(e)
  const depth = (at ? new THREE.Vector3(...at) : main.controls.target.clone()).project(main.camera).z
  drawing.corners.push(new THREE.Vector3(p[0], p[1], Math.max(-0.999, Math.min(0.999, depth))).unproject(main.camera))
}
/** The corners on the screen as the view stands now; null where one has gone behind it. */
function cornersNow() {
  main.camera.updateMatrixWorld()
  const back = new THREE.Vector3()
  const out = []
  for (const c of drawing.corners) {
    if (back.copy(c).applyMatrix4(main.camera.matrixWorldInverse).z > -main.camera.near) return null
    const v = c.clone().project(main.camera)
    out.push([v.x, v.y])
  }
  return out
}

/** Whether a shape is half drawn: let go with Esc before the selection is. */
const halfDrawn = () => Boolean(drawing.start || drawing.corners.length)
function dropDrawing() {
  drawing.pts = []
  drawing.start = null
  drawing.corners = []
  clearMarkers('brush')
  drawShape()
}

function drawShape(cursor = null) {
  const c = $('#cl-draw')
  const g = c.getContext('2d')
  g.clearRect(0, 0, c.width, c.height)
  const px = ([x, y]) => [((x + 1) / 2) * c.width, ((1 - y) / 2) * c.height]
  g.strokeStyle = '#ff7a00'
  g.fillStyle = 'rgba(255,122,0,0.12)'
  g.lineWidth = 1.5
  drawing.cursor = cursor
  // The brush's own size round the pointer.
  if (BRUSHES.has(tool) && cursor) {
    const [x, y] = px(cursor)
    g.beginPath()
    g.arc(x, y, brushSize(), 0, Math.PI * 2)
    g.fill()
    g.stroke()
    return
  }
  if (tool === 'line' && drawing.start && cursor) {
    const [a, b] = [px(drawing.start), px(cursor)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (l < 2) return
    const far = (c.width + c.height) / l
    g.setLineDash([6, 4])
    g.beginPath()
    g.moveTo(a[0] - (b[0] - a[0]) * far, a[1] - (b[1] - a[1]) * far)
    g.lineTo(b[0] + (b[0] - a[0]) * far, b[1] + (b[1] - a[1]) * far)
    g.stroke()
    g.setLineDash([])
    g.lineWidth = 2.5
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.lineTo(b[0], b[1])
    g.stroke()
    // The side it takes: an arrow from the line's middle, to the right of the way it is drawn.
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    const n = [-u[1], u[0]]
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const at = (along, across) => [mid[0] + n[0] * along + u[0] * across, mid[1] + n[1] * along + u[1] * across]
    g.beginPath()
    g.moveTo(...mid)
    g.lineTo(...at(34, 0))
    g.stroke()
    g.beginPath()
    g.moveTo(...at(46, 0))
    g.lineTo(...at(32, 8))
    g.lineTo(...at(32, -8))
    g.closePath()
    g.fillStyle = '#ff7a00'
    g.fill()
    return
  }
  if (tool === 'rect' && drawing.start && cursor) {
    const [a, b] = [px(drawing.start), px(cursor)]
    g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1])
    g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1])
    return
  }
  const set = tool === 'polygon' ? (cornersNow() ?? []) : drawing.pts
  const pts = cursor && set.length ? [...set, cursor] : set
  if (tool === 'polygon') {
    g.fillStyle = '#ff7a00'
    for (const [x, y] of set.map(px)) g.fillRect(x - 3, y - 3, 6, 6)
    g.fillStyle = 'rgba(255,122,0,0.12)'
  }
  if (pts.length < 2) return
  g.beginPath()
  pts.map(px).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fill()
  g.stroke()
}

/**
 * Clip, a line drawn across the view: everything on the side its arrow points to, front and back, which is to the right
 * of the way it is drawn (drawn the other way, the other side). Sent as a polygon on screen running far past the view's
 * edges, so the selection is a shape like any other.
 */
function lineSelection(a, b) {
  const d = [b[0] - a[0], b[1] - a[1]]
  const l = Math.hypot(...d)
  const u = [d[0] / l, d[1] / l]
  // On the screen, not in its −1 … 1 squares: a view wider than high would lean the far edge, which does not matter there.
  const n = [u[1], -u[0]]
  const L = 1e4
  const A = [a[0] - u[0] * L, a[1] - u[1] * L]
  const B = [b[0] + u[0] * L, b[1] + u[1] * L]
  const pts = [A, B, [B[0] + n[0] * L, B[1] + n[1] * L], [A[0] + n[0] * L, A[1] + n[1] * L]]
  return { ...screenSelection('polygon', pts), through: true, viewport: undefined }
}

function finishPolygon() {
  const pts = cornersNow()
  if (pts && pts.length < 3) return notify(t('A polygon needs three corners: click one more place.'))
  dropDrawing()
  if (!pts) return notify(t('A corner of the polygon is behind you now: draw it again.'), { bad: true })
  choose(screenSelection('polygon', pts), drawing.how)
}

/** Whether a place on the scan is on the side the plane shows (all of it is, with none or nothing hidden). */
function onShownSide(p) {
  return !plane || !$('#cl-cut').checked || plane.cut.distanceToPoint(p) >= 0
}

/** The handle of the plane, or of a scan being moved, where the pointer is on one: a press there is the handle's (W5). */
function handleUnder(e) {
  for (const g of [plane?.gizmo, moving?.gizmo]) {
    if (!g?.enabled) continue
    if (g.dragging) return g
    g.pointerHover(g._getPointer(e))
    if (g.axis) return g
  }
  return null
}

/** The point of the cloud under the pointer, in the main view (the nearest the ray passes): [x, y, z], or null. */
function pickAt(e, reach = 2) {
  const r = main.el.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.params.Points.threshold = spacingNow() * reach
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), main.camera)
  // The mesh where it is shown: the first face the ray meets.
  if (meshObj?.visible) {
    const onMesh = triangles.met(ray, meshObj, onShownSide)
    if (onMesh) return onMesh
  }
  const hits = ray.intersectObjects(main.layers.filter((l) => l.points.visible).map((l) => l.points)).filter((h) => onShownSide(h.point)).sort((a, b) => a.distanceToRay - b.distanceToRay || a.distance - b.distance)
  // Of those the ray passes near, the nearest the camera among the closest few: the surface seen, not one behind it.
  const front = hits.slice(0, 12).sort((a, b) => a.distance - b.distance)[0]
  return front ? front.point.toArray() : null
}

/** The cloud's spacing, as its scans were read: what a brush, a grow and a pick are sized by. */
const spacingNow = () => Math.max(0.05, Math.min(...view.scans.map((s) => s.spacing || 0.5)))
/** What Grow and Shrink go by on the points, mm. */
const growBy = () => spacingNow() * 2

/** A brush stroke: spheres along the surface under the pointer, a brush's width at that depth. */
const stroke = { centres: [], radius: 0, full: false }

function brushRadius(at) {
  // The brush's size in pixels, at the point's distance from the camera.
  const d = main.camera.position.distanceTo(new THREE.Vector3(...at))
  return (brushSize() * 2 * d * Math.tan((main.camera.fov * Math.PI) / 360)) / Math.max(1, main.el.clientHeight)
}

function brushAt(e) {
  const at = pickAt(e)
  if (!at) return
  if (!stroke.radius) stroke.radius = brushRadius(at)
  const did = addPlace(stroke.centres, at, stroke.radius)
  // No more of it taken: said once, as it happens.
  if (did === 'full' && !stroke.full) {
    stroke.full = true
    notify(t('This stroke is as long as one can be: from here on nothing more is painted. Let go, and paint the rest as a second stroke.'))
  }
  if (did !== 'added') return
  marker(at, stroke.radius * 0.5, 0xff7a00, 'brush')
}

/** A stroke's spheres as one selection: groups of 60 joined (a selection takes 64 parts at most). */
function strokeSelection() {
  const spheres = stroke.centres.map((c) => ({ kind: 'sphere', centre: c, radius: stroke.radius }))
  const groups = []
  for (let i = 0; i < spheres.length; i += 60) groups.push(spheres.length - i === 1 ? spheres[i] : { kind: 'many', op: 'or', parts: spheres.slice(i, i + 60) })
  return groups.length === 1 ? groups[0] : { kind: 'many', op: 'or', parts: groups.slice(0, 60) }
}

/** A small sphere marking a place in the main view (a brush's dab, a picked point), kept in a named group. */
function marker(at, radius, colour, group) {
  const dot = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), new THREE.MeshBasicMaterial({ color: colour, depthTest: false, transparent: true, opacity: 0.8 }))
  dot.position.set(...at)
  dot.renderOrder = 3
  dot.userData.group = group
  main.marks.add(dot)
}

function clearMarkers(group) {
  for (const m of [...main.marks.children]) if (!group || m.userData.group === group) main.marks.remove(m)
}

/** A click with a tool that takes a place: a piece selected, a base point, a dot added. */
function placeClick(e) {
  // A click between the points of a thin place takes the nearest of them.
  const at = pickAt(e) ?? (tool === 'mark3' ? null : pickAt(e, 8))
  // A marker for the cutting plane (K66): a click in the hole Revo Scan cut where the dot was still finds it.
  if (tool === 'mark3') return pickMarkNear(e, at)
  if (!at) return
  if (tool === 'plane3') return planeClick(at)
  if (tool === 'measure') return measureAt(at)
  if (tool === 'piece') return choose({ kind: 'piece', point: at }, howOf(e, takesAway()))
  if (tool === 'item') return choose({ kind: 'item', point: at }, howOf(e, takesAway()))
  if (tool === 'alike') return alikeAt(at, howOf(e, takesAway()))
  if (tool === 'bridge') {
    bridgePicks.push(at)
    marker(at, spacingNow() * 4, 0x2f81f7, 'bridge')
    if (bridgePicks.length < 2) return
    const [from, to] = bridgePicks
    bridgePicks = []
    clearMarkers('bridge')
    setTool('orbit')
    return addMeshStep('bridge', { from, to })
  }
  if (tool === 'dot') {
    const d = Number($('#cl-dot-size').value)
    addedDots.push({ centre: at, d, keep: true, how: 'added' })
    showDots()
    return
  }
  if (tool === 'axes') {
    const a = axesPicks
    if (!a.flat) {
      a.flat = at
      marker(at, spacingNow() * 4, 0x22a06b, 'axes')
      return notify(t('The flat is picked: now click a side face for the X axis, or Shift-click two points along an edge. Enter goes on without a line.'))
    }
    if (a.line === undefined) {
      marker(at, spacingNow() * 4, 0x2f81f7, 'axes')
      if (e.shiftKey && !a.from) {
        a.from = at
        return notify(t('Now Shift-click a second point along the edge.'))
      }
      a.line = a.from ? { from: a.from, to: at } : { flat: at }
      return notify(t('The line is picked: now click the point to be the origin.'))
    }
    marker(at, spacingNow() * 4, 0xd9534f, 'axes')
    return placeAxes(at)
  }
  if (tool === 'base3') {
    basePicks.push(at)
    marker(at, spacingNow() * 4, 0x2f81f7, 'base')
    if (basePicks.length < 3) return
    const pts = basePicks
    basePicks = []
    clearMarkers('base')
    setTool('orbit')
    // The part's side: the side of the three points' plane more of the sample lies on (the base has nothing under it).
    const u = pts[1].map((v, a) => v - pts[0][a])
    const w = pts[2].map((v, a) => v - pts[0][a])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    let above = 0
    let below = 0
    for (let i = 0; i < sample.count; i += 7) {
      const s = (sample.positions[3 * i] - pts[0][0]) * n[0] + (sample.positions[3 * i + 1] - pts[0][1]) * n[1] + (sample.positions[3 * i + 2] - pts[0][2]) * n[2]
      if (s > 0) above++
      else below++
    }
    const towards = pts[0].map((v, a) => v + n[a] * (above >= below ? 1 : -1))
    addStep('base', { points: pts, towards })
  }
}

/** The axes picked made a step: the line left out where none was picked (K28's flat and origin). */
function placeAxes(origin) {
  const { flat, line } = axesPicks
  axesPicks = noAxes()
  clearMarkers('axes')
  setTool('orbit')
  return addStep('place', line ? { flat, line, origin } : { flat, origin })
}

/**
 * The tools' own presses, taken on the view's box before its canvas sees them (W5): only the left button, and only where
 * the tool draws with it. Every other button, the wheel, Ctrl + drag, Shift + drag and a press on the plane's handle go
 * on to the canvas and move the view or the handle, whatever tool is held.
 */
function initDrawing() {
  const c = $('#cl-draw')
  const el = main.el
  const drawn = () => tool !== 'orbit' && !split
  const clicks = CLICKS
  const on = (what, fn) => el.addEventListener(what, fn, true)
  // The left button, a finger, a pen's tip, or its eraser end, which takes away (W64).
  const draws = (e) => e.button === 0 || isEraser(e)
  let downAt = null
  /** The press that set the polygon's last corner. */
  let corner = null
  on('pointerdown', (e) => {
    if (!drawn() || !draws(e) || !e.isPrimary || handleUnder(e)) return
    const p = ndc(e)
    if (clicks.has(tool)) {
      // A click is the tool's; moved with the button down, it turns the view as Turn does.
      downAt = [e.clientX, e.clientY]
      return
    }
    if (leftDoes(e, true) !== 'draw') return
    e.stopPropagation()
    if (tool !== 'polygon') el.setPointerCapture(e.pointerId)
    if (!drawing.corners.length) drawing.how = howOf(e, takesAway())
    if (BRUSHES.has(tool)) {
      stroke.centres = []
      stroke.radius = 0
      stroke.full = false
      drawing.start = p
      return brushAt(e)
    }
    if (tool === 'polygon') {
      addCorner(e)
      corner = e.pointerId
      return drawShape(p)
    }
    drawing.start = p
    drawing.pts = [p]
  })
  on('pointermove', (e) => {
    if (!drawn() || clicks.has(tool)) return
    const p = ndc(e)
    if (tool === 'polygon') return drawing.corners.length && drawShape(p)
    if (BRUSHES.has(tool)) drawShape(p)
    if (!drawing.start) return
    e.stopPropagation()
    if (BRUSHES.has(tool)) return brushAt(e)
    if (tool === 'lasso') {
      const last = drawing.pts.at(-1)
      if (Math.hypot((p[0] - last[0]) * c.width, (p[1] - last[1]) * c.height) > 6) drawing.pts.push(p)
    }
    drawShape(p)
  })
  // Called off, by a second finger (fingers.js) or the system: nothing of it stays, nor of a handle moved.
  on('pointercancel', (e) => {
    downAt = null
    if (drawing.start) dropDrawing()
    if (corner === e.pointerId && drawing.corners.pop()) drawShape()
    corner = null
    for (const g of [plane?.gizmo, moving?.gizmo]) {
      if (!g?.dragging) continue
      g.reset()
      g.pointerUp(null)
    }
  })
  el.addEventListener('pointerleave', () => BRUSHES.has(tool) && !drawing.start && drawShape())
  // The view moved between two corners of a polygon: they go with the scan.
  main.controls.addEventListener('change', () => drawing.corners.length && drawShape(drawing.cursor))
  on('pointerup', (e) => {
    corner = null
    if (!drawn() || !draws(e)) return
    if (clicks.has(tool)) {
      if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5) placeClick(e)
      downAt = null
      return
    }
    if (tool === 'polygon' || !drawing.start) return
    e.stopPropagation()
    if (tool === 'brush') {
      drawing.start = null
      clearMarkers('brush')
      if (stroke.centres.length) choose(strokeSelection(), drawing.how)
      return
    }
    if (tool === 'msmooth') {
      drawing.start = null
      clearMarkers('brush')
      // The mesh smoothed where painted: the whole stroke, one step.
      if (stroke.centres.length) addMeshStep('smooth', { spheres: stroke.centres.map((c) => ({ centre: c, radius: stroke.radius })) })
      return
    }
    const p = ndc(e)
    const start = drawing.start
    const pts = drawing.pts
    drawing.start = null
    drawing.pts = []
    drawShape()
    if (tool === 'rect' && Math.abs(p[0] - start[0]) * c.width > 6 && Math.abs(p[1] - start[1]) * c.height > 6) choose(screenSelection('rect', [start, p]), drawing.how)
    if (tool === 'lasso' && pts.length >= 3) choose(screenSelection('polygon', pts), drawing.how)
    if (tool === 'line' && Math.hypot((p[0] - start[0]) * c.width, (p[1] - start[1]) * c.height) > 12) choose(lineSelection(start, p), drawing.how)
  })
  el.addEventListener('dblclick', () => tool === 'polygon' && drawing.corners.length && finishPolygon())
}

/** The places half picked for a plane, a base, the axes or a bridge let go; the tool stays. */
function dropPicks() {
  planePicks = []
  basePicks = []
  bridgePicks = []
  axesPicks = noAxes()
  for (const group of ['planepick', 'base', 'bridge', 'axes']) clearMarkers(group)
}

function setTool(name) {
  // A tool of the mesh turns the strip to the mesh, one for points alone back to them; the others select either.
  if (ON_MESH.includes(name)) setTarget('mesh')
  else if (ON_POINTS.includes(name)) setTarget('points')
  // Left of the line across the view (K84) is the scan as read, which no tool works on.
  if (name !== 'orbit' && wipe?.on) {
    compareAfter()
    compare()
  }
  tool = name
  for (const b of document.querySelectorAll('[data-cl-tool]')) b.setAttribute('aria-pressed', String(b.dataset.clTool === name))
  main.el.classList.toggle('drawing', name !== 'orbit' && !split && !CLICKS.has(name))
  main.el.classList.toggle('picking', CLICKS.has(name) && !split)
  drawing.pts = []
  drawing.start = null
  drawing.corners = []
  measuring(name === 'measure')
  alikeHeld(name === 'alike', view?.current)
  if (name !== 'plane3') {
    planePicks = []
    clearMarkers('planepick')
  }
  if (name !== 'base3') {
    basePicks = []
    clearMarkers('base')
  }
  if (name !== 'axes') {
    axesPicks = noAxes()
    clearMarkers('axes')
  }
  if (name !== 'bridge') {
    bridgePicks = []
    clearMarkers('bridge')
  }
  $('#cl-plane-marks').setAttribute('aria-pressed', String(name === 'mark3'))
  // The plane's handle is out of the way while a new place for it is picked: it stands on the scan, over what is clicked.
  if (plane) plane.gizmo.enabled = plane.gizmo.getHelper().visible = name !== 'plane3' && name !== 'mark3'
  strip()
  drawShape()
  readyPieces()
}

/**
 * What the tools act on (W7). The view shows it: the mesh for the mesh, the points for the points. A selection is of the
 * one or the other: it is let go as they change, and the tool held stays where it works on both.
 */
function setTarget(what, { show = true } = {}) {
  if (what === 'mesh' && !meshObj) what = 'points'
  if (what === target) return
  clearSelection()
  stopPlaneEditing()
  target = what
  if ((what === 'mesh' ? ON_POINTS : ON_MESH).includes(tool)) setTool('orbit')
  if (show && meshObj && $('#cl-show').value !== 'both') {
    $('#cl-show').value = what
    showWhat()
  }
  status()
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
    gizmo.addEventListener('dragging-changed', (e) => {
      main.controls.enabled = !e.value
      if (!e.value) shownChanged()
      // Moved by hand: no longer through the markers picked (K66).
      if (e.value && plane?.through) {
        plane.through = null
        marks3.picks = []
        showPlaneMarks(t('Moved off the markers: the plane is now set by hand.'))
      }
    })
    gizmo.addEventListener('objectChange', clip)
    main.scene.add(mesh, gizmo.getHelper())
    plane = { mesh, gizmo, cut: new THREE.Plane(), through: null }
    loadFilePlanes()
  }
  $('#cl-plane').setAttribute('aria-pressed', String(Boolean(plane)))
  $('#cl-plane-box').hidden = !plane
  if (!plane) {
    marks3.picks = []
    $('#cl-plane-pick').hidden = true
    clearMarkers('plane3')
    stopPlaneEditing()
    if (tool === 'mark3' || tool === 'plane3') setTool('orbit')
  }
  clip()
  shownChanged()
}

/** The plane set where it goes: its middle at point, its arrow (the side kept) along arrow. */
function setPlane(point, arrow) {
  plane.mesh.position.set(...point)
  plane.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...arrow).normalize())
  clip()
  shownChanged()
}

/** A direction across a plane, turned to the side more of the scan is on: the side its arrow keeps. */
function towardsMore({ point, normal }) {
  let above = 0
  let below = 0
  for (let i = 0; i < (sample?.count ?? 0); i += 7) {
    const s = (sample.positions[3 * i] - point[0]) * normal[0] + (sample.positions[3 * i + 1] - point[1]) * normal[1] + (sample.positions[3 * i + 2] - point[2]) * normal[2]
    if (s > 0) above++
    else below++
  }
  return above >= below ? normal : normal.map((v) => -v)
}

/** The plane no longer set by markers: their picks and list put away. */
function dropPlaneMarks() {
  marks3.picks = []
  if (plane) plane.through = null
  $('#cl-plane-pick').hidden = true
  clearMarkers('plane3')
}

/** Three places clicked on the scan, and the plane through them (W9). */
function planeClick(at) {
  planePicks.push(at)
  marker(at, spacingNow() * 4, 0x2f81f7, 'planepick')
  if (planePicks.length < 3) return
  const p = planeOfThree(planePicks)
  planePicks = []
  clearMarkers('planepick')
  if (!p) return notify(t('The three places lie nearly in a line: click three spread as a triangle.'), { bad: true })
  setTool('orbit')
  setPlane(p.point, towardsMore(p))
}

/** The plane laid on the points selected (W9): those of them the view holds. */
async function planeToSelection() {
  if (!(await selected())) return
  const P = []
  if (target !== 'mesh') for (let i = 0; i < (selMask?.length ?? 0); i++) if (selMask[i]) P.push(sample.positions[3 * i], sample.positions[3 * i + 1], sample.positions[3 * i + 2])
  const p = target === 'mesh' ? await triangles?.plane().catch(() => null) : fitPlane(P)
  if (!plane) return
  if (!p) return notify(t('The selection sets no plane: select a flat piece of the scan.'), { bad: true })
  dropPlaneMarks()
  setPlane(p.point, towardsMore(p))
}

/** What the plane cuts away, as a step's selection: the side away from its arrow, through the markers where it is, of the scans shown. */
const behindPlane = () => within(planeSelection(), shownNow({ behindPlane: true }))
function planeSelection() {
  const { point, normal } = planeNow()
  if (!plane.through) return { kind: 'plane', point, normal: normal.map((v) => -v) }
  // The markers' own normal, (b − a) × (c − a), turned round where it points the arrow's way.
  const n0 = planeThrough(plane.through).normal
  return { kind: 'plane', through: plane.through, flip: n0[0] * normal[0] + n0[1] * normal[1] + n0[2] * normal[2] > 0 }
}

// ---------------------------------------------------------------- the cutting plane through three markers (K66)

/** The markers the scan has (its marker files' and the dots found), null until read; the three picked, their centres. */
const marks3 = { list: null, picks: [] }
/** The plane step being changed (a click on its words, Engineer), or null. */
let planeEditing = null
/** The mesh's cut at a plane being changed the same way (W11), or null. */
let cutEditing = null

const sameAt = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.01

/** The words for a plane the three markers cannot set (plane3.js planeThrough). */
function planeRefused(r) {
  if (r.error === 'close') return tu('Two of the three markers are {mm} mm apart: pick three different markers, at least {min} mm apart.', { mm: len(r.apart, 1), min: lenAsIs(2) })
  return tu('The three markers lie nearly in a line (the third {off} mm off it, {need} mm needed): pick markers spread as a triangle.', { off: len(r.off, 1), need: len(r.need, 1) })
}

/** Said where a marker file was read, but none of its markers lies on the scan: '' where that is not so. */
const offScanWords = (n) => (n ? tn(n, 'The marker file lists {n} marker, but it does not lie on this scan: what it was on, such as the mat, was cut away before the scan was saved.', 'The marker file lists {n} markers, but none lies on this scan: what they were on, such as the mat, was cut away before the scan was saved.') : '')

/** Picking on: the markers read (once), ringed in the view and listed; a click near one picks it. */
async function startPlaneMarks() {
  if (!plane) togglePlane()
  unfold()
  setTool('mark3')
  $('#cl-plane-pick').hidden = false
  if (!marks3.list) {
    showPlaneMarks(t('Looking for the markers…'))
    const gone = leaving()
    try {
      const r = await api(`/api/jobs/${job.id}/clean/analyse/dots`, { method: 'POST', body: JSON.stringify({ listed: true }) })
      if (gone()) return
      marks3.list = r.dots
      marks3.offScan = r.offScan ?? 0
    } catch (err) {
      if (gone()) return
      $('#cl-plane-pick').hidden = true
      if (tool === 'mark3') setTool('orbit')
      return fail(err)
    }
  }
  showPlaneMarks()
}

/** The markers ringed (the picked ones blue) and listed, with a note: what to do next, or what was said. */
function showPlaneMarks(said = null) {
  const list = marks3.list ?? []
  const picked = (c) => marks3.picks.findIndex((p) => sameAt(p, c))
  const n = marks3.picks.length
  $('#cl-plane-pick-note').textContent =
    said ??
    (marks3.list && !list.length
      ? marks3.offScan
        ? `${offScanWords(marks3.offScan)} ${t('Set the plane by hand.')}`
        : t('No markers found on this scan. Set the plane by hand, or add the dots the search missed with Marker dots.')
      : n === 3 && plane?.through
        ? t('The plane goes through the three markers. Flip turns which side is kept; Delete what it hides cuts the other side away.')
        : t('Click near three markers, or tick three in the list: {n} of 3 picked.', { n }))
  $('#cl-plane-list').innerHTML = list
    .map((d, i) => {
      const k = picked(d.centre)
      return `<li data-mark="${i}" class="${k >= 0 ? 'picked' : ''}"><label><input type="checkbox" ${k >= 0 ? 'checked' : ''}> <span>${esc(t('Marker {n}', { n: i + 1 }))}</span></label> <span class="dim small">${esc(t('{d} mm dot', { d: d.d }))} · ${esc(d.how.split('+').map((h) => HOW[h]?.() ?? h).join(', '))}${d.doubtful ? ` · ${esc(t('doubtful'))}` : ''}</span></li>`
    })
    .join('')
  clearMarkers('plane3')
  for (const d of list) {
    const r = d.d / 2 + 1
    const on = picked(d.centre) >= 0
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + Math.max(0.4, r * (on ? 0.35 : 0.15)), 32), new THREE.MeshBasicMaterial({ color: on ? 0x2f81f7 : 0xff7a00, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }))
    ring.position.set(...d.centre)
    if (d.normal) ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...d.normal))
    else ring.lookAt(main.camera.position)
    ring.renderOrder = 3
    ring.userData.group = 'plane3'
    main.marks.add(ring)
  }
}

/** A marker picked or let go; with three, the plane set through them, its arrow to the side more of the scan is on. */
function toggleMark(centre) {
  const at = marks3.picks.findIndex((p) => sameAt(p, centre))
  if (at >= 0) {
    marks3.picks.splice(at, 1)
    if (plane) plane.through = null
    return showPlaneMarks()
  }
  if (marks3.picks.length >= 3) return showPlaneMarks(t('Three markers are picked: untick one first.'))
  marks3.picks.push(centre)
  if (marks3.picks.length < 3) return showPlaneMarks()
  const r = planeThrough(marks3.picks)
  if (r.error) {
    // The last one let go: the two kept, another to pick.
    marks3.picks.pop()
    notify(planeRefused(r), { bad: true })
    return showPlaneMarks(planeRefused(r))
  }
  if (!plane) togglePlane()
  setPlane(r.point, towardsMore(r))
  plane.through = r.through
  showPlaneMarks()
}

/** A click in the view: the marker shown nearest it on screen (within 30 px), the one nearest the surface hit first. */
function pickMarkNear(e, at) {
  const list = marks3.list ?? []
  const box = main.el.getBoundingClientRect()
  const near = []
  for (const d of list) {
    const v = new THREE.Vector3(...d.centre).project(main.camera)
    if (v.z > 1) continue
    const px = Math.hypot(box.left + ((v.x + 1) / 2) * box.width - e.clientX, box.top + ((1 - v.y) / 2) * box.height - e.clientY)
    if (px <= 30) near.push({ d, px, mm: at ? Math.hypot(d.centre[0] - at[0], d.centre[1] - at[1], d.centre[2] - at[2]) : Infinity })
  }
  if (!near.length) return showPlaneMarks(t('No marker near there: click on one of the rings.'))
  const onSurface = near.filter((c) => c.mm <= Math.max(10, c.d.d * 1.5)).sort((a, b) => a.mm - b.mm)[0]
  toggleMark((onSurface ?? near.sort((a, b) => a.px - b.px)[0]).d.centre)
}

// ---------------------------------------------------------------- the cutting plane from a P3 file (K66, K61)

/** The cutting planes the scans' marker files hold (a P3's), placed with their scans; the one the next click sets. */
const filePlanes = { list: [], next: 0 }

/** The files' planes read each time the plane is shown (an alignment may have moved the scans); the button shown where there is one. */
async function loadFilePlanes() {
  $('#cl-plane-file').hidden = true
  const gone = leaving()
  let list = []
  try {
    list = (await api(`/api/jobs/${job.id}/clean/analyse/planes`, { method: 'POST', body: '{}' })).planes ?? []
  } catch {
    /* none */
  }
  if (gone()) return
  filePlanes.list = list
  filePlanes.next = 0
  $('#cl-plane-file').hidden = !plane || !filePlanes.list.length
}

/** The plane set as a P3 file holds it, its arrow along the file's normal (Flip turns it); with several files, each click the next. */
function planeFromFile() {
  const list = filePlanes.list
  if (!plane || !list.length) return
  const at = filePlanes.next % list.length
  const p = list[at]
  filePlanes.next++
  if (tool === 'mark3') setTool('orbit')
  dropPlaneMarks()
  setPlane(p.point, p.normal)
  notify(
    list.length > 1
      ? t('The plane from {file} ({n} of {m}: a click again for the next). Flip turns which side is kept; Delete what it hides cuts the other side away.', { file: p.name, n: at + 1, m: list.length })
      : t('The plane from {file}. Flip turns which side is kept; Delete what it hides cuts the other side away.', { file: p.name }),
  )
}

/** A plane step (a click on its words, Engineer): the plane set as it was, to change and keep again. */
function editPlaneStep(s) {
  const p = s.params.selection
  setTarget('points')
  if (!plane) togglePlane()
  unfold()
  planeEditing = s.id
  $('#cl-plane-del').textContent = t('Change the step')
  for (const li of document.querySelectorAll('#cl-steps li')) li.classList.toggle('picked', li.dataset.step === s.id)
  if (p.through) {
    const r = planeThrough(p.through, p.flip)
    // The step cuts the side its normal points to: the arrow, the side kept, the other way.
    setPlane(r.point, r.normal.map((v) => -v))
    plane.through = r.through
    marks3.picks = r.through.map((c) => [...c])
    startPlaneMarks()
  } else {
    setPlane(p.point, p.normal.map((v) => -v))
    plane.through = null
  }
  notify(t('Changing the step: pick other markers, flip the plane or move it, then press “Change the step”.'))
}

/** The mesh's cut at a plane (a click on its words, Engineer): the plane set as it was, to change and cut at again (W11). */
function editCutStep(s) {
  setTarget('mesh')
  if (!plane) togglePlane()
  unfold()
  dropPlaneMarks()
  setPlane(s.params.point, s.params.normal)
  cutEditing = s.id
  $('#cl-plane-cap').checked = s.params.cap
  $('#cl-plane-cut').textContent = t('Change the step')
  notify(t('Changing the cut: move or flip the plane, then press “Change the step”.'))
}

/** The mesh cut where the plane stands, the side its arrow points to kept: closed flat, or left open (W11). */
function cutMesh(cap) {
  if (!plane) return
  const params = { ...planeNow(), cap }
  const id = cutEditing
  stopPlaneEditing()
  if (!id) return addMeshStep('cut', params)
  return changed(api(`/api/jobs/${job.id}/clean/meshsteps/${id}`, { method: 'PATCH', body: JSON.stringify({ params }) }))
}

function stopPlaneEditing() {
  cutEditing = null
  $('#cl-plane-cut').textContent = t('Cut the mesh here')
  planeEditing = null
  $('#cl-plane-del').textContent = t('Delete what it hides')
  for (const li of document.querySelectorAll('#cl-steps li.picked')) li.classList.remove('picked')
}

/** The plane as it stands: { point, normal } (the side its arrow points to is kept). */
function planeNow() {
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(plane.mesh.quaternion).normalize()
  return { point: plane.mesh.position.toArray(), normal: n.toArray() }
}

/** What is behind the plane hidden, or not: the points, the mesh however it is coloured, the scans as read. */
function clip() {
  const cuts = Boolean(plane && $('#cl-cut').checked)
  if (cuts) {
    const { point, normal } = planeNow()
    plane.cut.setFromNormalAndCoplanarPoint(new THREE.Vector3(...normal), new THREE.Vector3(...point))
  }
  for (const m of [main.material, beforeLayer?.material, ...Object.values(meshLooks ?? {})]) {
    if (!m) continue
    // The plane itself is moved in place; a material is made again only as the cut comes or goes.
    if (Boolean(m.clippingPlanes?.length) === cuts && (!cuts || m.clippingPlanes[0] === plane.cut)) continue
    m.clippingPlanes = cuts ? [plane.cut] : []
    m.needsUpdate = true
  }
  sliceChanged()
}

// ---------------------------------------------------------------- two panes

function toggleSplit() {
  split = !split
  if (split && wipe?.on) {
    compareAfter()
    compare()
  }
  $('#cl-split').setAttribute('aria-pressed', String(split))
  $('#cl-view-b').hidden = !split
  $('#cl-pairs').hidden = !split
  // The plane and the cube are the one view's: put aside while there are two.
  if (split && plane) togglePlane()
  $('#cl-cube').hidden = split
  if (split && !other.renderer) {
    makePane(other, $('#cl-view-b'))
    other.renderer.domElement.addEventListener('pointerdown', (e) => pickStart(other, e))
    other.renderer.domElement.addEventListener('pointerup', (e) => pickEnd(other, e))
    other.renderer.domElement.addEventListener('pointermove', (e) => pickMove(other, e))
    other.renderer.domElement.addEventListener('pointercancel', () => pickOff(other))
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
  // Side by side, both scans whole; one view again, the place it looks at.
  maybeDetail()
}

/**
 * A click (not a drag) in a pane picks the scan's point under it: the next pair's point there, snapped to a marker
 * dot's or a round hole's centre near it (CLEANUP.md K26). A picked point pressed and dragged moves along the scan.
 */
const downAt = new Map()
let dragging = null
/** The scan's point under the pointer in a pane, or null. */
function paneHit(p, e) {
  const r = p.renderer.domElement.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.params.Points.threshold = (view.scans[0]?.spacing || 0.5) * 2
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), p.camera)
  const hits = ray.intersectObjects(p.layers.filter((l) => l.points.visible).map((l) => l.points)).sort((a, b) => a.distanceToRay - b.distanceToRay || a.distance - b.distance)
  return hits[0]?.point ?? null
}
/** The picked point in a pane within a few pixels of the pointer: its number in the list, or -1. */
function pickUnder(p, e) {
  const r = p.renderer.domElement.getBoundingClientRect()
  let best = -1
  let bestD = 12
  p.marks.children.forEach((m, i) => {
    const s = m.position.clone().project(p.camera)
    const d = Math.hypot(((s.x + 1) / 2) * r.width + r.left - e.clientX, ((1 - s.y) / 2) * r.height + r.top - e.clientY)
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  return best
}
/** A picked point snapped where the service finds a dot or a rim near it: moved there, the pairs checked again. */
function snapPick(p, list, i) {
  if (!$('#cl-pairs-snap').checked) return
  const at = list[i]
  post('snap', { point: at })
    .then((r) => {
      // Moved or let go meanwhile, with the pairs or with the part they were picked on.
      if (!r.snap || list[i] !== at || (list !== pairs.a && list !== pairs.b)) return
      list[i] = r.snap.at
      p.marks.children[i]?.position.set(...r.snap.at)
      $('#cl-pairs-errors').textContent = r.snap.kind === 'dot' ? t('Snapped to a marker dot’s centre') : tu('Snapped to a hole’s centre, {mm} mm across', { mm: lenAsIs(r.snap.d) })
      pairsChanged()
    })
    .catch(() => {})
}
function pickStart(p, e) {
  downAt.set(p, [e.clientX, e.clientY])
  if (!split) return
  const i = pickUnder(p, e)
  if (i < 0) return
  // A picked point pressed: dragged along the scan, the view held still meanwhile.
  const list = p === main ? pairs.a : pairs.b
  dragging = { p, i, list, was: list[i] }
  p.controls.enabled = false
  p.renderer.domElement.setPointerCapture(e.pointerId)
}
function pickMove(p, e) {
  if (dragging?.p !== p) return
  const at = paneHit(p, e)
  if (!at) return
  dragging.list[dragging.i] = at.toArray()
  p.marks.children[dragging.i]?.position.copy(at)
}
/** A press in a pane called off (W64): no point is picked, and one being dragged is back where it was. */
function pickOff(p) {
  downAt.delete(p)
  if (dragging?.p !== p) return
  const { list, i, was } = dragging
  dragging = null
  p.controls.enabled = true
  list[i] = was
  p.marks.children[i]?.position.set(...was)
}
function pickEnd(p, e) {
  const d = downAt.get(p)
  if (dragging?.p === p) {
    const { list, i } = dragging
    dragging = null
    p.controls.enabled = true
    snapPick(p, list, i)
    status()
    pairsChanged()
    return
  }
  if (!split || !d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 4) return
  const hit = paneHit(p, e)
  if (!hit) return
  const spacing = view.scans[0]?.spacing || 0.5
  const list = p === main ? pairs.a : pairs.b
  list.push(hit.toArray())
  const dot = new THREE.Mesh(new THREE.SphereGeometry(spacing * 2.5, 12, 8), new THREE.MeshBasicMaterial({ color: PALETTE[(list.length - 1) % PALETTE.length].map((v) => Math.round(v * 255)).reduce((s, v) => s * 256 + v, 0), depthTest: false }))
  dot.position.copy(hit)
  dot.renderOrder = 3
  p.marks.add(dot)
  status()
  pairsChanged()
  snapPick(p, list, list.length - 1)
}

function clearPairs() {
  pairs.a = []
  pairs.b = []
  for (const p of [main, other]) p.marks?.clear()
  status()
  pairsChanged()
}

// ---------------------------------------------------------------- aligning (CLEANUP.md phase 3)

/** A proposal on show ({ how, scans: [{ k, name, placed, fixed, delta, pose, … }] }), its moves shown on the scans' layers. */
let proposal = null
/** The gaps between the scans for the points shown (K29): { sample, values, gate, scans }. */
let gaps = null
/** A scan being moved by hand (K28): { k, s, pivot, gizmo, layer }. */
let moving = null

const WHY = {
  ambiguous: () => t('not placed: it fits as well turned another way (a part that looks the same turned). Use three points.'),
  conflict: () => t('not placed: its best fit passes through the others or stands off them. Use three points.'),
  little: () => t('not placed: too little in common with the others (a tenth of it at least).'),
  empty: () => t('not placed: no points left in it.'),
  markers: () => t('not placed: fewer than three marker dots in common.'),
  frame: () => t('not placed: fewer than six markers in common with the marker frame and the others (a few match by chance among a mat’s many).'),
}
/** A scan not placed for a doubt, its best fit shown in its place (align.js doubt): why, and that it is for the person to judge. */
const DOUBT = {
  conflict: (d) => t('not placed for certain: its best fit, shown, passes through the others in places ({pct} % of it). Two scans seeing an edge differently do that; so does a wrong fit. Look it over: tick it to keep it, or use three points.', { pct: Math.max(1, Math.round((d.inside ?? 0) * 100)) }),
  ambiguous: () => t('not placed for certain: its best fit, shown, is one of two nearly as good (a part that looks the same turned). Look it over: tick it to keep it, or use three points.'),
  sheet: () => t('not placed for certain: it is the far side of a sheet, sharing only its edges with the others, which do not fix how far apart the two sides lie; its best fit, shown, may lie a little off across the sheet. Look it over: tick it to keep it, or use three points.'),
}

const swatchOf = (k) => PALETTE[k % PALETTE.length].map((v) => Math.round(v * 255)).join(',')
const scanOf = (k) => view.scans.find((x) => x.k === k)

/** Each scan's layers moved by its proposed move (deltas: { k: 16 numbers }), or put back (none). */
function previewMoves(deltas = null) {
  for (const p of [main, other]) {
    for (const l of p.layers ?? []) {
      const d = deltas?.[l.k]
      l.points.matrixAutoUpdate = false
      if (d) l.points.matrix.fromArray(d)
      else l.points.matrix.identity()
      l.points.matrixWorldNeedsUpdate = true
    }
  }
}

/** A distance in mm as the proposal says it: to a thousandth. */
const mm3 = (v) => (v === null || v === undefined ? '–' : lenAsIs(Number(v).toFixed(3)))

/** A placed scan's result, in a few words. */
function placedWords(s) {
  if (s.fixed) return t('held still')
  if (!s.placed && s.doubt && DOUBT[s.why]) return `${DOUBT[s.why](s.doubt)} ${tu('{pct} % on the others, {mm} mm apart', { pct: Math.round((s.doubt.overlap ?? 0) * 100), mm: mm3(s.doubt.rms) })}`
  if (!s.placed) return WHY[s.why]?.() ?? t('not placed')
  if (s.errors) {
    const worst = Math.max(...s.errors)
    const pairsSay = tu('the pairs {mm} mm apart at most', { mm: lenAsIs(worst.toFixed(2)) })
    return s.fine?.used ? `${pairsSay}; ${tu('fitted closely: {pct} % on the others, {mm} mm apart', { pct: Math.round(s.fine.overlap * 100), mm: mm3(s.fine.rms) })}` : pairsSay
  }
  if (s.matched) {
    const said = `${tu('{n} marker dots matched, {mm} mm apart', { n: s.matched, mm: mm3(s.rms) })}${s.listed ? ` ${t('(from its marker file)')}` : ''}`
    // K59: markers place the mat, not the part; a part turned over on it fits its markers and lies off the others.
    return s.moved ? `${said}; ${t('its markers fit, but only {pct} % of it lies on the others: the part may have been moved on its mat between scans. Try aligning it by its shape:', { pct: Math.round((s.onOthers ?? 0) * 100) })}` : said
  }
  return tu('{pct} % on the others, {mm} mm apart', { pct: Math.round((s.overlap ?? 0) * 100), mm: mm3(s.rms) })
}

function showProposal() {
  const on = Boolean(proposal)
  $('#cl-align-list').hidden = !on
  $('#cl-align-acts').hidden = !on
  if (!on) {
    $('#cl-align-note').hidden = true
    previewMoves(null)
    return
  }
  $('#cl-align-list').innerHTML = proposal.scans
    .map((s) => {
      const doubt = !s.placed && s.doubt ? ` <label class="small check"><input type="checkbox" data-doubt="${s.k}" ${proposal.kept?.has(s.k) ? 'checked' : ''}> ${esc(t('keep this fit'))}</label>` : ''
      const byShape = s.moved ? ` <button type="button" class="small" data-byshape="${s.k}">${esc(t('Align automatically'))}</button>` : ''
      return `<li class="${s.moved || (!s.placed && s.doubt) ? 'doubt' : s.placed ? '' : 'off'}"><i class="swatch" style="background:rgb(${swatchOf(s.k)})"></i> ${esc(s.name ?? '')} <span class="dim small">${esc(placedWords(s))}</span>${doubt}${byShape}</li>`
    })
    .join('')
  keepReady()
  // A doubtful fit shown where it would stand, as the placed ones are: to be judged by eye.
  previewMoves(Object.fromEntries(proposal.scans.filter((s) => s.placed || s.doubt).map((s) => [s.k, s.placed ? s.delta : s.doubt.delta])))
}

/** Keep is ready once a scan would move: a placed one, or a doubtful fit ticked. */
function keepReady() {
  $('#cl-align-keep').disabled = !proposal || !proposal.scans.some((s) => (s.placed && !s.fixed) || (s.doubt && proposal.kept?.has(s.k)))
}

/** A proposal asked of the service ('auto', 'pairs', 'markers', 'picked'), shown on the view, nothing kept. */
async function align(how, body = {}) {
  stopMove()
  const note = $('#cl-align-note')
  note.hidden = false
  note.textContent = how === 'markers' ? t('Finding the marker dots on each scan, then matching them…') : how === 'pairs' ? t('Placing it by the pairs…') : how === 'picked' ? t('Matching the markers picked…') : t('Aligning the scans: a few seconds for each pair of them…')
  const buttons = ['#cl-align-auto', '#cl-align-pairs', '#cl-align-dots', '#cl-pairs-align', '#cl-pairs-markers']
  for (const b of buttons) $(b).disabled = true
  const gone = leaving()
  try {
    const r = await post('align', { how, ...body })
    if (gone()) return
    proposal = how === 'pairs' || how === 'picked' ? { how, scans: [{ ...r, name: scanOf(r.k)?.name, placed: true, fixed: false }] } : { how, scans: r.scans, kept: new Set() }
    if (split) toggleSplit()
    if (colourBy !== 'scan') {
      colourBy = 'scan'
      $('#cl-colour').value = 'scan'
    }
    const said = [t('Where each scan would stand, shown: look it over, then keep it or discard it. Nothing changes until you keep it.')]
    // Revo Scan's marker files (server cloud/markerfile.js): the frame they were fitted on, or why it was not.
    if (r.frame) said.push(r.frame.used ? t('Fitted on the marker frame {name} ({n} markers) as well as on each other. Markers place the mat: a part moved on it between scans is placed wrong.', { name: r.frame.name, n: r.frame.markers }) : t('The marker frame {name} was left out: no scan held still fits it.', { name: r.frame.name }))
    if (r.bad?.length) said.push(t('Not read as Revo Scan marker files: {names}.', { names: r.bad.join(', ') }))
    // The markers picked (K69): how many landed on a marker, and how many the pose rests on.
    if (how === 'picked') said.push(tu('{n} markers picked matched, {mm} mm apart at worst; placed on {m} markers in all.', { n: r.picked, mm: lenAsIs(Math.max(...r.errors).toFixed(2)), m: r.matched || r.picked }))
    note.textContent = said.join(' ')
    showProposal()
    paint()
  } catch (err) {
    if (gone()) return
    note.hidden = true
    fail(err)
  } finally {
    if (!gone()) {
      for (const b of buttons) $(b).disabled = false
      pairsChanged()
    }
  }
}

/** The proposal kept: the placed scans' poses, one change, one undo. The merge uses these, not a fit made again. */
function keepProposal() {
  if (!proposal) return
  const poses = Object.fromEntries([
    ...proposal.scans.filter((s) => s.placed && !s.fixed).map((s) => [s.k, s.pose]),
    // The doubtful fits the person ticked, after looking.
    ...proposal.scans.filter((s) => !s.placed && s.doubt && proposal.kept?.has(s.k)).map((s) => [s.k, s.doubt.pose]),
  ])
  proposal = null
  showProposal()
  changed(post('poses', { poses }))
}

/** Three points (K26): the pairs as they are picked, checked from the third on; the Align button ready. */
let pairsAsking = null
function pairsChanged() {
  const n = Math.min(pairs.a.length, pairs.b.length)
  const ready = split && n >= 3 && pairs.a.length === pairs.b.length && $('#cl-pane-a').value !== $('#cl-pane-b').value
  $('#cl-pairs-align').disabled = !ready
  // The markers picked (K69): three or more on each, in any order, not as many on each.
  $('#cl-pairs-markers').disabled = !(split && pairs.a.length >= 3 && pairs.b.length >= 3 && $('#cl-pane-a').value !== $('#cl-pane-b').value)
  $('#cl-pairs-errors').textContent = ''
  pairsAsking = null
  if (!ready) return
  const mine = JSON.stringify([pairs.a, pairs.b])
  pairsAsking = mine
  post('align', { how: 'pairs', move: Number($('#cl-pane-a').value), pairs: pairsNow(), fine: false })
    .then((r) => {
      if (pairsAsking !== mine) return
      $('#cl-pairs-errors').textContent = tu('Each pair apart, mm: {list}', { list: r.errors.map((e) => lenAsIs(e.toFixed(2))).join(', ') })
    })
    .catch((err) => pairsAsking === mine && ($('#cl-pairs-errors').textContent = err.message))
}
const pairsNow = () => pairs.a.map((from, i) => ({ from, to: pairs.b[i] }))

// ---------------------------------------------------------------- by hand (K28)

function startMove(k) {
  const s = scanOf(k)
  if (!s) return
  if (s.locked) return fail(new Error(t('This scan is locked: unlock it to move it.')))
  stopMove()
  if (proposal) {
    proposal = null
    showProposal()
  }
  if (split) toggleSplit()
  const layer = main.layers.find((l) => l.k === k)
  if (!layer) return
  layer.points.geometry.computeBoundingBox()
  const centre = layer.points.geometry.boundingBox.getCenter(new THREE.Vector3())
  // The scan hung from a pivot at its middle: the gizmo turns it about there.
  const pivot = new THREE.Group()
  pivot.position.copy(centre)
  main.scene.add(pivot)
  main.scene.remove(layer.points)
  layer.points.matrixAutoUpdate = true
  layer.points.position.copy(centre).negate()
  layer.points.rotation.set(0, 0, 0)
  pivot.add(layer.points)
  const gizmo = new TransformControls(main.camera, main.renderer.domElement)
  gizmo.attach(pivot)
  gizmo.addEventListener('dragging-changed', (e) => (main.controls.enabled = !e.value))
  main.scene.add(gizmo.getHelper())
  moving = { k, s, pivot, gizmo, layer }
  setTool('orbit')
  // Its numbers and its Keep are in the Align stage.
  if (stageNow() !== 'align') showStage('align')
  $('#cl-move').hidden = false
  // Keep and Cancel in sight: they are under the scans' list.
  $('#cl-move').scrollIntoView({ block: 'nearest' })
  $('#cl-move-name').textContent = s.name
}

function stopMove() {
  if (!moving) return
  const { pivot, gizmo, layer } = moving
  moving = null
  gizmo.detach()
  main.scene.remove(gizmo.getHelper())
  gizmo.dispose()
  pivot.remove(layer.points)
  main.scene.remove(pivot)
  layer.points.position.set(0, 0, 0)
  layer.points.updateMatrix()
  main.scene.add(layer.points)
  main.controls.enabled = true
  $('#cl-move').hidden = true
}

/** The hand move kept: the scan's pose after it, one change, one undo. */
function keepMove() {
  if (!moving) return
  moving.layer.points.updateMatrixWorld(true)
  const delta = new THREE.Matrix4().copy(moving.layer.points.matrixWorld)
  const pose = delta.multiply(new THREE.Matrix4().fromArray(moving.s.pose)).toArray()
  const k = moving.k
  stopMove()
  changed(post('poses', { poses: { [k]: pose } }))
}

/** A typed move and turn (mm, degrees about the world's axes through the scan's middle). */
function applyTyped() {
  if (!moving) return
  const v = (id) => Number($(id).value) || 0
  moving.pivot.position.add(new THREE.Vector3(v('#cl-move-x'), v('#cl-move-y'), v('#cl-move-z')))
  const turns = [
    [new THREE.Vector3(1, 0, 0), v('#cl-move-rx')],
    [new THREE.Vector3(0, 1, 0), v('#cl-move-ry')],
    [new THREE.Vector3(0, 0, 1), v('#cl-move-rz')],
  ]
  for (const [axis, deg] of turns) if (deg) moving.pivot.rotateOnWorldAxis(axis, (deg * Math.PI) / 180)
  for (const id of ['#cl-move-x', '#cl-move-y', '#cl-move-z', '#cl-move-rx', '#cl-move-ry', '#cl-move-rz']) $(id).value = '0'
}

/** A pose copied, or pasted onto a scan (Engineer): 16 numbers, as JSON. */
async function copyPose(k) {
  const text = JSON.stringify(scanOf(k)?.pose ?? [])
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    window.prompt(t('Where it stands, to copy:'), text)
  }
}
async function pastePose(k) {
  const gone = leaving()
  let text = ''
  try {
    text = await navigator.clipboard.readText()
  } catch {
    /* asked for below */
  }
  if (gone()) return
  if (!/^\s*\[/.test(text)) text = window.prompt(t('Paste where it should stand (16 numbers):'), '') ?? ''
  if (!text.trim()) return
  let pose
  try {
    pose = JSON.parse(text)
  } catch {
    return fail(new Error(t('That is not a pose: 16 numbers in square brackets.')))
  }
  changed(post('poses', { poses: { [k]: pose } }))
}

/** The gaps between the scans for the points shown, from the service; painted when they come. */
async function findGaps() {
  if (findGaps.busy === sample) return
  const mine = sample
  findGaps.busy = mine
  const gone = leaving()
  $('#cl-legend').textContent = t('Measuring the gaps between the scans…')
  try {
    const q = new URLSearchParams({ max_points: String(SAMPLE) })
    if (sampleBox) {
      q.set('min', sampleBox.min.join(','))
      q.set('max', sampleBox.max.join(','))
    }
    const r = await api(`/api/jobs/${job.id}/clean/gaps?${q}`)
    if (mine !== sample || gone()) return
    const bytes = Uint8Array.from(atob(r.values), (c) => c.charCodeAt(0))
    gaps = { sample: mine, values: new Float32Array(bytes.buffer), gate: r.gate, scans: r.scans }
    paint()
  } catch (err) {
    if (!gone()) fail(err)
  } finally {
    if (findGaps.busy === mine) findGaps.busy = null
  }
}

/** How far each point shown moved (CLEANUP.md K84), from the service: { sample, values, most, p95 }; painted when it comes. */
let moved = null
async function findMoved() {
  if (findMoved.busy === sample) return
  const mine = sample
  findMoved.busy = mine
  const gone = leaving()
  $('#cl-legend').textContent = t('Working out how far it moved…')
  try {
    const q = new URLSearchParams({ max_points: String(SAMPLE) })
    if (sampleBox) {
      q.set('min', sampleBox.min.join(','))
      q.set('max', sampleBox.max.join(','))
    }
    const r = readMoved(await api(`/api/jobs/${job.id}/clean/moved?${q}`))
    if (mine !== sample || gone()) return
    moved = { sample: mine, ...r }
    paint()
  } catch (err) {
    if (!gone()) fail(err)
  } finally {
    if (findMoved.busy === mine) findMoved.busy = null
  }
}

/** The same of the mesh, a colour a triangle off the points, worked out once a mesh: { of (its key), colours, words }. */
let meshMoved = null
async function findMeshMoved() {
  const of = meshShown
  if (findMeshMoved.busy === of) return
  findMeshMoved.busy = of
  const gone = leaving()
  $('#cl-legend').textContent = t('Working out how far it moved…')
  try {
    const r = readMoved(await api(`/api/jobs/${job.id}/clean/moved/mesh`))
    if (gone() || of !== meshShown || r.values.length !== triangles?.count) return
    meshMoved = { of, colours: new THREE.BufferAttribute(meshColours(r, ramp), 3, true), words: movedWords(r, (v) => figuresText(v, 2), true) }
    lookMesh()
  } catch (err) {
    if (!gone()) {
      $('#cl-mesh-look').value = 'plain'
      lookMesh()
      fail(err)
    }
  } finally {
    if (findMeshMoved.busy === of) findMeshMoved.busy = null
  }
}

// ---------------------------------------------------------------- the AI model's help (CLEANUP.md phase 4)

/** What the AI help can do here (GET …/clean/ai): { on, model, local, vision } or { on: false, why, problem? }. */
let ai = null

const KIND_WORDS = {
  part: () => t('the part'),
  table: () => t('the table'),
  clamp: () => t('a clamp'),
  hand: () => t('a hand'),
  putty: () => t('putty'),
  background: () => t('background'),
  fixture: () => t('a fixture'),
  marker: () => t('a marker block'),
  loose: () => t('loose'),
  base: () => t('the base'),
  unknown: () => t('not known'),
}
const kindWords = (k) => KIND_WORDS[k]?.() ?? k

/** The AI help's panel as it can be: hidden with the AI model off; where the pictures go said. */
async function showAi() {
  const gone = leaving()
  const got = job && (await api(`/api/jobs/${job.id}/clean/ai`).catch(() => null))
  if (gone()) return
  ai = got ?? { on: false, why: 'off' }
  $('#cl-ai').hidden = ai.why === 'off'
  $('#cl-ai-on').checked = ai.why !== 'switch'
  $('#cl-ai-acts').hidden = !ai.on
  const where = ai.on
    ? `${ai.local ? t('The AI model runs on this computer: the pictures of the scan stay here.') : t('Pictures of the scan go to {model} when you ask it.', { model: ai.model })}${ai.vision ? '' : ` ${t('This model cannot see pictures: it reads the figures only.')}`}`
    : ai.why === 'external'
      ? t('The AI model is your own agent: it has the cleanup’s tools (scan2cad_clean) over the app’s MCP server.')
      : ai.why === 'key'
        ? ai.problem
        : ai.why === 'switch'
          ? t('The AI help is off for cleanups.')
          : ''
  $('#cl-ai-where').textContent = where
}

/** One of the AI help's actions, its buttons held while it runs; null where it failed (said), or another part is shown by then. */
async function asking(what, fn) {
  const note = $('#cl-ai-note')
  const buttons = ['#cl-ai-pieces', '#cl-ai-look', '#cl-ai-ask', '#cl-ai-assist']
  for (const b of buttons) $(b).disabled = true
  note.hidden = false
  note.textContent = what
  const gone = leaving()
  try {
    const r = await fn()
    return gone() ? null : r
  } catch (err) {
    if (!gone()) fail(err)
    return null
  } finally {
    if (!gone()) {
      note.hidden = true
      for (const b of buttons) $(b).disabled = false
    }
  }
}

/** Steps the AI model proposed, kept: added by it, together, one undo. */
function keepAiSteps(steps) {
  return changed(post('ai/apply', { steps }))
}

/** The same, true where they are in the lists after it. */
async function keptAll(steps) {
  const count = () => view.steps.length + (view.mesh.steps?.length ?? 0)
  const before = count()
  const gone = leaving()
  await keepAiSteps(steps)
  return !gone() && count() >= before + steps.length
}

/** A proposed step in a few words. */
const aiStepWords = (s) => `${s.list === 'mesh' ? `${t('Mesh')}: ${MOP_WORDS[s.op]?.() ?? s.op}` : (OP_WORDS[s.op]?.() ?? s.op)}${s.params?.note ? ` — ${s.params.note}` : ''}`

/** Which of these is the part? (K33): the model's labels beside the rules'; Simple keeps what both are sure of. */
async function aiPieces() {
  const r = await asking(t('Asking the AI model which of the pieces is the part…'), () => post('ai/pieces'))
  if (!r) return
  const out = $('#cl-ai-out')
  const rows = r.pieces
    .map((p) => `<tr class="${p.agree ? '' : 'differ'}"><td><b>${esc(p.letter)}</b></td><td>${esc(kindWords(p.rules))}</td><td>${esc(kindWords(p.model))}</td><td class="dim">${esc(p.why)}</td></tr>`)
    .join('')
  const simple = document.body.dataset.level !== 'engineer'
  out.innerHTML = `${r.pictures?.[0] ? `<img alt="" src="data:image/png;base64,${r.pictures[0].data}">` : ''}<table><tr><th></th><th>${esc(t('The rules'))}</th><th>${esc(t('The AI model'))}</th><th></th></tr>${rows}</table>${
    r.steps.length ? `<p class="small">${esc(simple ? t('Taken away, the rules and the AI model agreeing:') : t('The rules and the AI model agree on:'))} ${esc(r.steps.map(aiStepWords).join('; '))}</p>${simple ? '' : `<button type="button" data-ai-keep class="primary">${esc(t('Keep these steps'))}</button>`}` : `<p class="small dim">${esc(t('Nothing both are sure is not the part.'))}</p>`
  }${r.ask.map((q) => `<div class="clean-ai-ask" data-ask="${esc(q.letter)}">${q.picture ? `<img alt="" src="data:image/png;base64,${q.picture}">` : ''}<span>${esc(t('Is {letter} your part?', { letter: q.letter }))} <span class="dim small">${esc(t('The rules say {rules}; the AI model says {model}.', { rules: kindWords(q.rules), model: kindWords(q.model) }))}</span></span><div class="row"><button type="button" data-ask-yes>${esc(t('Yes, keep it'))}</button> <button type="button" data-ask-no>${esc(t('No, take it away'))}</button></div></div>`).join('')}`
  out._steps = r.steps
  out._ask = new Map(r.ask.map((q) => [q.letter, q]))
  if (simple && r.steps.length) await keepAiSteps(r.steps)
}

/** Ask in words (K34): the steps proposed, to keep or not. */
async function aiWords() {
  const text = $('#cl-ai-text').value.trim()
  if (!text) return $('#cl-ai-text').focus()
  const r = await asking(t('Asking the AI model…'), () => post('ai/words', { text }))
  if (!r) return
  const out = $('#cl-ai-out')
  out.innerHTML = `<p class="small">${esc(r.answer)}</p>${r.steps.length ? `<ol class="clean-list">${r.steps.map((s) => `<li>${esc(aiStepWords(s))}</li>`).join('')}</ol><button type="button" data-ai-keep class="primary">${esc(t('Keep these steps'))}</button>` : ''}${r.refused.length ? `<p class="small dim">${esc(t('Not added, they do not check: {list}', { list: r.refused.map((x) => `${x.op} (${x.why})`).join('; ') }))}</p>` : ''}`
  out._steps = r.steps
}

/** A second look (K36): each place's answer a suggestion, its place shown before its step can be done (K81). */
async function aiLook() {
  const r = await asking(t('Asking the AI model for a second look…'), () => post('ai/look'))
  if (!r) return
  const out = $('#cl-ai-out')
  const IS = { marker: () => t('a marker dot'), feature: () => t('a feature of the part'), fill: () => t('a gap to fill'), open: () => t('a real opening'), texture: () => t('a texture of the part'), noise: () => t('noise of the scanner') }
  const WHAT = { dot: () => t('A doubtful dot'), rough: () => t('A rough patch') }
  out.innerHTML = r.items.length
    ? '<div></div>'
    : `<p class="small dim">${esc(t('Nothing doubtful to look at: no doubtful dots, no open holes.'))}</p>`
  if (r.items.length) showSecondLook(out.firstElementChild, r.items, { words: (it) => `${esc(WHAT[it.what]?.() ?? t('Hole {n}', { n: it.number }))}: <b>${esc(IS[it.is]?.() ?? it.is)}</b> <span class="dim small">${esc(it.why)}</span>`, does: keptAll })
}

/** The assistant (K35): it cleans step by step; its steps are in the list, each undoable. */
async function aiAssist() {
  const ask = $('#cl-ai-text').value.trim()
  const r = await asking(t('The AI model is cleaning it, step by step…'), () => post('ai/assist', { ask }))
  if (!r) return
  $('#cl-ai-out').innerHTML = `<p class="small">${esc(r.summary)}</p><p class="dim small">${esc(t('{turns} turns, {changes} changes, ${spent}', { turns: r.turns, changes: r.changes, spent: Number(r.spent ?? 0).toFixed(3) }))}</p>`
  await changed(Promise.resolve(r.view))
}

// ---------------------------------------------------------------- the list

const OP_WORDS = {
  delete: () => t('Delete the selection'),
  keep: () => t('Keep only the selection'),
  strays: () => t('Remove stray points'),
  isolate: () => t('Remove loose pieces'),
  base: () => t('Remove the base'),
  overlap: () => t('Remove overlapping layers'),
  markers: () => t('Remove marker dots'),
  smooth: () => t('Smooth the points'),
  simplify: () => t('Simplify'),
  merge: () => t('Merge the scans'),
  far: () => t('Remove what is far from the part'),
  scale: () => t('Scale'),
  place: () => t('Set the axes'),
}
const opWords = (s) =>
  s.params?.note
    ? s.params.note
    : s.op === 'delete' && s.params?.fixture
      ? t('Delete the clamp against the part')
      : s.op === 'delete' && s.params?.selection?.kind === 'plane'
        ? s.params.selection.through
          ? t('Delete beyond the plane through three markers')
          : t('Delete beyond a plane')
        : (OP_WORDS[s.op]?.() ?? s.op)

/** What a step did, in a few words. */
function didWords(s, d) {
  if (!s.enabled) return t('off')
  if (!d) return ''
  if (d.error) return t('not applied: {why}', { why: d.error })
  if (s.op === 'base' && d.did?.found === false) return t('no base found')
  if (s.op === 'smooth') return tu('moved at most {mm} mm', { mm: lenAsIs(d.did?.moved?.max ?? 0) })
  if (s.op === 'scale') return `× ${(d.did?.scaled ?? []).join(' × ')}`
  if (s.op === 'place') return d.did?.between != null ? t('turned {deg}°, moved to its origin; the faces meet at {angle}°', { deg: d.did.turned ?? 0, angle: d.did.between }) : t('turned {deg}°, moved to its origin', { deg: d.did?.turned ?? 0 })
  if (s.op === 'markers') return t('{dots} dots, {filled} points laid where they were', { dots: d.did?.taken ?? 0, filled: fmt(d.did?.filled ?? 0) })
  return t('−{n} points', { n: fmt(d.did?.removed ?? d.before - d.after) })
}
const byWords = { app: () => t('by the app'), person: () => t('by you'), ai: () => t('by the AI model') }

/** The scans a step is held to, where the cleanup has others (CLEANUP.md K82). */
const onScans = (s) => (s.scans && view.scans.some((x) => !s.scans.includes(x.k)) ? ` · ${t('on {scans} alone', { scans: view.scans.filter((x) => s.scans.includes(x.k)).map((x) => x.name).join(', ') || t('scans taken out') })}` : '')

function showSteps() {
  measuresFit(view)
  mendsFit(view.steps)
  const did = new Map((view.current?.steps ?? []).map((s) => [s.id, s]))
  const back = holdPlace($('#cl-steps'), 'data-step')
  $('#cl-steps').innerHTML = view.steps.length
    ? view.steps
        .map((s, i) => {
          const d = did.get(s.id)
          const what = didWords(s, d)
          return `<li data-step="${esc(s.id)}" class="${s.enabled ? '' : 'off'}"><label><input type="checkbox" data-on ${s.enabled ? 'checked' : ''} aria-label="${esc(`${t('On')}: ${opWords(s)}`)}"></label> <span class="clean-step-words" data-edit ${document.body.dataset.level === 'engineer' ? 'role="button" tabindex="0"' : ''} title="${esc(t('Change its numbers'))}">${esc(opWords(s))}</span> <span class="dim small">${esc(what)}<span class="eng"> · ${esc(byWords[s.by]?.() ?? '')}${esc(onScans(s))}</span></span> <span class="clean-step-acts eng"><button type="button" class="icon" data-up ${i ? '' : 'disabled'} title="${esc(t('Earlier'))}" aria-label="${esc(`${t('Earlier')}: ${opWords(s)}`)}">↑</button><button type="button" class="icon" data-down ${i < view.steps.length - 1 ? '' : 'disabled'} title="${esc(t('Later'))}" aria-label="${esc(`${t('Later')}: ${opWords(s)}`)}">↓</button></span><button type="button" class="icon" data-remove title="${esc(t('Take this step out'))}" aria-label="${esc(`${t('Take this step out')}: ${opWords(s)}`)}">×</button></li>`
        })
        .join('')
    : `<li class="dim small">${esc(t('No steps yet: select what is not the part, then Delete.'))}</li>`
  back()
  for (const id of ['#cl-undo', '#cl-strip-undo']) $(id).disabled = !view.canUndo
  for (const id of ['#cl-redo', '#cl-strip-redo']) $(id).disabled = !view.canRedo
  showFindings()
  // Simple's one button (W13): Tidy it up until something is tidied, then on to the mesh.
  const tidied = view.steps.some((s) => s.enabled)
  $('#cl-to-mesh').hidden = !tidied
  leads()
  showKept(view.saved)
  const out = job.outputs?.find?.((f) => /_clean\.ply$/i.test(f))
  $('#cl-save').hidden = !out
  if (out) $('#cl-save').href = `/api/jobs/${job.id}/out/${encodeURIComponent(out)}`
  // The report as it stands (CLEANUP.md K22), opened beside the app to read or print.
  $('#cl-report').hidden = !out
  if (out) $('#cl-report').href = `/api/jobs/${job.id}/clean/report`
}

/** The main button of each stage in Simple; in Engineer the stage's own work is, as ever. */
function leads() {
  const simple = document.body.dataset.level !== 'engineer'
  const tidied = Boolean(view?.steps.some((s) => s.enabled))
  $('#cl-to-mesh').classList.toggle('primary', simple && tidied)
  $('#cl-tidy').classList.toggle('primary', !simple || !tidied)
  $('#cl-align-auto').classList.toggle('primary', simple)
  $('#cl-to-files').classList.add('primary')
}

/** A scan switched on or off, in the list or under Show. */
function showScan(k, on) {
  const s = view.scans.find((x) => x.k === k)
  if (!s) return
  s.visible = on
  for (const c of document.querySelectorAll(`[data-scan="${k}"], [data-show-scan="${k}"]`)) c.checked = on
  paint()
  shownChanged()
  api(`/api/jobs/${job.id}/clean/scans/${k}`, { method: 'PATCH', body: JSON.stringify({ visible: on }) }).catch(fail)
}

function showScans() {
  $('#cl-show-scans').innerHTML = view.scans.map((s) => `<label class="check"><input type="checkbox" data-show-scan="${s.k}" ${s.visible !== false ? 'checked' : ''}> <span>${esc(s.name)}</span></label>`).join('')
  $('#cl-scans').innerHTML = scanRows(view.scans, { colour: swatchOf, count: fmt })
  scanFiles(job, view.scans)
  $('#cl-align').hidden = view.scans.length < 2
}

/** What the view's points hang on besides the steps: the scans there are, and where each stands. */
const standing = () => view.scans.map((x) => [x.k, x.pose])

/** The list changed on the service: shown, and the points loaded again where they changed; let be where another part is shown by then. told: who asked says what came of it. */
async function changed(promise, { told = false } = {}) {
  const gone = leaving()
  try {
    const before = JSON.stringify([view.steps, view.current?.count, standing()])
    const [scansWere, staleWas] = [view.scans, view.mesh.stale]
    const got = await promise
    if (gone()) return
    view = got
    if (proposal) {
      proposal = null
      showProposal()
    }
    showSteps()
    showMeshPanel()
    clearSelection()
    if (JSON.stringify(scansWere) !== JSON.stringify(view.scans)) showScans()
    if (scansWere.length !== view.scans.length) followWork({ scans: view.scans.length, stay: true })
    // The mesh is not of the points any more: the points are what there is to look at, till it is made again.
    if (view.mesh.stale && !staleWas) meshAside()
    if (!view.mesh.current && meshObj) await loadMesh()
    if (gone()) return
    // The scans placed otherwise: their before-and-after layer is of where they stood.
    if (JSON.stringify(standing()) !== JSON.stringify(JSON.parse(before)[2])) dropBefore()
    if (JSON.stringify([view.steps, view.current?.count, standing()]) !== before) {
      await loadPoints(scansWere.length === view.scans.length ? sampleBox : null)
      if (gone()) return
      // A scan more or less: all there is in view.
      if (scansWere.length !== view.scans.length) fit(main, view.current.bounds)
      // Another count of points is said by the sentence over the view.
      if (!told && !gone() && view.current?.count === JSON.parse(before)[1]) tell($('#cl-status').textContent)
    }
    // The last place a waiting part asked about is settled, by an answer or by hand (CLEANUP.md K80): it goes on, and is shown.
    if (gone() || !view?.sentTo) return
    const part = view.sentTo
    delete view.sentTo
    notify(t('Every place is settled: the part is now built from this cleanup.'))
    await toPart(part)
  } catch (err) {
    if (gone()) return
    // A tick put on or off, and not kept: as it was.
    if (view) showSteps()
    fail(err)
  }
}

const post = (part, body = {}) => api(`/api/jobs/${job.id}/clean/${part}`, { method: 'POST', body: JSON.stringify(body) })

function addStep(op, params) {
  return changed(post('steps', { op, params }))
}

// ---------------------------------------------------------------- the operations (CLEANUP.md phase 1)

/** Each operation's numbers as the form shows them: [key, label, kind, options]. */
const FIELDS = {
  strays: [
    ['strength', () => t('Strength'), 'select', [['light', () => t('light')], ['medium', () => t('medium')], ['strong', () => t('strong')]]],
    // The strands off a surface's open edges (CLEANUP.md K6, hair).
    ['hair', () => t('Strands off the edges (hair)'), 'check', { value: false }],
  ],
  isolate: [
    ['rate', () => t('Isolation rate, %'), 'number', { min: 0, max: 100, step: 1, value: 15 }],
    ['gap', () => t('Gap, mm'), 'number', { min: 0.01, max: 50, step: 0.05, auto: true }],
  ],
  base: [
    ['tolerance', () => t('Tolerance, mm'), 'number', { min: 0.01, max: 10, step: 0.01, auto: true }],
    ['above', () => t('Also above it, mm'), 'number', { min: 0, max: 20, step: 0.05, value: 0 }],
  ],
  overlap: [['distance', () => t('Vertical distance, mm'), 'number', { min: 0.01, max: 10, step: 0.01, auto: true }]],
  markers: [
    ['sizes', () => t('Inner diameters, mm'), 'text', { value: '6, 3' }],
    ['offset', () => t('Removal offset, mm'), 'number', { min: 0, max: 3, step: 0.1, value: 0.5 }],
    ['fill', () => t('Fill where they were'), 'check', { value: true }],
  ],
  smooth: [
    ['strength', () => t('Strength, 0 to 1'), 'number', { min: 0, max: 1, step: 0.1, value: 0.5 }],
    ['limit', () => t('Move a point at most, mm'), 'number', { min: 0.001, max: 1, step: 0.01, value: 0.05 }],
    ['keepEdges', () => t('Keep edges sharp'), 'check', { value: true }],
    // Only where the selection is (CLEANUP.md K34): the selection on the view as the step is added.
    ['onlySel', () => t('Only the selection'), 'check', { value: false }],
  ],
  simplify: [
    ['method', () => t('Method'), 'select', [['uniform', () => t('uniform')], ['geometric', () => t('geometric, keeping detail')]]],
    ['ratio', () => t('Remove, %'), 'number', { min: 0, max: 99, step: 1, value: 40 }],
    ['spacing', () => t('Or to a point distance, mm'), 'number', { min: 0.01, max: 50, step: 0.01, auto: true }],
    ['count', () => t('Or to a count of points'), 'number', { min: 100, max: 1000000000, step: 1000, auto: true }],
  ],
  merge: [['cell', () => t('Cell size, mm'), 'number', { min: 0.05, max: 20, step: 0.05, auto: true }]],
  scale: [
    ['factor', () => t('Factor'), 'number', { min: 0.001, max: 1000, step: 0.001, value: 1 }],
    ['about', () => t('About'), 'select', [['centre', () => t('its middle')], ['origin', () => t('the origin')]]],
  ],
  far: [
    ['distance', () => t('Farther than, mm'), 'number', { min: 0.5, max: 1000, step: 1, value: 10 }],
    ['gap', () => t('Gap, mm'), 'number', { min: 0.01, max: 50, step: 0.05, auto: true }],
  ],
}

/** The form for an operation, filled from a step's numbers (or the defaults): the cloud's form, or another's. */
function showFields(op, params = null, defs = FIELDS, box = '#cl-op-fields') {
  const shown = (k, o) => {
    const v = params?.[k]
    if (v === undefined || v === null) return o.value ?? ''
    if (k === 'ratio') return Math.round(v * 100)
    if (k === 'sizes') return v.join(', ')
    return v
  }
  $(box).innerHTML = (defs[op] ?? [])
    .map(([k, label, kind, o]) => {
      if (kind === 'select') return `<label>${esc(label())} <select data-f="${k}">${o.map(([v, w]) => `<option value="${v}" ${(params?.[k] ?? o[0][0]) === v ? 'selected' : ''}>${esc(w())}</option>`).join('')}</select></label>`
      if (kind === 'check') return `<label class="check"><input type="checkbox" data-f="${k}" ${(params?.[k] ?? o.value) ? 'checked' : ''}> ${esc(label())}</label>`
      const v = shown(k, o)
      // A length is typed in the unit chosen; the dots' sizes stay in mm, as they are sold (lengths.js).
      return `<label>${esc(label())} <input type="${kind}" ${k !== 'sizes' && /\bmm\b/.test(label()) ? 'data-mm ' : ''}data-f="${k}" ${kind === 'number' ? `min="${o.min}" max="${o.max}" step="${o.step}"` : ''} value="${esc(v)}" ${o.auto ? `placeholder="${esc(t('auto'))}"` : ''}></label>`
    })
    .join('')
}

/** The form's numbers as a step's params: an empty "auto" field left out. */
function readFields(op, defs = FIELDS, box = '#cl-op-fields') {
  const out = {}
  for (const [k, , kind] of defs[op] ?? []) {
    const el = $(`${box} [data-f="${k}"]`)
    if (!el) continue
    if (kind === 'check') out[k] = el.checked
    else if (kind === 'select') out[k] = el.value
    else if (k === 'sizes') out[k] = el.value.split(/[,\s]+/).filter(Boolean).map(Number)
    else if (el.value !== '') out[k] = k === 'ratio' ? Number(el.value) / 100 : Number(el.value)
  }
  // A point distance given wins over a share to remove; for the mesh, a tolerance or a count wins over a share.
  if (op === 'simplify' && (out.spacing || out.count)) delete out.ratio
  if (op === 'simplify' && out.spacing) delete out.count
  if (op === 'msimplify' && (out.tolerance || out.triangles)) delete out.ratio
  return out
}

/** The form back to a new step. */
function stopEditing() {
  editing = null
  $('#cl-op-add').textContent = t('Add the step')
  $('#cl-op-cancel').hidden = true
  for (const li of document.querySelectorAll('#cl-steps li.picked')) li.classList.remove('picked')
  showFields($('#cl-op').value)
}

/** A step's numbers in the form, to change them (Engineer: a click on its words). */
function editStep(id) {
  const s = view.steps.find((x) => x.id === id)
  // A cut by a plane (K66): the cutting plane set as it was, to change.
  if (s?.op === 'delete' && s.params?.selection?.kind === 'plane') return editPlaneStep(s)
  if (!s || !FIELDS[s.op]) return
  editing = id
  $('#cl-op').value = s.op
  showFields(s.op, s.op === 'smooth' ? { ...s.params, onlySel: Boolean(s.params?.selection) } : s.params)
  $('#cl-op-add').textContent = t('Change the step')
  $('#cl-op-cancel').hidden = false
  for (const li of document.querySelectorAll('#cl-steps li')) li.classList.toggle('picked', li.dataset.step === id)
}

// ---------------------------------------------------------------- finding

async function findPieces() {
  if (findPieces.busy === sample) return
  const mine = sample
  findPieces.busy = mine
  const gone = leaving()
  try {
    const r = await api(`/api/jobs/${job.id}/clean/analyse/pieces`, { method: 'POST', body: JSON.stringify({ first: mine.count, box: sampleBox }) })
    if (mine !== sample || gone()) return
    const bytes = Uint8Array.from(atob(r.first), (c) => c.charCodeAt(0))
    pieces = { sample: mine, first: new Uint16Array(bytes.buffer, 0, bytes.length / 2), list: r.pieces, total: r.total, base: r.base }
    showPieces()
    paint()
  } catch (err) {
    if (!gone()) fail(err)
  } finally {
    findPieces.busy = null
  }
}

const KIND = { part: () => t('the part'), base: () => t('the base'), loose: () => t('loose'), fixture: () => t('a fixture'), marker: () => t('a marker block'), unknown: () => t('not known') }

function showPieces() {
  if (!pieces) return
  $('#cl-dot-acts').hidden = true
  const shown = pieces.list.slice(0, 30)
  $('#cl-found-note').hidden = false
  $('#cl-found-note').textContent = `${tn(pieces.total, '{n} piece', '{n} pieces', { n: fmt(pieces.total) })}${pieces.base ? ` · ${t('a base found')}` : ''}. ${t('Click one to select it.')}`
  $('#cl-found').innerHTML = shown
    .map((p) => {
      const c = PALETTE[p.k % PALETTE.length].map((v) => Math.round(v * 255)).join(',')
      return `<li data-piece="${p.k}"><i class="swatch" style="background:rgb(${c})"></i> <span class="clean-kind ${p.kind}" role="button" tabindex="0">${esc(p.mat ? t('the marker mat') : KIND[p.kind]?.() ?? p.kind)}</span> <span class="dim small">${esc(tn(p.count, '{n} point', '{n} points', { n: fmt(p.count) }))}</span></li>`
    })
    .join('')
}

/** A point of piece k among the sample's (the piece's place, for the selection that takes it). */
function pointOfPiece(k) {
  for (let i = 0; i < sample.count; i++) if (pieces.first[i] === k) return [...sample.positions.subarray(3 * i, 3 * i + 3)]
  return pieces.list.find((p) => p.k === k)?.centre ?? null
}

async function findDots() {
  $('#cl-found-note').hidden = false
  $('#cl-found-note').textContent = t('Looking for marker dots…')
  const gone = leaving()
  try {
    const r = await api(`/api/jobs/${job.id}/clean/analyse/dots`, { method: 'POST', body: '{}' })
    if (gone()) return
    dots = r.dots.map((d) => ({ ...d, keep: !d.doubtful }))
    showDots()
    if (!dots.length && !addedDots.length && r.offScan) $('#cl-found-note').textContent = offScanWords(r.offScan)
  } catch (err) {
    if (gone()) return
    $('#cl-found-note').hidden = true
    fail(err)
  }
}

const HOW = { shape: () => t('by its shape'), colour: () => t('by its colour'), hole: () => t('a hole left'), added: () => t('added by you'), file: () => t('from its marker file') }

/** The dots found and added: listed, each to take or leave, and ringed in the view. */
function showDots() {
  const all = [...(dots ?? []), ...addedDots]
  $('#cl-dot-acts').hidden = false
  $('#cl-found-note').hidden = false
  $('#cl-found-note').textContent = all.length ? t('Untick a dot to leave it. Doubtful ones start unticked.') : t('No marker dots found. Add any the search missed with Add a dot.')
  $('#cl-found').innerHTML = all
    .map((d, i) => `<li data-dot="${i}"><label><input type="checkbox" ${d.keep ? 'checked' : ''}> <span>${esc(t('{d} mm dot', { d: d.d }))}</span></label> <span class="dim small">${esc(d.how.split('+').map((h) => HOW[h]?.() ?? h).join(', '))}${d.doubtful ? ` · ${esc(t('doubtful'))}` : ''}</span></li>`)
    .join('')
  clearMarkers('dots')
  for (const d of all) {
    const r = d.d / 2 + 1
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + Math.max(0.3, r * 0.15), 32), new THREE.MeshBasicMaterial({ color: d.keep ? 0xff7a00 : 0x8b96a5, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }))
    ring.position.set(...d.centre)
    if (d.normal) ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...d.normal))
    else ring.lookAt(main.camera.position)
    ring.renderOrder = 3
    ring.userData.group = 'dots'
    main.marks.add(ring)
  }
}

function takeTheDots() {
  const all = [...(dots ?? []), ...addedDots]
  const sizes = [...new Set([6, 3, ...all.map((d) => d.d)])]
  const reject = (dots ?? []).filter((d) => !d.keep).map((d) => d.centre)
  const add = addedDots.filter((d) => d.keep).map((d) => ({ centre: d.centre, d: d.d }))
  dots = null
  addedDots = []
  clearMarkers('dots')
  $('#cl-found').innerHTML = ''
  $('#cl-found-note').hidden = true
  $('#cl-dot-acts').hidden = true
  return addStep('markers', { sizes, reject, add })
}

/** What the scan check says, in words: a line for the note. */
function checkWords(c) {
  const parts = [
    tu('{n} points, about {s} mm apart, {noise} mm of noise', { n: fmt(c.points), s: lenAsIs(Number(c.spacing.toPrecision(2))), noise: lenAsIs(Number(c.noise.toPrecision(2))) }),
    c.raw ? t('a raw scan (passes not merged into one)') : t('already processed'),
    ...c.words.map((w) => checkWord(w)),
  ]
  return parts.join(' · ')
}

/** The service's words for what the check found, in the page's language. */
function checkWord(w) {
  let m
  if (w === 'a base the part stood on') return t('a base the part stood on')
  if (w === 'the table under the part, apart from it') return t('the table under the part, apart from it')
  if (w === 'a clamp against the part') return t('a clamp against the part')
  if (w === 'clamps against the part') return t('clamps against the part')
  if ((m = w.match(/^(\d+) marker blocks? round the part$/))) return tn(Number(m[1]), '{n} marker block round the part', '{n} marker blocks round the part')
  if (w === 'the marker mat round the part') return t('the marker mat round the part')
  if ((m = w.match(/^the marker mat round the part, in (\d+) pieces$/))) return t('the marker mat round the part, in {n} pieces', { n: m[1] })
  if ((m = w.match(/^(\d+) pieces? apart from the part$/))) return tn(Number(m[1]), '{n} piece apart from the part', '{n} pieces apart from the part')
  if ((m = w.match(/^([\d.]+) % of it seen twice, a little apart$/))) return t('{pct} % of it seen twice, a little apart', { pct: m[1] })
  if ((m = w.match(/^(\d+) marker dots?$/))) return tn(Number(m[1]), '{n} marker dot', '{n} marker dots')
  if ((m = w.match(/^fused by (.+) at ([\d.]+) mm, its points now about ([\d.]+) mm apart$/))) return tu('fused by {software} at {mm} mm, its points now about {s} mm apart', { software: m[1], mm: lenAsIs(m[2]), s: lenAsIs(m[3]) })
  if (w === 'stray points off the surface') return t('stray points off the surface')
  if ((m = w.match(/^([\d.]+) mm of noise$/))) return tu('{mm} mm of noise', { mm: lenAsIs(m[1]) })
  if ((m = w.match(/^too noisy to fix: ([\d.]+) mm of scatter/))) return tu('too noisy to fix: {mm} mm of scatter, more than the ±0.1 mm a part is held to. Scan it again closer, slower, or with scanning spray.', { mm: lenAsIs(m[1]) })
  return w
}

async function checkScan() {
  $('#cl-found-note').hidden = false
  $('#cl-found-note').textContent = t('Checking the scan…')
  $('#cl-found').innerHTML = ''
  $('#cl-dot-acts').hidden = true
  const gone = leaving()
  try {
    const c = await api(`/api/jobs/${job.id}/clean/analyse/check`, { method: 'POST', body: '{}' })
    if (gone()) return
    $('#cl-found-note').textContent = checkWords(restOf(c))
    showMends(c, checkWord)
  } catch (err) {
    if (gone()) return
    $('#cl-found-note').hidden = true
    fail(err)
  }
}

// ---------------------------------------------------------------- presets (CLEANUP.md K38)

/** [id, label, the name the service gives it]: Standard's label is its own text, "Standard" being the app's word for a norm. */
const PRESETS_BUILT_IN = [
  ['draft', mark('Draft'), 'Draft'],
  ['standard', mark('Standard cleanup'), 'Standard'],
  ['fine', mark('Fine detail'), 'Fine detail'],
  ['measuring', mark('Measuring: no point moved'), 'Measuring'],
]
/** The cleanup presets in the list: the built-in ones, then yours (Settings cleaning.presets). */
function showPresets(pick = null) {
  const own = state?.settings?.cleaning?.presets ?? []
  const was = pick ?? $('#cl-preset').value
  $('#cl-preset').innerHTML = `${PRESETS_BUILT_IN.map(([id, label]) => `<option value="${id}">${esc(t(label))}</option>`).join('')}${own.map((p) => `<option value="${esc(p.name)}">${esc(p.scanner ? `${p.name} (${p.scanner})` : p.name)}</option>`).join('')}`
  // By its id or name: a built-in one's name as the service gives it, in English.
  const n = String(was ?? '').toLowerCase()
  const id = PRESETS_BUILT_IN.find(([, , name]) => name.toLowerCase() === n)?.[0] ?? n
  const match = [...$('#cl-preset').options].find((o) => o.value.toLowerCase() === id)
  $('#cl-preset').value = match?.value ?? 'standard'
  $('#cl-preset-del').hidden = !own.some((p) => p.name === $('#cl-preset').value)
  // The distance a scan is fused again at from its frames (CLEANUP.md K78): a scanner add-on's, so shown while one is on.
  $('#cl-preset-fuse').hidden = !Object.values(state?.settings?.addons ?? {}).some((on) => on === true)
}

/** The preset a cleanup opens with: the one it came in with, else the one scans dropped for cleaning take, else Standard. */
const presetOfJob = () => job?.cleanPreset || state?.settings?.cleaning?.preset || 'standard'

/** What the run did with the job's preset, said above the steps; what it was unsure of is asked on its own (findings.js). */
function showPlayed() {
  const p = view.preset
  if (!p) return
  $('#cl-tidy-note').hidden = false
  $('#cl-tidy-note').textContent = p.played
    ? [t('Cleaned with {name} as it came in', { name: presetWords(p.name) }), ...(p.found ?? []).map((w) => checkWord(w))].join(' · ')
    : t('Several scans: align them, then Tidy it up with {name}.', { name: presetWords(p.name) })
}

/** The app turned to Scan to CAD and a part shown there, unless another was opened meanwhile. */
async function toPart(id) {
  const gone = leaving()
  const [{ setMode }, { select }] = await Promise.all([import('../app/upload.js'), import('../app/detail.js')])
  if (gone()) return
  setMode('cad')
  select(id)
}

/** The view turned to a place, looked at from the way dir, reach about it in sight. */
const turnTo = ({ at, dir, reach }) => cube.toPoint(at, dir, reach / Math.sin((main.camera.fov * Math.PI) / 360))

/** What it was unsure of (CLEANUP.md K81): what findings.js needs of the view and the list. */
function initUnsure() {
  initFindings({
    job: () => job,
    view: () => view,
    points: () => sample?.positions ?? new Float32Array(0),
    marks: () => main.marks,
    clear: clearMarkers,
    ball: (at, colour, group) => {
      marker(at, spacingNow() * 8, colour, group)
      showMarks()
    },
    turnTo,
    load: async (part) => {
      const res = await fetch(`/api/jobs/${job.id}/clean/${part}`)
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
      return unpack(await res.arrayBuffer())
    },
    answer: (id, is) => changed(post(`findings/${id}`, { answer: is }), { told: true }),
    leaving,
    align: async ({ step }) => {
      const gone = leaving()
      if (view.steps.some((s) => s.id === step && s.enabled)) await changed(api(`/api/jobs/${job.id}/clean/steps/${step}`, { method: 'PATCH', body: JSON.stringify({ enabled: false }) }))
      if (!gone()) showStage('align', { byPerson: true })
    },
    select: (selection) => {
      setTarget('points')
      choose(selection, 'new')
    },
    step: (id) => {
      const row = document.querySelector(`#cl-steps [data-step="${CSS.escape(id ?? '')}"]`)
      row?.scrollIntoView({ block: 'nearest' })
      row?.querySelector('input')?.focus()
    },
  })
}
const presetWords = (name) => {
  const b = PRESETS_BUILT_IN.find(([, , n]) => n === name)
  return b ? t(b[1]) : name
}

async function keepPreset() {
  const name = $('#cl-preset-name').value.trim()
  if (!name) return notify(t('Give the preset a name.'), { bad: true })
  const gone = leaving()
  try {
    const fuse = $('#cl-preset-fuse').value.trim()
    if (fuse && !(Number(fuse) >= 0 && Number(fuse) <= 10)) return notify(tu('A distance to fuse at from 0 to 10 mm, or blank.'), { bad: true })
    const r = await post('preset', { name, scanner: $('#cl-preset-scanner').value.trim(), fuseMm: fuse ? Number(fuse) : null })
    if (state?.settings) state.settings.cleaning = { ...state.settings.cleaning, presets: r.presets }
    // Another part shown by then: in its list too, the one chosen there left as it is.
    showPresets(gone() ? null : r.preset.name)
    document.dispatchEvent(new Event('clean-presets'))
    if (gone()) return
    $('#cl-preset-name').value = ''
    $('#cl-preset-fuse').value = ''
    const LEFT = { delete: () => t('selections'), keep: () => t('selections'), 'mesh delete': () => t('selections on the mesh'), 'mesh keep': () => t('selections on the mesh'), plane: () => t('what was deleted beyond a plane'), 'mesh cut': () => t('the mesh’s cut along a plane'), simplify: () => t('thinning by a share'), merge: () => t('merging scans') }
    const left = [...new Set(r.left.map((op) => LEFT[op]?.() ?? (op.startsWith('mesh ') ? (MOP_WORDS[op.slice(5)]?.() ?? op) : op)))]
    // A plane stands where this scan lies: on the next it would cut somewhere else (STUDIO.md W69).
    const planes = r.left.includes('plane') || r.left.includes('mesh cut') ? ` ${t('A plane is set where it stands on one scan: set it again on the next.')}` : ''
    $('#cl-preset-note').hidden = false
    $('#cl-preset-note').textContent = left.length ? t('Kept as {name}, but for what a preset cannot hold: {left}.', { name: r.preset.name, left: left.join(', ') }) + planes : t('Kept as {name}.', { name: r.preset.name })
  } catch (err) {
    fail(err)
  }
}

async function deletePreset() {
  const name = $('#cl-preset').value
  const c = state?.settings?.cleaning ?? {}
  const presets = (c.presets ?? []).filter((p) => p.name !== name)
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ cleaning: { presets } }) })
    if (state?.settings) state.settings.cleaning = { ...c, presets }
    showPresets('standard')
    document.dispatchEvent(new Event('clean-presets'))
  } catch (err) {
    fail(err)
  }
}

async function tidy() {
  $('#cl-tidy').disabled = true
  $('#cl-tidy-note').hidden = false
  $('#cl-tidy-note').textContent = t('Checking the scan and cleaning it…')
  const gone = leaving()
  const before = view.current?.count
  try {
    let check = null
    await changed(
      post('tidy', { preset: $('#cl-preset').value }).then((v) => {
        check = v.check
        return v
      }),
      { told: true },
    )
    // Another count is said by the sentence over the view; the same one here.
    // In Simple what the one press did opens as before and after, the line in the middle (K84).
    if (!gone() && document.body.dataset.level !== 'engineer' && view.current?.count !== before) {
      $('#cl-compare').value = 'line'
      compare()
    }
    if (!gone()) $('#cl-tidy-note').textContent = check ? [checkWords(check), ...(view.current?.count === before ? [t('no points taken away')] : [])].join(' · ') : ''
  } finally {
    if (!gone()) $('#cl-tidy').disabled = false
  }
}

// ---------------------------------------------------------------- the mesh (CLEANUP.md phase 2)

/** Each mesh operation's numbers, as the form shows them. */
const PATCH = [['tangent', () => t('tangent')], ['curved', () => t('curved')], ['flat', () => t('flat')]]
const PLANE = [['XY', () => 'XY'], ['YZ', () => 'YZ'], ['XZ', () => 'XZ']]
const SIDE = [['plus', () => t('the + side')], ['minus', () => t('the − side')]]
const MFIELDS = {
  fillHoles: [
    ['size', () => t('Holes up to, mm'), 'number', { min: 0.01, max: 1000, step: 0.5, value: 8 }],
    ['patch', () => t('Patch'), 'select', PATCH],
  ],
  repair: [
    ['patch', () => t('Patch'), 'select', PATCH],
    ['holePerimeter', () => t('Small holes round, mm'), 'number', { min: 0.01, max: 10000, step: 1, value: 10 }],
    ['pieceSize', () => t('Small pieces across, mm'), 'number', { min: 0.01, max: 10000, step: 0.5, value: 3 }],
  ],
  smooth: [
    ['size', () => t('Bumps up to, mm'), 'number', { min: 0.05, max: 100, step: 0.1, auto: true }],
    ['limit', () => t('Move a point at most, mm'), 'number', { min: 0.001, max: 5, step: 0.01, value: 0.05 }],
    ['keepEdges', () => t('Keep edges sharp'), 'check', { value: true }],
  ],
  simplify: [
    ['ratio', () => t('Remove, %'), 'number', { min: 1, max: 99, step: 1, value: 50 }],
    ['tolerance', () => t('Or within a tolerance, mm'), 'number', { min: 0.001, max: 5, step: 0.01, auto: true }],
    ['triangles', () => t('Or to a count of triangles'), 'number', { min: 4, max: 50000000, step: 1000, auto: true }],
  ],
  islands: [['size', () => t('Pieces under, mm'), 'number', { min: 0.01, max: 10000, step: 0.5, value: 3 }]],
  cut: [
    ['plane', () => t('Plane'), 'select', PLANE],
    ['offset', () => t('At, mm'), 'number', { min: -1e6, max: 1e6, step: 0.1, value: 0 }],
    ['keep', () => t('Keep'), 'select', SIDE],
    ['cap', () => t('Close the cut'), 'check', { value: true }],
  ],
  mirror: [
    ['plane', () => t('Plane'), 'select', [['YZ', () => 'YZ'], ['XZ', () => 'XZ'], ['XY', () => 'XY']]],
    ['offset', () => t('At, mm'), 'number', { min: -1e6, max: 1e6, step: 0.1, auto: true }],
    ['mode', () => t('Mode'), 'select', [['whole', () => t('the whole part')], ['symmetric', () => t('one side onto the other')]]],
    ['keep', () => t('Keep'), 'select', SIDE],
  ],
  flip: [],
}
// The mesh made to fit (K90): what a bore and a body are chosen from is asked each time.
Object.defineProperties(MFIELDS, Object.getOwnPropertyDescriptors(fitFields))
/** The mesh step form for an operation, with a step's numbers or its first ones. */
function showMeshFields(op, params = null) {
  fitFrom(view?.mesh, params)
  showFields(op, fitShown(op, params), MFIELDS, '#cl-mop-fields')
  fitBeside(op, { send: sendBody, again: () => showMeshFields(op, params), fail })
}
/** A body's file sent to be kept with the cleanup: its name there, or null where another cleanup is shown by then. */
async function sendBody(file) {
  const gone = leaving()
  const res = await fetch(`/api/jobs/${job.id}/clean/bodies/${encodeURIComponent(file.name)}`, { method: 'PUT', body: file })
  const r = await res.json().catch(() => null)
  if (gone()) return null
  if (!res.ok) throw new Error(r?.error ?? res.statusText)
  return r.name
}
/** The form's numbers for a mesh step (ratio as a share, as the service takes it). */
function readMeshFields(op) {
  const p = readFields(op, MFIELDS, '#cl-mop-fields')
  if (op === 'simplify') {
    if (p.tolerance || p.triangles) delete p.ratio
    else if (p.ratio !== undefined) p.ratio = p.ratio / 100
  }
  return fitRead(op, p)
}
const MOP_WORDS = {
  delete: () => t('Delete the selection'),
  keep: () => t('Keep only the selection'),
  onto: () => t('Make a face flat or round'),
  fillHoles: () => t('Fill holes'),
  leave: () => t('Leave a hole open'),
  bridge: () => t('Bridge a hole'),
  smooth: () => t('Smooth the mesh'),
  simplify: () => t('Simplify the mesh'),
  islands: () => t('Remove small pieces'),
  repair: () => t('Repair the mesh'),
  cut: () => t('Cut the mesh'),
  mirror: () => t('Mirror the mesh'),
  flip: () => t('Flip the normals'),
  ...FIT_WORDS,
}
let meditTarget = null
let meshObj = null
let meshShown = null
let bridgePicks = []

/** What a mesh step did, in a few words. */
function meshDidWords(s, d) {
  if (!s.enabled) return t('off')
  if (!d) return ''
  if (d.error) return t('not applied: {why}', { why: d.error })
  if (d.did?.removed !== undefined && (s.op === 'delete' || s.op === 'keep')) {
    const w = [tn(d.did.removed, '−{n} triangle', '−{n} triangles', { n: fmt(d.did.removed) })]
    if (d.did.filled) w.push(tn(d.did.filled, '{n} hole filled', '{n} holes filled', { n: fmt(d.did.filled) }))
    if (d.did.leftOpen) w.push(tn(d.did.leftOpen, '{n} opening not filled', '{n} openings not filled', { n: fmt(d.did.leftOpen) }))
    return w.join(' · ')
  }
  if (s.op === 'repair' && d.did?.before !== null && d.did?.before !== undefined) return t('{before} faults, {after} left', { before: fmt(d.did.before), after: fmt(d.did.after ?? 0) })
  // What simplifying cost (CLEANUP.md K19): how far it strays from the mesh it was made of; past ±0.1 mm, said so.
  if (s.op === 'simplify' && d.did?.deviation) {
    const dv = d.did.deviation
    const w = tu('{from} → {to} triangles, strays at most {max} mm (99.9 % within {p999} mm)', { from: fmt(d.did.from ?? 0), to: fmt(d.did.to ?? 0), max: lenAsIs(dv.max), p999: lenAsIs(dv.p999) })
    return dv.max > 0.1 ? `${w} · ${tu('past ±0.1 mm')}` : w
  }
  if (s.op === 'leave') return ''
  // Laid on the shape that fits it (CLEANUP.md K92): which, and how far that moved it; past half of ±0.1 mm, said so.
  if (s.op === 'onto' && d.did) {
    const { radius, max, median, past } = d.did
    return [radius ? tu('round, Ø{d} mm', { d: lenAsIs(+(2 * radius).toFixed(2)) }) : t('flat'), tu('moved at most {max} mm, most of it {median} mm', { max: lenAsIs(max), median: lenAsIs(median) }), past ? tu('past half of ±0.1 mm') : null].filter(Boolean).join(' · ')
  }
  if (fitDid(s, d) !== null) return fitDid(s, d)
  if (d.did?.missing) return tn(d.did.missing, '{n} hole not found any more', '{n} holes not found any more')
  if (s.op === 'fillHoles' && d.did?.keptOpen?.length) return `${tn(d.did.filled ?? 0, '{n} filled', '{n} filled', { n: fmt(d.did.filled ?? 0) })} · ${tn(d.did.keptOpen.length, '{n} bore end left open', '{n} bore ends left open')}`
  return d.triangles ? tn(d.triangles, '{n} triangle after', '{n} triangles after', { n: fmt(d.triangles) }) : ''
}

function showMeshSteps() {
  const m = view.mesh
  const did = new Map((m.current?.steps ?? []).map((x) => [x.id, x]))
  $('#cl-msteps-box').hidden = !m.wanted
  const back = holdPlace($('#cl-msteps'), 'data-mstep')
  $('#cl-msteps').innerHTML = m.steps.length
    ? m.steps
        .map((s, i) => `<li data-mstep="${esc(s.id)}" class="${s.enabled ? '' : 'off'}"><label><input type="checkbox" data-on ${s.enabled ? 'checked' : ''} aria-label="${esc(`${t('On')}: ${s.params?.note || (MOP_WORDS[s.op]?.() ?? s.op)}`)}"></label> <span class="clean-step-words" data-edit ${document.body.dataset.level === 'engineer' ? 'role="button" tabindex="0"' : ''} title="${esc(t('Change its numbers'))}">${esc(s.params?.note || (MOP_WORDS[s.op]?.() ?? s.op))}</span> <span class="dim small">${esc(meshDidWords(s, did.get(s.id)))}<span class="eng"> · ${esc(byWords[s.by]?.() ?? '')}</span></span> <span class="clean-step-acts eng"><button type="button" class="icon" data-up ${i ? '' : 'disabled'} title="${esc(t('Earlier'))}" aria-label="${esc(`${t('Earlier')}: ${s.params?.note || (MOP_WORDS[s.op]?.() ?? s.op)}`)}">↑</button><button type="button" class="icon" data-down ${i < m.steps.length - 1 ? '' : 'disabled'} title="${esc(t('Later'))}" aria-label="${esc(`${t('Later')}: ${s.params?.note || (MOP_WORDS[s.op]?.() ?? s.op)}`)}">↓</button></span><button type="button" class="icon" data-remove title="${esc(t('Take this step out'))}" aria-label="${esc(`${t('Take this step out')}: ${s.params?.note || (MOP_WORDS[s.op]?.() ?? s.op)}`)}">×</button></li>`)
        .join('')
    : `<li class="dim small">${esc(t('No mesh steps: the mesh as made.'))}</li>`
  back()
}

/** The mesh's own STL: the first written, before any copy at another scale. */
const stlOf = (c) => c?.files?.find((f) => /\.stl$/i.test(f))

/** The mesh's part of the panel: how it is made, what came of it, its holes and faults, its files. */
function showMeshPanel() {
  const m = view.mesh
  const c = m.current
  $('#cl-mesh-method').value = m.method
  $('#cl-mesh-quality').value = m.quality
  $('#cl-mesh-detail').value = m.detail ?? 'high'
  $('#cl-mesh-size').value = m.size ?? ''
  $('#cl-mesh-holes-under').value = m.holes ?? ''
  $('#cl-mesh-most').value = m.triangles ?? ''
  $('#cl-mesh-spikes').checked = m.spikes === true
  $('#cl-mesh-even').checked = m.even === true
  // The mesh as scanned keeps its own triangles: nothing is brought to it.
  $('#cl-mesh-other').disabled = m.method === 'scan'
  $('#cl-mesh-other').value = m.otherSide ? (m.otherSide.find ? 'find' : 'plane') : ''
  $('#cl-mesh-holes-at').hidden = m.method !== 'half'
  for (const b of document.querySelectorAll('[data-mformat]')) b.checked = m.formats.includes(b.dataset.mformat)
  for (const b of document.querySelectorAll('[data-cformat]')) b.checked = m.cloudFormats.includes(b.dataset.cformat)
  // CLEANUP.md K63: the texture, on unless turned off; its brightness and contrast.
  $('#cl-mesh-texture').checked = m.texture !== false
  $('#cl-tex-bright').value = m.brightness ? m.brightness : ''
  $('#cl-tex-contrast').value = m.contrast ? m.contrast : ''
  toneView(m.brightness, m.contrast)
  $('#cl-mesh-make').textContent = c ? t('Make the mesh again') : t('Make the mesh')
  $('#cl-mesh-make').classList.toggle('primary', !c || m.stale)
  $('#cl-to-files').hidden = !c || m.stale
  $('#cl-mesh-note').hidden = !c && !m.stale
  const about = !c
    ? ''
    : `${tn(c.triangles ?? 0, '{n} triangle', '{n} triangles', { n: fmt(c.triangles ?? 0) })}${c.edge ? ` ${tu('about {mm} mm', { mm: lenAsIs(Number(c.edge).toPrecision(2)) })}` : ''} · ${c.closed ? t('closed') : tn(c.holes.count, 'open: {n} rim', 'open: {n} rims')}${c.area ? ` · ${tu('area {mm2} mm²', { mm2: areaNum(c.area, 0) })}` : ''}${c.closed && c.volume ? ` · ${tu('volume {mm3} mm³', { mm3: volumeNum(c.volume, 0) })}` : ''}${c.box ? ` · ${sizeText(c.box.size)}` : ''}${c.half ? ` · ${tnu(c.half.filled ?? 0, 'half-closed: {n} hole round under {mm} mm shut', 'half-closed: {n} holes round under {mm} mm shut', { n: fmt(c.half.filled ?? 0), mm: lenAsIs(c.half.perimeter) })}` : ''}${c.spikes?.moved ? ` · ${tn(c.spikes.moved, '{n} spike taken off', '{n} spikes taken off', { n: fmt(c.spikes.moved) })}` : ''}${c.even ? ` · ${tu('even triangles about {mm} mm, at most {max} mm off', { mm: lenAsIs(c.even.size), max: lenAsIs(c.even.deviation?.max ?? '?') })}` : ''}${c.shaped?.said === 'coarser already' ? ` · ${t('coarser than the size asked already: Fine quality makes it finer')}` : ''}${c.shaped?.deviation?.max > 0.1 ? ` · ${tu('reduced past ±0.1 mm, as asked')}` : ''}${c.madeUp?.share >= 0.001 ? ` · ${t('{pct} % made up rather than scanned, in amber', { pct: (100 * c.madeUp.share).toFixed(1) })}` : ''}${c.otherSide ? ` · ${c.otherSide.points ? `${tu('the sides not scanned from the other side, {n} points', { n: fmt(c.otherSide.points) })}${c.otherSide.ends ? `, ${t('its middle told only by where the faces end, to a few tenths of a millimetre')}` : ''}` : c.otherSide.error ? t('no mirror plane found: the sides as the scan has them') : t('nothing to bring from the other side')}` : ''}${c.texture ? ` · ${c.texture.from === 'frames' ? t('textured from {n} colour pictures: {seen} triangles coloured, {unseen} seen in none', { n: fmt(c.texture.frames), seen: fmt(c.texture.seen), unseen: fmt(c.texture.unseen) }) : t('textured: {kept} triangles as scanned, {baked} laid on again', { kept: fmt(c.texture.kept), baked: fmt(c.texture.baked) })}` : ''}${m.stale ? ` · ${t('the points changed since: make it again to follow them')}` : ''}`
  write($('#cl-mesh-note'), about)
  $('#cl-mesh-files').innerHTML = (c?.files ?? []).map((f) => `<li><a href="/api/jobs/${job.id}/out/${encodeURIComponent(f)}?download" download>${esc(f)}</a>${copyNote(m, f) ? ` <span class="dim small">${esc(copyNote(m, f))}</span>` : ''}</li>`).join('')
  write($('#cl-files-fit'), fitChanged(m))
  $('#cl-files-fit').hidden = !stlOf(c) || !fitChanged(m)
  // The cleanup's end (CLEANUP.md K79): the mesh to download, or sent to Scan to CAD for its STEP; neither while the
  // points have changed since it was made.
  const stl = stlOf(c)
  $('#cl-mesh-done').hidden = !stl
  $('#cl-files-lead').hidden = !stl
  $('#cl-files-none').hidden = Boolean(stl)
  if (stl) $('#cl-mesh-get').href = `/api/jobs/${job.id}/out/${encodeURIComponent(stl)}?download`
  $('#cl-model').disabled = Boolean(m.stale)
  // A part's own cleanup (CLEANUP.md K80) goes back to that part, while it is there.
  const forPart = job.cleanOf && state?.jobs?.some((j) => j.id === job.cleanOf)
  $('#cl-mesh-get').classList.toggle('primary', !m.stale && !forPart)
  $('#cl-model').classList.toggle('primary', !m.stale && Boolean(forPart))
  $('#cl-files-lead').textContent = forPart ? t('Build the part again from this mesh, or save the mesh.') : t('Save the mesh, or send it to Scan to CAD to have its STEP made.')
  // The press starts a run: a model that costs money is named beside it.
  const paid = stl && !m.stale ? paidWords(forPart ? state.jobs.find((j) => j.id === job.cleanOf) : { purpose: 'cad' }, state) : ''
  $('#cl-model-paid').hidden = !paid
  $('#cl-model-paid').textContent = paid
  $('#cl-model').textContent = forPart ? t('Build the part again') : t('Send to Scan to CAD')
  $('#cl-model').title = m.stale ? t('The points changed since the mesh was made: make it again first.') : forPart ? t('Builds the part this cleanup was opened from again, from this mesh. The part as it was is kept as a version.') : t('Opens Scan to CAD with a new part made from this mesh, its STEP made there')
  showHoles()
  const faults = c?.doctor?.faults ?? 0
  $('#cl-mesh-doctor').hidden = !c?.doctor
  $('#cl-mesh-faults').textContent = c?.doctor ? (faults ? tn(faults, 'Mesh Doctor: {n} fault ({kinds}).', 'Mesh Doctor: {n} faults ({kinds}).', { n: fmt(faults), kinds: faultWords(c.doctor.kinds) }) : t('Mesh Doctor: no faults.')) : ''
  $('#cl-mesh-repair').hidden = !faults
  $('#cl-show-row').hidden = !c?.files?.length
  showMeshSteps()
}

const FAULTS = {
  nonManifoldEdges: () => t('edges shared by more than two triangles'),
  nonManifoldVertices: () => t('bow-tie corners'),
  duplicateTriangles: () => t('doubled triangles'),
  degenerateTriangles: () => t('triangles with no area'),
  flippedTriangles: () => t('triangles facing the wrong way'),
  smallHoles: () => t('small holes'),
  smallPieces: () => t('small pieces'),
}
const faultWords = (kinds) =>
  Object.entries(kinds ?? {})
    .filter(([, n]) => n)
    .map(([k, n]) => `${fmt(n)} ${FAULTS[k]?.() ?? k}`)
    .join(', ')

/** The mesh's ways of being coloured, made once a mesh (CLEANUP.md K48, K63): plain, made up in amber, textured. */
let meshLooks = null
/** The texture's brightness and contrast as they stand, in the view's terms: x the shift, y the contrast's factor. */
const toneUniform = { value: new THREE.Vector2(0, 1) }

/**
 * A material that lays the texture on, with the brightness and contrast set as the files' are (texture.js toneOf): on
 * the picture's sRGB values, before the light, so a change shows at once, before the mesh is made again.
 */
function texturedMaterial(map) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.8, metalness: 0, side: THREE.DoubleSide, flatShading: true })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTone = toneUniform
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uTone;
vec3 toneSrgb( vec3 c ) { return mix( c * 12.92, pow( c, vec3( 1.0 / 2.4 ) ) * 1.055 - 0.055, step( vec3( 0.0031308 ), c ) ); }
vec3 toneLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( vec3( 0.04045 ), c ) ); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  sampledDiffuseColor.rgb = toneLinear( clamp( ( toneSrgb( sampledDiffuseColor.rgb ) - 0.5 ) * uTone.y + 0.5 + uTone.x, 0.0, 1.0 ) );
  diffuseColor *= sampledDiffuseColor;
#endif`,
      )
  }
  return mat
}

/** The texture's brightness and contrast (−100 to 100) on the view, as the file's picture gets them. */
function toneView(brightness, contrast) {
  toneUniform.value.set((Number(brightness) || 0) * 0.005, 1 + (Number(contrast) || 0) / 100)
}

/** The mesh coloured as chosen: its texture, made up in amber, or one grey. */
function lookMesh() {
  if (!meshObj || !meshLooks) return
  // How far off the points (K84): a colour a triangle in the place of what is made up; plain until it is worked out.
  const how = $('#cl-mesh-look').value
  const [was, wanted] = [meshObj.userData.moved === true, how === 'moved']
  const known = wanted && meshMoved?.of === meshShown
  const colours = known ? meshMoved.colours : meshObj.geometry.userData.flags
  if (colours) meshObj.geometry.setAttribute('color', colours)
  else meshObj.geometry.deleteAttribute('color')
  meshObj.material = wanted && !known ? meshLooks.plain : (meshLooks[how] ?? meshLooks.textured ?? meshLooks.madeUp ?? meshLooks.plain)
  meshObj.userData.moved = wanted
  if (known) $('#cl-legend').textContent = meshMoved.words
  else if (wanted && meshShown) findMeshMoved()
  else if (was) paint()
}

/** The mesh's materials let go, its texture's picture with them: the most memory the view holds after the mesh. */
function dropMeshLooks() {
  for (const m of Object.values(meshLooks ?? {})) {
    m.map?.dispose()
    m.dispose()
  }
  meshLooks = null
}

/**
 * The texture laid on the mesh last made, for the view (CLEANUP.md K63): its UVs, a corner at a time in the STL's
 * order, and its picture, at most 4096 a side; null where it has none or they do not match the mesh.
 */
async function meshTexture(tris, at) {
  try {
    const res = await fetch(`/api/jobs/${job.id}/clean/texture/uv`)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    if (buf.byteLength !== 24 * tris) return null
    const map = await new THREE.TextureLoader().loadAsync(`/api/jobs/${job.id}/clean/texture/picture?at=${encodeURIComponent(at)}`)
    map.colorSpace = THREE.SRGBColorSpace
    // No mipmaps: the squares laid on again sit side by side with no margin, and a smaller copy would mix each with
    // its neighbours, colours from elsewhere on the part.
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    return { uv: new Float32Array(buf), map }
  } catch {
    return null
  }
}

/** The mesh shown in the view, loaded once a run: its STL from the job's files. */
async function loadMesh() {
  const c = view.mesh.current
  const file = c?.files?.find((f) => /\.stl$/i.test(f))
  const key = file && `${file}|${c.at}`
  if (!file) {
    if (meshObj) {
      main.scene.remove(meshObj)
      meshObj.geometry.dispose()
    }
    levels?.drop()
    levels = null
    dropMeshLooks()
    meshObj = null
    meshShown = null
    triangles?.drop()
    triangles = null
    $('#cl-look-row').hidden = true
    setTarget('points')
    showRings()
    showWhat()
    strip()
    return
  }
  if (meshShown === key) return showWhat()
  // Read off the page's thread (W42), with what is made up rather than scanned, in amber (CLEANUP.md K48): a byte a
  // triangle, in the STL's order.
  const next = new MeshTriangles()
  let geometry
  let tex = null
  try {
    geometry = await next.load({ stl: `/api/jobs/${job.id}/out/${encodeURIComponent(file)}`, madeUp: `/api/jobs/${job.id}/clean/madeup` })
    // Its texture (CLEANUP.md K63), where one was laid on.
    if (geometry && c.texture) tex = await meshTexture(next.count, c.at)
  } catch (err) {
    next.drop()
    throw err
  }
  // Not there, or another shown meanwhile.
  if (!geometry || view?.mesh?.current !== c) {
    tex?.map.dispose()
    return next.drop()
  }
  const flags = geometry.hasAttribute('color')
  if (tex) geometry.setAttribute('uv', new THREE.BufferAttribute(tex.uv, 2))
  if (meshObj) {
    main.scene.remove(meshObj)
    meshObj.geometry.dispose()
  }
  const hadTexture = Boolean(meshLooks?.textured)
  levels?.drop()
  dropMeshLooks()
  // Each triangle flat, by the card: normals would be as much again to hold as the mesh.
  const look = { roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide, flatShading: true }
  meshLooks = { plain: new THREE.MeshStandardMaterial({ color: 0xb8c4d0, ...look }) }
  if (flags) geometry.userData.flags = geometry.getAttribute('color')
  meshLooks.moved = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, ...look })
  if (flags) meshLooks.madeUp = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, ...look })
  if (tex) meshLooks.textured = texturedMaterial(tex.map)
  for (const m of Object.values(meshLooks)) next.shows(m)
  // The colouring chosen, kept while it can be: else (and when a texture comes) the texture where there is one, else
  // what is made up. The choice is offered only where there is one.
  const choose = $('#cl-mesh-look')
  for (const o of choose.options) o.hidden = !meshLooks[o.value]
  if (!meshLooks[choose.value] || !meshShown || choose.value === 'moved' || (tex && !hadTexture)) choose.value = tex ? 'textured' : flags ? 'madeUp' : 'plain'
  $('#cl-look-row').hidden = false
  toneView(view.mesh.brightness, view.mesh.contrast)
  meshObj = new THREE.Mesh(geometry, meshLooks.plain)
  // What was selected was on the mesh before it.
  triangles?.drop()
  triangles = next
  levels = new LevelDraw(meshObj, triangles, main.el)
  if (target === 'mesh') clearSelection()
  meshShown = key
  lookMesh()
  main.scene.add(meshObj)
  showRings()
  clip()
  $('#cl-show').value = view.mesh.stale ? 'points' : 'mesh'
  showWhat()
  targetShown()
  status()
}

/** The strip turned to what is shown: the mesh alone, or the points alone; with both it stays. */
function targetShown() {
  const what = $('#cl-show').value
  if (meshObj && what !== 'both') setTarget(what, { show: false })
}

// ---------------------------------------------------------------- before and after (CLEANUP.md K23)

/** The scans as read, before any step: a grey layer behind the result, or in its place. */
let beforeLayer = null
async function compare() {
  let how = $('#cl-compare').value
  // Another than the view has: in Simple it is always the scan as read.
  if (beforeLayer && comparedOther()) {
    dropBefore()
    $('#cl-compare').value = how
  }
  // The side by side view has no line; what is selected is selected on the result, all of it seen.
  wipe ??= wipeOver(main.el)
  wipe.shown(how === 'line', { middle: !wipe.on, before: comparedWith() })
  if (how === 'line' && tool !== 'orbit') setTool('orbit')
  if (how !== 'after' && !beforeLayer) {
    const gone = leaving()
    try {
      const res = await fetch(`/api/jobs/${job.id}/clean/points?before${comparing()}&max_points=${SAMPLE}`)
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
      const got = unpack(await res.arrayBuffer())
      if (gone()) return
      // Chosen otherwise while they were read, and perhaps read twice over.
      if (beforeLayer) return
      how = $('#cl-compare').value
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(got.positions.slice(0, got.count * 3), 3))
      if (got.colors) g.setAttribute('color', new THREE.BufferAttribute(got.colors.slice(0, got.count * 3), 3, true))
      beforeLayer = new THREE.Points(g, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, color: 0x9aa3ad, transparent: true, opacity: 0.35, depthWrite: false }))
      main.scene.add(beforeLayer)
      clip()
    } catch (err) {
      if (gone()) return
      compareAfter()
      return fail(err)
    }
  }
  if (beforeLayer) {
    beforeLayer.visible = how !== 'after'
    const alone = how === 'before' || how === 'line'
    // By itself in the scan's own colours, where it has some.
    const own = alone && beforeLayer.geometry.hasAttribute('color')
    beforeLayer.material.vertexColors = own
    beforeLayer.material.color.set(own ? 0xffffff : 0x9aa3ad)
    beforeLayer.material.opacity = alone ? 1 : 0.35
    beforeLayer.material.depthWrite = alone
    beforeLayer.material.needsUpdate = true
  }
  showWhat()
}

/** The before layer let go: the scans as read changed, or another job shown. */
function dropBefore() {
  if (!beforeLayer) return
  main.scene.remove(beforeLayer)
  beforeLayer.geometry.dispose()
  beforeLayer = null
  compareAfter()
}

/** The result alone again. */
function compareAfter() {
  $('#cl-compare').value = 'after'
  wipe?.shown(false)
}

/** Points, the mesh, or both. */
function showWhat() {
  const what = meshObj ? $('#cl-show').value : 'points'
  // Before alone: the scans as read, nothing of what the steps left.
  const onlyBefore = $('#cl-compare').value === 'before' && beforeLayer
  if (meshObj) meshObj.visible = what !== 'points' && !onlyBefore
  showMarks()
  for (const l of main.layers) l.points.visible = !onlyBefore && what !== 'mesh' && view.scans.find((s) => s.k === l.k)?.visible !== false
}

/** The points shown where the mesh stood. */
function meshAside() {
  if ($('#cl-show').value !== 'mesh') return
  $('#cl-show').value = 'points'
  $('#cl-show').dispatchEvent(new Event('change'))
}

/** The marks on the scan, shown or not (W12): the dots found, the places in doubt, the holes' rings. */
function showMarks() {
  const on = $('#cl-show-marks').checked
  holeRingsShown(on && Boolean(meshObj?.visible))
  for (const m of main.marks.children) if (['dots', 'unsure'].includes(m.userData.group)) m.visible = on
}

const meshPost = (body) => changed(post('mesh', body))
const addMeshStep = (op, params) => changed(post('meshsteps', { op, params }))

/** How the preset chosen makes the mesh: { method, quality }. */
function presetMesh() {
  const v = $('#cl-preset').value
  const own = (state?.settings?.cleaning?.presets ?? []).find((p) => p.name === v)
  return own ? { method: own.method, quality: own.quality, even: own.even === true } : { method: 'closed', quality: v === 'fine' ? 'fine' : 'quick' }
}

function makeMesh() {
  const v = view.mesh
  // Simple's first mesh as the preset makes it; Engineer's as chosen, and a mesh made already as it was made.
  // The way it is made (closed, half-closed, open) shows in Simple too (CLEANUP.md K71): chosen there, it stays.
  if (!v.current && document.body.dataset.level !== 'engineer') {
    const m = presetMesh()
    if (!$('#cl-mesh-method').dataset.chosen) $('#cl-mesh-method').value = m.method
    $('#cl-mesh-quality').value = m.quality
    // Even triangles sit in Engineer's row: in Simple, as the preset has them.
    $('#cl-mesh-even').checked = m.even === true
  }
  const num = (id) => ($(id).value === '' ? null : Number($(id).value))
  const detail = $('#cl-mesh-detail').value
  const size = num('#cl-mesh-size')
  const method = $('#cl-mesh-method').value
  const holes = method === 'half' ? num('#cl-mesh-holes-under') : (v.holes ?? null)
  const triangles = num('#cl-mesh-most')
  const spikes = $('#cl-mesh-spikes').checked
  const even = $('#cl-mesh-even').checked
  // CLEANUP.md K91: across the cutting plane as it stands, or the one picked before where it is put away.
  const other = $('#cl-mesh-other').value
  const otherSide = other === 'find' ? { find: true } : other !== 'plane' ? null : plane ? planeNow() : v.otherSide?.normal ? v.otherSide : undefined
  if (otherSide === undefined) return fail(new Error(t('Put the cutting plane across the part’s middle first.')))
  // As it is asked for already: made again, of the points as they are now where they changed since.
  if (v.current && v.method === method && v.quality === $('#cl-mesh-quality').value && (v.detail ?? 'high') === detail && (v.size ?? null) === size && (v.holes ?? null) === holes && (v.triangles ?? null) === triangles && (v.spikes === true) === spikes && (v.even === true) === even && JSON.stringify(v.otherSide ?? null) === JSON.stringify(otherSide)) return changed(post('remesh'))
  return meshPost({ wanted: true, method, quality: $('#cl-mesh-quality').value, detail, size, holes, triangles, spikes, even, otherSide, defaults: true, preset: $('#cl-preset').value })
}

function stopMeshEditing() {
  meditTarget = null
  $('#cl-mop-add').textContent = t('Add the step')
  $('#cl-mop-cancel').hidden = true
  showMeshFields($('#cl-mop').value)
}

function initMesh() {
  showMeshFields($('#cl-mop').value)
  $('#cl-mop').onchange = stopMeshEditing
  $('#cl-mop-cancel').onclick = stopMeshEditing
  $('#cl-mop-add').onclick = () => {
    const op = $('#cl-mop').value
    let params
    try {
      params = readMeshFields(op)
    } catch (err) {
      return fail(err)
    }
    const id = meditTarget
    stopMeshEditing()
    if (id) changed(api(`/api/jobs/${job.id}/clean/meshsteps/${id}`, { method: 'PATCH', body: JSON.stringify({ params }) }))
    else addMeshStep(op, params)
  }
  $('#cl-mesh-make').onclick = makeMesh
  $('#cl-mesh-method').onchange = (e) => {
    e.target.dataset.chosen = '1'
    $('#cl-mesh-holes-at').hidden = e.target.value !== 'half'
    $('#cl-mesh-other').disabled = e.target.value === 'scan'
  }
  // Send to Scan to CAD (CLEANUP.md K79): a new part made from the mesh, for what Scan to CAD last had chosen
  // (checking against a CAD part needs that part, so editing in CAD then), its STEP made there; the app turned to
  // Scan to CAD and the new part shown.
  $('#cl-model').onclick = async () => {
    const b = $('#cl-model')
    b.disabled = true
    const gone = leaving()
    try {
      const purpose = $('#next-purpose')?.value
      const made = await post('model', { purpose: ['cad', 'print', 'sheet'].includes(purpose) ? purpose : 'cad' })
      // Another part opened meanwhile stays: the new one is in the list.
      if (!gone()) await toPart(made.id)
    } catch (err) {
      fail(err)
    } finally {
      if (!gone()) b.disabled = Boolean(view?.mesh?.stale)
    }
  }
  $('#cl-mesh-repair').onclick = () => addMeshStep('repair', { patch: 'tangent' })
  $('#cl-show').onchange = () => {
    showWhat()
    targetShown()
  }
  $('#cl-mesh-look').onchange = lookMesh
  $('#cl-compare').onchange = compare
  initMends({
    words: opWords,
    add: async (steps) => {
      const were = new Set(view.steps.map((s) => s.id))
      for (const { op, params } of steps) {
        const n = view.steps.length
        await addStep(op, params)
        if (!view || view.steps.length <= n) return null
      }
      return view.steps.filter((s) => !were.has(s.id)).map((s) => s.id)
    },
  })
  initAlike({
    selected: () => sel,
    choose: (next, how) => {
      choose(next, how).catch(fail)
      return sel
    },
    back: (was) => (sel = was),
  })
  initMeasure({ scene: () => main.scene, drawn: redrawSlice })
  initSlice({
    plane: () => plane && planeNow(),
    get: (path) => api(`/api/jobs/${job.id}/clean/${path}`),
    mesh: () => (meshObj && !view.mesh.stale ? meshObj.geometry.getAttribute('position').array : null),
    shown: () => {
      const off = new Set(view.scans.filter((s) => s.visible === false).map((s) => s.k))
      return (k) => !off.has(k)
    },
    colour: swatchOf,
    spacing: () => Math.max(...view.scans.map((s) => s.spacing || 0), 0.05),
    measured,
    measure: (p) => {
      if (tool !== 'measure') setTool('measure')
      measureAt(p)
    },
    opened: makeRoom,
  })
  initHoles({
    view: () => view,
    scene: () => main.scene,
    points: () => sample?.positions ?? new Float32Array(0),
    hasMesh: () => Boolean(meshObj),
    showMesh: () => {
      if ($('#cl-show').value !== 'points' || !meshObj) return
      $('#cl-show').value = 'mesh'
      $('#cl-show').dispatchEvent(new Event('change'))
    },
    marksShown: showMarks,
    turnTo,
    bridge: () => setTool('bridge'),
    add: addMeshStep,
    change: (id, params) => changed(api(`/api/jobs/${job.id}/clean/meshsteps/${id}`, { method: 'PATCH', body: JSON.stringify({ params }) })),
    drop: (id) => changed(api(`/api/jobs/${job.id}/clean/meshsteps/${id}`, { method: 'DELETE' })),
  })
  for (const b of document.querySelectorAll('[data-mformat], [data-cformat]')) {
    b.onchange = () =>
      meshPost({
        formats: [...document.querySelectorAll('[data-mformat]:checked')].map((x) => x.dataset.mformat),
        cloudFormats: [...document.querySelectorAll('[data-cformat]:checked')].map((x) => x.dataset.cformat),
      })
  }
  // The texture (CLEANUP.md K63): kept with the mesh's settings, written when the mesh is made next.
  const texturePost = () => meshPost({ texture: $('#cl-mesh-texture').checked, brightness: $('#cl-tex-bright').value || 0, contrast: $('#cl-tex-contrast').value || 0 })
  for (const id of ['#cl-mesh-texture', '#cl-tex-bright', '#cl-tex-contrast']) $(id).onchange = texturePost
  // Shown on the view as they are typed, before the mesh is made again.
  for (const id of ['#cl-tex-bright', '#cl-tex-contrast']) $(id).oninput = () => toneView($('#cl-tex-bright').value, $('#cl-tex-contrast').value)
  $('#cl-msteps').onclick = (e) => {
    const li = e.target.closest('[data-mstep]')
    if (!li) return
    const id = li.dataset.mstep
    const steps = view.mesh.steps
    const at = steps.findIndex((x) => x.id === id)
    const url = `/api/jobs/${job.id}/clean/meshsteps/${id}`
    if (e.target.matches('[data-edit]') && document.body.dataset.level === 'engineer') {
      const st = steps[at]
      if (st.op === 'cut' && st.params.normal) return editCutStep(st)
      // Holes named by their places are changed in their list.
      if (st.op === 'leave' || st.params.of) return goToHole(st.params.of ?? [st.params])
      if (!MFIELDS[st.op]) return
      meditTarget = id
      $('#cl-mop').value = st.op
      showMeshFields(st.op, st.params)
      $('#cl-mop-add').textContent = t('Change the step')
      $('#cl-mop-cancel').hidden = false
    } else if (e.target.matches('[data-remove]')) changed(api(url, { method: 'DELETE' }))
    else if (e.target.matches('[data-up]')) changed(api(url, { method: 'PATCH', body: JSON.stringify({ move: true, before: steps[at - 1]?.id ?? null }) }))
    else if (e.target.matches('[data-down]')) changed(api(url, { method: 'PATCH', body: JSON.stringify({ move: true, before: steps[at + 2]?.id ?? null }) }))
  }
  $('#cl-msteps').onchange = (e) => {
    const li = e.target.closest('[data-mstep]')
    if (li && e.target.matches('[data-on]')) changed(api(`/api/jobs/${job.id}/clean/meshsteps/${li.dataset.mstep}`, { method: 'PATCH', body: JSON.stringify({ enabled: e.target.checked }) }))
  }
}

// ---------------------------------------------------------------- more detail where the view looks

let detailTimer = null
function maybeDetail() {
  clearTimeout(detailTimer)
  detailTimer = setTimeout(() => {
    if (!sample) return
    const half = main.camera.position.distanceTo(main.controls.target) * Math.tan((main.camera.fov * Math.PI) / 360) * Math.max(1, main.camera.aspect) * 1.15
    const box = boxWanted({ at: main.controls.target.toArray(), half, bounds: view.current.bounds, had: askedBox, sampled: view.current.count > SAMPLE, split })
    if (box !== undefined) loadPoints(box).catch(fail)
  }, 600)
}

// ---------------------------------------------------------------- the workspace

let ready = false
/** The cleanup the view was last turned to: made again (a step of its mesh), it stays as the person has it. */
let fitted = null
function init() {
  if (ready) return
  ready = true
  decorate($('#d-clean'))
  initStages()
  makePane(main, $('#cl-view'))
  initDrawing()
  // The view's cube (W12), standing in for the standard views the page had none of.
  cube = cubeFor($('#cl-cube'), { camera: main.camera, controls: main.controls, fit: () => fit(main, view.current.bounds) })
  initUnsure()
  initScansList({
    job: () => job,
    view: () => view,
    leaving,
    changed,
    post,
    selected: async () => ((await selected()) ? selNow() : null),
    open: async (id) => (await import('../app/detail.js')).select(id),
    busy: (text) => {
      $('#cl-scans-note').hidden = !text
      $('#cl-scans-note').textContent = text ?? ''
      for (const b of [$('#cl-scan-add'), ...document.querySelectorAll('#cl-scans button')]) b.disabled = Boolean(text)
    },
  })
  main.renderer.domElement.addEventListener('pointerdown', (e) => pickStart(main, e))
  main.renderer.domElement.addEventListener('pointerup', (e) => pickEnd(main, e))
  main.renderer.domElement.addEventListener('pointermove', (e) => pickMove(main, e))
  main.renderer.domElement.addEventListener('pointercancel', () => pickOff(main))
  main.controls.addEventListener('end', maybeDetail)
  requestAnimationFrame(frame)
  for (const b of document.querySelectorAll('[data-cl-tool]')) b.onclick = () => takeUp(b.dataset.clTool)
  for (const b of document.querySelectorAll('[data-cl-target]')) b.onclick = () => setTarget(b.dataset.clTarget)
  // The person's own level (W14): an engineer's tool in hand is put away as Simple folds it, with its Through.
  new MutationObserver(() => {
    if (!view) return
    if (document.body.dataset.level !== 'engineer') {
      if (tool !== 'orbit' && tool !== 'mark3' && !toolButton(tool)) setTool('orbit')
      $('#cl-through').setAttribute('aria-pressed', 'false')
    }
    leads()
  }).observe(document.body, { attributes: true, attributeFilter: ['data-level'] })
  $('#cl-through').onclick = () => $('#cl-through').setAttribute('aria-pressed', String(!through()))
  initTakeAway()
  setBrushSize(brushSize())
  $('#cl-brush-size').oninput = (e) => {
    setBrushSize(Number(e.target.value))
    // Its circle in the middle of the view while the slider is moved.
    drawShape([0, 0])
  }
  $('#cl-brush-size').onchange = () => drawShape()
  $('#cl-show-marks').onchange = showMarks
  $('#cl-show-scans').onchange = (e) => e.target.dataset.showScan !== undefined && showScan(Number(e.target.dataset.showScan), e.target.checked)
  // The plane's box stops short of the strip and what is over it, however many rows they take.
  new ResizeObserver(() => $('.clean-views').style.setProperty('--clean-foot', `${$('.clean-foot').offsetHeight}px`)).observe($('.clean-foot'))
  // Show's list closes at a press anywhere else, as a menu does.
  document.addEventListener('pointerdown', (e) => {
    if ($('#cl-shows').open && !e.target.closest?.('#cl-shows')) $('#cl-shows').open = false
  })
  $('#cl-colour').onchange = () => {
    colourBy = $('#cl-colour').value
    paint()
  }
  $('#cl-delete').onclick = async () => {
    if (!(await selected())) return
    if (target !== 'mesh') addStep('delete', { selection: selNow() })
    else if (selCount) addMeshStep('delete', { selection: selNow(), fill: $('#cl-fill').checked })
  }
  $('#cl-onto').onclick = async (e) => {
    const b = e.currentTarget
    if (!(await selected())) return
    const selection = selNow()
    const lay = (shape) => () => addMeshStep('onto', { selection, shape })
    popMenu(b, [{ label: t('Flat'), icon: 'refPlane', run: lay('plane') }, { label: t('Round, a cylinder'), icon: 'refCylinder', run: lay('cylinder') }], { label: t('Flat or round') })
  }
  // What is not shown is neither selected nor let go: kept with the selection.
  $('#cl-keep').onclick = async () => {
    if (!(await selected())) return
    const shown = shownNow()
    const selection = shown ? { kind: 'many', op: 'or', parts: [selNow(), others({ kind: 'all', shown })] } : sel
    if (target !== 'mesh') addStep('keep', { selection })
    else if (selCount) addMeshStep('keep', { selection })
  }
  // The rest of what is shown. Inverted twice, it is the selection it was.
  $('#cl-invert').onclick = () => {
    if (!sel) return
    const whole = sel.kind === 'many' && sel.invert && !sel.shown && sel.parts.length === 1
    sel = whole ? sel.parts[0] : folded(others(sel))
    preview()
  }
  $('#cl-clear').onclick = clearSelection
  $('#cl-plane').onclick = togglePlane
  initFold()
  $('#cl-plane-cut').onclick = () => cutMesh($('#cl-plane-cap').checked)
  $('#cl-plane-off').onclick = () => plane && togglePlane()
  $('#cl-plane-fit').onclick = planeToSelection
  for (const b of document.querySelectorAll('[data-plane-axis]'))
    b.onclick = () => {
      if (!plane) return
      if (tool === 'mark3' || tool === 'plane3') setTool('orbit')
      dropPlaneMarks()
      const normal = [0, 0, 0]
      normal[Number(b.dataset.planeAxis)] = 1
      const point = plane.mesh.position.toArray()
      setPlane(point, towardsMore({ point, normal }))
    }
  // Selected, and shown again to be looked at: what is hidden cannot be seen lit.
  $('#cl-plane-select').onclick = () => {
    if (!plane) return
    const next = behindPlane()
    $('#cl-cut').checked = false
    clip()
    choose(next, 'add', next.shown ?? null)
  }
  $('#cl-plane-near').onclick = () => {
    const w = Number($('#cl-plane-near-mm').value)
    if (!plane || !(w > 0)) return
    // Between two planes, one on each side of it: a selection of the points and of the mesh alike.
    const { point, normal } = planeNow()
    const side = (s) => ({ kind: 'plane', point: point.map((v, a) => v - s * w * normal[a]), normal: normal.map((v) => s * v) })
    const next = within({ kind: 'many', op: 'and', parts: [side(1), side(-1)] }, shownNow({ behindPlane: true }))
    $('#cl-cut').checked = false
    clip()
    choose(next, 'add', next.shown ?? null)
  }
  $('#cl-cut').onchange = () => {
    clip()
    shownChanged()
  }
  $('#cl-plane-turn').onclick = () => plane && plane.gizmo.setMode(plane.gizmo.mode === 'rotate' ? 'translate' : 'rotate')
  $('#cl-plane-flip').onclick = () => {
    if (!plane) return
    plane.mesh.rotateX(Math.PI)
    clip()
    shownChanged()
  }
  // What the plane hides goes: the side away from its arrow; or the plane step being changed, changed (K66).
  $('#cl-plane-del').onclick = () => {
    if (!plane) return
    if (target === 'mesh') return cutMesh(false)
    const id = planeEditing
    if (!id) return addStep('delete', { selection: behindPlane() })
    // A step changed is of the scans it was of.
    const had = view.steps.find((x) => x.id === id)?.params ?? {}
    const selection = within(planeSelection(), had.selection?.shown)
    stopPlaneEditing()
    changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ params: { ...had, selection } }) }))
  }
  // Through three markers (K66): picking on, or off again.
  $('#cl-plane-marks').onclick = () => (tool === 'mark3' ? setTool('orbit') : startPlaneMarks())
  // From its P3 file (K66's other half): the plane where the scan's marker file puts it.
  $('#cl-plane-file').onclick = planeFromFile
  $('#cl-plane-list').onchange = (e) => {
    const li = e.target.closest('[data-mark]')
    const d = li && marks3.list?.[Number(li.dataset.mark)]
    if (d) toggleMark(d.centre)
  }
  $('#cl-split').onclick = toggleSplit
  // Side by side is an engineer's button; three points are picked in Simple too, and left here.
  $('#cl-pairs-close').onclick = () => split && toggleSplit()
  initMesh()
  // Phase 1: the operations, finding, one click.
  showFields($('#cl-op').value)
  $('#cl-op').onchange = () => {
    editing = null
    stopEditing()
  }
  $('#cl-op-add').onclick = () => {
    const op = $('#cl-op').value
    const params = readFields(op)
    const id = editing
    // Smoothing only the selection: the one on the view, else (a step changed) the one it had.
    if ('onlySel' in params) {
      const had = id ? view.steps.find((x) => x.id === id)?.params?.selection : null
      const here = target === 'points' ? sel : null
      if (params.onlySel && !here && !had) return notify(t('Select where to smooth first.'), { bad: true })
      if (params.onlySel) params.selection = (here && selNow()) ?? had
      delete params.onlySel
    }
    stopEditing()
    if (id) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ params }) }))
    else addStep(op, params)
  }
  $('#cl-op-cancel').onclick = stopEditing
  $('#cl-tidy').onclick = tidy
  $('#cl-preset').onchange = () => {
    $('#cl-preset-del').hidden = !(state?.settings?.cleaning?.presets ?? []).some((p) => p.name === $('#cl-preset').value)
  }
  $('#cl-preset-keep').onclick = keepPreset
  $('#cl-preset-del').onclick = deletePreset
  $('#cl-find-pieces').onclick = () => {
    $('#cl-colour').value = 'piece'
    colourBy = 'piece'
    if (pieces?.sample === sample) {
      showPieces()
      paint()
    } else findPieces()
  }
  $('#cl-find-dots').onclick = findDots
  $('#cl-find-check').onclick = checkScan
  $('#cl-dots-take').onclick = takeTheDots
  $('#cl-found').onchange = (e) => {
    const li = e.target.closest('[data-dot]')
    if (!li) return
    const all = [...(dots ?? []), ...addedDots]
    all[Number(li.dataset.dot)].keep = e.target.checked
    showDots()
  }
  $('#cl-found').onclick = (e) => {
    const mend = e.target.closest('[data-mend]')
    if (mend) return mendPressed(mend).catch(fail)
    const li = e.target.closest('[data-piece]')
    if (!li || !pieces) return
    const at = pointOfPiece(Number(li.dataset.piece))
    if (!at) return
    // Found among the points: selected there.
    setTarget('points')
    choose({ kind: 'piece', point: at }, howOf(e))
  }
  // By two spacings of the points, or by a ring of triangles.
  const resize = (kind) => sel && ((sel = folded(resized(sel, kind, target === 'mesh' ? { rings: 1 } : { by: growBy() }))), preview())
  $('#cl-grow').onclick = () => resize('grow')
  $('#cl-shrink').onclick = () => resize('shrink')
  $('#cl-pane-a').onchange = () => {
    clearPairs()
    paint()
  }
  $('#cl-pane-b').onchange = () => {
    clearPairs()
    paint()
  }
  $('#cl-pairs-clear').onclick = clearPairs
  $('#cl-undo').onclick = () => changed(post('undo'))
  $('#cl-redo').onclick = () => changed(post('redo'))
  $('#cl-strip-undo').onclick = () => $('#cl-undo').click()
  $('#cl-strip-redo').onclick = () => $('#cl-redo').click()
  $('#cl-keep-list').onclick = () => changed(post('lists', { name: $('#cl-list-name').value }))
  initKept({
    post,
    remove: (part) => api(`/api/jobs/${job.id}/clean/${part}`, { method: 'DELETE' }),
    changed,
    compared: () => {
      const how = $('#cl-compare').value
      dropBefore()
      $('#cl-compare').value = how
      compare()
    },
  })
  $('#cl-whole').onclick = () => {
    fit(main, view.current.bounds)
    if (sampleBox) loadPoints(null).catch(fail)
  }
  $('#cl-scans').onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.move) startMove(Number(b.dataset.move))
    else if (b.dataset.copy) copyPose(Number(b.dataset.copy))
    else if (b.dataset.paste) pastePose(Number(b.dataset.paste))
  }
  $('#cl-align-auto').onclick = () => align('auto')
  $('#cl-align-dots').onclick = () => align('markers')
  $('#cl-align-pairs').onclick = () => {
    if (proposal) {
      proposal = null
      showProposal()
    }
    if (!split) toggleSplit()
    clearPairs()
    $('#cl-align-note').hidden = false
    $('#cl-align-note').textContent = t('Left: the scan to move. Right: the scan to put it on. Click the same place in each, three times or more.')
  }
  $('#cl-pairs-align').onclick = () => align('pairs', { move: Number($('#cl-pane-a').value), pairs: pairsNow(), fine: $('#cl-pairs-fine').checked })
  $('#cl-pairs-markers').onclick = () => align('picked', { move: Number($('#cl-pane-a').value), onto: Number($('#cl-pane-b').value), from: pairs.a, to: pairs.b, fine: $('#cl-pairs-fine').checked })
  $('#cl-align-keep').onclick = keepProposal
  $('#cl-align-list').addEventListener('click', (e) => {
    if (e.target.closest('button[data-byshape]')) align('auto')
  })
  $('#cl-align-list').addEventListener('change', (e) => {
    const k = e.target?.dataset?.doubt
    if (k === undefined || !proposal?.kept) return
    if (e.target.checked) proposal.kept.add(Number(k))
    else proposal.kept.delete(Number(k))
    keepReady()
  })
  $('#cl-align-drop').onclick = () => {
    proposal = null
    showProposal()
  }
  $('#cl-merge').onclick = () => addStep('merge', {})
  // The AI model's help (phase 4).
  $('#cl-ai-on').onchange = async () => {
    try {
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ pipeline: { cleanAi: $('#cl-ai-on').checked } }) })
    } catch (err) {
      fail(err)
    }
    showAi()
  }
  $('#cl-ai-pieces').onclick = aiPieces
  $('#cl-ai-ask').onclick = aiWords
  // In braces: an answer of false would take the key away.
  $('#cl-ai-text').onkeydown = (e) => {
    if (e.key === 'Enter') aiWords()
  }
  $('#cl-ai-look').onclick = aiLook
  $('#cl-ai-assist').onclick = aiAssist
  $('#cl-ai-out').onclick = (e) => {
    const out = $('#cl-ai-out')
    const b = e.target.closest('button')
    if (!b) return
    if (b.matches('[data-ai-keep]') && out._steps?.length) {
      b.disabled = true
      keepAiSteps(out._steps)
    } else if (b.matches('[data-ask-yes], [data-ask-no]')) {
      const box = b.closest('[data-ask]')
      const q = out._ask?.get(box.dataset.ask)
      box.remove()
      if (q && b.matches('[data-ask-no]')) keepAiSteps([{ op: 'delete', params: { selection: { kind: 'piece', point: q.at }, note: t('Not the part, by you: {letter}', { letter: q.letter }) } }])
    }
  }
  $('#cl-move-apply').onclick = applyTyped
  $('#cl-move-turn').onclick = () => moving && moving.gizmo.setMode(moving.gizmo.mode === 'rotate' ? 'translate' : 'rotate')
  $('#cl-move-keep').onclick = keepMove
  $('#cl-move-cancel').onclick = stopMove
  $('#cl-scans').onchange = (e) => {
    if (e.target.dataset.lock !== undefined) {
      const k = Number(e.target.dataset.lock)
      if (moving?.k === k) stopMove()
      return changed(api(`/api/jobs/${job.id}/clean/scans/${k}`, { method: 'PATCH', body: JSON.stringify({ locked: e.target.checked }) }))
    }
    if (e.target.dataset.scan !== undefined) showScan(Number(e.target.dataset.scan), e.target.checked)
  }
  $('#cl-steps').onclick = (e) => {
    const li = e.target.closest('[data-step]')
    if (!li) return
    const id = li.dataset.step
    const at = view.steps.findIndex((s) => s.id === id)
    if (e.target.matches('[data-edit]') && document.body.dataset.level === 'engineer') editStep(id)
    else if (e.target.matches('[data-remove]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'DELETE' }))
    else if (e.target.matches('[data-up]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ move: true, before: view.steps[at - 1]?.id ?? null }) }))
    else if (e.target.matches('[data-down]')) changed(api(`/api/jobs/${job.id}/clean/steps/${id}`, { method: 'PATCH', body: JSON.stringify({ move: true, before: view.steps[at + 2]?.id ?? null }) }))
  }
  $('#cl-steps').onchange = (e) => {
    const li = e.target.closest('[data-step]')
    if (li && e.target.matches('[data-on]')) changed(api(`/api/jobs/${job.id}/clean/steps/${li.dataset.step}`, { method: 'PATCH', body: JSON.stringify({ enabled: e.target.checked }) }))
  }
  // Revo Scan's keys, where they mean the same here.
  document.addEventListener('keydown', (e) => {
    if (!job || !view?.ready || e.defaultPrevented || $('#d-clean').hidden || $('#cl-main').hidden || document.querySelector('dialog[open]')) return
    // A field's keys are its own; a tick box or a slider has none of these. The parts' list has Delete for a part.
    if (e.target.closest?.('input:not([type="checkbox"], [type="range"]), select, textarea, [contenteditable]')) return
    const k = e.key.toLowerCase()
    const ctrl = e.ctrlKey || e.metaKey
    if (e.target.closest?.('.side') && (k === 'delete' || k === 'backspace' || (ctrl && k === 'a'))) return
    // A scan moved by hand (K28): the arrows along x and y, Page Up and Down along z; Shift ten times, Alt a tenth.
    if (moving && !ctrl) {
      const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
      const by = { arrowleft: [-step, 0, 0], arrowright: [step, 0, 0], arrowup: [0, step, 0], arrowdown: [0, -step, 0], pageup: [0, 0, step], pagedown: [0, 0, -step] }[k]
      if (by) {
        moving.pivot.position.add(new THREE.Vector3(...by))
        e.preventDefault()
        return
      }
      if (k === 'escape') {
        stopMove()
        e.preventDefault()
        return
      }
      if (k === 'enter') {
        keepMove()
        e.preventDefault()
        return
      }
    }
    let done = true
    // A key does what its button would, and only where there is one to press (W14).
    const press = (b) => {
      if (offered(b)) b.click()
    }
    // [ and ] first: on many keyboards they are typed with AltGr, which is Ctrl + Alt.
    if (k === '[' || k === ']') {
      if (BRUSHES.has(tool)) {
        stepBrush(k === ']')
        drawShape(drawing.cursor)
      } else done = false
    } else if (e.altKey) done = false
    else if (ctrl && e.shiftKey && k === 'i') press($('#cl-invert'))
    else if (ctrl && e.shiftKey && k === 't') press($('#cl-through'))
    else if (ctrl && e.shiftKey) done = false
    else if (ctrl && k === 'a') !split && choose({ kind: 'all' }, 'replace')
    else if (ctrl && k === 'z') press($('#cl-undo'))
    else if (ctrl && k === 'y') press($('#cl-redo'))
    else if (ctrl && k === 'd') press($('#cl-whole'))
    else if (ctrl) done = false
    else if (TOOL_KEYS[k]) press(toolButton(TOOL_KEYS[k]))
    else if (k === 'k') press($('#cl-plane'))
    else if (k === 'enter' && tool === 'polygon' && drawing.corners.length) finishPolygon()
    else if (k === 'enter' && tool === 'axes' && axesPicks.flat && axesPicks.line === undefined && !axesPicks.from) {
      axesPicks.line = null
      notify(t('The line is picked: now click the point to be the origin.'))
    }
    else if (k === 'escape') {
      // One thing at a time: a shape half drawn, places half picked, then the selection.
      if ($('#cl-shows').open) $('#cl-shows').open = false
      else if (split) toggleSplit()
      else if (halfDrawn()) dropDrawing()
      else if (tool === 'measure' && unpickMeasure()) done = true
      else if (planePicks.length || basePicks.length || bridgePicks.length || axesPicks.flat) dropPicks()
      else clearSelection()
    } else if ((k === 'delete' || k === 'backspace') && sel) press($('#cl-delete'))
    else done = false
    if (done) e.preventDefault()
  })
}

/** Revo Scan's keys for its tools, and this app's own N, I, D and A. */
const TOOL_KEYS = { v: 'orbit', m: 'rect', l: 'polygon', u: 'lasso', b: 'piece', c: 'line', s: 'msmooth', n: 'brush', i: 'item', d: 'measure', a: 'alike' }

/** A tool taken up by its button: pressed again, one that picks places starts again; a plane is there to set by three clicks. */
function takeUp(name) {
  if (name === 'plane3') {
    if (tool === 'plane3') return setTool('orbit')
    dropPlaneMarks()
  }
  setTool(name)
}

/** Each showing begun, counted: what comes for one before it is dropped (its points or mesh on their way when another part was picked). */
let showing = 0
/** Asked before a wait: a question for after it, whether the cleanup shown is no longer the one it was for. */
function leaving() {
  const id = job?.id
  return () => !job || job.id !== id
}
/** The buttons held while what they asked for is worked out: for the part it was asked of alone. */
const HELD = ['#cl-align-auto', '#cl-align-pairs', '#cl-align-dots', '#cl-tidy', '#cl-ai-pieces', '#cl-ai-look', '#cl-ai-ask', '#cl-ai-assist']
/** Another part picked: nothing of the one before is taken for it, neither its selection, worked out or not, nor what was found on it or offered for it. */
function letGo() {
  for (const b of HELD) $(b).disabled = false
  $('#cl-ai-note').hidden = true
  if (proposal) {
    proposal = null
    showProposal()
  }
  letFindingsGo()
  previews++
  askPoints.drop()
  sel = null
  sampleBox = null
  waitOver()
  pieces = null
  dots = null
  addedDots = []
  clearMarkers('dots')
  $('#cl-found').innerHTML = ''
  $('#cl-found-note').hidden = true
  $('#cl-dot-acts').hidden = true
  $('#cl-align-note').hidden = true
  compareAfter()
  dropMeasures()
  fitForget()
}
/** The workspace shown for a cleanup job (and the part's own view hidden), or put away for any other. */
export async function showClean(j) {
  const box = $('#d-clean')
  const isClean = j?.purpose === 'clean'
  box.hidden = !isClean
  // The page laid out for it (style.css): the view the window's height.
  document.body.classList.toggle('cleaning', isClean && !['queued', 'running'].includes(j.status))
  if (!isClean) {
    if (job && ready) letGo()
    job = null
    showing++
    // Points still on their way are not drawn.
    loading++
    return
  }
  const another = job?.id !== j.id
  const fresh = another || job?.finished !== j.finished
  if (another && ready) letGo()
  job = j
  const busy = ['queued', 'running'].includes(j.status)
  // While its run is under way, the run's own list of stages (above) says how far it is.
  $('#cl-busy').hidden = true
  $('#cl-main').hidden = busy
  if (busy || !fresh) return
  const mine = ++showing
  const gone = () => mine !== showing || job?.id !== j.id
  loading++
  init()
  // Another cleanup starts with Turn; a tool taken up while its points are on their way stays in hand (below).
  if (another && tool !== 'orbit') setTool('orbit')
  try {
    const hadMesh = !another && Boolean(view?.mesh?.current)
    const got = await api(`/api/jobs/${j.id}/clean`)
    if (gone()) return
    view = got
    if (!view.ready) {
      $('#cl-busy').hidden = false
      $('#cl-main').hidden = true
      $('#cl-busy').textContent = t('Its scans are not read yet: build it to read them.')
      return
    }
    sel = null
    previews++
    light(null)
    proposal = null
    gaps = null
    if (plane && another) togglePlane()
    marks3.list = null
    // Its mesh made again by a step of the strip's: the tool that made it stays in hand, as it does with the points.
    // At the first showing so does one taken up before the points came, but one that sets a plane not there yet.
    const stays = fitted === j.id ? SELECTS.includes(tool) || ON_MESH.includes(tool) : tool !== 'mark3' && tool !== 'plane3'
    if (tool !== 'orbit' && !stays) setTool('orbit')
    if (another) newWork()
    if (another || Boolean(view.mesh?.current) !== hadMesh) followWork({ scans: view.scans.length, steps: view.steps.length, mesh: Boolean(view.mesh?.current) })
    $('#cl-ai-out').innerHTML = ''
    dropBefore()
    $('#cl-tidy-note').hidden = true
    $('#cl-preset-note').hidden = true
    showPresets(presetOfJob())
    showPlayed()
    showAi()
    stopMove()
    showProposal()
    clearPairs()
    showSteps()
    showMeshPanel()
    await loadPoints(null)
    if (gone()) return
    if (fitted !== j.id) fit(main, view.current.bounds)
    fitted = j.id
    await loadMesh()
    if (gone()) return
    if (ON_MESH.includes(tool) && !meshObj) setTool('orbit')
    showFindings()
  } catch (err) {
    if (!gone()) fail(err)
  }
}
