// SPDX-License-Identifier: AGPL-3.0-only
// A scan added to a part already built (ROADMAP.md B8), once placed
// (placeadded.js): what it shows that the first scan did not, held against
// the part as built, and that new surface alone written out for the engine to
// merge. One task of the cleanup's worker (work.js): minutes of arithmetic on
// a large scan.

import fs from 'node:fs'
import { stlCorners } from '../verify.js'
import { scanTriangles } from '../scanfile.js'
import { measureScan } from '../livemeasure.js'
import { writeMeshStl } from '../closecloud.js'
import { dotVertices, searchMarkerDots } from '../markers.js'
import { spacingOf } from '../marks.js'
import { readCloudPly } from '../scancheck.js'
import { vertexNormals } from './files.js'
import { Grid } from './grid.js'
import { applyTo } from './register.js'
import { evenly, placeAdded } from './placeadded.js'

/** A place where the scan and the part part company: this share of its new points off the part, at least. */
const OFF_SHARE = 0.5
/** And this large (mm²), of this many points: less is noise, a burr, the end of a scan. */
const PLACE_AREA = 3
const PLACE_POINTS = 12
/** The places told, the largest first. */
export const MAX_PLACES = 12
/** A piece of the new scan under this share of its triangles is a speck, left out. */
const SPECK = 0.005
/** The engine fits what it merges onto the scan once more, on the surface the two share: held where it is by at least this many points of the scan itself. */
const HOLDS = 4000
/** Their size, mm: triangles no larger than a point, which the engine leaves out as doubled. */
const HOLD_MM = 0.002

/** A mesh's corners at one place made one vertex (an STL has three of its own a triangle), triangles of no area left out: { P, T, n }. */
export function welded({ positions, triangles }) {
  const at = new Map()
  const pos = []
  const T = new Uint32Array(triangles.length)
  const bits = new Float32Array(3)
  const u = new Uint32Array(bits.buffer)
  const no = new Map()
  for (let i = 0; i < triangles.length; i++) {
    const v = triangles[i]
    let k = no.get(v)
    if (k === undefined) {
      for (let a = 0; a < 3; a++) bits[a] = positions[3 * v + a]
      const key = `${u[0]},${u[1]},${u[2]}`
      k = at.get(key)
      if (k === undefined) {
        k = pos.length / 3
        at.set(key, k)
        pos.push(bits[0], bits[1], bits[2])
      }
      no.set(v, k)
    }
    T[i] = k
  }
  let n = 0
  for (let t = 0; t + 2 < T.length; t += 3) {
    if (T[t] === T[t + 1] || T[t + 1] === T[t + 2] || T[t] === T[t + 2]) continue
    T.copyWithin(n, t, t + 3)
    n += 3
  }
  return { P: Float32Array.from(pos), T: T.slice(0, n), n: pos.length / 3 }
}

/** The new scan's mesh in millimetres at the first scan's size: factor (its unit in mm, the calipers' scale in it), stretch (a scale per axis), sprayMm (the coat taken off). */
export function readSecond(file, { factor = 1, stretch = null, sprayMm = 0 } = {}) {
  const m = welded(scanTriangles(file))
  if (!m.T.length) throw new Error('There are no triangles in it.')
  const k = [0, 1, 2].map((a) => factor * (stretch?.[a] ?? 1))
  for (let i = 0; i < m.P.length; i++) m.P[i] *= k[i % 3]
  const N = vertexNormals(m.P, m.T, m.n)
  if (sprayMm > 0) for (let i = 0; i < m.P.length; i++) m.P[i] -= sprayMm * N[i]
  return { ...m, N }
}

/** The mesh without its specks: pieces of it, joined by their corners, under SPECK of its triangles. */
function withoutSpecks(T, n) {
  const up = new Uint32Array(n)
  for (let i = 0; i < n; i++) up[i] = i
  const top = (i) => {
    while (up[i] !== i) {
      up[i] = up[up[i]]
      i = up[i]
    }
    return i
  }
  for (let t = 0; t < T.length; t += 3) {
    const a = top(T[t])
    up[top(T[t + 1])] = a
    up[top(T[t + 2])] = a
  }
  const size = new Map()
  for (let t = 0; t < T.length; t += 3) size.set(top(T[t]), (size.get(top(T[t])) ?? 0) + 1)
  const least = Math.max(4, (SPECK * T.length) / 3)
  return (t) => size.get(top(T[t])) >= least
}

/**
 * The placed scan (points P, normals N, in the run's axes) against the part (its triangles, soup) and the first scan
 * (first: { P, N, n }): { fresh (the share of its points where the first saw nothing), freshArea (mm²), within (the
 * share of those on the part, to T), reach, places: [{ at, box: { min, max }, area, mean (mm, + where the scan is
 * proud of the part), worst, beyond (true where it is further off than was looked) }] } }.
 */
export function readAdded({ P, N, n, first, soup, tolerance: T, gate, area }) {
  const grid = new Grid(first.P, first.n, gate)
  const out = [0]
  const at = []
  for (let i = 0; i < n; i++) {
    if (grid.closest(P[3 * i], P[3 * i + 1], P[3 * i + 2], gate, out, first.N, N[3 * i], N[3 * i + 1], N[3 * i + 2]) < 0) at.push(i)
  }
  const Q = new Float32Array(3 * at.length)
  const M = new Float32Array(3 * at.length)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const [j, i] of at.entries()) for (let a = 0; a < 3; a++) {
    Q[3 * j + a] = P[3 * i + a]
    M[3 * j + a] = N[3 * i + a]
  }
  for (let i = 0; i < soup.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], soup[i])
    hi[i % 3] = Math.max(hi[i % 3], soup[i])
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1
  const reach = Math.min(10, Math.max(2, diag / 20))
  const { values } = measureScan(Q, M, soup, { reach })
  const each = area / Math.max(1, n)
  const cell = Math.max(2, diag / 40)
  const cells = new Map()
  let on = 0
  for (let j = 0; j < at.length; j++) {
    const off = !(Math.abs(values[j]) <= T)
    if (!off) on++
    const c = [0, 1, 2].map((a) => Math.floor(Q[3 * j + a] / cell))
    const key = c.join()
    let x = cells.get(key)
    if (!x) cells.set(key, (x = { c, points: [], off: 0 }))
    x.points.push(j)
    if (off) x.off++
  }
  const wrong = new Map([...cells].filter(([, x]) => x.off >= OFF_SHARE * x.points.length))
  const places = []
  const seen = new Set()
  for (const key of wrong.keys()) {
    if (seen.has(key)) continue
    seen.add(key)
    const heap = [key]
    const mine = []
    while (heap.length) {
      const x = wrong.get(heap.pop())
      for (const j of x.points) if (!(Math.abs(values[j]) <= T)) mine.push(j)
      for (let d = 0; d < 27; d++) {
        const k = [x.c[0] + (d % 3) - 1, x.c[1] + (Math.floor(d / 3) % 3) - 1, x.c[2] + Math.floor(d / 9) - 1].join()
        if (wrong.has(k) && !seen.has(k)) {
          seen.add(k)
          heap.push(k)
        }
      }
    }
    if (mine.length < PLACE_POINTS || mine.length * each < PLACE_AREA) continue
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    const mid = [0, 0, 0]
    let sum = 0
    let read = 0
    let worst = 0
    for (const j of mine) {
      for (let a = 0; a < 3; a++) {
        const q = Q[3 * j + a]
        box.min[a] = Math.min(box.min[a], q)
        box.max[a] = Math.max(box.max[a], q)
        mid[a] += q / mine.length
      }
      if (Number.isNaN(values[j])) continue
      sum += values[j]
      read++
      if (Math.abs(values[j]) > Math.abs(worst)) worst = values[j]
    }
    const r2 = (v) => Math.round(v * 100) / 100
    const r3 = (v) => Math.round(v * 1000) / 1000
    places.push({ at: mid.map(r2), box: { min: box.min.map(r2), max: box.max.map(r2) }, area: Math.round(mine.length * each * 10) / 10, mean: read ? r3(sum / read) : null, worst: read ? r3(worst) : null, beyond: read < mine.length / 2 })
  }
  places.sort((a, b) => b.area - a.area)
  return { fresh: at.length / Math.max(1, n), freshArea: Math.round(at.length * each), within: at.length ? on / at.length : null, reach, more: Math.max(0, places.length - MAX_PLACES), places: places.slice(0, MAX_PLACES) }
}

/** A mesh's whole area. */
function areaOf(P, T) {
  let s = 0
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  return s
}

/**
 * The new surface alone, for the engine to merge: the placed scan's triangles where the first scan (first) has none,
 * without specks and marker dots (left: their vertices); and beside them points of the first scan as triangles no
 * larger than a point, by which the engine, fitting whatever it merges once more, leaves it where it was placed.
 * Returns { added (triangles), doubled, holds: [[x, y, z]] (three of them, far apart, for the engine's pairs) }.
 */
export function writeAdded(file, { P, N, T, n, first, gate, dots = new Uint32Array(0) }) {
  const grid = new Grid(first.P, first.n, gate)
  const out = [0]
  const has = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (grid.closest(P[3 * i], P[3 * i + 1], P[3 * i + 2], gate, out, first.N, N[3 * i], N[3 * i + 1], N[3 * i + 2]) >= 0) has[i] = 1
  const cut = new Uint8Array(n)
  for (const i of dots) cut[i] = 1
  const large = withoutSpecks(T, n)
  const kept = []
  let doubled = 0
  for (let t = 0; t < T.length; t += 3) {
    if (has[T[t]] && has[T[t + 1]] && has[T[t + 2]]) doubled++
    else if (large(t) && !(cut[T[t]] || cut[T[t + 1]] || cut[T[t + 2]])) kept.push(T[t], T[t + 1], T[t + 2])
  }
  // What is left may be crumbs along the seam: those go too.
  const tris = Uint32Array.from(kept)
  const whole = withoutSpecks(tris, n)
  const last = []
  for (let t = 0; t < tris.length; t += 3) if (whole(t)) last.push(tris[t], tris[t + 1], tris[t + 2])
  const m = Math.min(first.n, Math.max(HOLDS, last.length))
  const positions = new Float32Array(P.length + 9 * m)
  positions.set(P)
  const triangles = new Uint32Array(last.length + 3 * m)
  triangles.set(last)
  for (let i = 0; i < m; i++) {
    const nn = [first.N[3 * i], first.N[3 * i + 1], first.N[3 * i + 2]]
    const a = Math.abs(nn[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0]
    let u = [nn[1] * a[2] - nn[2] * a[1], nn[2] * a[0] - nn[0] * a[2], nn[0] * a[1] - nn[1] * a[0]]
    const l = Math.hypot(...u) || 1
    u = u.map((x) => x / l)
    const w = [nn[1] * u[2] - nn[2] * u[1], nn[2] * u[0] - nn[0] * u[2], nn[0] * u[1] - nn[1] * u[0]]
    const v = P.length / 3 + 3 * i
    for (let b = 0; b < 3; b++) {
      const p = first.P[3 * i + b]
      positions[3 * v + b] = p
      positions[3 * v + 3 + b] = p + HOLD_MM * u[b]
      positions[3 * v + 6 + b] = p + HOLD_MM * w[b]
      triangles[last.length + 3 * i + b] = v + b
    }
  }
  writeMeshStl(file, { positions, triangles })
  return { added: last.length / 3, doubled, holds: farApart(first) }
}

/** Three of a cloud's points, far apart and not in a line. */
function farApart({ P, n }) {
  const pt = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]
  const best = (score) => {
    let k = 0
    let top = -1
    for (let i = 0; i < n; i++) {
      const s = score(pt(i))
      if (s > top) {
        top = s
        k = i
      }
    }
    return pt(k)
  }
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const a = best((p) => gap(p, pt(0)))
  const b = best((p) => gap(p, a))
  const d = b.map((x, i) => (x - a[i]) / (gap(a, b) || 1))
  const c = best((p) => {
    const q = p.map((x, i) => x - a[i])
    const along = q[0] * d[0] + q[1] * d[1] + q[2] * d[2]
    return Math.hypot(...q.map((x, i) => x - along * d[i]))
  })
  return [a, b, c].map((p) => p.map((x) => Math.round(x * 1e4) / 1e4))
}

/**
 * The whole of it, in the worker: the new scan (file, a mesh; factor, stretch, sprayMm as readSecond takes them) placed
 * on the first (firstPly, as the engine writes its points, in the run's axes) by placeAdded, or put where at says (a
 * pose, its place found before); read against the part (partStl) where there is one; its new surface written to out.
 * Returns { place, read, wrote, points }.
 */
export function placeAndRead({ firstPly, partStl = null, file, factor, stretch, sprayMm, tolerance = 0.1, frame = null, dots = null, pairs = null, shows, across = null, asked = [], at = null, seed, out = null }, log = () => {}) {
  const c = readCloudPly(firstPly)
  if (!c.normals) throw new Error("The first scan's points have no normals.")
  const first = evenly({ P: c.positions, N: c.normals, n: c.count }, 400_000)
  const second = readSecond(file, { factor, stretch, sprayMm })
  const soup = partStl ? Float32Array.from(stlCorners(fs.readFileSync(partStl))) : null
  const found = searchMarkerDots(second.P, second.N, second.n).dots
  const place = at
    ? { placed: true, why: null, T: at, source: 'kept' }
    : placeAdded({ first, second: evenly({ P: second.P, N: second.N, n: second.n }), soup, T: tolerance, frame, dots: { first: dots ?? [], second: found.map((d) => d.center) }, pairs, shows, across, asked, seed, log })
  if (!place.placed) return { place, read: null, wrote: null, points: second.n }
  const T = place.T
  const P = new Float32Array(second.P.length)
  const N = new Float32Array(second.P.length)
  for (let i = 0; i < second.n; i++) {
    P.set(applyTo(T, second.P[3 * i], second.P[3 * i + 1], second.P[3 * i + 2]), 3 * i)
    const [a, b, e] = [second.N[3 * i], second.N[3 * i + 1], second.N[3 * i + 2]]
    N[3 * i] = T[0] * a + T[4] * b + T[8] * e
    N[3 * i + 1] = T[1] * a + T[5] * b + T[9] * e
    N[3 * i + 2] = T[2] * a + T[6] * b + T[10] * e
  }
  // Near enough to be the same surface: past the first scan's own gaps, and what the two read differently.
  const gate = Math.max(1.5 * spacingOf(first.P, first.n), 2 * tolerance)
  const all = evenly({ P, N, n: second.n }, 200_000)
  const cut = found.length ? dotVertices(second.P, second.N, second.n, found) : new Uint32Array(0)
  const read = soup ? readAdded({ ...all, first, soup, tolerance, gate, area: areaOf(P, second.T) }) : null
  const wrote = out ? writeAdded(out, { P, N, T: second.T, n: second.n, first, gate, dots: cut }) : null
  return { place, read, wrote, points: second.n }
}
