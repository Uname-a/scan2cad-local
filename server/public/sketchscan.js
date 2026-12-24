// SPDX-License-Identifier: AGPL-3.0-only
// The scan itself under the sketch (STUDIO.md W67), for the sketch editor of
// both windows (sketcher.js): beside "Cut at", Show has the cut's line alone,
// as ever, or the scan — its triangles shaded where it is a mesh, its points
// where it is a cloud — seen square to the sheet and moved with it.
//
// It is drawn on a canvas of its own behind the sheet, and again only when the
// view, how much of it is shown or how strongly changes: a piece dragged draws
// the sheet's lines and nothing here. One view serves both (sketchview.js).
//
// Seen square, what lies nearest the sheet is on top, whichever side of it,
// and is drawn strongest; walls standing square to the sheet have no width
// there, so their edges are drawn over the rest as lines, and a bore under a
// face is seen. Turned, it is seen as it stands. In Studio the turned sheet is
// seen through over Studio's own view instead (host.scan.through).

import { t, mark } from './i18n.js'
import { dragAction, styleName } from './navstyles.js'
import { lookOf, placedOn, scanUnder, toSheetMatrix, wallEdges } from './sketchview.js'

const $ = (s) => document.querySelector(s)
/** The drag that turns, by the mouse style chosen (navstyles.js dragAction). */
const TURNS = {
  fusion: mark('Shift + middle-drag'),
  solidworks: mark('Middle-drag'),
  freecad: mark('Middle and left buttons held'),
  scan2cad: mark('Middle-drag'),
}

const VERTEX = `
uniform float size;
out vec3 at;
void main() {
  at = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  gl_PointSize = size;
}`
const FRAGMENT = `
precision highp float;
uniform vec3 colour;
uniform vec3 eye;
uniform float strength;
uniform float within;
uniform float far;
uniform bool square;
in vec3 at;
out vec4 shown;
void main() {
  float off = abs(at.z);
  if (within > 0.0 && off > within) discard;
  float lit = 1.0;
#ifdef MESH
  lit = 0.35 + 0.65 * abs(dot(normalize(cross(dFdx(at), dFdy(at))), eye));
#endif
#ifdef DOTS
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
#endif
  // Turned, the shape is what is looked at: its far side paler, not gone.
  float a = strength * mix(1.0, square ? 0.2 : 0.55, clamp(off / far, 0.0, 1.0));
  shown = vec4(colour * lit * a, a);
  gl_FragDepth = square ? clamp(off / far, 0.0, 0.999) : gl_FragCoord.z;
}`

/**
 * svg: the sheet; host(): the editor's host, whose scan is { ui() (the settings' ui part, or a promise of it),
 * keep(ui) (some of them kept), through(cameraFor | null) (Studio: its own view shown through, or not) }; redraw():
 * the sheet and this drawn again; say(text); switched(on): the scan shown, or no more.
 */
export function initSketchScan({ svg, host, redraw, say, switched }) {
  /** What the person chose. */
  let how = { show: 'cut', within: 0, strength: 60, style: styleName() }
  /** The part open: { job, frame, xyz (the scan's, in the sheet's axes), mesh, far, stamp, asked } or null. */
  let open = null
  let gl = null
  let making = null
  let drawnKey = ''
  let through = false
  let keepTimer = 0
  const canvas = document.createElement('canvas')
  canvas.className = 'sk-scan'
  canvas.hidden = true
  canvas.setAttribute('aria-hidden', 'true')
  svg.before(canvas)

  const on = () => Boolean(open) && how.show === 'scan'

  // ---- the choice

  const keep = () => {
    clearTimeout(keepTimer)
    keepTimer = setTimeout(() => Promise.resolve(host().scan?.keep({ sketchShow: how.show, sketchWithin: how.within, sketchStrength: how.strength })).catch(() => {}), 400)
  }
  function sync() {
    $('#sk-show').value = how.show
    $('#sk-within').value = how.within > 0 ? String(how.within) : ''
    $('#sk-strength').value = String(how.strength)
    $('#sk-scan-how').hidden = $('#sk-take').hidden = !on()
    canvas.hidden = !on()
    svg.classList.toggle('sk-over', on())
    if (!on()) see(null)
  }
  $('#sk-show').onchange = () => {
    how.show = $('#sk-show').value === 'scan' ? 'scan' : 'cut'
    keep()
    sync()
    switched(on())
    load()
    redraw()
  }
  $('#sk-within').oninput = () => {
    const v = Number($('#sk-within').value)
    how.within = v > 0 ? Math.min(v, 10000) : 0
    keep()
    redraw()
  }
  $('#sk-strength').oninput = () => {
    how.strength = Number($('#sk-strength').value)
    keep()
    redraw()
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => on() && redraw())

  // ---- the scan

  /** Asked for once a part opened, when it is first shown: its points, and a mesh's triangles in their place as they come. */
  async function load() {
    const mine = open
    if (!on() || !mine.frame || mine.asked) return
    mine.asked = true
    const get = (what) => fetch(`/api/jobs/${mine.job}/${what}`).then((r) => (r.ok && r.status !== 204 ? r.arrayBuffer() : null), () => null)
    const lay = (buffer, mesh) => {
      if (open !== mine || !buffer?.byteLength) return
      const m = toSheetMatrix(mine.frame)
      mine.xyz = placedOn(m, new Float32Array(buffer))
      mine.mesh = mesh
      mine.far = 1e-3
      mine.reach = 1
      for (let i = 0; i < mine.xyz.length; i += 3) {
        mine.far = Math.max(mine.far, Math.abs(mine.xyz[i + 2]))
        mine.reach = Math.max(mine.reach, Math.abs(mine.xyz[i]), Math.abs(mine.xyz[i + 1]), Math.abs(mine.xyz[i + 2]))
      }
      mine.stamp = (mine.stamp ?? 0) + 1
      redraw()
    }
    const mesh = get('scan-mesh')
    // The points are there at once; the engine writes the triangles when the steps before are done.
    const points = await get('scan-points')
    if (!mine.xyz) lay(points, false)
    lay(await mesh, true)
    if (open === mine && !mine.xyz) say(t('This part has no scan to show.'))
  }

  // ---- drawing

  /** The graphics, made when the scan is first shown; three.js is read then. */
  async function graphics() {
    const THREE = await import('three')
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    const scene = new THREE.Scene()
    const shared = { colour: { value: new THREE.Color() }, eye: { value: new THREE.Vector3() }, strength: { value: 1 }, within: { value: 0 }, far: { value: 1 }, square: { value: true }, size: { value: 2 } }
    const material = (defines, more = {}, own = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines, uniforms: { ...shared, ...own }, side: THREE.DoubleSide, blending: THREE.NoBlending, ...more })
    const ink = { value: new THREE.Color() }
    // What was drawn is replaced, not mixed: the nearest to the sheet alone is seen in each place.
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material({ MESH: '' }))
    const dots = new THREE.Points(new THREE.BufferGeometry(), material({ DOTS: '' }))
    const walls = new THREE.LineSegments(new THREE.BufferGeometry(), material({}, { depthTest: false, depthWrite: false, transparent: true, blending: THREE.NormalBlending, premultipliedAlpha: true }, { colour: ink }))
    walls.renderOrder = 1
    for (const o of [mesh, dots, walls]) o.frustumCulled = false
    scene.add(mesh, dots, walls)
    let stamp = null
    let sized = ''
    const fill = (o, xyz) => {
      o.geometry.dispose()
      o.geometry = new THREE.BufferGeometry()
      if (xyz) o.geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
      o.visible = Boolean(xyz?.length)
    }
    return {
      THREE,
      draw(view, w, h, colours) {
        if (stamp !== open.stamp) {
          stamp = open.stamp
          fill(mesh, open.mesh ? open.xyz : null)
          fill(dots, open.mesh ? null : open.xyz)
          fill(walls, open.mesh ? wallEdges(open.xyz) : null)
        }
        const ratio = Math.min(devicePixelRatio, 2)
        // Only where it changed: a canvas given its size again is made anew.
        if (sized !== `${w} ${h} ${ratio}`) {
          sized = `${w} ${h} ${ratio}`
          renderer.setPixelRatio(ratio)
          renderer.setSize(w, h, false)
        }
        const look = lookOf(view.turn)
        shared.colour.value.set(colours.scan).convertLinearToSRGB()
        ink.value.set(colours.ink).convertLinearToSRGB()
        shared.eye.value.set(...look.n)
        shared.strength.value = how.strength / 100
        shared.within.value = how.within
        shared.far.value = how.within > 0 ? how.within : open.far
        shared.square.value = !view.turn
        shared.size.value = 2.2 * ratio
        walls.visible = open.mesh && !view.turn
        renderer.render(scene, cameraAt(THREE, view, look, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 }, open.reach))
      },
      empty: () => {
        for (const o of [mesh, dots, walls]) fill(o, null)
        stamp = null
      },
    }
  }

  /** The view as three.js's camera, in the axes frame gives the sheet's in (none: the sheet's own); edges: px from the middle. */
  function cameraAt(THREE, view, look, edges, reach, frame = null) {
    const k = view.k
    const camera = new THREE.OrthographicCamera(edges.left / k, edges.right / k, edges.top / k, edges.bottom / k, 0, 1)
    const V = (p) => {
      if (!frame) return new THREE.Vector3(...p)
      const [u, v] = [new THREE.Vector3(...frame.basisU), new THREE.Vector3(...frame.basisV)]
      return new THREE.Vector3().crossVectors(u, v).multiplyScalar(p[2]).addScaledVector(u, p[0]).addScaledVector(v, p[1])
    }
    const middle = [view.c[0], view.c[1], view.turn?.w ?? 0]
    // Far enough back for all of the scan, wherever the middle was moved to.
    const back = 2 * reach + Math.hypot(...middle) + 1
    const n = V(look.n)
    camera.far = 2 * back
    camera.updateProjectionMatrix()
    camera.matrixAutoUpdate = false
    camera.matrix.makeBasis(V(look.r), V(look.up), n)
    camera.position.copy(V(middle)).addScaledVector(n, back)
    if (frame) camera.position.add(new THREE.Vector3(...frame.origin))
    camera.matrix.setPosition(camera.position)
    camera.updateMatrixWorld(true)
    return camera
  }

  /** Studio's own view seen through the turned sheet, or no more. */
  function see(cameraFor) {
    if (!cameraFor && !through) return
    through = Boolean(cameraFor)
    host().scan.through(cameraFor)
  }

  return {
    on,
    /** A part's sketch opened: what is shown as it was left. */
    async open(job) {
      const mine = (open = { job, frame: null, asked: false })
      drawnKey = ''
      sync()
      const ui = (await Promise.resolve(host().scan?.ui()).catch(() => null)) ?? {}
      if (open !== mine) return
      how = { show: ui.sketchShow === 'scan' ? 'scan' : 'cut', within: ui.sketchWithin > 0 ? ui.sketchWithin : 0, strength: ui.sketchStrength ?? 60, style: styleName(ui.mouseStyle) }
      sync()
      switched(on())
      load()
      redraw()
    },
    /** Where the sheet lies in the part, from the engine's answer. */
    place(frame) {
      if (!open || open.frame || !frame) return
      open.frame = frame
      load()
    },
    close() {
      open = null
      sync()
      gl?.empty()
    },
    /** Under the sheet as it is seen now; does nothing where it is there already. rect: the sheet's on the page. */
    draw(view, rect) {
      if (!on() || !view || !rect.width) return
      const own = Boolean(view.turn && host().scan?.through && gl && open.frame)
      canvas.hidden = own
      const root = getComputedStyle(document.documentElement)
      const colours = { scan: root.getPropertyValue('--scan').trim(), ink: root.getPropertyValue('--ink').trim() }
      const box = canvas.parentElement.getBoundingClientRect()
      const key = JSON.stringify([view, rect.left - box.left, rect.top - box.top, rect.width, rect.height, how, open.stamp, colours, devicePixelRatio, own])
      if (key === drawnKey) return
      Object.assign(canvas.style, { left: `${rect.left - box.left}px`, top: `${rect.top - box.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
      if (!gl) {
        making ??= graphics().then(
          (g) => {
            gl = g
            redraw()
          },
          () => say(t('The scan needs WebGL to be shown, which this window does not have.')),
        )
        return
      }
      drawnKey = key
      if (own) {
        const { frame, reach = 1000 } = open
        const [x, y] = [rect.left + rect.width / 2, rect.top + rect.height / 2]
        return see((r) => cameraAt(gl.THREE, view, lookOf(view.turn), { left: r.left - x, right: r.right - x, top: y - r.top, bottom: y - r.bottom }, reach, frame))
      }
      see(null)
      if (open.xyz) gl.draw(view, rect.width, rect.height, colours)
    },
    /** The scan's place at (x, y), pixels from the sheet's middle, on the sheet: [u, v], or null. */
    under(view, at) {
      if (!on() || !open.xyz) return null
      const p = scanUnder(view, { points: open.xyz, mesh: open.mesh }, at, { within: how.within })
      return p && [p[0], p[1]]
    },
    /** What a drag with these buttons does, by the mouse style chosen: 'turn', 'pan', 'zoom' or null. */
    action: (e) => dragAction(how.style, e),
    /** How the sheet is turned, in words. */
    turnWords: () => t('{drag} turns the sheet and the scan, F lays them square again.', { drag: t(TURNS[how.style]) }),
  }
}
