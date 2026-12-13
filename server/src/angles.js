// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The angle check (AUDIT Q2): the part's flat faces and round faces' axes,
// each against the scan under it, then nominally parallel, square, 45° and
// coaxial pairs against each other and against the part's X, Y and Z axes,
// all at ±0.5°.
//
// A face against the scan: the part-side deviation readings
// (deviation-reference.ply, a reading per sample spread over the part, the
// scan's signed distance from it) that lie on the face are fitted with the
// face's own shape tilted — a plane's readings with a + b·u + c·v over the
// plane, a cylinder's with its axis moved and turned. The slope is the angle
// between the face and the scan's surface under it, read without fitting
// the scan itself: the readings already hold the scan's distance from the
// face. Faces the readings barely touch are said unread, never guessed.
//
// Coplanar flat faces count as one plane, and the faces of one round face
// split in two as one axis. Faces under MIN_AREA are left out.

export const ANGLE_LIMIT_DEG = 0.5
/** How far off parallel, square or 45° a pair may lie and still be taken as meant to be so. */
export const PAIR_WINDOW_DEG = 2
export const MIN_AREA = 2
/** How near its plane a reading must lie to be on it, mm (the readings sit on the part's surface). */
const ON_PLANE = 0.005
/** How near its cylinder: a round face is read off its tessellation, a chord's depth off the true surface. */
const ON_CYLINDER = 0.05
/** A flat face's tilt is read off the readings that agree on one plane, where they are this share of them: the rest are its edges'. */
const MAJORITY = 0.6
const MAJORITY_TRIES = 200
const MAJORITY_LOOK = 600
/** Readings this near a face's side, mm, are its edges', and this share of those that disagree must be. */
const SIDE = 0.35
const SIDE_SHARE = 0.8
/** A face that bows more than this from its middle to its side, mm, is no plane to read a tilt off. */
const BOW = 0.01
/** A face narrower than this has no angle a scan can tell, mm: half a degree across it is under a hundredth. A round face, along its axis (tallOf). */
const MIN_WIDTH = 1
const MIN_READINGS = 12
/** Readings that scatter less than this about a plane, mm, all agree on it. */
const AGREED = 0.015
/** A round face whose readings' directions from the axis average this long (of 1) is a short arc: under about ±20° of the turn. */
const SHORT_ARC = 0.98
/**
 * A flat face read this far off the scan, degrees, is no lean of it: the scan has another surface there — a bevel, a
 * round or a step where the part's face is flat, or none where the part has one — and neither a draft nor its line
 * turned answers it. The flat faces off in the 19 runs of Nov and Dec fall in two: 37 up to 3.2°, and 14 from 5.5°
 * up, each with another surface of the scan under it (the lock-side scale of 12 Dec: an upright strip where the scan
 * has its 45° bevel, scan within reach of a quarter of it in two bands along its edges, read a clean 43.5° — "a
 * lean", the model was told, and it and the app each tried a draft on it).
 */
export const OTHER_SURFACE_DEG = 5
/** The most a slope may be in doubt (one standard error, degrees) and still be read. */
const MAX_SE_DEG = 0.2
const DEG = 180 / Math.PI

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const unit = (a) => scale(a, 1 / (len(a) || 1))
const r3 = (x, d = 3) => Number(x.toFixed(d))

/** Two unit vectors square to n, right-handed: u × v = n. */
export function basisOf(n) {
  const helper = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const u = unit(cross(n, helper))
  return [u, cross(n, u)]
}

/** How far a point lies from a line through p along unit d. */
const lineDistance = (p, d, q) => {
  const w = sub(q, p)
  return len(sub(w, scale(d, dot(w, d))))
}

/**
 * How far a round face runs along its axis, mm: its area over its arc, the
 * arc from how far its middle lies off the axis — on it round a whole turn,
 * at sin(h)/h of the radius on an arc of half angle h. A short arc of a
 * large round has its middle a hair inside the radius, less than the
 * figures it is given in can tell: slack, how far off they may be, is taken
 * for the shorter arc, the taller face.
 * area: mm²; off: the centroid's distance from the axis; radius: mm.
 */
export function tallOf(area, off, radius, slack = 0) {
  const d = (off + slack) / radius
  if (!(radius > 0) || !(area > 0)) return 0
  if (!(d < 1)) return Infinity
  let [lo, hi] = [0, Math.PI]
  for (let i = 0; i < 50; i++) {
    const h = (lo + hi) / 2
    if (Math.sin(h) / h > d) lo = h
    else hi = h
  }
  return area / ((lo + hi) * radius)
}

/**
 * A cone this near a cylinder is a round wall with a draft on it, and read
 * as one, degrees of half-angle: what a draft leans a wall by. A bevel round
 * a boss or a countersink is a cone too, and no wall.
 */
export const WALL_CONE_DEG = 5

/** How near its outline a reading off a face still counts as the face's, mm: its edges' own, which lie on the line. */
const ON_EDGE = 0.05
/** The straight steps a round edge is followed in, a whole turn. */
const ARC_STEPS = 48

/**
 * The arc from p through mid to q (a whole circle where p is q, about axis)
 * in straight steps [a, b, slack], or null where the three lie in a line.
 * extra: what a curve only near the arc may bow off it, as a share of the
 * arc's own bow.
 */
function arcSteps(p, mid, q, { axis = null, extra = 0 } = {}) {
  const closed = len(sub(p, q)) < 1e-6
  const [a, b] = [sub(mid, p), sub(q, p)]
  const nn = closed ? null : cross(a, b)
  const d = closed ? 1 : 2 * dot(nn, nn)
  if (closed ? !Array.isArray(axis) : !(d > 1e-18)) return null
  // A whole circle: its centre midway between its end and its middle; an arc: the circle through the three.
  const n = closed ? unit(axis) : unit(nn)
  const c = closed ? scale(add(p, mid), 0.5) : add(p, scale(add(scale(cross(nn, a), dot(b, b)), scale(cross(b, nn), dot(a, a))), 1 / d))
  const R = len(sub(p, c))
  const a1 = unit(sub(p, c))
  const b1 = cross(n, a1)
  const turn = Math.atan2(dot(sub(q, c), b1), dot(sub(q, c), a1))
  const to = closed ? 2 * Math.PI : turn < 0 ? turn + 2 * Math.PI : turn
  const steps = Math.max(2, Math.ceil((ARC_STEPS * to) / (2 * Math.PI) - 1e-9))
  const on = (k) => (k === 0 ? p : k === steps ? q : add(c, add(scale(a1, R * Math.cos((to * k) / steps)), scale(b1, R * Math.sin((to * k) / steps)))))
  // The arc bows off each step by its sagitta.
  const slack = R * (1 - Math.cos(to / steps / 2)) + extra * R * (1 - Math.cos(to / 2))
  return { lengthMm: R * to, steps: Array.from({ length: steps }, (_, k) => [on(k), on(k + 1), slack]) }
}

/**
 * A face's outline from the edges that border it, as reverse.body.describe
 * lists them ({ kind, ends, mid, length, axis? }): straight steps [a, b,
 * slack] in space — a line whole, a circle's arc followed through its
 * middle; any other curve as the arc through its ends and middle where
 * that is as long as the curve, else by its two chords, slack how far the
 * curve may bow off them (from its length). Loops in no order: a point is
 * inside where a ray from it crosses an odd number of steps.
 */
export function outlineOf(edges) {
  const out = []
  for (const x of edges ?? []) {
    const [p, q] = x.ends ?? []
    if (!Array.isArray(p) || !Array.isArray(q) || !Array.isArray(x.mid)) return null
    if (x.kind === 'line') {
      out.push([p, q, 0])
      continue
    }
    const round = x.kind === 'circle'
    // A closed curve that is no circle: its two points say too little of where it runs.
    if (!round && len(sub(p, q)) < 1e-6) return null
    // A curve that is no circle is taken for the arc through its three points where it is as long, to a hundredth.
    const arc = arcSteps(p, x.mid, q, { axis: x.axis, extra: round ? 0 : 0.01 })
    if (arc && (round || Math.abs(arc.lengthMm - Number(x.length)) <= 0.01 * arc.lengthMm)) {
      out.push(...arc.steps)
      continue
    }
    // Another curve, or a circle too flat to tell: two chords through its middle, each bowed by what its length says.
    for (const [s, e] of [[p, x.mid], [x.mid, q]]) {
      const chord = len(sub(e, s))
      const along = Math.max(chord, (Number(x.length) || 0) / 2)
      out.push([s, e, Math.sqrt((3 * chord * (along - chord)) / 8)])
    }
  }
  return out.length >= 3 ? out : null
}

/**
 * The planes and axes of the bodies, as reverse.body.describe lists their
 * faces: [{ id, kind: 'plane' | 'axis', dir, point, radius?, side?, area,
 * faces: [{ body, index }], features }], largest first. An axis also
 * carries tall, how far its round faces run along it, mm: the tallest of
 * them, or all of them as one where they lie round it together (a bore in
 * two halves, a boss in rings). Where the body's edges are listed too
 * (edgeList), each carries outline, its faces' own (outlineOf): the
 * readings on it are those within it (measureElements). A round wall with
 * a draft on it — a cone within WALL_CONE_DEG of a cylinder, its two rims
 * among the edges — is an axis too: radius at its middle, slope the radius
 * gained per mm along the axis, side unknown (the answer does not say).
 */
export function elementsOf(bodies, { minArea = MIN_AREA } = {}) {
  const planes = []
  const axes = []
  for (const b of bodies ?? []) {
    // Each face's edges, by its number.
    const border = new Map()
    for (const x of b.edgeList ?? []) for (const i of x.faces ?? []) (border.get(i) ?? border.set(i, []).get(i)).push(x)
    for (const f of b.faceList ?? []) {
      if (!(f.area >= minArea)) continue
      const ref = { body: b.name ?? b.id, index: f.index }
      const feature = f.madeBy?.name ?? null
      const outline = border.has(f.index) ? outlineOf(border.get(f.index)) : null
      const into = (g) => {
        // One face without its outline, and the plane is read as a whole.
        if ('outline' in g) g.outline = g.outline && outline ? [...g.outline, ...outline] : null
        g.faces.push(ref)
        g.area += f.area
        if (feature && !g.features.includes(feature)) g.features.push(feature)
        if (f.area > g.largest) Object.assign(g, { largest: f.area, at: f.centroid })
      }
      if (f.kind === 'plane' && Array.isArray(f.normal) && Array.isArray(f.centroid)) {
        const n = unit(f.normal)
        // One plane: facing the same way (a face's normal points out of the part), and in it.
        const g = planes.find((p) => dot(p.dir, n) > 1 - 1e-9 && Math.abs(dot(sub(f.centroid, p.point), p.dir)) < 1e-3)
        if (g) into(g)
        else planes.push({ kind: 'plane', dir: n, point: f.centroid, area: f.area, largest: f.area, at: f.centroid, faces: [ref], features: feature ? [feature] : [], outline })
      } else if (f.kind === 'cylinder' && Array.isArray(f.axis) && Array.isArray(f.center) && f.radius > 0) {
        const a = unit(f.axis)
        let g = axes.find((p) => !p.slope && Math.abs(dot(p.dir, a)) > 1 - 1e-9 && lineDistance(p.point, p.dir, f.center) < 1e-3 && Math.abs(p.radius - f.radius) < 1e-3)
        if (g) into(g)
        else axes.push((g = { kind: 'axis', dir: a, point: f.center, radius: f.radius, side: f.side ?? null, area: f.area, largest: f.area, at: f.centroid ?? f.center, faces: [ref], features: feature ? [feature] : [], tall: 0, moment: [0, 0, 0], outline }))
        // How far it runs along its axis: this face's own, and the faces' together by their common middle.
        const c = f.centroid ?? f.center
        g.moment = add(g.moment, scale(c, f.area))
        // The answer's figures hold six digits: two of them go into each distance.
        const slack = 2e-5 * Math.max(g.radius, ...c.map(Math.abs), ...g.point.map(Math.abs))
        g.tall = Math.max(g.tall, tallOf(f.area, lineDistance(g.point, g.dir, c), g.radius, slack), tallOf(g.area, lineDistance(g.point, g.dir, scale(g.moment, 1 / g.area)), g.radius, slack))
      } else if (f.kind === 'cone' && Array.isArray(f.axis) && Array.isArray(f.center) && Array.isArray(f.centroid) && outline) {
        const a = unit(f.axis)
        // Its rims: the circles round its axis among its edges, each at its place along it.
        const rims = border
          .get(f.index)
          .filter((x) => x.kind === 'circle' && x.radius > 0 && Array.isArray(x.axis) && Math.abs(dot(unit(x.axis), a)) > 1 - 1e-9 && Math.abs(lineDistance(f.center, a, x.ends[0]) - x.radius) < 1e-3)
          .map((x) => ({ t: dot(sub(x.ends[0], f.center), a), r: x.radius }))
          .sort((x, y) => x.t - y.t)
        const [lo, hi] = [rims[0], rims.at(-1)]
        if (!lo || !(hi.t - lo.t > 1e-6)) continue
        const slope = (hi.r - lo.r) / (hi.t - lo.t)
        if (Math.atan(Math.abs(slope)) * DEG > WALL_CONE_DEG) continue
        // Counted from the axis's point level with the face's middle, where its radius is the wall's.
        const tm = dot(sub(f.centroid, f.center), a)
        axes.push({ kind: 'axis', dir: a, point: add(f.center, scale(a, tm)), radius: lo.r + slope * (tm - lo.t), slope, side: null, area: f.area, largest: f.area, at: f.centroid, faces: [ref], features: feature ? [feature] : [], tall: hi.t - lo.t, moment: [0, 0, 0], outline })
      }
    }
  }
  const named = (list, letter) =>
    list
      .sort((x, y) => y.area - x.area)
      .map(({ largest: _l, moment: _m, ...e }, i) => ({ id: `${letter}${i + 1}`, ...e }))
  return [...named(planes, 'P'), ...named(axes, 'A')]
}

/**
 * Least squares, rows · coef ≈ ys: { coef, cov, s (the residuals' standard
 * deviation), residuals }, or null when the rows do not fix the coefficients.
 */
export function leastSquares(rows, ys) {
  const k = rows[0]?.length ?? 0
  const n = rows.length
  if (n <= k) return null
  // The normal equations, beside the identity to invert them in the same pass.
  const m = Array.from({ length: k }, () => new Float64Array(2 * k + 1))
  for (let r = 0; r < n; r++) {
    const row = rows[r]
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) m[i][j] += row[i] * row[j]
      m[i][2 * k] += row[i] * ys[r]
    }
  }
  for (let i = 0; i < k; i++) m[i][k + i] = 1
  const scaleOf = Math.max(...m.map((row, i) => Math.abs(row[i])), 1e-30)
  for (let c = 0; c < k; c++) {
    let p = c
    for (let r = c + 1; r < k; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    if (Math.abs(m[p][c]) < 1e-12 * scaleOf) return null
    ;[m[c], m[p]] = [m[p], m[c]]
    const piv = m[c][c]
    for (let j = 0; j <= 2 * k; j++) m[c][j] /= piv
    for (let r = 0; r < k; r++) {
      if (r === c || !m[r][c]) continue
      const f = m[r][c]
      for (let j = 0; j <= 2 * k; j++) m[r][j] -= f * m[c][j]
    }
  }
  const coef = m.map((row) => row[2 * k])
  const residuals = new Float64Array(n)
  let ss = 0
  for (let r = 0; r < n; r++) {
    let y = 0
    for (let i = 0; i < k; i++) y += rows[r][i] * coef[i]
    residuals[r] = ys[r] - y
    ss += residuals[r] ** 2
  }
  const s2 = ss / (n - k)
  const cov = m.map((row) => Array.from(row.subarray(k, 2 * k), (v) => v * s2))
  return { coef, cov, s: Math.sqrt(s2), residuals }
}

/** Fitted, then fitted again without the readings far off it (the scan of an edge round, a neighbouring wall), twice. */
export function robustFit(rows, ys) {
  let fit = leastSquares(rows, ys)
  for (let pass = 0; pass < 2 && fit; pass++) {
    const abs = Array.from(fit.residuals, Math.abs).sort((a, b) => a - b)
    const mad = abs[Math.floor(abs.length / 2)] * 1.4826
    const limit = Math.max(3 * mad, 0.005)
    const keep = []
    for (let i = 0; i < rows.length; i++) if (Math.abs(fit.residuals[i]) <= limit) keep.push(i)
    if (keep.length === rows.length || keep.length < MIN_READINGS) break
    rows = keep.map((i) => rows[i])
    ys = keep.map((i) => ys[i])
    fit = leastSquares(rows, ys)
  }
  return fit ? { ...fit, n: rows.length } : null
}

/**
 * The readings on a face laid along its long way and its narrow one, each with where it starts and ends but for the odd
 * stray. by: the readings the ways and their ends are taken from, all of them unless given: a row along another face's
 * edge, on the same plane, turns them.
 */
function laidOut(rows, by = rows) {
  const n = by.length
  let [mx, my] = [0, 0]
  for (const r of by) {
    mx += r[0] / n
    my += r[1] / n
  }
  let [xx, xy, yy] = [0, 0, 0]
  for (const r of by) {
    xx += (r[0] - mx) ** 2 / n
    xy += ((r[0] - mx) * (r[1] - my)) / n
    yy += (r[1] - my) ** 2 / n
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2
  const [c, d] = [Math.cos(turn), Math.sin(turn)]
  return [(r) => r[0] * c + r[1] * d, (r) => r[1] * c - r[0] * d].map((way) => {
    const sorted = by.map(way).sort((x, y) => x - y)
    return { at: rows.map(way), lo: sorted[Math.floor(0.03 * n)], hi: sorted[Math.min(n - 1, Math.floor(0.97 * n))] }
  })
}

/** A flat face's edge strip: the bins its readings are laid in across it, fewest and most. */
const STRIP_BINS = [8, 40]
/** Readings within this of the face's level are the flat's, mm; a strip stands this far off it at its edge. */
const STRIP_FLAT = 0.01
const STRIP_OFF = 0.03
/** The flat is this share of the face's width at least: under it, the face is a slope, not a flat with a strip. */
const STRIP_SHARE = 0.5

/**
 * A flat face that reads tilted for one strip along an edge: across the
 * way its readings slope, most of its width lies level with the scan and
 * a strip at one side stands off it, more toward the edge — the scan turns
 * away there into a round, a bevel or a step the face runs over (or stops
 * short of). No lean: the face's own flat is true, its edge is in the
 * wrong place. The lock-side scale of 12 Dec: a wall 1.6 mm high, flat on
 * the scan's own wall over its upper 1.1 mm, its lowest 0.45 mm up to
 * 0.16 mm outside the scan where the bevel under it begins — read as 4.1°
 * and 3.9° of lean in two runs, which no draft mended.
 * rows: [x, y, 1] in the face's plane; ys: the readings; fit: the fit to
 * them all. Returns { way: [gx, gy] — in the plane, from the flat toward
 * the strip —, widthMm, flatMm, offMm (at the edge, signed as the readings:
 * positive where the part stands outside the scan), boundary (how far
 * along way the flat ends), tiltDeg (the flat's own), readings } or null.
 */
export function stripOf(rows, ys, fit, { limit = ANGLE_LIMIT_DEG, mid = [0, 0] } = {}) {
  const [a, b] = fit.coef
  const g = Math.hypot(a, b)
  if (!(g > 0) || rows.length < 2 * MIN_READINGS) return null
  // Across the face's own way — its narrow one or its long one — that the readings slope most nearly along, where an
  // edge is square to; then along the slope itself, and the face's other way: a second edge off the scan (a corner at
  // one end) turns the slope between the two.
  const waysOf = (list) => {
    const n = list.length
    let [mx, my, xx, xy, yy] = [0, 0, 0, 0, 0]
    for (const i of list) [mx, my] = [mx + rows[i][0] / n, my + rows[i][1] / n]
    for (const i of list) [xx, xy, yy] = [xx + (rows[i][0] - mx) ** 2, xy + (rows[i][0] - mx) * (rows[i][1] - my), yy + (rows[i][1] - my) ** 2]
    const turn = Math.atan2(2 * xy, xx - yy) / 2
    return [[Math.cos(turn), Math.sin(turn)], [-Math.sin(turn), Math.cos(turn)]]
  }
  // The face's own readings: those on its plane are every surface's that crosses it, a few to the millimetre all along
  // the part (the wall of 12 Dec: 14 mm long, strays over 110 mm, which read as a flat 91 mm long with the wall its
  // strip). Along each way, from the first to the last stretch that holds a tenth as many as a reading's own does.
  let own = rows.map((_, i) => i)
  for (const [wx, wy] of waysOf(own)) {
    const t = own.map((i) => rows[i][0] * wx + rows[i][1] * wy)
    const [lo, hi] = [Math.min(...t), Math.max(...t)]
    if (!(hi > lo)) return null
    const counts = new Array(STRIP_BINS[1]).fill(0)
    const bin = (x) => Math.min(STRIP_BINS[1] - 1, Math.floor(((x - lo) / (hi - lo)) * STRIP_BINS[1]))
    for (const x of t) counts[bin(x)]++
    const least = Math.max(3, counts.reduce((s, c) => s + c * c, 0) / t.length / 10)
    const dense = counts.map((c, i) => (c >= least ? i : -1)).filter((i) => i >= 0)
    own = own.filter((_, k) => bin(t[k]) >= dense[0] && bin(t[k]) <= dense.at(-1))
  }
  if (own.length < 2 * MIN_READINGS) return null
  const [R, Y] = [own.map((i) => rows[i]), own.map((i) => ys[i])]
  const ways = waysOf(own).sort((p, q) => Math.abs(q[0] * a + q[1] * b) - Math.abs(p[0] * a + p[1] * b))
  for (const [gx, gy] of [ways[0], [a / g, b / g], ways[1]]) {
    const strip = stripAlong(R, Y, gx, gy, limit, mid)
    if (strip) return strip
  }
  return null
}

function stripAlong(rows, ys, gx, gy, limit, middle) {
  const t = rows.map((r) => r[0] * gx + r[1] * gy)
  const median = (xs) => [...xs].sort((x, y) => x - y)[xs.length >> 1]
  let [lo, hi] = [Math.min(...t), Math.max(...t)]
  let [span, nb, bins] = [0, 0, []]
  // Laid in bins across the face, twice: the readings lie on the face's whole plane, and the odd one far along it is
  // another face's edge that crosses the plane — the bins are laid anew over those the face's own readings fill.
  for (let pass = 0; pass < 2; pass++) {
    span = hi - lo
    if (span < MIN_WIDTH) return null
    nb = Math.max(STRIP_BINS[0], Math.min(STRIP_BINS[1], Math.round(span / 0.1)))
    bins = Array.from({ length: nb }, () => [])
    for (let i = 0; i < t.length; i++) if (t[i] >= lo && t[i] <= hi) bins[Math.min(nb - 1, Math.floor(((t[i] - lo) / span) * nb))].push(ys[i])
    if (pass) break
    const counts = bins.map((xs) => xs.length).filter((c) => c >= 3)
    if (!counts.length) return null
    const least = Math.max(3, median(counts) / 4)
    const dense = bins.map((xs, i) => (xs.length >= least ? i : -1)).filter((i) => i >= 0)
    ;[lo, hi] = [lo + (dense[0] * span) / nb, lo + ((dense.at(-1) + 1) * span) / nb]
  }
  const mid = bins.map((xs) => (xs.length >= 3 ? median(xs) : null))
  const filled = mid.filter((m) => m !== null)
  if (filled.length < STRIP_BINS[0]) return null
  // The face's level: what most of its width reads, each bin one voice — an edge's samples lie many to the bin.
  const level = median(filled)
  const flat = mid.map((m) => (m === null ? null : Math.abs(m - level) <= STRIP_FLAT))
  // The longest run of level bins, an empty one within it no break.
  let best = null
  for (let i = 0; i < nb; i++) {
    if (flat[i] !== true) continue
    let j = i
    for (let k = i + 1; k < nb && flat[k] !== false; k++) if (flat[k]) j = k
    if (!best || j - i > best[1] - best[0]) best = [i, j]
    i = j
  }
  if (!best || (best[1] - best[0] + 1) / nb < STRIP_SHARE || ((best[1] - best[0] + 1) * span) / nb < MIN_WIDTH) return null
  // The strip at each side: every bin of it off the level the same way, the one at the edge by STRIP_OFF at least.
  const side = (from, to, outer) => {
    const ms = mid.slice(from, to).filter((m) => m !== null)
    if (!ms.length) return null
    const off = ms[outer ? ms.length - 1 : 0]
    if (!(Math.abs(off - level) >= STRIP_OFF) || ms.some((m) => (m - level) * (off - level) <= 0)) return null
    return { bins: to - from, offMm: off - level }
  }
  const low = side(0, best[0], false)
  const high = side(best[1] + 1, nb, true)
  const strip = low && high ? (Math.abs(low.offMm) >= Math.abs(high.offMm) ? low : high) : (low ?? high)
  if (!strip) return null
  // The flat alone against the scan: within the limit, or the face leans as well.
  const [from, to] = [lo + (best[0] * span) / nb, lo + ((best[1] + 1) * span) / nb]
  // The face's own middle lies in the flat: where it lies in the strip, the level part is another face's that lies
  // nearly in this one's plane, and the face itself is what stands off (the ledge wall of 12 Dec, leaned 1.4° by its
  // extrude's draft beside the slit wall it had stood flush with: 52 mm of that wall level, the face's 15 mm the "strip").
  const tm = middle[0] * gx + middle[1] * gy
  if (!(tm >= from && tm <= to)) return null
  const keep = []
  for (let i = 0; i < t.length; i++) if (t[i] >= from && t[i] <= to) keep.push(i)
  // What most of its readings agree on, where they do: a corner of the scan at one end of the face turns a fit to them all.
  const [fr, fy] = [keep.map((i) => rows[i]), keep.map((i) => ys[i])]
  const own = keep.length >= MIN_READINGS ? (majorityFit(fr, fy) ?? robustFit(fr, fy)) : null
  if (!own) return null
  const tiltDeg = Math.atan(Math.hypot(own.coef[0], own.coef[1])) * DEG
  if (!(tiltDeg <= limit)) return null
  const toward = strip === low ? -1 : 1
  return { way: [toward * gx, toward * gy], widthMm: (strip.bins * span) / nb, flatMm: to - from, offMm: strip.offMm, boundary: toward * (strip === low ? from : to), tiltDeg, readings: own.n }
}

/** How wide the readings on a face lie, mm. */
const widthOf = (rows) => Math.min(...laidOut(rows).map((w) => w.hi - w.lo))

/**
 * Fitted to the readings most of them agree on, or null where no plane has MAJORITY of them. On an edge between two
 * faces the part's samples are both faces', and the scan, which rounds a corner off, reads a tenth of a millimetre from
 * them where it is a hair from either face: a third of the readings of a face three millimetres wide, all at its sides,
 * where they turn a fit to every reading by a degree, and the readings far off that fit are then the face's own. The
 * plane through three readings that lies nearest the middle half of the rest is turned by none of them.
 */
export function majorityFit(rows, ys) {
  const n = rows.length
  // The same three each time: a seeded draw.
  let seed = 7
  const draw = () => ((seed = (seed * 16807) % 2147483647), seed % n)
  const step = Math.max(1, Math.floor(n / MAJORITY_LOOK))
  let best = null
  for (let t = 0; t < MAJORITY_TRIES; t++) {
    const [p, q, r] = [draw(), draw(), draw()]
    const [A, B, C] = [rows[p], rows[q], rows[r]]
    const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])
    if (Math.abs(det) < 1e-9) continue
    const a = ((ys[q] - ys[p]) * (C[1] - A[1]) - (ys[r] - ys[p]) * (B[1] - A[1])) / det
    const b = ((ys[r] - ys[p]) * (B[0] - A[0]) - (ys[q] - ys[p]) * (C[0] - A[0])) / det
    const c = ys[p] - a * A[0] - b * A[1]
    const off = []
    for (let i = t % step; i < n; i += step) off.push(Math.abs(ys[i] - a * rows[i][0] - b * rows[i][1] - c))
    off.sort((x, y) => x - y)
    const middle = off[off.length >> 1]
    if (!best || middle < best.middle) best = { a, b, c, middle }
  }
  if (!best) return null
  const limit = Math.max(3 * 1.4826 * best.middle, 0.01)
  const keep = []
  for (let i = 0; i < n; i++) if (Math.abs(ys[i] - best.a * rows[i][0] - best.b * rows[i][1] - best.c) <= limit) keep.push(i)
  if (keep.length < MAJORITY * n || keep.length < MIN_READINGS) return null
  // Those left out lie on the face's sides; else the scan under it bends, and what most agree on is a part of the bend.
  const ways = laidOut(rows, keep.map((i) => rows[i]))
  const kept = new Set(keep)
  let [out, onSide] = [0, 0]
  for (let i = 0; i < n; i++) {
    if (kept.has(i)) continue
    out++
    if (ways.some((w) => w.at[i] < w.lo + SIDE || w.at[i] > w.hi - SIDE)) onSide++
  }
  if (onSide < SIDE_SHARE * out) return null
  // And those kept do not bow across the face: an arch's flank is a plane to most of it.
  for (const w of ways) {
    const half = (w.hi - w.lo) / 2
    const at = keep.map((i) => (w.at[i] - (w.lo + w.hi) / 2) / (half || 1))
    const bow = leastSquares(at.map((t) => [t * t, t, 1]), keep.map((i) => ys[i]))
    if (bow && Math.abs(bow.coef[0]) > BOW) return null
  }
  return robustFit(keep.map((i) => rows[i]), keep.map((i) => ys[i]))
}

const flat = (w, u, v) => [dot(w, u), dot(w, v)]

/**
 * Whether a point of a plane lies within an outline: steps [ax, ay, bx, by,
 * slack] in the plane, loops in no order. Inside where a ray from it
 * crosses an odd number of them, or within ON_EDGE — and a curve's slack —
 * of one: a face is read to its edges.
 */
export function within(steps) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [ax, ay, bx, by, slack] of steps) {
    const pad = ON_EDGE + slack
    ;[x0, y0, x1, y1] = [Math.min(x0, ax - pad, bx - pad), Math.min(y0, ay - pad, by - pad), Math.max(x1, ax + pad, bx + pad), Math.max(y1, ay + pad, by + pad)]
  }
  // The steps by bands of y, each band with those that pass it or come within their reach of it: a point is held
  // against its own band's alone — an outline of a thousand steps, asked of every triangle of the scan near its plane.
  const bands = Math.max(1, Math.min(256, steps.length >> 2))
  const tall = (y1 - y0) / bands || 1
  const band = (y) => Math.min(bands - 1, Math.max(0, Math.floor((y - y0) / tall)))
  const lists = Array.from({ length: bands }, () => [])
  for (const s of steps) for (let k = band(Math.min(s[1], s[3]) - ON_EDGE - s[4]); k <= band(Math.max(s[1], s[3]) + ON_EDGE + s[4]); k++) lists[k].push(s)
  return (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false
    const near = lists[band(y)]
    let inside = false
    for (const [ax, ay, bx, by] of near) if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
    if (inside) return true
    for (const [ax, ay, bx, by, slack] of near) {
      const [dx, dy] = [bx - ax, by - ay]
      const l2 = dx * dx + dy * dy
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= ON_EDGE + slack) return true
    }
    return false
  }
}

/**
 * The same round a cylinder of radius R: steps [qa, ta, qb, tb, slack], q
 * the angle round the axis and t the way along it. Inside where a ray from
 * the point along the axis crosses an odd number of them — a whole bore's
 * two rims bound it as an arc's four edges do.
 */
export function around(steps, R) {
  const turn = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI))
  // Each step the short way round from its first end.
  const list = steps.map(([qa, ta, qb, tb, slack]) => [qa, ta, turn(qb - qa), tb, slack])
  let [t0, t1] = [Infinity, -Infinity]
  for (const [, ta, , tb, slack] of list) [t0, t1] = [Math.min(t0, ta - ON_EDGE - slack, tb - ON_EDGE - slack), Math.max(t1, ta + ON_EDGE + slack, tb + ON_EDGE + slack)]
  return (q, t) => {
    if (t < t0 || t > t1) return false
    let inside = false
    for (const [qa, ta, dq, tb] of list) {
      const x = turn(q - qa)
      if (dq !== 0 && (dq > 0 ? x >= 0 && x < dq : x >= dq && x < 0) && ta + (x / dq) * (tb - ta) > t) inside = !inside
    }
    if (inside) return true
    for (const [qa, ta, dq, tb, slack] of list) {
      const [px, py, dx, dy] = [R * turn(q - qa), t - ta, R * dq, tb - ta]
      const l2 = dx * dx + dy * dy
      const k = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0
      if (Math.hypot(px - k * dx, py - k * dy) <= ON_EDGE + slack) return true
    }
    return false
  }
}

/** Two of the scan's triangles are one flat facet where their normals stand within this, degrees, and their planes within this, mm. */
const FLAT_DEG = 0.02
const FLAT_MM = 0.003
/** A triangle of the scan lies under a round face with every corner this near it, mm (the tolerance's three where that is more), and its normal this near square to the axis, degrees. */
const FACET_REACH = 0.3
const FACET_SQUARE_DEG = 15
/** The share of a round face the facets found under it must cover to be judged by them. */
const FACET_SHARE = 0.5
/** A round face stands unread where its scan's facets lie this share of the limit's rise over its height off the round. */
export const COARSE_SHARE = 0.5
/**
 * A wall whose scan's facets lie this share of the limit's rise off the round, or more, is read by the facets' own
 * corners where they say its angle (facetsUnder): this many or more, this many along its foot and along its top —
 * within ROUND_CORNER_END of the wall's own height of each end, or past it — none further round the axis from the
 * wall's middle than this, radians, and all on one round to what CORNER_FIT_MM and CORNER_FIT_SHARE allow a flat
 * wall's. A scan whose wall stops short of the part's has no corners at one end, and the wall is read as it was.
 */
const ROUND_CORNER_SHARE = 0.25
const ROUND_CORNER_MIN = 8
const ROUND_CORNER_EDGE = 3
const ROUND_CORNER_END = 0.25
const ROUND_CORNER_ARC = 0.6

/**
 * The scan's flat facets under each round face that has its outline: the
 * scan's triangles (corners: nine numbers a triangle, in the part's frame)
 * that lie on the face, those in one plane taken as one facet — a CAD
 * export's long triangles, which the app cuts small before anything is
 * measured (densify.js), are found whole again. Adds to each such face
 * facets { count, area, sagMm }: sagMm how far the facets' middles lie off
 * the round, by area — a facet reaching c round a radius R lies c²/8R off
 * it. A triangle with two corners on the wall's foot and one on its top
 * edge leans by that over the wall's height, its neighbour the other way,
 * and where they are few and uneven the lean the readings show is theirs:
 * the lock-side scale's rear rim of 12 Dec (R 298, 2.4 mm tall) stood on 12
 * triangles leaning −0.1° to 2.0°, 0.037 mm off the round, and read 0.62°
 * off a scan that is upright there. A scanner's mesh has a facet a triangle,
 * a fraction of a millimetre wide, and nothing to say here.
 *
 * The facets' corners lie on the scan's round, as a flat wall's lie on its
 * curve (cornersUnder): where the facets are coarse enough to lean the wall
 * (ROUND_CORNER_SHARE) the corners of each — its rim's, the facet taken
 * whole wherever it reaches — are fitted for the wall's lean: how far each
 * stands off the part's round, a + b·φ + c·φ² + (k + w·φ)·t, φ round the
 * axis from the wall's middle and t along it. The curve in φ takes up a
 * round a little larger, smaller or off centre; k + w·φ is what the scan's
 * radius gains a millimetre of the axis more than the part's, at φ. Adds
 * facets.corners { count, lean: k, twist: w, from: the middle's angle,
 * leftMm, seDeg } where the corners say it. The lock-side scale's long
 * rear wall of 12 Dec (Ø146, 2.6 mm tall, 38 facets) read 1.64° off by
 * its triangles; its 40 corners lie on an upright round to 0.0001 mm.
 */
export function facetsUnder(elements, corners, { T = 0.1, limit = ANGLE_LIMIT_DEG } = {}) {
  const reach = Math.max(FACET_REACH, 3 * T)
  const square = Math.sin(FACET_SQUARE_DEG / DEG)
  const count = Math.floor((corners?.length ?? 0) / 9)
  for (const e of elements) {
    if (e.kind !== 'axis' || !e.outline?.length || !(e.radius > 0) || !count) continue
    const ax = e.dir
    const [e1, e2] = basisOf(ax)
    const R = e.radius
    const grow = e.slope ?? 0
    const o = e.point
    const mid = e.at ?? e.point
    const round = (w) => [Math.atan2(dot(w, e2), dot(w, e1)), dot(w, ax)]
    const own = around(e.outline.map(([a, b, slack]) => [...round(sub(a, o)), ...round(sub(b, o)), slack]), R)
    // A facet's plane: where its normal looks round the axis and along it, and how far it lies from the face's middle.
    const keyOf = (n, p) => [(Math.atan2(dot(n, e2), dot(n, e1)) * DEG) / FLAT_DEG, (Math.asin(dot(n, ax)) * DEG) / FLAT_DEG, dot(n, sub(p, mid)) / FLAT_MM]
    // The box the face lies in, a first sieve.
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const [a, b, slack] of e.outline) for (const p of [a, b]) for (let k = 0; k < 3; k++) [lo[k], hi[k]] = [Math.min(lo[k], p[k] - slack - reach), Math.max(hi[k], p[k] + slack + reach)]
    const cells = new Map()
    const groups = []
    for (let i = 0; i < count; i++) {
      const c = corners.subarray ? corners.subarray(9 * i, 9 * i + 9) : corners.slice(9 * i, 9 * i + 9)
      let on = true
      for (let k = 0; on && k < 9; k++) on = c[k] >= lo[k % 3] && c[k] <= hi[k % 3]
      if (!on) continue
      const v = [[c[0], c[1], c[2]], [c[3], c[4], c[5]], [c[6], c[7], c[8]]]
      for (const p of v) {
        const w = sub(p, o)
        const t = dot(w, ax)
        if (Math.abs(len(sub(w, scale(ax, t))) - R - grow * t) > reach) on = false
      }
      if (!on) continue
      const m = scale(add(add(v[0], v[1]), v[2]), 1 / 3)
      if (!own(...round(sub(m, o)))) continue
      const nf = cross(sub(v[1], v[0]), sub(v[2], v[0]))
      const area = len(nf) / 2
      if (!(area > 1e-9)) continue
      const n = scale(nf, 1 / (2 * area))
      const up = dot(n, ax)
      if (Math.abs(up) > square) continue
      const key = keyOf(n, v[0])
      const cell = key.map(Math.floor)
      let g = null
      for (let a = -1; !g && a <= 1; a++) for (let b = -1; !g && b <= 1; b++) for (let d = -1; !g && d <= 1; d++) g = cells.get(`${cell[0] + a},${cell[1] + b},${cell[2] + d}`)?.find((x) => x.key.every((y, k) => Math.abs(y - key[k]) <= 1)) ?? null
      if (!g) {
        // The way it reaches round the face: square to the axis, in its plane.
        g = { key, n, along: unit(cross(ax, n)), from: Infinity, to: -Infinity, area: 0 }
        groups.push(g)
        const at = cell.join(',')
        cells.set(at, [...(cells.get(at) ?? []), g])
      }
      g.area += area
      for (const p of v) {
        const s = dot(sub(p, mid), g.along)
        ;[g.from, g.to] = [Math.min(g.from, s), Math.max(g.to, s)]
      }
    }
    const A = groups.reduce((s, g) => s + g.area, 0)
    if (!(A >= FACET_SHARE * e.area)) continue
    const sag = (g) => R - Math.sqrt(Math.max(0, R * R - Math.min(R, (g.to - g.from) / 2) ** 2))
    e.facets = { count: groups.length, area: A, sagMm: groups.reduce((s, g) => s + g.area * sag(g), 0) / A }
    // Coarse enough to lean the wall: what their corners say of it.
    if (!(e.facets.sagMm >= ROUND_CORNER_SHARE * Math.tan(limit / DEG) * e.tall) || groups.length > CORNER_FACETS_MOST) continue
    // Each facet whole, wherever it reaches: every triangle of the scan in its plane and on the round.
    for (const g of groups) [g.u, g.v, g.points] = [...basisOf(g.n), new Map()]
    const from = Math.atan2(dot(sub(mid, o), e2), dot(sub(mid, o), e1))
    for (let i = 0; i < count; i++) {
      const v = [0, 3, 6].map((k) => [corners[9 * i + k], corners[9 * i + k + 1], corners[9 * i + k + 2]])
      const q = v.map((p) => {
        const w = sub(p, o)
        const t = dot(w, ax)
        const [x, y] = [dot(w, e1), dot(w, e2)]
        return [Math.atan2(y, x), t, Math.hypot(x, y) - R - grow * t]
      })
      if (q.some((p) => Math.abs(p[2]) > reach)) continue
      const nf = cross(sub(v[1], v[0]), sub(v[2], v[0]))
      const l = len(nf)
      if (!(l > 2e-9)) continue
      const n = scale(nf, 1 / l)
      if (Math.abs(dot(n, ax)) > square) continue
      const key = keyOf(n, v[0])
      const g = groups.find((x) => Math.abs(x.key[0] - key[0]) <= 1 && Math.abs(x.key[1] - key[1]) <= 1 && Math.abs(x.key[2] - key[2]) <= 1)
      if (!g) continue
      v.forEach((p, k) => g.points.set(p.join(','), [dot(sub(p, mid), g.u), dot(sub(p, mid), g.v), Math.atan2(Math.sin(q[k][0] - from), Math.cos(q[k][0] - from)), q[k][1], q[k][2]]))
    }
    const found = new Map()
    for (const g of groups) for (const p of rimCorners(g.points.values())) found.set(`${p[2].toFixed(6)},${p[3].toFixed(4)},${p[4].toFixed(4)}`, [p[2], p[3], p[4]])
    const P = [...found.values()]
    if (P.length < ROUND_CORNER_MIN || P.some((p) => Math.abs(p[0]) > ROUND_CORNER_ARC)) continue
    // The wall's own reach along the axis. Corners along its foot and along its top: one edge's say nothing of the lean.
    const ends = e.outline.flatMap(([a, b]) => [dot(sub(a, o), ax), dot(sub(b, o), ax)])
    const [t0, t1] = [Math.min(...ends), Math.max(...ends)]
    const span = t1 - t0
    if (!(span > 0) || P.filter((p) => p[1] <= t0 + ROUND_CORNER_END * span).length < ROUND_CORNER_EDGE || P.filter((p) => p[1] >= t1 - ROUND_CORNER_END * span).length < ROUND_CORNER_EDGE) continue
    const tm = (t0 + t1) / 2
    const fit = leastSquares(P.map((p) => [1, p[0], p[0] * p[0], p[1] - tm, p[0] * (p[1] - tm)]), P.map((p) => p[2]))
    if (!fit || fit.s > Math.max(CORNER_FIT_MM, CORNER_FIT_SHARE * Math.tan(limit / DEG) * span)) continue
    const seDeg = Math.sqrt(Math.max(0, fit.cov[3][3])) * DEG
    if (!(seDeg <= MAX_SE_DEG)) continue
    e.facets.corners = { count: P.length, lean: fit.coef[3], twist: fit.coef[4], from, leftMm: fit.s, seDeg }
  }
  return elements
}

/** A triangle of the scan lies under a flat face with its normal this near the face's, degrees; a long one is counted in pieces no longer than this, mm, each where its middle lies within the face's outline and FACET_REACH of its plane. */
const CORNER_NORMAL_DEG = 15
const CORNER_PIECE = 0.5
const CORNER_PIECES = 64
/** A facet under a flat face counts with this share of the facets found under it or more: a sliver the cutting left, its normal a rounding's, is no facet. Those that count cover this share of them together, or the face is not theirs to say. */
const CORNER_FACET_SHARE = 0.02
const CORNER_FACETS_COVER = 0.9
/** A corner of a facet: a point of its rim this far, mm, off the line between its neighbours. */
const CORNER_BEND = 0.002
/**
 * A flat face stands on facets reaching across it where they count for this many by area or more, and have this many
 * corners or more. Where a corner lies across the face did not matter in the end: one near its middle line was held
 * to mean the facets did not reach across, and a wall with one was read by its triangles — the lock-side scale of 12
 * Dec had two such, upright to 0.27° and 0.08° by their corners and 1.02° and 0.62° off by the triangles, which the
 * model then leaned to the triangles. What the corners do not lie flat on is caught by the fit left over (CORNER_FIT_MM).
 */
const CORNER_FACETS = 1.5
const CORNER_MIN = 5
/** More facets than this under a face are a scanner's mesh, a facet a triangle: nothing to look for. */
const CORNER_FACETS_MOST = 400
/** The corners lie on one curve where they stand within this share of the limit's rise across the face of it, or this, mm; the curve may bow under the face this many times what a face not flat lies off its plane. */
const CORNER_FIT_SHARE = 0.25
const CORNER_FIT_MM = 0.003
const CORNER_BOW = 2

/** The corners of a flat facet from the points of its triangles, [x, y, …] in its plane: its rim's, those the cutting set on a straight edge left out. */
function rimCorners(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list) => {
    const h = []
    for (const q of list) {
      while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop()
      h.push(q)
    }
    return h.slice(0, -1)
  }
  let rim = [...half(p), ...half([...p].reverse())]
  // A point all but on the line between its neighbours is one the cutting set there.
  for (let again = true; again && rim.length > 3; ) {
    again = false
    for (let i = 0; i < rim.length && rim.length > 3; i++) {
      const [a, q, b] = [rim[(i + rim.length - 1) % rim.length], rim[i], rim[(i + 1) % rim.length]]
      const l = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (l > 0 && Math.abs(turn(a, b, q)) / l > CORNER_BEND) continue
      rim = rim.filter((x) => x !== q)
      again = true
      break
    }
  }
  return rim
}

/**
 * The scan's own corners under each flat face that has its outline, where
 * the scan there is a few flat facets reaching right across the face: the
 * scan's triangles (corners: nine numbers a triangle, in the part's frame)
 * near the face's plane, those in one plane taken as one facet whole, as
 * facetsUnder takes them. A CAD export has a corner only where two of its
 * edges meet: the corners lie on the part, the triangles between them on
 * chords of it, and a wall that curves a little along its length is cut
 * into triangles that each lean — the one standing on a long chord of the
 * foot one way, the one hanging from a shorter chord of the top edge the
 * other, by less. The readings lie on the triangles, and their lean is
 * read as the wall's: the lock-side scale's lower wall of 12 Dec (2.1 mm
 * tall, 30.8 mm long, bowing 0.15 mm) stands on three corners at its foot
 * and five at its top, each end's top corner right above its foot's; its
 * six triangles lean 0° to −0.98°, and the wall read 0.33° to 0.78° off in
 * eight runs and was leaned 0.56° to 0.83° to the triangles in five.
 *
 * Adds to each such face corners { count, facets, tiltDeg, dir, leftMm,
 * bowMm }: the scan's normal at the face's middle by a fit through the
 * corners — their height over the face a + b·s + c·t + d·s² (s along the
 * face, t across it; with seven corners or more a twist e·s·t too) —
 * leftMm what the corners stand off that, bowMm the curve's bulge over the
 * face's length. Not where a corner lies in the middle of the face's width
 * (a scanner's mesh, corners all over), where the facets are one in effect
 * (a flat the scan has flat), where the corners are fewer than five or all
 * along one edge, or where they do not lie on one such curve: those faces
 * are read by their readings, as all were.
 */
export function cornersUnder(elements, corners, { T = 0.1, limit = ANGLE_LIMIT_DEG } = {}) {
  const reach = Math.max(FACET_REACH, 3 * T)
  const cap = Math.max(1, 5 * T)
  const near = Math.cos(CORNER_NORMAL_DEG / DEG)
  const count = Math.floor((corners?.length ?? 0) / 9)
  const triangle = (i) => [0, 3, 6].map((k) => [corners[9 * i + k], corners[9 * i + k + 1], corners[9 * i + k + 2]])
  if (!count || !elements.some((e) => e.kind === 'plane' && e.outline?.length)) return elements
  // Every triangle's normal and area, once: each face looks through them all.
  const normals = new Float32Array(3 * count)
  const areas = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const c = 9 * i
    const [ax, ay, az, bx, by, bz] = [corners[c + 3] - corners[c], corners[c + 4] - corners[c + 1], corners[c + 5] - corners[c + 2], corners[c + 6] - corners[c], corners[c + 7] - corners[c + 1], corners[c + 8] - corners[c + 2]]
    const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
    const l = Math.hypot(nx, ny, nz)
    areas[i] = l / 2
    if (l > 2e-9) [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]] = [nx / l, ny / l, nz / l]
  }
  each: for (const e of elements) {
    if (e.kind !== 'plane' || !e.outline?.length) continue
    const n = e.dir
    const [u, v] = basisOf(n)
    const o = e.point
    const mid = e.at ?? e.point
    const own = within(e.outline.map(([a, b, slack]) => [...flat(sub(a, o), u, v), ...flat(sub(b, o), u, v), slack]))
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const [a, b, slack] of e.outline) for (const p of [a, b]) for (let k = 0; k < 3; k++) [lo[k], hi[k]] = [Math.min(lo[k], p[k] - slack - reach), Math.max(hi[k], p[k] + slack + reach)]
    // A facet's plane: where its normal looks off the face's, and how far it lies from the face's middle.
    const keyOf = (nn, p) => [(dot(nn, u) * DEG) / FLAT_DEG, (dot(nn, v) * DEG) / FLAT_DEG, dot(nn, sub(p, mid)) / FLAT_MM]
    const facetAt = (cells, key) => {
      const cell = key.map(Math.floor)
      for (let a = 0; a < 27; a++) {
        // The facet's own cell first, then those round it.
        const d = [((a + 13) % 27) % 3, Math.floor(((a + 13) % 27) / 3) % 3, Math.floor(((a + 13) % 27) / 9)]
        const g = cells.get(`${cell[0] + d[0] - 1},${cell[1] + d[1] - 1},${cell[2] + d[2] - 1}`)?.find((x) => x.key.every((y, k) => Math.abs(y - key[k]) <= 1))
        if (g) return g
      }
      return null
    }
    const put = (cells, g) => {
      const at = g.key.map(Math.floor).join(',')
      cells.set(at, [...(cells.get(at) ?? []), g])
    }
    // A triangle facing as the face does, within CORNER_NORMAL_DEG: its normal and area, else null.
    const facing = (i) => (areas[i] > 1e-9 && normals[3 * i] * n[0] + normals[3 * i + 1] * n[1] + normals[3 * i + 2] * n[2] >= near ? { area: areas[i], nn: [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]] } : null)
    // The facets under the face, each with the area of it within the outline: a long triangle by its pieces.
    const cells = new Map()
    const groups = []
    const pieces = []
    for (let i = 0; i < count; i++) {
      let on = true
      for (let k = 0; on && k < 3; k++) on = Math.max(corners[9 * i + k], corners[9 * i + 3 + k], corners[9 * i + 6 + k]) >= lo[k] && Math.min(corners[9 * i + k], corners[9 * i + 3 + k], corners[9 * i + 6 + k]) <= hi[k]
      if (!on) continue
      const f = facing(i)
      if (!f) continue
      const t = triangle(i)
      const k = Math.min(CORNER_PIECES, Math.max(1, Math.ceil(Math.max(len(sub(t[1], t[0])), len(sub(t[2], t[1])), len(sub(t[0], t[2]))) / CORNER_PIECE)))
      let inside = 0
      // k² pieces: the small triangles of the lattice, upright and upside down, by their middles.
      for (let a = 0; a < k; a++) {
        for (let b = 0; b < k - a; b++) {
          for (const third of b < k - a - 1 ? [1 / 3, 2 / 3] : [1 / 3]) {
            const [wa, wb] = [(a + third) / k, (b + third) / k]
            const w = sub([0, 1, 2].map((j) => t[0][j] + wa * (t[1][j] - t[0][j]) + wb * (t[2][j] - t[0][j])), o)
            if (Math.abs(dot(w, n)) > reach) continue
            const [x, y] = flat(w, u, v)
            if (!own(x, y)) continue
            inside += f.area / (k * k)
            pieces.push([x, y, f.area / (k * k)])
          }
        }
      }
      if (!(inside > 0)) continue
      const key = keyOf(f.nn, t[0])
      let g = facetAt(cells, key)
      if (!g) {
        if (groups.length >= CORNER_FACETS_MOST) continue each
        g = { key, area: 0, points: new Map() }
        groups.push(g)
        put(cells, g)
      }
      g.area += inside
    }
    const A = groups.reduce((s, g) => s + g.area, 0)
    if (!(A >= FACET_SHARE * e.area)) continue
    // One facet in effect: a flat the scan has flat, read as it was.
    if (A * A < CORNER_FACETS * groups.reduce((s, g) => s + g.area * g.area, 0)) continue
    const kept = groups.filter((g) => g.area >= CORNER_FACET_SHARE * A)
    if (kept.reduce((s, g) => s + g.area, 0) < CORNER_FACETS_COVER * A) continue
    // Each of them whole, wherever it reaches: every triangle of the scan in its plane.
    for (let i = 0; i < count; i++) {
      const f = facing(i)
      if (!f) continue
      const key = keyOf(f.nn, [corners[9 * i], corners[9 * i + 1], corners[9 * i + 2]])
      const g = kept.find((x) => Math.abs(x.key[0] - key[0]) <= 1 && Math.abs(x.key[1] - key[1]) <= 1 && Math.abs(x.key[2] - key[2]) <= 1)
      if (!g) continue
      for (const p of triangle(i)) {
        const w = sub(p, o)
        g.points.set(p.join(','), [dot(w, u), dot(w, v), dot(w, n)])
      }
    }
    const found = new Map()
    for (const g of kept) for (const p of rimCorners(g.points.values())) if (Math.abs(p[2]) <= cap) found.set(`${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`, p)
    // The face's own lie: its middle and its long and short way, by the area of the scan under it.
    const mean = (f) => pieces.reduce((s, r) => s + r[2] * f(r), 0) / A
    const [mx, my] = [mean((r) => r[0]), mean((r) => r[1])]
    const [sxx, sxy, syy] = [mean((r) => (r[0] - mx) ** 2), mean((r) => (r[0] - mx) * (r[1] - my)), mean((r) => (r[1] - my) ** 2)]
    const q = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    const [lx, ly] = [Math.cos(q), Math.sin(q)]
    const width = Math.sqrt(12 * Math.max(0, (sxx + syy) / 2 - Math.hypot((sxx - syy) / 2, sxy)))
    const length = Math.sqrt(12 * ((sxx + syy) / 2 + Math.hypot((sxx - syy) / 2, sxy)))
    const P = [...found.values()].map(([x, y, h]) => [(x - mx) * lx + (y - my) * ly, (y - my) * lx - (x - mx) * ly, h])
    if (P.length < CORNER_MIN) continue
    // Corners along both edges: one edge's alone say nothing of the lean.
    if (!P.some((p) => p[1] > 0) || !P.some((p) => p[1] < 0)) continue
    const rowOf = P.length >= 7 ? (p) => [1, p[0], p[1], p[0] * p[0], p[0] * p[1]] : (p) => [1, p[0], p[1], p[0] * p[0]]
    const fit = leastSquares(P.map(rowOf), P.map((p) => p[2]))
    if (!fit) continue
    const rise = Math.tan(limit / DEG) * width
    const bow = (fit.coef[3] * length * length) / 4
    if (fit.s > Math.max(CORNER_FIT_MM, CORNER_FIT_SHARE * rise) || Math.abs(bow) > CORNER_BOW * Math.max(T, 0.05)) continue
    const [hs, ht] = [fit.coef[1], fit.coef[2]]
    // The scan's surface stands h over the face: its normal the face's less the slope, along and across.
    const along = add(scale(u, lx), scale(v, ly))
    const across = sub(scale(v, lx), scale(u, ly))
    e.corners = { count: P.length, facets: kept.length, tiltDeg: Math.atan(Math.hypot(hs, ht)) * DEG, dir: unit(sub(n, add(scale(along, hs), scale(across, ht)))), leftMm: fit.s, bowMm: bow }
  }
  return elements
}

/**
 * Each element against the scan under it, from the part-side readings
 * ({ positions, values, count }: values the scan's signed distance, positive
 * where the part stands outside it, NaN where no scan is near). Adds to
 * each: scan { readings, tiltDeg, seDeg, rms, dir } — dir the scan's normal
 * or axis — or unread, why not. A face is read by its own readings, those
 * within its outline (elementsOf); one without an outline by all on its
 * plane or cylinder, as every face was before 12 Dec.
 */
export function measureElements(elements, readings, { T = 0.1, limit = ANGLE_LIMIT_DEG } = {}) {
  const { positions: P, values: V, count } = readings
  // Readings further off than this are another surface's scan, not this face's.
  const cap = Math.max(1, 5 * T)
  // The scan under a face further off its own best plane than this (rms) is another shape — a round the part squares
  // off, a step — and its tilt is no angle of the face's.
  const flatLimit = Math.max(T, 0.05)
  for (const e of elements) {
    const rows = []
    const ys = []
    let near = 0
    if (e.kind === 'plane') {
      const n = e.dir
      const [u, v] = basisOf(n)
      const [ox, oy, oz] = e.point
      // The face's own readings: those within its outline. Its plane runs through the whole part, and every surface
      // that crosses it has readings on it — the floor of a relief 10 mm² large had 542 of its own and 1289 of walls
      // all round the part at its height, which tilted it 0.44° where it lay flat on the scan to 0.003° (12 Dec).
      const own = e.outline?.length ? within(e.outline.map(([a, b, slack]) => [...flat(sub(a, e.point), u, v), ...flat(sub(b, e.point), u, v), slack])) : null
      for (let i = 0; i < count; i++) {
        const x = P[3 * i] - ox
        const y = P[3 * i + 1] - oy
        const z = P[3 * i + 2] - oz
        if (Math.abs(x * n[0] + y * n[1] + z * n[2]) > ON_PLANE) continue
        if (own && !own(x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2])) continue
        near++
        const d = V[i]
        if (!Number.isFinite(d) || Math.abs(d) > cap) continue
        rows.push([x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2], 1])
        ys.push(d)
      }
      // Where the scan is flat under the face, the readings most of them agree on; where it is not — a bend, a round the
      // part squares off — most of them may agree on one flank of it, which is no angle of the face's.
      const all = rows.length >= MIN_READINGS ? robustFit(rows, ys) : null
      // Where they all agree, none is left out: a small face's bend of a few microns has a side most of them lie on.
      const fit = all && all.s > AGREED && all.s <= flatLimit ? (majorityFit(rows, ys) ?? all) : all
      if (!fit) {
        e.unread = near ? 'too little scan under it' : 'no readings on it'
        continue
      }
      // The scan's surface is the face moved in by each reading: its normal n + a·u + b·v.
      const [a, b] = fit.coef
      const tilt = Math.atan(Math.hypot(a, b)) * DEG
      const se = Math.sqrt((fit.cov[0][0] + fit.cov[1][1]) / 2) * DEG
      if (!(se <= MAX_SE_DEG)) {
        e.unread = 'too small or too scattered to read its angle'
        continue
      }
      if (widthOf(rows) < MIN_WIDTH) {
        e.unread = 'too narrow to read its angle'
        continue
      }
      if (fit.s > flatLimit) {
        e.unread = `the scan under it is not flat (rms ${fit.s.toFixed(2)} mm off a plane): no angle to read — the deviation shows where it differs`
        continue
      }
      e.scan = { readings: fit.n, tiltDeg: tilt, seDeg: se, rms: fit.s, dir: unit(add(n, add(scale(u, a), scale(v, b)))) }
      // Where the scan under it is a few flat facets reaching right across it, its angle is their corners' (cornersUnder): the readings lie on the facets, the corners on the part.
      if (e.corners) e.scan = { ...e.scan, tiltDeg: e.corners.tiltDeg, dir: e.corners.dir, corners: { count: e.corners.count, facets: e.corners.facets, readTiltDeg: tilt } }
      // Off: a lean of the whole face, or its flat true and one strip along an edge off the scan (stripOf) — by the readings, where the face is read by them.
      const mid = sub(e.at ?? e.point, e.point)
      const strip = !e.corners && tilt > limit ? stripOf(rows, ys, fit, { limit, mid: [dot(mid, u), dot(mid, v)] }) : null
      if (strip) {
        const [wx, wy] = strip.way
        const dir = unit(add(scale(u, wx), scale(v, wy)))
        // Where the flat ends, on the face's middle line: the face's own point moved along the way, the rest of it kept.
        const along = dot(mid, dir)
        e.scan.strip = { dir, at: add(add(e.point, sub(mid, scale(dir, along))), scale(dir, strip.boundary)), widthMm: strip.widthMm, flatMm: strip.flatMm, offMm: strip.offMm, tiltDeg: strip.tiltDeg }
      }
      // Further off than a lean goes (OTHER_SURFACE_DEG): how much of the face has scan within reach at all, and how
      // far inside and outside the scan the face stands where it has (all but the outermost twentieth each way).
      if (e.scan.tiltDeg >= OTHER_SURFACE_DEG && !strip) {
        const sorted = Float64Array.from(ys).sort()
        const q = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))]
        e.scan.other = { under: rows.length / near, reach: cap, inside: Math.max(0, -q(0.05)), outside: Math.max(0, q(0.95)) }
      }
    } else {
      // A round face shorter along its axis than a flat one may be narrow: the readings near it are its neighbours'
      // as much as its own — the walls it runs into, tangent to it, and the edges above and under it — and what they
      // slope by is no lean of its axis. The lock-side scale of 12 Dec: a corner round 0.9 mm tall between a cove and
      // a bevel read 2.8° off, and unread until the app's own snap moved the outline 0.01 mm; seven pairs hung on it.
      if (e.tall < MIN_WIDTH) {
        e.unread = `too short along its axis to read its angle (${e.tall.toFixed(1)} mm)`
        continue
      }
      const ax = e.dir
      const [e1, e2] = basisOf(ax)
      const R = e.radius
      // A wall with a draft on it: its radius grows by this along the axis.
      const grow = e.slope ?? 0
      // Outward from the axis on a boss, into it on a bore: the scan's distance from the axis grows by −d on a boss, d in a bore.
      const way = e.side === 'bore' ? 1 : -1
      const [ox, oy, oz] = e.point
      // The face's own readings, as a flat one's: the walls a round runs into stay within ON_CYLINDER of it for
      // √(2·R·ON_CYLINDER) past its ends — half a millimetre at R 2.5 — and its cylinder runs on through the part.
      const round = (w) => [Math.atan2(dot(w, e2), dot(w, e1)), dot(w, ax)]
      const own = e.outline?.length ? around(e.outline.map(([a, b, slack]) => [...round(sub(a, e.point)), ...round(sub(b, e.point)), slack]), R) : null
      for (let i = 0; i < count; i++) {
        const w = [P[3 * i] - ox, P[3 * i + 1] - oy, P[3 * i + 2] - oz]
        const t = dot(w, ax)
        const r = sub(w, scale(ax, t))
        const rl = len(r)
        if (Math.abs(rl - R - grow * t) > ON_CYLINDER) continue
        if (own && !own(Math.atan2(dot(r, e2), dot(r, e1)), t)) continue
        near++
        const d = V[i]
        if (!Number.isFinite(d) || Math.abs(d) > cap) continue
        const c = dot(r, e1) / rl
        const s = dot(r, e2) / rl
        rows.push([1, c, s, t * c, t * s])
        ys.push(way * d)
      }
      const fit = rows.length >= MIN_READINGS ? robustFit(rows, ys) : null
      if (!fit) {
        e.unread = near ? 'too little scan round it' : 'no readings on it'
        continue
      }
      const [, , , c3, c4] = fit.coef
      // The angle between the round face and the scan's surface under it, at its largest over the readings: along the
      // axis the scan stands c3·cos + c4·sin off per mm at each of them. Round a whole bore that is the axis's own
      // tilt; on a short arc of a large round — a wall — only the lean across the wall shows in the surface, and a
      // turn of the axis within the wall moves nothing the scan can tell (an R448 wall 8 mm long read 6.5° off where
      // the scan leaned 0.8°, the lock-side scale of 11 Dec).
      let lean = 0
      let at = null
      // The least and the most the scan leans along the arc, signed: midway between them is the draft that leaves least.
      let [least, most] = [Infinity, -Infinity]
      for (const row of rows) {
        const signed = c3 * row[1] + c4 * row[2]
        ;[least, most] = [Math.min(least, signed), Math.max(most, signed)]
        const l = Math.abs(signed)
        if (l > lean) [lean, at] = [l, row]
      }
      const tilt = Math.atan(lean) * DEG
      const [ca, sa] = at ? [at[1], at[2]] : [Math.SQRT1_2, Math.SQRT1_2]
      const se = Math.sqrt(Math.max(0, ca * ca * fit.cov[3][3] + 2 * ca * sa * fit.cov[3][4] + sa * sa * fit.cov[4][4])) * DEG
      // The scan's axis: as fitted round most of a turn; on a short arc the part of it the surface shows, across the arc's middle.
      let [a3, a4] = [c3, c4]
      const mc = rows.reduce((n, row) => n + row[1], 0) / rows.length
      const ms = rows.reduce((n, row) => n + row[2], 0) / rows.length
      const spread = Math.hypot(mc, ms)
      let wall = null
      if (spread > SHORT_ARC) {
        const along = (c3 * mc + c4 * ms) / spread
        ;[a3, a4] = [(along * mc) / spread, (along * ms) / spread]
        // A wall, then, with a face's own way to look: out of the part at its middle — away from the axis on a boss,
        // toward it in a bore — on the part, and on the scan, whose radius gains more per mm of the axis: midway
        // between the least and the most along the arc, the lean one draft answers best.
        const out = add(scale(e1, mc / spread), scale(e2, ms / spread))
        const sign = e.side === 'bore' ? -1 : 1
        if (e.side) wall = { dir: unit(scale(sub(out, scale(ax, grow)), sign)), scanDir: unit(scale(sub(out, scale(ax, grow + (least + most) / 2)), sign)) }
      }
      // A wall whose scan is flat facets coarse enough to lean it, with corners that say its angle (facetsUnder): read
      // by them — what the scan's radius gains a millimetre of the axis more than the part's, at each reading's place
      // round the axis — where the readings find a round at all. The readings lie on the facets, the corners on the part.
      const rc = spread > SHORT_ARC && fit.s <= flatLimit ? e.facets?.corners : null
      if (rc) {
        let [lo, hi] = [Infinity, -Infinity]
        const leanAt = (c, s) => rc.lean + rc.twist * Math.atan2(Math.sin(Math.atan2(s, c) - rc.from), Math.cos(Math.atan2(s, c) - rc.from))
        for (const row of rows) {
          const signed = leanAt(row[1], row[2])
          ;[lo, hi] = [Math.min(lo, signed), Math.max(hi, signed)]
        }
        const along = leanAt(mc, ms)
        if (wall) wall.scanDir = unit(scale(sub(add(scale(e1, mc / spread), scale(e2, ms / spread)), scale(ax, grow + (lo + hi) / 2)), e.side === 'bore' ? -1 : 1))
        e.scan = { readings: fit.n, tiltDeg: Math.atan(Math.max(Math.abs(lo), Math.abs(hi))) * DEG, seDeg: rc.seDeg, rms: fit.s, dir: unit(add(ax, add(scale(e1, (along * mc) / spread), scale(e2, (along * ms) / spread)))), ...(wall ? { wall } : {}), corners: { count: rc.count, facets: e.facets.count, readTiltDeg: tilt } }
        continue
      }
      // A wall whose scan is flat facets too coarse to show its angle (facetsUnder): each leans by its own distance
      // off the round over the wall's height, and the lean read is theirs. Round most of a turn they lean every way
      // and the axis fitted through them is the round's own: a bore on eighteen flats is read as it was.
      const rise = Math.tan(limit / DEG) * e.tall
      if (spread > SHORT_ARC && e.facets?.sagMm > COARSE_SHARE * rise) {
        e.coarse = { facets: e.facets.count, sagMm: e.facets.sagMm, riseMm: rise }
        e.unread = `the scan under it is ${e.facets.count} flat facet${e.facets.count === 1 ? '' : 's'} lying ${e.facets.sagMm.toFixed(3)} mm off its round, over half of what ±${limit}° is across its ${e.tall.toFixed(1)} mm (${rise.toFixed(3)} mm): too coarse to show its angle`
        continue
      }
      if (!(se <= MAX_SE_DEG)) {
        e.unread = 'too short or too little of its round scanned to read its axis'
        continue
      }
      if (fit.s > flatLimit) {
        e.unread = `the scan round it is not round (rms ${fit.s.toFixed(2)} mm off a cylinder): no axis to read — the deviation shows where it differs`
        continue
      }
      e.scan = { readings: fit.n, tiltDeg: tilt, seDeg: se, rms: fit.s, dir: unit(add(ax, add(scale(e1, a3), scale(e2, a4)))), ...(wall ? { wall } : {}) }
    }
  }
  return elements
}

const DATUMS = [
  { id: 'X', kind: 'datum', dir: [1, 0, 0] },
  { id: 'Y', kind: 'datum', dir: [0, 1, 0] },
  { id: 'Z', kind: 'datum', dir: [0, 0, 1] },
]

/** The angle between two features, degrees, 0 to 90: planes by their normals, axes and lines by their directions. */
function featureAngle(A, B, a = A.dir, b = B.dir) {
  const phi = Math.acos(Math.min(1, Math.abs(dot(a, b)))) * DEG
  // A plane against a line: square to it when its normal runs along the line.
  return (A.kind === 'plane') !== (B.kind === 'plane') ? 90 - phi : phi
}

/**
 * Pairs that are nearly parallel, square or at 45° (within PAIR_WINDOW_DEG),
 * each against the exact angle, on the part and on the scan where both are
 * read. Planes and axes pair with each other and with the part's X, Y and Z.
 * verdict: ok (within ±limit), off (further, and the scan does not lean so),
 * as-scanned (further, and the scan leans as the part does), look (further,
 * and the scan cannot say).
 */
export function pairsOf(elements, { T = 0.1, limit = ANGLE_LIMIT_DEG, window = PAIR_WINDOW_DEG } = {}) {
  const all = [...elements, ...DATUMS]
  const out = []
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i]
      const B = all[j]
      if (A.kind === 'datum' && B.kind === 'datum') continue
      const datum = A.kind === 'datum' || B.kind === 'datum'
      const psi = featureAngle(A, B)
      // Against an axis of the part: a plane square to it or at 45°, an axis along it or at 45° (square to one is along another).
      const nominals = datum ? (A.kind === 'plane' || B.kind === 'plane' ? [90, 45] : [0, 45]) : [0, 45, 90]
      const nominal = nominals.find((x) => Math.abs(psi - x) <= window)
      if (nominal === undefined) continue
      const off = Math.abs(psi - nominal)
      let relation = nominal === 0 ? 'parallel' : nominal === 90 ? 'square' : '45°'
      let offset = null
      if (A.kind === 'axis' && B.kind === 'axis' && nominal === 0) {
        offset = lineDistance(A.point, A.dir, B.point)
        if (offset <= Math.max(0.5, 5 * T)) relation = 'coaxial'
      }
      const sa = A.kind === 'datum' ? A.dir : A.scan?.dir
      const sb = B.kind === 'datum' ? B.dir : B.scan?.dir
      const scanOff = sa && sb ? Math.abs(featureAngle(A, B, sa, sb) - nominal) : null
      const verdict = off <= limit ? 'ok' : scanOff === null ? 'look' : Math.abs(off - scanOff) <= limit ? 'as-scanned' : 'off'
      out.push({ a: A.id, b: B.id, relation, nominal, offDeg: off, scanOffDeg: scanOff, ...(offset !== null ? { offsetMm: offset } : {}), verdict })
    }
  }
  return out
}

const RANK = { off: 0, look: 1, 'as-scanned': 2, ok: 3 }

/** How far two walls' normals must stand apart to say which way both run, as the length of their cross product (about 3°). */
const APART = 0.05
/** A face is a wall of a sweep where its normal is this near square to the sweep's direction (the part's own faces: exact). */
const WALL = 1e-4
/** The sweep directions tried for one feature, and the walls two of which seed the scan's direction: a part of hundreds of planes stays quick. */
const SWEEP_DIRS = 6
/** The share of a sweep's walls read whose scan must run along one direction for the sweep to be called askew. */
const SWEEP_SHARE = 0.8
const SWEEP_SEEDS = 40
const clamp1 = (x) => Math.max(-1, Math.min(1, x))
/** A direction with its largest component positive: one name for a line's two ways. */
const upright = (d) => {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(d[i]) > Math.abs(d[m]) ? i : m), 0)
  return d[k] < 0 ? scale(d, -1) : d
}

/**
 * How the scan's face under a plane stands off it, split about the part's
 * axis most nearly in the plane (Z for an upright wall): { axis, leanDeg —
 * the scan's face tipped toward +axis (negative: toward −axis), turnDeg —
 * turned about it }. A lean is a wall not upright (a draft, a sweep askew);
 * a turn is its line in the sketch a little off. about: the axis to split
 * about instead (0, 1, 2) — the one a face's feature is swept along
 * (turnOfLine): a bevel cut by a drafted extrude along Z has X or Y most
 * nearly in it, and its line's turn then read as a lean no draft mends.
 */
export function leanOf(dir, scanDir, about = null) {
  const k = [0, 1, 2].includes(about) ? about : [2, 0, 1].reduce((m, i) => (Math.abs(dir[i]) < Math.abs(dir[m]) - 1e-9 ? i : m), 2)
  const D = [0, 0, 0]
  D[k] = 1
  const flat = (v) => sub(v, scale(D, dot(v, D)))
  const [p, q] = [flat(dir), flat(scanDir)]
  return {
    axis: 'XYZ'[k],
    leanDeg: (Math.asin(clamp1(dot(scanDir, D))) - Math.asin(clamp1(dot(dir, D)))) * DEG,
    turnDeg: Math.atan2(dot(D, cross(p, q)), dot(p, q)) * DEG,
  }
}

/**
 * The walls of one feature that lean alike. A feature swept along one
 * direction (an extrude) has walls that all run along it; where the scan's
 * faces under them run along another, one cause tilts them all — the
 * direction the feature is swept along — and one change mends them, where
 * face by face they read as so many faults. For each feature with three or
 * more planes read as walls of one sweep, two of them off: { feature, walls,
 * read, alike (the walls whose scan runs along scanDir, within half the
 * limit, SWEEP_SHARE of them at least), ids (those of them off), partDir,
 * scanDir, offDeg, mends (of ids, how many the turned sweep brings within
 * the limit) }. A lean of 1° is 0.03 mm over a wall 2 mm high: no score at
 * ±0.1 mm shows it.
 */
export function sweepsOf(elements, { limit = ANGLE_LIMIT_DEG } = {}) {
  const by = new Map()
  for (const e of elements) {
    // Not a flat with a strip off along one edge (stripOf): what it reads is its edge, no lean of a sweep's.
    if (e.kind !== 'plane' || e.features?.length !== 1 || e.scan?.strip) continue
    if (!by.has(e.features[0])) by.set(e.features[0], [])
    by.get(e.features[0]).push(e)
  }
  const out = []
  for (const [feature, planes] of by) {
    if (planes.filter((e) => e.scan).length < 3) continue
    // Every direction two of the feature's planes both run along: a block has three, and its walls lean about one.
    const dirs = []
    const large = planes.length > SWEEP_SEEDS ? [...planes].sort((x, y) => y.area - x.area).slice(0, SWEEP_SEEDS) : planes
    for (let i = 0; i < large.length; i++) {
      for (let j = i + 1; j < large.length; j++) {
        const c = cross(large[i].dir, large[j].dir)
        if (len(c) < APART) continue
        const d = upright(unit(c))
        if (!dirs.some((x) => dot(x, d) > 1 - 1e-9)) dirs.push(d)
      }
    }
    // Of them — the few with the most walls — the one whose turn mends the most.
    const swept = dirs
      .map((d) => ({ d, walls: planes.filter((e) => Math.abs(dot(e.dir, d)) < WALL) }))
      .filter((x) => x.walls.length >= 3)
      .sort((x, y) => y.walls.length - x.walls.length)
      .slice(0, SWEEP_DIRS)
    let best = null
    for (const { d, walls } of swept) {
      const s = sweepAlong(walls, d, limit)
      if (s && (!best || s.mends > best.mends || (s.mends === best.mends && s.alike > best.alike))) best = s
    }
    if (best) out.push({ feature, ...best })
  }
  return out.sort((x, y) => y.ids.length - x.ids.length)
}

/** One sweep's walls (planes running along partDir) against the scan under them: sweepsOf's entry without its feature, or null. */
function sweepAlong(walls, partDir, limit) {
  const read = walls.filter((e) => e.scan)
  if (read.length < 3 || read.filter((e) => e.verdict === 'off').length < 2) return null
  // The direction the scan's faces under them run along: of every two's, the one most of them agree on — the two
  // taken from the largest walls, where there are very many.
  const offIt = (e, d) => Math.abs(Math.asin(clamp1(dot(e.scan.dir, d)))) * DEG
  const seeds = read.length > SWEEP_SEEDS ? [...read].sort((x, y) => y.area - x.area).slice(0, SWEEP_SEEDS) : read
  let alike = []
  for (let i = 0; i < seeds.length; i++) {
    for (let j = i + 1; j < seeds.length; j++) {
      const c = cross(seeds[i].scan.dir, seeds[j].scan.dir)
      if (len(c) < APART) continue
      const d = unit(c)
      const a = read.filter((e) => offIt(e, d) <= limit / 2)
      if (a.length > alike.length) alike = a
    }
  }
  // Most of the walls must agree: where part of a feature leans and the rest stands true, turning the sweep sets the
  // true walls off (the lock-side scale's arm leaned, its handle did not: 10 of 16 alike, and the outline swept along
  // their direction went from 15 angles off to 88).
  if (alike.length < 3 || alike.length < SWEEP_SHARE * read.length) return null
  // Fitted over those: partDir + a·u + b·v square to each scan normal.
  const [u, v] = basisOf(partDir)
  const fit = leastSquares(
    alike.map((e) => [dot(e.scan.dir, u), dot(e.scan.dir, v)]),
    alike.map((e) => -dot(e.scan.dir, partDir)),
  )
  if (!fit) return null
  const scanDir = unit(add(partDir, add(scale(u, fit.coef[0]), scale(v, fit.coef[1]))))
  const offDeg = Math.acos(clamp1(dot(scanDir, partDir))) * DEG
  const ids = alike.filter((e) => e.verdict === 'off')
  if (!(offDeg > limit / 2) || ids.length < 2) return null
  // Each wall as the turned sweep would leave it: its normal square to scanDir, against the scan's.
  const mends = ids.filter((e) => Math.acos(clamp1(dot(e.scan.dir, unit(sub(e.dir, scale(scanDir, dot(e.dir, scanDir))))))) * DEG <= limit).length
  return { walls: walls.length, read: read.length, alike: alike.length, ids: ids.map((e) => e.id), partDir: partDir.map((x) => r3(x, 5)), scanDir: scanDir.map((x) => r3(x, 5)), offDeg: r3(offDeg), mends }
}

/**
 * The whole check: the elements measured against the readings (when there
 * are any), the pairs, and the verdict. Returns { limitDeg, windowDeg, met,
 * off, faces: { checked, read, ok, off, unread }, pairs: { checked, exact,
 * ok, off, asScanned, look }, sweeps (sweepsOf), elements, pairList } —
 * elements and pairList plain to write, every number rounded, the exact pairs
 * counted but not listed.
 */
export function angleCheck(elements, readings, { T = 0.1, limit = ANGLE_LIMIT_DEG, listPairs = 40, scan = null } = {}) {
  // The scan's own triangles, where they are given: a round wall on facets too coarse is left unread, a flat one on facets reaching across it read by their corners.
  if (readings?.count && scan?.length) {
    facetsUnder(elements, scan, { T, limit })
    cornersUnder(elements, scan, { T, limit })
  }
  if (readings?.count) measureElements(elements, readings, { T, limit })
  for (const e of elements) e.verdict = e.scan ? (e.scan.tiltDeg <= limit ? 'ok' : 'off') : 'unread'
  const pairs = pairsOf(elements, { T, limit })
  const exact = (p) => p.offDeg < 0.001 && p.verdict === 'ok'
  const count = (v) => pairs.filter((p) => p.verdict === v).length
  const faces = {
    checked: elements.length,
    read: elements.filter((e) => e.scan).length,
    ok: elements.filter((e) => e.verdict === 'ok').length,
    off: elements.filter((e) => e.verdict === 'off').length,
    unread: elements.filter((e) => e.verdict === 'unread').length,
  }
  const pairCounts = { checked: pairs.length, exact: pairs.filter(exact).length, ok: count('ok'), off: count('off'), asScanned: count('as-scanned'), look: count('look') }
  const off = faces.off + pairCounts.off
  const ids = new Map(elements.map((e) => [e.id, e]))
  // Every pair off is listed; of those within the limit, each plane or axis once a relation (parallel, square, 45°, coaxial), with its worst.
  const shown = new Set()
  const listed = pairs
    .filter((p) => !exact(p))
    .sort((x, y) => RANK[x.verdict] - RANK[y.verdict] || y.offDeg - x.offDeg)
    .filter((p) => {
      if (p.verdict !== 'ok') return true
      const own = [p.a, p.b].filter((id) => !DATUMS.some((d) => d.id === id)).map((id) => `${id} ${p.relation}`)
      if (own.some((k) => shown.has(k))) return false
      own.forEach((k) => shown.add(k))
      return true
    })
    .slice(0, listPairs + count('off') + count('as-scanned') + count('look'))
  const plainElement = (e) => ({
    id: e.id,
    kind: e.kind,
    features: e.features,
    faces: e.faces.length,
    faceList: e.faces.slice(0, 8),
    area: r3(e.area, 1),
    at: e.at.map((x) => r3(x, 2)),
    dir: e.dir.map((x) => r3(x, 5)),
    ...(e.radius ? { diameter: r3(2 * e.radius, 3) } : {}),
    // A wall with a draft on it (a cone near a cylinder): the draft.
    ...(e.slope ? { draftDeg: r3(Math.atan(e.slope) * DEG, 2) } : {}),
    ...(e.scan ? { readings: e.scan.readings, tiltDeg: r3(e.scan.tiltDeg), seDeg: r3(e.scan.seDeg), rms: r3(e.scan.rms, 4), scanDir: e.scan.dir.map((x) => r3(x, 5)) } : { unread: e.unread ?? 'no scan readings' }),
    // A flat face, or a round wall, read by the corners of the scan's facets under it: how many of each, and what the readings on the facets said.
    ...(e.scan?.corners ? { corners: { count: e.scan.corners.count, facets: e.scan.corners.facets, readTiltDeg: r3(e.scan.corners.readTiltDeg) } } : {}),
    // A round wall left unread for the scan's facets under it: how many, how far off the round, and what the limit is over its height.
    ...(!e.scan && e.coarse ? { coarse: { facets: e.coarse.facets, sagMm: r3(e.coarse.sagMm), riseMm: r3(e.coarse.riseMm) } } : {}),
    // Which way a plane's scan stands off it (leanOf), where it is off.
    ...(e.scan && e.kind === 'plane' && e.verdict === 'off' ? (({ axis, leanDeg, turnDeg }) => ({ lean: { axis, deg: r3(leanDeg, 2) }, turnDeg: r3(turnDeg, 2) }))(leanOf(e.dir, e.scan.dir)) : {}),
    // Which way a round wall's scan leans off it — a short arc of a round along one of the part's axes, read as the
    // flat wall it nearly is: what a draft on it takes.
    ...(e.scan?.wall && e.verdict === 'off' && e.dir.some((x) => Math.abs(x) > 1 - 1e-9)
      ? { lean: { axis: 'XYZ'[e.dir.findIndex((x) => Math.abs(x) > 1 - 1e-9)], deg: r3(leanOf(e.scan.wall.dir, e.scan.wall.scanDir, e.dir.findIndex((x) => Math.abs(x) > 1 - 1e-9)).leanDeg, 2) }, wall: e.scan.wall.dir.map((x) => r3(x, 5) || 0) }
      : {}),
    // A flat true to the scan with one strip along an edge off it (stripOf): toward — the part's axis the strip lies along the face to, signed.
    ...(e.scan?.strip && e.verdict === 'off'
      ? (({ dir, at, widthMm, flatMm, offMm, tiltDeg }) => {
          const k = [0, 1, 2].reduce((m, i) => (Math.abs(dir[i]) > Math.abs(dir[m]) ? i : m), 0)
          return { strip: { toward: `${dir[k] < 0 ? '−' : '+'}${'XYZ'[k]}`, dir: dir.map((x) => r3(x, 3)), at: at.map((x) => r3(x, 2)), widthMm: r3(widthMm, 2), flatMm: r3(flatMm, 2), offMm: r3(offMm), flatTiltDeg: r3(tiltDeg, 2) } }
        })(e.scan.strip)
      : {}),
    // A flat face so far off that the scan has another surface there (OTHER_SURFACE_DEG): the share of it with scan within reach, and how far it stands off the scan there.
    ...(e.scan?.other && e.verdict === 'off' ? { other: { underShare: r3(e.scan.other.under, 2), reachMm: r3(e.scan.other.reach, 2), insideMm: r3(e.scan.other.inside, 2), outsideMm: r3(e.scan.other.outside, 2) } } : {}),
    verdict: e.verdict,
  })
  const name = (id) => {
    const e = ids.get(id)
    return e ? { id, kind: e.kind, features: e.features, at: e.at.map((x) => r3(x, 2)) } : { id, kind: 'datum' }
  }
  // The round walls left unread for the scan's facets under them (facetsUnder), each said: the list of elements is cut short on its way to the result.
  const coarse = elements.filter((e) => !e.scan && e.coarse).map((e) => ({ id: e.id, features: e.features, diameter: r3(2 * e.radius, 3), at: e.at.map((x) => r3(x, 2)), facets: e.coarse.facets, sagMm: r3(e.coarse.sagMm), riseMm: r3(e.coarse.riseMm), tallMm: r3(e.tall, 2) }))
  // The flat faces read by the corners of the scan's facets (cornersUnder), each said, for the same reason.
  const byCorners = elements.filter((e) => e.scan?.corners).map((e) => ({ id: e.id, kind: e.kind, features: e.features, area: r3(e.area, 1), at: e.at.map((x) => r3(x, 2)), ...(e.kind === 'axis' ? { diameter: r3(2 * e.radius, 3) } : {}), corners: e.scan.corners.count, facets: e.scan.corners.facets, tiltDeg: r3(e.scan.tiltDeg), readTiltDeg: r3(e.scan.corners.readTiltDeg), verdict: e.verdict }))
  return {
    limitDeg: limit,
    windowDeg: PAIR_WINDOW_DEG,
    met: off === 0,
    off,
    faces,
    ...(coarse.length ? { coarse } : {}),
    ...(byCorners.length ? { byCorners } : {}),
    pairs: pairCounts,
    sweeps: sweepsOf(elements, { limit }),
    elements: elements.map(plainElement).sort((x, y) => RANK[x.verdict] - RANK[y.verdict] || (y.tiltDeg ?? -1) - (x.tiltDeg ?? -1)),
    pairList: listed.map((p) => ({ ...p, a: name(p.a), b: name(p.b), offDeg: r3(p.offDeg), scanOffDeg: p.scanOffDeg === null ? null : r3(p.scanOffDeg), ...(p.offsetMm !== undefined ? { offsetMm: r3(p.offsetMm) } : {}) })),
  }
}

/**
 * What a flat face read OTHER_SURFACE_DEG or more off has under it (an element's `other`), in words: "scan within
 * 1 mm of 25 % of it, the face up to 0.95 mm inside the scan there".
 */
export function otherWords(o) {
  const mm = (x) => Number(Number(x).toFixed(2))
  const [i, out] = [o.insideMm >= 0.02, o.outsideMm >= 0.02]
  const where = i && out ? `from ${mm(o.insideMm)} mm inside the scan to ${mm(o.outsideMm)} mm outside it` : i ? `up to ${mm(o.insideMm)} mm inside the scan` : out ? `up to ${mm(o.outsideMm)} mm outside the scan` : ''
  return `scan within ${mm(o.reachMm)} mm of ${Math.round(100 * o.underShare)} % of it${where ? `, the face ${where} there` : ''}`
}

/** One element or datum in words: "plane P3 (Extrude 2)", "the X axis". */
export function elementWords(e) {
  if (!e || e.kind === 'datum') return `the ${e?.id ?? '?'} axis`
  const what = e.kind === 'plane' ? 'plane' : 'axis'
  return `${what} ${e.id}${e.features?.length ? ` (${e.features.slice(0, 2).join(', ')})` : ''}`
}

/** A curve drawn as lines: this many at least, each turning the same way by this much, degrees. */
export const ROW_LINES = 3
export const ROW_STEP_DEG = [0.3, 6]
/** How near two ends lie to be one corner of a sketch, mm. */
const CORNER = 1e-4

/** The circle through three points of a plane: { c, r }, or null where they lie in a line. */
function circleOf(p, q, s) {
  const [ax, ay, bx, by] = [q[0] - p[0], q[1] - p[1], s[0] - p[0], s[1] - p[1]]
  const d = 2 * (ax * by - ay * bx)
  if (Math.abs(d) < 1e-12) return null
  const [a2, b2] = [ax * ax + ay * ay, bx * bx + by * by]
  const u = [(by * a2 - ay * b2) / d, (ax * b2 - bx * a2) / d]
  return { c: [p[0] + u[0], p[1] + u[1]], r: Math.hypot(u[0], u[1]) }
}

/**
 * The curves a sketch draws as rows of short lines: lines end to end, each
 * turning the same way by ROW_STEP_DEG, ROW_LINES of them at least — a
 * curve followed facet by facet (a CAD mesh's arcs are polygons, and a fit
 * to them draws each side). Each flat wall of such a row lies along a curve
 * of the scan: the angle check reads it tilted and its neighbours "meant
 * parallel" where neither is so, and a draft there leans a wall that stands
 * true (the lock-side scale of 12 Dec: an end wall read 0.84° leaning where
 * the mesh's facets lean 0.00°).
 * entities: a sketch's, as reverse_feature_list { detail: "full" } lists
 * them. Returns [{ pieces (ids, in order along the row), points (its
 * corners, in order), stepDeg (mean), ccw, lengthMm, arc: { c, r, start,
 * sweep (radians, counter-clockwise, as the sketch's arcs), residualMm (the
 * corners off it at most), bowMm (the arc off the lines at most) }, before,
 * after (the piece it joins at each end and that piece's end there,
 * { entity, at: "a" | "b" }; null where none or several) }], longest first.
 * A row whose corners lie on no one circle still comes back: residualMm
 * says so.
 */
export function rowsOfSketch(entities, { lines: least = ROW_LINES, stepDeg = ROW_STEP_DEG } = {}) {
  const lines = (entities ?? []).filter((e) => e.kind === 'line' && Array.isArray(e.a) && Array.isArray(e.b) && !e.construction)
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < CORNER
  // The ends of every piece that has two: a corner where a third piece ends is no row's inside.
  const ends = []
  for (const e of entities ?? []) {
    if (e.construction) continue
    if (e.kind === 'line') ends.push({ id: e.id, at: 'a', p: e.a }, { id: e.id, at: 'b', p: e.b })
    else if (e.kind === 'arc' && Array.isArray(e.c)) for (const [at, t] of [['a', e.start], ['b', e.start + e.sweep]]) ends.push({ id: e.id, at, p: [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)] })
    else if (e.kind === 'spline' && Array.isArray(e.pts) && !e.closed) ends.push({ id: e.id, at: 'a', p: e.pts[0] }, { id: e.id, at: 'b', p: e.pts.at(-1) })
  }
  const at = (p, but) => ends.filter((x) => x.id !== but && near(x.p, p))
  const turn = (d, e) => Math.atan2(d[0] * e[1] - d[1] * e[0], d[0] * e[0] + d[1] * e[1]) * DEG
  // The line that goes on from a line's end, and how far it turns there: null at a corner of three, or onto an arc.
  const next = (line, from, to) => {
    const there = at(to, line.id)
    if (there.length !== 1) return null
    const l = lines.find((x) => x.id === there[0].id)
    if (!l) return null
    const [a, b] = near(l.a, to) ? [l.a, l.b] : [l.b, l.a]
    return { line: l, from: a, to: b, step: turn([to[0] - from[0], to[1] - from[1]], [b[0] - a[0], b[1] - a[1]]) }
  }
  const fits = (s, sign) => Math.abs(s) >= stepDeg[0] && Math.abs(s) <= stepDeg[1] && Math.sign(s) === sign
  const used = new Set()
  const rows = []
  for (const first of lines) {
    if (used.has(first.id)) continue
    for (const [a, b] of [[first.a, first.b], [first.b, first.a]]) {
      const n1 = next(first, a, b)
      if (!n1 || used.has(n1.line.id) || !fits(n1.step, Math.sign(n1.step))) continue
      const sign = Math.sign(n1.step)
      // Back to where the row begins, then along it.
      let [head, from, to] = [first, a, b]
      for (let guard = 0; guard < lines.length; guard++) {
        const p = next(head, to, from)
        // Walking backwards the turn reads the other way round.
        if (!p || used.has(p.line.id) || p.line.id === first.id || !fits(-p.step, sign)) break
        ;[head, from, to] = [p.line, p.to, p.from]
      }
      const row = [{ line: head, from, to }]
      const steps = []
      for (let guard = 0; guard < lines.length; guard++) {
        const last = row.at(-1)
        const n = next(last.line, last.from, last.to)
        if (!n || used.has(n.line.id) || row.some((x) => x.line.id === n.line.id) || !fits(n.step, sign)) break
        row.push(n)
        steps.push(Math.abs(n.step))
      }
      if (row.length < least) continue
      for (const x of row) used.add(x.line.id)
      const points = [row[0].from, ...row.map((x) => x.to)]
      const ccw = sign > 0
      const circle = circleOf(points[0], points[Math.floor(points.length / 2)], points.at(-1))
      let arc = null
      if (circle) {
        const angle = (p) => Math.atan2(p[1] - circle.c[1], p[0] - circle.c[0])
        const [p0, p1] = ccw ? [points[0], points.at(-1)] : [points.at(-1), points[0]]
        let sweep = angle(p1) - angle(p0)
        while (sweep <= 0) sweep += 2 * Math.PI
        const chord = Math.max(...row.map((x) => Math.hypot(x.to[0] - x.from[0], x.to[1] - x.from[1])))
        arc = {
          c: circle.c,
          r: circle.r,
          start: angle(p0),
          sweep,
          residualMm: r3(Math.max(...points.map((p) => Math.abs(Math.hypot(p[0] - circle.c[0], p[1] - circle.c[1]) - circle.r))), 4),
          bowMm: r3(circle.r - Math.sqrt(Math.max(0, circle.r * circle.r - (chord * chord) / 4)), 4),
        }
      }
      const beside = (p, id) => {
        const there = at(p, id)
        return there.length === 1 ? { entity: there[0].id, at: there[0].at } : null
      }
      rows.push({
        pieces: row.map((x) => x.line.id),
        points,
        stepDeg: r3(steps.reduce((s, x) => s + x, 0) / steps.length, 2),
        ccw,
        lengthMm: r3(row.reduce((s, x) => s + Math.hypot(x.to[0] - x.from[0], x.to[1] - x.from[1]), 0), 2),
        arc,
        before: beside(points[0], row[0].line.id),
        after: beside(points.at(-1), row.at(-1).line.id),
      })
      break
    }
  }
  return rows.sort((x, y) => y.pieces.length - x.pieces.length)
}

/**
 * The row of a sketch a flat wall stands on: its middle over one of the
 * row's lines and its face along it. frame: the sketch's { origin, normal,
 * basisU, basisV }. Returns { row, piece } or null.
 */
export function rowOfWall(e, rows, frame, { offMm = 0.1 } = {}) {
  if (e?.kind !== 'plane' || !frame?.basisU || !frame?.basisV || !Array.isArray(e.at)) return null
  const w = sub(e.at, frame.origin ?? [0, 0, 0])
  const p = [dot(w, frame.basisU), dot(w, frame.basisV)]
  const n = [dot(e.dir, frame.basisU), dot(e.dir, frame.basisV)]
  const nl = Math.hypot(n[0], n[1])
  // A wall of the sketch's sweep: its normal lies in the sketch's plane, but for a draft's lean.
  if (nl < 0.9) return null
  for (const row of rows ?? []) {
    for (let i = 0; i < row.pieces.length; i++) {
      const [a, b] = [row.points[i], row.points[i + 1]]
      const d = [b[0] - a[0], b[1] - a[1]]
      const l = Math.hypot(d[0], d[1])
      const t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (l * l)
      const off = Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / l
      if (t > -0.05 && t < 1.05 && off < offMm && Math.abs(d[0] * n[0] + d[1] * n[1]) / (l * nl) < 0.05) return { row, piece: row.pieces[i] }
    }
  }
  return null
}

/** How far a sketch line's ends may lie off a face's plane for the face to be swept from it, mm (the check's figures are rounded). */
const ON_LINE = 0.03

/**
 * The line of a sketch a flat face is swept from: both its ends in the
 * face's plane and the face's middle over its length — a wall of an
 * extrude, or a bevel a drafted one cuts from the sketch's plane.
 * e: a plane of the angle check ({ at, dir }); entities: the sketch's;
 * frame: its { origin, normal, basisU, basisV }. Returns { piece, a, b, t
 * (where along it the face's middle lies, 0 to 1), lengthMm } or null.
 */
export function lineOfFace(e, entities, frame) {
  if (e?.kind !== 'plane' || !frame?.basisU || !frame?.basisV || !Array.isArray(e.at) || !Array.isArray(e.dir)) return null
  const o = frame.origin ?? [0, 0, 0]
  const w = sub(e.at, o)
  const m = [dot(w, frame.basisU), dot(w, frame.basisV)]
  const off = (p) => Math.abs(dot(sub(add(o, add(scale(frame.basisU, p[0]), scale(frame.basisV, p[1]))), e.at), e.dir))
  let best = null
  for (const l of entities ?? []) {
    if (l.kind !== 'line' || l.construction || !Array.isArray(l.a) || !Array.isArray(l.b)) continue
    const d = [l.b[0] - l.a[0], l.b[1] - l.a[1]]
    const length = Math.hypot(d[0], d[1])
    if (!(length > 1e-3) || off(l.a) > ON_LINE || off(l.b) > ON_LINE) continue
    const t = ((m[0] - l.a[0]) * d[0] + (m[1] - l.a[1]) * d[1]) / (length * length)
    if (t < -0.05 || t > 1.05) continue
    // Two lines end to end in one plane: the one the middle lies further within.
    if (!best || Math.abs(t - 0.5) < Math.abs(best.t - 0.5)) best = { piece: l.id, a: l.a, b: l.b, t, lengthMm: length }
  }
  return best
}

/**
 * A face off the scan, split about the direction its sketch is swept
 * along, and the turn of its line that brings it to the scan's: the line
 * turned about the point under the face's middle, so that nothing but the
 * face's angle moves. The upper bevel of the lock-side scale of 12 Dec: cut
 * by an extrude drafted 71.6° from a line drawn level where the scan's
 * bevel ran on 3.5° turned — 1.1° off, read as a lean toward X (leanOf
 * about the axis most nearly in the face), which no draft mended.
 * e: the check's plane ({ dir, scanDir }); line: lineOfFace's; frame: the
 * sketch's. Returns { about (0, 1, 2), leanDeg, turnDeg (about +axis),
 * lineDeg (the line's turn on the sheet, counter-clockwise), tiltDeg (how
 * far the turn tilts the face), set: { a, b } (the line's ends after) } or
 * null where the sketch lies on no plane of the part's axes or the face's
 * normal runs along the sweep.
 */
export function turnOfLine(e, line, frame) {
  if (!line || !Array.isArray(e?.scanDir) || !Array.isArray(frame?.normal)) return null
  const about = [0, 1, 2].find((i) => Math.abs(frame.normal[i]) > 1 - 1e-6)
  if (about === undefined) return null
  const flat = (v) => [dot(v, frame.basisU), dot(v, frame.basisV)]
  const [p, q] = [flat(e.dir), flat(e.scanDir)]
  const reach = Math.hypot(p[0], p[1])
  if (!(reach > 0.05) || !(Math.hypot(q[0], q[1]) > 0.05)) return null
  const turn = Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1])
  const { leanDeg, turnDeg } = leanOf(e.dir, e.scanDir, about)
  const t = Math.max(0, Math.min(1, line.t))
  const c = [line.a[0] + t * (line.b[0] - line.a[0]), line.a[1] + t * (line.b[1] - line.a[1])]
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)]
  const turned = (v) => [r3(c[0] + (v[0] - c[0]) * cs - (v[1] - c[1]) * sn, 4), r3(c[1] + (v[0] - c[0]) * sn + (v[1] - c[1]) * cs, 4)]
  return { about, leanDeg, turnDeg, lineDeg: turn * DEG, tiltDeg: 2 * Math.asin(clamp1(reach * Math.sin(Math.abs(turn) / 2))) * DEG, set: { a: turned(line.a), b: turned(line.b) } }
}

/** The rows that are curves at tolerance T: their corners on one circle and the arc within the lines, each to T / 2. */
export function curveRows(rows, T) {
  return (rows ?? []).filter((r) => r.arc && r.arc.residualMm <= T / 2 && r.arc.bowMm <= T / 2)
}

/**
 * One reverse_sketch_edit that redraws rows of a sketch as an arc each:
 * { remove: { pieces }, add: { entities, constraints }, arcs: [{ id, row }] }.
 * Each arc ends on the row's own end corners, held coincident with the
 * piece the row joined there — the next row's arc where that piece is one
 * of its lines. nextId: the sketch's, for the arcs' ids.
 */
export function arcsForRows(rows, nextId) {
  const d = (x, n) => Number(x.toFixed(n))
  const arcs = rows.map((row, i) => ({ id: nextId + i, row }))
  // A row's arc runs counter-clockwise: from the row's first corner where it turns left, from its last where right.
  const endAt = (row, first) => (row.ccw === first ? 'a' : 'b')
  const gone = new Map(arcs.flatMap((x) => x.row.pieces.map((p, k) => [p, { arc: x, first: k === 0 }])))
  const constraints = []
  const seen = new Set()
  for (const x of arcs) {
    for (const [first, beside] of [[true, x.row.before], [false, x.row.after]]) {
      if (!beside) continue
      const other = gone.get(beside.entity)
      const q = other ? { entity: other.arc.id, at: endAt(other.arc.row, other.first) } : { entity: beside.entity, at: beside.at }
      const p = { entity: x.id, at: endAt(x.row, first) }
      // Two rows end to end name their joint once each: held once.
      const key = [`${p.entity}${p.at}`, `${q.entity}${q.at}`].sort().join('|')
      if (seen.has(key) || p.entity === q.entity) continue
      seen.add(key)
      constraints.push({ kind: 'coincident', p, q })
    }
  }
  return {
    remove: { pieces: arcs.flatMap((x) => x.row.pieces) },
    add: { entities: arcs.map((x) => ({ kind: 'arc', id: x.id, c: x.row.arc.c.map((v) => d(v, 5)), r: d(x.row.arc.r, 5), start: d(x.row.arc.start, 7), sweep: d(x.row.arc.sweep, 7) })), constraints },
    arcs,
  }
}

/** A pair in words: "plane P3 (Extrude 2) square to the Z axis". */
export function pairWords(p) {
  const rel = p.relation === 'coaxial' ? 'coaxial with' : p.relation === 'parallel' ? 'parallel to' : p.relation === 'square' ? 'square to' : 'at 45° to'
  return `${elementWords(p.a)} ${rel} ${elementWords(p.b)}`
}
