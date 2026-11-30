// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A bent sheet's flat pattern (ROADMAP A4): the blank a press brake folds into
// the part, with its bend lines, as a DXF to cut. The section the cutter DXF
// takes (sections.js) is only true of a part cut straight through; a bracket
// bent from flat needs its skin laid out.
//
// Found in three readings. The bends come off the scan's faces (regions.js):
// a bend is a round face — its outer skin a boss, its inner a bore, one of the
// two at least found by the segmenting (the inner, a radius of a thickness or
// so, often comes out as facets) — with two flat faces tangent to it at
// different turns round its axis: the flanges either side. Their turn apart is
// the bend's angle. The engine lays one skin out flat (mesh.flatten, its region
// the skin grown from a point on the largest flange across the bends), and
// places points of the scan on that pattern (mesh.pattern_points): points
// along the middle of each bend's round, on the outer skin and on the inner —
// whichever lie on the skin laid out land on one straight line, the bend line.
// The pattern's outline and holes are its own DXF (mesh.export_pattern).
//
// The skin is longer or shorter than the blank at each bend: the outer skin's
// arc is θ(r + t), the inner's θr, the blank's θ(r + K t) with K the K-factor.
// Where the bend lines are parallel the pattern is corrected to the blank —
// each bend's band on the pattern pressed or stretched to its neutral length,
// what lies beyond moved with it. Bends at angles to each other are corrected
// one by one from the flange the skin was grown from: each bend's band pressed
// or stretched to its neutral length, what lies past it — the far side of its
// line, reached from that flange across it — moved square to it.

import fs from 'node:fs'
import path from 'node:path'

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const sub = (a, b) => a.map((x, i) => x - b[i])
const add = (a, b) => a.map((x, i) => x + b[i])
const mul = (a, k) => a.map((x) => x * k)
const len = (a) => Math.sqrt(dot(a, a))
const unit = (a) => {
  const l = len(a ?? [])
  return l > 1e-12 ? mul(a, 1 / l) : null
}
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d
const DEG = 180 / Math.PI

/** A flange's normal lies square to the bend's axis within this (its cosine). */
const SQUARE_COS = 0.05
/** Two flanges' turns round the axis closer than this are one, degrees. */
const SAME_TURN_DEG = 5
/** A bend turns at least this much, degrees; a hem (folded flat back) is not laid out. */
const MIN_BEND_DEG = 5
const MAX_BEND_DEG = 175
/** Bend lines within this of parallel are corrected together, degrees. */
const PARALLEL_DEG = 1
/** Points along each bend's round, for its line on the pattern. */
export const BEND_SAMPLES = 21

/**
 * The K-factor for a bend of inside radius ri in a sheet t thick: DIN 6935's
 * rule of thumb, k = 0.65 + 0.5 lg(ri / t), held to 0.5–1 (1 from ri = 5 t),
 * and K = k / 2 — 0.33 at ri = t, 0.40 at 2 t, 0.5 from 5 t.
 */
export function kFactor(ri, t) {
  if (!(t > 0)) return 0.5
  const ratio = Math.max(ri, 1e-6) / t
  const k = ratio >= 5 ? 1 : 0.65 + 0.5 * Math.log10(ratio)
  return round(Math.min(1, Math.max(0.5, k)) / 2, 3)
}

function inBox(p, box, grow) {
  return box && [0, 1, 2].every((i) => p[i] >= box.min[i] - grow && p[i] <= box.max[i] + grow)
}

/**
 * The bends of a sheet t thick, from the faces kept (regions.js regionsOf):
 * [{ id, axis, centre, ro, ri, angleDeg, mid, span: [s0, s1], faces }] — mid
 * the direction from the axis to the middle of the bend's round, span its
 * reach along the axis from centre. A round with fewer than two flanges
 * tangent to it at different turns is not a bend (a bore, a boss, a rolled
 * edge).
 */
export function sheetBends(regions, t, { noise = 0.02 } = {}) {
  if (!(t > 0)) return []
  const tolD = Math.max(0.2, 0.1 * t + 3 * noise)
  const found = []
  for (const r of regions?.rounds ?? []) {
    const a = unit(r.axis)
    if (!a || !(r.radius > 0) || !Array.isArray(r.centre)) continue
    const ro = r.side === 'bore' ? r.radius + t : r.radius
    const ri = ro - t
    if (!(ri > -tolD)) continue
    // The flat faces tangent to the round: an outer flange's plane lies ro out from the axis, facing away from it; an inner one's ri, facing it.
    const turns = []
    for (const f of regions?.faces ?? []) {
      const n = unit(f.normal)
      if (!n || Math.abs(dot(n, a)) > SQUARE_COS || !Array.isArray(f.point)) continue
      const d = dot(sub(f.point, r.centre), n)
      const outer = Math.abs(d - ro) <= tolD
      const inner = !outer && ri > tolD && Math.abs(d + ri) <= tolD
      if (!outer && !inner) continue
      const m = outer ? n : mul(n, -1)
      // Where the face would meet the round, there or near.
      if (!inBox(add(r.centre, mul(m, outer ? ro : ri)), f.box, 1 + tolD)) continue
      turns.push({ m, face: f.id, area: f.area ?? 0, outer })
    }
    // The flanges' turns round the axis, one each.
    const groups = []
    for (const x of turns.sort((p, q) => q.area - p.area)) {
      const g = groups.find((y) => dot(y.m, x.m) > Math.cos(SAME_TURN_DEG / DEG))
      if (g) g.faces.push(x)
      else groups.push({ m: x.m, faces: [x] })
    }
    if (groups.length < 2) continue
    let best = null
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const turn = Math.acos(Math.max(-1, Math.min(1, dot(groups[i].m, groups[j].m)))) * DEG
        if (!best || turn > best.turn) best = { turn, g: [groups[i], groups[j]] }
      }
    }
    if (best.turn < MIN_BEND_DEG || best.turn > MAX_BEND_DEG) continue
    const mid = unit(add(best.g[0].m, best.g[1].m))
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0, 1, 2].map((i) => ((k >> i) & 1 ? r.box.max[i] : r.box.min[i])))
    const along = corners.map((p) => dot(sub(p, r.centre), a))
    found.push({
      id: r.id,
      axis: a.map((x) => round(x, 4)),
      centre: r.centre,
      ro: round(ro),
      ri: round(Math.max(0, ri)),
      angleDeg: round(best.turn, 2),
      mid: mid.map((x) => round(x, 5)),
      span: [round(Math.min(...along)), round(Math.max(...along))],
      flanges: best.g.map((g) => ({ turn: g.m.map((x) => round(x, 4)), faces: g.faces.map((x) => ({ id: x.face, outer: x.outer, area: x.area })) })),
      area: r.area ?? 0,
    })
  }
  // A bend whose outer and inner rounds were both found is one bend: the larger kept.
  const out = []
  for (const b of found.sort((p, q) => q.area - p.area)) {
    const same = out.find((o) => Math.abs(dot(o.axis, b.axis)) > 0.995 && len(sub(sub(b.centre, o.centre), mul(o.axis, dot(sub(b.centre, o.centre), o.axis)))) < 0.5 + 0.2 * t)
    if (!same) out.push(b)
  }
  return out.map((b, i) => ({ ...b, n: i + 1 }))
}

/**
 * Where to grow the skin from: points on the largest flange of any bend, its
 * outer skin first — its middle, then halfway to each corner of its box, on
 * its plane (the middle may fall in a hole). [{ at, face, area }].
 */
export function skinSeeds(regions, bends) {
  const faces = new Map((regions?.faces ?? []).map((f) => [f.id, f]))
  const touching = new Map()
  for (const b of bends) for (const g of b.flanges) for (const x of g.faces) if (!touching.has(x.id) || x.outer) touching.set(x.id, x.outer)
  const ranked = [...touching.entries()].map(([id, outer]) => ({ f: faces.get(id), outer })).filter((x) => x.f)
  ranked.sort((p, q) => Number(q.outer) - Number(p.outer) || q.f.area - p.f.area)
  const seeds = []
  for (const { f } of ranked.slice(0, 2)) {
    const n = unit(f.normal)
    const onPlane = (q) => sub(q, mul(n, dot(sub(q, f.point), n)))
    const middle = mul(add(f.box.min, f.box.max), 0.5)
    const size = sub(f.box.max, f.box.min)
    // The face's two widest ways across its box.
    const [u, v] = [0, 1, 2].sort((p, q) => size[q] - size[p])
    const quarter = [0, 1, 2, 3].map((k) => {
      const q = [...middle]
      q[u] += (k & 1 ? 1 : -1) * 0.25 * size[u]
      q[v] += (k & 2 ? 1 : -1) * 0.25 * size[v]
      return onPlane(q)
    })
    for (const at of [f.point, ...quarter]) seeds.push({ at: at.map((x) => round(x, 4)), face: f.id, area: f.area })
  }
  return seeds
}

/** Points along the middle of a bend's round, on its outer skin and its inner, a third of a millimetre in from its ends. */
export function bendSamples(bend, count = BEND_SAMPLES) {
  const inset = Math.min(0.3, (bend.span[1] - bend.span[0]) / 4)
  const s0 = bend.span[0] + inset
  const s1 = bend.span[1] - inset
  const at = (r) => Array.from({ length: count }, (_, k) => add(add(bend.centre, mul(bend.mid, r)), mul(bend.axis, s0 + ((s1 - s0) * k) / (count - 1))).map((x) => round(x, 4)))
  return { outer: at(bend.ro), inner: at(bend.ri) }
}

/**
 * A line through points on the pattern (mesh.pattern_points' answer), those
 * within reach of the sheet: { a, b, dir, straight, off, count } — a and b its
 * ends, straight the most a point lies off it, off the mean distance the
 * points lay from the skin. Null with fewer than three.
 */
export function lineOn(placed, reach) {
  const pts = (placed ?? []).filter((p) => Array.isArray(p?.uv) && p.off <= reach)
  if (pts.length < 3) return null
  const uv = pts.map((p) => p.uv)
  const c = mul(uv.reduce(add, [0, 0]), 1 / uv.length)
  let [sxx, sxy, syy] = [0, 0, 0]
  for (const p of uv) {
    const d = sub(p, c)
    sxx += d[0] * d[0]
    sxy += d[0] * d[1]
    syy += d[1] * d[1]
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const dir = [Math.cos(angle), Math.sin(angle)]
  const along = uv.map((p) => dot(sub(p, c), dir))
  const across = uv.map((p) => Math.abs(dot(sub(p, c), [-dir[1], dir[0]])))
  return {
    a: add(c, mul(dir, Math.min(...along))).map((x) => round(x, 4)),
    b: add(c, mul(dir, Math.max(...along))).map((x) => round(x, 4)),
    dir: dir.map((x) => round(x, 6)),
    straight: round(Math.max(...across), 4),
    off: round(pts.reduce((s, p) => s + p.off, 0) / pts.length, 4),
    count: pts.length,
  }
}

/**
 * Which skin a bend was laid out on, and its line: the outer skin's points and
 * the inner's placed, the set lying nearer the skin taken. { skin, line } or null.
 */
export function bendLine(outerPlaced, innerPlaced, reach) {
  const o = lineOn(outerPlaced, reach)
  const i = lineOn(innerPlaced, reach)
  if (!o && !i) return null
  if (o && (!i || o.off <= i.off)) return { skin: 'outer', line: o }
  return { skin: 'inner', line: i }
}

/** The closed LWPOLYLINEs of a DXF (mesh.export_pattern's), as loops of [x, y]. */
export function dxfLoops(text) {
  const lines = String(text).split(/\r?\n/)
  const loops = []
  let cur = null
  let x = null
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim()
    const value = lines[i + 1].trim()
    if (code === '0') {
      if (cur?.closed && cur.pts.length >= 3) loops.push(cur.pts)
      cur = value === 'LWPOLYLINE' ? { pts: [], closed: false } : null
      continue
    }
    if (!cur) continue
    if (code === '70') cur.closed = (Number(value) & 1) === 1
    else if (code === '10') x = Number(value)
    else if (code === '20' && x !== null) {
      cur.pts.push([x, Number(value)])
      x = null
    }
  }
  if (cur?.closed && cur.pts.length >= 3) loops.push(cur.pts)
  return loops
}

/** A loop's area (shoelace, sign dropped). */
export function loopArea(pts) {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1])
  return Math.abs(a) / 2
}

/**
 * The blank from the skin's pattern: each bend's band on the pattern — its
 * arc on the skin laid out, θ(ro) or θ(ri), centred on its line — pressed or
 * stretched to θ(ri + K t), and everything beyond it moved by the difference.
 * bends: [{ line, skin, angleDeg, ro, ri, K }]. Bend lines parallel to each
 * other are corrected in one sweep across them; bends at angles to each other
 * need base, a point on the pattern on the flange the skin was grown from
 * (null without it, see angledBlank). Returns { loops, lines } — lines the
 * bend lines where they now lie.
 */
export function blankOf(loops, bends, t, { base = null } = {}) {
  if (!bends.length) return { loops, lines: [] }
  const d0 = bends[0].line.dir
  if (!bends.every((b) => Math.abs(d0[0] * b.line.dir[1] - d0[1] * b.line.dir[0]) <= Math.sin(PARALLEL_DEG / DEG))) return base ? angledBlank(loops, bends, t, base) : null
  const across = [-d0[1], d0[0]]
  let pts = loops.map((l) => l.map((p) => [...p]))
  let lines = bends.map((b) => [[...b.line.a], [...b.line.b]])
  const order = bends.map((b, i) => ({ i, at: dot(b.line.a, across) })).sort((p, q) => p.at - q.at)
  for (const { i } of order) {
    const b = bends[i]
    const { w, wb } = bandOf(b, t)
    const c = (dot(lines[i][0], across) + dot(lines[i][1], across)) / 2
    const move = (p) => {
      const s = dot(p, across) - c
      const to = Math.abs(s) <= w / 2 ? (w > 0 ? (s * wb) / w : 0) : s - Math.sign(s) * ((w - wb) / 2)
      return add(p, mul(across, to - s))
    }
    pts = pts.map((l) => l.map(move))
    lines = lines.map((l) => l.map(move))
  }
  return firstQuadrant(pts, lines)
}

/** A bend's band on the skin laid out, w, and on the blank, wb: θ(ro) or θ(ri), and θ(ri + K t). */
function bandOf(b, t) {
  const theta = b.angleDeg / DEG
  return { w: theta * (b.skin === 'outer' ? b.ro : b.ri), wb: theta * (b.ri + b.K * t) }
}

/** Back to the first quadrant, as the pattern came. */
function firstQuadrant(pts, lines) {
  // Folded, not spread: a dense skin's outline can have more points than a call takes arguments (AUDIT-2026-11-30 V9).
  const lo = pts.flat().reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1])], [Infinity, Infinity])
  return { loops: pts.map((l) => l.map((p) => sub(p, lo))), lines: lines.map((l) => l.map((p) => sub(p, lo))) }
}

/** Whether the segment p–q crosses the segment a–b. */
function crosses(p, q, a, b) {
  const side = (o, x, y) => (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0])
  const d1 = side(a, b, p)
  const d2 = side(a, b, q)
  const d3 = side(p, q, a)
  const d4 = side(p, q, b)
  return d1 * d2 < 0 && d3 * d4 < 0
}

/**
 * The blank where bends lie at angles to each other (a tray's four sides, a
 * bracket bent two ways): the flange at base stays where it lies; each bend's
 * band — the strip of its width along its line, as far as the line runs
 * across the sheet — is pressed or stretched to its neutral length from the
 * side facing base, and whatever lies past it, reached from base by a straight
 * line across it (the flange beyond, and any bent off that one), moved square
 * to it by the difference. Every move is read off the pattern as laid out and
 * summed, so the order of the bends does not matter.
 */
export function angledBlank(loops, bends, t, base) {
  const outline = loops[loops.map(loopArea).reduce((best, a, i, all) => (a > all[best] ? i : best), 0)]
  const folds = bends.map((b) => {
    const [a, e] = toEdges([b.line.a, b.line.b], outline)
    const d = unit(sub(e, a)) ?? b.line.dir
    let n = [-d[1], d[0]]
    // Square to the line, away from base.
    if (dot(sub(base, a), n) > 0) n = mul(n, -1)
    // A little past the sheet's edge either way, so a corner of the outline on the line counts.
    const over = 0.5
    return { a: sub(a, mul(d, over)), b: add(e, mul(d, over)), d, n, ...bandOf(b, t) }
  })
  const shift = (p, skip = -1) => {
    let move = [0, 0]
    folds.forEach((f, i) => {
      if (i === skip) return
      const s = dot(sub(p, f.a), f.n)
      const along = dot(sub(p, f.a), f.d)
      const inBand = along >= 0 && along <= len(sub(f.b, f.a)) && Math.abs(s) <= f.w / 2
      // From the band's near edge: the band scaled to its neutral length, what lies past it moved by the whole difference.
      if (inBand) move = add(move, mul(f.n, f.w > 0 ? (s + f.w / 2) * (f.wb / f.w - 1) : 0))
      else if (s > f.w / 2 && crosses(base, p, f.a, f.b)) move = add(move, mul(f.n, f.wb - f.w))
    })
    return move
  }
  const pts = loops.map((l) => l.map((p) => add(p, shift(p))))
  // A bend line moves with what lies past the other bends from its middle, and by half its own band's change.
  const lines = bends.map((b, i) => {
    const m = mul(add(b.line.a, b.line.b), 0.5)
    const move = add(shift(m, i), mul(folds[i].n, (folds[i].wb - folds[i].w) / 2))
    return [add(b.line.a, move), add(b.line.b, move)]
  })
  return firstQuadrant(pts, lines)
}

/**
 * A bend line run out to the outline's edges either side of its middle, as a
 * fold line is drawn: [a, b] — or as it was where the outline is not crossed.
 */
export function toEdges([a, b], outline) {
  const d = unit(sub(b, a))
  if (!d || !outline?.length) return [a, b]
  const m = mul(add(a, b), 0.5)
  let lo = -Infinity
  let hi = Infinity
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const p = outline[j]
    const e = sub(outline[i], p)
    const den = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(den) < 1e-12) continue
    const w = sub(p, m)
    const s = (w[0] * e[1] - w[1] * e[0]) / den
    const u = (w[0] * d[1] - w[1] * d[0]) / den
    if (u < 0 || u > 1) continue
    if (s <= 0 && s > lo) lo = s
    if (s > 0 && s < hi) hi = s
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [a, b]
  return [add(m, mul(d, lo)), add(m, mul(d, hi))].map((p) => p.map((x) => round(x, 4)))
}

/**
 * The DXF to cut and fold (R12, millimetres): the outline on layer OUTLINE,
 * each opening on OPENINGS, closed polylines; each bend line on BEND, its
 * direction, angle and inside radius beside it on BEND_NOTES. bends: [{ a, b,
 * up, angleDeg, ri }].
 */
export function flatDxf(loops, bends) {
  const areas = loops.map(loopArea)
  const outline = areas.indexOf(Math.max(...areas))
  const L = []
  const g = (code, value) => L.push(String(code), String(value))
  const n = (x) => Number(x).toFixed(6)
  g(0, 'SECTION'), g(2, 'HEADER'), g(9, '$ACADVER'), g(1, 'AC1009'), g(9, '$INSUNITS'), g(70, 4), g(0, 'ENDSEC')
  g(0, 'SECTION'), g(2, 'TABLES'), g(0, 'TABLE'), g(2, 'LAYER'), g(70, 4)
  for (const [name, colour] of [
    ['OUTLINE', 7],
    ['OPENINGS', 1],
    ['BEND', 3],
    ['BEND_NOTES', 3],
  ])
    g(0, 'LAYER'), g(2, name), g(70, 0), g(62, colour), g(6, 'CONTINUOUS')
  g(0, 'ENDTAB'), g(0, 'ENDSEC')
  g(0, 'SECTION'), g(2, 'ENTITIES')
  loops.forEach((pts, k) => {
    const layer = k === outline ? 'OUTLINE' : 'OPENINGS'
    g(0, 'POLYLINE'), g(8, layer), g(66, 1), g(10, 0), g(20, 0), g(30, 0), g(70, 1)
    for (const p of pts) g(0, 'VERTEX'), g(8, layer), g(10, n(p[0])), g(20, n(p[1])), g(30, 0)
    g(0, 'SEQEND'), g(8, layer)
  })
  for (const b of bends) {
    g(0, 'LINE'), g(8, 'BEND'), g(10, n(b.a[0])), g(20, n(b.a[1])), g(30, 0), g(11, n(b.b[0])), g(21, n(b.b[1])), g(31, 0)
    const mid = mul(add(b.a, b.b), 0.5)
    const deg = ((Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]) * DEG) % 180 + 180) % 180
    g(0, 'TEXT'), g(8, 'BEND_NOTES'), g(10, n(mid[0] + 1)), g(20, n(mid[1] + 1)), g(30, 0), g(40, n(2.5)), g(1, `${b.up ? 'UP' : 'DOWN'} ${round(b.angleDeg, 1)}%%d R${round(b.ri, 2)}`), g(50, n(deg))
  }
  g(0, 'ENDSEC'), g(0, 'EOF')
  return L.join('\r\n') + '\r\n'
}

/** A flat pattern in words, for the log and the report: "blank 68.26 × 50.1 mm, from the outer skin's 70.38 × 50.1 …". */
export function flatWords(f) {
  const skins = [...new Set(f.bends.map((b) => b.skin))]
  const skin = skins.length === 1 ? `the ${skins[0]} skin` : 'one skin (outer at some bends, inner at others)'
  const size = f.blank ? `blank ${f.blank.size[0]} × ${f.blank.size[1]} mm, from ${skin}'s ${f.pattern.width} × ${f.pattern.height}` : `${skin} laid out, ${f.pattern.width} × ${f.pattern.height} mm, not corrected to the blank`
  const bends = f.bends.map((b) => `${b.angleDeg}° ${b.up ? 'up' : 'down'}, inside R${b.ri}, K ${b.K}`).join('; ')
  // The engine may not give the stretch: then nothing is said of it, not "NaN %" (V7).
  const stretched = Number.isFinite(f.distortion?.mean) && Number.isFinite(f.distortion?.max) ? `; the layout stretched ${f.distortion.mean} % on average, ${f.distortion.max} % at most` : ''
  return `${size}; ${f.bends.length} bend${f.bends.length === 1 ? '' : 's'} (${bends}); ${f.pattern.holes} hole${f.pattern.holes === 1 ? '' : 's'}${stretched}`
}

/**
 * The flat pattern of the sheet in the engine, t thick: laid out, its bends
 * placed, corrected to the blank (parallel bends in one sweep, others from the flange it was grown from), and written
 * to outDir as file. { file, skin, pattern, distortion, bends, blank } or
 * { refused } with why.
 */
export async function flatPattern({ tryCall, dir, outDir, file, regions, t, noise = 0.02, K = null, log = () => {} }) {
  const bends = sheetBends(regions, t, { noise })
  if (!bends.length) return { refused: 'no bend could be read off the scan: no round face with a flat face tangent to it either side' }
  let flat = null
  let seed = null
  for (const s of skinSeeds(regions, bends)) {
    const f = (await tryCall('mesh_flatten', { region: { skin: { at: s.at, thickness: t } } }, { quiet: true }))?.json
    // A skin far smaller than its flange grew from a hole's wall or a speck; one overlapping itself took both skins.
    if (!f?.pattern || f.distortion?.flipped > 0 || !(f.pattern.area >= 0.9 * s.area)) continue
    flat = f
    seed = s
    break
  }
  if (!flat) return { refused: 'the sheet would not lay out flat from its largest flange' }
  const reach = Math.max(0.3, 0.15 * t + 3 * noise)
  const placed = []
  for (const b of bends) {
    const s = bendSamples(b)
    const r = (await tryCall('mesh_pattern_points', { points: [...s.outer, ...s.inner] }, { quiet: true }))?.json?.points
    const k = s.outer.length
    const line = r ? bendLine(r.slice(0, k), r.slice(k), reach) : null
    if (!line) {
      log(`Bend ${b.n} (${b.angleDeg}°) is not on the skin laid out`)
      continue
    }
    // Seen from the side laid out: a bend whose outer skin it is folds away (down), whose inner skin, towards (up).
    placed.push({ ...b, ...line, up: line.skin === 'inner', K: K ?? kFactor(b.ri, t) })
  }
  // No bend on the skin laid out: that pattern is the unbent skin, no blank and no bend line, so none is written and the cutter's DXF is made instead (AUDIT-2026-11-30 V7).
  if (!placed.length) return { refused: `none of the ${bends.length} bend${bends.length === 1 ? '' : 's'} read off the scan could be placed on the skin laid out` }
  const raw = path.join(dir, 'flat-pattern.dxf')
  const ex = await tryCall('mesh_export_pattern', { format: 'dxf', path: raw }, { quiet: true })
  let loops = []
  try {
    if (ex) loops = dxfLoops(fs.readFileSync(raw, 'utf8'))
  } catch {
    /* not written: said below */
  }
  if (!loops.length) return { refused: 'the flat pattern could not be read back from the engine' }
  // Bends at angles to each other are corrected from the flange the skin was grown from: where it lies on the pattern.
  const parallel = placed.every((b) => Math.abs(placed[0].line.dir[0] * b.line.dir[1] - placed[0].line.dir[1] * b.line.dir[0]) <= Math.sin(PARALLEL_DEG / DEG))
  const base = parallel ? null : (await tryCall('mesh_pattern_points', { points: [seed.at] }, { quiet: true }))?.json?.points?.[0]?.uv
  const blank = blankOf(loops, placed, t, { base: Array.isArray(base) ? base : null })
  const drawn = blank ?? { loops, lines: placed.map((b) => [b.line.a, b.line.b]) }
  const outline = drawn.loops[drawn.loops.map(loopArea).reduce((best, a, i, all) => (a > all[best] ? i : best), 0)]
  const notes = placed.map((b, i) => {
    const [a, e] = toEdges(drawn.lines[i], outline)
    return { a, b: e, up: b.up, angleDeg: b.angleDeg, ri: b.ri }
  })
  fs.writeFileSync(path.join(outDir, file), flatDxf(drawn.loops, notes))
  const box = (ls) => {
    const [x0, y0, x1, y1] = ls.flat().reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity])
    return [x1 - x0, y1 - y0].map((x) => round(x, 2))
  }
  return {
    file,
    seed: { face: seed.face, at: seed.at },
    pattern: { width: round(flat.pattern.width, 2), height: round(flat.pattern.height, 2), area: round(flat.pattern.area, 1), holes: flat.pattern.holes?.length ?? 0 },
    distortion: { mean: round(flat.distortion?.lengthPercent?.mean ?? NaN, 3), max: round(flat.distortion?.lengthPercent?.max ?? NaN, 2) },
    thickness: round(t, 3),
    bends: placed.map((b) => {
      const theta = b.angleDeg / DEG
      const laid = theta * (b.skin === 'outer' ? b.ro : b.ri)
      const neutral = theta * (b.ri + b.K * t)
      return { n: b.n, angleDeg: b.angleDeg, ri: b.ri, skin: b.skin, up: b.up, K: b.K, straight: b.straight, length: round(len(sub(b.line.b, b.line.a)), 2), correction: round(neutral - laid, 3) }
    }),
    unplaced: bends.length - placed.length,
    blank: blank ? { size: box(blank.loops) } : null,
  }
}
