// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The results page's 3D view: the model (the exported STL) as a solid you can
// turn round, with the scan's points over it — so whether the whole part was
// modelled, not one side of it, is plain from every side. Where the job has
// deviation readings, the part and the points take the deviation's colours:
// green within tolerance, yellow to red where the scan stands outside the
// part, cyan to blue where it lies inside, grey where no scan was read.

import * as THREE from 'three'
import { OrbitControls } from './vendor/three/OrbitControls.js'
import { STLLoader } from './vendor/three/STLLoader.js'
import { DEFAULT_STYLE, VIEWS, dragAction, styleName, styleOf } from './navstyles.js'
import { createMarkLayer } from './marklayer.js'
import { colourOf, defaultRange, readingGrid, refine, shares, surfaceArea } from './deviation.js'

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

// How the view is moved, as the CAD programs people know (navstyles.js).
export { MOUSE_STYLES, VIEWS, VIEW_KEYS, VIEW_KEYS_SOLIDWORKS } from './navstyles.js'

export function createViewer(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  el.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100000)
  camera.up.set(0, 0, 1) // Banana Scan's Z is up
  const controls = new OrbitControls(camera, renderer.domElement)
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
  let marker = null
  let shown = null
  let loads = 0
  let frame = 0
  // The deviation, when the job has it: d per model vertex and per point,
  // the grid the part's readings are looked up in, and the colours' settings.
  let dev = null
  // The part as kept, put by while a tried one is shown in its place (showTried, live.js): { model, points, dev }.
  let kept = null
  const plain = { model: null, points: null }
  const coloured = { model: null, points: null }
  // The scan's points painted by the face each lies on (setRegionColours), over the deviation's colours while on.
  let regionsOn = false
  let onPick = () => {}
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
  let inferredOn = false
  let inferredKey = ''
  // Measurements (measure.js): their points, lines and values, drawn over the part.
  const measureGroup = new THREE.Group()
  group.add(measureGroup)
  const MEASURE = '#d6336c'
  // The box Prepare the scan keeps: drawn while it is set.
  let clipBox = null
  // The brush and the lasso (marklayer.js): made on first use; over the scan and the part while shown.
  let markLayer = null
  let marking = false

  const draw = () => {
    markLayer?.beforeDraw()
    sun.position.copy(camera.position)
    renderer.render(scene, camera)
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
    camera.updateProjectionMatrix()
    draw()
  }
  const sizer = new ResizeObserver(resize)
  sizer.observe(el)
  loop()

  // A view turned to smoothly, over a fifth of a second.
  let tween = 0
  function turnTo(target, position, near, far) {
    cancelAnimationFrame(tween)
    const fromPos = camera.position.clone()
    const fromTarget = controls.target.clone()
    const t0 = performance.now()
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 200)
      const e = k * k * (3 - 2 * k)
      controls.target.lerpVectors(fromTarget, target, e)
      camera.position.lerpVectors(fromPos, position, e)
      if (near) {
        camera.near = near
        camera.far = far
        camera.updateProjectionMatrix()
      }
      controls.update()
      draw()
      if (k < 1) tween = requestAnimationFrame(step)
    }
    step()
  }

  /** Look at the part from a standard side (VIEWS), the whole of it in view. */
  function view(name) {
    const dirs = VIEWS[name]
    if (!dirs) return
    camera.up.set(0, 0, 1) // a roll (nudge) undone
    group.updateMatrixWorld(true)
    const box = extent().applyMatrix4(group.matrixWorld)
    if (box.isEmpty()) return
    const centre = box.getCenter(new THREE.Vector3())
    const r = box.getSize(new THREE.Vector3()).length() / 2
    const dist = (r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.05
    turnTo(centre, centre.clone().addScaledVector(new THREE.Vector3(...dirs).normalize(), dist), dist / 100, dist * 100)
  }

  // The mouse moves the view as a CAD program does (navstyles.js): OrbitControls
  // does the moving, but which drag turns, pans or zooms is decided here, from
  // the buttons and keys held, and asked again as they change mid-drag (so
  // FreeCAD's middle + left chord turns).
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
  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return
    cancelAnimationFrame(tween)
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
  // The middle button over the view moves it: not the browser's autoscroll,
  // which also swallows the next press (so a double-click never came).
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault()
  })
  // A button pressed or let go while another is held comes as a move.
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!pressed || e.pointerType === 'touch' || !e.buttons) return
    const action = dragAction(style, e)
    if (action !== dragging) startDrag(action, e)
  })
  for (const ended of ['pointerup', 'pointercancel']) {
    renderer.domElement.addEventListener(ended, () => {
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
      if (flipped.has(e) || !styleOf(style).wheelAwayZoomsOut || e.target !== renderer.domElement) return
      e.preventDefault()
      e.stopPropagation()
      const turned = new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: -e.deltaY, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey, bubbles: true, cancelable: true })
      flipped.add(turned)
      renderer.domElement.dispatchEvent(turned)
    },
    { capture: true, passive: false },
  )

  /** The mouse as the named CAD program's (navstyles.js MOUSE_STYLES). */
  function setMouseStyle(name) {
    style = styleName(name)
    controls.zoomToCursor = styleOf(style).zoomAtPointer
    // Where the right button does nothing, its menu is not offered over the
    // view either (FreeCAD's middle + right chord turns).
    renderer.domElement.oncontextmenu = style === 'scan2cad' ? null : (e) => e.preventDefault()
  }

  /** The keys' moves (navstyles.js keyAction): turn by degrees, pan by pixels, zoom a step, roll by degrees. */
  function nudge({ turn, pan, zoom, roll }) {
    cancelAnimationFrame(tween)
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
    // The part and the scan as turned on screen; the hints round them left out.
    group.updateMatrixWorld(true)
    camera.up.set(0, 0, 1) // a roll (nudge) undone
    const box = extent().applyMatrix4(group.matrixWorld)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const centre = box.getCenter(new THREE.Vector3())
    const r = size.length() / 2
    axes.scale.setScalar(Math.max(size.x, size.y, size.z) * 0.6)
    const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05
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
    for (const o of [model, points]) {
      if (!o) continue
      o.geometry.computeBoundingBox()
      box.union(o.geometry.boundingBox)
    }
    const marked = markLayer?.bounds()
    if (marked) box.union(marked)
    return box
  }

  function clearClip() {
    if (!clipBox) return
    group.remove(clipBox)
    clipBox.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    clipBox = null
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

  function clearHints() {
    for (const o of [...hintGroup.children]) {
      hintGroup.remove(o)
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
    }
    hintsKey = ''
  }

  /** A number that faces the camera and stays the same size on screen. */
  function label(text, colour) {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')
    g.fillStyle = colour
    g.beginPath()
    g.arc(32, 32, 28, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#fff'
    g.font = 'bold 34px system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 32, 34)
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }))
    s.scale.set(0.035, 0.035, 1)
    s.renderOrder = 4
    return s
  }

  function clear() {
    clearHints()
    clearInferred()
    clearMeasures()
    clearClip()
    markLayer?.drop()
    for (const o of new Set([model, points, marker, piece, kept?.model, kept?.points])) {
      if (!o) continue
      group.remove(o)
      o.geometry.dispose()
    }
    piece?.material.dispose()
    piece = null
    for (const m of [plain.model, plain.points, coloured.model, coloured.points, marker?.material]) m?.dispose()
    model = points = marker = dev = kept = null
    plain.model = plain.points = coloured.model = coloured.points = null
    regionsOn = false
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

  // A click (not a drag) on the part or the scan's points: the point, in the
  // part's axes (the preview's turn taken off), and the deviation there.
  const down = new THREE.Vector2()
  renderer.domElement.addEventListener('pointerdown', (e) => down.set(e.clientX, e.clientY))
  renderer.domElement.addEventListener('pointerup', (e) => {
    // The left button picks; the others move the view.
    if (e.button !== 0) return
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
    const targets = [model, points].filter((o) => o?.visible)
    if (!targets.length) return
    const r = renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.params.Points.threshold = extent().getSize(new THREE.Vector3()).length() / 300
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    const hit = ray.intersectObjects(targets, false)[0]
    if (!hit) return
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
    onPick({ point: [p.x, p.y, p.z], d, on: hit.object === points ? 'scan' : 'model' })
  })

  return {
    fit,
    view,
    setMouseStyle,
    nudge,
    /**
     * Show a job's model and scan; does nothing when that job's files are
     * already shown. deviation: the job's result.deviationMap, or null —
     * with it, the part and the points carry the deviation's colours.
     */
    async show(jobId, stlName, stamp, deviation = null, pieceName = null, toRun = null) {
      const key = `${jobId}/${stlName}/${pieceName}/${stamp}/${toRun ? toRun.join(',') : ''}`
      if (shown === key) return null
      shown = key
      // This load, against any after it: the key alone let A → B → A fill the view twice, the first A's load (its key
      // the same as the last's) left over every part after it (AUDIT-2026-11-30 U7).
      const mine = ++loads
      clear()
      const get = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null), () => null)
      const [stl, partD, scanD, pieceStl] = await Promise.all([
        stlName ? get(`/api/jobs/${jobId}/out/${encodeURIComponent(stlName)}`) : null,
        deviation?.reference ? get(`/api/jobs/${jobId}/deviation/reference`) : null,
        deviation?.scan ? get(`/api/jobs/${jobId}/deviation/scan`) : null,
        pieceName ? get(`/api/jobs/${jobId}/out/${encodeURIComponent(pieceName)}`) : null,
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
      if (stl) {
        let geometry = placed(new STLLoader().parse(stl))
        if (partD) {
          const read = readPart(geometry, new Float32Array(partD))
          geometry = read.geometry
          Object.assign(dev, { partD: read.partD, grid: read.grid, radius: read.radius, modelD: read.modelD })
        } else {
          geometry.computeVertexNormals()
        }
        model = new THREE.Mesh(geometry, plain.model)
        group.add(model)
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
      return { model: Boolean(model), scan: Boolean(points), deviation: this.deviation() }
    },
    /**
     * A part tried (live.js) in the place of the kept one, the camera where it is: its STL in the run's axes; with
     * readings { reference, scan } (as the routes give them) in its colours, and before them grey — nothing it shows has
     * been measured yet. Only over a part that has its own deviation. Returns deviation(), or null.
     */
    showTried(stl, readings = null) {
      if (!dev || !model) return null
      kept ??= { model, points, dev }
      const { on, T, R } = dev
      dropTried()
      if (kept.model) kept.model.visible = false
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
      return this.deviation()
    },
    /** The kept part back in the tried one's place; true where one was shown. */
    showKept() {
      if (!kept) return false
      const { on, T, R } = dev
      dropTried()
      ;({ model, points, dev } = kept)
      kept = null
      Object.assign(dev, { on, T, R })
      paint()
      this.setVisible(this.visible ?? { model: true, scan: true })
      return true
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
      hintsKey = key
      const box = extent()
      if (box.isEmpty()) return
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
    /** What is shown, in the part's axes: { min, max } of the part and the scan. */
    bounds() {
      const b = extent()
      return b.isEmpty() ? null : { min: b.min.toArray(), max: b.max.toArray() }
    },
    /** Draw the box Prepare the scan keeps, { min, max } in the part's axes, or none. */
    setClipBox(box) {
      clearClip()
      if (box) {
        const b = new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max))
        const size = b.getSize(new THREE.Vector3())
        const fill = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({ color: '#2b8a3e', transparent: true, opacity: 0.08, depthWrite: false }))
        fill.position.copy(b.getCenter(new THREE.Vector3()))
        const edges = new THREE.Box3Helper(b, new THREE.Color('#2b8a3e'))
        clipBox = new THREE.Group()
        clipBox.add(fill, edges)
        group.add(clipBox)
      }
      draw()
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
    /** Called with { point, d, on } when the part or the scan is clicked; d undefined without readings, NaN where none was near. */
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
      if (model) model.visible = v.model && !marking
      if (piece) piece.visible = v.model && !marking
      if (points) points.visible = v.scan && !marking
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
      this.setVisible(this.visible ?? { model: true, scan: true })
    },
    /** The view as it is now, drawn at once onto a canvas of its own (its background left clear, for the page's colour under it). */
    snapshot() {
      draw()
      const c = document.createElement('canvas')
      c.width = renderer.domElement.width
      c.height = renderer.domElement.height
      c.getContext('2d').drawImage(renderer.domElement, 0, 0)
      return c
    },
    /** The canvas the view draws on: for the page to hear of a lost graphics context. */
    canvas: renderer.domElement,
    dispose() {
      cancelAnimationFrame(frame)
      sizer.disconnect()
      clear()
      markLayer?.dispose()
      controls.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
