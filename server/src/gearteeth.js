// SPDX-License-Identifier: AGPL-3.0-only
// A gear with whole teeth gone, read off cuts across it (gears.js). The usual
// reading counts how often the whole outline repeats round the scan's own
// axis, and both go wrong once teeth are missing: the aligner's axis is the
// middle of the scan's box, which a gap moves (0.64 mm with one tooth of 18
// gone, 1.29 mm with three), and an outline with two gaps opposite each other
// repeats twice, not eighteen times.
//
// Here the axis is the circle through the tips that are there: the corners of
// the outline's hull, those that lie on no such circle left out. A gap shows
// in the hull as one long side, with no corner of its own to pull the circle.
// The teeth are then what stands past half their height, and they are counted
// from the step between neighbours: every one of them has to stand on one
// even spacing, so a gap is a whole number of steps and changes no count.
//
// It counts and says where. Whether the flanks are a gear's is the engine's
// to read (scan.gear), given this axis and this count.

/** Fewer teeth than this standing, or a smaller share of the count, and the count is not sure. */
const STANDING_MIN = 6
const STANDING_SHARE = 2 / 3
const TEETH_MAX = 120
/** Teeth lower than this are not counted, mm. */
const HEIGHT_MIN = 0.4
/** How far the hull's corners may lie from the tip circle: a share of its radius, and at least this, mm. */
const ON_TIP_SHARE = 0.008
const ON_TIP_MM = 0.1
/** The share of the hull's corners the tip circle has to hold: an outline that is not round has no such circle. */
const ON_TIP_MOST = 0.6
/** Corners the circle is looked for through. */
const CORNERS = 24
/** Slivers of angle the outline is read in. */
const SLIVERS = 4096
/** A tooth's width and its reach against the others': past these it is damaged, and not counted by. */
const WIDTH_OFF = 0.3
const REACH_SHORT = 0.25
/** How far a tooth may stand off the even spacing, shares of a pitch: all of them (rms), and any one. */
const SPACING_RMS = 0.04
const SPACING_MOST = 0.12
/** The share of a pitch a tooth fills at half its height: a gear's near a half. With every second tooth gone it is a quarter. */
const FILLED = [0.35, 0.68]

const TAU = 2 * Math.PI
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** The corners of the hull of points, in order round it. */
export function hullOf(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list) => {
    const out = []
    for (const q of list) {
      while (out.length > 1 && cross(out.at(-2), out.at(-1), q) <= 0) out.pop()
      out.push(q)
    }
    return out.slice(0, -1)
  }
  return p.length < 3 ? p : [...half(p), ...half(p.toReversed())]
}

/** The circle through three points: { c, r }, or null where they lie in a line. */
export function through([ax, ay], [bx, by], [cx, cy]) {
  const [ux, uy, vx, vy] = [bx - ax, by - ay, cx - ax, cy - ay]
  const d = 2 * (ux * vy - uy * vx)
  if (Math.abs(d) < 1e-9) return null
  const [u, v] = [ux * ux + uy * uy, vx * vx + vy * vy]
  const [x, y] = [(vy * u - uy * v) / d, (ux * v - vx * u) / d]
  return { c: [ax + x, ay + y], r: Math.hypot(x, y) }
}

/** The circle nearest to points, from one close to it: { c, r }. */
function nearest(points, from) {
  let [x, y] = from.c
  let r = from.r
  for (let i = 0; i < 30; i++) {
    let mr = 0
    const d = points.map(([a, b]) => Math.hypot(a - x, b - y))
    for (const v of d) mr += v / d.length
    // Newton on the centre: the points' directions from it need not cover the circle evenly.
    let [sxx, sxy, syy, bx, by, ux, uy] = [0, 0, 0, 0, 0, 0, 0]
    const dirs = points.map(([a, b], k) => [(a - x) / d[k], (b - y) / d[k]])
    for (const [a, b] of dirs) {
      ux += a / d.length
      uy += b / d.length
    }
    dirs.forEach(([a, b], k) => {
      const [p, q, e] = [a - ux, b - uy, d[k] - mr]
      sxx += p * p
      sxy += p * q
      syy += q * q
      bx += p * e
      by += q * e
    })
    const det = sxx * syy - sxy * sxy
    if (!(det > 1e-12)) break
    const mx = (syy * bx - sxy * by) / det
    const my = (sxx * by - sxy * bx) / det
    x += mx
    y += my
    r = mr
    if (Math.hypot(mx, my) < 1e-6) break
  }
  return { c: [x, y], r }
}

/**
 * The tip circle of an outline, from its hull's corners, those that do not lie on it left out: { c, r }, or null where the
 * corners lie on no one circle.
 */
export function tipCircle(points) {
  const hull = hullOf(points)
  if (hull.length < STANDING_MIN) return null
  // Corners spread evenly over the hull's list: every tooth has some.
  const few = hull.length > CORNERS ? Array.from({ length: CORNERS }, (_, i) => hull[Math.floor((i * hull.length) / CORNERS)]) : hull
  const size = Math.max(...[0, 1].map((k) => Math.max(...hull.map((p) => p[k])) - Math.min(...hull.map((p) => p[k])))) / 2
  const off = Math.max(ON_TIP_MM, ON_TIP_SHARE * size)
  const on = (list, { c, r }) => list.filter((p) => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) <= off)
  let best = null
  for (let i = 0; i < few.length; i++)
    for (let j = i + 1; j < few.length; j++)
      for (let k = j + 1; k < few.length; k++) {
        const o = through(few[i], few[j], few[k])
        // About the size of the outline: three corners of one tooth make a small circle or a huge one.
        if (!o || o.r < 0.8 * size || o.r > 1.5 * size) continue
        const n = on(few, o).length
        if (!best || n > best.n) best = { ...o, n }
      }
  if (!best || best.n < ON_TIP_MOST * few.length) return null
  let o = best
  for (let i = 0; i < 3; i++) o = nearest(on(hull, o), o)
  return on(hull, o).length >= ON_TIP_MOST * hull.length ? o : null
}

/** How far out the outline reaches in each sliver of angle about c: NaN where there is none of it. A short break is bridged. */
function reachRound(chains, c) {
  const reach = new Float64Array(SLIVERS).fill(NaN)
  const put = (x, y) => {
    const k = Math.floor((((Math.atan2(y, x) + TAU) % TAU) / TAU) * SLIVERS) % SLIVERS
    const r = Math.hypot(x, y)
    if (!(reach[k] >= r)) reach[k] = r
  }
  for (const chain of chains) {
    const n = chain.points.length
    for (let i = 0; i < n; i++) {
      const [x, y] = [chain.points[i][0] - c[0], chain.points[i][1] - c[1]]
      put(x, y)
      if (i + 1 >= n && !chain.closed) continue
      const q = chain.points[(i + 1) % n]
      const [dx, dy] = [q[0] - c[0] - x, q[1] - c[1] - y]
      const steps = Math.ceil((2 * Math.hypot(dx, dy) * SLIVERS) / (TAU * Math.max(1e-6, Math.hypot(x, y))))
      for (let k = 1; k < Math.min(steps, SLIVERS); k++) put(x + (dx * k) / steps, y + (dy * k) / steps)
    }
  }
  const most = Math.round(SLIVERS / 360)
  for (let i = 0; i < SLIVERS; i++) {
    if (!Number.isNaN(reach[i]) || Number.isNaN(reach[(i + SLIVERS - 1) % SLIVERS])) continue
    let k = 1
    while (k <= most && Number.isNaN(reach[(i + k) % SLIVERS])) k++
    if (k <= most) for (let j = 0; j < k; j++) reach[(i + j) % SLIVERS] = reach[(i + SLIVERS - 1) % SLIVERS]
  }
  return reach
}

/** What stands past a radius: [{ at, width (radians), reach }], round from 0. */
function standing(reach, level) {
  const start = reach.findIndex((r) => !(r > level))
  if (start < 0) return []
  const out = []
  let run = null
  for (let i = 1; i <= SLIVERS; i++) {
    const r = reach[(start + i) % SLIVERS]
    if (r > level) {
      run ??= { from: start + i, n: 0, reach: 0 }
      run.n++
      run.reach = Math.max(run.reach, r)
    } else if (run) {
      out.push({ at: ((run.from + run.n / 2) / SLIVERS) * TAU, width: (run.n / SLIVERS) * TAU, reach: run.reach })
      run = null
    }
  }
  return out
}

/**
 * The teeth of a cut square to a gear's axis: { center, teeth, standing, gone, tip, root }: the count with the missing ones in
 * it, how many of them stand whole, how many places have nothing standing at all, and the radii; or null where the
 * outline is not round, stands too low, or its teeth are not evenly spaced, too few or too thin to be sure of the count.
 * chains: [{ points: [[u, v], …], closed }].
 */
export function countTeeth(chains) {
  const points = chains.flatMap((c) => c.points)
  const circle = points.length >= 50 ? tipCircle(points) : null
  if (!circle) return null
  const { c: center, r: tip } = circle
  const reach = reachRound(chains, center)
  const known = [...reach].filter((r) => !Number.isNaN(r)).sort((a, b) => a - b)
  if (known.length < 0.9 * SLIVERS) return null
  const root = known[Math.floor(0.1 * known.length)]
  const height = tip - root
  if (!(height >= HEIGHT_MIN)) return null
  const all = standing(reach, root + height / 2)
  if (all.length < STANDING_MIN) return null
  const width = median(all.map((t) => t.width))
  const whole = all.filter((t) => Math.abs(t.width - width) <= WIDTH_OFF * width && t.reach >= tip - REACH_SHORT * height)
  if (whole.length < STANDING_MIN) return null
  const steps = whole.map((t, i) => (((whole[(i + 1) % whole.length].at - t.at) % TAU) + TAU) % TAU)
  const teeth = Math.round(TAU / median(steps))
  if (teeth > TEETH_MAX || whole.length < STANDING_SHARE * teeth) return null
  const pitch = TAU / teeth
  if (width < FILLED[0] * pitch || width > FILLED[1] * pitch) return null
  // Where the even spacing starts: the teeth's mean place in their pitch.
  const phase = Math.atan2(whole.reduce((s, t) => s + Math.sin(teeth * t.at), 0), whole.reduce((s, t) => s + Math.cos(teeth * t.at), 0)) / teeth
  const place = (t) => (t.at - phase) / pitch
  const offs = whole.map((t) => place(t) - Math.round(place(t)))
  if (Math.sqrt(offs.reduce((s, o) => s + o * o, 0) / offs.length) > SPACING_RMS || offs.some((o) => Math.abs(o) > SPACING_MOST)) return null
  const slot = (t) => ((Math.round(place(t)) % teeth) + teeth) % teeth
  if (new Set(whole.map(slot)).size < whole.length) return null
  return { center, teeth, standing: whole.length, gone: teeth - new Set(all.map(slot)).size, tip, root }
}
