// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A clamp joined to the part (CLEANUP.md K75). A clamp, a block or a stop set
// against the part is one piece with it wherever it touches, so the pieces'
// rules (clusters.js) keep it as part of the part, and the item's click
// (item.js, K64) cuts nothing off it: it ends in no open edge. Here it is
// found by its own shape:
//
// - a box standing on the base: a flat top facing up, and walls facing out
//   that run from the top down to the base on two sides at least;
// - against the part: every other side of it meets the part, at the crease
//   where the part's surface turns into it;
// - sharing no face with the part: none of its walls goes on past it, in its
//   plane, into the part. Two halves of one part (an L bracket's foot and its
//   upright) share their side faces; a block set against a part does not;
// - smaller than the part.
//
// A part's own foot can be such a box (K64 tried "it stands on the base" and
// dropped it), so shape alone is not enough to cut: it is taken only where the
// scan tells it apart as well, by its colour, or by its scatter or its
// spacing (another material). Otherwise it is kept and said as unsure, with a
// place (selfcheck.js).

import { gridFor, localFits, spacingOf } from './grid.js'
import { components } from './clusters.js'

/** The part's points judged at most: an even pick. */
const SAMPLE = 80000
/** A top: its normal within about 18° of up. A wall: its normal within about 17° of level, facing out. */
const TOP_COS = 0.95
const WALL_UP = 0.3
const WALL_OUT = 0.8
/** A top this many points at least, as wide as this at least (mm, and spacings). */
const TOP_LEAST = 40
const SIDE_MM = 3
const SIDE_SPACINGS = 6
/** A top no lower than this over the base (mm, and spacings): a flat part's own face is not one. */
const TOP_HEIGHT_MM = 3
/** A top this full at least, of its rectangle in cells two spacings wide: a box's, not an L's or a ring's. */
const TOP_FULL = 0.8
/** A wall: this share of its side's rectangle (along, up) covered. */
const WALL_COVER = 0.6
/** A face goes on past the box when this share of its points at least (and 20) lies past it in its plane. */
const SHARED = 0.15
/** Of the box's points, this share at least on its top and walls. */
const BOXED = 0.85
/** A fixture is this share of the piece at most. */
const MOST_SHARE = 0.4
/** Told apart: colours this far apart (0–441), or a scatter or spacing this many times the part's. */
const COLOUR_APART = 60
const SCATTER_APART = 2
const SPACING_APART = 1.5

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Two unit vectors square to n and to each other. */
function inPlane(n) {
  const ref = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  let u = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]]
  const l = Math.hypot(...u)
  u = u.map((x) => x / l)
  return [u, [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]]
}

/** The value at share q of sorted numbers. */
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))]

/** The median of numbers (a copy sorted). */
function median(values) {
  const s = Float64Array.from(values).sort()
  return s.length ? at(s, 0.5) : 0
}

/**
 * The part's points (piece 0 of pieces), an even pick of at most SAMPLE, as a cloud of their own with unit normals:
 * the cloud's, or fitted where it has none (turned to face up, or away from the pick's middle).
 */
function pickPart(cloud, pieces) {
  const { labels } = pieces
  let m = 0
  for (let i = 0; i < cloud.count; i++) if (labels[i] === 0) m++
  const step = Math.max(1, Math.ceil(m / SAMPLE))
  const idx = []
  let seen = 0
  for (let i = 0; i < cloud.count; i++) if (labels[i] === 0 && seen++ % step === 0) idx.push(i)
  const n = idx.length
  const positions = new Float32Array(3 * n)
  const colors = cloud.colors ? new Float32Array(3 * n) : null
  for (let j = 0; j < n; j++) {
    const i = idx[j]
    for (let a = 0; a < 3; a++) {
      positions[3 * j + a] = cloud.positions[3 * i + a]
      if (colors) colors[3 * j + a] = cloud.colors[3 * i + a]
    }
  }
  const sub = { positions, count: n, colors, idx }
  const sp = spacingOf(positions, n)
  const fits = localFits(sub, gridFor(sub, sp), 12)
  const normals = new Float32Array(3 * n)
  const mid = [0, 0, 0]
  for (let j = 0; j < n; j++) for (let a = 0; a < 3; a++) mid[a] += positions[3 * j + a] / n
  const up = (pieces.base ?? pieces.tableApart).normal
  for (let j = 0; j < n; j++) {
    let v
    if (cloud.normals) {
      const i = idx[j]
      v = [cloud.normals[3 * i], cloud.normals[3 * i + 1], cloud.normals[3 * i + 2]]
    } else {
      v = [fits.normals[3 * j], fits.normals[3 * j + 1], fits.normals[3 * j + 2]]
      const p = [positions[3 * j] - mid[0], positions[3 * j + 1] - mid[1], positions[3 * j + 2] - mid[2]]
      const level = Math.abs(dot(v, up)) >= TOP_COS
      if ((level ? dot(v, up) : dot(v, p)) < 0) v = v.map((x) => -x)
    }
    const l = Math.hypot(...v) || 1
    for (let a = 0; a < 3; a++) normals[3 * j + a] = v[a] / l
  }
  return { ...sub, normals, spacing: sp, scatter: fits.scatter, meanDist: fits.meanDist }
}

/**
 * The blocks standing on the base against the part, one piece with it (see above): [{ at (a point on its top, [x, y,
 * z]), share (of the part's piece, its points), points (about, of the cloud), sure (0–1), apart: [why told apart:
 * 'colour' | 'scatter' | 'spacing'], cut (true where it is told apart and so taken), selection (the box, as a
 * select.js selection: what a delete step takes), sides: { free, contact } }], the surest first. pieces:
 * clusters.js scorePieces of the cloud. None without a base (or a table apart). why: an array that collects each top
 * looked at.
 */
export function joinedFixtures(cloud, pieces, { why = null } = {}) {
  // The base, or the table found apart from the part (clusters.js tableApart): what a fixture stands on.
  const base = pieces?.base ?? pieces?.tableApart
  if (!base || !pieces.pieces?.length || pieces.pieces[0].count < 200) return []
  const s = pickPart(cloud, pieces)
  const n = s.count
  const P = s.positions
  const N = s.normals
  const sp = Math.max(s.spacing, pieces.spacing || 0, 0.05)
  const up = base.normal
  const d0 = dot(up, base.point)
  const [u, v] = inPlane(up)
  const h = new Float32Array(n)
  const pu = new Float32Array(n)
  const pv = new Float32Array(n)
  const nu = new Float32Array(n)
  for (let j = 0; j < n; j++) {
    const p = [P[3 * j], P[3 * j + 1], P[3 * j + 2]]
    h[j] = dot(up, p) - d0
    pu[j] = dot(u, p)
    pv[j] = dot(v, p)
    nu[j] = N[3 * j] * up[0] + N[3 * j + 1] * up[1] + N[3 * j + 2] * up[2]
  }
  /** A point of the pick along a direction. */
  const along3 = (o, j) => o[0] * P[3 * j] + o[1] * P[3 * j + 1] + o[2] * P[3 * j + 2]
  const tol = Math.max(2 * sp, 0.4)
  const wtol = Math.max(3 * sp, 1)
  const reach = Math.max(2, 4 * sp)
  // The tops: points facing up, over the base, in patches joined within a few spacings.
  const topOnly = new Uint8Array(n)
  let tops = 0
  for (let j = 0; j < n; j++) if (nu[j] >= TOP_COS && h[j] >= Math.max(TOP_HEIGHT_MM, 4 * sp)) {
    topOnly[j] = 1
    tops++
  }
  if (tops < TOP_LEAST) return []
  const comp = components(s, 3 * sp, topOnly)
  const lists = comp.sizes.map(() => [])
  for (let j = 0; j < n; j++) if (comp.labels[j] >= 0 && comp.sizes[comp.labels[j]] >= TOP_LEAST) lists[comp.labels[j]].push(j)
  const found = []
  for (const list of lists) {
    if (list.length < TOP_LEAST) continue
    const f = boxOn(list)
    if (f) found.push(f)
  }
  // Two tops of one box (a step in it) are one: the surer kept.
  found.sort((a, b) => b.sure - a.sure || b.share - a.share)
  return found.filter((f, k) => !found.slice(0, k).some((g) => Math.hypot(f.at[0] - g.at[0], f.at[1] - g.at[1], f.at[2] - g.at[2]) < 1e-6 || g.inside(f.at))).map(({ inside, ...f }) => f)

  /** The box under one top (a list of the pick's points), or null where it is not one standing against the part. */
  function boxOn(list) {
    const hs = Float64Array.from(list.map((j) => h[j])).sort()
    const H = at(hs, 0.5)
    const note = { points: list.length, height: +H.toFixed(2) }
    why?.push(note)
    if (at(hs, 0.95) - at(hs, 0.05) > 2 * tol) return (note.no = 'not flat'), null
    // The top's rectangle, along its own axes on the base.
    let mu = 0
    let mv = 0
    for (const j of list) {
      mu += pu[j]
      mv += pv[j]
    }
    mu /= list.length
    mv /= list.length
    let cuu = 0
    let cuv = 0
    let cvv = 0
    for (const j of list) {
      const a = pu[j] - mu
      const b = pv[j] - mv
      cuu += a * a
      cuv += a * b
      cvv += b * b
    }
    // Its axes: the spread's own, turned th from (u, v).
    const th = 0.5 * Math.atan2(2 * cuv, cuu - cvv)
    const axes = [
      [0, 1, 2].map((k) => Math.cos(th) * u[k] + Math.sin(th) * v[k]),
      [0, 1, 2].map((k) => -Math.sin(th) * u[k] + Math.cos(th) * v[k]),
    ]
    const ext = axes.map((a) => {
      const vals = Float64Array.from(list.map((j) => P[3 * j] * a[0] + P[3 * j + 1] * a[1] + P[3 * j + 2] * a[2])).sort()
      return [at(vals, 0.01), at(vals, 0.99)]
    })
    const dims = ext.map(([lo, hi]) => hi - lo)
    note.dims = dims.map((x) => +x.toFixed(1))
    if (Math.min(...dims) < Math.max(SIDE_MM, SIDE_SPACINGS * sp)) return (note.no = 'narrow'), null
    // A box's top fills its rectangle.
    const cell = 2 * sp
    const gw = Math.max(1, Math.ceil(dims[0] / cell))
    const gh = Math.max(1, Math.ceil(dims[1] / cell))
    const occ = new Uint8Array(gw * gh)
    for (const j of list) {
      const a = Math.floor((along3(axes[0], j) - ext[0][0]) / cell)
      const b = Math.floor((along3(axes[1], j) - ext[1][0]) / cell)
      if (a >= 0 && a < gw && b >= 0 && b < gh) occ[a * gh + b] = 1
    }
    let filled = 0
    for (const x of occ) filled += x
    const full = filled / occ.length
    note.full = +full.toFixed(2)
    if (full < TOP_FULL) return (note.no = 'not a rectangle'), null
    // The four sides: outward o, at o·p = e, running along the other axis over [t0, t1].
    const sides = []
    for (let a = 0; a < 2; a++) for (const sign of [-1, 1]) {
      const o = axes[a].map((x) => x * sign)
      const t = axes[1 - a]
      sides.push({ o, e: sign > 0 ? ext[a][1] : -ext[a][0], t, t0: ext[1 - a][0], t1: ext[1 - a][1] })
    }
    const bins = (len) => Math.max(3, Math.round(len / (2 * sp)))
    const hb = bins(H)
    for (const side of sides) {
      const { o, e, t, t0, t1 } = side
      const tb = bins(t1 - t0)
      const cover = new Uint8Array(tb * hb)
      let wall = 0
      let past = 0
      let low = Infinity
      let contact = 0
      for (let j = 0; j < n; j++) {
        if (h[j] < -tol) continue
        const off = along3(o, j) - e
        const along = along3(t, j)
        const out = N[3 * j] * o[0] + N[3 * j + 1] * o[1] + N[3 * j + 2] * o[2]
        const facing = Math.abs(nu[j]) < WALL_UP && out >= WALL_OUT
        if (h[j] > H + tol) {
          // Its wall's plane going on up past its top: a face of something taller (an L's side runs up its upright).
          if (facing && Math.abs(off) <= wtol && h[j] > H + tol + reach) past++
          // The part's own face over a low box, looking in at it.
          else if (out <= -WALL_OUT && Math.abs(off) <= wtol && along >= t0 && along <= t1) contact++
          continue
        }
        if (facing && Math.abs(off) <= wtol) {
          if (along >= t0 - wtol && along <= t1 + wtol) {
            wall++
            low = Math.min(low, h[j])
            const bi = Math.min(tb - 1, Math.max(0, Math.floor(((along - t0) / (t1 - t0)) * tb)))
            const bj = Math.min(hb - 1, Math.max(0, Math.floor((h[j] / H) * hb)))
            cover[bi * hb + bj] = 1
          } else if (along < t0 - reach || along > t1 + reach) past++
        } else if (along >= t0 && along <= t1) {
          // The part beside it: just past the side, or its own face pressed against the side, looking in.
          if (off > wtol / 2 && off <= wtol / 2 + reach) contact++
          else if (Math.abs(off) <= wtol && out <= -WALL_OUT) contact++
        }
      }
      let covered = 0
      for (const c of cover) covered += c
      side.cover = covered / cover.length
      side.low = low
      side.shared = past >= Math.max(20, SHARED * wall)
      side.free = side.cover >= WALL_COVER && low <= Math.max(2, 4 * sp) && !side.shared
      side.contact = !side.free && contact >= 20
    }
    note.sides = sides.map((x) => ({ cover: +x.cover.toFixed(2), low: Number.isFinite(x.low) ? +x.low.toFixed(1) : null, shared: x.shared, free: x.free, contact: x.contact }))
    const free = sides.filter((x) => x.free).length
    const contact = sides.filter((x) => x.contact).length
    if (sides.some((x) => x.shared)) return (note.no = 'a face shared with the rest'), null
    if (free < 2) return (note.no = 'stands on the base on fewer than two sides'), null
    if (!contact) return (note.no = 'against nothing'), null
    if (free + contact < 4) return (note.no = 'a side open'), null
    // The box: under its top, inside its free walls, short of the part at the sides it meets it.
    const cut = Math.max(0.3 * sp, 0.15)
    const limit = sides.map((x) => (x.free ? x.e + wtol : x.e - cut))
    const inBox = (p, hh) => hh <= H + tol && hh >= -tol && sides.every((x, k) => dot(x.o, p) <= limit[k])
    let boxed = 0
    let on = 0
    const inside = []
    for (let j = 0; j < n; j++) {
      if (h[j] > H + tol || h[j] < -tol) continue
      const offs = sides.map((x) => along3(x.o, j))
      if (offs.some((x, k) => x > limit[k])) continue
      inside.push(j)
      // Judged away from the sides it meets the part at: the part's own face there is pressed against it.
      if (sides.some((x, k) => x.contact && offs[k] > limit[k] - wtol)) continue
      boxed++
      if (nu[j] >= TOP_COS && Math.abs(h[j] - H) <= tol) on++
      else if (Math.abs(nu[j]) < WALL_UP && sides.some((x, k) => x.free && Math.abs(offs[k] - x.e) <= wtol && N[3 * j] * x.o[0] + N[3 * j + 1] * x.o[1] + N[3 * j + 2] * x.o[2] >= WALL_OUT)) on++
    }
    const share = inside.length / n
    note.boxed = boxed ? +(on / boxed).toFixed(3) : 0
    note.share = +share.toFixed(3)
    if (!boxed || on / boxed < BOXED) return (note.no = 'not a box'), null
    if (share > MOST_SHARE) return (note.no = 'as large as the part'), null
    // Told apart by the scan: its colour, its scatter, its spacing, against the rest of the piece.
    const isIn = new Uint8Array(n)
    for (const j of inside) isIn[j] = 1
    const apart = []
    const rest = []
    for (let j = 0; j < n; j++) if (!isIn[j]) rest.push(j)
    if (s.colors && rest.length) {
      const mean = (ids) => {
        const m = [0, 0, 0]
        for (const j of ids) for (let a = 0; a < 3; a++) m[a] += s.colors[3 * j + a]
        return m.map((x) => x / ids.length)
      }
      const a = mean(inside)
      const b = mean(rest)
      // The cloud's colours are bytes, 0–255.
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      note.colour = +dist.toFixed(1)
      if (dist >= COLOUR_APART) apart.push('colour')
    }
    const ratio = (arr) => {
      const x = median(inside.map((j) => arr[j]))
      const y = median(rest.map((j) => arr[j]))
      return x > 0 && y > 0 ? Math.max(x / y, y / x) : 1
    }
    note.scatter = +ratio(s.scatter).toFixed(2)
    note.spacing = +ratio(s.meanDist).toFixed(2)
    if (note.scatter >= SCATTER_APART) apart.push('scatter')
    if (note.spacing >= SPACING_APART) apart.push('spacing')
    note.apart = apart
    // Where to mark it: the top's point nearest its middle.
    const mid = [0, 0, 0]
    for (const j of list) for (let a = 0; a < 3; a++) mid[a] += P[3 * j + a] / list.length
    let best = list[0]
    let bd = Infinity
    for (const j of list) {
      const d = (P[3 * j] - mid[0]) ** 2 + (P[3 * j + 1] - mid[1]) ** 2 + (P[3 * j + 2] - mid[2]) ** 2
      if (d < bd) {
        bd = d
        best = j
      }
    }
    // The selection: the side of each plane the box is on (select.js keeps the side the normal points to).
    const planeAt = (normal, height) => ({ kind: 'plane', point: [0, 1, 2].map((a) => +(base.point[a] + up[a] * height).toFixed(4)), normal: normal.map((x) => +x.toFixed(6)) })
    const parts = [planeAt(up.map((x) => -x), H + tol), planeAt(up, -tol)]
    sides.forEach((x, k) => {
      // A point on the plane o·p = limit: the base's point moved along o.
      const shift = limit[k] - dot(x.o, base.point)
      parts.push({ kind: 'plane', point: [0, 1, 2].map((a) => +(base.point[a] + x.o[a] * shift).toFixed(4)), normal: x.o.map((y) => +(-y).toFixed(6)) })
    })
    const sure = Math.min(0.95, 0.5 + 0.1 * (free - 2) + 0.15 * apart.length + 0.1 * Math.min(1, (on / boxed - BOXED) / (1 - BOXED)))
    return {
      at: [0, 1, 2].map((a) => +P[3 * best + a].toFixed(2)),
      share: +share.toFixed(4),
      points: Math.round(share * pieces.pieces[0].count),
      sure: +sure.toFixed(2),
      apart,
      cut: apart.length > 0,
      selection: { kind: 'many', op: 'and', parts },
      sides: { free, contact },
      inside: (q) => {
        const hh = dot(up, q) - d0
        return inBox(q, hh)
      },
    }
  }
}

/** The points of a cloud inside any of the fixtures (joinedFixtures' selections, read here without select.js): a byte a point. */
export function fixtureMask(cloud, fixtures) {
  const mask = new Uint8Array(cloud.count)
  if (!fixtures.length) return mask
  const P = cloud.positions
  for (const f of fixtures) {
    const planes = f.selection.parts.map((p) => ({ n: p.normal, d: dot(p.normal, p.point) }))
    for (let i = 0; i < cloud.count; i++) {
      if (mask[i]) continue
      const x = P[3 * i]
      const y = P[3 * i + 1]
      const z = P[3 * i + 2]
      if (planes.every((p) => p.n[0] * x + p.n[1] * y + p.n[2] * z - p.d > 0)) mask[i] = 1
    }
  }
  return mask
}

