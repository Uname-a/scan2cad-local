// SPDX-License-Identifier: AGPL-3.0-only
// Marker dots on a cloud (CLEANUP.md K13): the tracking stickers a scan
// picks up, found three ways and taken out, the place filled.
// - By shape: a flat disc standing a few hundredths to tenths of a
//   millimetre proud, the rule the mesh's finder uses (markers.js
//   searchMarkerDots), on the cloud's points.
// - By colour: a white disc of a sticker's size, in its dark ring.
// - As a hole: the round hole a scanner program's marker removal leaves (Revo
//   Scan's "Remove Marker"), of a sticker's size, flat round its rim, with no
//   wall going down from it (a drilled hole has one, and is left alone).
// Each found is cut out (a dot) and the place filled with points on the
// surface continued across it — a quadric fitted to the ring just outside —
// in the colour of that ring, so meshing sees neither a bump nor a hole. The
// person can reject any found, or add one the search missed, by its place.

import { searchMarkerDots } from '../markers.js'
import { gridFor, localFits, spacingOf } from './grid.js'
import { eachKnn } from './card.js'
import { baseMask, components, findBase } from './clusters.js'
import { quadricOf } from './filters.js'
import { insertEvenly, pick } from './store.js'

/** The inner diameters looked for by default (mm): Revopoint's 6 and the 3 for small parts. */
export const DOT_SIZES = [6, 3]
/** Its outer ring, for a sticker of this inner diameter: 3 → 6, 6 → 10, else 4 mm more. */
export const outerOf = (d) => (d === 3 ? 6 : d === 6 ? 10 : d + 4)
/** The points searched at most: an even sample of the cloud (its first points, shuffled as it was read). */
const SEARCH_MAX = 2_000_000

const luma = (C, i) => 0.299 * C[3 * i] + 0.587 * C[3 * i + 1] + 0.114 * C[3 * i + 2]

/** The first `max` points as a cloud of their own (views, not copies). */
function prefix(cloud, max) {
  if (cloud.count <= max) return cloud
  const out = { count: max }
  for (const [k, per] of [['positions', 3], ['normals', 3], ['colors', 3], ['intensity', 1], ['scan', 1]]) if (cloud[k]) out[k] = cloud[k].subarray(0, max * per)
  return out
}

/** Two unit vectors square to n and to each other. */
function frameOf(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const u = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]
  const l = Math.hypot(...u)
  const uu = u.map((x) => x / l)
  return [uu, [n[1] * uu[2] - n[2] * uu[1], n[2] * uu[0] - n[0] * uu[2], n[0] * uu[1] - n[1] * uu[0]]]
}

/** Points round c by their place in its frame: [{ i, r (across), h (along n) }] within reach. */
function around(cloud, grid, c, n, reach) {
  const [u, v] = frameOf(n)
  const P = cloud.positions
  const out = []
  grid.near(c[0], c[1], c[2], reach, (i) => {
    const d = [P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]]
    const x = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]
    const y = d[0] * v[0] + d[1] * v[1] + d[2] * v[2]
    out.push({ i, x, y, r: Math.hypot(x, y), h: d[0] * n[0] + d[1] * n[1] + d[2] * n[2] })
  })
  return out
}

/** Of the points round a place (around), the ring just outside a cut of radius R, on the surface (near it along the normal): what its place is filled from. */
const ringOf = (near, R) => near.filter((p) => p.r > R + 0.2 && p.r < R + 2.5 && Math.abs(p.h) < 0.8)

/** The size of the list nearest d, if within a third of it; else null. */
const sizeFor = (d, sizes) => {
  const s = sizes.reduce((best, x) => (Math.abs(x - d) < Math.abs(best - d) ? x : best), sizes[0])
  return Math.abs(s - d) <= s / 3 ? s : null
}

/**
 * Intensity as grey colours: stretched from its 1st to its 99th percentile to 0–255, so a scanner's own range (0–1,
 * 0–255, 0–65535, or any other) reads the same.
 */
export function greyOf(intensity, n) {
  const step = Math.max(1, Math.floor(n / 50000))
  const s = []
  for (let i = 0; i < n; i += step) if (Number.isFinite(intensity[i])) s.push(intensity[i])
  s.sort((a, b) => a - b)
  const lo = s[Math.floor(s.length * 0.01)] ?? 0
  const hi = s[Math.floor(s.length * 0.99)] ?? 1
  const span = hi > lo ? hi - lo : 1
  const out = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.min(1, Math.max(0, (intensity[i] - lo) / span)) * 255)
    out[3 * i] = out[3 * i + 1] = out[3 * i + 2] = v
  }
  return out
}

/** White discs of a sticker's size: [{ centre, normal, d, how: 'colour', ring (share of its ring dark), score }]. */
function byColour(cloud, grid, normals, sizes, spacing) {
  const C = cloud.colors
  const n = cloud.count
  const P = cloud.positions
  const bright = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r = C[3 * i]
    const g = C[3 * i + 1]
    const b = C[3 * i + 2]
    if (luma(C, i) >= 185 && Math.max(r, g, b) - Math.min(r, g, b) <= 45) bright[i] = 1
  }
  const { labels, sizes: counts } = components(cloud, 2.5 * spacing, bright)
  const members = counts.map(() => [])
  for (let i = 0; i < n; i++) if (labels[i] >= 0) members[labels[i]].push(i)
  const out = []
  for (const list of members) {
    if (list.length < 6) continue
    const c = [0, 0, 0]
    const nm = [0, 0, 0]
    const ref = list[0]
    for (const i of list) {
      const sgn = normals[3 * i] * normals[3 * ref] + normals[3 * i + 1] * normals[3 * ref + 1] + normals[3 * i + 2] * normals[3 * ref + 2] < 0 ? -1 : 1
      for (let a = 0; a < 3; a++) {
        c[a] += P[3 * i + a] / list.length
        nm[a] += sgn * normals[3 * i + a]
      }
    }
    const l = Math.hypot(...nm) || 1
    const normal = nm.map((x) => x / l)
    // A uniform disc's points lie on average two thirds of its radius out: its diameter is three times that mean.
    const near = around(cloud, grid, c, normal, Math.max(...sizes.map(outerOf)) / 2 + 2)
    const inDisc = near.filter((q) => bright[q.i] && Math.abs(q.h) < 0.5)
    if (inDisc.length < 6) continue
    const mean = inDisc.reduce((s, q) => s + q.r, 0) / inDisc.length
    const d = sizeFor(3 * mean, sizes)
    if (!d) continue
    // Not a white patch of the part: flat, and round (its farthest point not far past the radius).
    const far = Math.max(...inDisc.map((q) => q.r))
    if (far > d / 2 + 2 * spacing + 0.4) continue
    const spreadH = Math.sqrt(inDisc.reduce((s, q) => s + q.h * q.h, 0) / inDisc.length)
    if (spreadH > 0.15) continue
    const ring = near.filter((q) => q.r > d / 2 + 0.3 && q.r < outerOf(d) / 2 && Math.abs(q.h) < 0.6)
    const dark = ring.length ? ring.filter((q) => luma(C, q.i) < 90).length / ring.length : 0
    out.push({ centre: c, normal, d, cut: dark >= 0.3 ? outerOf(d) : d, how: 'colour', ring: +dark.toFixed(2), score: inDisc.length * (0.5 + dark) })
  }
  return out
}

/**
 * Round holes of a sticker's size (and up to 3 mm wider, a removal's margin): rim points (their neighbours all to one
 * side) joined into loops, each a circle in its plane, all the way round, nothing in it, and no wall going down.
 */
function byHoles(cloud, grid, normals, sizes, spacing, why = null) {
  const no = (reason) => {
    if (why) why.push(reason)
  }
  const n = cloud.count
  const P = cloud.positions
  const rim = new Uint8Array(n)
  eachKnn(grid, 16, 3, (i, m, idx, d2) => {
    if (m < 8) return
    const nx = normals[3 * i]
    const ny = normals[3 * i + 1]
    const nz = normals[3 * i + 2]
    let sx = 0
    let sy = 0
    let sz = 0
    let r = 0
    for (let a = 0; a < m; a++) {
      const j = idx[a]
      sx += P[3 * j] - P[3 * i]
      sy += P[3 * j + 1] - P[3 * i + 1]
      sz += P[3 * j + 2] - P[3 * i + 2]
      r += Math.sqrt(d2[a])
    }
    // The neighbours' middle, in the surface (the normal's part taken off), as far out as their mean distance's half.
    const along = sx * nx + sy * ny + sz * nz
    const ox = sx - along * nx
    const oy = sy - along * ny
    const oz = sz - along * nz
    if (Math.hypot(ox, oy, oz) / m > 0.45 * (r / m)) rim[i] = 1
  })
  // Joined over a wider gap than the surface's: not every point along a rim reads as one.
  const { labels, sizes: counts } = components(cloud, 4 * spacing, rim)
  const members = counts.map(() => [])
  for (let i = 0; i < n; i++) if (labels[i] >= 0) members[labels[i]].push(i)
  const most = Math.max(...sizes) + 3
  const out = []
  for (const list of members) {
    if (list.length < 10) {
      no('short')
      continue
    }
    // The loop's plane, then a circle fitted in it (Kåsa: least squares on x² + y² + D x + E y + F = 0).
    const q = quadricOf(P, list)
    if (!q) continue
    const { c, u, v, n: nrm } = q.frame
    const pts = list.map((i) => {
      const d = [P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]]
      return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]]
    })
    const S = Array.from({ length: 3 }, () => new Float64Array(4))
    for (const [x, y] of pts) {
      const row = [x, y, 1]
      const rhs = -(x * x + y * y)
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) S[a][b] += row[a] * row[b]
        S[a][3] += row[a] * rhs
      }
    }
    for (let col = 0; col < 3; col++) {
      let piv = col
      for (let r = col + 1; r < 3; r++) if (Math.abs(S[r][col]) > Math.abs(S[piv][col])) piv = r
      ;[S[col], S[piv]] = [S[piv], S[col]]
      if (Math.abs(S[col][col]) < 1e-12) break
      for (let r = 0; r < 3; r++) {
        if (r === col) continue
        const f = S[r][col] / S[col][col]
        for (let s = col; s < 4; s++) S[r][s] -= f * S[col][s]
      }
    }
    const [D, E, F] = S.map((r, i) => r[3] / r[i])
    const cx = -D / 2
    const cy = -E / 2
    const R = Math.sqrt(cx * cx + cy * cy - F)
    if (!Number.isFinite(R) || 2 * R > most || 2 * R < Math.min(...sizes) - 0.5) {
      no(`size ${(2 * R).toFixed(2)} of ${list.length}`)
      continue
    }
    // Round: the rim close to the circle, and three quarters of the way round it at least (not every rim point reads).
    const res = Math.sqrt(pts.reduce((s, [x, y]) => s + (Math.hypot(x - cx, y - cy) - R) ** 2, 0) / pts.length)
    if (res > 0.12 * R + 0.05) {
      no(`not round ${res.toFixed(3)} R ${R.toFixed(2)}`)
      continue
    }
    const sectors = new Set(pts.map(([x, y]) => Math.floor(((Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI)) * 12) % 12))
    if (sectors.size < 9) {
      no(`sectors ${sectors.size}`)
      continue
    }
    const d = sizes.find((s) => 2 * R >= s - 0.5 && 2 * R <= s + 3)
    if (!d) continue
    const centre = [0, 1, 2].map((a) => c[a] + cx * u[a] + cy * v[a])
    // Nothing in it, on the surface or down a wall: a drilled hole has its bore.
    const near = around(cloud, grid, centre, nrm, R + 1)
    if (near.some((p) => p.r < 0.7 * R && Math.abs(p.h) < 0.5)) {
      no('not empty')
      continue
    }
    if (near.filter((p) => p.r < 1.1 * R && Math.abs(p.h) > 0.3).length >= 5) {
      no('a wall')
      continue
    }
    out.push({ centre, normal: nrm, d, how: 'hole', hole: +(2 * R).toFixed(2), score: list.length })
  }
  return out
}

/**
 * The marker dots on a cloud: [{ centre, normal, d (the sticker's inner diameter), how ('shape' | 'colour' | 'hole',
 * or both joined: 'shape+colour'), doubtful, score }], the strongest first, none within a dot of another.
 * sizes: the inner diameters to look for; find: which ways.
 */
export function findDots(cloud, { sizes = DOT_SIZES, find = ['shape', 'colour', 'holes'], why = null, ctx = null } = {}) {
  const sub = prefix(cloud, SEARCH_MAX)
  // What the caller has worked out already for these same points (analyse.js shares it between its readings).
  const own = ctx && ctx.count === sub.count
  const spacing = own ? ctx.spacing : spacingOf(sub.positions, sub.count)
  const grid = own ? ctx.grid : gridFor(sub, spacing)
  const fits = own ? ctx.fits : localFits(sub, grid, 12)
  const normals = sub.normals ?? fits.normals
  const found = []
  // By colour first: a sticker is printed white in a black ring, and where the scan has its colour that finds them
  // all at little cost. The shape search then looks only round what colour found, to confirm it; with no colour, or
  // too few found by it (a grey scan, colour washed out), it looks everywhere.
  // With no colour but an intensity (a scanner that writes how bright each point came back, CLEANUP.md K13), the
  // intensity is the brightness: a sticker's white disc returns the most light, its black ring the least.
  const grey = !sub.colors && sub.intensity ? greyOf(sub.intensity, sub.count) : null
  const byCol = find.includes('colour') && (sub.colors || grey) ? byColour(grey ? { ...sub, colors: grey } : sub, grid, normals, sizes, spacing).map((d) => (grey ? { ...d, how: 'intensity' } : d)) : []
  found.push(...byCol)
  if (find.includes('shape')) {
    // A sticker is one piece, its dark ring printed on it: what stands proud is its outer size. Both sizes looked for,
    // a raised disc of a sticker's outer size named by its inner.
    const raised = [...new Set([...sizes, ...sizes.map(outerOf)])].filter((x) => x <= 12)
    // Searched on an even thinning of about 8 points a square millimetre: a 3 mm sticker's ring still holds the points
    // its fit needs, and the search (a ring fitted every millimetre) costs as the points round each place. The first
    // points, shuffled as read, are that thinning.
    // A scattered cloud's density is about 0.25 / (its median nearest distance)²; 8 a mm² of it is n × 32 × spacing².
    const m = Math.min(sub.count, Math.max(20000, Math.round(sub.count * 32 * spacing * spacing)))
    let thin = prefix(sub, m)
    let thinNormals = normals.subarray(0, m * 3)
    if (byCol.length >= 3) {
      // Only the points round the dots colour found: each one's ring, and a margin.
      const reach = Math.max(...raised) / 2 + 3
      const keep = new Uint8Array(m)
      const g = gridFor(thin, spacing)
      for (const d of byCol) g.near(d.centre[0], d.centre[1], d.centre[2], reach, (i) => (keep[i] = 1))
      const list = []
      for (let i = 0; i < m; i++) if (keep[i]) list.push(i)
      const P = new Float32Array(list.length * 3)
      const N = new Float32Array(list.length * 3)
      list.forEach((i, j) => {
        P.set(thin.positions.subarray(3 * i, 3 * i + 3), 3 * j)
        N.set(thinNormals.subarray(3 * i, 3 * i + 3), 3 * j)
      })
      thin = { positions: P, count: list.length }
      thinNormals = N
    }
    for (const dot of searchMarkerDots(thin.positions, thinNormals, thin.count, { diameters: raised }).dots) {
      const inner = sizes.find((x) => outerOf(x) === dot.diameter && !sizes.includes(dot.diameter)) ?? dot.diameter
      found.push({ centre: dot.center, normal: dot.normal, d: inner, cut: dot.diameter, how: 'shape', height: dot.height, score: dot.score })
    }
  }
  if (find.includes('holes')) found.push(...byHoles(sub, grid, normals, sizes, spacing, why))
  // One a place: found two ways, joined (and surer); otherwise the strongest.
  found.sort((a, b) => b.score - a.score)
  const kept = []
  for (const f of found) {
    const same = kept.find((k) => Math.hypot(k.centre[0] - f.centre[0], k.centre[1] - f.centre[1], k.centre[2] - f.centre[2]) < 0.6 * Math.max(k.d, f.d))
    if (same) {
      if (!same.how.includes(f.how)) same.how = `${same.how}+${f.how}`
      continue
    }
    kept.push({ ...f })
  }
  // Doubtful: by colour alone with no dark ring, a lone sticker of its size.
  for (const k of kept) {
    const alone = kept.filter((x) => x.d === k.d).length < 2
    k.doubtful = ((k.how === 'colour' || k.how === 'intensity') && k.ring < 0.3) || alone
    k.centre = k.centre.map((x) => +x.toFixed(3))
    k.normal = k.normal.map((x) => +x.toFixed(4))
  }
  return { dots: kept, spacing }
}

/**
 * The marker dots off the base: where the cloud has a base (the table it stood on), searched only on what is not
 * the base. The dots on a table go with it, and the table can be most of a raw scan's area, which the search costs as.
 */
export function findDotsOffBase(cloud, opts = {}) {
  const base = findBase(cloud)
  if (!base) return findDots(cloud, opts)
  const off = baseMask(cloud, base)
  let m = 0
  for (let i = 0; i < off.length; i++) m += off[i] ^= 1
  if (m < 100) return findDots(cloud, opts)
  return findDots(pick(cloud, { mask: off }), opts)
}

/** Across, mm, the flat disc of points Revo Scan lays where it cut a marker out: the same layout each time (K52). */
export const REVO_FILL = 11

/** Of twelve directions round a listed marker's empty place, how many must hold surface for it to be a hole in the part. */
const ROUND_IT = 10
/**
 * The surface round such a hole lies this far (mm, root mean square) off the one curve laid through it at most, or its
 * filling is doubtful: of 179 holes cut into Revo's scans where they had surface, 3 of the 152 under it were filled
 * over 0.1 mm off, 17 of the 27 over it.
 */
const RING_OFF = 0.1

/**
 * The markers a scan's marker file lists (markerfile.js markersPlaced) as dots, where the cloud has a surface there.
 * On Revo's scans nothing of a marker is left to find (K52): each is a flat disc 11 mm across, flat where the part is
 * curved, or, saved without them, a hole as wide. Taken across the disc and a little past, as deep as the disc lies off
 * the surface round it, and filled again from that surface. A hole (open: true) only with the surface going round it:
 * at the edge of a scan, or where the mat was cut away, a listed marker's place is no hole in the part.
 */
export function dotsFromFiles(cloud, markers, spacing = null) {
  if (!markers?.length || !cloud.count) return []
  const sp = spacing ?? spacingOf(cloud.positions, cloud.count)
  const grid = gridFor(cloud, sp)
  const P = cloud.positions
  const out = []
  for (const m of markers) {
    let k = 0
    grid.near(m.centre[0], m.centre[1], m.centre[2], REVO_FILL / 2, () => k++)
    const hole = k < 12
    let normal = m.normal
    if (!normal) {
      const list = []
      grid.near(m.centre[0], m.centre[1], m.centre[2], REVO_FILL / 2 + (hole ? 3 : 2), (i) => list.push(i))
      normal = quadricOf(P, list)?.frame.n ?? null
    }
    if (!normal) continue
    let doubtful = false
    if (hole) {
      const R = REVO_FILL / 2 + 0.5
      const ring = ringOf(around(cloud, grid, m.centre, normal, R + 3), R)
      const seen = new Set(ring.map((p) => Math.floor(((Math.atan2(p.y, p.x) + Math.PI) / (2 * Math.PI)) * 12) % 12))
      const surface = seen.size >= ROUND_IT ? quadricOf(P, ring.map((p) => p.i)) : null
      if (!surface) continue
      doubtful = Math.sqrt(ring.reduce((s, p) => s + surface.at(P[3 * p.i], P[3 * p.i + 1], P[3 * p.i + 2]) ** 2, 0) / ring.length) > RING_OFF
    }
    out.push({ centre: m.centre.map((x) => +x.toFixed(3)), normal: normal.map((x) => +x.toFixed(4)), d: 6, cut: REVO_FILL, depth: 1.5, how: 'file', ...(hole ? { open: true } : {}), doubtful, score: 0 })
  }
  return out
}

/**
 * The dots taken out and their places filled: for each, the points within its radius plus offset (and near its
 * surface) deleted, and points laid on the surface continued from the ring just outside, at the cloud's spacing, in
 * the ring's colour. A hole is only filled. Returns { cloud, removed, filled, done: [{ centre, d, filled }] }.
 */
export function takeDots(cloud, dots, { offset = 0.5, fill = true, spacing = null } = {}) {
  if (!dots.length) return { cloud, removed: 0, filled: 0, done: [] }
  const sp = spacing ?? spacingOf(cloud.positions, cloud.count)
  const grid = gridFor(cloud, sp)
  const P = cloud.positions
  const C = cloud.colors
  const gone = new Uint8Array(cloud.count)
  const extra = { positions: [], colors: C ? [] : null, normals: cloud.normals ? [] : null, intensity: cloud.intensity ? [] : null, scan: cloud.scan ? [] : null }
  const done = []
  let removed = 0
  for (const dot of dots) {
    // A hole is filled to its rim; a dot cut out to its outer edge (what stands proud) and the offset past it.
    const R = dot.how === 'hole' ? dot.hole / 2 : (dot.cut ?? dot.d) / 2 + offset
    const near = around(cloud, grid, dot.centre, dot.normal, R + 3)
    const ringPts = ringOf(near, R)
    const surface = ringPts.length >= 12 ? quadricOf(P, ringPts.map((p) => p.i)) : null
    if (!surface) continue
    // The cut: within the radius and within half a millimetre of the surface (a sticker, not the part beneath an edge);
    // Revo's disc, as deep as it lies off a curved part round it.
    const depth = dot.depth ?? 0.5
    for (const p of near) {
      if (p.r > R || gone[p.i]) continue
      if (Math.abs(surface.at(P[3 * p.i], P[3 * p.i + 1], P[3 * p.i + 2])) > depth) continue
      gone[p.i] = 1
      removed++
    }
    if (!fill) {
      done.push({ centre: dot.centre, d: dot.d, filled: 0 })
      continue
    }
    // The ring's colour (its median, channel by channel), intensity and scan.
    const med = (vals) => vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] ?? 0
    const colour = C ? [0, 1, 2].map((a) => med(ringPts.map((p) => C[3 * p.i + a]))) : null
    const ins = cloud.intensity ? med(ringPts.map((p) => cloud.intensity[p.i])) : 0
    const scan = cloud.scan ? cloud.scan[ringPts[0].i] : 0
    // Points on a hexagonal grid as dense as the ring round it (its points over its area; a raw cloud's nearest
    // neighbour is nearer than its points' mean spacing), in the surface's own frame, over the disc.
    const ringArea = Math.PI * ((R + 2.5) ** 2 - (R + 0.2) ** 2)
    const step = Math.sqrt((2 / Math.sqrt(3)) * (ringArea / ringPts.length))
    const [cx, cy] = surface.local(...dot.centre)
    const rowH = step * 0.866
    let filled = 0
    for (let row = -Math.ceil(R / rowH); row <= Math.ceil(R / rowH); row++) {
      const y = row * rowH
      for (let x = -R + (row & 1 ? step / 2 : 0); x <= R; x += step) {
        if (x * x + y * y > R * R) continue
        const p = surface.point(cx + x, cy + y)
        extra.positions.push(...p)
        if (extra.colors) extra.colors.push(...colour)
        if (extra.normals) extra.normals.push(...surface.frame.n)
        if (extra.intensity) extra.intensity.push(ins)
        if (extra.scan) extra.scan.push(scan)
        filled++
      }
    }
    done.push({ centre: dot.centre, d: dot.d, filled })
  }
  let out = cloud
  if (removed) {
    const keep = new Uint8Array(cloud.count)
    for (let i = 0; i < cloud.count; i++) keep[i] = gone[i] ^ 1
    const kept = { count: 0 }
    let m = 0
    for (let i = 0; i < cloud.count; i++) m += keep[i]
    kept.count = m
    for (const [name, per] of [['positions', 3], ['normals', 3], ['colors', 3], ['intensity', 1], ['scan', 1]]) {
      if (!cloud[name]) continue
      const a = new cloud[name].constructor(m * per)
      for (let i = 0, j = 0; i < cloud.count; i++) if (keep[i]) {
        for (let k = 0; k < per; k++) a[j * per + k] = cloud[name][i * per + k]
        j++
      }
      kept[name] = a
    }
    out = kept
  }
  const filled = extra.positions.length / 3
  if (filled) {
    out = insertEvenly(out, {
      count: filled,
      positions: Float32Array.from(extra.positions),
      colors: extra.colors ? Uint8Array.from(extra.colors) : null,
      normals: extra.normals ? Float32Array.from(extra.normals) : null,
      intensity: extra.intensity ? Float32Array.from(extra.intensity) : null,
      scan: extra.scan ? Uint8Array.from(extra.scan) : null,
    })
  }
  return { cloud: out, removed, filled, done }
}

/**
 * A dot the person points at, the search having missed it: at centre, of inner diameter d, its normal the surface's
 * round it. Cut out to its outer edge, as a sticker stands proud to there. Null where no surface is there.
 */
export function dotAt(cloud, centre, d, spacing = null) {
  const sp = spacing ?? spacingOf(cloud.positions, cloud.count)
  const grid = gridFor(cloud, sp)
  const list = []
  grid.near(centre[0], centre[1], centre[2], outerOf(d) / 2 + 2, (i) => list.push(i))
  if (list.length < 12) return null
  const q = quadricOf(cloud.positions, list)
  if (!q) return null
  return { centre: centre.map((x) => +x.toFixed(3)), normal: q.frame.n.map((x) => +x.toFixed(4)), d, cut: outerOf(d), how: 'added', doubtful: false, score: 0 }
}
