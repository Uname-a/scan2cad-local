// SPDX-License-Identifier: AGPL-3.0-only
// The results page's 3D view: the model (the exported STL) as a solid you can
// turn round, with the scan's points over it — so whether the whole part was
// modelled, not one side of it, is plain from every side. Where the job has
// deviation readings, the part and the points take the deviation's colours:
// green within tolerance, yellow to red where the scan stands outside the
// part, cyan to blue where it lies inside, grey where no scan was read.
//
// A finished part opens on the faces of its STEP file (facemesh.js), as a CAD
// program shows them: each face in a colour of its own, the edges drawn. The
// deviation's colours are the other look of the same part (setLook).

import * as THREE from 'three'
import { OrbitControls } from './vendor/three/OrbitControls.js'
import { STLLoader } from './vendor/three/STLLoader.js'
import { driveByMouse } from './navmouse.js'
import { PALETTE, faceColours, outline, parseFaces } from './facemesh.js'
import { createMarkLayer } from './marklayer.js'
import { STEP, alongLine, handlesOf, moveSide, nearestOnScreen } from './boxdrag.js'
import { colourOf, defaultRange, readingGrid, refine, shares, surfaceArea } from './deviation.js'
import { cubeFor, standardViews } from './viewcube.js'
import { createCutLayer } from './cutlayer.js'
import { cutOnFace, cutsKept, reachOf, tidyCut } from './cutmath.js'
import { dragStep } from './lengthfield.js'
import { canBeFlat, movedBy, sizeLabels } from './flatview.js'
import { scaleBar, sidesOf } from './scalebar.js'
import { label } from './viewlabel.js'

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

// How the view is moved, as the CAD programs people know (navstyles.js).
export { MOUSE_STYLES, VIEWS, VIEW_KEYS, VIEW_KEYS_SOLIDWORKS } from './navstyles.js'

/** The cuts through the parts looked at, each kept with its part while the app runs: past a view made anew. */
const cuts = cutsKept(globalThis.sessionStorage, 'cuts')

/** The view in el; cubeHost: the element over it that holds its cube (viewcube.js), if it has one. */
export function createViewer(el, { cubeHost = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const FOV = 35
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100000)
  camera.up.set(0, 0, 1) // Banana Scan's Z is up
  const controls = new OrbitControls(canBeFlat(camera), renderer.domElement)
  movedBy(camera, controls)
  controls.enableDamping = true
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  scene.add(sun)
  const group = new THREE.Group()
  scene.add(group)
  // The axes the part is measured in: X red, Y green, Z blue, from the origin.
  const axes = new THREE.AxesHelper(1)
  axes.material.depthTest = false
  axes.renderOrder = 2
  scene.add(axes)
  let model = null
  // A broken part's replacement piece, drawn in orange over the whole part.
  let piece = null
  let points = null
  // A scan not yet run, as its file has it (showLook): a mesh drawn solid, in the scan's colour.
  let unrun = null
  let marker = null
  let shown = null
  let loads = 0
  let frame = 0
  // The deviation, when the job has it: d per model vertex and per point,
  // the grid the part's readings are looked up in, and the colours' settings.
  let dev = null
  // The faces of the part's STEP file: { mesh, lines, faces, faceOf, colours }, shown in the model's place while the look is 'faces'.
  let solid = null
  let look = 'faces'
  const facesShown = () => look === 'faces' && Boolean(solid)
  // The features lit (setLit): their ids. Their faces are blue, and the line round them is seen through the part.
  let lit = new Set()
  // Faces picked by a click (setFacePicking): the ones picked, and the one under the pointer.
  let facePicking = false
  let faceHold = false
  let onFace = () => {}
  const picked = new Set()
  let hovered = -1
  // The part as kept, put by while a tried one is shown in its place (showTried, live.js): { model, points, dev, solid }.
  let kept = null
  const plain = { model: null, points: null }
  const coloured = { model: null, points: null }
  // The scan's points painted by the face each lies on (setRegionColours), over the deviation's colours while on.
  let regionsOn = false
  let onPick = () => {}
  let onFaces = () => {}
  // The person's hints on the scan (hints.js), drawn in the part's axes: a dot
  // for a feature, a red ball for an area to ignore, a plane for a symmetry.
  const hintGroup = new THREE.Group()
  group.add(hintGroup)
  let hintsKey = ''
  // What the model inferred: the part's surface with no scan near it shaded
  // amber, and the regions the model named, numbered where it said they are.
  const INFERRED = [0.93, 0.6, 0.12]
  const inferGroup = new THREE.Group()
  group.add(inferGroup)
  // Places marked with a number and a colour (setFlags): the angles off, what the model assumed.
  const flagGroup = new THREE.Group()
  group.add(flagGroup)
  let inferredOn = false
  let inferredKey = ''
  // Measurements (measure.js): their points, lines and values, drawn over the part.
  const measureGroup = new THREE.Group()
  group.add(measureGroup)
  const MEASURE = '#d6336c'
  // The box Prepare the scan keeps: drawn while it is set. With its dots on (setClipHandles: Prepare open), one at the
  // middle of each side to drag that side by (boxdrag.js); onClipBox hears of the box as it is dragged.
  const CLIP = '#2b8a3e'
  let clipBox = null
  let clipNow = null
  let clipHandles = false
  let clipDots = []
  // The dot under the pointer, or dragged: 'axis/side'.
  let clipHot = null
  let clipDrag = null
  let onClipBox = () => {}
  // The brush and the lasso (marklayer.js): made on first use; over the scan and the part while shown.
  let markLayer = null
  let marking = false
  // The cutaway (setCutaway): the part, its faces and the scan left out on one side of a plane, the cut face filled
  // (cutlayer.js). What marks a place (hints, measurements, labels, the axes) stays whole.
  renderer.localClippingEnabled = true
  let onCutaway = () => {}
  // The part whose cut is kept (cuts), and a face asked for to set the plane on (askCutFace).
  let cutOf = null
  let cutAsked = null
  const cutLayer = createCutLayer({
    el,
    canvas: renderer.domElement,
    camera,
    group,
    accent: () => css('--accent', '#1f6feb'),
    draw: () => draw(),
    onHold: () => views.stop(),
    onMove: (next) => {
      setCut(next)
      draw()
      onCutaway(next)
    },
    shown: () => {
      const part = [solid?.mesh, model].some((o) => o?.visible) ? (solid?.mesh ?? model).geometry : null
      // The scan's line is on the cut whether or not its points are shown: it is what the cut is held against.
      return { part, surface: unrun?.visible ? unrun.geometry : null, scan: points && !marking && (part || points.visible) ? points.geometry.getAttribute('position').array : null, box: extent }
    },
  })

  // The standard views, and the cube that shows them.
  const views = standardViews({ camera, controls, fit: () => fit(), draw: () => draw() })
  const cube = cubeHost ? cubeFor(cubeHost, { camera, controls, fit: () => fit(), draw: () => draw(), views }) : null
  const bar = scaleBar(el)

  const draw = () => {
    markLayer?.beforeDraw()
    sizeClipDots()
    sizeLabels(camera, [hintGroup, inferGroup, flagGroup, measureGroup])
    clipToCut()
    sun.position.copy(camera.position)
    renderer.render(scene, camera)
    cube?.sync()
    bar.sync(camera, controls.target, Boolean(model || points || unrun))
  }
  const loop = () => {
    frame = requestAnimationFrame(loop)
    if (controls.update()) draw()
  }
  controls.addEventListener('change', draw)
  const resize = () => {
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Taller than wide, the angle is held across it instead: what was seen from side to side still is, as the panel beside
    // the view is widened or the window made narrow.
    camera.fov = w >= h ? FOV : THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * h) / w))
    camera.updateProjectionMatrix()
    draw()
  }
  const sizer = new ResizeObserver(resize)
  sizer.observe(el)
  loop()

  /** Look at the part from a standard side (navstyles.js VIEWS), the whole of it in view. */
  function view(name) {
    if (!extent().isEmpty()) views.view(name)
  }

  // The mouse moves the view as a CAD program does (navmouse.js, navstyles.js).
  const mouse = driveByMouse(controls, renderer.domElement, el, { fit: () => fit() })
  /** The mouse as the named CAD program's (navstyles.js MOUSE_STYLES). */
  const setMouseStyle = (name) => mouse.setStyle(name)

  /** The keys' moves (navstyles.js keyAction): turn by degrees, pan by pixels, zoom a step, roll by degrees. */
  function nudge({ turn, pan, zoom, roll }) {
    views.stop()
    if (roll) {
      // The camera's up turned about the line of sight: turned clockwise, the
      // part rolls counter-clockwise on the screen. OrbitControls keeps it,
      // turning on round Z; a standard view or a fit puts Z up again.
      const sight = controls.target.clone().sub(camera.position).normalize()
      camera.up.applyAxisAngle(sight, THREE.MathUtils.degToRad(roll)).normalize()
      camera.lookAt(controls.target)
    }
    if (turn) {
      // As a drag that way: the part follows it.
      controls._rotateLeft(THREE.MathUtils.degToRad(turn[0]))
      controls._rotateUp(THREE.MathUtils.degToRad(turn[1]))
    }
    if (pan) controls._pan(pan[0], pan[1])
    if (zoom) {
      const was = controls.zoomToCursor
      controls.zoomToCursor = false
      if (zoom === 'in') controls._dollyIn(0.8)
      else controls._dollyOut(0.8)
      controls.update()
      controls.zoomToCursor = was
    }
    controls.update()
    draw()
  }

  function fit() {
    views.stop()
    // The part and the scan as turned on screen; the hints round them left out.
    group.updateMatrixWorld(true)
    camera.up.set(0, 0, 1) // a roll (nudge) undone
    const box = extent().applyMatrix4(group.matrixWorld)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const centre = box.getCenter(new THREE.Vector3())
    const r = size.length() / 2
    axes.scale.setScalar(Math.max(size.x, size.y, size.z) * 0.6)
    const dist = r / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) * 1.05
    // From front, right and above, as Banana Scan's iso view.
    const dir = new THREE.Vector3(1, -1.4, 0.9).normalize()
    camera.position.copy(centre).addScaledVector(dir, dist)
    camera.near = dist / 100
    camera.far = dist * 100
    camera.updateProjectionMatrix()
    controls.target.copy(centre)
    controls.update()
    draw()
  }

  /** The size of what is shown: the model and the scan, not the hints. */
  function extent() {
    const box = new THREE.Box3()
    for (const o of [model, points, unrun]) {
      if (!o) continue
      o.geometry.computeBoundingBox()
      box.union(o.geometry.boundingBox)
    }
    const marked = markLayer?.bounds()
    if (marked) box.union(marked)
    return box
  }

  /** The cut laid on whatever is shown now, before each drawing: a part tried live, or another look, brings materials of its own. */
  function clipToCut() {
    const planes = cutLayer.lay()
    const shapes = [model, points, unrun, piece]
    for (const s of [solid, kept?.solid]) if (s) shapes.push(s.mesh, s.lines, s.round)
    for (const m of [plain.model, plain.points, coloured.model, coloured.points, ...shapes.map((o) => o?.material)]) if (m) m.clippingPlanes = planes
  }

  /** Cut there ({ axis, at, flip } or on a face, cutmath.js), or whole again (null); kept with the part. */
  function setCut(next) {
    cutLayer.set(tidyCut(next))
    if (cutOf) cuts.keep(cutOf, cutLayer.cut())
  }

  /** Another part is shown: its own cut as it was left, held to the part as it is now. */
  function cutAgain(key) {
    cutOf = key
    const was = cuts.of(key)
    const box = extent()
    if (!was || box.isEmpty()) return
    const { min, max } = reachOf(was, { min: box.min.toArray(), max: box.max.toArray() })
    setCut({ ...was, at: Math.min(max, Math.max(min, was.at)) })
    draw()
    onCutaway(cutLayer.cut())
  }

  function endCutAsk(got) {
    const asked = cutAsked
    cutAsked = null
    el.classList.remove('cut-face')
    asked?.(got)
  }

  function clearClip() {
    clipDots = []
    if (!clipBox) return
    group.remove(clipBox)
    clipBox.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    clipBox = null
  }

  /** The box as it is now (clipNow), and its dots while they are on and nothing is being brushed. */
  function drawClip() {
    clearClip()
    if (!clipNow) return
    const b = new THREE.Box3(new THREE.Vector3(...clipNow.min), new THREE.Vector3(...clipNow.max))
    const size = b.getSize(new THREE.Vector3())
    const fill = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ color: CLIP, transparent: true, opacity: 0.08, depthWrite: false }))
    fill.position.copy(b.getCenter(new THREE.Vector3()))
    clipBox = new THREE.Group()
    clipBox.add(fill, new THREE.Box3Helper(b, new THREE.Color(CLIP)))
    if (clipHandles && !marking) {
      for (const h of handlesOf(clipNow)) {
        // Over everything, the scan too: a side behind the part is still taken hold of. A white rim, to show on any colour.
        const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: CLIP, depthTest: false, transparent: true }))
        const rim = new THREE.Mesh(new THREE.SphereGeometry(1.3, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }))
        rim.renderOrder = 7
        dot.renderOrder = 8
        dot.add(rim)
        dot.position.set(...h.at)
        dot.userData = { axis: h.axis, side: h.side, key: `${h.axis}/${h.side}` }
        clipBox.add(dot)
        clipDots.push(dot)
      }
    }
    group.add(clipBox)
  }

  /** The dots the same size on the screen however near: 7 pixels across the half, the one held or under the pointer larger and brighter. */
  const dotAt = new THREE.Vector3()
  function sizeClipDots() {
    if (!clipDots.length) return
    group.updateMatrixWorld(true)
    for (const d of clipDots) {
      const hot = clipHot === d.userData.key
      d.scale.setScalar(camera.mmPerPixel(d.getWorldPosition(dotAt), el.clientHeight) * (hot ? 9 : 6.5))
      d.material.color.set(hot ? '#51cf66' : CLIP)
    }
  }

  function clearMeasures() {
    for (const o of [...measureGroup.children]) {
      measureGroup.remove(o)
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
    }
  }

  /** A value that faces the camera, the same size on screen, over everything. */
  function textLabel(text) {
    const c = document.createElement('canvas')
    const g = c.getContext('2d')
    const font = 'bold 30px system-ui, sans-serif'
    g.font = font
    const w = Math.ceil(g.measureText(text).width) + 24
    c.width = w
    c.height = 46
    g.font = font
    g.fillStyle = 'rgba(255,255,255,0.92)'
    g.strokeStyle = MEASURE
    g.lineWidth = 3
    g.beginPath()
    g.roundRect(2, 2, w - 4, 42, 10)
    g.fill()
    g.stroke()
    g.fillStyle = '#1b1f24'
    g.textBaseline = 'middle'
    g.fillText(text, 12, 24)
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }))
    sp.scale.set((0.045 * w) / 46, 0.045, 1)
    sp.center.set(0, -0.3)
    sp.renderOrder = 6
    return sp
  }

  function lineThrough(points, loop = false) {
    const g = new THREE.BufferGeometry().setFromPoints(points.map((q) => new THREE.Vector3(...q)))
    const m = new THREE.LineBasicMaterial({ color: MEASURE, depthTest: false, transparent: true })
    const l = loop ? new THREE.LineLoop(g, m) : new THREE.Line(g, m)
    l.renderOrder = 5
    return l
  }

  function clearInferred() {
    for (const o of [...inferGroup.children]) {
      inferGroup.remove(o)
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
    }
    inferredKey = ''
  }

  function clearFlags() {
    for (const o of [...flagGroup.children]) {
      flagGroup.remove(o)
      o.material.map.dispose()
      o.material.dispose()
    }
  }

  function clearHints() {
    for (const o of [...hintGroup.children]) {
      hintGroup.remove(o)
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
    }
    hintsKey = ''
  }

  function clear() {
    // Let go of here, and kept with its part; the page's controls hear of it.
    cutOf = null
    endCutAsk(null)
    if (cutLayer.cut()) {
      cutLayer.set(null)
      onCutaway(null)
    }
    clearHints()
    clearInferred()
    clearFlags()
    clearMeasures()
    clipNow = null
    clipDrag = null
    clearClip()
    markLayer?.drop()
    for (const o of new Set([model, points, unrun, marker, piece, kept?.model, kept?.points])) {
      if (!o) continue
      group.remove(o)
      o.geometry.dispose()
    }
    piece?.material.dispose()
    piece = null
    dropSolid(solid)
    if (kept?.solid !== solid) dropSolid(kept?.solid)
    unrun?.material.dispose()
    unrun = null
    for (const m of [plain.model, plain.points, coloured.model, coloured.points, marker?.material]) m?.dispose()
    model = points = marker = dev = kept = solid = null
    picked.clear()
    hovered = -1
    plain.model = plain.points = coloured.model = coloured.points = null
    regionsOn = false
  }

  /** The faces of a STEP (the service's bytes) made to draw, or null where they cannot be read. */
  function makeSolid(buffer) {
    let read
    try {
      read = parseFaces(buffer)
    } catch {
      return null
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(read.positions, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(read.normals, 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(read.positions.length), 3))
    g.setIndex(new THREE.BufferAttribute(read.indices, 1))
    // Pushed a hair back, so the edges on it are drawn whole.
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
    const e = new THREE.BufferGeometry()
    e.setAttribute('position', new THREE.BufferAttribute(read.edges, 3))
    const lines = new THREE.LineSegments(e, new THREE.LineBasicMaterial({ color: '#1b1f24' }))
    const palette = PALETTE.map((c) => new THREE.Color(c))
    const round = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: PICKED, depthTest: false, transparent: true }))
    round.renderOrder = 2
    const made = { mesh, lines, round, read, faces: read.faces, faceOf: read.faceOf, colours: faceColours(read.faces).map((c) => palette[c]) }
    for (let i = 0; i < read.faces.length; i++) paintFace(made, i)
    lineLit(made)
    group.add(mesh, lines, round)
    return made
  }
  const isLit = (f) => f.by !== undefined && lit.has(f.by)
  /** The line round the lit features' faces. */
  function lineLit(s) {
    const which = s.faces.flatMap((f, i) => (isLit(f) ? [i] : []))
    s.round.geometry.dispose()
    s.round.geometry = new THREE.BufferGeometry()
    s.round.geometry.setAttribute('position', new THREE.BufferAttribute(which.length ? outline(s.read, which) : new Float32Array(0), 3))
  }
  function dropSolid(s) {
    if (!s) return
    for (const o of [s.mesh, s.lines, s.round]) {
      group.remove(o)
      o.geometry.dispose()
      o.material.dispose()
    }
  }
  const PICKED = new THREE.Color('#1f6feb')
  const WHITE = new THREE.Color('#ffffff')
  /** One face in its colour: the picked ones and a lit feature's blue, the one under the pointer lighter. */
  function paintFace(s, i) {
    const f = s?.faces[i]
    if (!f) return
    const c = (picked.has(i) || isLit(f) ? PICKED : s.colours[i]).clone()
    if (i === hovered) c.lerp(WHITE, 0.35)
    const col = s.mesh.geometry.getAttribute('color')
    const at = s.mesh.geometry.index.array
    for (let k = 3 * f.tris[0]; k < 3 * (f.tris[0] + f.tris[1]); k++) col.setXYZ(at[k], c.r, c.g, c.b)
    col.needsUpdate = true
  }
  /** Nothing picked, and nothing under the pointer: before other faces are shown, or by choice. */
  function forgetPicked() {
    const was = [...picked, hovered]
    picked.clear()
    hovered = -1
    for (const i of was) paintFace(solid, i)
  }

  /** A STEP's faces as one skin of triangles, as an STL has them; null where they cannot be read. */
  function soupOf(buffer) {
    try {
      const { positions, normals, indices } = parseFaces(buffer)
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
      g.setIndex(new THREE.BufferAttribute(indices, 1))
      return g.toNonIndexed()
    } catch {
      return null
    }
  }
  /**
   * The part's surface split fine enough to carry its readings' colours, each
   * corner coloured by the readings round it: { geometry, partD, grid, radius,
   * modelD }. readings: x, y, z, d each; without them (a part tried and not
   * measured yet), as fine as `like`'s and every corner unread.
   */
  function readPart(soup, readings, like = null) {
    const pos = soup.getAttribute('position').array
    const area = surfaceArea(pos)
    const spacing = readings ? Math.sqrt(area / Math.max(1, readings.length / 4)) : (like?.radius ?? 0) / 1.6
    const h = Math.max(2 * spacing, Math.sqrt((2.5 * area) / 350000))
    const fine = refine(pos, soup.getAttribute('normal').array, h)
    soup.dispose()
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(fine.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(fine.normals, 3))
    const n = fine.positions.length / 3
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    if (!readings) return { geometry, partD: null, grid: null, radius: 1.6 * spacing, modelD: new Float32Array(n).fill(NaN) }
    const radius = 1.6 * spacing
    const partD = new Float32Array(readings.length / 4)
    for (let i = 0; i < partD.length; i++) partD[i] = readings[4 * i + 3]
    const grid = readingGrid(readings, radius)
    const modelD = new Float32Array(n)
    for (let i = 0; i < n; i++) modelD[i] = grid.at(fine.positions[3 * i], fine.positions[3 * i + 1], fine.positions[3 * i + 2], radius)
    return { geometry, partD, grid, radius, modelD }
  }

  /** The scan's points with a reading each (x, y, z, d): { geometry, scanD }. */
  function readScan(cloud) {
    const n = cloud.length / 4
    const xyz = new Float32Array(n * 3)
    const scanD = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      xyz.set(cloud.subarray(4 * i, 4 * i + 3), 3 * i)
      scanD[i] = cloud[4 * i + 3]
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    return { geometry, scanD }
  }

  /** A tried part's own objects taken away, the kept ones left as they are. */
  function dropTried() {
    if (!kept) return
    if (solid !== kept.solid) dropSolid(solid)
    for (const [o, was] of [[model, kept.model], [points, kept.points]]) {
      if (!o || o === was) continue
      group.remove(o)
      o.geometry.dispose()
    }
  }

  /**
   * Colour every vertex and point by its reading. With the inferred shading
   * on, the part's surface with no scan near it is amber — over the
   * deviation's colours, or over the part's own colour when they are off.
   */
  function paint() {
    if (!dev) return
    const { T, R } = dev
    const base = new THREE.Color(css('--accent', '#1f6feb'))
    for (const [obj, values, isModel] of [[model, dev.modelD, true], [points, dev.scanD, false]]) {
      if (!obj || !values || (!isModel && regionsOn)) continue
      const col = obj.geometry.getAttribute('color')
      for (let i = 0; i < values.length; i++) {
        const v = values[i]
        const c = isModel && inferredOn && Number.isNaN(v) && !dev.measuring ? INFERRED : dev.on ? colourOf(v, T, R) : [base.r, base.g, base.b]
        col.setXYZ(i, c[0], c[1], c[2])
      }
      col.needsUpdate = true
    }
    applyMaterials()
  }

  function applyMaterials() {
    const on = Boolean(dev?.on)
    if (model) model.material = (on || inferredOn) && dev?.modelD ? coloured.model : plain.model
    if (points) points.material = regionsOn || (on && dev?.scanD) ? coloured.points : plain.points
    draw()
  }

  /** What a ray through the pointer meets first. */
  function under(e, targets) {
    const r = renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.params.Points.threshold = extent().getSize(new THREE.Vector3()).length() / 300
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    const hits = ray.intersectObjects(targets, false)
    if (!cutLayer.cut()) return hits[0]
    // Through what is cut away, to what is seen behind it: a point of the scan by where it is itself, not where the ray
    // passed it. The cut face stands before what lies behind it: { cap: true, point } where it is met first.
    const at = new THREE.Vector3()
    const hit = hits.find((h) => cutLayer.seen(h.object.isPoints ? at.fromBufferAttribute(h.object.geometry.getAttribute('position'), h.index).applyMatrix4(group.matrixWorld) : h.point))
    const face = cutLayer.faceAt(ray.ray)
    return face && (!hit || face.distance < hit.distance) ? { cap: true, ...face } : hit
  }
  const pickingNow = () => ((facePicking && !faceHold) || cutAsked) && facesShown() && solid.mesh.visible
  // The face under the pointer lit, once a frame, while faces are picked and no button is held.
  let moved = null
  function hover(i) {
    if (i === hovered) return
    const was = hovered
    hovered = i
    paintFace(solid, was)
    paintFace(solid, i)
    draw()
  }
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!pickingNow() || e.buttons) return
    if (!moved)
      requestAnimationFrame(() => {
        const at = moved
        moved = null
        if (!at || !pickingNow()) return
        const hit = under(at, [solid.mesh])
        hover(hit && !hit.cap ? solid.faceOf[hit.faceIndex] : -1)
      })
    moved = e
  })
  renderer.domElement.addEventListener('pointerleave', () => {
    moved = null
    hover(-1)
  })
  // The box's dots, dragged: taken before the view's own listeners (on the canvas, inside), so a side moved neither
  // turns the view nor picks a point. The side follows the pointer along its own axis, as far as the pointer has gone
  // along that axis as seen (boxdrag.js alongLine), from where it was taken hold of.
  const canvasAt = (e) => {
    const r = renderer.domElement.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width || 1, h: r.height || 1 }
  }
  function dotUnder(e) {
    if (!clipDots.length || e.target !== renderer.domElement) return null
    const p = canvasAt(e)
    group.updateMatrixWorld(true)
    const onScreen = clipDots.map((d) => {
      const q = d.getWorldPosition(new THREE.Vector3()).project(camera)
      return Math.abs(q.z) > 1 ? null : [((q.x + 1) / 2) * p.w, ((1 - q.y) / 2) * p.h]
    })
    // A finger is wider than a mouse's arrow.
    return clipDots[nearestOnScreen(onScreen, [p.x, p.y], e.pointerType === 'touch' ? 26 : 14)] ?? null
  }
  function sightAt(e) {
    const p = canvasAt(e)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((p.x / p.w) * 2 - 1, -(p.y / p.h) * 2 + 1), camera)
    return { origin: ray.ray.origin.toArray(), dir: ray.ray.direction.toArray() }
  }
  const setHot = (key) => {
    if (key === clipHot) return
    clipHot = key
    renderer.domElement.style.cursor = key ? (clipDrag ? 'grabbing' : 'grab') : ''
    draw()
  }
  const clipDown = (e) => {
    if (clipDrag || e.button !== 0 || !e.isPrimary) return
    const dot = dotUnder(e)
    if (!dot) return
    const { axis, side, key } = dot.userData
    // The side's axis as it lies on screen (the axes preview may have turned the part).
    const line = { point: dot.getWorldPosition(new THREE.Vector3()).toArray(), dir: new THREE.Vector3().setComponent(axis, 1).transformDirection(group.matrixWorld).toArray() }
    const from = alongLine(sightAt(e), line)
    // Seen end-on: no drag says how far. The press is the view's, to turn it by.
    if (from === null) return
    e.stopPropagation()
    e.preventDefault()
    views.stop()
    // How far a side may go: what is shown, and as much again round it.
    const all = extent().union(new THREE.Box3(new THREE.Vector3(...clipNow.min), new THREE.Vector3(...clipNow.max)))
    const reach = all.getSize(new THREE.Vector3()).length()
    clipDrag = { axis, side, line, from, was: clipNow, value: clipNow[side][axis], within: [all.min.getComponent(axis) - reach, all.max.getComponent(axis) + reach], pointer: e.pointerId }
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* a made-up event */
    }
    clipHot = null
    setHot(key)
  }
  const clipMove = (e) => {
    if (!clipDrag) {
      // Over a dot, no button held: shown as there to be taken hold of.
      if (!e.buttons) setHot(clipDots.length ? (dotUnder(e)?.userData.key ?? null) : null)
      return
    }
    if (e.pointerId !== clipDrag.pointer) return
    e.stopPropagation()
    const at = alongLine(sightAt(e), clipDrag.line)
    if (at === null || !clipNow) return
    const next = moveSide(clipNow, clipDrag.axis, clipDrag.side, clipDrag.value + at - clipDrag.from, { within: clipDrag.within, step: dragStep(STEP) })
    if (next === clipNow) return
    clipNow = next
    drawClip()
    draw()
    onClipBox(clipNow, { done: false })
  }
  const clipUp = (e) => {
    // The view let go of after a turn: the pointer may have come to rest on a dot, or left one.
    if (!clipDrag) return setHot(clipDots.length ? (dotUnder(e)?.userData.key ?? null) : null)
    if (e.pointerId !== clipDrag.pointer) return
    e.stopPropagation()
    const { was } = clipDrag
    clipDrag = null
    // Called off (the pointer taken by the system): the box as it was.
    if (e.type === 'pointercancel' && clipNow) {
      clipNow = was
      drawClip()
    }
    clipHot = null
    renderer.domElement.style.cursor = ''
    draw()
    if (clipNow) onClipBox(clipNow, { done: true })
  }
  el.addEventListener('pointerdown', clipDown, true)
  el.addEventListener('pointermove', clipMove, true)
  el.addEventListener('pointerup', clipUp, true)
  el.addEventListener('pointercancel', clipUp, true)
  el.addEventListener('pointerleave', () => clipDrag || setHot(null))

  // A click (not a drag) on the part or the scan's points: the point, in the
  // part's axes (the preview's turn taken off), and the deviation there.
  const down = new THREE.Vector2()
  renderer.domElement.addEventListener('pointerdown', (e) => down.set(e.clientX, e.clientY))
  renderer.domElement.addEventListener('pointerup', (e) => {
    // The left button picks; the others move the view.
    if (e.button !== 0) return
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
    // A face asked for to cut from: the plane is set on it. The cut face itself is none.
    if (cutAsked) {
      const hit = under(e, [model, solid?.mesh, unrun].filter((o) => o?.visible))
      if (!hit || hit.cap) return
      hover(-1)
      const n = hit.object.geometry.getAttribute('normal')
      const normal = [hit.face.a, hit.face.b, hit.face.c].reduce((s, i) => s.add(new THREE.Vector3().fromBufferAttribute(n, i)), new THREE.Vector3())
      const at = group.worldToLocal(hit.point.clone())
      const eye = group.worldToLocal(camera.position.clone())
      return endCutAsk(cutOnFace(at.toArray(), normal.toArray(), at.clone().sub(eye).toArray()))
    }
    // Faces being picked: the one clicked is taken, or let go; a click beside the part lets them all go.
    if (facePicking && faceHold) return
    if (pickingNow()) {
      const hit = under(e, [solid.mesh])
      // The cut face is no face of the part's, nor beside it: what is picked stays.
      if (hit?.cap) return
      if (hit) {
        const i = solid.faceOf[hit.faceIndex]
        if (!picked.delete(i)) picked.add(i)
        paintFace(solid, i)
      } else forgetPicked()
      draw()
      return onFace()
    }
    const got = placeAt(e)
    if (got) onPick(got)
  })
  /** What a click there meets, as onPick is told of it, a dot set on it; null where nothing is shown. */
  function placeAt(e) {
    const targets = [model, solid?.mesh, points, unrun].filter((o) => o?.visible)
    if (!targets.length) return null
    const hit = under(e, targets)
    if (!hit) return { point: null }
    // On the cut face: a place inside the part, with no reading and no face of the STEP's there.
    if (hit.cap) return { point: group.worldToLocal(hit.point.clone()).toArray(), on: 'cut' }
    // A scan point: the point itself, not where the ray passed it.
    const world = hit.object === points ? new THREE.Vector3().fromBufferAttribute(points.geometry.getAttribute('position'), hit.index).applyMatrix4(group.matrixWorld) : hit.point.clone()
    const p = group.worldToLocal(world)
    const d = dev?.grid ? dev.grid.at(p.x, p.y, p.z, dev.radius) : undefined
    if (!marker) {
      const size = extent().getSize(new THREE.Vector3()).length()
      marker = new THREE.Mesh(new THREE.SphereGeometry(size / 250, 16, 12), new THREE.MeshBasicMaterial())
      group.add(marker)
    }
    // The view's own ink, read at each click: the background can be set light or dark apart from the app's theme, and
    // the app's ink on it all but vanished (AUDIT-2026-11-30 U14).
    marker.material.color.set(getComputedStyle(el).getPropertyValue('--view-ink').trim() || css('--ink', '#1b1f24'))
    marker.position.copy(p)
    draw()
    const on = hit.object === points || hit.object === unrun ? 'scan' : 'model'
    // The STEP's face there, under the deviation's colours too.
    const face = on === 'model' && solid ? solid.faceOf[(hit.object === solid.mesh ? hit : under(e, [solid.mesh]))?.faceIndex] : undefined
    return { point: [p.x, p.y, p.z], d, on, face }
  }

  return {
    fit,
    view,
    placeAt,
    setMouseStyle,
    nudge,
    /** Flat (flatview.js), without perspective, or with it; the part stays as large as it is. */
    setFlat(on) {
      if (camera.flat === Boolean(on)) return
      camera.setFlat(on)
      draw()
    },
    /**
     * Show a job's model and scan; does nothing when that job's files are
     * already shown. deviation: the job's result.deviationMap, or null —
     * with it, the part and the points carry the deviation's colours.
     * faces: the job has a STEP, its faces asked for too;
     * without an STL (the person's own CAD part, a scan checked against it) they are the part.
     */
    async show(jobId, stlName, stamp, deviation = null, pieceName = null, toRun = null, faces = false) {
      const key = `${jobId}/${stlName}/${pieceName}/${stamp}/${toRun ? toRun.join(',') : ''}`
      if (shown === key) return null
      shown = key
      // This load, against any after it: the key alone let A → B → A fill the view twice, the first A's load (its key
      // the same as the last's) left over every part after it (AUDIT-2026-11-30 U7).
      const mine = ++loads
      clear()
      const get = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null), () => null)
      const [stl, partD, scanD, pieceStl, stepFaces] = await Promise.all([
        stlName ? get(`/api/jobs/${jobId}/out/${encodeURIComponent(stlName)}`) : null,
        deviation?.reference ? get(`/api/jobs/${jobId}/deviation/reference`) : null,
        deviation?.scan ? get(`/api/jobs/${jobId}/deviation/scan`) : null,
        pieceName ? get(`/api/jobs/${jobId}/out/${encodeURIComponent(pieceName)}`) : null,
        faces ? get(`/api/jobs/${jobId}/faces`) : null,
      ])
      // Without readings on the scan, its plain points.
      const pts = scanD ? null : await get(`/api/jobs/${jobId}/scan-points`)
      if (mine !== loads) return null // another job was picked meanwhile
      // A file that did not come is asked for again the next time the part is shown, not taken as shown (AUDIT-2026-11-30 U7).
      if ((stlName && !stl) || (pieceName && !pieceStl) || (deviation?.reference && !partD) || (!stl && !scanD && !pts)) shown = null
      plain.model = new THREE.MeshStandardMaterial({ color: css('--accent', '#1f6feb'), metalness: 0.1, roughness: 0.55, side: THREE.DoubleSide })
      plain.points = new THREE.PointsMaterial({ color: css('--scan', '#d4a017'), size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false })
      coloured.model = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.7, side: THREE.DoubleSide })
      coloured.points = new THREE.PointsMaterial({ vertexColors: true, size: 2, sizeAttenuation: false })
      if (partD || scanD) dev = { on: true, T: deviation.tolerance, R: 5 * deviation.tolerance, modelD: null, partD: null, scanD: null, grid: null, radius: 0 }
      // Files written in the scanner's coordinates come back to the run's axes, where the scan and readings are.
      const placed = (g) => (toRun ? g.applyMatrix4(new THREE.Matrix4().set(...toRun)) : g)
      const soup = stl ? placed(new STLLoader().parse(stl)) : stepFaces && soupOf(stepFaces)
      if (soup) {
        let geometry = soup
        if (partD) {
          const read = readPart(geometry, new Float32Array(partD))
          geometry = read.geometry
          Object.assign(dev, { partD: read.partD, grid: read.grid, radius: read.radius, modelD: read.modelD })
        } else {
          geometry.computeVertexNormals()
        }
        model = new THREE.Mesh(geometry, plain.model)
        group.add(model)
        // Without them (a STEP that could not be read), the part is shown by its STL.
        if (stepFaces) solid = makeSolid(stepFaces)
      }
      if (pieceStl) {
        const g = placed(new STLLoader().parse(pieceStl))
        g.computeVertexNormals()
        // Drawn a hair proud of the whole part where they share a face, so the orange shows.
        piece = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#f08a24', metalness: 0.05, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
        group.add(piece)
      }
      const cloud = scanD ? new Float32Array(scanD) : pts ? new Float32Array(pts) : null
      if (cloud) {
        let geometry
        if (scanD) {
          const read = readScan(cloud)
          geometry = read.geometry
          dev.scanD = read.scanD
        } else {
          geometry = new THREE.BufferGeometry()
          geometry.setAttribute('position', new THREE.BufferAttribute(cloud, 3))
        }
        points = new THREE.Points(geometry, plain.points)
        group.add(points)
      }
      if (dev) {
        dev.R = defaultRange(dev.scanD ?? dev.modelD ?? [], dev.T)
        paint()
      }
      this.setVisible(this.visible ?? { model: true, scan: true })
      fit()
      cutAgain(jobId)
      onFaces()
      return { model: Boolean(model), scan: Boolean(points), deviation: this.deviation(), faces: Boolean(solid) }
    },
    /**
     * A scan not yet run, as its file has it (app/look.js, server look.js): shape, float32 x y z in the file's units —
     * three corners a triangle (kind 'mesh') or a point each — drawn in millimetres, mmPer to a unit. Does nothing
     * when that look is already shown. Returns { scan: true }, or null.
     */
    showLook(jobId, stamp, { kind, shape, mmPer = 1 }) {
      const key = `look/${jobId}/${stamp}/${kind}/${mmPer}`
      if (shown === key) return null
      shown = key
      ++loads
      clear()
      const xyz = new Float32Array(shape.length)
      for (let i = 0; i < xyz.length; i++) xyz[i] = shape[i] * mmPer
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
      plain.points = new THREE.PointsMaterial({ color: css('--scan', '#d4a017'), size: 1.8, sizeAttenuation: false })
      if (kind === 'mesh') {
        // Each triangle its own three corners: lit by its own face, as a scan's facets are.
        geometry.computeVertexNormals()
        unrun = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: css('--scan', '#d4a017'), metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide }))
        group.add(unrun)
      } else {
        points = new THREE.Points(geometry, plain.points)
        group.add(points)
      }
      group.matrixAutoUpdate = false
      group.matrix.identity()
      group.matrixWorldNeedsUpdate = true
      this.setVisible(this.visible ?? { model: true, scan: true })
      fit()
      cutAgain(`look/${jobId}`)
      return { scan: true }
    },
    /**
     * The scan not yet run (showLook) in its parts' colours (app/severalparts.js): labels, a byte for each triangle or
     * point drawn; colours, by it. Returns whether it was.
     */
    paintParts(labels, colours) {
      const mesh = unrun ?? points
      if (!mesh || !shown?.startsWith('look/')) return false
      const each = unrun ? 3 : 1
      if (labels.length * each * 3 !== mesh.geometry.getAttribute('position').array.length) return false
      const rgb = colours.map((c) => new THREE.Color(c))
      const out = new Float32Array(9 * labels.length * (each / 3))
      for (let i = 0; i < labels.length; i++) for (let c = 0; c < each; c++) (rgb[labels[i]] ?? rgb[0]).toArray(out, 3 * (each * i + c))
      mesh.geometry.setAttribute('color', new THREE.BufferAttribute(out, 3))
      mesh.material.color.set('#ffffff')
      mesh.material.vertexColors = true
      mesh.material.needsUpdate = true
      return true
    },
    /** Whether what the view holds, or is loading, is this job's: not the part shown before it. */
    showsJob(jobId) {
      return shown !== null && (shown.startsWith(`${jobId}/`) || shown.startsWith(`look/${jobId}/`))
    },
    /**
     * A part tried (live.js) in the place of the kept one, the camera where it is: its STL in the run's axes; with
     * readings { reference, scan } (as the routes give them) in its colours, and before them grey — nothing it shows has
     * been measured yet. Only over a part that has its own deviation. faces: its STEP's, where they were read; without
     * them it is shown by its STL. Returns deviation(), or null.
     */
    showTried(stl, readings = null, faces = null) {
      if (!dev || !model) return null
      forgetPicked()
      kept ??= { model, points, dev, solid }
      const { on, T, R } = dev
      dropTried()
      if (kept.model) kept.model.visible = false
      if (kept.solid) kept.solid.mesh.visible = kept.solid.lines.visible = kept.solid.round.visible = false
      solid = faces ? makeSolid(faces) : null
      dev = { ...kept.dev, on, T, R, measuring: !readings }
      const read = readPart(new STLLoader().parse(stl), readings?.reference ? new Float32Array(readings.reference) : null, kept.dev)
      Object.assign(dev, { partD: read.partD, grid: read.grid, radius: read.radius, modelD: read.modelD })
      model = new THREE.Mesh(read.geometry, coloured.model)
      group.add(model)
      points = kept.points
      if (readings?.scan && kept.points && kept.dev.scanD) {
        const s = readScan(new Float32Array(readings.scan))
        dev.scanD = s.scanD
        kept.points.visible = false
        points = new THREE.Points(s.geometry, coloured.points)
        group.add(points)
      } else if (kept.dev.scanD) dev.scanD = new Float32Array(kept.dev.scanD.length).fill(NaN)
      paint()
      this.setVisible(this.visible ?? { model: true, scan: true })
      onFaces()
      return this.deviation()
    },
    /** The kept part back in the tried one's place; true where one was shown. */
    showKept() {
      if (!kept) return false
      const { on, T, R } = dev
      forgetPicked()
      dropTried()
      ;({ model, points, dev, solid } = kept)
      kept = null
      Object.assign(dev, { on, T, R })
      paint()
      this.setVisible(this.visible ?? { model: true, scan: true })
      onFaces()
      return true
    },
    /** 'faces' while the part is shown by the faces of its STEP, else 'deviation' (or its plain colour). */
    look: () => (facesShown() ? 'faces' : 'deviation'),
    /** Whether the kept part's STEP faces are there to show, and the faces shown now: [{ kind, at, way, area, meets, … }]. */
    hasFaces: () => Boolean(kept ? kept.solid : solid),
    /** What there is to show: the part, the scan's points. */
    has: () => ({ model: Boolean(model), scan: Boolean(points) }),
    faces: () => solid?.faces ?? [],
    /** Whether every one of them was asked which feature made it: of a part made by an older version only some were. */
    allMade: () => solid?.read.all === true,
    /** Show the part by its STEP's faces, or by the deviation's colours. */
    setLook(next) {
      look = next
      if (!facesShown()) forgetPicked()
      this.setVisible(this.visible ?? { model: true, scan: true })
    },
    /** Light these features (their ids; none to put them out): kept lit when the part is shown again, or tried live. */
    setLit(ids) {
      lit = new Set(ids)
      for (const s of new Set([solid, kept?.solid])) {
        if (!s) continue
        for (let i = 0; i < s.faces.length; i++) paintFace(s, i)
        lineLit(s)
      }
      draw()
    },
    /** Clicks take the part's faces (fn called after each) instead of reading a point; null to stop. */
    setFacePicking(fn) {
      facePicking = Boolean(fn)
      onFace = fn ?? (() => {})
      if (marker) marker.visible = !facePicking
      forgetPicked()
      draw()
    },
    /** No clicks taken for the moment: an edit of the faces picked is being tried. */
    holdFaces(on) {
      faceHold = on
    },
    /** The faces picked, by their number in faces(). */
    pickedFaces: () => [...picked],
    setPickedFaces(list) {
      forgetPicked()
      for (const i of list) if (solid?.faces[i]) picked.add(i)
      for (const i of picked) paintFace(solid, i)
      draw()
    },
    /** The deviation's settings and shares, or null when the job has none. */
    deviation() {
      if (!dev) return null
      return {
        on: dev.on,
        T: dev.T,
        R: dev.R,
        // From the readings themselves, not the coloured corners.
        part: dev.partD ? shares(dev.partD, dev.T) : null,
        scan: dev.scanD ? shares(dev.scanD, dev.T) : null,
      }
    },
    /** The scan's points as loaded, x y z after one another (the part's axes, mm), or null. */
    scanPositions() {
      return points ? points.geometry.getAttribute('position').array : null
    },
    /** The scan's points painted point by point (r g b, 0–1, after one another), or null for their own colours again. */
    setRegionColours(rgb) {
      if (!points) return
      if (rgb) {
        let col = points.geometry.getAttribute('color')
        if (!col || col.array.length !== rgb.length) {
          col = new THREE.BufferAttribute(new Float32Array(rgb.length), 3)
          points.geometry.setAttribute('color', col)
        }
        col.array.set(rgb)
        col.needsUpdate = true
        regionsOn = true
      } else regionsOn = false
      if (dev) paint()
      else applyMaterials()
    },
    /** Change the colours: on or off, tolerance T and range R (± mm). */
    setDeviation({ on, T, R }) {
      if (!dev) return null
      if (on !== undefined) dev.on = on
      if (T > 0) dev.T = T
      if (R > 0) dev.R = R
      if (dev.R <= dev.T) dev.R = dev.T * 2
      paint()
      return this.deviation()
    },
    /**
     * Draw the hints: [{ kind, point, radius?, normal? }] in the part's axes,
     * numbered in order. Drawn again only when they change.
     */
    setHints(list) {
      const key = JSON.stringify(list ?? [])
      if (key === hintsKey) return
      clearHints()
      const box = extent()
      // Nothing in the view yet to size them by: drawn when asked again, not taken as drawn.
      if (box.isEmpty()) return
      hintsKey = key
      const size = box.getSize(new THREE.Vector3())
      const colours = { feature: css('--accent', '#1f6feb'), ignore: '#d13b3b', symmetric: '#8a5cf6' }
      ;(list ?? []).forEach((h, i) => {
        const at = new THREE.Vector3(...h.point)
        const colour = colours[h.kind] ?? '#888'
        if (h.kind === 'ignore') {
          const ball = new THREE.Mesh(new THREE.SphereGeometry(h.radius, 24, 16), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.28, depthWrite: false }))
          ball.position.copy(at)
          hintGroup.add(ball)
        } else if (h.kind === 'symmetric') {
          const side = Math.max(size.x, size.y, size.z) * 1.15
          const plane = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }))
          plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...h.normal).normalize())
          // Centred on the part, through the point.
          const centre = box.getCenter(new THREE.Vector3())
          const n = new THREE.Vector3(...h.normal).normalize()
          plane.position.copy(centre).addScaledVector(n, at.clone().sub(centre).dot(n))
          hintGroup.add(plane)
        } else {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(size.length() / 160, 16, 12), new THREE.MeshBasicMaterial({ color: colour }))
          dot.position.copy(at)
          hintGroup.add(dot)
        }
        const tag = label(String(i + 1), colour)
        tag.position.copy(at)
        hintGroup.add(tag)
      })
      draw()
    },
    /**
     * The inferred shading and markers: on or off, and the regions the model
     * named — [{ at: [x, y, z] }], numbered in order; those without a point
     * are listed on the page only. Returns whether the part has readings to
     * shade (without them only the markers show).
     */
    setInferred(on, regions = []) {
      inferredOn = Boolean(on)
      const key = JSON.stringify(inferredOn ? regions.map((r) => r.at ?? null) : [])
      if (key !== inferredKey) {
        clearInferred()
        inferredKey = key
        if (inferredOn) {
          regions.forEach((r, i) => {
            if (!Array.isArray(r.at) || r.at.length !== 3 || !r.at.every(Number.isFinite)) return
            const tag = label(String(i + 1), '#d9861a')
            tag.position.set(...r.at)
            inferGroup.add(tag)
          })
        }
      }
      if (dev) paint()
      else draw()
      return Boolean(dev?.modelD)
    },
    /** Places marked on the part: [{ at, text, colour }], each a short text on a dot of its own colour or the list's; none to take them away. */
    setFlags(list = [], colour = '#cf222e') {
      clearFlags()
      for (const f of list) {
        const tag = label(f.text, f.colour ?? colour)
        tag.position.set(...f.at)
        flagGroup.add(tag)
      }
      draw()
    },
    /** The part's own sides across X, Y and Z, mm; the scan's while there is no part; null for neither. */
    size() {
      const o = model ?? unrun ?? points
      if (!o) return null
      o.geometry.computeBoundingBox()
      const b = o.geometry.boundingBox
      return b.isEmpty() ? null : sidesOf({ min: b.min.toArray(), max: b.max.toArray() })
    },
    /** The part's surface in its own axes, { positions, index }, or null: for finding where a place is seen from (places.js sightOf). */
    surface: () => (model ? { positions: model.geometry.getAttribute('position').array, index: model.geometry.getIndex()?.array ?? null } : null),
    /** Turn to a place of the part, from its way dir, with so many mm round it in view. */
    lookAt({ at, dir }, reach) {
      group.updateMatrixWorld(true)
      const p = new THREE.Vector3(...at).applyMatrix4(group.matrixWorld)
      views.toPoint(p.toArray(), new THREE.Vector3(...dir).transformDirection(group.matrixWorld).toArray(), reach / Math.sin(THREE.MathUtils.degToRad(FOV / 2)))
    },
    /** What is shown, in the part's axes: { min, max } of the part and the scan. */
    bounds() {
      const b = extent()
      return b.isEmpty() ? null : { min: b.min.toArray(), max: b.max.toArray() }
    },
    /**
     * Cut the part, its faces and the scan away on one side of a plane: square to an axis, { axis: 'x'|'y'|'z', at: mm in
     * the part's axes, flip: boolean }, or set on a face (askCutFace), or null for whole. Away goes what lies above at
     * along the axis; with flip, below.
     */
    setCutaway(next) {
      setCut(next)
      draw()
    },
    /** The cut as it is, or null. */
    cutaway: () => (cutLayer.cut() ? { ...cutLayer.cut() } : null),
    /** The next click on a face of the part gives a cut set on it, at any angle, to fn; null where it is called off, or with no fn. */
    askCutFace(fn = null) {
      endCutAsk(null)
      hover(-1)
      cutAsked = fn
      el.classList.toggle('cut-face', Boolean(fn))
    },
    /** Called with the cut when the view changes it itself: dragged by its handle, another part shown with its own (or null: none). */
    onCutaway(fn) {
      onCutaway = fn
    },
    /** Draw the box Prepare the scan keeps, { min, max } in the part's axes, or none. */
    setClipBox(box) {
      // A side being dragged is ahead of what the page has of it (its fields, to a tenth): the drag's own box stands.
      if (clipDrag && box) return
      clipDrag = null
      clipNow = box ? { min: [...box.min], max: [...box.max] } : null
      drawClip()
      draw()
    },
    /** The box's dots, one on each side to drag it by: on while Prepare the scan is open. */
    setClipHandles(on) {
      if (clipHandles === Boolean(on)) return
      clipHandles = Boolean(on)
      if (!clipHandles) {
        clipDrag = null
        clipHot = null
        renderer.domElement.style.cursor = ''
      }
      drawClip()
      draw()
    },
    /** Called with the box { min, max } and { done } as a side of it is dragged, and once more when it is let go. */
    onClipBox(fn) {
      onClipBox = fn
    },
    /**
     * Draw the measurements: done [{ kind, pts, text, at, circle? }] and the
     * points of the one being made (pending), all in the part's axes.
     */
    setMeasures(done = [], pending = []) {
      clearMeasures()
      const size = extent().getSize(new THREE.Vector3()).length() || 50
      const dot = (q) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(size / 300, 12, 8), new THREE.MeshBasicMaterial({ color: MEASURE, depthTest: false }))
        m.position.set(...q)
        m.renderOrder = 5
        measureGroup.add(m)
      }
      for (const m of done) {
        m.pts.forEach(dot)
        if (m.kind === 'distance') measureGroup.add(lineThrough(m.pts))
        else if (m.kind === 'angle') measureGroup.add(lineThrough([m.pts[0], m.pts[1], m.pts[2]]))
        else if (m.circle) {
          // The circle itself, round its centre in its plane.
          const { centre, r, normal } = m.circle
          const n = new THREE.Vector3(...normal)
          const u = new THREE.Vector3().subVectors(new THREE.Vector3(...m.pts[0]), new THREE.Vector3(...centre)).normalize()
          const v = new THREE.Vector3().crossVectors(n, u)
          const ring = Array.from({ length: 72 }, (_, i) => {
            const t = (i / 72) * Math.PI * 2
            return new THREE.Vector3(...centre).addScaledVector(u, r * Math.cos(t)).addScaledVector(v, r * Math.sin(t)).toArray()
          })
          measureGroup.add(lineThrough(ring, true))
          dot(centre)
        }
        const tag = textLabel(m.text)
        tag.position.set(...m.at)
        measureGroup.add(tag)
      }
      pending.forEach(dot)
      if (pending.length > 1) measureGroup.add(lineThrough(pending))
      draw()
    },
    /** Called when the part's faces are others: another part, one tried live, the kept one back. */
    onFaces(fn) {
      onFaces = fn
    },
    /**
     * Called with { point, d, on, face } when the part or the scan is clicked; d undefined without readings, NaN where none
     * was near; face: the STEP's face there, its number in faces(). on: 'scan', 'model' or 'cut' (the cutaway's cut face,
     * inside the part). { point: null } for a click beside them.
     */
    onPick(fn) {
      onPick = fn
    },
    /**
     * Turn the part on screen as an axes choice would (rows of the rotation,
     * axes.js), or back as it is (null). The axes stay where they are.
     */
    setPreview(rows) {
      group.matrixAutoUpdate = false
      if (rows) group.matrix.set(...rows[0], 0, ...rows[1], 0, ...rows[2], 0, 0, 0, 0, 1)
      else group.matrix.identity()
      group.matrixWorldNeedsUpdate = true
      fit()
    },
    setVisible(v) {
      this.visible = v
      if (model) model.visible = v.model && !marking && !facesShown()
      if (solid) {
        solid.mesh.visible = solid.lines.visible = v.model && !marking && facesShown()
        // The line round a lit feature stays over the deviation's colours.
        solid.round.visible = v.model && !marking
      }
      if (piece) piece.visible = v.model && !marking
      if (points) points.visible = (v.scan || (!model && !unrun)) && !marking
      // A scan looked at before it runs is all there is to see: shown whatever the switches say.
      if (unrun) unrun.visible = !marking
      draw()
    },
    /** The brush and the lasso's layer (marklayer.js), made on first use. */
    marks() {
      markLayer ??= createMarkLayer({ el, camera, renderer, group, draw, scanColour: () => css('--scan', '#d4a017') })
      return markLayer
    },
    /** The scan's points to mark shown in place of the part and the scan, or put away. */
    setMarking(on) {
      marking = on
      markLayer?.show(on)
      // The brush has the pointer: the box stays drawn, its dots put away.
      if (clipNow) drawClip()
      this.setVisible(this.visible ?? { model: true, scan: true })
    },
    /** The view as it is now, drawn at once onto a canvas of its own (its background left clear, for the page's colour under it). */
    snapshot() {
      // The picture is of the part: the cut's handle and its plane's outline are the window's.
      cutLayer.putAway(true)
      draw()
      cutLayer.putAway(false)
      const c = document.createElement('canvas')
      c.width = renderer.domElement.width
      c.height = renderer.domElement.height
      c.getContext('2d').drawImage(renderer.domElement, 0, 0)
      draw()
      return c
    },
    /** The canvas the view draws on: for the page to hear of a lost graphics context. */
    canvas: renderer.domElement,
    dispose() {
      cancelAnimationFrame(frame)
      sizer.disconnect()
      clear()
      cutLayer.dispose()
      markLayer?.dispose()
      cube?.dispose()
      bar.el.remove()
      views.dispose()
      controls.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
