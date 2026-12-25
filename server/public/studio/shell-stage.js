// SPDX-License-Identifier: AGPL-3.0-only
// The 3D scene of Studio's view: the part by its faces or in its deviation's
// colours, the scan's points, the reference elements and sketches as light
// shapes, what is lit and picked, the cutaway, and what a ray meets. view.js
// says what is shown and what a click means.
//
// viewer.js draws a job's kept files and reads no others, and keeps its scene
// to itself; Studio's part is in the session's own files, and its picks need
// edges, elements and sketches in the same scene. So this is a scene of its
// own, on the same pieces: facemesh.js, deviation.js, navmouse.js, viewcube.js.
// What both have goes by the same names here (fit, view, bounds, setCutaway,
// cutaway, faces, setMouseStyle, canvas).

import * as THREE from 'three'
import { OrbitControls } from '../vendor/three/OrbitControls.js'
import { STLLoader } from '../vendor/three/STLLoader.js'
import { colourOf, defaultRange, readingGrid, refine, shares, surfaceArea } from '../deviation.js'
import { PALETTE, faceColours, outline, parseFaces } from '../facemesh.js'
import { driveByMouse } from '../navmouse.js'
import { cubeFor, standardViews } from '../viewcube.js'
import { createCutLayer } from '../cutlayer.js'
import { tidyCut } from '../cutmath.js'
import { canBeFlat, movedBy, sizeLabels } from '../flatview.js'
import { scaleBar, sidesOf } from '../scalebar.js'
import { label } from '../viewlabel.js'
import { chainOf, cornersOf, edgeNet, loopOf, middleOf } from './edgewalk.js'
import { edgeOfRound, piecePoints } from './handlemath.js'
import { createWear, facePiece } from './wear.js'
import { createWindowPick } from './windowpick.js'

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const FOV = 35
const V = (p) => new THREE.Vector3(...p)

export function createStage(el, { cubeHost = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.localClippingEnabled = true
  const canvas = renderer.domElement
  el.append(canvas)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100000)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(canBeFlat(camera), canvas)
  movedBy(camera, controls)
  controls.enableDamping = true
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  scene.add(sun)
  const group = new THREE.Group()
  const elementGroup = new THREE.Group()
  const sketchGroup = new THREE.Group()
  const rimGroup = new THREE.Group()
  const litGroup = new THREE.Group()
  const drawnGroup = new THREE.Group()
  scene.add(group, elementGroup, sketchGroup, rimGroup, litGroup, drawnGroup)
  /** The scan's triangles, where the window shows them (regions.js). */
  let surface = null
  const axes = new THREE.AxesHelper(1)
  axes.material.depthTest = false
  axes.renderOrder = 2
  scene.add(axes)

  // The part: read, its faces (facemesh.js) or null; soup, its STL's triangles where the faces could not be read.
  let part = null
  let scan = null
  // The settings of the deviation's colours: T the tolerance, R the range.
  let dev = null
  let look = 'faces'
  let shows = { part: true, scan: true, elements: true }
  let hiddenFaces = new Set()
  let first = true
  // The sketch editor's camera while its sheet is seen through (sketchscan.js), made for the canvas's place on the page.
  let through = null
  // Where labels that keep their size on the screen hang: sized before each drawing, for the flat view (flatview.js).
  const labelled = []
  /** What each view wants drawn otherwise (wear.js). */
  const wear = createWear({
    scene,
    css,
    nearer: (m) => nearer(m),
    own: () => ({ part, scan, dev, surface, shows, look, analysed: over.length > 0, open: dressOpen, native: { part: part ? [part.mesh, part.lines, part.coloured] : [], scan: [scan?.points], elements: [elementGroup], sketches: [sketchGroup] } }),
    coloured() {
      if (!part.coloured) {
        buildColoured()
        part.coloured.visible = shows.part && look === 'deviation'
      }
      return part.coloured
    },
    draws: { elements: (g, list) => elementsInto(g, list), sketches: (g, list) => sketchesInto(g, list) },
  })
  // The cutaway (cutlayer.js): made further down, after the first drawing.
  let cutLayer = null

  // Who lays something over the view, told of every drawing of it (handle.js).
  const drawnToo = new Set()
  /** What others draw in the scene that the cutaway cuts too (sheets.js). */
  const clipped = new Set()
  /** Its open surfaces dressed as another view has them, null: as the chosen one (sheets.js); their rims with them. */
  let openAs = null
  const dressOpen = (other) => {
    openAs?.(other)
    for (const l of rimGroup.children) l.visible = !other || other.ids.includes(l.userData.body)
  }
  const draw = () => {
    sun.position.copy(camera.position)
    sizeDots()
    sizeLabels(camera, labelled)
    clip()
    render()
    cube?.sync()
    bar.sync(camera, controls.target, Boolean(part || scan) && !through)
    for (const fn of drawnToo) fn()
  }
  /** The second view's canvas (looks.js), drawn with the first and copied into it; null for one view. */
  let second = null
  function render() {
    const seen = through?.(canvas.getBoundingClientRect())
    if (seen) return renderer.render(scene, seen)
    const one = (i) => {
      wear.dress(i)
      renderer.render(scene, camera)
      wear.undress()
    }
    if (second && wear.count() > 1) {
      if (second.width !== canvas.width || second.height !== canvas.height) Object.assign(second, { width: canvas.width, height: canvas.height })
      one(1)
      const pen = second.getContext('2d')
      pen.clearRect(0, 0, second.width, second.height)
      pen.drawImage(canvas, 0, 0)
    }
    one(0)
  }
  const views = standardViews({ camera, controls, fit: () => fit(), draw })
  const bar = scaleBar(el)
  const cube = cubeHost ? cubeFor(cubeHost, { camera, controls, fit: () => fit(), draw, views }) : null
  let frame = 0
  const loop = () => {
    frame = requestAnimationFrame(loop)
    if (controls.update()) draw()
  }
  controls.addEventListener('change', draw)
  const resize = () => {
    const [w, h] = [el.clientWidth, el.clientHeight]
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.fov = w >= h ? FOV : THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * h) / w))
    camera.updateProjectionMatrix()
    draw()
  }
  const sizer = new ResizeObserver(resize)
  sizer.observe(el)
  loop()
  const mouse = driveByMouse(controls, canvas, el, { fit: () => fit(), onPress: () => views.stop() })

  // ---- what is shown

  const drop = (o) => {
    if (!o) return
    o.removeFromParent()
    o.traverse((x) => {
      x.geometry?.dispose()
      if (!x.material?.userData.kept) x.material?.dispose()
    })
  }
  /**
   * The material of what is drawn anew at every move of the pointer, made once for each use and look (how) and kept: with
   * the last of its kind the browser lets its program go too, and builds it again for the next, a tenth of a second
   * where there is no graphics card.
   */
  const kept = new Map()
  function heldMaterial(use, Kind, how) {
    const key = use + JSON.stringify(how)
    if (!kept.has(key)) kept.set(key, Object.assign(new Kind(how), { userData: { kept: true } }))
    return kept.get(key)
  }
  const empty = (g) => [...g.children].forEach(drop)

  function extent() {
    const box = new THREE.Box3()
    for (const b of [part?.box, scan?.box]) if (b) box.union(b)
    return box
  }
  const across = () => extent().getSize(new THREE.Vector3()).length() || 50

  function fit() {
    views.stop()
    camera.up.set(0, 0, 1)
    const box = extent()
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const centre = box.getCenter(new THREE.Vector3())
    axes.scale.setScalar(Math.max(size.x, size.y, size.z) * 0.6)
    const dist = (size.length() / 2 / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 1.05
    camera.position.copy(centre).addScaledVector(new THREE.Vector3(1, -1.4, 0.9).normalize(), dist)
    camera.near = dist / 100
    camera.far = dist * 100
    camera.updateProjectionMatrix()
    controls.target.copy(centre)
    controls.update()
    draw()
  }

  /** What lies on the part's faces in place of their colours (shapelook.js), hidden with them; its maker lets go of it. */
  let over = []
  function setOver(list) {
    for (const o of over) o.removeFromParent()
    over = part?.mesh ? list : []
    if (over.length) part.mesh.add(...over)
    wear.stale()
    draw()
  }

  /** The part's faces as drawn, those of hidden bodies left out; part.of is each drawn triangle's face. */
  function buildFaces() {
    const { read } = part
    setOver([])
    drop(part.mesh)
    drop(part.lines)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(read.positions, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(read.normals, 3))
    const colours = new Float32Array(read.positions.length)
    const palette = PALETTE.map((c) => new THREE.Color(c))
    faceColours(read.faces).forEach((c, i) => {
      const [from, n] = read.faces[i].tris
      for (let k = 3 * from; k < 3 * (from + n); k++) palette[c].toArray(colours, 3 * read.indices[k])
    })
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    const e = new THREE.BufferGeometry()
    if (hiddenFaces.size) {
      const piece = facePiece(read, read.faces.map((_, i) => i).filter((i) => !hiddenFaces.has(i)))
      part.of = piece.of
      g.setIndex(new THREE.BufferAttribute(piece.index, 1))
      e.setAttribute('position', new THREE.BufferAttribute(piece.ends, 3))
    } else {
      g.setIndex(new THREE.BufferAttribute(read.indices, 1))
      part.of = read.faceOf
      e.setAttribute('position', new THREE.BufferAttribute(read.edges, 3))
    }
    // Pushed a hair back, so the edges on it are drawn whole.
    part.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
    part.lines = new THREE.LineSegments(e, new THREE.LineBasicMaterial({ color: '#1b1f24' }))
    group.add(part.mesh, part.lines)
  }

  /** The part in its deviation's colours: made when first looked at, its surface split fine enough to carry them. */
  function buildColoured() {
    let soup = part.soup
    if (part.read) {
      const g = part.mesh.geometry.toNonIndexed()
      soup = { positions: g.getAttribute('position').array, normals: g.getAttribute('normal').array }
      g.dispose()
    }
    const { readings } = part
    const area = surfaceArea(soup.positions)
    const spacing = readings ? Math.sqrt(area / Math.max(1, readings.length / 4)) : 0
    const fine = refine(soup.positions, soup.normals, Math.max(2 * spacing, Math.sqrt((2.5 * area) / 350000)))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(fine.positions, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(fine.normals, 3))
    const n = fine.positions.length / 3
    const d = new Float32Array(n).fill(NaN)
    if (readings?.length) {
      const grid = readingGrid(readings, 1.6 * spacing)
      for (let i = 0; i < n; i++) d[i] = grid.at(fine.positions[3 * i], fine.positions[3 * i + 1], fine.positions[3 * i + 2], 1.6 * spacing)
    }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * n), 3))
    part.d = d
    part.coloured = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.7, side: THREE.DoubleSide }))
    group.add(part.coloured)
    paint(part.coloured, d)
  }

  function paint(o, d) {
    if (!o || !d || !dev) return
    const col = o.geometry.getAttribute('color')
    for (let i = 0; i < d.length; i++) col.setXYZ(i, ...colourOf(d[i], dev.T, dev.R))
    col.needsUpdate = true
  }

  /** The accuracy dock is open (dock.js): the scan in its colours over the part, whatever the look; those it was given last (scan.own). */
  let accuracy = false
  /** So that a point on a face of the part is not half in it: a hair nearer the eye. */
  const nearer = (m) => {
    m.onBeforeCompile = (sh) => (sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  if ( ! isOrthographic ) gl_Position.z -= 0.0006 * gl_Position.w;\n  else gl_Position.z -= 0.0006;'))
    m.customProgramCacheKey = () => 'nearer'
    return m
  }

  /** What stands in the scene as the look and the ticks have it. */
  function dress() {
    if (part) {
      const on = shows.part && look !== 'scan'
      const byFaces = look !== 'deviation' && Boolean(part.read)
      if (on && !byFaces && !part.coloured) buildColoured()
      if (part.mesh) part.mesh.visible = part.lines.visible = on && byFaces
      if (part.coloured) part.coloured.visible = on && !byFaces
    }
    if (scan) {
      const docked = accuracy && shows.part && look !== 'scan' && Boolean(scan.d || scan.own)
      scan.points.visible = shows.scan || look === 'scan' || docked
      const coloured = docked || (look === 'deviation' && Boolean(scan.d))
      const whole = coloured || look === 'scan' || !shows.part
      const m = scan.points.material
      m.vertexColors = coloured
      m.color.set(coloured ? '#ffffff' : css('--scan'))
      m.size = whole ? 2 : 1.5
      // Beside the part's faces the scan is a haze over them.
      m.opacity = whole ? 1 : 0.35
      m.transparent = !whole
      m.depthWrite = whole
      m.needsUpdate = true
      if (docked && scan.own) {
        const col = scan.points.geometry.getAttribute('color')
        col.array.set(scan.own)
        col.needsUpdate = true
      } else if (coloured) paint(scan.points, scan.d)
    }
    elementGroup.visible = shows.elements
    wear.stale()
    draw()
  }

  /**
   * Another shape of the part in the place of the last, the camera where it is: { faces, stl, reference } as the routes
   * give them (null where there is none), T the tolerance.
   */
  function setPart({ faces = null, stl = null, reference = null }, T) {
    setOver([])
    for (const o of [part?.mesh, part?.lines, part?.coloured]) drop(o)
    part = null
    hiddenFaces = new Set()
    let read = null
    try {
      if (faces) read = parseFaces(faces)
    } catch {
      /* shown by its STL */
    }
    if (read || stl) {
      part = { no: ++partNo, read, readings: reference ? new Float32Array(reference) : null }
      if (read) buildFaces()
      else {
        const g = new STLLoader().parse(stl)
        part.soup = { positions: g.getAttribute('position').array, normals: g.getAttribute('normal').array }
      }
      part.box = new THREE.Box3().setFromArray(read ? read.positions : part.soup.positions)
    }
    if (T > 0) dev = { T, R: dev?.T === T ? dev.R : 5 * T }
    began()
  }
  let partNo = 0
  /** Which points and readings the scan has: another number, others. */
  let readingsNo = 0
  /** The scan's points: x, y, z and their deviation (withD), or x, y, z alone. */
  function setScan(buffer, withD) {
    const had = Boolean(scan?.d)
    drop(scan?.points)
    scan = null
    if (!buffer?.byteLength) return began()
    const a = new Float32Array(buffer)
    const w = withD ? 4 : 3
    const n = Math.floor(a.length / w)
    const xyz = new Float32Array(3 * n)
    const d = withD ? new Float32Array(n) : null
    for (let i = 0; i < n; i++) {
      xyz.set(a.subarray(w * i, w * i + 3), 3 * i)
      if (d) d[i] = a[w * i + 3]
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * n), 3))
    scan = { points: new THREE.Points(g, nearer(new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false }))), d, no: ++readingsNo, box: new THREE.Box3().setFromArray(xyz) }
    group.add(scan.points)
    // The first readings say the range; after that it is the person's.
    if (d && dev && !had) dev.R = defaultRange(d, dev.T)
    began()
  }
  /** The scan's points turned and moved: sixteen numbers, a column after a column. */
  function moveScan(columns) {
    const g = scan?.points.geometry
    if (!g) return
    g.applyMatrix4(new THREE.Matrix4().fromArray(columns))
    g.computeBoundingSphere()
    scan.no = ++readingsNo
    scan.box = new THREE.Box3().setFromArray(g.getAttribute('position').array)
    wear.stale()
    // Gone from where the view looks (the scanner's own axes may lie far off): looked at again.
    if (scan.box.distanceToPoint(controls.target) > scan.box.getSize(new THREE.Vector3()).length() / 2) return fit()
    draw()
  }
  /** The scan's triangles put in the view, or taken out: a mesh whose maker shows and disposes of it. */
  function setSurface(o) {
    surface?.removeFromParent()
    surface = o
    if (o) scene.add(o)
    draw()
  }
  /** The part's first shape, or the scan where there is no part yet, is looked at whole; after that the camera is the person's. */
  function began() {
    dress()
    if (first && (part || scan)) {
      first = false
      fit()
    }
  }

  // ---- what is lit

  function litFaces(which, opacity, line) {
    if (!part?.read) return
    const { read } = part
    const list = which.filter((i) => read.faces[i] && !hiddenFaces.has(i))
    if (!list.length) return
    const corners = []
    for (const i of list) {
      const [from, n] = read.faces[i].tris
      for (let k = 3 * from; k < 3 * (from + n); k++) corners.push(...read.positions.subarray(3 * read.indices[k], 3 * read.indices[k] + 3))
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(corners), 3))
    const m = new THREE.Mesh(g, heldMaterial('lit', THREE.MeshBasicMaterial, { color: css('--accent'), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
    m.renderOrder = 1
    litGroup.add(m)
    if (line) litLine(outline(read, list))
  }
  /** Seen through the part; whole: on both sides of a cutaway too. */
  function litLine(ends, whole = false) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(ends), 3))
    const l = new THREE.LineSegments(g, heldMaterial(whole ? 'lit whole' : 'lit', THREE.LineBasicMaterial, { color: css('--accent'), depthTest: false, transparent: true }))
    l.renderOrder = 3
    l.userData.whole = whole
    litGroup.add(l)
  }
  function litDot(at) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), heldMaterial('dot', THREE.MeshBasicMaterial, { color: css('--accent'), depthTest: false, transparent: true }))
    m.position.set(...at)
    m.renderOrder = 4
    m.userData.dot = true
    litGroup.add(m)
  }
  /** Dots the same size on the screen however near. */
  function sizeDots() {
    for (const o of [...litGroup.children, ...elementGroup.children, ...wear.dots()]) if (o.userData.dot) o.scale.setScalar(camera.mmPerPixel(o.position, el.clientHeight) * 5)
  }
  /** Light faces (numbers), edges (their ends, six numbers a segment) and points in blue; hot: the same, fainter, under the pointer, and a sketch's lines. */
  function setLit({ faces = [], edges = [], points = [], hot = {} } = {}) {
    empty(litGroup)
    litFaces(faces, 0.55, true)
    litFaces(hot.faces ?? [], 0.25, false)
    for (const e of [...edges, ...(hot.edges ?? [])]) litLine(e)
    if (hot.sketch) litLine(hot.sketch, true)
    for (const p of [...points, ...(hot.points ?? [])]) litDot(p)
    draw()
  }

  // ---- the reference elements and the sketches

  /** A fitted or constructed element as a light shape, or null for one without a fit. */
  function shapeOf(e, on) {
    const f = e.fit
    if (!f?.center) return null
    const colour = on ? css('--accent') : (e.style?.colour ?? css(f.kind === 'plane' ? '--hint-sym' : '--measure'))
    const see = on ? 1 : (e.style?.see ?? 1)
    const skin = () => new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: on ? 0.4 : 0.2 * see, side: THREE.DoubleSide, depthWrite: false })
    const pen = () => new THREE.LineBasicMaterial({ color: colour, ...(see < 1 ? { transparent: true, opacity: see } : {}) })
    const size = across()
    if (f.kind === 'point') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: colour }))
      m.position.set(...f.center)
      m.userData.dot = true
      return m
    }
    const o = new THREE.Group()
    o.position.set(...f.center)
    // Made along Y, then turned to its direction.
    const turned = (dir) => o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(dir ?? [0, 0, 1]).normalize())
    const axis = (l) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.6 * l, 0), new THREE.Vector3(0, 0.6 * l, 0)]), pen())
    // A line is thin to click: an unseen rod round it takes the click.
    const rod = (geometry) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
    if (f.kind === 'plane') {
      const u = V(f.basisU ?? [1, 0, 0]).multiplyScalar(f.extentU || size / 4)
      const v = V(f.basisV ?? [0, 1, 0]).multiplyScalar(f.extentV || size / 4)
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => u.clone().multiplyScalar(a).addScaledVector(v, b))
      const g = new THREE.BufferGeometry().setFromPoints(c)
      g.setIndex([0, 1, 2, 0, 2, 3])
      o.add(new THREE.Mesh(g, skin()), new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(c), pen()))
    } else if (f.kind === 'cylinder') {
      const l = f.length || size / 4
      const tube = new THREE.CylinderGeometry(f.radius, f.radius, l, 48, 1, true)
      o.add(new THREE.Mesh(tube, skin()), new THREE.LineSegments(new THREE.EdgesGeometry(tube, 30), pen()), axis(l))
      turned(f.axis)
    } else if (f.kind === 'cone' && f.radius > 0 && f.halfAngle > 0 && f.length > 0) {
      const rise = (Math.tan(THREE.MathUtils.degToRad(f.halfAngle)) * f.length) / 2
      const horn = new THREE.CylinderGeometry(f.radius + rise, Math.max(0, f.radius - rise), f.length, 48, 1, true)
      o.add(new THREE.Mesh(horn, skin()), new THREE.LineSegments(new THREE.EdgesGeometry(horn, 30), pen()), axis(f.length))
      turned(f.axis)
    } else if (f.kind === 'sphere') o.add(new THREE.Mesh(new THREE.SphereGeometry(f.radius, 32, 20), skin()))
    else if (f.kind === 'circle') {
      const ring = Array.from({ length: 96 }, (_, i) => new THREE.Vector3(f.radius * Math.cos((i / 48) * Math.PI), 0, f.radius * Math.sin((i / 48) * Math.PI)))
      o.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring), pen()), rod(new THREE.TorusGeometry(f.radius, size / 150, 6, 48).rotateX(Math.PI / 2)))
      turned(f.normal)
    } else if (f.kind === 'slot') {
      // Its wall, open at both ends as a bore's: the length along X, the depth along Z.
      const [r, h] = [f.width / 2, Math.max(0, (f.length - f.width) / 2)]
      const rim = Array.from({ length: 66 }, (_, i) => {
        const a = ((i % 33) / 32 - 0.5) * Math.PI + (i < 33 ? 0 : Math.PI)
        return [(i < 33 ? h : -h) + r * Math.cos(a), r * Math.sin(a)]
      })
      const [low, high] = [-f.depth / 2, f.depth / 2].map((z) => rim.map(([x, y]) => new THREE.Vector3(x, y, z)))
      const wall = new THREE.BufferGeometry().setFromPoints([...low, ...high])
      wall.setIndex(rim.flatMap((_, i) => { const [n, j] = [rim.length, (i + 1) % rim.length]; return [i, j, n + j, i, n + j, n + i] }))
      o.add(new THREE.Mesh(wall, skin()), ...[low, high].map((c) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(c), pen())))
      const [x, z] = [V(f.dir).normalize(), V(f.axis).normalize()]
      o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z))
    } else {
      // A line; and a torus, marked where it stands along its axis.
      const l = f.length || size / 3
      o.add(axis(l), rod(new THREE.CylinderGeometry(size / 150, size / 150, 1.2 * l, 8)))
      if (f.kind !== 'line') o.add(new THREE.Mesh(new THREE.SphereGeometry(size / 60, 16, 12), skin()))
      turned(f.dir ?? f.axis ?? f.normal)
    }
    return o
  }

  /** The elements drawn: rows as the state has them, those in on (ids) in blue. */
  function setElements(list, on = new Set()) {
    empty(elementGroup)
    elementsInto(elementGroup, list, on)
    draw()
  }
  function elementsInto(g, list, on = new Set()) {
    for (const e of list) {
      const o = shapeOf(e, on.has(e.id))
      if (!o) continue
      o.userData.element = e.id
      g.add(o)
    }
  }

  /** The sketches drawn: features whole ({ id, frame, sketch }), and the curves ({ id, ends }), in the colour a reference has, seen on the scan's own; those in on (ids) in blue. */
  function setSketches(list, on = new Set()) {
    empty(sketchGroup)
    sketchesInto(sketchGroup, list, on)
    draw()
  }
  function sketchesInto(g, list, on = new Set()) {
    for (const f of list) {
      if (!f?.ends && (!f?.frame || !f.sketch?.entities)) continue
      const [o, u, v] = f.ends ? [] : [f.frame.origin, f.frame.basisU, f.frame.basisV].map(V)
      const ends = f.ends ? Array.from({ length: f.ends.length / 3 }, (_, i) => V([f.ends[3 * i], f.ends[3 * i + 1], f.ends[3 * i + 2]])) : []
      for (const e of f.ends ? [] : f.sketch.entities) {
        const pts = piecePoints(e).map(([a, b]) => o.clone().addScaledVector(u, a).addScaledVector(v, b))
        for (let i = 1; i < pts.length; i++) ends.push(pts[i - 1], pts[i])
      }
      const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ends), new THREE.LineBasicMaterial({ color: on.has(f.id) ? css('--accent') : (f.style?.colour ?? css(f.ends ? '--hint-sym' : '--inferred')), opacity: on.has(f.id) ? 1 : (f.style?.see ?? 1), depthTest: false, transparent: true }))
      l.renderOrder = 3
      l.userData = { sketch: f.id, ends: ends.flatMap((p) => p.toArray()) }
      g.add(l)
    }
  }

  /** The open edges of surfaces (rims.js), each met by its place in the list. */
  function setRims(list) {
    empty(rimGroup)
    list.forEach(({ ends, body }, i) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3))
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: css('--bad') }))
      l.userData = { sketch: i, ends, body }
      rimGroup.add(l)
    })
    draw()
  }

  /** The coordinate systems named beside the part's own ({ origin, x, y, z }), seen through the part: X, Y and Z in a colour each. */
  const systemGroup = new THREE.Group()
  scene.add(systemGroup)
  function setSystems(list = []) {
    if (!list.length && !systemGroup.children.length) return
    empty(systemGroup)
    for (const s of list)
      for (const [way, colour] of [['x', '--hint-ignore'], ['y', '--ok'], ['z', '--accent']]) {
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(s.origin), V(s.origin).addScaledVector(V(s[way]), across() / 6)]), new THREE.LineBasicMaterial({ color: css(colour), depthTest: false, transparent: true }))
        l.renderOrder = 3
        systemGroup.add(l)
      }
    draw()
  }

  /** What a tool draws in the view meanwhile, seen through the part: [{ points: [[x, y, z], …], or ends: six numbers a piece; colour: a variable's name }]; none takes it away. */
  function setDrawn(list = []) {
    empty(drawnGroup)
    list.forEach(({ points, ends, colour }, i) => {
      const g = ends ? new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ends, 3)) : new THREE.BufferGeometry().setFromPoints(points.map(V))
      const l = new (ends ? THREE.LineSegments : THREE.Line)(g, heldMaterial('drawn', THREE.LineBasicMaterial, { color: css(colour), depthTest: false, transparent: true }))
      // The later over the earlier, where they lie on each other.
      l.renderOrder = 3 + i / 1000
      drawnGroup.add(l)
    })
    draw()
  }

  /** Places of the scan in colours of their own, over all but what hides them: three numbers each; null takes them away. */
  let missPoints = null
  function setMisses(P, colours) {
    drop(missPoints)
    missPoints = null
    if (P) {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3)).setAttribute('color', new THREE.BufferAttribute(colours, 3))
      missPoints = new THREE.Points(g, nearer(new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true })))
      scene.add(missPoints)
    }
    draw()
  }

  /** What a tool is about to make, light and seen through the part: { triangles, lines }, flat lists of places (handlemath.js ghostOf); null takes it away. */
  const ghostGroup = new THREE.Group()
  scene.add(ghostGroup)
  function setGhost(ghost) {
    if (!ghost && !ghostGroup.children.length) return
    empty(ghostGroup)
    if (ghost) {
      const of = (list) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(list), 3))
      const colour = css('--accent')
      const skin = new THREE.Mesh(of(ghost.triangles), heldMaterial('ghost', THREE.MeshBasicMaterial, { color: colour, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, depthTest: false }))
      const pen = new THREE.LineSegments(of(ghost.lines), heldMaterial('ghost', THREE.LineBasicMaterial, { color: colour, depthTest: false, transparent: true }))
      skin.renderOrder = 2
      pen.renderOrder = 3
      ghostGroup.add(skin, pen)
    }
    draw()
  }

  /** Places numbered on the part: [{ at, text, colour }]; none takes them away. */
  const markGroup = new THREE.Group()
  scene.add(markGroup)
  labelled.push(markGroup)
  function setMarks(list = []) {
    for (const s of markGroup.children) s.material.map.dispose()
    empty(markGroup)
    for (const { at, text, colour } of list) {
      const s = label(text, colour)
      s.position.set(...at)
      markGroup.add(s)
    }
    draw()
  }

  // ---- the cutaway: the part and the scan left out on one side of a plane, the cut face filled (cutlayer.js)

  let onCutaway = () => {}
  cutLayer = createCutLayer({
    el,
    canvas,
    camera,
    group,
    accent: () => css('--accent'),
    draw,
    onHold: () => views.stop(),
    onMove(next) {
      setCutaway(next)
      onCutaway(next)
    },
    shown: () => {
      const seen = part && [part.mesh, part.coloured].some((o) => o?.visible)
      // The scan's line is on the cut whether or not its points are shown: it is what the cut is held against.
      return { part: seen ? (part.mesh ?? part.coloured).geometry : null, scan: scan && (seen || scan.points.visible) ? scan.points.geometry.getAttribute('position').array : null, box: extent }
    },
  })
  function clip() {
    const want = cutLayer?.lay() ?? null
    for (const o of [part?.mesh, part?.lines, part?.coloured, scan?.points, surface, ...over, ...clipped, ...wear.cut(), ...litGroup.children.filter((o) => !o.userData.whole)]) {
      if (!o || o.material.clippingPlanes === want) continue
      o.material.clippingPlanes = want
      o.material.needsUpdate = true
    }
  }
  /** As viewer.js setCutaway: { axis: 'x' | 'y' | 'z', at, flip }, or set on a face (cutmath.js), or null for whole. Away goes what lies above at; with flip, below. */
  function setCutaway(next) {
    cutLayer.set(tidyCut(next))
    draw()
  }

  // ---- what a ray meets

  const ray = new THREE.Raycaster()
  /** The ray through a place on the page ({ clientX, clientY }); that place on the canvas, px. */
  function aim(e) {
    const r = canvas.getBoundingClientRect()
    const at = [e.clientX - r.left, e.clientY - r.top]
    ray.setFromCamera(new THREE.Vector2((at[0] / r.width) * 2 - 1, -(at[1] / r.height) * 2 + 1), camera)
    return at
  }
  const isCut = (p) => !cutLayer.seen(p)
  /**
   * The part under the pointer: { face (its number; undefined where the faces are not known), at, normal, far }, or null.
   * Where the cutaway's cut face is met first, that: cap true, face undefined, at a place inside the part.
   */
  function partAt(e) {
    aim(e)
    const o = part && [part.mesh, part.coloured].find((x) => x?.visible)
    if (!o) return null
    const seen = (x) => ray.intersectObject(x, false).find((h) => !isCut(h.point))
    // In the deviation's colours too the faces are known: the same ray on them, though they are not drawn.
    const hit = (part.mesh ? seen(part.mesh) : null) ?? seen(o)
    const cap = cutLayer.faceAt(ray.ray)
    if (cap && (!hit || cap.distance < hit.distance)) return { cap: true, face: undefined, at: cap.point.toArray(), normal: cap.normal.toArray(), far: cap.distance }
    if (!hit) return null
    const n = hit.object.geometry.getAttribute('normal')
    const normal = [hit.face.a, hit.face.b, hit.face.c].reduce((s, i) => s.add(new THREE.Vector3().fromBufferAttribute(n, i)), new THREE.Vector3()).normalize()
    return { face: hit.object === part.mesh ? part.of[hit.faceIndex] : undefined, at: hit.point.toArray(), normal: normal.toArray(), far: hit.distance }
  }
  /** The ray through a place on the page: { from, dir }. */
  function rayAt(e) {
    aim(e)
    return { from: ray.ray.origin.toArray(), dir: ray.ray.direction.toArray() }
  }
  /**
   * An edge where it was picked ({ near, faces } as edgeAt gives it): { at, sides: [a, b] }, the unit ways square to the edge into each
   * of its two faces; or null. Read off the triangles on it, so it holds after the part is another.
   */
  function edgeFrame({ near, faces } = {}) {
    if (!part?.read || !near || faces?.length !== 2) return null
    const { read } = part
    const corner = (i) => new THREE.Vector3().fromArray(read.positions, 3 * i)
    const at = V(near)
    const side = new THREE.Line3()
    const q = new THREE.Vector3()
    const sides = faces.map((f) => {
      let best = null
      const [from, n] = read.faces[f]?.tris ?? [0, 0]
      for (let t = from; t < from + n; t++)
        for (let k = 0; k < 3; k++) {
          const [a, b, c] = [0, 1, 2].map((j) => corner(read.indices[3 * t + ((k + j) % 3)]))
          const off = side.set(a, b).closestPointToPoint(at, true, q).distanceTo(at)
          if (!best || off < best.off - 1e-5) best = { off, a, b, c }
        }
      if (!best || best.off > 0.05) return null
      const along = best.b.clone().sub(best.a).normalize()
      const into = best.c.clone().sub(best.a)
      return into.addScaledVector(along, -into.dot(along)).normalize().toArray()
    })
    return sides.every(Boolean) ? { at: [...near], sides } : null
  }
  /** The edge a round was put on, as edgeFrame gives one, read off the longest straight run of its faces (their numbers); or null. */
  function roundFrame(which, radius) {
    if (!part?.read) return null
    const { read } = part
    const runs = which.filter((i) => read.faces[i]?.kind === 'cylinder').sort((a, b) => read.faces[b].area - read.faces[a].area)
    for (const i of runs) {
      const [from, n] = read.faces[i].tris
      const at = [...new Set(read.indices.subarray(3 * from, 3 * (from + n)))]
      const edge = edgeOfRound(at.map((k) => ({ p: [...read.positions.subarray(3 * k, 3 * k + 3)], n: [...read.normals.subarray(3 * k, 3 * k + 3)] })), radius)
      if (edge) return edge
    }
    return null
  }
  /**
   * A flat face for the handle on it: { at, normal, rim (its outline, a run of two places a segment) }, by its number and the place picked.
   * pulled { at, dir, by }: the face a feature pulled, read off the end of what it made (which: that feature's faces) and brought
   * back to where it was pulled from, by: how far each way it may have gone.
   */
  function faceFrame(which, { at = null, normal = null, pulled = null } = {}) {
    if (!part?.read) return null
    const { read } = part
    const place = (i) => V(read.faces[i].at)
    const flat = [which].flat().filter((i) => read.faces[i]?.kind === 'plane')
    let [face, back] = [flat[0], 0]
    if (pulled) {
      const dir = V(pulled.dir)
      const far = (i) => place(i).sub(V(pulled.at)).dot(dir)
      face = flat.find((i) => Math.abs(Math.abs(V(read.faces[i].way).dot(dir)) - 1) < 1e-4 && pulled.by.some((k) => Math.abs(far(i) - k) < 0.01))
      if (face !== undefined) back = far(face)
    }
    if (face === undefined) return null
    const ends = outline(read, [face])
    const move = V(pulled?.dir ?? [0, 0, 0]).multiplyScalar(-back)
    const rim = Array.from({ length: ends.length / 6 }, (_, i) => [0, 3].map((k) => new THREE.Vector3().fromArray(ends, 6 * i + k).add(move).toArray()))
    return { at: pulled?.at ?? at ?? read.faces[face].at, normal: pulled?.dir ?? normal ?? read.faces[face].way, rim }
  }
  /** The part's faces under the pointer one behind the other, each as partAt gives it, the first of each. */
  function partThrough(e) {
    if (!part?.mesh?.visible && !part?.coloured?.visible) return []
    aim(e)
    const seen = new Set()
    const got = []
    for (const h of part.mesh ? ray.intersectObject(part.mesh, false) : []) {
      const face = part.of[h.faceIndex]
      if (seen.has(face) || isCut(h.point)) continue
      seen.add(face)
      got.push({ face, at: h.point.toArray(), normal: h.face.normal.toArray(), far: h.distance })
    }
    return got
  }
  /** The scan's point under the pointer: { point, far }, or null. */
  function scanAt(e) {
    if (!scan?.points.visible) return null
    aim(e)
    const reach = across() / 300
    ray.params.Points.threshold = reach
    // By where the point itself is, not where the ray passes it.
    const [xyz, own] = [scan.points.geometry.getAttribute('position'), new THREE.Vector3()]
    const hits = ray.intersectObject(scan.points, false).filter((h) => !isCut(own.fromBufferAttribute(xyz, h.index)))
    if (!hits.length) return null
    // Of the ones met first, the nearest to the ray.
    const hit = hits.filter((h) => h.distance - hits[0].distance < 4 * reach).reduce((a, b) => (b.distanceToRay < a.distanceToRay ? b : a))
    return { point: new THREE.Vector3().fromBufferAttribute(scan.points.geometry.getAttribute('position'), hit.index).toArray(), far: hit.distance }
  }
  /** The reference elements under the pointer, the nearest first: [{ id, far }]. */
  function elementsThrough(e) {
    if (!elementGroup.visible) return []
    aim(e)
    ray.params.Line.threshold = across() / 200
    const far = new Map()
    for (const hit of ray.intersectObjects(elementGroup.children, true)) {
      let o = hit.object
      while (o.userData.element === undefined) o = o.parent
      if (!far.has(o.userData.element)) far.set(o.userData.element, hit.distance)
    }
    return [...far].map(([id, d]) => ({ id, far: d }))
  }
  /** The nearest of them, or null. */
  const elementAt = (e) => elementsThrough(e)[0] ?? null

  /**
   * The sketch drawn with a line within px of the pointer and no face of the part before it: { id, off (px), ends (its
   * lines, six numbers a segment) }, or null. A sketch is drawn whole beside a cutaway, and is met there so too. behind:
   * all of them there, whatever lies before them.
   */
  function sketchAt(e, px, behind = false, among = sketchGroup) {
    const at = aim(e)
    const [w, h] = [el.clientWidth, el.clientHeight]
    const [a, b, onRay, onLine, q] = Array.from({ length: 5 }, () => new THREE.Vector3())
    const near = []
    for (const { userData } of among.children) {
      const best = { id: userData.sketch, ends: userData.ends, off: Infinity, at: null }
      for (let i = 0; i < best.ends.length; i += 6) {
        ray.ray.distanceSqToSegment(a.fromArray(best.ends, i), b.fromArray(best.ends, i + 3), onRay, onLine)
        q.copy(onLine).project(camera)
        const off = Math.hypot(((q.x + 1) / 2) * w - at[0], ((1 - q.y) / 2) * h - at[1])
        if (off <= px && off < best.off) Object.assign(best, { off, at: onLine.clone() })
      }
      if (best.at) near.push(best)
    }
    if (behind) return near.sort((x, y) => x.off - y.off).map(({ id, off, ends }) => ({ id, off, ends }))
    const r = canvas.getBoundingClientRect()
    for (const s of near.sort((x, y) => x.off - y.off)) {
      // Looked at where the line itself is: beside it a sloping face may lie much nearer.
      q.copy(s.at).project(camera)
      const hit = partAt({ clientX: r.left + ((q.x + 1) / 2) * r.width, clientY: r.top + ((1 - q.y) / 2) * r.height })
      if (!hit || s.at.distanceTo(ray.ray.origin) < hit.far + across() / 200) return { id: s.id, off: s.off, ends: s.ends }
    }
    return null
  }

  /** The lines between two faces, { faces: [a, b], ends: six numbers a segment }: list, all; of, those of each face. Made once a shape. */
  function borders() {
    if (part.borders) return part.borders
    const { read } = part
    const key = (i) => [0, 1, 2].map((k) => Math.round(read.positions[3 * i + k] * 1e3)).join()
    // Each face's rim, by where its sides' ends lie; a side in two faces' rims lies between them.
    const sides = new Map()
    read.faces.forEach((f, face) => {
      const rim = new Map()
      for (let t = f.tris[0]; t < f.tris[0] + f.tris[1]; t++)
        for (let k = 0; k < 3; k++) {
          const [a, b] = [read.indices[3 * t + k], read.indices[3 * t + ((k + 1) % 3)]]
          const [p, q] = [key(a), key(b)]
          if (p === q) continue
          const id = p < q ? `${p} ${q}` : `${q} ${p}`
          rim.set(id, rim.has(id) ? null : { a, b, p, q, face })
        }
      for (const [id, s] of rim) {
        if (!s) continue
        if (!sides.has(id)) sides.set(id, [])
        sides.get(id).push(s)
      }
    })
    const pairs = new Map()
    for (const two of sides.values()) {
      if (two.length !== 2) continue
      const faces = [two[0].face, two[1].face].sort((x, y) => x - y)
      if (!pairs.has(faces.join())) pairs.set(faces.join(), { faces, segments: [] })
      pairs.get(faces.join()).segments.push(two[0])
    }
    const list = []
    // Two faces may meet along several lines (a slot's wall and its floor): each run of segments is an edge of its own.
    for (const { faces, segments } of pairs.values()) {
      const at = new Map()
      for (const s of segments)
        for (const p of [s.p, s.q]) {
          if (!at.has(p)) at.set(p, [])
          at.get(p).push(s)
        }
      const left = new Set(segments)
      for (const s of segments) {
        if (!left.delete(s)) continue
        const run = [s]
        for (const r of run) for (const p of [r.p, r.q]) for (const n of at.get(p)) if (left.delete(n)) run.push(n)
        list.push({ faces, ends: run.flatMap(({ a, b }) => [...read.positions.subarray(3 * a, 3 * a + 3), ...read.positions.subarray(3 * b, 3 * b + 3)]) })
      }
    }
    const of = new Map()
    for (const b of list)
      for (const f of b.faces) {
        if (!of.has(f)) of.set(f, [])
        of.get(f).push(b)
      }
    return (part.borders = { list, of })
  }

  /**
   * The part's edge within px of the pointer: { near, faces, ends }, near the point on it by the pointer; or null. hit is
   * partAt's answer: the edges of the face there; beside the part, any edge, the nearest to the eye first; on the cut
   * face, any edge not behind it.
   */
  function edgeAt(e, px, hit) {
    if (!part?.read || look === 'scan' || !shows.part) return null
    const at = aim(e)
    const { list, of } = borders()
    const [w, h] = [el.clientWidth, el.clientHeight]
    const [a, b, onRay, onLine, q] = Array.from({ length: 5 }, () => new THREE.Vector3())
    let best = null
    // The cut face's own depth, counted as "far" is below: flat, a ray starts behind the eye, so its length is no depth.
    const capFar = !hit?.cap ? 0 : camera.flat ? camera.before(q.fromArray(hit.at)) : hit.far
    for (const border of hit?.face !== undefined ? (of.get(hit.face) ?? []) : list) {
      if (border.faces.some((f) => hiddenFaces.has(f))) continue
      for (let i = 0; i < border.ends.length; i += 6) {
        ray.ray.distanceSqToSegment(a.fromArray(border.ends, i), b.fromArray(border.ends, i + 3), onRay, onLine)
        if (isCut(onLine)) continue
        q.copy(onLine).project(camera)
        const off = Math.hypot(((q.x + 1) / 2) * w - at[0], ((1 - q.y) / 2) * h - at[1])
        if (off > px) continue
        const far = camera.flat ? camera.before(onLine) : onLine.distanceTo(camera.position)
        if (hit?.cap && far > capFar * 1.001) continue
        if (!best || (hit ? off < best.off : far < best.far)) best = { near: onLine.toArray(), faces: border.faces, ends: border.ends, off, far }
      }
    }
    return best
  }

  /** Where faces of one set meet faces of another, on the longest edge between them, as edgeFrame gives it; or null. Both by their numbers. */
  function edgeBetween(one, two) {
    const between = part?.read ? borders().list.map((b, i) => [b, i]).filter(([b]) => (one.includes(b.faces[0]) && two.includes(b.faces[1])) || (one.includes(b.faces[1]) && two.includes(b.faces[0]))) : []
    if (!between.length) return null
    const [, i] = between.reduce((a, b) => (b[0].ends.length && lengthOf(b[0].ends) > lengthOf(a[0].ends) ? b : a))
    return edgeFrame(edgeNo(i))
  }
  const lengthOf = (ends) => {
    let l = 0
    for (let i = 0; i < ends.length; i += 6) l += Math.hypot(ends[i] - ends[i + 3], ends[i + 1] - ends[i + 4], ends[i + 2] - ends[i + 5])
    return l
  }

  /** The edges walked (edgewalk.js), made once a shape. */
  const net = () => (part.net ??= edgeNet(borders().list))
  /** An edge as edgeAt gives it, named by its middle. */
  const edgeNo = (i) => {
    const b = borders().list[i]
    return { near: [...middleOf(net().runs[i])], faces: b.faces, ends: b.ends }
  }
  /** The edges an edge (its lines, as edgeAt gives them) goes on into: 'chain', smoothly; 'loop', round a face it lies on. Itself first. */
  function edgesOn(ends, how, face) {
    const i = part?.read ? borders().list.findIndex((b) => b.ends === ends) : -1
    if (i < 0) return []
    return (how === 'chain' ? chainOf(net(), i) : loopOf(net(), i, face)).map(edgeNo)
  }
  /** The part's corner within px of the pointer, of the face there (hit, partAt's answer) or of any: { point }, or null. */
  function cornerAt(e, px, hit) {
    if (!part?.read || look === 'scan' || !shows.part || hit?.cap) return null
    const at = aim(e)
    const list = borders().list
    const of = hit?.face === undefined ? undefined : list.flatMap((b, i) => (b.faces.includes(hit.face) ? [i] : []))
    const [q, v] = [new THREE.Vector3(), new THREE.Vector3()]
    let best = null
    for (const p of cornersOf(net(), of)) {
      if (isCut(v.set(...p))) continue
      q.copy(v).project(camera)
      const off = Math.hypot(((q.x + 1) / 2) * el.clientWidth - at[0], ((1 - q.y) / 2) * el.clientHeight - at[1])
      if (off <= px && (!best || off < best.off)) best = { point: [...p], off }
    }
    return best && { point: best.point }
  }
  /** What of a kind lies in a window drawn over the view (windowmaths.js windowOf): faces by their numbers, edges as edgeAt gives them, elements by their ids. */
  let windows = null
  function inWindow(w, kind) {
    camera.updateMatrixWorld()
    const now = { camera, width: el.clientWidth, height: el.clientHeight }
    windows ??= createWindowPick(renderer)
    if (kind === 'element') return elementGroup.visible ? windows.things(w, now, elementGroup.children).map((o) => o.userData.element) : []
    if (!part?.mesh || look === 'scan' || !shows.part) return []
    Object.assign(now, { mesh: part.mesh, of: part.of, read: part.read, clip: cutLayer.lay() })
    if (kind === 'face') return windows.faces(w, now)
    const list = borders().list.filter((b) => !b.faces.some((f) => hiddenFaces.has(f)))
    const got = new Set(windows.edges(w, now, list))
    return borders().list.flatMap((b, i) => (got.has(b) ? [edgeNo(i)] : []))
  }

  return {
    camera,
    controls,
    canvas,
    scene,
    draw,
    fit,
    view: (name) => !extent().isEmpty() && views.view(name),
    setMouseStyle: (name) => mouse.setStyle(name),
    /** Flat (flatview.js), without perspective, or with it. */
    setFlat(on) {
      camera.setFlat(on)
      draw()
    },
    /** Seen by another camera meanwhile, (the canvas's rect) → camera; null: the view's own again. */
    setThrough(cameraFor) {
      through = cameraFor
      draw()
    },
    setPart,
    setScan,
    moveScan,
    setSurface,
    /** The views and their looks: wear.js set and soup; second: the canvas the second one is copied to, or null. */
    setWear(list, chosen) {
      wear.set(list, chosen)
      draw()
    },
    setSoup(soup) {
      wear.soup(soup)
      draw()
    },
    setSecond(to) {
      second = to
      draw()
    },
    /** Whether the cutaway leaves a place [x, y, z] in the view. */
    cutSees: (p) => cutLayer.seen(V(p)),
    /** 'faces' | 'deviation' | 'scan' */
    setLook(next) {
      look = next
      dress()
    },
    look: () => look,
    /** { part, scan, elements }: whether each is shown. */
    setVisible(next) {
      shows = { ...shows, ...next }
      dress()
    },
    /** Faces left out of the view (those of a hidden body), by their numbers. */
    setHiddenFaces(list) {
      const next = new Set(list)
      if (!part?.read || (next.size === hiddenFaces.size && [...next].every((i) => hiddenFaces.has(i)))) return
      hiddenFaces = next
      buildFaces()
      drop(part.coloured)
      part.coloured = null
      dress()
    },
    setLit,
    setMarks,
    setMisses,
    /** As viewer.js: the part's surface { positions, index }, or null; and a turn to a place of it (places.js sightOf), which then stands so many px right of the view's middle. */
    surface: () => (part?.read ? { positions: part.read.positions, index: part.read.indices } : part?.soup ? { positions: part.soup.positions, index: null } : null),
    lookAt({ at, dir }, reach, right = 0) {
      const half = THREE.MathUtils.degToRad(FOV / 2)
      const far = reach / Math.sin(half)
      const side = Math.hypot(dir[0], dir[1]) < 1e-4 ? V([1, 0, 0]) : new THREE.Vector3(0, 0, 1).cross(V(dir)).normalize()
      views.toPoint(V(at).addScaledVector(side, (-right * 2 * far * Math.tan(half)) / canvas.clientHeight).toArray(), dir, far)
    },
    setElements,
    setSystems,
    setSketches,
    setRims,
    setDrawn,
    setGhost,
    /** fn after every drawing of the view. */
    whenDrawn: (fn) => drawnToo.add(fn),
    rayAt,
    clipped,
    setOpenAs: (fn) => (openAs = fn),
    /** Whether the cutaway leaves a place standing. */
    uncut: (p) => !isCut(V(p)),
    /** From a place in the scan's axes to the screen, sixteen numbers a column after a column; lies: where the scan lies in the part's, the same way, or null. */
    onScreen(lies) {
      camera.updateMatrixWorld()
      const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      if (lies) m.multiply(new THREE.Matrix4().fromArray(lies))
      return [...m.elements]
    },
    edgeFrame,
    edgeBetween,
    roundFrame,
    faceFrame,
    setCutaway,
    cutaway: () => (cutLayer.cut() ? { ...cutLayer.cut() } : null),
    /** Called with the cut as its handle is dragged in the view. */
    onCutaway(fn) {
      onCutaway = fn
    },
    partAt,
    partThrough,
    scanAt,
    elementAt,
    elementsThrough,
    sketchAt,
    /** The open edge of a surface there, as sketchAt gives a sketch: { id: its place in the list, off, ends }. */
    rimAt: (e, px, behind) => sketchAt(e, px, behind, rimGroup),
    edgeAt,
    edgesOn,
    cornerAt,
    inWindow,
    /** The part's faces as its STEP has them: [{ kind, at, way, area, meets, by }]; none where they could not be read. */
    faces: () => part?.read?.faces ?? [],
    /** The part as facemesh.js reads it, its faces with their triangles; null where it has none. */
    read: () => part?.read ?? null,
    /** A place on a face, clear of its edges, and the way it looks there: { at, normal }; off its largest triangle. */
    placeOn(face) {
      const { faces, indices, positions } = part.read
      const [from, n] = faces[face].tris
      const tri = new THREE.Triangle()
      const best = { area: -1, at: new THREE.Vector3(), normal: new THREE.Vector3() }
      for (let k = from; k < from + n; k++) {
        tri.set(...[0, 1, 2].map((j) => new THREE.Vector3().fromArray(positions, 3 * indices[3 * k + j])))
        const area = tri.getArea()
        if (area <= best.area) continue
        best.area = area
        tri.getMidpoint(best.at)
        tri.getNormal(best.normal)
      }
      return { at: best.at.toArray(), normal: best.normal.toArray() }
    },
    /** The box round some of the faces: { min, max }. */
    boxOf(which) {
      const { faces, indices, positions } = part.read
      const b = new THREE.Box3()
      const v = new THREE.Vector3()
      for (const i of which) for (let k = 3 * faces[i].tris[0]; k < 3 * (faces[i].tris[0] + faces[i].tris[1]); k++) b.expandByPoint(v.fromArray(positions, 3 * indices[k]))
      return { min: b.min.toArray(), max: b.max.toArray() }
    },
    has: () => ({ model: Boolean(part), scan: Boolean(scan) }),
    /** The part's own sides across X, Y and Z, mm, or null. */
    size: () => (part ? sidesOf({ min: part.box.min.toArray(), max: part.box.max.toArray() }) : null),
    bounds() {
      const b = extent()
      return b.isEmpty() ? null : { min: b.min.toArray(), max: b.max.toArray() }
    },
    /** Where places lie on the canvas as it is seen now, px: (x, y, z) → [x, y]. */
    onCanvas() {
      camera.updateMatrixWorld()
      const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
      const [W, H] = [el.clientWidth / 2, el.clientHeight / 2]
      return (x, y, z) => {
        const w = m[3] * x + m[7] * y + m[11] * z + m[15]
        return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * W, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * H]
      }
    },
    /** A point of the part's as it lies on the page now: [clientX, clientY]. */
    onPage(p) {
      const r = canvas.getBoundingClientRect()
      camera.updateMatrixWorld()
      const q = V(p).project(camera)
      return [r.left + ((q.x + 1) / 2) * r.width, r.top + ((1 - q.y) / 2) * r.height]
    },
    /** The colours' settings { T, R }, scan (its shares within the tolerance) and measured (the part has readings), or null before there is a part. */
    deviation: () => (dev ? { ...dev, scan: scan?.d ? shares(scan.d, dev.T) : null, measured: Boolean(part?.readings) } : null),
    /** The colours' range, ± mm; and the tolerance they go by, where it is given. */
    setDeviation({ R, T = dev?.T }) {
      if (!dev || !(R > T) || (R === dev.R && T === dev.T)) return
      Object.assign(dev, { T, R })
      paint(part?.coloured, part?.d)
      dress()
    },
    setAccuracy(yes) {
      accuracy = yes
      if (scan) scan.own = null
      dress()
    },
    /** The scan's points and how far each lies from the part, mm (d null: not measured): { no: another where they are others, P, d }, or null. */
    readings: () => (scan ? { no: scan.no, P: scan.points.geometry.getAttribute('position').array, d: scan.d } : null),
    /** Colours for them, three numbers a point, while the dock is open. */
    setReadingColours(own) {
      if (!scan || own.length !== scan.points.geometry.getAttribute('color').array.length) return
      scan.own = own
      dress()
    },
    /** The faces as they are drawn, hidden bodies left out: { read (facemesh.js), of (each drawn triangle's face), shape }, or null; and what lies on them. */
    faceParts: () => (part?.mesh ? { read: part.read, of: part.of, shape: part.mesh.geometry } : null),
    setOver,
    /** The part's triangles, { soup: nine numbers each, of: each one's face }, or null without a part. */
    soup() {
      if (!part) return null
      if (!part.read) return { soup: part.soup.positions, of: new Int32Array(part.soup.positions.length / 9).fill(-1) }
      const { positions: at, indices, faces } = part.read
      const soup = new Float32Array(3 * indices.length)
      for (let i = 0; i < indices.length; i++) for (let k = 0; k < 3; k++) soup[3 * i + k] = at[3 * indices[i] + k]
      const of = new Int32Array(indices.length / 3)
      faces.forEach((f, n) => of.fill(n, f.tris[0], f.tris[0] + f.tris[1]))
      return { soup, of }
    },
    /** Edges by a place on each, as a round takes them (chain: with those they run on into): [{ a, b, sides, normals }] a straight piece (livefield.js rounds); null where one is not there. */
    edgeStrips(places, chain) {
      if (!part?.read) return null
      const list = borders().list
      const want = new Set()
      for (const p of places) {
        const at = V(p)
        let best = null
        const side = new THREE.Line3()
        const q = new THREE.Vector3()
        list.forEach((b, i) => {
          for (let k = 0; k < b.ends.length; k += 6) {
            const off = side.set(new THREE.Vector3().fromArray(b.ends, k), new THREE.Vector3().fromArray(b.ends, k + 3)).closestPointToPoint(at, true, q).distanceTo(at)
            if (!best || off < best.off) best = { off, i }
          }
        })
        if (!best || best.off > 0.1) return null
        for (const i of chain ? chainOf(net(), best.i) : [best.i]) want.add(i)
      }
      const { positions, indices, faces } = part.read
      const name = (P, i) => [0, 1, 2].map((k) => Math.round(P[i + k] * 1e3)).join()
      /** For a face, each of its triangles' sides by its ends: the corner across from it. */
      const sidesOf = new Map()
      const across = (f) => {
        if (sidesOf.has(f)) return sidesOf.get(f)
        const by = new Map()
        for (let t = faces[f].tris[0]; t < faces[f].tris[0] + faces[f].tris[1]; t++)
          for (let k = 0; k < 3; k++) {
            const [a, b, c] = [0, 1, 2].map((j) => 3 * indices[3 * t + ((k + j) % 3)])
            const at = { a, b, c }
            by.set(`${name(positions, a)} ${name(positions, b)}`, at).set(`${name(positions, b)} ${name(positions, a)}`, at)
          }
        sidesOf.set(f, by)
        return by
      }
      const strips = []
      for (const i of want) {
        const { faces: pair, ends } = list[i]
        for (let k = 0; k < ends.length; k += 6) {
          const [a, b] = [[...ends.slice(k, k + 3)], [...ends.slice(k + 3, k + 6)]]
          const along = V(b).sub(V(a)).normalize()
          const on = pair.map((f) => {
            const s = across(f).get(`${name(ends, k)} ${name(ends, k + 3)}`)
            if (!s) return null
            const [p, q, r] = [s.a, s.b, s.c].map((o) => new THREE.Vector3().fromArray(positions, o))
            const into = r.clone().sub(p)
            into.addScaledVector(along, -into.dot(along)).normalize()
            // Its corners go round as the face looks out of the part.
            const normal = q.sub(p).cross(r.sub(p)).normalize()
            return { into: into.toArray(), normal: normal.toArray() }
          })
          if (!on.every(Boolean) || !(along.lengthSq() > 0)) continue
          strips.push({ a, b, sides: on.map((x) => x.into), normals: on.map((x) => x.normal) })
        }
      }
      return strips
    },
    dispose() {
      cancelAnimationFrame(frame)
      cutLayer.dispose()
      sizer.disconnect()
      cube?.dispose()
      views.dispose()
      controls.dispose()
      for (const m of kept.values()) m.dispose()
      windows?.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
