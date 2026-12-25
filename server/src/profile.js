// SPDX-License-Identifier: AGPL-3.0-only
// The built-in route's two readings of the scan (pipeline.js profileRoute):
// which of a section's closed regions are the part — the outlines, not the
// holes inside them — and how far the part runs along an axis, from the end
// faces the scanner saw rather than the extremes of its noise.

/**
 * The regions of a sketch fitted to every chain of a section (the engine's
 * reverse.feature.list: { key, area, inside, holes, min, max }) that are
 * solid: a region inside another's hole is a hole, one inside that a boss
 * in the hole again, and so on — told by nesting, an even depth solid.
 * Specks under minShare of the largest region, or under minArea mm², are left out. Returns keys.
 */
export function solidRegions(regions, { minShare = 0.01, minArea = 0 } = {}) {
  const rs = (regions ?? []).filter((r) => r && r.key != null && Array.isArray(r.min) && Array.isArray(r.max))
  if (!rs.length) return []
  const largest = Math.max(...rs.map((r) => Number(r.area) || 0))
  const within = (b, a) => b !== a && a.holes > 0 && a.min[0] <= b.min[0] + 1e-6 && a.min[1] <= b.min[1] + 1e-6 && a.max[0] >= b.max[0] - 1e-6 && a.max[1] >= b.max[1] - 1e-6 && (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]) > (b.max[0] - b.min[0]) * (b.max[1] - b.min[1])
  return rs
    .filter((r) => rs.filter((a) => within(r, a)).length % 2 === 0)
    .filter((r) => (Number(r.area) || 0) >= Math.max(minShare * largest, minArea))
    .map((r) => r.key)
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}

/**
 * Where the walls of an end the scanner did not see stop, where that is not the scan's own extreme: a second pass that
 * is not on the first, or a tongue of the scan, runs past the rim on one side, and the bounds are its. The walls'
 * lowest points are read all the way round the part, a sector each, and the rim is their middle where most of them
 * agree: most sectors, within agree mm. null where they do not, where the walls are not seen all round, or where it is
 * the bounds but for noise and the points' spacing (least) or further off than a stray edge is (most): a part on feet is no rim.
 * axis, sign: the end, -1 low; at: the bounds there.
 */
export function rimLevel(cloud, bounds, axis, sign, { band = 1, upright = 0.3, sectors = 36, minSectors = 24, minPoints = 3, share = 0.6, agree = 0.1, least = 0.25, most = 0.6 } = {}) {
  if (!cloud?.count) return null
  const [u, v] = [0, 1, 2].filter((k) => k !== axis)
  const [cu, cv] = [u, v].map((k) => (bounds.min[k] + bounds.max[k]) / 2)
  const at = sign < 0 ? bounds.min[axis] : bounds.max[axis]
  const depths = Array.from({ length: sectors }, () => [])
  const P = cloud.positions
  const N = cloud.normals
  for (let i = 0; i < cloud.count; i++) {
    const depth = sign < 0 ? P[3 * i + axis] - at : at - P[3 * i + axis]
    if (depth > band || Math.abs(N[3 * i + axis]) > upright) continue
    const turn = (Math.atan2(P[3 * i + v] - cv, P[3 * i + u] - cu) + Math.PI) / (2 * Math.PI)
    depths[Math.min(sectors - 1, Math.floor(turn * sectors))].push(depth)
  }
  // The lowest of a sector: an odd point past the rim speaks for its own sector alone, and any other would read the
  // rim as far in as the scan's points are apart.
  const rims = depths.filter((d) => d.length >= minPoints).map((d) => Math.min(...d))
  if (rims.length < minSectors) return null
  const rim = median(rims)
  if (rim <= least || rim > most || rims.filter((d) => Math.abs(d - rim) <= agree).length < share * rims.length) return null
  return sign < 0 ? at + rim : at - rim
}

/**
 * Along each axis, where the part ends: the middle level of the points on a
 * flat face facing out at each end (within band mm of the scan's extreme),
 * else where the walls there stop (rimLevel, from 'rim'), else the scan's
 * bounds. cloud: { positions, normals, count } in the
 * run's axes. Returns [{ lo, hi, from: [lo, hi] }] for x, y, z.
 */
export function faceExtents(cloud, bounds, { band = 1, facing = 0.95, minPoints = 30 } = {}) {
  return [0, 1, 2].map((a) => {
    const lo = []
    const hi = []
    if (cloud?.count) {
      const P = cloud.positions
      const N = cloud.normals
      for (let i = 0; i < cloud.count; i++) {
        const c = P[3 * i + a]
        const n = N[3 * i + a]
        if (n > facing && c > bounds.max[a] - band) hi.push(c)
        else if (n < -facing && c < bounds.min[a] + band) lo.push(c)
      }
    }
    const l = lo.length >= minPoints ? median(lo) : null
    const h = hi.length >= minPoints ? median(hi) : null
    const lr = l === null ? rimLevel(cloud, bounds, a, -1) : null
    const hr = h === null ? rimLevel(cloud, bounds, a, 1) : null
    const from = (face, rim) => (face !== null ? 'face' : rim !== null ? 'rim' : 'bounds')
    return { lo: l ?? lr ?? bounds.min[a], hi: h ?? hr ?? bounds.max[a], from: [from(l, lr), from(h, hr)] }
  })
}

/**
 * Whether the part is turned, and about which axis: the lines along the
 * normals of its side points (square to a coordinate axis) meet on one line
 * for a turned part, and nowhere for a prism. For each coordinate axis the
 * point nearest every such line is found by least squares, lines further
 * than thr from it dropped and it found again; the axis kept is the one most
 * of whose side points' normals run through it, from all round (cover).
 *
 * thr is a length, so what it asks of a normal is an angle: on a part 40 mm
 * across, some 3°, which the vertex normals of a rough mesh miss on a true
 * cylinder (CLEANUP.md K80: Revo's 3aed2317, 1.0° off at half its wall's
 * points as cleaned by hand, 1.9° as meshed here: 65 and 53 % through its
 * axis). Where no axis is found by the points' own normals they are read
 * again, each averaged with its like within thr of it: noise goes, while a
 * flat side's or a slot's normals stay as they are and meet no better.
 * Returns { axis: 0 | 1 | 2, center: [ci, cj] (on the next two axes round:
 * x → y, z; y → z, x; z → x, y), share, cover, rms, over (mm the normals
 * were averaged within; null: as read) } or null.
 */
export function turnedAxis(cloud, { maxPoints = 40000, side = 0.3, minShare = 0.6, minCover = 0.75 } = {}) {
  if (!cloud?.count) return null
  const all = every(cloud, Math.max(1, Math.floor(cloud.count / maxPoints)))
  const turned = (found) => found.filter((x) => x && x.share >= minShare && x.cover >= minCover).reduce((best, x) => (!best || x.share > best.share ? x : best), null)
  const read = [0, 1, 2].map((a) => sidesOf(all, a, side))
  const asRead = turned(read.map((s, a) => meetingOf(s, a)))
  if (asRead) return { ...asRead, over: null }
  return turned(read.map((s, a) => (s.L.length < 50 ? null : { ...meetingOf(sidesOf({ ...all, normals: evened(all, s.thr) }, a, side), a), over: s.thr })))
}

/**
 * What turnedAxis asks where no profile fits well (pipeline.js): a revolve costs seconds there and is kept only where it
 * fits better, and a share just missed would else decide it, as 3aed2317's 53 % did: its part 2 % then, 48 % turned.
 */
export const TURNED_PERHAPS = { minShare: 0.45 }

/** Each step-th point of a cloud, with its normal. */
function every({ positions: P, normals: N, count }, step) {
  const n = Math.ceil(count / step)
  const out = { positions: new Float32Array(3 * n), normals: new Float32Array(3 * n), count: n }
  for (let k = 0; k < n; k++) {
    for (let d = 0; d < 3; d++) {
      out.positions[3 * k + d] = P[3 * k * step + d]
      out.normals[3 * k + d] = N[3 * k * step + d]
    }
  }
  return out
}

/** Each point's normal averaged with those within reach of it that face as it does (within some 25°). */
function evened({ positions: P, normals: N, count }, reach) {
  const cells = new Map()
  const at = (k) => [0, 1, 2].map((d) => Math.floor(P[3 * k + d] / reach))
  const key = (x, y, z) => `${x},${y},${z}`
  for (let k = 0; k < count; k++) {
    const c = key(...at(k))
    if (cells.has(c)) cells.get(c).push(k)
    else cells.set(c, [k])
  }
  const out = new Float32Array(3 * count)
  for (const [c, own] of cells) {
    const [x, y, z] = c.split(',').map(Number)
    const near = []
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) for (const m of cells.get(key(x + i, y + j, z + l)) ?? []) near.push(m)
    for (const k of own) {
      const s = [0, 0, 0]
      for (const m of near) {
        const d = (P[3 * k] - P[3 * m]) ** 2 + (P[3 * k + 1] - P[3 * m + 1]) ** 2 + (P[3 * k + 2] - P[3 * m + 2]) ** 2
        if (d > reach * reach || N[3 * k] * N[3 * m] + N[3 * k + 1] * N[3 * m + 1] + N[3 * k + 2] * N[3 * m + 2] < 0.9) continue
        for (let i = 0; i < 3; i++) s[i] += N[3 * m + i]
      }
      const m = Math.hypot(...s)
      for (let i = 0; i < 3; i++) out[3 * k + i] = m > 0 ? s[i] / m : N[3 * k + i]
    }
  }
  return out
}

/** The points facing square to an axis, as [across, up, their normal's two parts], and how near the axis a normal's line must pass: { L, thr }. */
function sidesOf({ positions: P, normals: N, count }, a, side) {
  const i = (a + 1) % 3
  const j = (a + 2) % 3
  const L = []
  let lo = [Infinity, Infinity]
  let hi = [-Infinity, -Infinity]
  for (let k = 0; k < count; k++) {
    if (Math.abs(N[3 * k + a]) > side) continue
    const ni = N[3 * k + i]
    const nj = N[3 * k + j]
    const m = Math.hypot(ni, nj)
    if (m < 1e-6) continue
    const px = P[3 * k + i]
    const py = P[3 * k + j]
    L.push([px, py, ni / m, nj / m])
    lo = [Math.min(lo[0], px), Math.min(lo[1], py)]
    hi = [Math.max(hi[0], px), Math.max(hi[1], py)]
  }
  return { L, thr: Math.max(0.25, 0.02 * Math.max(hi[0] - lo[0], hi[1] - lo[1])) }
}

/** Where the lines along the normals of sidesOf meet: { axis, center, share, cover, rms }, or null where they do not. */
function meetingOf({ L, thr }, a) {
  if (L.length < 50) return null
  // A line's distance from c is |n × (c − p)|, linear in c.
  const off = (c, [px, py, ni, nj]) => Math.abs(nj * (c[0] - px) - ni * (c[1] - py))
  let use = L
  let c = null
  for (let it = 0; it < 5 && use.length >= 20; it++) {
    let a11 = 0
    let a12 = 0
    let a22 = 0
    let b1 = 0
    let b2 = 0
    for (const [px, py, ni, nj] of use) {
      const r = nj * px - ni * py
      a11 += nj * nj
      a12 -= nj * ni
      a22 += ni * ni
      b1 += nj * r
      b2 -= ni * r
    }
    const det = a11 * a22 - a12 * a12
    // Normals all one way (a flat side): they meet nowhere.
    if (det < 1e-6 * use.length * use.length) return null
    c = [(b1 * a22 - b2 * a12) / det, (a11 * b2 - a12 * b1) / det]
    use = L.filter((l) => off(c, l) <= thr)
  }
  if (!c || !use.length) return null
  const bins = new Set(use.map(([px, py]) => Math.floor(((Math.atan2(py - c[1], px - c[0]) + Math.PI) / (2 * Math.PI)) * 36) % 36))
  const rms = Math.sqrt(use.reduce((s, l) => s + off(c, l) ** 2, 0) / use.length)
  return { axis: a, center: c, share: use.length / L.length, cover: bins.size / 36, rms }
}

/**
 * The angle of a half section through a turned part's axis that shows its
 * profile best, clear of what does not turn. A turned surface is there all
 * round: at its height and radius the scan has points at every angle. The
 * walls of a bolt hole or a cross hole, or a flat, are there at a few angles
 * only; the angle kept has the fewest of its points on such places, and its
 * outline, height by height, nearest the outline all round (a gap in the
 * scan on one side). Angles as the engine counts them: 0° on the next axis
 * round, toward the one after. Returns { angleDeg, radius, angles }: the
 * best angle, the furthest the part reaches from the axis, and the angles to
 * try in order, each at least spread° from those before it. fullest: the half
 * section with the most of the part in it first — a wheel's through a spoke,
 * not through a window — told by the radii its points lie at.
 */
export function profileAngle(cloud, turn, lo, hi, { bins = 100, radial = 200, stepDeg = 5, halfWidthDeg = 6, spread = 20, tries = 3, fullest = false } = {}) {
  const a = turn.axis
  const i = (a + 1) % 3
  const j = (a + 2) % 3
  const P = cloud.positions
  const span = hi - lo
  if (!(span > 0)) return { angleDeg: 0, radius: 0, angles: [0] }
  const pts = []
  let rmax = 0
  for (let k = 0; k < cloud.count; k++) {
    const h = P[3 * k + a]
    if (h < lo || h > hi) continue
    const x = P[3 * k + i] - turn.center[0]
    const y = P[3 * k + j] - turn.center[1]
    const r = Math.hypot(x, y)
    rmax = Math.max(rmax, r)
    pts.push([Math.min(bins - 1, Math.floor(((h - lo) / span) * bins)), r, ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360])
  }
  // Which of 36 angles round the axis have points at each height and radius (a radius either side, for the noise).
  const cell = rmax / radial || 1
  const seen = new Uint8Array(bins * (radial + 1) * 36)
  const at = (b, r) => (b * (radial + 1) + Math.min(radial, Math.floor(r / cell))) * 36
  for (const [b, r, phi] of pts) seen[at(b, r) + (Math.floor(phi / 10) % 36)] = 1
  const rare = pts.map(([b, r]) => {
    let n = 0
    for (let s = 0; s < 36; s++) if (seen[at(b, r) + s] || (r >= cell && seen[at(b, r - cell) + s]) || seen[at(b, r + cell) + s]) n++
    return n < 18
  })
  const envOf = (keep, third = () => 0) => {
    const mx = new Array(bins).fill(null)
    const mn = new Array(bins).fill(null)
    let n = 0
    let few = 0
    const at = new Set()
    pts.forEach(([b, r, phi], k) => {
      if (!keep(phi)) return
      n++
      if (rare[k]) few++
      at.add(3 * Math.floor((50 * r) / (rmax || 1)) + third(phi))
      if (mx[b] === null || r > mx[b]) mx[b] = r
      if (mn[b] === null || r < mn[b]) mn[b] = r
    })
    return { mx, mn, share: n ? few / n : 1, radii: at.size / 150 }
  }
  const all = envOf(() => true)
  const scale = all.mx.reduce((s, r) => s + (r ?? 0), 0) || 1
  const scored = []
  for (let t = 0; t < 360; t += stepDeg) {
    const from = (phi) => ((phi - t + 540) % 360) - 180
    // Seen right across the wedge: each third of it on its own.
    const w = envOf((phi) => Math.abs(from(phi)) <= halfWidthDeg, (phi) => Math.max(-1, Math.min(1, Math.round((1.5 * from(phi)) / halfWidthDeg))) + 1)
    let off = 0
    for (let b = 0; b < bins; b++) {
      if (all.mx[b] === null) continue
      off += w.mx[b] === null ? 2 * all.mx[b] - all.mn[b] : Math.abs(all.mx[b] - w.mx[b]) + Math.abs(all.mn[b] - w.mn[b])
    }
    // A hundred and fiftieth of it not seen outweighs the rest.
    scored.push({ angleDeg: t, off: off / scale + w.share - (fullest ? 100 * w.radii : 0) })
  }
  scored.sort((p, q) => p.off - q.off || p.angleDeg - q.angleDeg)
  const angles = []
  for (const { angleDeg } of scored) {
    if (angles.length >= tries) break
    if (angles.every((x) => Math.abs(((x - angleDeg + 540) % 360) - 180) >= spread)) angles.push(angleDeg)
  }
  return { angleDeg: angles[0], radius: Math.max(0, ...all.mx.filter((r) => r !== null)), angles }
}

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])

/** A sketch piece's two ends, each with the way the piece runs out of it (lines only). */
export function endsOf(e) {
  if (e.kind === 'line') {
    const d = [e.a[0] - e.b[0], e.a[1] - e.b[1]]
    const m = Math.hypot(d[0], d[1]) || 1
    return [
      { id: e.id, at: 'a', p: e.a, dir: [d[0] / m, d[1] / m] },
      { id: e.id, at: 'b', p: e.b, dir: [-d[0] / m, -d[1] / m] },
    ]
  }
  if (e.kind === 'arc') {
    const pt = (t) => [e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]
    return [
      { id: e.id, at: 'a', p: pt(e.start), dir: null },
      { id: e.id, at: 'b', p: pt(e.start + e.sweep), dir: null },
    ]
  }
  if (e.kind === 'spline' && Array.isArray(e.pts) && e.pts.length > 1 && !e.closed) {
    return [
      { id: e.id, at: 'a', p: e.pts[0], dir: null },
      { id: e.id, at: 'b', p: e.pts[e.pts.length - 1], dir: null },
    ]
  }
  return []
}

/** Points along a piece from one end to the other, for the area a chain encloses. */
export function alongOf(e, from) {
  let pts
  if (e.kind === 'line') pts = [e.a, e.b]
  else if (e.kind === 'arc') pts = Array.from({ length: 9 }, (_, k) => [e.c[0] + e.r * Math.cos(e.start + (e.sweep * k) / 8), e.c[1] + e.r * Math.sin(e.start + (e.sweep * k) / 8)])
  else pts = e.pts ?? []
  return from === 'a' ? pts : [...pts].reverse()
}

const shoelace = (pts) => Math.abs(pts.reduce((s, p, k) => s + p[0] * pts[(k + 1) % pts.length][1] - pts[(k + 1) % pts.length][0] * p[1], 0) / 2)

/** Whether a point lies inside a polygon (crossings of a ray along +u). */
export function insidePoly(q, pts) {
  let inside = false
  for (let k = 0, m = pts.length - 1; k < pts.length; m = k++) {
    const [a, b] = [pts[k], pts[m]]
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

/**
 * The scan's points near a sketch's plane, on the sketch: [{ p: [u, v], n: [nu, nv] }],
 * n the point's normal laid on the plane — the side of the outline the part is on.
 * frame: { origin, normal, basisU, basisV } as reverse.feature.list gives it.
 */
export function sketchSamples(cloud, frame, { band = 0.3, max = 3000, minU = -Infinity } = {}) {
  if (!cloud?.count || !frame) return []
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
  const out = []
  const P = cloud.positions
  const N = cloud.normals
  for (let k = 0; k < cloud.count; k++) {
    const d = [P[3 * k] - frame.origin[0], P[3 * k + 1] - frame.origin[1], P[3 * k + 2] - frame.origin[2]]
    if (Math.abs(dot(d, frame.normal)) > band) continue
    const u = dot(d, frame.basisU)
    if (u < minU) continue
    const n = [N[3 * k], N[3 * k + 1], N[3 * k + 2]]
    const nu = dot(n, frame.basisU)
    const nv = dot(n, frame.basisV)
    const m = Math.hypot(nu, nv)
    if (m < 0.5) continue
    out.push({ p: [u, dot(d, frame.basisV)], n: [nu / m, nv / m] })
  }
  if (out.length <= max) return out
  const step = out.length / max
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * step)])
}

/** Where a chain's end (endsOf) meets the bounds (box): along its line, else straight across; null when further than margin. */
export function boundsOf(box, margin) {
  const sides = [
    { k: 0, at: box.min[0] },
    { k: 0, at: box.max[0] },
    { k: 1, at: box.min[1] },
    { k: 1, at: box.max[1] },
  ]
  const clampTo = (q, s) => {
    const o = 1 - s.k
    const r = [...q]
    r[s.k] = s.at
    r[o] = Math.min(Math.max(r[o], box.min[o]), box.max[o])
    return r
  }
  const onBox = (e) => {
    if (e.dir) {
      let hit = null
      for (const s of sides) {
        const d = e.dir[s.k]
        if (Math.abs(d) < 1e-9) continue
        const t = (s.at - e.p[s.k]) / d
        if (t < -margin || t > margin || (hit && Math.abs(t) >= Math.abs(hit.t))) continue
        const o = 1 - s.k
        const q = e.p[o] + t * e.dir[o]
        if (q < box.min[o] - margin || q > box.max[o] + margin) continue
        hit = { s, t }
      }
      if (hit) return { q: clampTo([e.p[0] + hit.t * e.dir[0], e.p[1] + hit.t * e.dir[1]], hit.s), along: true }
    }
    let near = null
    for (const s of sides) {
      const d = Math.abs(e.p[s.k] - s.at)
      if (d <= margin && (!near || d < near.d)) near = { s, d }
    }
    return near ? { q: clampTo(e.p, near.s), along: false } : null
  }
  return { sides, clampTo, onBox }
}

/**
 * A sketch's open chains closed, as a scan with a side unseen needs: the
 * engine fits only what was scanned, so a section across a part whose
 * underside was not scanned is an open chain, and an open chain makes no
 * region to extrude. Two ends of different chains facing each other across
 * a gap (a bore whose middle was too deep to scan), both off the scan's
 * bounds, are bridged by a line, nearest first; a chain whose two ends then
 * both reach the scan's bounds
 * (box, on the sketch: { min: [u, v], max: [u, v] }) is closed along them,
 * the way round that puts the part inside: samples (sketchSamples) are the
 * scan's points with their normals, the part behind each; without them, or
 * where they cannot tell, the way enclosing less. An end that stops short of
 * the bounds is carried on along its line to them, or straight across where
 * the piece is no line.
 *
 * With only: 'longest' (a half section to revolve) the longest chain alone
 * is closed, and the pieces of every other chain are given in drop: a cross
 * hole or a void cut in the half section is no part of what turns.
 *
 * entities: the sketch's pieces as reverse.feature.list gives them. Returns
 * { set: { [id]: { a | b: [u, v] } }, add: [line entities], drop: [ids],
 * closed, bridged } for reverse.sketch.edit.
 */
export function closeOpenChains(entities, box, { margin = null, maxBridge = null, eps = 1e-5, only = null, samples = [] } = {}) {
  const W = box.max[0] - box.min[0]
  const H = box.max[1] - box.min[1]
  const step = Math.min(0.5, 0.02 * Math.min(W, H))
  // How many of the scan's points have the part inside the ring and the air outside, less those the other way.
  const vote = (ring) => samples.reduce((s, { p, n }) => s + (insidePoly([p[0] - step * n[0], p[1] - step * n[1]], ring) ? 1 : 0) - (insidePoly([p[0] + step * n[0], p[1] + step * n[1]], ring) ? 1 : 0), 0)
  margin ??= Math.max(1, 0.04 * Math.max(W, H))
  maxBridge ??= 0.5 * Math.min(W, H)
  const pieces = (entities ?? []).filter((e) => e && e.id != null)
  const byId = new Map(pieces.map((e) => [e.id, e]))
  const ends = pieces.flatMap(endsOf)
  // Chains: pieces whose ends meet, joined.
  const parent = new Map(pieces.map((e) => [e.id, e.id]))
  const root = (x) => (parent.get(x) === x ? x : root(parent.get(x)))
  const join = (x, y) => {
    if (root(x) !== root(y)) parent.set(root(x), root(y))
  }
  const loose = []
  for (const e of ends) {
    const meets = ends.filter((f) => f.id !== e.id && dist(f.p, e.p) < eps)
    for (const f of meets) join(e.id, f.id)
    if (!meets.length) loose.push(e)
  }
  // Each chain's length; a speck (a few points fitted as a piece) has no ends worth meeting.
  const lengthOf = (e) => (e.kind === 'line' ? dist(e.a, e.b) : e.kind === 'arc' ? Math.abs(e.r * e.sweep) : e.kind === 'circle' ? 2 * Math.PI * e.r : (e.pts ?? []).reduce((s, p, k, a) => s + (k ? dist(a[k - 1], p) : 0), 0))
  const chainLength = new Map()
  for (const e of pieces) chainLength.set(root(e.id), (chainLength.get(root(e.id)) ?? 0) + lengthOf(e))
  const speck = Math.max(0.5, 0.01 * Math.max(W, H))
  const free = loose.filter((e) => chainLength.get(root(e.id)) >= speck)
  // Every piece as straight steps, to tell whether a line drawn would cross one.
  const steps = pieces.flatMap((e) => alongOf(e, 'a').slice(1).map((q, k, a) => ({ id: e.id, p: k ? a[k - 1] : alongOf(e, 'a')[0], q })))
  const crosses = (p, q, skip) => steps.some((st) => {
    if (st.id === skip) return false
    const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const d1 = d(p, q, st.p)
    const d2 = d(p, q, st.q)
    const d3 = d(st.p, st.q, p)
    const d4 = d(st.p, st.q, q)
    return d1 * d2 < 0 && d3 * d4 < 0
  })

  const { sides, clampTo, onBox } = boundsOf(box, margin)

  const set = {}
  const add = []
  let bridged = 0
  let closed = 0

  // Bridges: two ends off the bounds, of different chains, each the other's nearest.
  const nearestOf = (e, pool) => pool.filter((f) => root(f.id) !== root(e.id)).reduce((b, f) => (!b || dist(e.p, f.p) < dist(e.p, b.p) ? f : b), null)
  const inside = free.filter((e) => !onBox(e))
  for (;;) {
    const open = inside.filter((e) => !e.bridge)
    let pick = null
    for (const e of open) {
      const f = nearestOf(e, open)
      if (f && nearestOf(f, open) === e && dist(e.p, f.p) <= maxBridge && (!pick || dist(e.p, f.p) < pick.d)) pick = { e, f, d: dist(e.p, f.p) }
    }
    if (!pick) break
    add.push({ kind: 'line', a: [...pick.e.p], b: [...pick.f.p] })
    pick.e.bridge = pick.f
    pick.f.bridge = pick.e
    join(pick.e.id, pick.f.id)
    bridged++
  }
  // An end off the bounds with nothing to meet: carried on along its line to
  // them where no piece is in the way — a bore whose middle was not scanned
  // runs on through.
  for (const e of inside) {
    if (e.bridge || !e.dir) continue
    let hit = null
    for (const s of sides) {
      const d = e.dir[s.k]
      if (Math.abs(d) < 1e-9) continue
      const t = (s.at - e.p[s.k]) / d
      if (t <= 0 || (hit && t >= hit.t)) continue
      hit = { s, t }
    }
    if (!hit) continue
    const q = clampTo([e.p[0] + hit.t * e.dir[0], e.p[1] + hit.t * e.dir[1]], hit.s)
    if (!crosses(e.p, q, e.id)) e.reach = { q, along: true }
  }

  // A chain left with two free ends, both at the bounds: closed along them.
  const perim = (q) => {
    if (Math.abs(q[1] - box.min[1]) < 1e-9) return q[0] - box.min[0]
    if (Math.abs(q[0] - box.max[0]) < 1e-9) return W + (q[1] - box.min[1])
    if (Math.abs(q[1] - box.max[1]) < 1e-9) return W + H + (box.max[0] - q[0])
    return 2 * W + H + (box.max[1] - q[1])
  }
  const L = 2 * (W + H)
  const corners = [
    [W, [box.max[0], box.min[1]]],
    [W + H, [box.max[0], box.max[1]]],
    [2 * W + H, [box.min[0], box.max[1]]],
    [L, [box.min[0], box.min[1]]],
  ]
  // The corners met going round from s0 to s1, counter-clockwise.
  const ccw = (s0, s1) => {
    const span = (s1 - s0 + L) % L
    return corners
      .flatMap(([s, p]) => [[s, p], [s + L, p], [s - L, p]])
      .filter(([s]) => s > s0 + 1e-9 && s < s0 + span - 1e-9)
      .sort((x, y) => x[0] - y[0])
      .map(([, p]) => p)
  }
  // The longest chain, by the length of its pieces.
  const total = new Map()
  for (const e of pieces) total.set(root(e.id), (total.get(root(e.id)) ?? 0) + lengthOf(e))
  const main = [...total.entries()].reduce((b, x) => (!b || x[1] > b[1] ? x : b), null)?.[0]
  const drop = only === 'longest' ? pieces.filter((e) => root(e.id) !== main).map((e) => e.id) : []
  const groups = new Map()
  for (const e of free) if (!e.bridge) groups.set(root(e.id), [...(groups.get(root(e.id)) ?? []), e])
  for (const [r, es] of groups) {
    if (es.length !== 2 || (only === 'longest' && r !== main)) continue
    const [A, B] = es
    const qa = A.reach ?? onBox(A)
    const qb = B.reach ?? onBox(B)
    if (!qa || !qb) continue
    // The chain from A to B, across any bridges: the area each way round encloses.
    const path = []
    let cur = A
    for (let guard = 0; cur && guard <= ends.length; guard++) {
      path.push(...alongOf(byId.get(cur.id), cur.at))
      const out = ends.find((f) => f.id === cur.id && f.at !== cur.at)
      if (out === B) break
      cur = out.bridge ?? ends.find((f) => f.id !== out.id && dist(f.p, out.p) < eps) ?? null
    }
    const sa = perim(qa.q)
    const sb = perim(qb.q)
    const ring = (via) => [qa.q, ...path, qb.q, ...via]
    const viaCcw = ccw(sb, sa)
    const viaCw = ccw(sa, sb).reverse()
    const [va, vb] = [vote(ring(viaCcw)), vote(ring(viaCw))]
    const via = va !== vb ? (va > vb ? viaCcw : viaCw) : shoelace(ring(viaCcw)) <= shoelace(ring(viaCw)) ? viaCcw : viaCw
    for (const [e, q] of [
      [A, qa],
      [B, qb],
    ]) {
      if (dist(e.p, q.q) < eps) continue
      if (q.along) set[e.id] = { ...(set[e.id] ?? {}), [e.at]: q.q }
      else add.push({ kind: 'line', a: [...e.p], b: [...q.q] })
    }
    const pts = [qb.q, ...via, qa.q]
    for (let k = 0; k + 1 < pts.length; k++) if (dist(pts[k], pts[k + 1]) > eps) add.push({ kind: 'line', a: [...pts[k]], b: [...pts[k + 1]] })
    closed++
  }
  return { set, add, drop, closed, bridged }
}

/** What a compare counted of the scan: { hits (within the tolerance), all (those with none of the part near too) }, or null. */
export function compareCounts(json) {
  if (!json || !Number.isFinite(json.within) || !Number.isFinite(json.read)) return null
  const n = (x) => (typeof x === 'number' ? x : (x?.count ?? 0))
  return { hits: json.within, all: json.read + (json.far?.count ?? n(json.far?.inside) + n(json.far?.outside)) }
}

/**
 * The share of the scan within ±T of the bodies, from reverse.body.compare's
 * answer: the points within over every point of the scan, the ones too far
 * to read included — reverse.body.review's withinT, without its volume
 * comparison, which is nearly all of its time (101 of 116 s on the gear).
 * Returns { withinT (percent, one decimal), rms } or null.
 */
export function compareScore(json) {
  const c = compareCounts(json)
  if (!c) return null
  const { hits, all } = c
  return { withinT: all > 0 ? Math.round((1000 * hits) / all) / 10 : 0, rms: Number.isFinite(json.rms) ? json.rms : Infinity }
}

/** Five times ±T off the scan over a patch is no noise, nor a small edge left sharp: at a round of R a right corner stands 0.41 R out. */
const MISSED_T = 5
const CORNER_R = 0.45
/**
 * How many places a compare (detail 'score') shows where the part has nothing the scan does, or something it does not: a
 * notch, a letter, a boss, a hole. The patches the engine calls a feature and that lie deep, within its reach or past it.
 * sharp: the largest round, R, that an edge of it is known to lack (an edge the kernel would not round is nothing missed).
 */
export function missedFeatures(json, T, { sharp = 0 } = {}) {
  const least = Math.max(MISSED_T * T, CORNER_R * sharp)
  const all = [...(json?.patches ?? []), ...['inside', 'outside'].flatMap((side) => json?.far?.[side]?.largest ?? [])]
  return all.filter((p) => p.kind === 'feature' && Math.abs(p.depth) >= least).length
}

/** The holes drilled across an axis: no wall of a steeper one faces along it. */
const holesAcross = (holes, axis) => (holes ?? []).filter((h) => h?.radius > 0 && Math.abs(h.dir?.[axis]) < 0.35)

/** Whether a point of the scan is a hole's wall: at its radius, along its length, facing its axis. */
function onHoleWall({ dir, start, end, radius }, p, n, { margin = 1 } = {}) {
  const d = p.map((v, i) => v - start[i])
  const t = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]
  const long = (end[0] - start[0]) * dir[0] + (end[1] - start[1]) * dir[1] + (end[2] - start[2]) * dir[2]
  if (t < Math.min(0, long) - margin || t > Math.max(0, long) + margin) return false
  const out = d.map((v, i) => v - t * dir[i])
  const r = Math.hypot(...out)
  return Math.abs(r - radius) < Math.max(0.15, 0.05 * radius) && r > 1e-6 && out[0] * n[0] + out[1] * n[1] + out[2] * n[2] < -0.8 * r
}

/**
 * How many of the scan's points lean across an axis at each height of a slab — a chamfer's, a countersink's, a
 * sloped face's: the share of their normal along the axis between lean[0] and lean[1] — in bins of equal height from
 * lo to hi: { counts, up }, up those of them facing up the axis. Upright walls and the flat faces at the slab's ends
 * lean by neither. cloud as for axisLevels.
 */
export function leanBins(cloud, axis, lo, hi, { bins = 20, lean = [0.3, 0.94] } = {}) {
  const counts = new Array(bins).fill(0)
  const up = new Array(bins).fill(0)
  const span = hi - lo
  if (!cloud?.count || !(span > 0)) return { counts, up }
  const P = cloud.positions
  const N = cloud.normals
  for (let k = 0; k < cloud.count; k++) {
    const h = P[3 * k + axis]
    if (h < lo || h >= hi) continue
    const n = N[3 * k + axis]
    const m = Math.abs(n)
    if (m < lean[0] || m > lean[1]) continue
    const b = Math.min(bins - 1, Math.floor(((h - lo) / span) * bins))
    counts[b]++
    if (n > 0) up[b]++
  }
  return { counts, up }
}

/**
 * A cut on a slope moves only when this many points lean there, the height taken has at most LEAN_SHARE of them, and
 * at most SHRINK_SHARE of those leaning between the two face the way it moves: a face that does is one the outline
 * draws in from as the cut goes — a ramp, a hook flaring out — and cut past it the slab would lose it.
 */
const LEAN_FROM = 20
const LEAN_SHARE = 0.25
const SHRINK_SHARE = 0.1

/**
 * Where across an axis to cut a slab, shares of the way from lo to hi, in the order to try: its middle, and a little
 * off it. Where a hole drilled across runs through the middle, the cut would split the outline in two there, and the
 * slab be a channel from end to end; then the middle of the slab's longest part clear of such holes comes first. A
 * slab with no clear part is cut as any other.
 * lean: leanBins over the slab. Where the first cut falls on a slope — a chamfer along an edge reaching past the
 * slab's middle, a nose sloped above and below — its outline is the slope's, pulled in from the wall, and a chamfer
 * read after takes material off, never puts it back: the cut is moved to the height in the slab (clear of the holes,
 * margin mm in from each end) where the fewest points lean, upright walls only, and the chamfers are read on the
 * edges it leaves. Moved only where the slope is plain there (LEAN_FROM points), that height has far fewer, and the
 * slopes between face away from it — a chamfer's do, the outline growing toward the upright wall; a ramp standing
 * on the upper part of a slab faces the other way, and a cut below it would leave it out (the M12 charger's). The
 * route gives lean for a CAD export only: a scan's normals scatter, and a hole's wall across the slab leans too.
 */
export function slabCuts(slab, holes = [], axis, opts = {}) {
  const { cuts, upright } = cutsOf(slab, holes, axis, opts)
  return upright === null ? cuts : [upright, cuts[1], cuts[2], upright]
}

function cutsOf({ lo, hi }, holes, axis, { edge = 0.1, clear = 0.2, least = 0.5, lean = null, margin = 0.1 } = {}) {
  const usual = [0.5, 0.3, 0.7, 0.5]
  const span = hi - lo
  if (!(span > 0)) return { cuts: usual, upright: null }
  const taken = holesAcross(holes, axis)
    .map((h) => [Math.min(h.start[axis], h.end[axis]) - h.radius - clear, Math.max(h.start[axis], h.end[axis]) + h.radius + clear])
    .sort((a, b) => a[0] - b[0])
  const mid = (lo + hi) / 2
  let cuts = usual
  // Off a slope, a cut may come as near an end as margin (mm, the run's T): a chamfer can leave a slab little upright wall.
  const near = Math.min(edge, Math.max(margin / span, 0.5 / ((lean?.counts ?? lean)?.length || 1)))
  let room = [near, 1 - near]
  if (taken.some(([a, b]) => mid > a && mid < b)) {
    let best = null
    let from = lo + edge * span
    const to = hi - edge * span
    for (const [a, b] of [...taken, [to, to]]) {
      const end = Math.min(a, to)
      if (end - from > (best ? best[1] - best[0] : 0)) best = [from, end]
      from = Math.max(from, b)
    }
    if (best && best[1] - best[0] >= least) {
      const at = (f) => (best[0] + f * (best[1] - best[0]) - lo) / span
      cuts = [at(0.5), at(0.3), at(0.7), at(0.5)]
      room = [at(0), at(1)]
    }
  }
  return { cuts, upright: (lean?.counts ?? lean)?.length ? offSlope(lean, cuts[0], room) : null }
}

/**
 * The share of a slab to cut at instead of first, off its slope (cutsOf): of the heights where fewest points lean,
 * the nearest the first cut; null to keep it. lean: leanBins' { counts, up }, or the counts alone (no faces' way known).
 */
function offSlope(lean, first, [from, to]) {
  const counts = lean.counts ?? lean
  const n = counts.length
  const at = Math.min(n - 1, Math.max(0, Math.floor(first * n)))
  const here = counts[at]
  if (here < LEAN_FROM) return null
  let best = null
  for (let b = 0; b < n; b++) {
    const c = (b + 0.5) / n
    if (c < from || c > to) continue
    if (best === null || counts[b] < counts[best] || (counts[b] === counts[best] && Math.abs(c - first) < Math.abs((best + 0.5) / n - first))) best = b
  }
  if (best === null || counts[best] > LEAN_SHARE * here) return null
  if (lean.up) {
    // The leaning points between the first cut and this one, and those facing the way the cut moves.
    let all = 0
    let toward = 0
    for (let b = Math.min(at, best); b <= Math.max(at, best); b++) {
      all += counts[b]
      toward += best > at ? lean.up[b] : counts[b] - lean.up[b]
    }
    if (toward > SHRINK_SHARE * all) return null
  }
  return (best + 0.5) / n
}

/** How far off the part's end a face looking away from it is a floor of its own, mm (axisLevels). */
const THIN_FLOOR = 0.3

/**
 * The levels of a part along an axis: the heights of its flat faces square
 * to the axis (a step, a boss's top, the floor of a pocket), read from the
 * scan's points facing along it. A part made of slabs — a plate on a lower
 * plinth, pegs standing on it — is one outline per slab, which a single
 * section through the middle cannot show (AUDIT Q5). Heights of facing points
 * are binned, runs of bins within join mm taken as one face, and a face kept
 * when it holds minShare of the facing points (and minPoints); faces nearer
 * than minSlab to one another or to the part's ends are one level, the
 * stronger kept. At most maxSlabs slabs: the strongest levels kept.
 * holes: round holes read off the scan (scanholes.js), whose walls are no
 * level: the top and bottom of one drilled across the axis face along it, as a
 * flat face does, and a slab cut there is a square channel where the hole is.
 * tol: the run's tolerance T, given for a CAD export only (its faces lie
 * exactly at their heights, with no scatter to merge): two faces further
 * apart than it are two levels however near (made one, the weaker would be
 * off by more than T) — a tab's underside 0.24 mm below a step, a
 * counterbore's floor 0.14 mm below a face beside it. On a scan, nearby
 * levels are as often one face's scatter, a thread's flanks or a gear's
 * teeth: there they stay one. The ends' margin stays minSlab either way,
 * but for a face the other way round from the end it is near: no scatter of that end's, but the floor of a pocket 0.4 mm
 * above the part's underside, which is cut right through where it is no level (THIN_FLOOR from the end at least).
 * cloud: { positions, normals, count } in the run's axes. Returns
 * { levels: [lo, …, hi], slabs: [{ lo, hi, mid }] }.
 */
export function axisLevels(cloud, axis, lo, hi, { facing = 0.95, bin = 0.05, join = 0.2, minShare = 0.003, minPoints = 20, minSlab = null, maxSlabs = 8, holes = [], tol = null } = {}) {
  const span = hi - lo
  minSlab ??= Math.max(0.5, 0.02 * span)
  // Levels nearer than this are one; faces' heights further apart than join are two faces.
  const minGap = tol > 0 ? Math.min(minSlab, Math.max(tol, 2 * bin)) : minSlab
  if (tol > 0) join = Math.min(join, Math.max(tol, bin))
  const heights = []
  const ups = []
  const across = holesAcross(holes, axis)
  if (cloud?.count && span > 0) {
    const P = cloud.positions
    const N = cloud.normals
    for (let k = 0; k < cloud.count; k++) {
      if (Math.abs(N[3 * k + axis]) < facing) continue
      if (across.some((h) => onHoleWall(h, [P[3 * k], P[3 * k + 1], P[3 * k + 2]], [N[3 * k], N[3 * k + 1], N[3 * k + 2]]))) continue
      heights.push(P[3 * k + axis])
      if (N[3 * k + axis] > 0) ups.push(P[3 * k + axis])
    }
  }
  heights.sort((a, b) => a - b)
  // Runs of heights with no gap over join: each a face (or faces at one height). An end's run is the end's face, whole:
  // cut off at the margin, the tail of a noisy one would be a face of its own, and its slab a cut along the noise.
  const faces = []
  let run = []
  const flush = () => {
    if (run.length) faces.push({ at: median(run), n: run.length, from: run[0], to: run[run.length - 1] })
    run = []
  }
  for (const h of heights) {
    if (run.length && h - run[run.length - 1] > Math.max(join, bin)) flush()
    run.push(h)
  }
  flush()
  // Facing points counted over the whole part, the ends' too, for the share.
  let total = 0
  if (cloud?.count) for (let k = 0; k < cloud.count; k++) if (Math.abs(cloud.normals[3 * k + axis]) >= facing) total++
  // Looking up near the low end, or down near the high one: a thin floor, not the end's own face.
  const thin = (f) => {
    const [low, high] = [f.at - lo, hi - f.at]
    if (Math.min(low, high) < Math.max(THIN_FLOOR, join)) return false
    const up = ups.reduce((n, h) => n + (h >= f.from && h <= f.to ? 1 : 0), 0)
    return (low <= minSlab && up > 0.9 * f.n) || (high <= minSlab && up < 0.1 * f.n)
  }
  let kept = faces.filter((f) => ((f.at > lo + minSlab && f.at < hi - minSlab) || thin(f)) && f.n >= minPoints && f.n >= minShare * total).sort((a, b) => b.n - a.n)
  const levels = []
  for (const f of kept) if (levels.every((l) => Math.abs(l.at - f.at) >= minGap)) levels.push(f)
  kept = levels.slice(0, Math.max(0, maxSlabs - 1)).sort((a, b) => a.at - b.at)
  const at = [lo, ...kept.map((f) => f.at), hi]
  return { levels: at, slabs: at.slice(1).map((h, i) => ({ lo: at[i], hi: h, mid: (at[i] + h) / 2 })) }
}

/**
 * The scan's overhangs along an axis: where its surface faces back down the
 * axis above the part's floor — a lip over a cove, a ledge a slot widens
 * under, a bevel on the underside, the roof of a pocket cut from below.
 * Seen down the axis the part is wider there higher up than lower down: one
 * outline extruded from the floor cannot make it, and a section at one
 * height shows one side of it only. The lock-side scale of 11 Dec was
 * modelled with a straight wall through its cove and lip and through a
 * ledge 2 mm up a slot, its levels (axisLevels) leaving out the ledge.
 * Points facing down the axis (n·axis ≤ -facing) more than margin above lo,
 * the walls of holes across it left out, gathered on a grid of cell mm into
 * connected patches, a cell taken only where they are minShare at least of
 * the scan's points in it and minCell at least — a wall's scatter, a few
 * points leaning past facing among the wall's own, is no overhang; a patch is kept when it holds
 * minPoints and spans minSize mm across the axis. Each patch: box, count, from and to (its
 * heights), kind — 'ledge' (flat, facing straight down: at), 'slope' (one
 * lean: deg, its tilt off square to the axis) or 'curved' (a cove, a round
 * undercut) — and toward, the way it faces across the axis (unit, or null:
 * straight down). Largest first, at most max.
 * cloud as for axisLevels; holes as there.
 */
export function overhangs(cloud, axis, lo, { facing = 0.3, margin = 0.15, cell = 1, minPoints = 30, minSize = 1, minShare = 0.25, minCell = 2, max = 8, holes = [] } = {}) {
  if (!cloud?.count) return []
  const P = cloud.positions
  const N = cloud.normals
  const across = holesAcross(holes, axis)
  const key = (k) => `${Math.floor(P[3 * k] / cell)},${Math.floor(P[3 * k + 1] / cell)},${Math.floor(P[3 * k + 2] / cell)}`
  const down = new Map()
  for (let k = 0; k < cloud.count; k++) {
    if (N[3 * k + axis] > -facing || P[3 * k + axis] <= lo + margin) continue
    if (across.some((h) => onHoleWall(h, [P[3 * k], P[3 * k + 1], P[3 * k + 2]], [N[3 * k], N[3 * k + 1], N[3 * k + 2]]))) continue
    const q = key(k)
    if (!down.has(q)) down.set(q, [])
    down.get(q).push(k)
  }
  if (!down.size) return []
  // Every point of the scan in those cells: a cell whose points mostly face elsewhere is left out.
  const all = new Map()
  for (let k = 0; k < cloud.count; k++) {
    const q = key(k)
    if (down.has(q)) all.set(q, (all.get(q) ?? 0) + 1)
  }
  for (const [q, ks] of down) if (ks.length < minCell || ks.length < minShare * all.get(q)) down.delete(q)
  const seen = new Set()
  const found = []
  for (const start of down.keys()) {
    if (seen.has(start)) continue
    seen.add(start)
    const stack = [start]
    const pts = []
    while (stack.length) {
      const q = stack.pop()
      pts.push(...down.get(q))
      const [x, y, z] = q.split(',').map(Number)
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const b = `${x + dx},${y + dy},${z + dz}`
            if (down.has(b) && !seen.has(b)) {
              seen.add(b)
              stack.push(b)
            }
          }
    }
    if (pts.length < minPoints) continue
    const min = [Infinity, Infinity, Infinity]
    const maxB = [-Infinity, -Infinity, -Infinity]
    const along = []
    const side = [0, 0, 0]
    let flat = 0
    for (const k of pts) {
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], P[3 * k + i])
        maxB[i] = Math.max(maxB[i], P[3 * k + i])
        if (i !== axis) side[i] += N[3 * k + i]
      }
      along.push(N[3 * k + axis])
      if (N[3 * k + axis] <= -0.95) flat++
    }
    const others = [0, 1, 2].filter((i) => i !== axis)
    if (Math.max(...others.map((i) => maxB[i] - min[i])) < minSize) continue
    along.sort((a, b) => a - b)
    const q = (f) => along[Math.min(along.length - 1, Math.floor(f * along.length))]
    const len = Math.hypot(...side)
    const toward = len > 0.3 * pts.length ? side.map((v) => Math.round((1000 * v) / len) / 1000) : null
    const patch = { box: { min, max: maxB }, count: pts.length, from: min[axis], to: maxB[axis], toward }
    if (flat >= 0.8 * pts.length) Object.assign(patch, { kind: 'ledge', at: median(pts.map((k) => P[3 * k + axis])) })
    else if (q(0.9) - q(0.1) <= 0.15) Object.assign(patch, { kind: 'slope', deg: Math.round((10 * (Math.acos(Math.min(1, -q(0.5))) * 180)) / Math.PI) / 10 })
    else patch.kind = 'curved'
    found.push(patch)
  }
  return found.sort((a, b) => b.count - a.count).slice(0, max)
}

/** An overhang's way across Z in words: "toward -Y", or the direction itself when it is no axis's. */
const towardWords = (t) => {
  if (!t) return ''
  const i = Math.abs(t[0]) >= Math.abs(t[1]) ? 0 : 1
  return Math.abs(t[i]) >= 0.9 ? ` toward ${t[i] < 0 ? '-' : '+'}${'XY'[i]}` : ` toward [${t.map((v) => Math.round(v * 100) / 100).join(', ')}]`
}

/** One overhang (profile.js overhangs) as the model reads it. */
export function overhangWords(o) {
  const r = (v) => Math.round(v * 100) / 100
  const where = `X ${r(o.box.min[0])} to ${r(o.box.max[0])}, Y ${r(o.box.min[1])} to ${r(o.box.max[1])}`
  if (o.wide) return `a face facing down over most of the part, Z ${r(o.from)} to ${r(o.to)}, ${where}: a shell's inside or the part's underside — a shell or a cut from below, not a straight wall`
  if (o.kind === 'ledge') return `a flat face facing down at Z ${r(o.at)}, ${where}: material above it, none below — the part is narrower there under Z ${r(o.at)} (a slot or pocket widening below, a lip's underside, a pocket cut from below)`
  if (o.kind === 'slope') return `a face sloping down${towardWords(o.toward)}, ${o.deg}° off level, Z ${r(o.from)} to ${r(o.to)}, ${where}: an underside bevel or a wall leaning out over the floor`
  return `a curved face facing down${towardWords(o.toward)}, Z ${r(o.from)} to ${r(o.to)}, ${where}: a cove or round undercut, the wall above it jutting out over it (a lip)`
}

/**
 * How the scan's walls stand in a band across an axis (between two of a
 * stacked part's levels), in a box when one is given: the points facing
 * square to the axis (upright walls) against those leaning (a chamfer, a
 * drafted wall), the lean of those that lean, degrees from the axis (the
 * median, as a draft angle: 45 for a 45° chamfer), and which way they face
 * along the axis (-1: down it, the opening below them). The band's ends, a
 * margin of its thickness in, are left out: the flat faces there.
 * box: { min, max } in the run's axes, the other two axes read.
 */
export function bandSlope(cloud, axis, lo, hi, { box = null, margin = 0.15, upright = 0.15, lean = [0.3, 0.94] } = {}) {
  const t = hi - lo
  const a = lo + margin * t
  const b = hi - margin * t
  const others = [0, 1, 2].filter((k) => k !== axis)
  let walls = 0
  let down = 0
  let up = 0
  const degs = []
  if (cloud?.count && t > 0) {
    const P = cloud.positions
    const N = cloud.normals
    for (let k = 0; k < cloud.count; k++) {
      const h = P[3 * k + axis]
      if (h <= a || h >= b) continue
      if (box && others.some((o) => P[3 * k + o] < box.min[o] || P[3 * k + o] > box.max[o])) continue
      const n = N[3 * k + axis]
      const m = Math.abs(n)
      if (m <= upright) walls++
      else if (m >= lean[0] && m <= lean[1]) {
        degs.push((Math.asin(m) * 180) / Math.PI)
        if (n < 0) down++
        else up++
      }
    }
  }
  return { walls, sloped: degs.length, deg: degs.length ? median(degs) : null, facing: down >= up ? -1 : 1 }
}

/** A draft read off the scan held to 30, 45 or 60° where within tol of one, as a designer drew it (snap.js's rule, wider: a scan's slope reads less sharply than a face). */
export function snapDraft(deg, tol = 1.5) {
  if (!Number.isFinite(deg)) return null
  const near = [15, 30, 45, 60, 75].find((s) => Math.abs(s - deg) <= tol)
  return near ?? Math.round(deg * 10) / 10
}

/**
 * A sketch's regions as an extrude picks them: by a point inside each
 * (reverse.feature.list gives one), so an edit of the sketch — its
 * dimensions — takes the same regions again; a key where no point was given.
 */
export function regionPicks(regions, keys) {
  const byKey = new Map((regions ?? []).map((r) => [r.key, r]))
  return keys.map((k) => {
    const at = byKey.get(k)?.inside
    return Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) ? { at } : k
  })
}

/**
 * A slab's extent along the axis, from its lower level to its upper, measured
 * from the plane its sketch lies on (origin o along the axis, its normal's
 * sign sg along it).
 */
export function slabExtent({ lo, hi, o, sg }) {
  const a = (lo - o) * sg
  const b = (hi - o) * sg
  return { kind: 'distance', from: Math.min(a, b), to: Math.max(a, b) }
}

const mm2 = (x) => Number(x.toFixed(2))

/**
 * A stacked part's levels as parameters (<axis>_level_1, … from the low end),
 * each slab's extent following the two it lies between: a level moved moves
 * both slabs that meet at it, and the two stay touching — rounded to 0.01 mm,
 * slab thicknesses of their own would open hairline gaps and the join come
 * apart. slabs: [{ feature, lo, hi, o, sg }], lo and hi among levels.
 */
export function levelParameterPlan({ axis, levels, slabs }) {
  const near = (h) => levels.findIndex((l) => Math.abs(l - h) < 1e-6)
  const used = new Set()
  const updates = []
  for (const s of slabs) {
    const i = near(s.lo)
    const j = near(s.hi)
    if (i < 0 || j < 0) continue
    used.add(i).add(j)
    // The plane's place in full (a number's shortest exact form): rounded, the two slabs at a level would miss each other by its rounding.
    const o = s.o < 0 ? `(${s.o})` : String(s.o)
    const lo = `${axis}_level_${i + 1}`
    const hi = `${axis}_level_${j + 1}`
    const exprs = s.sg >= 0 ? { 'extent.from': `${lo} - ${o}`, 'extent.to': `${hi} - ${o}` } : { 'extent.from': `${o} - ${hi}`, 'extent.to': `${o} - ${lo}` }
    updates.push({ feature: s.feature, set: { exprs } })
  }
  const parameters = [...used].sort((a, b) => a - b).map((i) => ({ name: `${axis}_level_${i + 1}`, expression: String(mm2(levels[i])), comment: `The part's ${i === 0 ? 'low end' : i === levels.length - 1 ? 'high end' : 'level'} along ${axis.toUpperCase()}, read off the scan's faces` }))
  return { parameters, updates }
}

/** The angles between two lines a snap may hold, besides parallel and square (AUDIT Q1). */
export const SNAP_ANGLES = [30, 45, 60, 120, 135, 150]

/** How near a face must be to square, parallel or a standard angle to be snapped to it, degrees (AUDIT Q1). */
export const SNAP_DEG = 0.5
/** How far off a short side may be and still be snapped, and how far its end may move for it, mm (snapPicks). */
export const SNAP_SHORT_DEG = 2
export const SNAP_SHORT_MM = 0.1
/** A side shorter than this is left as fitted past maxDeg, mm: a thin sheet's edge, squared slab by slab, leaves slivers where the slabs meet. */
export const SNAP_SHORTEST = 2
/** And one longer than this, mm: its direction is the fit's to tell, and moved slab by slab it parts their outlines. */
export const SNAP_LONGEST = 4

const SNAP_ORDER = { horizontal: 0, vertical: 0, perpendicular: 1, parallel: 1, angle: 2 }

/**
 * Of a sketch's candidates (reverse.sketch.candidates), the snaps a designer
 * would have drawn: a line level or upright (on the part's axes), two lines
 * square or parallel, or at a standard angle to each other, within maxDeg.
 * The part's axes first, then the pairs, then the angles; nearest first in each.
 */
export function snapPicks(candidates, { maxDeg = SNAP_DEG, angles = SNAP_ANGLES, held = [], lengths = null } = {}) {
  // A short side's direction is only as sure as its ends: 0.05 mm on a 3 mm side is a degree. One further off than
  // maxDeg is snapped where its ends would move no further than the tolerance the outline is held to.
  const short = (c) => {
    if (!lengths || c.kind === 'angle' || Math.abs(c.off) > SNAP_SHORT_DEG) return false
    const of = c.pieces.map((p) => lengths.get(p)).filter((l) => l > 0)
    return of.length === c.pieces.length && Math.min(...of) >= SNAP_SHORTEST && Math.min(...of) <= SNAP_LONGEST && Math.min(...of) * Math.sin((Math.abs(c.off) * Math.PI) / 180) <= SNAP_SHORT_MM
  }
  const sorted = (candidates ?? [])
    .filter((c) => c && c.kind in SNAP_ORDER && c.unit === 'deg' && Number.isFinite(c.off) && Array.isArray(c.constraints) && c.constraints.length && Array.isArray(c.pieces))
    .filter((c) => Math.abs(c.off) <= maxDeg || short(c))
    .filter((c) => c.kind !== 'angle' || angles.some((a) => Math.abs(a - c.nominal) < 1e-6))
    .sort((p, q) => SNAP_ORDER[p.kind] - SNAP_ORDER[q.kind] || Math.abs(p.off) - Math.abs(q.off))
  // A relation between lines whose directions the snaps before it already
  // tie together says nothing more, and held twice the solve may refuse it:
  // lines joined into one group of directions, the part's axes one of them.
  const parent = new Map()
  const root = (x) => {
    if (!parent.has(x)) parent.set(x, x)
    return parent.get(x) === x ? x : root(parent.get(x))
  }
  // The relations the sketch holds already (held: its constraints) tie their lines' directions first.
  for (const c of held ?? []) {
    const [a, b] = c?.kind === 'horizontal' || c?.kind === 'vertical' ? [c.entity, 'axes'] : ['parallel', 'perpendicular', 'angle'].includes(c?.kind) ? [c.a, c.b] : []
    if (a !== undefined && b !== undefined) parent.set(root(a), root(b))
  }
  const out = []
  for (const c of sorted) {
    const [a, b] = c.kind === 'horizontal' || c.kind === 'vertical' ? [c.pieces[0], 'axes'] : c.pieces
    if (b === undefined || root(a) === root(b)) continue
    parent.set(root(a), root(b))
    out.push(c)
  }
  return out
}

/** How a snap is said: "square to the axes", "parallel", "at 45°". */
export function snapWords(c) {
  if (c.kind === 'horizontal' || c.kind === 'vertical') return 'on the part’s axes'
  if (c.kind === 'perpendicular') return 'square'
  if (c.kind === 'parallel') return 'parallel'
  return `at ${c.nominal}°`
}

/** The snaps said in a line: "5 faces snapped (3 on the part's axes, 2 at 45°), by 0.15° at most, moving the outline 0.02 mm at most". */
export function snapSummary(snaps) {
  if (!snaps?.length) return ''
  const by = new Map()
  for (const s of snaps) by.set(s.words, (by.get(s.words) ?? 0) + 1)
  const most = Math.max(...snaps.map((s) => s.offDeg))
  const moved = Math.max(0, ...snaps.map((s) => s.movedMm ?? 0))
  return `${snaps.length} face${snaps.length === 1 ? '' : 's'} snapped (${[...by].map(([w, n]) => `${n} ${w}`).join(', ')}), by ${Math.round(most * 1000) / 1000}° at most, moving the outline ${Math.round(moved * 1000) / 1000} mm at most`
}

/** Under this share of the scan within ±T, the best of the profiles, or of them combined, says the part is beyond the built-in route. */
export const ROUTE_REACH = 20

/** Combinations tried where the best single profile fits under ROUTE_REACH: each costs a minute or two on a large scan. */
const COMBOS_POOR = 4

/**
 * The combinations of the route's bodies worth reading against the scan,
 * given the single ones tried ([{ axis, withinT }], best first): each pair
 * of extruded profiles and all three, joined and intersected; the revolve,
 * when it is the best, trimmed by each extruded one. A combination's surface
 * is made of its bodies' own, so it fits no more of the scan than they do
 * together: where the best single profile fits under reach % (poor), only
 * those that could come to reach are given, the few most likely first, and
 * none of a part of teeth, ribs or cast shapes, whose profiles fit next to
 * nothing (a gear's best 2.7 %).
 */
export function profileCombos(tried, { reach = ROUTE_REACH } = {}) {
  if (!tried.length) return { combos: [], poor: false }
  const keys = tried.map((t) => t.axis)
  // The mid-section profiles ('x', 'y', 'z'); the levels (AUDIT Q5) have keys of their own: 'z levels'.
  const axes = keys.filter((x) => x.length === 1)
  const combos = []
  for (let i = 0; i < axes.length; i++) for (let j = i + 1; j < axes.length; j++) for (const op of ['join', 'intersect']) combos.push({ op, axes: [axes[i], axes[j]] })
  if (axes.length === 3) for (const op of ['join', 'intersect']) combos.push({ op, axes: [...axes] })
  if (tried[0].axis === 'turned') for (const x of axes) combos.push({ op: 'intersect', axes: ['turned', x] })
  // A part's levels along one axis trimmed by the mid-section profile across
  // another: a stacked plate whose edges are chamfered seen from the side.
  for (const l of keys.filter((x) => x.endsWith(' levels'))) for (const x of axes.filter((x) => x !== l[0])) combos.push({ op: 'intersect', axes: [l, x] })
  if (tried[0].withinT >= reach) return { combos, poor: false }
  const fits = new Map(tried.map((t) => [t.axis, Math.max(0, t.withinT)]))
  const most = (c) => c.axes.reduce((n, x) => n + fits.get(x), 0)
  return { combos: combos.filter((c) => most(c) >= reach).sort((p, q) => most(q) - most(p)).slice(0, COMBOS_POOR), poor: true }
}
