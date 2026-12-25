// SPDX-License-Identifier: AGPL-3.0-only
// Lettering in the sketch editor (PARITY.md X13): a word as the outlines of
// its letters, lines and curves of the sketch, for a part number embossed or
// sunk. The engine draws no text; the browser does, large, in one of the
// computer's own fonts, and the edge of what it drew is followed: at 400 px to
// a capital it lies within a thousandth of the letters' height. outlinesOf
// takes any picture, so it is tested in Node.

import { curvePoints, dist, fitLine } from './sketchmath.js'

/** A capital's height in the picture, px. */
const CAPITAL = 400
/** What the outline may be off by, and how long a straight stretch has to be to count as one, px. */
const OFF = 0.5
const STRAIGHT = 26
/** A corner turns by so much within so many px either way. */
const CORNER = 28 * (Math.PI / 180)
const ROUND = 5
/** Longest word, and the most fit points a curve takes. */
export const MAX_TEXT = 40
const MOST = 24

/** The edges of a picture's ink at half strength, as closed runs of points [x, y] (y down), the ink on one hand all the way. at(x, y): 0 to 1. */
export function edgesOf(at, w, h) {
  // Each square of four pixel centres is crossed by up to two pieces of edge; they are chained by the sides they cross.
  const next = new Map()
  const place = new Map()
  const key = (x, y, down) => (y * (w + 1) + x) * 2 + (down ? 1 : 0)
  const side = (x, y, down) => {
    const k = key(x, y, down)
    if (!place.has(k)) {
      const [a, b] = [at(x, y), down ? at(x, y + 1) : at(x + 1, y)]
      const t = (0.5 - a) / (b - a)
      place.set(k, down ? [x, y + t] : [x + t, y])
    }
    return k
  }
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const c = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]
      const on = c.map((v) => v >= 0.5)
      const n = on.filter(Boolean).length
      if (!n || n === 4) continue
      const sides = [() => side(x, y, false), () => side(x + 1, y, true), () => side(x, y + 1, false), () => side(x, y, true)]
      // Walked round the square: in where it goes from paper to ink, out where back.
      const into = [0, 1, 2, 3].filter((i) => !on[i] && on[(i + 1) % 4])
      const out = [0, 1, 2, 3].filter((i) => on[i] && !on[(i + 1) % 4])
      const full = c.reduce((s, v) => s + v, 0) / 4 >= 0.5
      for (const i of into) {
        const after = [1, 2, 3].map((k) => (i + k) % 4).filter((k) => out.includes(k))
        // Two corners across from each other: one ink or two, by the middle.
        next.set(sides[i](), sides[into.length > 1 && full ? after.at(-1) : after[0]]())
      }
    }
  const runs = []
  while (next.size) {
    const run = []
    for (let k = next.keys().next().value; next.has(k); ) {
      run.push(place.get(k))
      const to = next.get(k)
      next.delete(k)
      k = to
    }
    if (run.length > 7) runs.push(run)
  }
  return runs
}

const turn = (a, b, c) => {
  const [p, q] = [[b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]]
  return Math.abs(Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]))
}
const off = (p, a, b) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (dist(a, b) || 1)

/** One closed edge as pieces, end to end: { kind: 'line', a, b } and { kind: 'spline', pts, closed? }. */
export function piecesOf(run) {
  const n = run.length
  const p = (i) => run[((i % n) + n) % n]
  const bend = run.map((_, i) => turn(p(i - ROUND), p(i), p(i + ROUND)))
  const corners = bend.flatMap((b, i) => (b > CORNER && [-4, -3, -2, -1, 1, 2, 3, 4].every((k) => (k < 0 ? b > bend[(i + k + n) % n] : b >= bend[(i + k) % n])) ? [i] : []))
  // Straight stretches, between corners or let into a curve.
  const cuts = new Set(corners)
  const straight = []
  const from = corners[0] ?? 0
  for (let i = from; i < from + n; ) {
    let j = i + 1
    const stop = [...corners, from].map((c) => (c <= i ? c + n : c)).reduce((s, c) => Math.min(s, c), from + n)
    const fits = (to) => {
      for (let k = i + 1; k < to; k++) if (off(p(k), p(i), p(to)) > OFF) return false
      return true
    }
    // Doubled, then halved back: the longest that still lies on its chord.
    let step = 8
    while (j + step <= stop && fits(j + step)) ((j += step), (step *= 2))
    for (; step >= 1; step >>= 1) if (j + step <= stop && fits(j + step)) j += step
    if (dist(p(i), p(j)) >= STRAIGHT) {
      straight.push([i, j])
      cuts.add(i % n)
      cuts.add(j % n)
      i = j
    } else i++
  }
  if (!cuts.size) return [{ kind: 'spline', closed: true, pts: curveThrough([...run, run[0]], true) }]
  const at = [...cuts].sort((a, b) => a - b)
  const pieces = at.map((a, k) => {
    const b = at[(k + 1) % at.length] + (k + 1 === at.length ? n : 0)
    const line = straight.some(([i, j]) => i % n === a && j % n === b % n)
    return { a, b, line, short: b - a }
  })
  // A line lies along its points, its ends the raster's rounding of the corner left out.
  const lines = pieces.map((x) => {
    if (!x.line) return null
    const inner = Array.from({ length: x.short + 1 }, (_, k) => p(x.a + k)).slice(3, -3)
    return inner.length > 4 ? fitLine(inner) : null
  })
  const joint = pieces.map((x, k) => {
    // Where piece k begins: the crossing of two lines, a line's own nearest place, or the point.
    const [f, g] = [lines[(k + pieces.length - 1) % pieces.length], lines[k]]
    const q = p(x.a)
    const foot = (l) => {
      const t = (q[0] - l.at[0]) * l.dir[0] + (q[1] - l.at[1]) * l.dir[1]
      return [l.at[0] + t * l.dir[0], l.at[1] + t * l.dir[1]]
    }
    if (f && g) {
      const c = f.dir[0] * g.dir[1] - f.dir[1] * g.dir[0]
      if (Math.abs(c) > 0.05) {
        const t = ((g.at[0] - f.at[0]) * g.dir[1] - (g.at[1] - f.at[1]) * g.dir[0]) / c
        const at2 = [f.at[0] + t * f.dir[0], f.at[1] + t * f.dir[1]]
        if (dist(at2, q) < 6) return at2
      }
    }
    return f || g ? foot(g ?? f) : q
  })
  return pieces.map((x, k) => {
    const [a, b] = [joint[k], joint[(k + 1) % pieces.length]]
    if (x.line || x.short < 4) return { kind: 'line', a, b }
    const own = Array.from({ length: x.short + 1 }, (_, i) => p(x.a + i))
    own[0] = a
    own[own.length - 1] = b
    if (own.every((q) => off(q, a, b) <= OFF)) return { kind: 'line', a, b }
    return { kind: 'spline', pts: curveThrough(own) }
  }).filter((e) => e.kind !== 'line' || dist(e.a, e.b) > 0.5)
}

/** The fewest of a run's points a curve through which lies along the whole of it. */
function curveThrough(run, closed = false) {
  const along = [0]
  run.forEach((q, i) => i && along.push(along[i - 1] + dist(q, run[i - 1])))
  const total = along.at(-1)
  let pts = run
  for (let n = closed ? 6 : 3; n <= MOST; n++) {
    let i = 0
    pts = Array.from({ length: closed ? n : n + 1 }, (_, k) => {
      const s = (total * k) / n
      while (i < run.length - 2 && along[i + 1] < s) i++
      const t = (s - along[i]) / (along[i + 1] - along[i] || 1)
      return [run[i][0] + t * (run[i + 1][0] - run[i][0]), run[i][1] + t * (run[i + 1][1] - run[i][1])]
    })
    const c = curvePoints(pts, closed, 16)
    const every = Math.max(1, Math.floor(run.length / 60))
    if (run.every((q, k) => k % every || c.some((a, j) => j && toRun(c[j - 1], a, q) <= OFF))) break
  }
  return pts
}
function toRun(a, b, p) {
  const d = [b[0] - a[0], b[1] - a[1]]
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)))
  return dist([a[0] + t * d[0], a[1] + t * d[1]], p)
}

const r4 = (v) => Math.round(v * 1e4) / 1e4

/** A picture's outlines as pieces of a sketch: px to mm by `scale`, `from` (px) laid at `at`, turned by angleDeg. */
export function outlinesOf(at, w, h, { scale, from = [0, 0], to = [0, 0], angleDeg = 0 }) {
  const t = (angleDeg * Math.PI) / 180
  const put = ([x, y]) => {
    const [u, v] = [(x - from[0]) * scale, (from[1] - y) * scale]
    return [r4(to[0] + u * Math.cos(t) - v * Math.sin(t)), r4(to[1] + u * Math.sin(t) + v * Math.cos(t))]
  }
  return edgesOf(at, w, h).flatMap((run) => piecesOf(run).map((e) => (e.kind === 'line' ? { kind: 'line', a: put(e.a), b: put(e.b) } : { kind: 'spline', pts: e.pts.map(put), ...(e.closed ? { closed: true } : {}) })))
}

/** A word's letters as pieces, `height` mm to a capital, its first letter's foot at `at`. In a browser only. */
export function textPieces(text, { height, at, angleDeg = 0, font = 'sans-serif' }) {
  const words = String(text).trim().slice(0, MAX_TEXT)
  if (!words || !(height > 0)) return []
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d', { willReadFrequently: true })
  // Sized by its own H: a font's size is not its capitals'.
  g.font = `bold 1000px ${font}`
  const size = (1000 * CAPITAL) / g.measureText('H').actualBoundingBoxAscent
  g.font = `bold ${size}px ${font}`
  const m = g.measureText(words)
  const pad = 8
  const left = Math.ceil(m.actualBoundingBoxLeft) + pad
  const up = Math.ceil(m.actualBoundingBoxAscent) + pad
  canvas.width = left + Math.ceil(m.actualBoundingBoxRight) + pad
  canvas.height = up + Math.ceil(m.actualBoundingBoxDescent) + pad
  // Setting the size lets go of the font.
  g.font = `bold ${size}px ${font}`
  g.fillText(words, left, up)
  const { data, width, height: rows } = g.getImageData(0, 0, canvas.width, canvas.height)
  return outlinesOf((x, y) => data[4 * (y * width + x) + 3] / 255, width, rows, { scale: height / CAPITAL, from: [left, up], to: at, angleDeg })
}
