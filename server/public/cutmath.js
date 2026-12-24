// SPDX-License-Identifier: AGPL-3.0-only
// The cutaway worked out (STUDIO.md W3, W43), for the main window's view and
// Studio's: the plane a cut stands for, where it may go, the part's section at
// it, the scan's own line there, and the cuts kept part by part. Plain arrays,
// no three.js: read by the views (cutlayer.js), and tested without one.
//
// A cut is { axis: 'x' | 'y' | 'z', at, flip }, at in mm along the axis, or
// { axis: 'face', from, into, at, flip }: from the point clicked on a face,
// into the direction from there into the part, at how deep, mm. Away goes what
// lies past the plane along its direction; with flip, what lies before it.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v) => v.map((x) => x / Math.hypot(...v))
const triple = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)

/** A cut as given, made whole; null for none, or one that is no cut. */
export function tidyCut(cut) {
  if (!cut || cut.at === null || !Number.isFinite(Number(cut.at))) return null
  const rest = { at: Number(cut.at), flip: Boolean(cut.flip) }
  if (['x', 'y', 'z'].includes(cut.axis)) return { axis: cut.axis, ...rest }
  if (cut.axis !== 'face' || !triple(cut.from) || !triple(cut.into) || !(Math.hypot(...cut.into) > 0)) return null
  return { axis: 'face', from: [...cut.from], into: unit(cut.into), ...rest }
}

/**
 * The cut's plane: dir, the direction it is moved along; off, how far along it the plane lies from the origin; keep,
 * 1 where what lies past it along dir is kept, else -1; u and v, the plane's own axes, square to dir and to each other.
 */
export function planeOf(cut) {
  const k = 'xyz'.indexOf(cut.axis)
  const dir = cut.axis === 'face' ? cut.into : [0, 1, 2].map((i) => (i === k ? 1 : 0))
  const off = cut.at + (cut.axis === 'face' ? dot(dir, cut.from) : 0)
  // v as near up as the plane has it; in a level plane, along Y.
  const up = Math.abs(dir[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1]
  const v = unit(up.map((x, i) => x - dot(up, dir) * dir[i]))
  return { dir, off, keep: cut.flip ? 1 : -1, u: cross(v, dir), v }
}

/** The cut set on a face clicked: at the point there, going into the part. sight: the direction looked along, which says which side of the face is outside. */
export function cutOnFace(at, normal, sight) {
  if (!triple(at) || !triple(normal) || !(Math.hypot(...normal) > 0)) return null
  let into = unit(normal)
  if (dot(into, sight) < 0) into = into.map((x) => -x)
  // A face all but square to an axis is square to it: its corners are written to so many digits only.
  into = unit(into.map((x) => (Math.abs(x) < 1e-5 ? 0 : x)))
  return { axis: 'face', from: [...at], into, at: 0, flip: true }
}

/** How far the cut may go through a box { min, max }, to a step fit for its length: { min, max, step }, as the cut's at. */
export function reachOf(cut, box) {
  const { dir, off } = planeOf(cut)
  const [lo, hi] = [1, -1].map((s) => dir.reduce((sum, d, i) => sum + d * box[s * d >= 0 ? 'min' : 'max'][i], 0) - (off - cut.at))
  // A few hundred steps to the whole of it, never under a hundredth.
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find((s) => (hi - lo) / s <= 1000) ?? 1
  const round = (v) => +v.toFixed(2)
  return { min: round(Math.floor(lo / step + 1e-6) * step), max: round(Math.ceil(hi / step - 1e-6) * step), step }
}

/** The cut moved to a place along its direction, held to its reach (reachOf). */
export const movedTo = (cut, at, reach) => (Number.isFinite(at) ? { ...cut, at: Math.min(reach.max, Math.max(reach.min, at)) } : cut)

/** The cut dragged by its handle: from where it was taken hold of (was) as far as the pointer has gone along its direction, to the step. */
export function draggedTo(was, gone, reach) {
  const at = Math.round((was.at + gone) / reach.step) * reach.step
  return movedTo(was, +at.toFixed(4), reach)
}

/** What is taken as lying in the plane, for a part of this size: a face the plane is set on is kept whole, not cut to shreds by its last digits. */
export const slackFor = (size) => 1e-5 * size

/**
 * Whether a cut in the plane is seen edge-on, thinner on the screen than the lines round it: sight, the way it is looked
 * along; size, the cut's along u and v, mm; px, the mm a pixel covers there; most, the most of it in view, px.
 */
export function edgeOn(plane, sight, size, px, most = Infinity) {
  const [n, u, v] = [plane.dir, plane.u, plane.v].map((a) => Math.abs(a[0] * sight[0] + a[1] * sight[1] + a[2] * sight[2]) / Math.hypot(...sight))
  const flat = Math.hypot(u, v)
  return flat > 0 && n * Math.min(most, (u * size[0] + v * size[1]) / flat / px) < 5
}

/** Whether what is left after the cut stands between the eye and it: the cut face is seen from behind, so not at all. sight, the way it is looked along to a place on the plane. */
export const fromBehind = (plane, sight) => plane.keep * (plane.dir[0] * sight[0] + plane.dir[1] * sight[1] + plane.dir[2] * sight[2]) <= 0

/** Open ends past this many are no part's mesh with a gap in it: no cap is made. */
const MOST_ENDS = 600

/**
 * The part's section at a plane (planeOf): lines, u v u v a segment, where its triangles cross the plane; closers, the
 * same, laid across the gaps where the mesh is not closed, nearest open ends first; filled, whether together they shut
 * an inside (insideOf); wound, whether every side goes on from another the way its triangles are turned, as those of
 * closed bodies do. positions x y z a corner, index three corners a triangle or null, size of the part.
 */
export function sectionOf(positions, index, plane, size) {
  const { dir, off, keep, u, v } = plane
  const slack = slackFor(size)
  const n = positions.length / 3
  // Past the plane into what is kept; the slack counted in, so nothing lies on it.
  const d = new Float64Array(n)
  for (let i = 0; i < n; i++) d[i] = keep * (dir[0] * positions[3 * i] + dir[1] * positions[3 * i + 1] + dir[2] * positions[3 * i + 2] - off) + slack
  const places = new Map()
  const at = []
  const ends = []
  // How many more sides leave a place than come to it.
  const more = []
  /** Where the side from a kept corner to a cut one meets the plane: the same for both triangles that share it. */
  const crossing = (a, b) => {
    const s = d[a] / (d[a] - d[b])
    const p = [0, 1, 2].map((i) => positions[3 * a + i] + s * (positions[3 * b + i] - positions[3 * a + i]))
    const [x, y] = [dot(p, u), dot(p, v)]
    const key = `${Math.round(x / slack / 4)},${Math.round(y / slack / 4)}`
    let id = places.get(key)
    if (id === undefined) {
      places.set(key, (id = ends.length))
      at.push(x, y)
      ends.push(0)
      more.push(0)
    }
    return id
  }
  const lines = []
  const count = (index ?? d).length
  for (let t = 0; t + 2 < count; t += 3) {
    const [i, j, k] = index ? [index[t], index[t + 1], index[t + 2]] : [t, t + 1, t + 2]
    // Most triangles lie on one side: passed over before anything is made of them.
    const there = d[i] >= 0
    if (there === d[j] >= 0 && there === d[k] >= 0) continue
    // From where the triangle's round leaves what is kept to where it comes back: the triangle beside it goes on from there.
    let [a, b] = [0, 0]
    for (const [p, q] of [[i, j], [j, k], [k, i]]) {
      if (d[p] >= 0 && d[q] < 0) a = crossing(p, q)
      else if (d[p] < 0 && d[q] >= 0) b = crossing(q, p)
    }
    if (a === b) continue
    ends[a]++
    ends[b]++
    more[a]++
    more[b]--
    lines.push(at[2 * a], at[2 * a + 1], at[2 * b], at[2 * b + 1])
  }
  const open = ends.flatMap((m, i) => (m % 2 ? [i] : []))
  const closers = []
  if (open.length <= MOST_ENDS) {
    const pairs = []
    for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) pairs.push([open[i], open[j], Math.hypot(at[2 * open[i]] - at[2 * open[j]], at[2 * open[i] + 1] - at[2 * open[j] + 1])])
    pairs.sort((p, q) => p[2] - q[2])
    const left = new Set(open)
    for (const [a, b] of pairs) {
      if (!left.has(a) || !left.has(b)) continue
      left.delete(a)
      left.delete(b)
      closers.push(at[2 * a], at[2 * a + 1], at[2 * b], at[2 * b + 1])
    }
  }
  return { lines: Float64Array.from(lines), closers: Float64Array.from(closers), filled: lines.length > 0 && open.length <= MOST_ENDS, wound: more.every((m) => m === 0) }
}

/**
 * Whether a place on the plane lies in the part's material: in one of its bodies, or in several that run into each
 * other, by how often the sides go round it; where they are not wound, an odd number of them on one hand of it.
 */
export function insideOf(section, [x, y]) {
  if (!section?.filled) return false
  let odd = false
  let round = 0
  for (const l of [section.lines, section.closers])
    for (let i = 0; i < l.length; i += 4) {
      const [ax, ay, bx, by] = [l[i], l[i + 1], l[i + 2], l[i + 3]]
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) {
        odd = !odd
        round += ay > by ? 1 : -1
      }
    }
  return section.wound ? round !== 0 : odd
}

/**
 * How far a scan's points lie apart, about: by the sixth nearest of each of some of them, which a crowd along the edges
 * or two points in one place do not mislead; three in four of them lie no farther apart.
 */
export function spacingOf(positions) {
  const n = positions.length / 3
  const many = Math.min(120, n)
  const far = []
  for (let s = 0; s < many; s++) {
    const i = 3 * Math.floor((s * n) / many)
    const near = Array(6).fill(Infinity)
    for (let j = 0; j < positions.length; j += 3) {
      const e = (positions[j] - positions[i]) ** 2 + (positions[j + 1] - positions[i + 1]) ** 2 + (positions[j + 2] - positions[i + 2]) ** 2
      if (e >= near[5] || j === i) continue
      let k = 5
      for (; k > 0 && near[k - 1] > e; k--) near[k] = near[k - 1]
      near[k] = e
    }
    if (near[5] < Infinity) far.push(Math.sqrt(near[5]) / 1.4)
  }
  return far.sort((a, b) => a - b)[Math.floor(0.75 * far.length)] ?? 0
}

/**
 * The scan's own cut, read from its points: u v u v a segment. Each point a little to one side of the plane is joined
 * to the nearest on the other, and where that join meets the plane the scan does; those places are linked along the
 * line they make. Where the scan has no points it has no line. True to about the points' spacing: where two faces lie
 * nearer each other than that, it may jump from one to the other. spacing: spacingOf.
 */
export function scanLine(positions, plane, spacing) {
  if (!(spacing > 0)) return new Float64Array(0)
  const { dir, off, u, v } = plane
  const band = 2.5 * spacing
  const reach = 4 * spacing
  const sides = [[], []]
  // Where points crowd (along a CAD part's edges), one of them to a small cell is enough.
  const had = new Set()
  for (let i = 0; i < positions.length; i += 3) {
    const h = dir[0] * positions[i] + dir[1] * positions[i + 1] + dir[2] * positions[i + 2] - off
    if (Math.abs(h) > band) continue
    const p = [positions[i], positions[i + 1], positions[i + 2]]
    const q = [dot(p, u), dot(p, v), h]
    const crowd = q.map((x) => Math.floor((2 * x) / spacing)).join()
    if (had.has(crowd)) continue
    had.add(crowd)
    sides[h < 0 ? 0 : 1].push(q)
  }
  const cellOf = (p, size) => `${Math.floor(p[0] / size)},${Math.floor(p[1] / size)}`
  const gridOf = (list, size) => {
    const g = new Map()
    list.forEach((p, i) => {
      const k = cellOf(p, size)
      if (g.has(k)) g.get(k).push(i)
      else g.set(k, [i])
    })
    return g
  }
  const around = (g, p, size, fn) => {
    const [a, b] = [Math.floor(p[0] / size), Math.floor(p[1] / size)]
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const k of g.get(`${i},${j}`) ?? []) fn(k)
  }
  const grids = sides.map((l) => gridOf(l, reach))
  // Where the scan meets the plane, several to a cell: their mean.
  const cell = 0.8 * spacing
  const met = new Map()
  for (const s of [0, 1])
    for (const p of sides[s]) {
      let best = reach
      let q = null
      around(grids[1 - s], p, reach, (k) => {
        const o = sides[1 - s][k]
        const far = Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2])
        if (far < best) [best, q] = [far, o]
      })
      // Side by side, all but level: a face that lies in the plane, which has no line there.
      if (!q || Math.abs(q[2] - p[2]) < 0.2 * best) continue
      const w = p[2] / (p[2] - q[2])
      const x = [p[0] + w * (q[0] - p[0]), p[1] + w * (q[1] - p[1])]
      const k = cellOf(x, cell)
      const m = met.get(k) ?? [0, 0, 0]
      met.set(k, [m[0] + x[0], m[1] + x[1], m[2] + 1])
    }
  const dots = [...met.values()].map(([x, y, m]) => [x / m, y / m])
  // Linked nearest first, two links a place at most; a ring is shut only once it is a ring, not three neighbours.
  const link = 3.5 * spacing
  const grid = gridOf(dots, link)
  const pairs = []
  dots.forEach((p, i) =>
    around(grid, p, link, (j) => {
      if (j <= i) return
      const far = Math.hypot(dots[j][0] - p[0], dots[j][1] - p[1])
      if (far <= link) pairs.push([i, j, far])
    }),
  )
  pairs.sort((a, b) => a[2] - b[2])
  const links = dots.map(() => 0)
  const run = dots.map((_, i) => i)
  const size = dots.map(() => 1)
  const root = (i) => {
    while (run[i] !== i) i = run[i] = run[run[i]]
    return i
  }
  const out = []
  for (const [i, j] of pairs) {
    if (links[i] > 1 || links[j] > 1) continue
    const [a, b] = [root(i), root(j)]
    if (a === b && size[a] < 8) continue
    if (a !== b) {
      run[a] = b
      size[b] += size[a]
    }
    links[i]++
    links[j]++
    out.push(...dots[i], ...dots[j])
  }
  return Float64Array.from(out)
}

/**
 * The cuts kept, each with its part, while the app runs: keep(part, cut or null) and of(part). storage: the window's own
 * (sessionStorage), so a page loaded again has them still; without one, this page's memory alone.
 */
export function cutsKept(storage = null, name = 'cuts') {
  let all = {}
  try {
    all = JSON.parse(storage?.getItem(name) ?? '{}') ?? {}
  } catch {
    /* none kept */
  }
  return {
    of: (part) => (Object.hasOwn(all, part) ? tidyCut(all[part]) : null),
    keep(part, cut) {
      if (cut) all[part] = cut
      else delete all[part]
      try {
        storage?.setItem(name, JSON.stringify(all))
      } catch {
        /* while this page is open only */
      }
    },
  }
}
