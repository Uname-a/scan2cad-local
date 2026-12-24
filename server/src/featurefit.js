// SPDX-License-Identifier: AGPL-3.0-only
// A flat or a round face of the CAD part fitted to the scan on it, and how
// far the figures read off the fit can be trusted (CAPTURE.md Y94): each
// size's own ±, at 95 in 100.
//
// The fit is least squares on the points' distance from the face as drawn,
// along its outward normal: a flat face's offset and two tilts; a round one's
// radius, its axis's place and two tilts; a cone's those and its slope; a
// ball's radius and middle. What is read off it (a diameter, the
// distance of two faces) is then a weighted sum of the points' errors, and its
// ± is what those errors can do to that sum. Three of them, together:
//
//   the scatter    what is left after the fit. Neighbouring points of a scan
//                  err together (a mesh is smoothed, a frame is off as a
//                  whole), so the leftovers are read for how far apart they
//                  still agree, and only what is independent counts as many.
//   the scanner    its error by its last check (inspect.js scannerCheck: the
//                  scatter of its balls). It does not shrink with more points:
//                  it bends the scan smoothly, by nobody knows what wave. So
//                  every wave length from an eighth of the feature to twice it
//                  is tried, pushing the surface along its normal or carrying
//                  it along whole, and the worst is taken. A round face seen
//                  over a short arc gets a large ± from this, one seen all
//                  round a small one, with no rule written for either.
//   the scale      the check's uncertainty of scale, over the length itself.
//
// Without a check of the scanner on record the ± is the first alone, and says so.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (v) => {
  const l = Math.hypot(...v)
  return l > 0 ? scale(v, 1 / l) : [0, 0, 1]
}
/** Two directions square to n and to each other. */
export function across(n) {
  const u = unit(cross(Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], n))
  return [u, cross(n, u)]
}

/** The most points a fit is made from (every k-th beyond it), and the fewest. */
export const MOST = 6000
export const FEWEST_FIT = 12
/** The most cells the scanner's error is worked out over. */
const CELLS = 320
/** A round face's axis is taken to lean at most about this from the drawing's once the scan is fitted on it, where the scan cannot say. */
const LEAN = Math.PI / 180

/** m · x = b solved for the inverse of a small symmetric matrix, or null where it has none. */
export function invert(m) {
  const k = m.length
  const a = m.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))])
  const size = Math.max(...m.map((r, i) => Math.abs(r[i])), 1e-300)
  for (let c = 0; c < k; c++) {
    let p = c
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    if (!(Math.abs(a[p][c]) > 1e-13 * size)) return null
    ;[a[c], a[p]] = [a[p], a[c]]
    const piv = a[c][c]
    for (let j = 0; j < 2 * k; j++) a[c][j] /= piv
    for (let r = 0; r < k; r++) {
      if (r === c || !a[r][c]) continue
      const f = a[r][c]
      for (let j = 0; j < 2 * k; j++) a[r][j] -= f * a[c][j]
    }
  }
  return a.map((r) => r.slice(k))
}

/**
 * What the points' scatter is, as their neighbours have it: { sd, near (the part neighbours share), length (how far
 * apart they still share it) }. residuals of a fit of k unknowns at positions (n of each).
 */
export function scatterOf(residuals, positions, k = 0) {
  const n = residuals.length
  let ss = 0
  for (const r of residuals) ss += r * r
  const sd = Math.sqrt(ss / Math.max(1, n - k))
  if (n < 30 || !(sd > 0)) return { sd, near: 0, length: 0 }
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    lo[c] = Math.min(lo[c], positions[3 * i + c])
    hi[c] = Math.max(hi[c], positions[3 * i + c])
  }
  const extent = Math.hypot(...sub(hi, lo))
  // Pairs by how far apart they are, in steps that grow: from a spacing up to a third of the feature.
  const spacing = extent / Math.sqrt(n)
  const edges = []
  for (let h = 1.6 * spacing; h < extent / 3 && edges.length < 12; h *= 1.45) edges.push(h)
  if (edges.length < 2) return { sd, near: 0, length: 0 }
  const sum = new Float64Array(edges.length)
  const count = new Float64Array(edges.length)
  const far = new Float64Array(edges.length)
  // Some of the points against all, so that near pairs are found among many.
  const step = Math.max(1, Math.floor(n / 400))
  const reach = edges.at(-1) ** 2
  for (let i = 0; i < n; i += step) {
    const [x, y, z, r] = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], residuals[i]]
    for (let j = 0, o = 0; j < n; j++, o += 3) {
      const dx = positions[o] - x
      const dy = positions[o + 1] - y
      const dz = positions[o + 2] - z
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 >= reach || j === i) continue
      const d = Math.sqrt(d2)
      let b = 0
      while (d >= edges[b]) b++
      sum[b] += r * residuals[j]
      far[b] += d
      count[b]++
    }
  }
  // The shared part and its length: the bell that comes nearest to what the pairs say.
  let best = { err: Infinity, near: 0, length: 0 }
  for (let l = 0.5 * spacing; l <= extent / 2; l *= 1.25) {
    let xy = 0
    let xx = 0
    for (let b = 0; b < edges.length; b++) {
      if (!count[b]) continue
      const x = Math.exp(-((far[b] / count[b]) ** 2) / (2 * l * l))
      xy += Math.sqrt(count[b]) * x * (sum[b] / count[b])
      xx += Math.sqrt(count[b]) * x * x
    }
    const v = Math.max(0, Math.min(sd * sd, xx > 0 ? xy / xx : 0))
    let err = 0
    for (let b = 0; b < edges.length; b++) if (count[b]) err += Math.sqrt(count[b]) * (sum[b] / count[b] - v * Math.exp(-((far[b] / count[b]) ** 2) / (2 * l * l))) ** 2
    if (err < best.err) best = { err, near: Math.sqrt(v), length: l }
  }
  return { sd, near: best.near, length: best.near > 0 ? best.length : 0 }
}

/** Points gathered into cells of a size, each with the sum of its weights and its middle, facing its mean way: [{ w, p, n }]. */
function cellsOf(points, size) {
  const cells = new Map()
  for (const { w, p, n } of points) {
    // Points facing apart (the two walls of a thin plate) are never one cell.
    const key = `${Math.floor(p[0] / size)},${Math.floor(p[1] / size)},${Math.floor(p[2] / size)},${n.map((v) => Math.round(v)).join('')}`
    let c = cells.get(key)
    if (!c) cells.set(key, (c = { w: 0, k: 0, p: [0, 0, 0], n: [0, 0, 0] }))
    c.w += w
    c.k++
    for (let i = 0; i < 3; i++) {
      c.p[i] += p[i]
      c.n[i] += n[i]
    }
  }
  return [...cells.values()].map((c) => ({ w: c.w, p: scale(c.p, 1 / c.k), n: unit(c.n) }))
}

/** Cells of the points, few enough to take each with each. */
export function cellsWithin(points, extent, most = CELLS) {
  let size = extent / 40 || 1
  let cells = cellsOf(points, size)
  while (cells.length > most) cells = cellsOf(points, (size *= 1.3))
  return cells
}

export const extentOf = (points) => {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const { p } of points) for (let c = 0; c < 3; c++) {
    lo[c] = Math.min(lo[c], p[c])
    hi[c] = Math.max(hi[c], p[c])
  }
  return Math.max(1e-6, Math.hypot(...sub(hi, lo)))
}

/** The wave lengths a smooth error is tried at, as shares of what it lies over. */
export const WAVES = [1 / 8, 1 / 4, 1 / 2, 1, 2]

/** How far a smooth error of 1 mm (rms), at its worst, moves the weighted sum: over the wave lengths, along the normals or as a whole. */
export function worstSmooth(points) {
  if (!points.length) return 0
  const extent = extentOf(points)
  const cells = cellsWithin(points, extent)
  let worst = 0
  for (const share of WAVES) {
    const l2 = 2 * (share * extent) ** 2
    let along = 0
    let whole = 0
    for (let i = 0; i < cells.length; i++)
      for (let j = i; j < cells.length; j++) {
        const a = cells[i]
        const b = cells[j]
        const d2 = (a.p[0] - b.p[0]) ** 2 + (a.p[1] - b.p[1]) ** 2 + (a.p[2] - b.p[2]) ** 2
        const v = (i === j ? 1 : 2) * a.w * b.w * Math.exp(-d2 / l2)
        along += v
        whole += v * dot(a.n, b.n)
      }
    worst = Math.max(worst, along, whole)
  }
  return Math.sqrt(worst)
}

/** How many independent points a scatter was read from, for one used on other points than its own (spread: scatter.from). */
export const independentOf = (points, scatter) => scatterShare(points, scatter).independent

/** The weighted sum's variance from one feature's scatter, and how many independent points it amounts to. */
function scatterShare(points, s) {
  const white = Math.max(0, s.sd ** 2 - s.near ** 2)
  let variance = 0
  for (const { w } of points) variance += white * w * w
  let independent = points.length
  if (s.near > 0) {
    const extent = extentOf(points)
    const cells = cellsWithin(points, extent)
    const l2 = 2 * s.length ** 2
    let shared = 0
    let even = 0
    for (let i = 0; i < cells.length; i++)
      for (let j = i; j < cells.length; j++) {
        const a = cells[i]
        const b = cells[j]
        const v = (i === j ? 1 : 2) * Math.exp(-((a.p[0] - b.p[0]) ** 2 + (a.p[1] - b.p[1]) ** 2 + (a.p[2] - b.p[2]) ** 2) / l2)
        shared += v * a.w * b.w
        even += v
      }
    variance += s.near ** 2 * Math.max(0, shared)
    independent = Math.max(1, Math.min(points.length, s.sd ** 2 / (s.near ** 2 * (even / cells.length ** 2) + white / points.length)))
  }
  return { variance, independent }
}

/** Student's t at 95 in 100, both ways, for so many degrees of freedom. */
export function t95(dof) {
  const v = Math.max(1, dof)
  if (v < 2) return 12.71
  if (v < 3) return 4.303
  // Cornish–Fisher about 1.96, within 1 % from 3 on.
  const z = 1.95996
  return z + (z ** 3 + z) / (4 * v) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * v * v) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * v ** 3)
}

/**
 * The ± (95 in 100) of a figure that is a weighted sum of points' errors. parts: [{ points: [{ w, p, n }], scatter
 * (scatterOf), unknowns }], one a feature; lengthMm: the length the scale's uncertainty grows with; check: the scanner's
 * last (inspect.js scannerCheck), or null. { u, scatter, scanner, scale } in the figure's own unit (perMm: how much of
 * it a millimetre of length is, 1 for a length).
 */
export function spread(parts, { lengthMm = 0, check = null, perMm = 1 } = {}) {
  let variance = 0
  let dof = Infinity
  for (const f of parts) {
    const s = scatterShare(f.points, f.scatter)
    variance += s.variance
    dof = Math.min(dof, (f.scatter.from ?? s.independent) - f.unknowns)
  }
  const scatter = t95(dof) * Math.sqrt(variance)
  const rms = Number(check?.rmsMm) > 0 ? Number(check.rmsMm) : 0
  const scanner = rms ? 2 * rms * worstSmooth(parts.flatMap((f) => f.points)) : 0
  const scaleU = check && Number(check.uPct) > 0 ? (Number(check.uPct) / 100) * Math.abs(lengthMm) * perMm : 0
  return { u: Math.hypot(scatter, scanner, scaleU), scatter, scanner, scale: scaleU }
}

/** The rows of the fit at an element, and each point's distance from it along its outward normal. */
function rowsAt(el, P, idx) {
  const rows = []
  const ys = []
  const ns = []
  // On a cut (cuts.js) an element has no tilt out of the sheet: that unknown, the last way across, is not asked. The way
  // the surface faces there is the drawing's, by how it leans.
  if (el.cut && el.kind === 'plane') {
    const u = unit(cross(el.cut, el.n))
    const n = add(el.n, scale(el.cut, el.lean ?? 0))
    for (const i of idx) {
      const d = [P[3 * i] - el.at[0], P[3 * i + 1] - el.at[1], P[3 * i + 2] - el.at[2]]
      rows.push([1, dot(d, u)])
      ys.push(dot(d, el.n))
      ns.push(n)
    }
    return { rows, ys, ns, basis: [u, el.cut] }
  }
  if (el.kind === 'plane') {
    const [u, v] = across(el.n)
    for (const i of idx) {
      const d = [P[3 * i] - el.at[0], P[3 * i + 1] - el.at[1], P[3 * i + 2] - el.at[2]]
      rows.push([1, dot(d, u), dot(d, v)])
      ys.push(dot(d, el.n))
      ns.push(el.n)
    }
    return { rows, ys, ns, basis: [u, v] }
  }
  const s = el.side === 'bore' ? -1 : 1
  if (el.kind === 'sphere') {
    for (const i of idx) {
      const d = [P[3 * i] - el.at[0], P[3 * i + 1] - el.at[1], P[3 * i + 2] - el.at[2]]
      const n = scale(unit(d), s)
      rows.push([s, ...n])
      ys.push(s * (Math.hypot(...d) - el.radius))
      ns.push(n)
    }
    return { rows, ys, ns, basis: null }
  }
  const [u, v] = across(el.axis)
  if (el.kind === 'cone') {
    // Its radius is at its own place on the axis and grows by slope along it; the way it faces leans back by that.
    const cos = 1 / Math.hypot(1, el.slope)
    for (const i of idx) {
      const d = [P[3 * i] - el.at[0], P[3 * i + 1] - el.at[1], P[3 * i + 2] - el.at[2]]
      const [x, y, z] = [dot(d, u), dot(d, v), dot(d, el.axis)]
      const r = Math.hypot(x, y) || 1e-9
      const [c, q] = [x / r, y / r]
      const k = s * cos
      const lean = z + r * el.slope
      rows.push([k, k * c, k * q, k * c * lean, k * q * lean, k * z])
      ys.push(k * (r - el.radius - el.slope * z))
      ns.push(scale(add(add(scale(u, c), scale(v, q)), scale(el.axis, -el.slope)), k))
    }
    return { rows, ys, ns, basis: [u, v] }
  }
  for (const i of idx) {
    const d = [P[3 * i] - el.at[0], P[3 * i + 1] - el.at[1], P[3 * i + 2] - el.at[2]]
    const [x, y, z] = [dot(d, u), dot(d, v), dot(d, el.axis)]
    const r = Math.hypot(x, y) || 1e-9
    const [c, q] = [x / r, y / r]
    rows.push(el.cut ? [s, s * c, s * q] : [s, s * c, s * q, s * z * c, s * z * q])
    ys.push(s * (r - el.radius))
    ns.push(scale(add(add(scale(u, c), scale(v, q)), scale(el.axis, el.lean ?? 0)), s))
  }
  return { rows, ys, ns, basis: [u, v] }
}

/**
 * An element of the CAD part ({ kind: 'plane', n, at }, { kind: 'cylinder', axis, at, radius, side: 'bore' | 'boss' },
 * { kind: 'cone', the same, slope }: its radius at that place on its axis, growing by slope along it, or { kind: 'sphere',
 * at, radius, side }; a plane or a cylinder on a cut, a line or an arc, has cut, the way square to it) fitted to the scan's points on it (P: x, y, z each). Returns { element (as fitted), nominal, coef, inv, points (their
 * places and normals), rows, scatter, n } or null where they are too few or do not fix it. Points far off the rest are
 * left out, twice. from: where each point lay before it was brought onto a cut: how near two are says how much they err alike.
 */
const UNKNOWNS = { plane: 3, sphere: 4, cylinder: 5, cone: 6 }
const ON_CUT = { plane: 2, cylinder: 3 }
export function fitElement(nominal, P, { most = MOST, from = P } = {}) {
  const count = Math.floor(P.length / 3)
  const step = Math.max(1, Math.ceil(count / most))
  let idx = []
  for (let i = 0; i < count; i += step) idx.push(i)
  if (idx.length < FEWEST_FIT) return null
  const k = (nominal.cut ? ON_CUT : UNKNOWNS)[nominal.kind]
  const axial = !nominal.cut && (nominal.kind === 'cylinder' || nominal.kind === 'cone')
  let el = { ...nominal }
  // The fitted element less the drawing's, in the drawing's own basis: summed over the passes.
  let made = null
  for (let pass = 0; pass < 5; pass++) {
    const { rows, ys, ns, basis } = rowsAt(el, P, idx)
    const m = Array.from({ length: k }, () => new Array(k).fill(0))
    const b = new Array(k).fill(0)
    rows.forEach((r, i) => {
      for (let a = 0; a < k; a++) {
        b[a] += r[a] * ys[i]
        for (let c = 0; c < k; c++) m[a][c] += r[a] * r[c]
      }
    })
    // Where a round face is too short, or seen too little, to say how its axis leans, the drawing says it.
    const hold = axial ? ((made?.scatter.sd ?? 0.02) / LEAN) ** 2 : 0
    if (hold) for (const a of [3, 4]) m[a][a] += hold
    const inv = invert(m)
    if (!inv) return null
    const coef = inv.map((r) => r.reduce((s, v, i) => s + v * b[i], 0))
    if (!coef.every(Number.isFinite)) return null
    const residuals = rows.map((r, i) => ys[i] - r.reduce((s, v, a) => s + v * coef[a], 0))
    const [u, v] = basis ?? []
    el =
      nominal.kind === 'sphere'
        ? { ...el, radius: el.radius + coef[0], at: add(el.at, coef.slice(1)) }
        : nominal.kind === 'plane'
          ? { ...el, at: add(el.at, scale(el.n, coef[0])), n: unit(add(el.n, add(scale(u, -coef[1]), scale(v, -(coef[2] ?? 0))))) }
          : { ...el, radius: el.radius + coef[0], at: add(el.at, add(scale(u, coef[1]), scale(v, coef[2]))), axis: axial ? unit(add(el.axis, add(scale(u, coef[3]), scale(v, coef[4])))) : el.axis, ...(k === 6 ? { slope: el.slope + coef[5] } : {}) }
    if (nominal.kind !== 'plane' && !(el.radius > 0)) return null
    const places = new Float64Array(3 * idx.length)
    idx.forEach((i, j) => places.set([from[3 * i], from[3 * i + 1], from[3 * i + 2]], 3 * j))
    const last = pass === 4
    made = { element: el, nominal, rows, inv, ns, basis, places, n: idx.length, unknowns: k, scatter: last ? scatterOf(residuals, places, k) : { sd: Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, idx.length - k)) } }
    if (pass === 1 || pass === 2) {
      const sorted = residuals.map(Math.abs).sort((a, c) => a - c)
      const limit = Math.max(1e-6, 4 * 1.4826 * sorted[sorted.length >> 1])
      const kept = idx.filter((_, i) => Math.abs(residuals[i]) <= limit)
      if (kept.length >= FEWEST_FIT) idx = kept
    }
  }
  return made
}

/** The points of a fit weighted for a figure: g, how the figure moves with each of the fit's unknowns. */
export function weigh(fit, g) {
  const h = fit.inv.map((r) => r.reduce((s, v, i) => s + v * (g[i] ?? 0), 0))
  const points = fit.rows.map((r, i) => ({ w: r.reduce((s, v, a) => s + v * h[a], 0), p: [fit.places[3 * i], fit.places[3 * i + 1], fit.places[3 * i + 2]], n: fit.ns[i] }))
  return { points, scatter: fit.scatter, unknowns: fit.unknowns }
}

/** How a fitted plane's height over a place (along the drawing's own normal) moves with its unknowns. */
export const planeAt = (fit, p) => {
  const d = sub(p, fit.element.at)
  return [1, dot(d, fit.basis[0]), dot(d, fit.basis[1])]
}
/** Where a fitted plane stands over a place on the drawing's plane, along direction dir. */
export const planeHit = (el, p, dir) => dot(sub(el.at, p), el.n) / dot(dir, el.n)
/** How a fitted axis's place, along a direction square to it, at a height along it, moves with its unknowns. */
export const axisAt = (fit, dir, z) => {
  const [a, b] = [dot(dir, fit.basis[0]), dot(dir, fit.basis[1])]
  return [0, a, b, z * a, z * b]
}
export const along = (el, p) => dot(sub(p, el.at), el.axis)
/** How a place's height along a direction moves with the scan as a whole: by its three shifts, then its three turns (radians) about the origin. */
export const moveRow = (dir, p) => [...dir, ...cross(p, dir)]

/** Degrees between two directions, 0 to 90 (parallel either way is 0). */
export const angleBetween = (a, b) => (Math.acos(Math.min(1, Math.abs(dot(unit(a), unit(b))))) * 180) / Math.PI
const SAME_WAY_DEG = 0.05
/** A cone's whole angle, degrees, by its slope; and how far along its axis a flat face crosses it. */
const coneAngle = (slope) => (2 * Math.atan(slope) * 180) / Math.PI
export const meetsAt = (cone, flat) => dot(sub(flat.at, cone.at), flat.n) / dot(cone.axis, flat.n)

/**
 * What a size between the CAD part's faces is: { kind: 'diameter' | 'distance' | 'angle', nominal } of one round face
 * (a cone's: its whole angle), of two flat or round ones that are parallel, or of two flat ones at an angle; the diameter
 * of a cone where it meets a flat face square to it; an arc's radius on a cut, where it goes less than two thirds round;
 * or { why } where there is none to read. A slot's length over its two round ends (slots.js lengthOf) is a kind beside
 * these, 'length'.
 */
export function sizeOf(a, b = null) {
  if (!b && a.cut && a.sweep < (4 * Math.PI) / 3) return { kind: 'radius', nominal: a.radius }
  if (!b) return a.kind === 'plane' ? { why: 'one-flat' } : a.kind === 'cone' ? { kind: 'angle', nominal: coneAngle(a.slope) } : { kind: 'diameter', nominal: 2 * a.radius }
  if ([a, b].some((e) => e.kind === 'cone' || e.kind === 'sphere')) {
    const [cone, flat] = a.kind === 'cone' ? [a, b] : [b, a]
    return cone.kind === 'cone' && flat.kind === 'plane' && angleBetween(cone.axis, flat.n) <= SAME_WAY_DEG ? { kind: 'diameter', nominal: 2 * (cone.radius + cone.slope * meetsAt(cone, flat)) } : { why: 'kind' }
  }
  const da = a.kind === 'plane' ? a.n : a.axis
  const db = b.kind === 'plane' ? b.n : b.axis
  const deg = angleBetween(da, db)
  if (a.kind === 'plane' && b.kind === 'plane') {
    if (deg > SAME_WAY_DEG) {
      // The angle of the material between them, as a drawing has it: from their outward normals.
      const open = 180 - (Math.acos(Math.max(-1, Math.min(1, dot(a.n, b.n)))) * 180) / Math.PI
      return { kind: 'angle', nominal: open }
    }
    const l = Math.abs(dot(sub(b.at, a.at), a.n))
    return l > 1e-3 ? { kind: 'distance', nominal: l } : { why: 'same-place' }
  }
  if (a.kind === 'cylinder' && b.kind === 'cylinder') {
    if (deg > SAME_WAY_DEG) return { why: 'not-parallel' }
    const d = sub(b.at, a.at)
    const l = Math.hypot(...sub(d, scale(a.axis, dot(d, a.axis))))
    return l > 1e-3 ? { kind: 'distance', nominal: l } : { why: 'same-place' }
  }
  const [flat, round] = a.kind === 'plane' ? [a, b] : [b, a]
  if (Math.abs(deg - 90) > SAME_WAY_DEG) return { why: 'not-parallel' }
  const l = Math.abs(dot(sub(round.at, flat.at), flat.n))
  return l > 1e-3 ? { kind: 'distance', nominal: l } : { why: 'same-place' }
}

/**
 * A size read off the fits of its faces (one, or two): { value, u (±, 95 in 100), scatter, scanner, scale }, in mm, or
 * degrees for an angle. The distance of two faces is taken between their middles, along the first one's own direction as
 * drawn. check: the scanner's last, or null. laid: the datums the scan is set by (datums.js laidBy), whose own ± is
 * added, or null.
 */
export function readSize(size, fa, fb = null, { check = null, laid = null } = {}) {
  const { value, on, move, angle = false } = sizeMoves(size, fa, fb)
  if (laid) return { value, ...laid.spread({ on, move, check, lengths: !angle }) }
  return { value, ...spread(on.map(([f, g]) => weigh(f, g)), angle ? { check: check && { ...check, uPct: 0 } } : { lengthMm: value, check }) }
}

/** A size with how it moves: on, with each fit's unknowns ([[fit, g]]); move, with the scan as a whole (moveRow). */
function sizeMoves(size, fa, fb) {
  const cone = [fa, fb].find((f) => f?.nominal.kind === 'cone')
  if (cone) {
    const E = cone.element
    if (!fb) return { value: coneAngle(E.slope), on: [[fa, [0, 0, 0, 0, 0, 360 / Math.PI / (1 + E.slope ** 2)]]], move: null, angle: true }
    const flat = fa === cone ? fb : fa
    const z = meetsAt(E, flat.element)
    const place = add(E.at, scale(E.axis, z))
    return { value: 2 * (E.radius + E.slope * z), on: [[cone, [2, 0, 0, 0, 0, 2 * z]], [flat, planeAt(flat, place).map((v) => (v * 2 * E.slope) / dot(E.axis, flat.element.n))]], move: null }
  }
  if (size.kind === 'radius') return { value: fa.element.radius, on: [[fa, [1, 0, 0, 0, 0]]], move: null }
  if (size.kind === 'diameter') return { value: 2 * fa.element.radius, on: [[fa, [2, 0, 0, 0, 0]]], move: null }
  const [A, B] = [fa.nominal, fb.nominal]
  if (size.kind === 'angle') {
    const value = 180 - (Math.acos(Math.max(-1, Math.min(1, dot(fa.element.n, fb.element.n)))) * 180) / Math.PI
    // The angle turns with each plane's tilt in the plane both normals lie in.
    const hinge = unit(cross(A.n, B.n))
    const turn = (f, other) => {
      const way = cross(hinge, f.nominal.n)
      const s = Math.sign(dot(way, other)) || 1
      const deg = (s * 180) / Math.PI
      return [0, -dot(way, f.basis[0]) * deg, -dot(way, f.basis[1]) * deg]
    }
    return { value, on: [[fa, turn(fa, B.n)], [fb, turn(fb, A.n)]], move: null, angle: true }
  }
  // Along the flat one's normal where there is one, else straight from the one axis to the other.
  const flat = A.kind === 'plane' ? A : B.kind === 'plane' ? B : null
  let dir = flat ? flat.n : null
  if (!dir) {
    const d = sub(B.at, A.at)
    dir = unit(sub(d, scale(A.axis, dot(d, A.axis))))
  }
  if (dot(sub(B.at, A.at), dir) < 0) dir = scale(dir, -1)
  /** One end: how far along dir the fit stands from its drawn middle, and how that moves. */
  const end = (f) => {
    const { nominal: N, element: E } = f
    if (N.kind === 'plane') {
      const s = Math.sign(dot(N.n, dir)) || 1
      return { off: planeHit(E, N.at, dir), g: planeAt(f, N.at).map((v) => s * v), move: moveRow(scale(N.n, s), N.at) }
    }
    const z = along(E, N.at)
    return { off: dot(sub(add(E.at, scale(E.axis, z)), N.at), dir), g: axisAt(f, dir, z), move: moveRow(dir, N.at) }
  }
  const [ea, eb] = [end(fa), end(fb)]
  const value = dot(sub(B.at, A.at), dir) + eb.off - ea.off
  // Over two round ends: from the far side of the one to the far side of the other.
  if (size.kind === 'length') return { value: value + fa.element.radius + fb.element.radius, on: [[fb, [1, ...eb.g.slice(1)]], [fa, [1, ...ea.g.slice(1).map((v) => -v)]]], move: eb.move.map((v, i) => v - ea.move[i]) }
  return { value, on: [[fb, eb.g], [fa, ea.g.map((v) => -v)]], move: eb.move.map((v, i) => v - ea.move[i]) }
}

/**
 * A value against its limits, its own ± counted: 'in' where all of value ± u lies within them, 'out' where none of it
 * does, 'untold' between; 'none' where there is no value. A limit left out (null) is none.
 */
export function limitVerdict(value, lower, upper, u = 0) {
  if (value == null || !Number.isFinite(value)) return 'none'
  const lo = lower ?? -Infinity
  const hi = upper ?? Infinity
  // To the ten-thousandth shown: a value on its limit is within it.
  const e = 5e-5
  if (value - u >= lo - e && value + u <= hi + e) return 'in'
  if (value + u < lo - e || value - u > hi + e) return 'out'
  return 'untold'
}
