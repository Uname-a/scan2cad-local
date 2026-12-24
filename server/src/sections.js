// SPDX-License-Identifier: AGPL-3.0-only
// Sections of the finished part: the part cut across X, Y and Z at a quarter,
// half and three quarters of its way along, its exact outline (the kernel's
// section: lines, arcs, circles), with the scan cut at the same plane laid
// over it and each scan point coloured by how far it lies from the outline —
// red where the scan stands outside the part (material missing on it), blue
// inside (material extra). Pictured as SVG (the results page, the inspection
// report) and written as a DXF to sketch on in CAD, on a drawing's axes (top, front, side).

import fs from 'node:fs'
import { signedDistancesApart } from './scanwork.js'
import { MM_PER_INCH, sizesIn } from '../public/lengths.js'

// Each section drawn on the axes a drawing would use, in the run's coordinates (origin 0): seen from
// above (x across, y up), from the front (x across, z up), from the side (y across, z up).
export const PLANES = {
  XY: { axis: 2, u: [1, 0, 0], v: [0, 1, 0] },
  XZ: { axis: 1, u: [1, 0, 0], v: [0, 0, 1] },
  YZ: { axis: 0, u: [0, 1, 0], v: [0, 0, 1] },
}
export const LEVELS = [25, 50, 75]
const SCAN_POINTS = 4000

const sub = (a, b) => a.map((x, i) => x - b[i])
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)

/** An answer the engine spilled to a file (past its answer limit), read whole and the file removed. */
function whole(json) {
  if (!json?.truncated || !json.file) return json
  try {
    const full = JSON.parse(fs.readFileSync(json.file, 'utf8'))
    fs.rmSync(json.file, { force: true })
    return full
  } catch {
    return null
  }
}

/** How far a chord between two of a curve's points may stray from the curve, mm. */
export const CHORD_SAG = 0.002

/**
 * A piece's points along it, [u, v] on the sheet: lines by their ends, curves close enough that no chord between two
 * points strays more than CHORD_SAG from the curve. The coarser of two rules (every 1° or 0.5 mm) left a small round
 * 0.02 to 0.04 mm inside its own arc, and every reading near it off by that (AUDIT-2026-11-30 V12).
 */
export function piecePoints(p) {
  if (p.kind === 'line') return [p.a, p.b]
  if (p.kind === 'circle' || p.kind === 'arc') {
    const start = p.kind === 'circle' ? 0 : p.start
    const sweep = p.kind === 'circle' ? 2 * Math.PI : p.sweep
    // The angle a chord may span: r (1 − cos(step / 2)) = CHORD_SAG; a radius no larger than it needs no more than the 12.
    const r = Math.abs(Number(p.radius)) || 0
    const step = r > CHORD_SAG ? 2 * Math.acos(1 - CHORD_SAG / r) : 2 * Math.PI
    const n = Math.max(12, Math.min(4096, Math.ceil(Math.abs(sweep) / step)))
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = start + (sweep * i) / n
      return [p.center[0] + p.radius * Math.cos(t), p.center[1] + p.radius * Math.sin(t)]
    })
  }
  return Array.isArray(p.points) && p.points.length ? p.points : [p.a, p.b].filter(Boolean)
}

/**
 * A piece on one sheet ({ origin, u, v } on the same plane) moved onto another:
 * points mapped, a circle's centre, an arc's start and sweep turned (and its
 * sweep reversed when the new axes are mirrored).
 */
export function sheetToView(from, to) {
  const m = [[dot(to.u, from.u), dot(to.u, from.v)], [dot(to.v, from.u), dot(to.v, from.v)]]
  const o = [dot(sub(from.origin, to.origin), to.u), dot(sub(from.origin, to.origin), to.v)]
  const det = m[0][0] * m[1][1] - m[0][1] * m[1][0]
  const map = (q) => (q ? [m[0][0] * q[0] + m[0][1] * q[1] + o[0], m[1][0] * q[0] + m[1][1] * q[1] + o[1]] : q)
  const turn = (t) => Math.atan2(m[1][0] * Math.cos(t) + m[1][1] * Math.sin(t), m[0][0] * Math.cos(t) + m[0][1] * Math.sin(t))
  return ({ kind, a, b, center, radius, start, sweep, points }) => ({
    kind,
    a: map(a),
    b: map(b),
    center: map(center),
    radius,
    start: start == null ? start : turn(start),
    sweep: sweep == null ? sweep : det < 0 ? -sweep : sweep,
    points: Array.isArray(points) ? points.map(map) : points,
  })
}

/** The part's chains as closed polygons on the sheet (for distances and inside). */
export function chainPolygons(chains) {
  return chains.map((c) => c.pieces.flatMap((p, i) => (i ? piecePoints(p).slice(1) : piecePoints(p))))
}

const segDist = (p, a, b) => {
  const ab = sub(b, a)
  const l2 = dot(ab, ab) || 1e-12
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2))
  return Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1])
}

/**
 * Each scan point's signed distance to the part's outline on the sheet:
 * positive outside the part (the scan beyond it: material missing on the
 * part), negative inside (material extra).
 */
export function signedDistances(points, polygons) {
  return points.map((p) => {
    let d = Infinity
    let inside = false
    for (const poly of polygons) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        d = Math.min(d, segDist(p, poly[j], poly[i]))
        const [xi, yi] = poly[i]
        const [xj, yj] = poly[j]
        if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
      }
    }
    return inside ? -d : d
  })
}

/**
 * The nine sections of the part and scan (run's axes), each { plane, level,
 * offset, frame, part: chains, scan: [[u, v, d]], stats } — or fewer where a
 * cut finds nothing. bounds: the scan's, { min, max }.
 */
export async function cutSections({ tryCall, bounds, T, log = () => {} }) {
  if (!bounds) return []
  const cuts = []
  // One cut that times out says the page is stuck on this part: the moulded cap's 4.4 M-triangle freeform body (1 Dec)
  // timed out nine times over, 36 minutes, where the rest are seconds. The sections stop there.
  let stuck = false
  const timedOut = (e) => (stuck ||= e?.code === 'timeout' || /did not answer within|did not finish in/.test(String(e?.message ?? '')))
  for (const [plane, { axis }] of Object.entries(PLANES)) {
    const view = PLANES[plane]
    for (const level of LEVELS) {
      if (stuck) break
      const offset = bounds.min[axis] + ((bounds.max[axis] - bounds.min[axis]) * level) / 100
      const body = (await tryCall('reverse_body_section', { plane, offsets: [offset] }, { quiet: true, refused: timedOut }))?.json
      if (stuck) log(`Sections: a cut of the part took past the page's time; the rest are left out`)
      const lv = body?.levels?.[0]
      if (!lv?.chains?.length) continue
      // The engine's sheet (its origin and axes on the plane) to the view's axes, absolute.
      const from = { origin: lv.origin ?? body.plane.origin, u: body.plane.basisU, v: body.plane.basisV }
      const frame = { origin: [0, 0, 0], u: view.u, v: view.v }
      const toView = sheetToView(from, frame)
      const cut = (await tryCall('section_cut', { across: plane, offset }, { quiet: true }))?.json
      const id = cut?.section?.id
      const got = id ? whole((await tryCall('section_get', { section: id, space: 'world', limit: SCAN_POINTS }, { quiet: true }))?.json) : null
      const pts = (got?.chains ?? []).flatMap((c) => c.world ?? []).map((w) => {
        const r = sub(w, frame.origin)
        return [dot(r, frame.u), dot(r, frame.v)]
      })
      const part = lv.chains.map((c) => ({ closed: c.closed, pieces: c.pieces.map((p) => toView(p)) }))
      cuts.push({ plane, level, offset, frame, part, pts })
    }
  }
  // Every scan point against the outline, for all the cuts in one worker (scanwork.js): seconds on a large scan.
  const ds = await signedDistancesApart(cuts.map(({ pts, part }) => ({ points: pts, part })))
  const out = cuts.map(({ plane, level, offset, frame, part, pts }, k) => {
    const d = ds[k]
    const abs = d.map(Math.abs)
    const within = abs.length ? abs.filter((x) => x <= T).length / abs.length : null
    return {
      plane,
      level,
      offset: Number(offset.toFixed(4)),
      frame,
      part,
      scan: pts.map((p, i) => [Number(p[0].toFixed(3)), Number(p[1].toFixed(3)), Number(d[i].toFixed(4))]),
      stats: { points: pts.length, withinT: within === null ? null : Number((100 * within).toFixed(1)), max: abs.length ? Number(Math.max(...abs).toFixed(3)) : null, T },
    }
  })
  log(`Sections: ${out.length} cut, the scan within ±${T} mm on them ${out.map((s) => `${s.plane} ${s.level} % ${s.stats.withinT ?? '–'} %`).join(', ')}`)
  return out
}

const AXIS_NAMES = { XY: ['X', 'Y'], XZ: ['X', 'Z'], YZ: ['Y', 'Z'] }

/** A deviation's colour on the ±T scale: blue (extra) through green to red (missing). */
export function deviationColour(d, T) {
  const t = Math.max(-1, Math.min(1, d / (T || 0.1)))
  const stops = [[0, 0, 255], [0, 255, 255], [0, 255, 0], [255, 255, 0], [255, 0, 0]]
  const x = (t + 1) * 2
  const i = Math.min(3, Math.floor(x))
  const f = x - i
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f))
  return `rgb(${c.join(',')})`
}

/** A direction's name in the run's axes: the axis it mostly runs along, with its sign ("x", "−z"). */
export function axisName(dir) {
  if (!Array.isArray(dir)) return null
  const k = [0, 1, 2].reduce((b, i) => (Math.abs(dir[i]) > Math.abs(dir[b]) ? i : b), 0)
  return `${dir[k] < 0 ? '−' : ''}${'xyz'[k]}`
}

/** A section as SVG: the outline over the scan points, coloured by deviation; fitted into width × maxHeight px. */
export function sectionSvg(s, { width = 640, maxHeight = 0.75 * width, T = s.stats.T, sizes = 'mm' } = {}) {
  const sz = sizesIn(sizes, { num: (v, places) => v.toFixed(places) })
  const all = [...s.part.flatMap((c) => c.pieces.flatMap(piecePoints)), ...s.scan.map((p) => [p[0], p[1]])]
  const lo = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))]
  const hi = [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))]
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6)
  const pad = 24
  // Fitted in both ways: a tall section is drawn narrower, not taller than the box.
  const scale = Math.min((width - 2 * pad) / Math.max(hi[0] - lo[0], 1e-6), (maxHeight - 2 * pad - 14) / Math.max(hi[1] - lo[1], 1e-6))
  const height = Math.max(120, Math.round((hi[1] - lo[1]) * scale + 2 * pad + 14))
  // As wide as the drawing, and room for its label.
  width = Math.min(width, Math.max(440, Math.round((hi[0] - lo[0]) * scale + 2 * pad)))
  const X = (u) => (pad + (u - lo[0]) * scale).toFixed(1)
  const Y = (v) => (height - pad - (v - lo[1]) * scale).toFixed(1)
  const dots = s.scan.map((p) => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="1.4" fill="${deviationColour(p[2], T)}"/>`).join('')
  const outline = s.part.map((c) => `<polyline fill="none" stroke="#1d2433" stroke-width="1.2" points="${c.pieces.flatMap((pc, i) => (i ? piecePoints(pc).slice(1) : piecePoints(pc))).map((p) => `${X(p[0])},${Y(p[1])}`).join(' ')}"/>`).join('')
  // The sheet's own axes, as the engine set them for this plane.
  const an = axisName(s.frame?.u) ?? AXIS_NAMES[s.plane][0].toLowerCase()
  const bn = axisName(s.frame?.v) ?? AXIS_NAMES[s.plane][1].toLowerCase()
  // The scale bar: the longest of 1, 2 or 5 × 10ⁿ mm within a quarter of the part.
  const one = sz.inches ? MM_PER_INCH : 1
  const p10 = Math.pow(10, Math.floor(Math.log10(span / 4 / one)))
  const bar = ([5, 2, 1].map((k) => k * p10).find((b) => b <= span / 4 / one) ?? p10) * one
  const scaleBar = `<line x1="${pad}" y1="${height - 8}" x2="${(pad + bar * scale).toFixed(1)}" y2="${height - 8}" stroke="#5b6475" stroke-width="2"/><text x="${(pad + bar * scale + 4).toFixed(1)}" y="${height - 4}" font-size="10" fill="#5b6475">${sz.inches ? `${Number((bar / one).toPrecision(1))} in` : `${bar} mm`}</text>`
  const words = (text) => sz.say(text)
  const label = `<text x="${pad}" y="14" font-size="11" fill="#5b6475">${s.plane} at ${s.level} % (${an} →, ${bn} ↑; ${s.plane === 'XY' ? 'z' : s.plane === 'XZ' ? 'y' : 'x'} ${words(`= ${s.offset} mm) · within ±${T} mm: ${s.stats.withinT ?? '–'} %, worst ${s.stats.max ?? '–'} mm`)}</text>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/>${dots}${outline}${scaleBar}${label}</svg>`
}

/**
 * A section as a DXF (R12, millimetres, the plane's own axes): the part's
 * outline as lines, arcs and circles on layer PART; the scan's points on
 * layer SCAN, each in its deviation's colour band.
 */
export function sectionDxf(s, { T = s.stats.T } = {}) {
  const L = []
  const g = (code, value) => L.push(String(code), String(value))
  const n = (x) => Number(x).toFixed(6)
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC')
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, 2)
  for (const [name, colour] of [['PART', 7], ['SCAN', 8]]) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, colour); g(6, 'CONTINUOUS') }
  g(0, 'ENDTAB'); g(0, 'ENDSEC')
  g(0, 'SECTION'); g(2, 'ENTITIES')
  const deg = (r) => (((r * 180) / Math.PI) % 360 + 360) % 360
  for (const c of s.part) {
    for (const p of c.pieces) {
      if (p.kind === 'line') {
        g(0, 'LINE'); g(8, 'PART'); g(10, n(p.a[0])); g(20, n(p.a[1])); g(30, 0); g(11, n(p.b[0])); g(21, n(p.b[1])); g(31, 0)
      } else if (p.kind === 'circle') {
        g(0, 'CIRCLE'); g(8, 'PART'); g(10, n(p.center[0])); g(20, n(p.center[1])); g(30, 0); g(40, n(p.radius))
      } else if (p.kind === 'arc') {
        // DXF arcs run counter-clockwise from the start angle to the end angle.
        const [a0, a1] = p.sweep >= 0 ? [p.start, p.start + p.sweep] : [p.start + p.sweep, p.start]
        g(0, 'ARC'); g(8, 'PART'); g(10, n(p.center[0])); g(20, n(p.center[1])); g(30, 0); g(40, n(p.radius)); g(50, n(deg(a0))); g(51, n(deg(a1)))
      } else {
        const pts = piecePoints(p)
        for (let i = 1; i < pts.length; i++) { g(0, 'LINE'); g(8, 'PART'); g(10, n(pts[i - 1][0])); g(20, n(pts[i - 1][1])); g(30, 0); g(11, n(pts[i][0])); g(21, n(pts[i][1])); g(31, 0) }
      }
    }
  }
  // AutoCAD colour index: 5 blue (extra), 3 green (within ±T), 1 red (missing).
  for (const [u, v, d] of s.scan) { g(0, 'POINT'); g(8, 'SCAN'); g(62, d > T ? 1 : d < -T ? 5 : 3); g(10, n(u)); g(20, n(v)); g(30, 0) }
  g(0, 'ENDSEC'); g(0, 'EOF')
  return L.join('\r\n') + '\r\n'
}

/** A closed chain's area on its sheet, mm² (the shoelace over its pieces' points; sign dropped). */
export function chainArea(c) {
  const pts = c.pieces.flatMap((p) => piecePoints(p))
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1])
  return Math.abs(a) / 2
}

/**
 * The section to cut a flat part from (ROADMAP D4): the cut square to the part's
 * thinnest way through, at half of it. flat: the outlines at a quarter and three
 * quarters through hold the same area within 2 % — a profile cut straight
 * through, as a laser or waterjet cuts it. Null when there is none.
 */
export function cutterSection(sections, bounds) {
  if (!sections?.length || !bounds) return null
  const extent = (axis) => bounds.max[axis] - bounds.min[axis]
  const plane = Object.entries(PLANES).sort((a, b) => extent(a[1].axis) - extent(b[1].axis))[0][0]
  const at = (level) => sections.find((s) => s.plane === plane && s.level === level)
  const mid = at(50)
  // A cut through open chains alone has no outline to cut: "the outline and -1 openings" and an empty DXF were written for it (AUDIT-2026-11-30 V12).
  if (!mid?.part?.some((c) => c.closed)) return null
  const outer = (s) => (s ? Math.max(0, ...s.part.filter((c) => c.closed).map(chainArea)) : 0)
  const [a, b] = [outer(at(25)), outer(at(75))]
  const flat = a > 0 && b > 0 && Math.abs(a - b) <= 0.02 * Math.max(a, b)
  return { section: mid, plane, thickness: Number(extent(PLANES[plane].axis).toFixed(3)), flat }
}

/**
 * The cutter-ready DXF (R12, millimetres, the section's axes): the part's outline on
 * layer OUTLINE, each opening on layer OPENINGS, as true lines, arcs and circles —
 * no scan points, nothing else to clean up before cutting.
 */
export function cutterDxf(s) {
  const loops = s.part.filter((c) => c.closed)
  const areas = loops.map(chainArea)
  const outline = areas.indexOf(Math.max(...areas))
  const L = []
  const g = (code, value) => L.push(String(code), String(value))
  const n = (x) => Number(x).toFixed(6)
  const deg = (r) => ((((r * 180) / Math.PI) % 360) + 360) % 360
  g(0, 'SECTION'), g(2, 'HEADER'), g(9, '$ACADVER'), g(1, 'AC1009'), g(9, '$INSUNITS'), g(70, 4), g(0, 'ENDSEC')
  g(0, 'SECTION'), g(2, 'TABLES'), g(0, 'TABLE'), g(2, 'LAYER'), g(70, 2)
  for (const [name, colour] of [['OUTLINE', 7], ['OPENINGS', 1]]) g(0, 'LAYER'), g(2, name), g(70, 0), g(62, colour), g(6, 'CONTINUOUS')
  g(0, 'ENDTAB'), g(0, 'ENDSEC')
  g(0, 'SECTION'), g(2, 'ENTITIES')
  loops.forEach((c, k) => {
    const layer = k === outline ? 'OUTLINE' : 'OPENINGS'
    for (const p of c.pieces) {
      if (p.kind === 'line') g(0, 'LINE'), g(8, layer), g(10, n(p.a[0])), g(20, n(p.a[1])), g(30, 0), g(11, n(p.b[0])), g(21, n(p.b[1])), g(31, 0)
      else if (p.kind === 'circle') g(0, 'CIRCLE'), g(8, layer), g(10, n(p.center[0])), g(20, n(p.center[1])), g(30, 0), g(40, n(p.radius))
      else if (p.kind === 'arc') {
        const [a0, a1] = p.sweep >= 0 ? [p.start, p.start + p.sweep] : [p.start + p.sweep, p.start]
        g(0, 'ARC'), g(8, layer), g(10, n(p.center[0])), g(20, n(p.center[1])), g(30, 0), g(40, n(p.radius)), g(50, n(deg(a0))), g(51, n(deg(a1)))
      } else {
        const pts = piecePoints(p)
        for (let i = 1; i < pts.length; i++) g(0, 'LINE'), g(8, layer), g(10, n(pts[i - 1][0])), g(20, n(pts[i - 1][1])), g(30, 0), g(11, n(pts[i][0])), g(21, n(pts[i][1])), g(31, 0)
      }
    }
  })
  g(0, 'ENDSEC'), g(0, 'EOF')
  // No closed loop (cutterSection gives none such): no outline and no openings, never −1.
  return { dxf: L.join('\r\n') + '\r\n', openings: Math.max(0, loops.length - 1), outlineArea: Number((areas[outline] ?? 0).toFixed(2)) }
}
