// SPDX-License-Identifier: AGPL-3.0-only
// The 3D view inside a copy to send (server sendcopy.js, ROADMAP.md D9): the part turned, moved and zoomed in any
// browser, in the deviation's colours or plain. Written into that one file by its own source, so it stands on nothing
// outside itself: no import, no library, WebGL as every browser has it.

/**
 * The view started on a page: root the document's window; about = { min, size (mm), corners, triangles, segments, dMax,
 * T, R, colours (deviation.js SCALE) or null for none }; the mesh as sendcopy.js packs it, base64, in #mesh. False
 * where the browser has no WebGL: the page shows its picture then.
 */
export function copyView(root, about) {
  const doc = root.document
  const canvas = doc.getElementById('view')
  const gl = canvas.getContext('webgl2', { antialias: true }) || canvas.getContext('webgl', { antialias: true })
  if (!gl || !(gl.createVertexArray || gl.getExtension('OES_element_index_uint'))) return false
  const text = root.atob(doc.getElementById('mesh').textContent.trim())
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  const cornersEnd = 12 * about.corners
  const trianglesEnd = cornersEnd + 12 * about.triangles

  const VERTEX = `
    attribute vec3 aAt; attribute float aD; attribute vec4 aWay;
    uniform vec3 uMin, uSize, uMid, uRight, uUp, uTo; uniform vec2 uMove, uScale; uniform float uDeep, uLift;
    varying vec3 vWay; varying float vD, vRead;
    void main() {
      vec3 p = uMin + aAt * uSize - uMid;
      vWay = vec3(dot(aWay.xyz, uRight), dot(aWay.xyz, uUp), dot(aWay.xyz, uTo));
      vRead = aWay.w; vD = aD * aWay.w;
      gl_Position = vec4((dot(p, uRight) + uMove.x) * uScale.x, (dot(p, uUp) + uMove.y) * uScale.y, -dot(p, uTo) * uDeep - uLift, 1.0);
    }`
  const PIXEL = `
    precision highp float;
    uniform float uMax, uT, uR, uColoured, uLine;
    uniform vec3 uWithin, uOutNear, uOutFar, uInNear, uInFar, uNone, uPlain;
    varying vec3 vWay; varying float vD, vRead;
    void main() {
      if (uLine > 0.5) { gl_FragColor = vec4(0.1, 0.12, 0.16, 1.0); return; }
      vec3 c = uPlain;
      if (uColoured > 0.5) {
        float d = vRead > 0.0 ? vD / vRead * uMax : 0.0;
        float t = uR > uT ? clamp((abs(d) - uT) / (uR - uT), 0.0, 1.0) : 1.0;
        c = vRead < 0.5 ? uNone : abs(d) <= uT ? uWithin : d > 0.0 ? mix(uOutNear, uOutFar, t) : mix(uInNear, uInFar, t);
      }
      vec3 n = normalize(vWay);
      if (n.z < 0.0) n = -n;
      gl_FragColor = vec4(c * (0.42 + 0.62 * max(0.0, dot(n, vec3(-0.27, 0.41, 0.87)))), 1.0);
    }`

  let uniform = null
  let mesh = null
  let index = null
  let lines = null
  /** Everything given to the graphics card: again where it was lost, as on a phone after another app. */
  function load() {
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, PIXEL]]) {
      const s = gl.createShader(kind)
      gl.shaderSource(s, source)
      gl.compileShader(s)
      gl.attachShader(program, s)
    }
    ;['aAt', 'aD', 'aWay'].forEach((name, i) => gl.bindAttribLocation(program, i, name))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false
    gl.useProgram(program)
    uniform = (name) => gl.getUniformLocation(program, name)
    const give = (target, from, to) => {
      const b = gl.createBuffer()
      gl.bindBuffer(target, b)
      gl.bufferData(target, bytes.subarray(from, to), gl.STATIC_DRAW)
      return b
    }
    mesh = give(gl.ARRAY_BUFFER, 0, cornersEnd)
    index = give(gl.ELEMENT_ARRAY_BUFFER, cornersEnd, trianglesEnd)
    lines = give(gl.ARRAY_BUFFER, trianglesEnd, bytes.length)
    gl.enable(gl.DEPTH_TEST)
    gl.enableVertexAttribArray(0)
    gl.uniform3fv(uniform('uMin'), about.min)
    gl.uniform3fv(uniform('uSize'), about.size)
    gl.uniform3fv(uniform('uMid'), about.min.map((v, k) => v + about.size[k] / 2))
    gl.uniform3fv(uniform('uPlain'), [0.72, 0.77, 0.83])
    if (about.colours) {
      gl.uniform1f(uniform('uMax'), about.dMax)
      gl.uniform1f(uniform('uT'), about.T)
      gl.uniform1f(uniform('uR'), about.R)
      for (const [name, c] of Object.entries(about.colours)) gl.uniform3fv(uniform(`u${name[0].toUpperCase()}${name.slice(1)}`), c)
    }
    return true
  }
  if (!load()) return false

  // The part seen from (turn, tilt), as wide as `wide` mm across the view's shorter side, moved by move (mm).
  const whole = Math.hypot(...about.size) || 1
  const START = { turn: Math.PI / 4, tilt: Math.atan(Math.SQRT1_2) }
  const eye = { ...START, wide: 1.08 * whole, move: [0, 0] }
  let asked = 0
  let coloured = Boolean(about.colours)

  function draw() {
    asked = 0
    const dots = Math.min(root.devicePixelRatio || 1, 2)
    const w = Math.max(1, Math.round(canvas.clientWidth * dots))
    const h = Math.max(1, Math.round(canvas.clientHeight * dots))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.clearColor(0.955, 0.962, 0.972, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const [ct, st, cu, su] = [Math.cos(eye.turn), Math.sin(eye.turn), Math.cos(eye.tilt), Math.sin(eye.tilt)]
    gl.uniform3f(uniform('uRight'), ct, st, 0)
    gl.uniform3f(uniform('uUp'), -su * st, su * ct, cu)
    gl.uniform3f(uniform('uTo'), cu * st, -cu * ct, su)
    gl.uniform2f(uniform('uMove'), eye.move[0], eye.move[1])
    const short = Math.min(w, h)
    gl.uniform2f(uniform('uScale'), (2 * short) / (w * eye.wide), (2 * short) / (h * eye.wide))
    gl.uniform1f(uniform('uDeep'), 1.9 / whole)
    gl.uniform1f(uniform('uColoured'), coloured ? 1 : 0)
    // The part.
    gl.uniform1f(uniform('uLine'), 0)
    gl.uniform1f(uniform('uLift'), 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh)
    gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 12, 0)
    gl.enableVertexAttribArray(1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(1, 1, gl.SHORT, true, 12, 6)
    gl.vertexAttribPointer(2, 4, gl.BYTE, true, 12, 8)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index)
    gl.drawElements(gl.TRIANGLES, 3 * about.triangles, gl.UNSIGNED_INT, 0)
    // Its edges, a hair nearer than its faces.
    if (!about.segments) return
    gl.disableVertexAttribArray(1)
    gl.disableVertexAttribArray(2)
    gl.uniform1f(uniform('uLine'), 1)
    gl.uniform1f(uniform('uLift'), 0.002)
    gl.bindBuffer(gl.ARRAY_BUFFER, lines)
    gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 6, 0)
    gl.drawArrays(gl.LINES, 0, 2 * about.segments)
  }
  const again = () => (asked ||= root.requestAnimationFrame(draw))

  const mmPerPixel = () => eye.wide / Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight))
  const turn = (dx, dy) => {
    eye.turn -= dx
    eye.tilt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, eye.tilt + dy))
  }
  const slide = (dx, dy) => {
    eye.move[0] += dx * mmPerPixel()
    eye.move[1] -= dy * mmPerPixel()
  }
  /** Nearer (by < 1) or further, what lies under the point (from the view's middle, in pixels) staying there. */
  const zoom = (by, x = 0, y = 0) => {
    const was = mmPerPixel()
    eye.wide = Math.max(whole / 500, Math.min(whole * 5, eye.wide * by))
    const less = mmPerPixel() - was
    eye.move[0] += x * less
    eye.move[1] -= y * less
  }
  const reset = () => {
    Object.assign(eye, START, { wide: 1.08 * whole, move: [0, 0] })
    again()
  }

  const down = new Map()
  const middle = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]
  }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    down.set(e.pointerId, middle(e))
  })
  canvas.addEventListener('pointermove', (e) => {
    const was = down.get(e.pointerId)
    if (!was) return
    const now = middle(e)
    if (down.size === 2) {
      // Two fingers: apart is nearer, together moved along.
      const other = [...down.entries()].find(([id]) => id !== e.pointerId)[1]
      const [far, near] = [Math.hypot(was[0] - other[0], was[1] - other[1]), Math.hypot(now[0] - other[0], now[1] - other[1])]
      slide((now[0] - was[0]) / 2, (now[1] - was[1]) / 2)
      if (far > 0 && near > 0) zoom(far / near, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2)
    } else if (down.size === 1) {
      if (e.shiftKey || e.buttons & 6) slide(now[0] - was[0], now[1] - was[1])
      else turn((now[0] - was[0]) / 160, (now[1] - was[1]) / 160)
    }
    down.set(e.pointerId, now)
    again()
  })
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, (e) => down.delete(e.pointerId))
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('dblclick', reset)
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      // A wheel's notch counts in pixels, lines or pages, as the browser has it.
      const step = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1)
      zoom(Math.exp(Math.max(-0.5, Math.min(0.5, step / 700))), ...middle(e))
      again()
    },
    { passive: false },
  )
  const KEYS = { ArrowLeft: () => turn(-0.15, 0), ArrowRight: () => turn(0.15, 0), ArrowUp: () => turn(0, -0.15), ArrowDown: () => turn(0, 0.15), '+': () => zoom(0.85), '=': () => zoom(0.85), '-': () => zoom(1 / 0.85), 0: reset }
  canvas.addEventListener('keydown', (e) => {
    if (!KEYS[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    KEYS[e.key]()
    again()
  })
  const box = doc.getElementById('colours')
  if (box) {
    box.checked = coloured
    box.addEventListener('change', () => {
      coloured = box.checked
      doc.getElementById('legend').hidden = !coloured
      again()
    })
  }
  doc.getElementById('whole').addEventListener('click', reset)
  root.addEventListener('resize', again)
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => load() && again())
  draw()
  return true
}
