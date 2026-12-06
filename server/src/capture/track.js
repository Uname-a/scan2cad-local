// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Tracking by markers (CAPTURE.md Y60 to Y67): each frame's dots, seen in its
// camera, placed on the marker map, which grows as the scan goes on. Shared by
// every brand: a frame's markers are centres in mm in its camera (and normals
// where known); a pose is a 4 x 4 placement, row by row, world = pose · p, as
// Revo Scan stores its own.
//
// - Held: the next place predicted from the motion so far (Y65), the dots
//   matched near where they should be, the place fitted to them.
// - Found anywhere (Y60): with nothing known, triangles of seen dots looked up
//   among the map's own by their sides, each match a place tried on every dot.
// - Never the wrong place (Y61): a place is taken only when at least four dots
//   agree with it, and refused when another, different place fits as well.
// - Frames that wait (Y62): a frame that cannot be placed is not fused; it is
//   handed back as waiting, and retry() tries them all again on the finished map.
// - A moved dot (Y67): one that keeps sitting off where the others put it is
//   taken out of the map and named.
// - The map solved as it grows (Y64): every placed frame's sightings kept, and
//   the dots and the places solved together (mapsolve.js), now and then while
//   scanning and at the end, so that error does not pile up along the scan.

import { solveMap } from './mapsolve.js'

const CELL = 4 // mm: the map's grid for looking dots up
export const NEAR = 0.6 // mm: a dot agrees with a place within this
// mm: and the agreeing dots fit it this well. The real dots fit their true place to about 0.03 on a fresh map, up
// to 0.2 on a long scan's map that has drifted; four or five dots are held to the tighter figure, as a wrong place
// that fits a few is loose.
const fitLimit = (agree) => (agree <= 5 ? 0.15 : 0.3)
const TRI_TOL = 0.5 // mm: sides agree within this
const MAX_SIDE = 200 // mm: longer sides are not looked up
const MIN_SIDE = 4 // mm
const SEEN_TRIANGLE_DOTS = 12 // of a frame's dots, the best this many make triangles
// A second place is a rival to the best (and neither is taken) only when it fits nearly as well: its dots no more than
// RIVAL_FIT times as far off (root mean square), or RIVAL_FLOOR mm. On a regular layout both fit to the sightings' own
// noise; on adf9b15e a layout that repeats under a quarter turn put six of seven dots 0.24 to 0.36 mm off 98 mm away,
// beside the true place's seven at 0.01 to 0.15, and six frames were refused.
const RIVAL_FIT = 2.5
const RIVAL_FLOOR = 0.12
// Three of the map's dots hold a place frame to frame, beside dots the map does not have yet, when they fit within
// THIN_FIT mm, make a triangle no thinner than THIN_HEIGHT mm, are at least half the frame's dots, leave none of the
// others near a map dot (a wrong place does), lie within the gate of where the motion says, the last place is no more
// than THIN_MISSED frames old, and no more than THIN_RUN frames in a row are held so (by then the new dots help). Four
// were needed, and new dots are learnt only from placed frames: adf9b15e, seeing three known dots and three new ones,
// was lost for 49 frames. Without the half and the gate, three dots of a regular layout held 51dd5836 one row over,
// 21.9 mm off, with fourteen dots in view. Off unless asked for (thinHold): on the 58 scans it placed 2,154 more frames,
// a tenth of them more than 1 mm from Revo Scan's (most of those Revo Scan's error by the laser points, five more ours).
const THIN_FIT = 0.1
const THIN_HEIGHT = 3
const THIN_MISSED = 3
const THIN_RUN = 3
const TRIM_FROM = 0.1 // mm: a fit looser than this is looked at for a dot out of line (tighten below)
const TRIM_OFF = 0.25 // mm
const TRIM_REST = 0.1 // mm
const TRIM_RATIO = 4
const RECENT = 3 // frames missed since the last place, at most, for it to tell look-alikes apart
export const AGREE = 4 // dots that must agree with a place held from the last
export const FIND_AGREE = 5 // and with a place found from nothing, far from the last (three dots fit somewhere by chance)
const CONFIRM = 2 // sightings before a new dot joins the map
// A new dot joins the map only once the scanner has moved CONFIRM_TRAVEL mm as the dot sees it (its place in the
// camera: a turn counts as much as a shift; on a real scan the scanner turned on the spot, its centre moving 0.3 mm
// while the dots crossed 10 mm of the view) and CONFIRM_FRAMES frames have passed (in the tracker's time), the dot
// staying within NEAR of its first sighting all the while. A dot on something else in view that moves slowly (a
// second body, a hand: seen on real scans, 0.2 to 0.5 mm a frame) smears from frame to frame by less than NEAR and
// would join the map, a little further each time; by then it has moved too far to. Travel alone let such dots in
// while the scanner turned (a place 37 mm wrong); travel measured at the camera's centre kept a scan that turns
// from ever growing its map (34cf221e with half its frames dropped: 14 of 1,508 placed).
const CONFIRM_TRAVEL = 5
const CONFIRM_FRAMES = 4
const STEADY = 3 // sightings of a new dot, within NEAR of the first, before it may help hold a place frame to frame
const MOVED_AFTER = 5 // frames in a row off before a dot is named moved
const MOVED_OFF = 1.5 // mm: a dot's new place is at least this far from its old
const MOVED_REACH = 6 // mm: or not matched, with an unknown dot this near
// A dot that moved less than MOVED_OFF (on 3c369296 four dots shifted 0.7 to 1.3 mm during the scan, by Revo Scan's
// places as by ours) is not matched once it is NEAR off, and joins the map again beside its old place. Once the new one
// joins, an old dot within TWIN_REACH that no placed frame saw with it is where the dot was: it leaves the map (its
// sightings so far stay with it) and is named moved, with how far (one event for a dot however often it moves).
const TWIN_REACH = 2.5
const JUMP = 60 // mm: a place found within this of the last one held needs only AGREE dots (saved frames are 5 mm apart
// as a rule, 25 at most for nine in ten, up to 95; a wrong place 148 mm off took four dots on a real scan at 150)
// and JUMP_MISSED more for each frame missed since, up to JUMP_MOST: frames lost on the way leave the scanner further
// on (34cf221e with half its frames dropped steps 91 mm between frames four apart, and held to 60 lost all but 14 of
// 1,508).
const JUMP_MISSED = 15
const JUMP_MOST = 150
const GATE_MOST = 12 // mm: the furthest a dot is looked for from where the motion says
const HELD_STEP = 3 // a place held is at most this many times that far from where it was looked for

/** world = pose · p for p = [x, y, z]. */
export function apply(pose, p) {
  return [
    pose[0] * p[0] + pose[1] * p[1] + pose[2] * p[2] + pose[3],
    pose[4] * p[0] + pose[5] * p[1] + pose[6] * p[2] + pose[7],
    pose[8] * p[0] + pose[9] * p[1] + pose[10] * p[2] + pose[11],
  ]
}

function turn(pose, n) {
  return [pose[0] * n[0] + pose[1] * n[1] + pose[2] * n[2], pose[4] * n[0] + pose[5] * n[1] + pose[6] * n[2], pose[8] * n[0] + pose[9] * n[1] + pose[10] * n[2]]
}

/** a · b, both placements. */
export function compose(a, b) {
  const m = new Float64Array(16)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[4 * i + k] * b[4 * k + j]
    m[4 * i + j] = s
  }
  return m
}

/** The placement that undoes p. */
export function invert(p) {
  const m = new Float64Array(16)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[4 * i + j] = p[4 * j + i]
  for (let i = 0; i < 3; i++) m[4 * i + 3] = -(m[4 * i] * p[3] + m[4 * i + 1] * p[7] + m[4 * i + 2] * p[11])
  m[15] = 1
  return m
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// The largest eigenvector of a symmetric 4 x 4, by Jacobi turns.
function topEigen4(A) {
  const a = A.map((r) => r.slice())
  const v = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q]
    if (off < 1e-30) break
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
      const c = 1 / Math.sqrt(t * t + 1), s = t * c
      for (let k = 0; k < 4; k++) {
        const akp = a[k][p], akq = a[k][q]
        a[k][p] = c * akp - s * akq
        a[k][q] = s * akp + c * akq
      }
      for (let k = 0; k < 4; k++) {
        const apk = a[p][k], aqk = a[q][k]
        a[p][k] = c * apk - s * aqk
        a[q][k] = s * apk + c * aqk
      }
      for (let k = 0; k < 4; k++) {
        const vkp = v[k][p], vkq = v[k][q]
        v[k][p] = c * vkp - s * vkq
        v[k][q] = s * vkp + c * vkq
      }
    }
  }
  let best = 0
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i
  return [v[0][best], v[1][best], v[2][best], v[3][best]]
}

/** The placement taking points a (camera) onto points b (world) best in least squares (Horn's quaternions), or null. */
export function fitPlace(a, b) {
  const n = a.length
  if (n < 3) return null
  const ca = [0, 0, 0], cb = [0, 0, 0]
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    ca[k] += a[i][k] / n
    cb[k] += b[i][k] / n
  }
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += (a[i][r] - ca[r]) * (b[i][c] - cb[c])
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ]
  const [w, x, y, z] = topEigen4(N)
  const R = [
    w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
  ]
  if (!R.every(Number.isFinite)) return null
  const m = new Float64Array(16)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) m[4 * i + j] = R[3 * i + j]
    m[4 * i + 3] = cb[i] - (R[3 * i] * ca[0] + R[3 * i + 1] * ca[1] + R[3 * i + 2] * ca[2])
  }
  m[15] = 1
  return m
}

/** How far apart two places put the given camera points: the most any of them moves, in mm. */
export function placeGap(p, q, points) {
  let worst = 0
  for (const m of points) worst = Math.max(worst, dist(apply(p, m), apply(q, m)))
  return worst
}

/**
 * The marker map: dots in the scan's frame, each with how often it was seen. Confirmed dots are matched and looked
 * up; new ones wait for a second sighting.
 */
export function createMarkerMap(known = []) {
  const dots = [] // { p, n, seen, confirmed, off, moved, id }
  const grid = new Map()
  let rings = null // the live dots, each with its ring, built when asked for
  const key = (i, j, k) => `${i},${j},${k}`
  const cellOf = (p) => [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL), Math.floor(p[2] / CELL)]
  const put = (d) => {
    const k = key(...cellOf(d.p))
    let c = grid.get(k)
    if (!c) grid.set(k, (c = []))
    c.push(d)
    d.cell = k
  }
  const take = (d) => {
    const c = grid.get(d.cell)
    if (c) c.splice(c.indexOf(d), 1)
  }
  const add = (p, n = null, confirmed = false, from = null, time = null) => {
    const d = { id: dots.length, p: p.slice(), n: n ? n.slice() : null, seen: 1, confirmed, off: 0, moved: false, first: p.slice(), from, since: time }
    dots.push(d)
    put(d)
    if (confirmed) rings = null
    return d
  }
  for (const p of known) add(Array.isArray(p) ? p : p.position, p.normal ?? null, true)

  /** The nearest dot to p within r (mm), confirmed only unless all is set. */
  const nearest = (p, r, all = false) => {
    const [cx, cy, cz] = cellOf(p)
    const reach = Math.ceil(r / CELL)
    let best = null, bd = r
    for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (let c = -reach; c <= reach; c++) {
      const cell = grid.get(key(cx + a, cy + b, cz + c))
      if (!cell) continue
      for (const d of cell) {
        if (d.moved || (!all && !d.confirmed)) continue
        const e = dist(d.p, p)
        if (e <= bd) {
          bd = e
          best = d
        }
      }
    }
    return best
  }

  // Each live dot's ring: every other within MAX_SIDE, by distance, so a triangle of any size is looked up.
  const buildRings = () => {
    const live = dots.filter((d) => d.confirmed && !d.moved)
    for (const d of live) {
      const ring = []
      for (const e of live) {
        if (e === d) continue
        const s = dist(d.p, e.p)
        if (s >= MIN_SIDE && s <= MAX_SIDE) ring.push([s, e])
      }
      ring.sort((x, y) => x[0] - y[0])
      d.ring = ring
    }
    return live
  }
  // The ring's dots at distance s within tol.
  const atDistance = (ring, s, tol) => {
    let lo = 0, hi = ring.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (ring[m][0] < s - tol) lo = m + 1
      else hi = m
    }
    const out = []
    for (let i = lo; i < ring.length && ring[i][0] <= s + tol; i++) out.push(ring[i][1])
    return out
  }

  /** Every confirmed dot within r of p. */
  const within = (p, r) => {
    const [cx, cy, cz] = cellOf(p)
    const reach = Math.ceil(r / CELL)
    const out = []
    for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (let c = -reach; c <= reach; c++) {
      const cell = grid.get(key(cx + a, cy + b, cz + c))
      if (cell) for (const d of cell) if (d.confirmed && !d.moved && dist(d.p, p) <= r) out.push(d)
    }
    return out
  }

  return {
    dots,
    add,
    nearest,
    within,
    /**
     * A dot seen again at p: its place averaged in (up to 50 sightings' weight). from: where it sits in the camera;
     * time: the frame's. A new dot seen further than NEAR from its first sighting starts again from this one.
     */
    seenAgain(d, p, n, from = null, time = null) {
      if (!d.confirmed && dist(p, d.first) > NEAR) {
        take(d)
        Object.assign(d, { p: p.slice(), n: n ? n.slice() : null, seen: 1, first: p.slice(), from, since: time })
        put(d)
        return
      }
      const w = Math.min(d.seen, 50)
      take(d)
      for (let k = 0; k < 3; k++) d.p[k] = (d.p[k] * w + p[k]) / (w + 1)
      if (n && d.n) for (let k = 0; k < 3; k++) d.n[k] = (d.n[k] * w + n[k]) / (w + 1)
      else if (n) d.n = n.slice()
      put(d)
      d.seen++
      const moved = !from || !d.from || dist(from, d.from) >= CONFIRM_TRAVEL
      const waited = time === null || d.since === null || d.since === undefined || time - d.since >= CONFIRM_FRAMES
      if (!d.confirmed && d.seen >= CONFIRM && moved && waited) {
        d.confirmed = true
        rings = null
        return true
      }
      return false
    },
    /** Moves a dot to p (the map solved). */
    place(d, p) {
      take(d)
      d.p = p.slice()
      put(d)
      rings = null
    },
    /** Takes a dot out of the map for good (it moved). */
    retire(d) {
      d.moved = true
      take(d)
      rings = null
    },
    /** Map dots [A, B, C] placed as seen points a, b, c are among themselves (sides within TRI_TOL), every way. */
    triplesLike(a, b, c) {
      if (!rings) rings = buildRings()
      const ab = dist(a, b), ac = dist(a, c), bc = dist(b, c)
      const out = []
      for (const A of rings) {
        if (!A.ring.length) continue
        const Bs = atDistance(A.ring, ab, TRI_TOL)
        if (!Bs.length) continue
        const Cs = atDistance(A.ring, ac, TRI_TOL)
        for (const B of Bs) for (const C of Cs) if (B !== C && Math.abs(dist(B.p, C.p) - bc) <= TRI_TOL) out.push([A, B, C])
      }
      return out
    },
    get confirmedCount() {
      return dots.filter((d) => d.confirmed && !d.moved).length
    },
  }
}

// The least height of a triangle (twice its area over its longest side), mm.
function height([a, b, c]) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const area2 = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
  return area2 / Math.max(dist(a, b), dist(b, c), dist(a, c), 1e-9)
}

function sides(ps) {
  return [dist(ps[0], ps[1]), dist(ps[1], ps[2]), dist(ps[0], ps[2])].sort((a, b) => a - b)
}

/**
 * Which of a frame's dots agree with a place: pairs [seen index, map dot], one each, within `near` mm (and facing
 * the same way, where both have a normal). newToo: dots not yet in the map but seen STEADY times may agree too.
 */
function agreeing(map, pose, seen, near, newToo = false) {
  const pairs = []
  const used = new Set()
  for (let i = 0; i < seen.length; i++) {
    const w = apply(pose, seen[i].p)
    let d = map.nearest(w, near)
    if (!d && newToo) {
      const n = map.nearest(w, near, true)
      if (n && n.seen >= STEADY) d = n
    }
    if (!d || used.has(d)) continue
    if (seen[i].n && d.n) {
      const nw = turn(pose, seen[i].n)
      if (nw[0] * d.n[0] + nw[1] * d.n[1] + nw[2] * d.n[2] < 0.5) continue
    }
    used.add(d)
    pairs.push([i, d])
  }
  return pairs
}

/** How well the agreeing dots fit a place: root mean square, mm. */
function fitRms(pose, seen, pairs) {
  if (!pairs.length) return Infinity
  let s = 0
  for (const [i, d] of pairs) s += dist(apply(pose, seen[i].p), d.p) ** 2
  return Math.sqrt(s / pairs.length)
}

/** The frame's dots a place leaves near a map dot but not on it (NEAR to 3 mm off). */
function nearMisses(map, pose, seen, pairs) {
  const taken = new Set(pairs.map(([i]) => i))
  let n = 0
  for (let i = 0; i < seen.length; i++) {
    if (taken.has(i)) continue
    if (map.nearest(apply(pose, seen[i].p), 3)) n++
  }
  return n
}

/** A place fitted to the dots that agree, again until they stop changing; with what agreed. */
function settle(map, pose, seen, near, newToo = false) {
  let pairs = agreeing(map, pose, seen, near, newToo)
  for (let round = 0; round < 3 && pairs.length >= 3; round++) {
    const fitted = fitPlace(pairs.map(([i]) => seen[i].p), pairs.map(([, d]) => d.p))
    if (!fitted) break
    pose = fitted
    const again = agreeing(map, pose, seen, near, newToo)
    if (again.length <= pairs.length) {
      pairs = again
      break
    }
    pairs = again
  }
  return { pose, pairs }
}

// Whether point p, in the camera, is no further from it than the furthest of the points ps (tighten below).
function among(p, ps) {
  return Math.hypot(...p) <= Math.max(...ps.map((q) => Math.hypot(...q)))
}

/**
 * settle within NEAR, then a dot out of line taken out: a fit looser than TRIM_FROM, of five dots or more, is fitted
 * again without each dot it leaves TRIM_OFF from its map dot, and the dot is left out when the others then fit within
 * TRIM_REST and put it TRIM_RATIO times that away (the one whose leaving makes the best fit, then again). Where the
 * others fit no better, nothing is left out: on a loose stretch of map, the four or six left fit each other better by
 * tilting (3c369296, three frames 1.3 mm off that way). Nor is a dot whose leaving takes the place further from guess
 * (where the motion says, when held) than the fit of all; with no guess (found from nothing), nor one further from the
 * camera than all the others. A far dot left out let the near ones tilt 1.3 to 1.6 mm from where the laser points say
 * (0dc4fe29 and fea0dfd8, 415 mm beside 260 to 330), though on 2e8df7b4 the far one was the dot out of line, and the
 * motion told them apart. On a few dots one map dot a third of a
 * millimetre off tilts the place: 2e8df7b4 held a frame on seven dots, one 0.46 off, 1.8 mm from where its six others
 * and its neighbours' laser points put it; 0d749793's true place, five dots with one 0.35 off, failed the fit limit
 * and four dots fitting by chance 2.2 mm away were taken. out: the dots left out, seen indices.
 */
function tighten(map, pose, seen, newToo = false, guess = null) {
  let { pose: p, pairs } = settle(map, pose, seen, NEAR, newToo)
  const out = []
  const pts = seen.map((s) => s.p)
  while (pairs.length >= 5 && fitRms(p, seen, pairs) > TRIM_FROM) {
    let best = null
    for (let k = 0; k < pairs.length; k++) {
      if (dist(apply(p, seen[pairs[k][0]].p), pairs[k][1].p) < TRIM_OFF) continue
      const rest = pairs.filter((_, j) => j !== k)
      const fitted = fitPlace(rest.map(([i]) => seen[i].p), rest.map(([, d]) => d.p))
      if (!fitted) continue
      if (guess ? placeGap(guess, fitted, pts) > placeGap(guess, p, pts) : !among(seen[pairs[k][0]].p, rest.map(([i]) => seen[i].p))) continue
      const off = dist(apply(fitted, seen[pairs[k][0]].p), pairs[k][1].p)
      const rms = fitRms(fitted, seen, rest)
      if (rms <= TRIM_REST && off >= TRIM_RATIO * rms && (!best || rms < best.rms)) best = { k, pose: fitted, rms }
    }
    if (!best) break
    out.push(pairs[best.k][0])
    p = best.pose
    // The place no longer tilted may bring in dots it left just outside NEAR.
    const again = agreeing(map, p, seen, NEAR, newToo).filter(([i]) => !out.includes(i))
    if (again.length > pairs.length - 1) p = fitPlace(again.map(([i]) => seen[i].p), again.map(([, d]) => d.p)) ?? p
    pairs = again.length > pairs.length - 1 ? again : pairs.filter((_, j) => j !== best.k)
  }
  return { pose: p, pairs, out }
}

// Whether place b fits its dots nearly as well as place a fits its own (RIVAL_FIT above).
const rivals = (a, b) => b.rms <= Math.max(RIVAL_FIT * a.rms, RIVAL_FLOOR)

/**
 * The place of a frame found with nothing known (Y60), or why not. seen: [{ p, n }] in the camera. near: { pose,
 * reach } to look only among places within reach mm of pose (the frame's dots moved by both), others left out.
 * Returns { pose, agree } or { pose: null, why: 'too-few' | 'not-found' | 'look-alike', candidates }.
 */
export function findAnywhere(map, seen, { agree = FIND_AGREE, near = null } = {}) {
  if (seen.length < agree) return { pose: null, why: 'too-few' }
  // Two different places that each take every dot, as well as each other: nothing can settle it here.
  const { places, stopped } = searchPlaces(map, seen, near, (found) => {
    const every = found.filter((pl) => pl.agree === seen.length).sort((x, y) => x.rms - y.rms)
    return every.length >= 2 && rivals(every[0], every[1])
  })
  if (stopped) return { pose: null, why: 'look-alike', candidates: 2 }
  places.sort((x, y) => y.agree - x.agree || x.rms - y.rms)
  const best = places[0]
  if (!best || best.agree < agree) return { pose: null, why: 'not-found' }
  // Two places that fit as well (a row, a grid, a layout that repeats): neither is taken.
  const close = places.filter((p) => p !== best && lookAlike(best, p, agree))
  if (close.length) return { pose: null, why: 'look-alike', candidates: close.length + 1 }
  return { pose: best.pose, agree: best.agree, pairs: best.pairs }
}

/**
 * Whether place p is one findAnywhere cannot tell from best: it takes enough dots (agree), one fewer at most, and
 * fits them nearly as well. Places are { agree, rms }.
 */
export const lookAlike = (best, p, agree = FIND_AGREE) => p.agree >= agree && best.agree - p.agree < 2 && rivals(best, p)

/**
 * Every place the map offers for the dots seen (findAnywhere's search, Y60), each as it would be held: [{ pose, agree,
 * pairs, rms }], one per place (2 mm apart). The marker layout check (layout.js) asks where else the dots fit.
 */
export function placesFor(map, seen, { near = null } = {}) {
  return searchPlaces(map, seen, near, null).places
}

// The search itself: stop(places), when given, is asked after each new place and ends the search when it says so.
function searchPlaces(map, seen, near, stop) {
  const pts = seen.map((s) => s.p)
  const order = seen.map((s, i) => [s.quality ?? 1, i]).sort((a, b) => b[0] - a[0]).slice(0, SEEN_TRIANGLE_DOTS).map(([, i]) => i)
  const places = [] // { pose, agree, pairs }
  const tried = new Set()
  for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) for (let c = b + 1; c < order.length; c++) {
    const tri = [order[a], order[b], order[c]].map((i) => seen[i].p)
    const s = sides(tri)
    if (s[0] < MIN_SIDE || s[2] > MAX_SIDE) continue
    for (const mt of map.triplesLike(...tri)) {
      const to = mt.map((d) => d.p)
      const tk = `${mt.map((d) => d.id).join(',')}|${order[a]},${order[b]},${order[c]}`
      if (tried.has(tk)) continue
      tried.add(tk)
      const guess = fitPlace(tri, to)
      if (!guess) continue
      if (places.some((pl) => placeGap(pl.pose, guess, tri) < 0.2)) continue
      if (near && placeGap(near.pose, guess, pts) > near.reach + 10) continue // the settled fit moves little from the guess
      // Three dots a few mm apart tilt the guess a little: matched loosely first, then the fit tightened.
      const loose = settle(map, guess, seen, 3 * NEAR)
      const { pose, pairs } = loose.pairs.length >= 3 ? tighten(map, loose.pose, seen) : loose
      const rms = pairs.length >= 3 ? fitRms(pose, seen, pairs) : Infinity
      if (pairs.length < 3 || rms > fitLimit(pairs.length)) continue
      // A wrong place that fits a few dots leaves others just short of map dots; the true one leaves few beside many
      // that agree (a dot that moved, or one of something else in view: on a real scan, four beside eleven).
      // A dot tighten left out counts too: four dots left after it can fit by chance (12a751e2 frame 1650, a hand over
      // the cameras just before: the true place's six dots fitted at 0.304 mm, two map dots there loose; four fitting
      // elsewhere put the dot left out 0.61 mm from its map dot and the sixth 1.33 mm from its own, 1.2 mm off).
      if (nearMisses(map, pose, seen, pairs) >= Math.max(2, pairs.length / 2)) continue
      const same = places.find((pl) => placeGap(pl.pose, pose, seen.map((x) => x.p)) < 2)
      if (near && placeGap(near.pose, pose, pts) > near.reach) continue
      if (same) {
        if (pairs.length > same.agree || (pairs.length === same.agree && rms < same.rms)) Object.assign(same, { pose, agree: pairs.length, pairs, rms })
        continue
      }
      places.push({ pose, agree: pairs.length, pairs, rms })
      if (stop && stop(places)) return { places, stopped: true }
    }
  }
  return { places, stopped: false }
}

/**
 * A tracker for one scan. step(markers, time) for each frame in order, with the frame's dots in its camera
 * ([{ position, normal?, quality? }]) and its time (any steady unit: frame number will do). Returns
 * { pose, state, agree } where state is 'held' (followed from the last frame), 'found' (found anywhere), 'lost',
 * 'look-alike' or 'start' (the first frame, placed where `start` says, identity by default); pose is null unless
 * held, found or start. Events (moved dots) gather in tracker.events.
 *
 * options: map (known dots, [[x, y, z]] or markers, e.g. a global marker map: the scan is then placed on it from
 * the first frame), start (the first frame's pose when there is no map), agree (4), gate (mm a dot may be from
 * where the motion says, 3), widen (mm more per missed frame, 2), solveEvery (placed frames between solves of the
 * map while scanning, Y64; none by default: solve() when wanted), thinHold (three of the map's dots may hold a place frame
 * to frame, THIN_FIT above; off by default).
 */
export function createTracker({ map: known = null, start = null, agree = AGREE, findAgree = FIND_AGREE, gate = 3, widen = 2, solveEvery = 0, thinHold = false } = {}) {
  const map = createMarkerMap(known ?? [])
  const fixed = !!known?.length
  const knownDots = new Set(map.dots) // a global marker map: held where it is when the map is solved
  const placed = [] // every placed frame: { pose, obs: [[camera point, dot]], time, extra }
  let sinceSolve = 0
  const waiting = []
  const events = []
  let last = null // { pose, time }
  let before = null // the one before last, for the motion
  let started = fixed
  let thinRun = 0 // frames in a row held by three dots (THIN_RUN above)

  const predict = (time) => {
    if (!last) return null
    if (!before || last.time === before.time) return last.pose
    // Constant motion: the step from before to last, scaled to the time since last (small turns, so linear in the
    // matrix is near enough for the guess; the fit does the rest).
    const s = (time - last.time) / (last.time - before.time)
    if (!(s > 0) || s > 10) return last.pose
    const ahead = compose(compose(last.pose, invert(before.pose)), last.pose) // one more step as from before to last
    const p = new Float64Array(16)
    for (let i = 0; i < 16; i++) p[i] = last.pose[i] + s * (ahead[i] - last.pose[i])
    // Back to a true placement.
    return fitPlace([[0, 0, 0], [100, 0, 0], [0, 100, 0], [0, 0, 100]], [[0, 0, 0], [100, 0, 0], [0, 100, 0], [0, 0, 100]].map((q) => apply(p, q))) ?? last.pose
  }

  // rec: the frame's record among the placed (keep), so a dot still new remembers which frame last saw it and where.
  const learn = (pose, seen, pairs, rec, time) => {
    const matched = new Set(pairs.map(([i]) => i))
    // Where each dot sits in the camera: how far the scanner has moved, as the dot sees it.
    const res = pairs.map(([i, d]) => [i, d, dist(apply(pose, seen[i].p), d.p)])
    const joined = []
    for (const [i, d, e] of res) {
      d.off = 0
      if (e <= NEAR && map.seenAgain(d, apply(pose, seen[i].p), seen[i].n ? turn(pose, seen[i].n) : null, seen[i].p, time)) joined.push(d)
    }
    const matchedDots = new Set(pairs.map(([, d]) => d))
    const displaced = new Set()
    for (let i = 0; i < seen.length; i++) {
      if (matched.has(i)) continue
      const w = apply(pose, seen[i].p)
      const n = seen[i].n ? turn(pose, seen[i].n) : null
      const d = map.nearest(w, NEAR * 1.5, true)
      if (d && !d.confirmed) {
        if (map.seenAgain(d, w, n, seen[i].p, time)) joined.push(d)
        d.seenBy = [rec, seen[i].p]
      } else if (!d) map.add(w, n, false, seen[i].p, time).seenBy = [rec, seen[i].p]
      // A known dot not matched, with an unknown one a few mm from it: perhaps it moved there.
      const old = map.nearest(w, MOVED_REACH)
      if (old && !matchedDots.has(old) && dist(old.p, w) >= MOVED_OFF) displaced.add(old)
    }
    // Or a dot matched with a twin a few mm off that is not: two dots that close are one that moved, once the twin
    // keeps going unseen.
    for (const d of matchedDots) for (const twin of map.within(d.p, MOVED_REACH)) if (twin !== d && !matchedDots.has(twin) && dist(twin.p, d.p) >= MOVED_OFF) displaced.add(twin)
    for (const d of displaced) {
      if (d.moved) continue
      d.off++
      if (d.off >= MOVED_AFTER) {
        map.retire(d)
        events.push({ kind: 'moved', dot: d.id, at: d.p.slice() })
      }
    }
    for (const d of joined) {
      const old = map.within(d.p, TWIN_REACH).filter((e) => e !== d && !knownDots.has(e) && !seenTogether(d, e)).sort((a, b) => dist(a.p, d.p) - dist(b.p, d.p))[0]
      if (!old) continue
      map.retire(old)
      // A dot that keeps moving (one on something drifting in view: ae205ff5, 160 namings of some 60 dots) is one
      // event, which follows it.
      if (old.event) Object.assign(old.event, { to: d.p.slice(), by: dist(old.event.at, d.p) })
      else events.push((old.event = { kind: 'moved', dot: old.id, at: old.p.slice(), to: d.p.slice(), by: dist(old.p, d.p) }))
      d.event = old.event
    }
  }

  // Whether any placed frame agreed with both dots.
  const seenTogether = (a, b) => placed.some((f) => {
    let n = 0
    for (const [, d] of f.obs) if (d === a || d === b) n++
    return n >= 2
  })

  // A placed frame's sightings kept for solving the map: the dots it agreed with, each where its camera saw it.
  const keep = (pose, pairs, seen, time, extra) => {
    const rec = { pose, obs: pairs.map(([i, d]) => [seen[i].p, d]), seen, time, extra }
    placed.push(rec)
    return rec
  }
  const solveNow = () => {
    if (solveEvery && ++sinceSolve >= solveEvery) tracker.solve()
  }

  const tracker = {
    map,
    events,
    waiting,
    /**
     * The map solved (Y64): every placed frame's place and every dot's together, the first frame held (or the dots of
     * a map given at the start). The dots move in the map, and the tracking goes on from the solved places. Returns
     * { frames: [{ time, extra, pose }] (every placed frame, solved: the cloud is drawn again from these), rms (mm,
     * before and after), ms, paired (frames paired again) }. again: false to solve once, the frames' pairs as they were.
     */
    solve({ again = true, ...options } = {}) {
      sinceSolve = 0
      const index = new Map()
      const dots = []
      const frames = placed.map((f, j) => {
        const obs = []
        for (const [a, d] of f.obs) {
          if (d.moved || !d.confirmed) continue
          if (!index.has(d)) {
            index.set(d, dots.length)
            dots.push(d)
          }
          obs.push([a, index.get(d)])
        }
        return { pose: f.pose, obs, held: !fixed && j === 0 }
      })
      const heldDots = dots.map((d, k) => (knownDots.has(d) ? k : -1)).filter((k) => k >= 0)
      if (!frames.length || (!fixed && !frames[0].obs.length && !heldDots.length)) return { frames: [], rms: null, ms: 0 }
      const r = solveMap(frames, dots.map((d) => d.p), { ...options, heldDots })
      dots.forEach((d, k) => {
        if (!knownDots.has(d)) map.place(d, r.dots[k])
      })
      placed.forEach((f, j) => {
        if (last && last.pose === f.pose) last.pose = r.poses[j]
        if (before && before.pose === f.pose) before.pose = r.poses[j]
        f.pose = r.poses[j]
      })
      // Dots not in the solve (still new, or confirmed by a sighting no place was fitted to) go where the frame that
      // last saw them now puts them, their first sighting moved with them: left behind, the next sightings would
      // land beside them and start them again, or confirm them where the old places put them.
      for (const d of map.dots) {
        if (index.has(d) || knownDots.has(d) || d.moved || !d.seenBy) continue
        const p = apply(d.seenBy[0].pose, d.seenBy[1])
        const shift = [p[0] - d.p[0], p[1] - d.p[1], p[2] - d.p[2]]
        map.place(d, p)
        if (d.first) d.first = d.first.map((x, k) => x + shift[k])
      }
      // Each frame's dots paired again on the solved map, and the map solved once more when that pairs more: the solve
      // holds a frame to the pairs it was placed on, and a frame placed while the map was young may have been placed on
      // too few (28772269 frame 5, on four of seven dots of a map five frames old: on the solved map six fit Revo
      // Scan's place within 0.07 mm, and the solved place left three 0.3 to 1 mm off).
      if (again) {
        let paired = 0
        for (const f of placed) {
          if (!f.seen) continue
          const had = f.obs.filter(([, d]) => !d.moved && d.confirmed).length
          const loose = settle(map, f.pose, f.seen, 3 * NEAR)
          if (loose.pairs.length <= had) continue
          const t = tighten(map, loose.pose, f.seen)
          if (t.pairs.length <= had || fitRms(t.pose, f.seen, t.pairs) > fitLimit(t.pairs.length)) continue
          if (last && last.pose === f.pose) last.pose = t.pose
          if (before && before.pose === f.pose) before.pose = t.pose
          f.pose = t.pose
          f.obs = t.pairs.map(([i, d]) => [f.seen[i].p, d])
          paired++
        }
        if (paired) {
          const second = tracker.solve({ ...options, again: false })
          // rms: the second solve's, over the pairs as they now are.
          return { ...second, ms: r.ms + second.ms, paired }
        }
      }
      return { frames: placed.map((f) => ({ time: f.time, extra: f.extra, pose: f.pose })), rms: r.rms, ms: r.ms, paired: 0 }
    },
    step(markers, time, extra = null) {
      const seen = markers.map((m) => ({ p: m.position ?? m, n: m.normal ?? null, quality: m.quality }))
      if (!started) {
        started = true
        const pose = start ? Float64Array.from(start) : Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
        for (const s of seen) map.add(apply(pose, s.p), s.n ? turn(pose, s.n) : null, true)
        before = null
        last = { pose, time }
        keep(pose, seen.map((s, i) => [i, map.dots[map.dots.length - seen.length + i]]), seen, time, extra)
        solveNow()
        return { pose, state: 'start', agree: seen.length }
      }
      // Where the motion says, then where the last frame was (a jerk of the hand, or frames kept far apart).
      const missed = last ? Math.max(0, time - last.time - 1) : 0
      const g = Math.min(GATE_MOST, gate + widen * missed)
      // The map's dots first; when they are too few, new dots seen STEADY times without straying may help hold the
      // place, beside at least two of the map's (a scan seeing four to seven dots, moving slowly, had its first dots leave the view
      // before any new one had waited long enough to join the map, and was lost for good: 0dc4fe29, 6 of 1,692 placed).
      // Only frame to frame: a place found from nothing still takes the map's dots alone.
      for (const newToo of last ? [false, true] : []) {
        for (const guess of [predict(time), last.pose]) {
          const { pose, pairs } = settle(map, guess, seen, g, newToo)
          const tight = pairs.length >= 3 ? tighten(map, pose, seen, newToo, guess) : { pose, pairs: [] }
          // Held is a small step from the guess: a fit of a few dots that swung far from it (seen on a real scan: 182
          // mm, four dots fitting by chance there) is no place held, and goes to be found anywhere, where look-alikes
          // are refused.
          const step = tight.pairs.length ? placeGap(guess, tight.pose, seen.map((x) => x.p)) : Infinity
          const known = tight.pairs.filter(([, d]) => d.confirmed).length
          const enough = tight.pairs.length >= agree && known >= 2
          const thin = thinHold && !enough && !newToo && tight.pairs.length === 3 && known === 3 && 2 * 3 >= seen.length && thinRun < THIN_RUN && missed <= THIN_MISSED && step <= g && fitRms(tight.pose, seen, tight.pairs) <= THIN_FIT && height(tight.pairs.map(([i]) => seen[i].p)) >= THIN_HEIGHT && nearMisses(map, tight.pose, seen, tight.pairs) === 0
          if ((enough || thin) && step <= HELD_STEP * g && fitRms(tight.pose, seen, tight.pairs) <= fitLimit(tight.pairs.length)) {
            thinRun = thin ? thinRun + 1 : 0
            before = last
            last = { pose: tight.pose, time }
            learn(tight.pose, seen, tight.pairs, keep(tight.pose, tight.pairs, seen, time, extra), time)
            solveNow()
            return { pose: last.pose, state: 'held', agree: tight.pairs.length }
          }
          if (guess === last.pose) break
        }
      }
      let found = findAnywhere(map, seen, { agree })
      // Four dots are enough near where the scanner last was; anywhere else a fifth must agree.
      const reach = Math.min(JUMP_MOST, JUMP + JUMP_MISSED * missed)
      // Places alike far apart are told apart by where the scanner just was: when it was placed lately, the one place
      // within reach of it is taken, as long as no other within reach fits as well (f5b05836, moving 8 to 58 mm between
      // saved frames, saw four dots laid out as four others 351 mm away; 24 frames were refused). A regular layout, its
      // look-alikes a step apart, is still refused.
      if (found.why === 'look-alike' && last && missed <= RECENT) {
        const near = findAnywhere(map, seen, { agree, near: { pose: last.pose, reach } })
        if (near.pose) found = near
      }
      if (found.pose && found.agree < findAgree && !(last && placeGap(last.pose, found.pose, seen.map((x) => x.p)) <= reach)) found = { pose: null, why: 'too-few-far' }
      if (found.pose) {
        // The motion from the last place, when it is recent, so the next frame is looked for where it says (a scan moving
        // 9 mm a frame was otherwise found from nothing frame after frame, never held).
        before = last && time - last.time <= 3 ? last : null
        last = { pose: found.pose, time }
        learn(found.pose, seen, found.pairs, keep(found.pose, found.pairs, seen, time, extra), time)
        solveNow()
        return { pose: last.pose, state: 'found', agree: found.agree }
      }
      waiting.push({ markers, time, extra })
      return { pose: null, state: found.why === 'look-alike' ? 'look-alike' : 'lost', why: found.why, candidates: found.candidates }
    },
    /** The waiting frames tried again on the map as it now is (Y63): [{ time, extra, pose | null }]. Never learns. */
    retry() {
      return waiting.map((w) => {
        const seen = w.markers.map((m) => ({ p: m.position ?? m, n: m.normal ?? null, quality: m.quality }))
        const found = findAnywhere(map, seen, { agree: findAgree })
        return { time: w.time, extra: w.extra, pose: found.pose ?? null, why: found.why }
      })
    },
  }
  return tracker
}
