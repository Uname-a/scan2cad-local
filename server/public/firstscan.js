// SPDX-License-Identifier: AGPL-3.0-only
// A recorded scan played back, for practice with no scanner (CAPTURE.md Y98;
// app/firstscan.js draws it): the points a scan ended with, and the scanner's
// path, a frame each: where its camera was and what it looked at. Frame by
// frame it is told which points came into view, how far away they were and how
// much of the view had been scanned already, which is what the scanner finds
// its place by.
//
// A recording is a person's own, from the frames their scanner's program saved
// (capture/bridge.js, its points and its check's path), or the made-up one
// here: a plate with two bosses that is nobody's part, scanned the way a first
// scan goes, too near, too far, too quick, lost and found again.

/** The scanner's working distance, mm (CAPTURE.md, "The scanner"). */
export const NEAR_MM = 200
export const FAR_MM = 400
/** Half a view's width over its distance: 332 × 276 mm at 400 mm. */
const REACH = 0.38
/** Under this share of a view scanned already, the next move may lose the scanner's place. */
export const KNOWN = 0.5
/** A place seen by this many frames is shown as enough. */
export const ENOUGH = 5
/** A surface seen more slanted than this is not read (the cosine to its normal). */
const SQUARE = 0.3
/** A view is looked at in this many cells across: in each, what lies behind its nearest point is hidden. */
const CELLS = 40
/** The most points and frames played: enough to see, and light on any computer. */
const MAX_POINTS = 40000
const MAX_FRAMES = 600

/** Every k-th of a recording's points and frames, so that it plays on any computer. pos, nor: x, y, z a point; path: [[id, camera x, y, z, looked-at x, y, z]]. */
export function thinned({ pos, nor, path, ...more }) {
  const by = Math.ceil(pos.length / 3 / MAX_POINTS)
  const n = Math.floor(pos.length / 3 / by)
  const pick = (from) => {
    if (by === 1) return from
    const to = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) to[3 * i + a] = from[3 * i * by + a]
    return to
  }
  const step = Math.ceil(path.length / MAX_FRAMES)
  return { ...more, pos: pick(pos), nor: pick(nor), path: path.filter((_, k) => k % step === 0), step }
}

/**
 * A recording to be played: { frames, counts: by how many frames each point was seen so far, seen, to(k) }. to(k) plays
 * to frame k, from the start again where that is behind, and says how it stands there: { k, state: 'good' | 'near' |
 * 'far' | 'quick' | 'lost', mm: how far what it sees is away (null for nothing in view), known: the share of it scanned already, 0 to 1 }.
 */
export function player({ pos, nor, path, lost = [], step = 1 }) {
  const n = pos.length / 3
  const counts = new Uint32Array(n)
  const cell = new Int32Array(n)
  const deep = new Float32Array(n)
  const nearest = new Float32Array(CELLS * CELLS)
  const p = { frames: path.length, counts, seen: 0, at: -1, now: null }

  function frame(k) {
    const [, cx, cy, cz, lx, ly, lz] = path[k]
    const isLost = lost.some(([a, b]) => k >= a && k <= b)
    const d = [lx - cx, ly - cy, lz - cz]
    const far = Math.hypot(...d) || 1
    const w = d.map((v) => v / far)
    // Two ways across the view: which two does not matter, the view is taken as round.
    const h = Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
    let u = [w[1] * h[2] - w[2] * h[1], w[2] * h[0] - w[0] * h[2], w[0] * h[1] - w[1] * h[0]]
    const ul = Math.hypot(...u)
    u = u.map((v) => v / ul)
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]]
    nearest.fill(Infinity)
    for (let i = 0; i < n; i++) {
      cell[i] = -1
      const x = pos[3 * i] - cx
      const y = pos[3 * i + 1] - cy
      const z = pos[3 * i + 2] - cz
      const away = x * w[0] + y * w[1] + z * w[2]
      if (away <= 0) continue
      const a = (x * u[0] + y * u[1] + z * u[2]) / away / REACH
      const b = (x * v[0] + y * v[1] + z * v[2]) / away / REACH
      if (a * a + b * b >= 1) continue
      const c = Math.floor(((a + 1) / 2) * CELLS) * CELLS + Math.floor(((b + 1) / 2) * CELLS)
      cell[i] = c
      deep[i] = away
      if (away < nearest[c]) nearest[c] = away
    }
    let total = 0
    let known = 0
    let sum = 0
    const these = []
    for (let i = 0; i < n; i++) {
      if (cell[i] < 0) continue
      const width = (2 * REACH * deep[i]) / CELLS
      if (deep[i] > nearest[cell[i]] + 3 * width) continue
      const [nx, ny, nz] = [nor[3 * i], nor[3 * i + 1], nor[3 * i + 2]]
      // A point with no normal is taken as facing the scanner.
      if (nx || ny || nz) {
        const x = cx - pos[3 * i]
        const y = cy - pos[3 * i + 1]
        const z = cz - pos[3 * i + 2]
        if ((x * nx + y * ny + z * nz) / Math.hypot(x, y, z) < SQUARE) continue
      }
      total++
      sum += deep[i]
      if (counts[i]) known++
      these.push(i)
    }
    const mm = total ? sum / total : null
    const share = total ? known / total : 0
    if (!isLost)
      for (const i of these) {
        if (!counts[i]) p.seen++
        counts[i] += step
      }
    const state = isLost ? 'lost' : mm !== null && mm < NEAR_MM ? 'near' : mm !== null && mm > FAR_MM ? 'far' : p.at >= 0 && share < KNOWN ? 'quick' : 'good'
    p.at = k
    p.now = { k, state, mm, known: share }
  }

  p.to = (k) => {
    const want = Math.max(0, Math.min(path.length - 1, Math.round(k)))
    if (want < p.at) {
      counts.fill(0)
      Object.assign(p, { seen: 0, at: -1, now: null })
    }
    for (let i = p.at + 1; i <= want; i++) frame(i)
    return p.now
  }
  return p
}

/** The made-up part's points and normals: a plate of 360 × 140 × 16 mm on the table, two bosses on it, each with a bore. */
function madePart(every = 1.9) {
  const pos = []
  const nor = []
  // Always the same points: a small generator of its own.
  let seed = 20261224
  const off = () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * every
  const add = (p, m) => {
    pos.push(...p)
    nor.push(...m)
  }
  const bosses = [
    { x: 90, y: 70, r: 32, bore: 16, top: 56 },
    { x: 275, y: 70, r: 24, bore: 10, top: 40 },
  ]
  const [L, W, H] = [360, 140, 16]
  for (let x = every / 2; x < L; x += every)
    for (let y = every / 2; y < W; y += every) {
      const [px, py] = [x + off(), y + off()]
      if (bosses.every((b) => Math.hypot(px - b.x, py - b.y) > b.r)) add([px, py, H], [0, 0, 1])
      add([px, py, 0], [0, 0, -1])
    }
  for (let z = every / 2; z < H; z += every) {
    for (let x = every / 2; x < L; x += every) {
      add([x + off(), 0, z], [0, -1, 0])
      add([x + off(), W, z], [0, 1, 0])
    }
    for (let y = every / 2; y < W; y += every) {
      add([0, y + off(), z], [-1, 0, 0])
      add([L, y + off(), z], [1, 0, 0])
    }
  }
  for (const b of bosses) {
    const round = (r, from, to, out) => {
      const m = Math.round((2 * Math.PI * r) / every)
      for (let z = from + every / 2; z < to; z += every)
        for (let i = 0; i < m; i++) {
          const a = ((i + off() / every) / m) * 2 * Math.PI
          add([b.x + r * Math.cos(a), b.y + r * Math.sin(a), z], [out * Math.cos(a), out * Math.sin(a), 0])
        }
    }
    round(b.r, H, b.top, 1)
    // The bore goes to the plate's top.
    round(b.bore, H, b.top, -1)
    for (let x = -b.r; x < b.r; x += every)
      for (let y = -b.r; y < b.r; y += every) {
        const far = Math.hypot(x, y)
        if (far < b.r && far > b.bore) add([b.x + x, b.y + y, b.top], [0, 0, 1])
        else if (far < b.bore) add([b.x + x, b.y + y, H], [0, 0, 1])
      }
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor) }
}

/**
 * The made-up recording: { pos, nor, path, lost, parts }. parts: the stretch of frames each step of the walk plays:
 * { distance, slowly, lost, enough }: [first, last].
 */
export function madeRecording() {
  const path = []
  const lost = []
  const parts = {}
  /** Frames from one place to the next: each { x, y, z: looked at; from: the side it looks from, degrees; up: how steeply, degrees; mm: how far }. */
  const go = (n, a, b, { isLost = false } = {}) => {
    const first = path.length
    for (let i = 1; i <= n; i++) {
      const s = i / n
      const at = (k) => a[k] + (b[k] - a[k]) * s
      const [way, up] = [(at('from') * Math.PI) / 180, (at('up') * Math.PI) / 180]
      const look = [at('x'), at('y'), at('z')]
      const cam = [look[0] + at('mm') * Math.cos(up) * Math.cos(way), look[1] + at('mm') * Math.cos(up) * Math.sin(way), look[2] + at('mm') * Math.sin(up)]
      path.push([path.length, ...cam, ...look].map((v) => Math.round(v * 10) / 10))
    }
    if (isLost) lost.push([first, path.length - 1])
    return b
  }
  const part = (name, play) => {
    const first = path.length
    play()
    parts[name] = [first, path.length - 1]
  }
  let at = { x: 60, y: 70, z: 20, from: -90, up: 62, mm: 300 }
  part('distance', () => {
    at = go(24, at, { ...at, x: 90, from: -70 })
    at = go(14, at, { ...at, mm: 160 })
    at = go(8, at, { ...at, from: -75 })
    at = go(14, at, { ...at, mm: 300 })
    at = go(16, at, { ...at, mm: 480 })
    at = go(8, at, { ...at, from: -80 })
    at = go(14, at, { ...at, mm: 300 })
  })
  part('slowly', () => {
    at = go(40, at, { ...at, x: 150, from: -90 })
    at = go(1, at, { ...at, x: 285 })
    at = go(4, at, { ...at, x: 288 })
  })
  part('lost', () => {
    at = go(14, at, { ...at, x: 420, up: 40 }, { isLost: true })
    at = go(16, at, { ...at, x: 150, up: 62 }, { isLost: true })
    at = go(24, at, { ...at, from: -60 })
  })
  part('enough', () => {
    at = go(40, at, { ...at, x: 300, from: -90 })
    at = go(30, at, { ...at, x: 280, up: 88, from: -90 })
    at = go(40, at, { ...at, x: 80, up: 88 })
    // Round it, low enough for its sides.
    at = go(20, at, { ...at, x: 60, up: 30, from: -180 })
    at = go(24, at, { ...at, x: 100, from: -270 })
    at = go(40, at, { ...at, x: 270 })
    at = go(24, at, { ...at, x: 300, from: -360 })
    at = go(24, at, { ...at, x: 270, from: -450 })
    at = go(40, at, { ...at, x: 90 })
  })
  return { ...madePart(), path, lost, parts }
}
