// SPDX-License-Identifier: AGPL-3.0-only
// The brush and the lasso in the 3D view (ROADMAP B4): the scan's points drawn
// as a shaded surface, the marked ones in red, and the pointer marking them or
// taking marks back. Which points a stroke takes is worked out in marks.js;
// the page's controls are in tools/brush.js. The left button (or one finger, or a pen)
// marks; the other buttons move the view as they always do.

import * as THREE from 'three'
import { Marks, insideLasso, nearLine, pickPoint, pointsIn, project, screenIndex, seenPoints, thinOutline, unpackBits } from './marks.js'

const MARKED = '#ff2d55'
const AIM = { add: '#ff2d55', back: '#2b8a3e' }

export function createMarkLayer({ el, camera, renderer, group, draw, scanColour }) {
  const canvas = renderer.domElement
  let points = null // the THREE.Points
  let data = null // { positions, normals, spacing, total }
  let marks = null
  let colours = null // r g b of the unmarked, shaded; the marked take MARKED
  let tool = ''
  let mode = 'add'
  let radius = 4
  let through = false
  let stroke = null // { value, seen, last, outline, projected }
  let aim = null // where the pointer is, in the canvas's pixels; null when it is elsewhere
  let keyAim = null // the same, moved by the keys
  let queued = false
  let moves = []
  let seenKey = ''
  let seenNow = null
  let onChange = () => {}
  let shown = false

  const marked = new THREE.Color(MARKED)
  const ring = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: AIM.add, transparent: true, opacity: 0.22, depthWrite: false }))
  ring.visible = false
  ring.renderOrder = 3
  group.add(ring)
  // The lasso's line, drawn over the view.
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'lasso')
  svg.setAttribute('aria-hidden', 'true')
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polygon')
  svg.appendChild(line)
  el.appendChild(svg)

  const size = () => ({ w: canvas.clientWidth, h: canvas.clientHeight })

  /** The points' way to the screen as it is now, where the eye is among them, and how many mm a pixel covers at a depth. */
  function look() {
    camera.updateMatrixWorld()
    group.updateMatrixWorld(true)
    const { w, h } = size()
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld)
    const eye = group.worldToLocal(camera.position.clone()).toArray()
    // In the flat view (flatview.js) a pixel covers as much at every depth, and every point is looked at the same way: as from far off.
    const perPixel = camera.flat ? () => camera.mmPerPixel(null, h) : (depth) => (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h
    if (camera.flat) eye.splice(0, 3, ...group.worldToLocal(new THREE.Vector3(0, 0, 1e4 * camera.position.distanceTo(camera.lookAbout)).applyMatrix4(camera.matrixWorld)).toArray())
    return { m: m.elements, eye, perPixel, w, h }
  }

  /** The points seen from here: worked out once a view, as a stroke or the aim asks. */
  function seen(v) {
    const key = `${Array.from(v.m, (x) => x.toFixed(6)).join()}/${v.w}x${v.h}`
    if (key !== seenKey) {
      const projected = project(data.positions, v.m, v.w, v.h)
      seenNow = { mask: seenPoints({ positions: data.positions, normals: data.normals, spacing: data.spacing, projected, w: v.w, h: v.h, perPixel: v.perPixel, eye: v.eye }), projected, index: screenIndex(projected, v.w, v.h) }
      seenKey = key
    }
    return seenNow
  }

  const ray = new THREE.Raycaster()
  /** The point of the scan under a pixel of the canvas, or -1. */
  function pick([px, py], v = look()) {
    ray.setFromCamera(new THREE.Vector2((px / v.w) * 2 - 1, 1 - (py / v.h) * 2), camera)
    const from = group.worldToLocal(ray.ray.origin.clone())
    const dir = group.worldToLocal(ray.ray.origin.clone().add(ray.ray.direction)).sub(from).normalize().toArray()
    const far = new THREE.Vector3(...data.centre).distanceTo(new THREE.Vector3(...v.eye))
    const reach = Math.max(1.5 * data.spacing, 4 * v.perPixel(far))
    const s = seen(v)
    const r = reach / v.perPixel(s.index.nearest)
    return pickPoint(data.positions, from.toArray(), dir, reach, s.mask, pointsIn(s.index, px - r, py - r, px + r, py + r))
  }

  const place = (i) => [data.positions[3 * i], data.positions[3 * i + 1], data.positions[3 * i + 2]]

  function paintPoint(i) {
    const o = 3 * i
    const a = points.geometry.getAttribute('color').array
    if (marks.flags[i]) {
      a[o] = marked.r * 255
      a[o + 1] = marked.g * 255
      a[o + 2] = marked.b * 255
    } else {
      a[o] = colours[o]
      a[o + 1] = colours[o + 1]
      a[o + 2] = colours[o + 2]
    }
  }
  function paintAll() {
    for (let i = 0; i < marks.flags.length; i++) paintPoint(i)
    points.geometry.getAttribute('color').needsUpdate = true
  }

  function set(i, value) {
    if (marks.set(i, value)) paintPoint(i)
  }

  function showAim(at, v = look()) {
    const i = tool === 'brush' && at && data ? pick(at, v) : -1
    ring.visible = i >= 0
    if (i >= 0) {
      ring.position.set(...place(i))
      ring.scale.setScalar(radius)
      ring.material.color.set(AIM[stroke ? (stroke.value ? 'add' : 'back') : mode])
    }
    return i
  }

  /** The brush moved to a pixel: what lies round the way there marked. */
  function brushTo(at, v) {
    const i = pick(at, v)
    if (i < 0) {
      stroke.last = null
      return
    }
    const p = place(i)
    // A step longer than the brush and off across a gap is a new dab, not a swath through the air.
    const from = stroke.last && Math.hypot(...p.map((x, k) => x - stroke.last.p[k])) < Math.max(4 * radius, 3 * v.perPixel(stroke.depth) * Math.hypot(at[0] - stroke.last.at[0], at[1] - stroke.last.at[1])) ? stroke.last.p : p
    const s = seen(v)
    // The screen round the way there, as wide as the brush is at the nearest point (and a pick's slip).
    const r = (radius + 1.5 * data.spacing) / v.perPixel(s.index.nearest) + 8
    const back = from === p ? at : stroke.last.at
    const among = pointsIn(s.index, Math.min(at[0], back[0]) - r, Math.min(at[1], back[1]) - r, Math.max(at[0], back[0]) + r, Math.max(at[1], back[1]) + r)
    nearLine(data.positions, from, p, radius, through ? null : stroke.seen, (j) => set(j, stroke.value), among)
    stroke.last = { p, at }
  }

  function showLasso(outline) {
    line.setAttribute('points', outline.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '))
    svg.classList.toggle('back', mode === 'back')
  }

  // The pointer's moves gathered and worked over once a frame, however many came.
  function soon() {
    if (queued) return
    queued = true
    requestAnimationFrame(step)
  }
  function step() {
    queued = false
    if (!data) return
    const v = look()
    if (stroke && tool === 'brush') {
      // A quick mouse sends more moves than a frame has time for: a few of them, the last always.
      const every = Math.ceil(moves.length / 4)
      moves.forEach((at, i) => (moves.length - 1 - i) % every === 0 && brushTo(at, v))
      points.geometry.getAttribute('color').needsUpdate = true
      onChange()
    } else if (stroke && tool === 'lasso') {
      stroke.outline.push(...moves)
      showLasso(stroke.outline)
    }
    moves = []
    showAim(aim ?? keyAim, v)
    draw()
  }

  function begin(at, value) {
    marks.begin()
    const v = look()
    const s = seen(v)
    stroke = { value, seen: s.mask, projected: s.projected, last: null, outline: [at], depth: new THREE.Vector3(...data.centre).distanceTo(new THREE.Vector3(...v.eye)) }
    moves = [at]
    soon()
  }
  function end(keep = true) {
    if (!stroke) return
    if (tool === 'brush') {
      const v = look()
      for (const at of moves) brushTo(at, v)
    } else if (keep) {
      const outline = thinOutline([...stroke.outline, ...moves])
      insideLasso(stroke.projected, outline, through ? null : stroke.seen, (i) => set(i, stroke.value))
    }
    moves = []
    stroke = null
    showLasso([])
    marks.commit()
    points.geometry.getAttribute('color').needsUpdate = true
    onChange()
    soon()
  }

  const at = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  let pointer = null
  // Taken before the view's own listeners (on the canvas, inside): a stroke neither turns the view nor picks a point.
  const down = (e) => {
    if (!tool || !data || e.target !== canvas || e.button !== 0 || !e.isPrimary || stroke) return
    e.stopPropagation()
    e.preventDefault()
    el.focus({ preventScroll: true })
    pointer = e.pointerId
    try {
      el.setPointerCapture(pointer)
    } catch {
      /* a made-up event */
    }
    aim = at(e)
    keyAim = null
    // Ctrl held: the other way round, for this stroke.
    const value = (mode === 'add') !== (e.ctrlKey || e.metaKey) ? 1 : 0
    begin(aim, value)
  }
  const move = (e) => {
    if (!tool || !data) return
    if (stroke) {
      if (e.pointerId !== pointer) return
      e.stopPropagation()
      for (const c of e.getCoalescedEvents?.() ?? []) moves.push(at(c))
      moves.push((aim = at(e)))
      return soon()
    }
    if (e.buttons) {
      ring.visible = false
      return
    }
    aim = at(e)
    keyAim = null
    soon()
  }
  const up = (e) => {
    if (!stroke || e.pointerId !== pointer) return
    e.stopPropagation()
    if (e.type === 'pointerup') return end()
    // Called off (a second finger, or the pointer taken by the system): no mark of it stays.
    moves = []
    stroke = aim = null
    showLasso([])
    if (marks.drop()) paintAll()
    onChange()
    soon()
  }
  const leave = () => {
    if (stroke) return
    aim = null
    soon()
  }
  el.addEventListener('pointerdown', down, true)
  el.addEventListener('pointermove', move, true)
  el.addEventListener('pointerup', up, true)
  el.addEventListener('pointercancel', up, true)
  el.addEventListener('pointerleave', leave)

  function drop() {
    if (points) {
      group.remove(points)
      points.geometry.dispose()
      points.material.dispose()
    }
    points = data = marks = colours = stroke = aim = keyAim = null
    seenKey = ''
    seenNow = null
    ring.visible = false
    showLasso([])
  }

  return {
    /** The scan's points to mark (marks.js unpackPoints), with the marks made before. */
    load({ header, positions, normals, bits }) {
      drop()
      const n = positions.length / 3
      marks = new Marks(n, bits ? unpackBits(bits, n) : null)
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(3 * n), 3, true))
      geometry.computeBoundingBox()
      data = { positions, normals, spacing: header.spacing, total: header.total, centre: geometry.boundingBox.getCenter(new THREE.Vector3()).toArray() }
      // Shaded by the way each point faces, so the surface reads; a light from the front, right and above.
      const base = new THREE.Color(scanColour())
      const l = [0.45, -0.6, 0.66]
      colours = new Uint8Array(3 * n)
      for (let i = 0, o = 0; i < n; i++, o += 3) {
        const s = normals ? 0.35 + 0.65 * Math.abs(normals[o] * l[0] + normals[o + 1] * l[1] + normals[o + 2] * l[2]) / 127 : 0.8
        colours[o] = 255 * base.r * s
        colours[o + 1] = 255 * base.g * s
        colours[o + 2] = 255 * base.b * s
      }
      points = new THREE.Points(geometry, new THREE.PointsMaterial({ vertexColors: true, size: 2, sizeAttenuation: false }))
      points.visible = shown
      group.add(points)
      paintAll()
      draw()
    },
    get loaded() {
      return Boolean(data)
    },
    drop,
    show(on) {
      shown = on
      if (points) points.visible = on
      if (!on) this.setTool('')
      draw()
    },
    bounds: () => (points?.visible ? points.geometry.boundingBox : null),
    /** 'brush', 'lasso', or '' for neither. */
    setTool(name) {
      end(false)
      tool = data ? name : ''
      keyAim = null
      ring.visible = false
      el.classList.toggle('marking', Boolean(tool))
      draw()
    },
    setMode(m) {
      mode = m
    },
    setRadius(mm) {
      radius = mm
      if (ring.visible) ring.scale.setScalar(mm)
      draw()
    },
    setThrough(on) {
      through = on
    },
    /** The brush aimed by the keys: moved dx, dy pixels from where it is (the view's middle to begin with). */
    nudgeAim(dx, dy) {
      if (tool !== 'brush') return
      const { w, h } = size()
      const from = aim ?? keyAim ?? [w / 2, h / 2]
      keyAim = [Math.min(w, Math.max(0, from[0] + dx)), Math.min(h, Math.max(0, from[1] + dy))]
      aim = null
      soon()
    },
    /** The brush put down once where it aims; other: the other way round. */
    dab(other = false) {
      if (tool !== 'brush' || stroke) return
      const { w, h } = size()
      if (!aim && !keyAim) keyAim = [w / 2, h / 2]
      begin(aim ?? keyAim, (mode === 'add') !== other ? 1 : 0)
      end()
    },
    undo() {
      end(false)
      if (marks?.undo()) paintAll()
      onChange()
      draw()
    },
    redo() {
      end(false)
      if (marks?.redo()) paintAll()
      onChange()
      draw()
    },
    clear() {
      end(false)
      if (marks?.clear()) paintAll()
      onChange()
      draw()
    },
    /** How it stands: { count, of (the points shown), canUndo, changed, share }, or null before the points are loaded. */
    state: () => (marks ? { count: marks.count, of: marks.flags.length, canUndo: marks.canUndo, changed: marks.changed, share: marks.share } : null),
    flags: () => marks?.flags ?? null,
    /** A point as wide as its neighbours are apart, so the points cover what lies behind them. */
    beforeDraw() {
      if (!points?.visible) return
      const { h } = size()
      const mmPerPx = camera.mmPerPixel(new THREE.Vector3(...data.centre).applyMatrix4(group.matrixWorld), h)
      points.material.size = Math.min(14, Math.max(2, (1.5 * data.spacing) / mmPerPx))
    },
    onChange(fn) {
      onChange = fn
    },
    dispose() {
      drop()
      for (const [type, fn] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]]) el.removeEventListener(type, fn, true)
      el.removeEventListener('pointerleave', leave)
      el.classList.remove('marking')
      svg.remove()
      group.remove(ring)
      ring.geometry.dispose()
      ring.material.dispose()
    },
  }
}
