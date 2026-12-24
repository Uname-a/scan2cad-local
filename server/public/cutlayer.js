// SPDX-License-Identifier: AGPL-3.0-only
// The cutaway drawn (STUDIO.md W43), the same in the main window's view
// (viewer.js) and in Studio's (studio/shell-stage.js): the plane the part is
// clipped by, the cut face filled and hatched, the scan's own cut as a line on
// it, the plane's outline, and the handle that drags it. What is worked out is
// cutmath.js.
//
// The filling is by the stencil: the section's sides are drawn as triangles
// from one point, counted up where they are seen from one side and down from
// the other, so what is left is how many bodies lie there: the inside, however
// many outlines and holes there are, and where bodies run into each other. A
// mesh that is not closed has its gaps shut by a straight line across them
// (cutmath.js sectionOf); that, and one whose triangles are not all turned one
// way, turns the stencil over instead: inside is where an odd number do.

import * as THREE from 'three'
import { alongLine, nearestOnScreen } from './boxdrag.js'
import { dragStep } from './lengthfield.js'
import { draggedTo, edgeOn, fromBehind, insideOf, planeOf, reachOf, scanLine, sectionOf, slackFor, spacingOf } from './cutmath.js'

// Which side of the cut a pixel lies on is read where the face covers it, not at the pixel's middle: at the outline of a
// face seen edge-on the middle is off it, and lands far along it, which left specks of what is cut away.
for (const name of ['clipping_planes_pars_vertex', 'clipping_planes_pars_fragment']) THREE.ShaderChunk[name] = THREE.ShaderChunk[name].replace(/(?<!centroid )varying vec3 vClipPosition/, 'centroid varying vec3 vClipPosition')

// Quiet, and darker than the faces' colours (facemesh.js PALETTE), so the cut is told from a face on a light view and a dark one.
const FILL = '#b9c3cf'
const HATCH = '#66758a'
const RIM = '#1b1f24'
const SCAN = '#a34a00'
/** The hatch's lines, about so many px apart, and the lines' widths, px. */
const HATCH_PX = 11
const RIM_PX = 1.6
const SCAN_PX = 2.2
/** The handle's half length, px, and how near it the pointer takes hold. */
const HANDLE_PX = 25

/** The length one pixel has at a place in the view, h px high: by the place's distance, or in a flat view the same everywhere (flatview.js says it for a camera it taught). */
function pixelAt(camera, at, h) {
  if (camera.mmPerPixel) return camera.mmPerPixel(at, h)
  if (camera.isOrthographicCamera) return (camera.top - camera.bottom) / camera.zoom / (h || 1)
  return (at.distanceTo(camera.position) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / (h || 1)
}

/** Lines so many pixels wide, drawn a hair before what they lie on. */
function wideLines(colour, px, order) {
  const m = new THREE.ShaderMaterial({
    uniforms: { colour: { value: new THREE.Color(colour) }, wide: { value: px / 2 }, size: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `
      attribute vec3 other;
      attribute float hand;
      uniform float wide;
      uniform vec2 size;
      void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
        vec2 way = (b.xy / b.w - a.xy / a.w) * size;
        way = length(way) > 0.0 ? normalize(way) : vec2(1.0, 0.0);
        // Out to the side, and past the end by as much, so two that meet leave no notch.
        a.xy += (vec2(-way.y, way.x) * hand - way) * wide * 2.0 / size * a.w;
        a.z -= 4e-5 * a.w;
        gl_Position = a;
      }`,
    fragmentShader: `
      uniform vec3 colour;
      void main() {
        gl_FragColor = vec4(colour, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
  })
  const o = new THREE.Mesh(new THREE.BufferGeometry(), m)
  o.frustumCulled = false
  o.renderOrder = order
  return o
}

/** The view's cutaway. group: what the part stands in; shown(): { part, scan, box } as the view has them now — part, the geometry of the part's surface or null where it is not shown; surface, a mesh that is no solid (a scan's), cut to a line, not filled; scan, its points' positions; box(), the size of what is shown, a Box3 — draw: the view drawn again; onMove(cut): dragged there; onHold: the handle taken hold of. */
export function createCutLayer({ el, canvas, camera, group, shown, accent, draw, onMove, onHold = () => {} }) {
  const all = new THREE.Group()
  all.visible = false
  group.add(all)
  // In the opaque pass, after the part: the stencil, then what it lets through.
  const stencils = [THREE.FrontSide, THREE.BackSide].map((side) => new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc }),
  ))
  const cap = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      uniforms: { fill: { value: new THREE.Color(FILL) }, line: { value: new THREE.Color(HATCH) }, step: { value: 1 } },
      vertexShader: 'attribute vec2 place; varying vec2 on; void main() { on = place; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 fill;
        uniform vec3 line;
        uniform float step;
        varying vec2 on;
        void main() {
          float x = (on.x + on.y) / step;
          float w = fwidth(x);
          float off = abs(fract(x) - 0.5);
          // Seen all but edge-on, the lines run together into their mean.
          float ink = mix(1.0 - smoothstep(0.3 * w, 1.2 * w, off), 0.2, smoothstep(0.25, 0.6, w));
          gl_FragColor = vec4(mix(fill, line, ink), 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilRef: 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  )
  for (const o of stencils) o.renderOrder = 10
  cap.renderOrder = 11
  for (const o of [...stencils, cap]) o.frustumCulled = false
  const rim = wideLines(RIM, RIM_PX, 12)
  const scan = wideLines(SCAN, SCAN_PX, 13)
  // Both lie in the plane: with its depth kept, the part's line came through the scan's, drawn after it, in specks.
  rim.material.depthWrite = false
  const frame = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6 }))
  // The handle: an arrow each way along the plane's direction, seen through the part.
  const handle = new THREE.Group()
  for (const [colour, grow, order] of [['#ffffff', 0.09, 20], [null, 0, 21]]) {
    const m = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, ...(colour ? { color: colour } : {}) })
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.1 + grow, 0.1 + grow, 1.3, 12), m)
    const heads = [1, -1].map((s) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.33 + 1.6 * grow, 0.6 + 2 * grow, 20), m)
      c.position.y = 0.9 * s
      if (s < 0) c.rotation.x = Math.PI
      return c
    })
    for (const o of [shaft, ...heads]) {
      o.renderOrder = order
      handle.add(o)
    }
    if (!colour) handle.userData.paint = m
  }
  all.add(...stencils, cap, rim, scan, frame, handle)

  let cut = null
  /** The cut's plane: worked out (cutmath.js planeOf); as the materials are cut by it, the axes preview's turn in it; the slack taken off. */
  let plane = null
  let slack = 0
  const local = new THREE.Plane()
  const clip = new THREE.Plane()
  const clips = [clip]
  let section = null
  // What the pieces were last made of.
  let made = {}
  let box = null
  let hot = false
  let drag = null
  let away = false
  let later = 0
  let movedAt = -Infinity

  /** Where a place on the plane lies in the part's axes. */
  const lift = (x, y) => new THREE.Vector3(...[0, 1, 2].map((i) => plane.dir[i] * plane.off + plane.u[i] * x + plane.v[i] * y))
  const flat = (p) => [p.x * plane.u[0] + p.y * plane.u[1] + p.z * plane.u[2], p.x * plane.v[0] + p.y * plane.v[1] + p.z * plane.v[2]]

  function setLines(o, lines) {
    const n = lines.length / 4
    const [position, other, hand, index] = [new Float32Array(12 * n), new Float32Array(12 * n), new Float32Array(4 * n), []]
    for (let i = 0; i < n; i++) {
      const [a, b] = [lift(lines[4 * i], lines[4 * i + 1]), lift(lines[4 * i + 2], lines[4 * i + 3])]
      for (const [k, from, to, h] of [[0, a, b, 1], [1, a, b, -1], [2, b, a, 1], [3, b, a, -1]]) {
        from.toArray(position, 12 * i + 3 * k)
        to.toArray(other, 12 * i + 3 * k)
        hand[4 * i + k] = h
      }
      const q = 4 * i
      index.push(q, q + 1, q + 2, q, q + 2, q + 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(position, 3))
    g.setAttribute('other', new THREE.BufferAttribute(other, 3))
    g.setAttribute('hand', new THREE.BufferAttribute(hand, 1))
    g.setIndex(index)
    o.geometry.dispose()
    o.geometry = g
    o.visible = n > 0
  }

  function setCap() {
    const filled = section?.filled
    for (const o of [...stencils, cap]) o.visible = Boolean(filled)
    if (!filled) return
    const sides = [...section.lines, ...section.closers]
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]]
    sides.forEach((x, i) => {
      lo[i % 2] = Math.min(lo[i % 2], x)
      hi[i % 2] = Math.max(hi[i % 2], x)
    })
    const from = lift((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2)
    const fan = new Float32Array((9 * sides.length) / 4)
    for (let i = 0; i < sides.length; i += 4) {
      const at = (9 * i) / 4
      from.toArray(fan, at)
      lift(sides[i], sides[i + 1]).toArray(fan, at + 3)
      lift(sides[i + 2], sides[i + 3]).toArray(fan, at + 6)
    }
    stencils[0].geometry.dispose()
    const fans = new THREE.BufferGeometry()
    fans.setAttribute('position', new THREE.BufferAttribute(fan, 3))
    stencils.forEach((o, i) => {
      o.geometry = fans
      o.material.stencilZPass = !section.wound ? THREE.InvertStencilOp : i ? THREE.DecrementWrapStencilOp : THREE.IncrementWrapStencilOp
    })
    const corners = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]]
    cap.geometry.dispose()
    cap.geometry = new THREE.BufferGeometry().setFromPoints(corners.map((c) => lift(...c)))
    // From the section's own middle: small numbers, where the shader has few digits.
    cap.geometry.setAttribute('place', new THREE.BufferAttribute(Float32Array.from(corners.flatMap((c) => [c[0] - (lo[0] + hi[0]) / 2, c[1] - (lo[1] + hi[1]) / 2])), 2))
    cap.geometry.setIndex([0, 1, 2, 0, 2, 3])
    cap.userData.middle = from
    cap.userData.size = [hi[0] - lo[0], hi[1] - lo[1]]
  }

  /** The plane's outline, a little wider than what is shown, and the handle on the side of it that is nearest the top. */
  function setFrame() {
    const over = box.getSize(new THREE.Vector3()).length() * 0.03
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]]
    for (let i = 0; i < 8; i++) {
      const p = flat(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
      for (const k of [0, 1]) {
        lo[k] = Math.min(lo[k], p[k] - over)
        hi[k] = Math.max(hi[k], p[k] + over)
      }
    }
    frame.geometry.dispose()
    frame.geometry = new THREE.BufferGeometry().setFromPoints([lift(...lo), lift(hi[0], lo[1]), lift(...hi), lift(lo[0], hi[1])])
    // The middle of the side furthest up; in a level plane, of the one toward the home view: from the front.
    const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]
    const sides = [[lo[0], mid[1]], [hi[0], mid[1]], [mid[0], lo[1]], [mid[0], hi[1]]].map((s) => lift(...s))
    const centre = lift(...mid)
    const rank = (p) => (p.z - centre.z) * 3 - (p.y - centre.y) * 0.5 + (p.x - centre.x) * 0.3
    handle.position.copy(sides.reduce((a, b) => (rank(b) > rank(a) ? b : a)))
    handle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...plane.dir))
  }

  function setScanLine(positions) {
    clearTimeout(later)
    later = 0
    const at = plane
    const soon = performance.now() - movedAt < 250
    movedAt = performance.now()
    const make = () => {
      later = 0
      if (at !== plane) return
      if (!spacings.has(positions)) spacings.set(positions, spacingOf(positions))
      setLines(scan, scanLine(positions, plane, spacings.get(positions)))
    }
    if (!positions) return setLines(scan, [])
    if (!soon) return make()
    // Under the hand, by the handle or the slider, the plane goes first: the scan's line comes as it rests.
    scan.visible = false
    later = setTimeout(() => {
      make()
      draw()
    }, 60)
  }
  const spacings = new WeakMap()

  /** Everything as the cut and the view are now, made again only where something is another. */
  function lay() {
    all.visible = false
    if (!cut) return null
    const now = shown()
    const mesh = now.part ?? now.surface ?? null
    const again = made.mesh !== mesh || made.scan !== now.scan
    if (again || !box) {
      box = now.box()
      if (box.isEmpty()) return (box = null)
    }
    if (again || made.cut !== cut) {
      plane = planeOf(cut)
      const size = box.getSize(new THREE.Vector3()).length()
      slack = slackFor(size)
      local.set(new THREE.Vector3(...plane.dir).multiplyScalar(plane.keep), -plane.keep * plane.off + slack)
      section = mesh ? sectionOf(mesh.getAttribute('position').array, mesh.index?.array ?? null, plane, size) : null
      if (section && !now.part) section.filled = false
      setCap()
      // A scan's own mesh gives its line itself; the points of one give it here.
      const own = !now.part && now.surface
      setLines(rim, own || !section ? [] : section.lines)
      if (own) setLines(scan, section.lines)
      else setScanLine(now.scan)
      setFrame()
      made = { cut, mesh, scan: now.scan }
    }
    group.updateMatrixWorld()
    clip.copy(local).applyMatrix4(group.matrixWorld)
    all.visible = Boolean(mesh || now.scan)
    if (!all.visible) return clips
    const [w, h] = [el.clientWidth || 1, el.clientHeight || 1]
    for (const o of [rim, scan]) o.material.uniforms.size.value.set(w, h)
    scan.material.visible = true
    if (cap.visible) {
      // The hatch in the part's own millimetres, so it turns with it; closer or wider by twos as the view is zoomed.
      const middle = cap.userData.middle.clone().applyMatrix4(group.matrixWorld)
      const px = pixelAt(camera, middle, h)
      cap.material.uniforms.step.value = 2 ** Math.round(Math.log2(HATCH_PX * Math.SQRT2 * px))
      // Edge-on, and from behind, the part's cut and the scan's are one line: drawn both, now one and now the other showed through in specks.
      const sight = (camera.isOrthographicCamera ? camera.getWorldDirection(new THREE.Vector3()) : middle.sub(camera.position)).transformDirection(group.matrixWorld.clone().invert()).toArray()
      scan.material.visible = !(rim.visible && (fromBehind(plane, sight) || edgeOn(plane, sight, cap.userData.size, px, Math.max(w, h))))
    }
    frame.visible = handle.visible = !away
    frame.material.color.set(accent())
    handle.userData.paint.color.set(accent()).lerp(new THREE.Color('#ffffff'), hot ? 0.35 : 0)
    handle.scale.setScalar(pixelAt(camera, handle.getWorldPosition(new THREE.Vector3()), h) * HANDLE_PX * (hot ? 1.15 : 1))
    return clips
  }

  // ---- the handle dragged: taken before the view's own listeners (on the canvas, inside), as the box's dots are (viewer.js)
  const place = (e) => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width || 1, h: r.height || 1 }
  }
  function over(e) {
    if (!all.visible || !handle.visible || e.target !== canvas) return false
    const p = place(e)
    const onScreen = [-0.8, -0.4, 0, 0.4, 0.8].map((s) => {
      const q = handle.localToWorld(new THREE.Vector3(0, s, 0)).project(camera)
      return Math.abs(q.z) > 1 ? null : [((q.x + 1) / 2) * p.w, ((1 - q.y) / 2) * p.h]
    })
    // A finger is wider than a mouse's arrow.
    return nearestOnScreen(onScreen, [p.x, p.y], e.pointerType === 'touch' ? 24 : 11) >= 0
  }
  function sight(e) {
    const p = place(e)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((p.x / p.w) * 2 - 1, -(p.y / p.h) * 2 + 1), camera)
    return { origin: ray.ray.origin.toArray(), dir: ray.ray.direction.toArray() }
  }
  function setHot(on) {
    if (on === hot) return
    hot = on
    canvas.style.cursor = on ? (drag ? 'grabbing' : 'grab') : ''
    draw()
  }
  const down = (e) => {
    if (drag || e.button !== 0 || !e.isPrimary || e.defaultPrevented || !over(e)) return
    const line = { point: handle.getWorldPosition(new THREE.Vector3()).toArray(), dir: new THREE.Vector3(...plane.dir).transformDirection(group.matrixWorld).toArray() }
    const from = alongLine(sight(e), line)
    // Looked at end-on: no drag says how far. The press is the view's, to turn it by.
    if (from === null) return
    e.stopPropagation()
    e.preventDefault()
    onHold()
    const reach = reachOf(cut, { min: box.min.toArray(), max: box.max.toArray() })
    drag = { line, from, was: cut, reach: { ...reach, step: dragStep(reach.step) }, pointer: e.pointerId }
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* a made-up event */
    }
    hot = false
    setHot(true)
  }
  const move = (e) => {
    if (!drag) {
      if (!e.buttons && cut) setHot(over(e))
      return
    }
    if (e.pointerId !== drag.pointer) return
    e.stopPropagation()
    const at = alongLine(sight(e), drag.line)
    if (at === null) return
    const next = draggedTo(drag.was, at - drag.from, drag.reach)
    if (next.at !== cut?.at) onMove(next)
  }
  const up = (e) => {
    if (!drag || e.pointerId !== drag.pointer) return
    e.stopPropagation()
    const { was } = drag
    drag = null
    hot = false
    canvas.style.cursor = ''
    // Called off (the pointer taken by the system): the plane as it was.
    if (e.type === 'pointercancel') return onMove(was)
    draw()
  }
  const leave = () => drag || setHot(false)
  const listeners = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]
  for (const [name, fn] of listeners) el.addEventListener(name, fn, true)
  el.addEventListener('pointerleave', leave)

  return {
    /** Cut there (a cut, cutmath.js tidyCut), or whole again (null). */
    set(next) {
      cut = next
      if (cut) return
      drag = null
      box = null
      section = null
      made = {}
      clearTimeout(later)
      if (hot) canvas.style.cursor = ''
      hot = false
    },
    cut: () => cut,
    /** Before each drawing: the pieces laid, and the planes the part's and the scan's materials are to be cut by, or null. */
    lay,
    /** Whether a place (in the world) is on the side that is kept. */
    seen: (p) => !cut || clip.distanceToPoint(p) >= 0,
    /** The cut face where a ray (THREE.Ray, in the world) meets it: { point (in the world), distance, normal }, or null. */
    faceAt(ray) {
      if (!cut || !all.visible || !cap.visible) return null
      const p = ray.intersectPlane(new THREE.Plane(clip.normal.clone(), clip.constant - slack), new THREE.Vector3())
      if (!p || !insideOf(section, flat(group.worldToLocal(p.clone())))) return null
      return { point: p, distance: p.distanceTo(ray.origin), normal: clip.normal.clone().negate() }
    },
    /** The outline and the handle left out of a picture, or shown again. */
    putAway: (on) => (away = on),
    dispose() {
      clearTimeout(later)
      for (const [name, fn] of listeners) el.removeEventListener(name, fn, true)
      el.removeEventListener('pointerleave', leave)
      all.removeFromParent()
      all.traverse((o) => {
        o.geometry?.dispose()
        o.material?.dispose()
      })
    },
  }
}
