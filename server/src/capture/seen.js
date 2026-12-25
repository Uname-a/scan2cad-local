// SPDX-License-Identifier: AGPL-3.0-only
// What a scan that has just landed still lacks, said while the part is still
// on the table (CAPTURE.md Y42), and which faces of its CAD part no scan has
// seen yet (Y78). B5's advice (scanadvice.js) and Y91's (scanagain.js) need a
// part modelled first; this reads the scan alone.
//
// - A side not seen: over the whole skin of a part, the areas facing one way
//   and the other are the same, whatever its shape. Added up as they face,
//   what was seen comes to nothing on a whole scan, and otherwise to the
//   opening left, its area and which way it lies. Two openings across from
//   each other cancel out, and are not told.
// - A face that reads noisy: how far the points lie from a curved surface laid
//   through their neighbours, patch by patch, against the rest of the scan. A
//   bend or an edge is not noise.
// - A hole not seen to its end: its wall read (scanholes.js), with no floor and
//   no rim at one end. One that ends on the side not seen is left out: that
//   side scanned shows it.
//
// Against a CAD part, the scan is laid on it by shape (cloud/register.js), and
// each face is seen by the share of its surface with scan by it, facing its
// way. Several scans of one part share the CAD part's frame, so what any of
// them saw counts.
//
// One task of the cleanup's worker (cloud/work.js).

import path from 'node:path'
import { readFaces } from '../measured.js'
import { readPointCloud, thin } from '../pointcloud.js'
import { scanTriangles } from '../scanfile.js'
import { scanHoles } from '../scanholes.js'
import { NOISY_MM, NOISY_TIMES } from '../scanadvice.js'
import { evenly, overSurface } from '../cloud/placeadded.js'
import { Grid, eigen3, spacingOf } from '../cloud/grid.js'
import { applyTo, fitTwo, icp, prepareScan, voxelFor } from '../cloud/register.js'
import { mark } from '../../public/i18n.js'

/** The points a scan is read on. */
const READ_ON = 300_000
/** An opening is said from this share of what was seen, and this many mm². */
const OPEN_SHARE = 0.1
const OPEN_MM2 = 25
/** A noisy face is told from this share of the scan, and this many mm²: on real scans smaller patches of it lie in every corner. */
const NOISY_SHARE = 0.02
const NOISY_MM2 = 50
/** The most holes told. */
const MAX_HOLES = 6
/** A hole's end lies on the side not seen where its axis is within this of it. */
const SAME_WAY = Math.cos((40 * Math.PI) / 180)
/** A face of the CAD part is not seen under this share of it, and only partly under the other. */
export const FACE_UNSEEN = 0.2
export const FACE_PARTLY = 0.7
/** The scan lies on the CAD part over this share of it at least, or it is not a scan of it. */
const ON_PART = 0.6
/** Neighbours on one face with a point: their normals within 35° of its. */
const ONE_FACE = 0.82
/** The points the last close fit is made on. */
const FIT_ON = 6_000
/** Scan and part facing the same way: within 60°. */
const FACING = 0.5

const r1 = (v) => Math.round(v * 10) / 10
const r3 = (v) => Math.round(v * 1000) / 1000
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * A scan's points with the way each faces, at most READ_ON of them: { positions, normals (null where it has none), count,
 * area (mm², a mesh's), whole (a cloud's points as they came, for its noise: thinned ones are averages) }.
 */
export function readSeen(file, kind = 'cloud') {
  if (kind === 'mesh') {
    const m = scanTriangles(file)
    if (!m?.triangles?.length) throw new Error(`${path.basename(file)} holds no triangles.`)
    const soup = new Float32Array(3 * m.triangles.length)
    for (let i = 0; i < m.triangles.length; i++) for (let a = 0; a < 3; a++) soup[3 * i + a] = m.positions[3 * m.triangles[i] + a]
    const s = overSurface(soup, READ_ON)
    return { positions: s.P, normals: s.N, count: s.n, area: s.area, whole: null }
  }
  const whole = readPointCloud(file)
  const c = thin(whole, READ_ON)
  const has = whole.normals?.some((v) => v !== 0) ?? false
  return { positions: c.positions, normals: has ? c.normals : null, count: c.count, area: null, whole: { positions: whole.positions, normals: has ? whole.normals : null, count: whole.count } }
}

/**
 * The opening left in what was seen: { area (mm², as seen looking in), share (of the area seen), dir (from the part to
 * an eye that would see in), at (the middle of the scan's box, on that side of it) }, or null where it is small or the scan does not say which way its points face.
 */
export function openSide({ positions: P, normals: N, count, area = null }) {
  if (!N) return null
  const sum = [0, 0, 0]
  let all = 0
  const add = (n, w) => {
    for (let a = 0; a < 3; a++) sum[a] += w * n[a]
    all += w
  }
  if (area) {
    for (let i = 0; i < count; i++) add([N[3 * i], N[3 * i + 1], N[3 * i + 2]], area / count)
  } else {
    // Each point stands for the surface round it, by how near its neighbours lie: closer where the scanner passed twice.
    const sp = spacingOf(P, count)
    if (!(sp > 0)) return null
    const K = 12
    const grid = new Grid(P, count, 2 * sp)
    const idx = new Int32Array(K)
    const d2 = new Float64Array(K)
    const step = Math.max(1, count / 30_000)
    for (let k = 0; k * step < count; k++) {
      const i = Math.floor(k * step)
      const m = grid.knn(i, K, idx, d2, 4)
      if (m === K) add([N[3 * i], N[3 * i + 1], N[3 * i + 2]], (step * Math.PI * Math.max(...d2)) / K)
    }
  }
  const open = Math.hypot(...sum)
  if (!(open >= OPEN_MM2 && open >= OPEN_SHARE * all)) return null
  const dir = sum.map((v) => r3(-v / open))
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < count; i++) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], P[3 * i + a])
    hi[a] = Math.max(hi[a], P[3 * i + a])
  }
  // From the middle along dir to where it leaves the box.
  const out = Math.min(...dir.map((d, a) => (Math.abs(d) > 1e-6 ? (hi[a] - lo[a]) / 2 / Math.abs(d) : Infinity)))
  return { area: Math.round(open), share: r3(open / all), dir, at: dir.map((d, a) => r1((lo[a] + hi[a]) / 2 + out * d)) }
}

/** Solves a small symmetric system by elimination, in place: x, or null where it has no one answer. */
function solve(A, b) {
  const n = b.length
  for (let k = 0; k < n; k++) {
    let p = k
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i
    if (Math.abs(A[p][k]) < 1e-9) return null
    ;[A[k], A[p]] = [A[p], A[k]]
    ;[b[k], b[p]] = [b[p], b[k]]
    for (let i = k + 1; i < n; i++) {
      const f = A[i][k] / A[k][k]
      for (let j = k; j < n; j++) A[i][j] -= f * A[k][j]
      b[i] -= f * b[k]
    }
  }
  const x = new Array(n).fill(0)
  for (let k = n - 1; k >= 0; k--) x[k] = (b[k] - A[k].reduce((s, v, j) => (j > k ? s + v * x[j] : s), 0)) / A[k][k]
  return x
}

/**
 * How far the points round one lie from a curved surface laid through them (mm, the root of the mean square, for the
 * six numbers the surface takes): what is left of a bend is not noise. Null where there are too few.
 */
export function roughness(P, ids) {
  const n = ids.length
  if (n < 12) return null
  const m = [0, 0, 0]
  for (const j of ids) for (let a = 0; a < 3; a++) m[a] += P[3 * j + a] / n
  const c = [0, 0, 0, 0, 0, 0]
  for (const j of ids) {
    const d = [P[3 * j] - m[0], P[3 * j + 1] - m[1], P[3 * j + 2] - m[2]]
    c[0] += d[0] * d[0]
    c[1] += d[0] * d[1]
    c[2] += d[0] * d[2]
    c[3] += d[1] * d[1]
    c[4] += d[1] * d[2]
    c[5] += d[2] * d[2]
  }
  const { values, vectors } = eigen3(c)
  const size = Math.sqrt(values[2] / n) || 1
  const A = Array.from({ length: 6 }, () => new Array(6).fill(0))
  const b = new Array(6).fill(0)
  const rows = ids.map((j) => {
    const d = [P[3 * j] - m[0], P[3 * j + 1] - m[1], P[3 * j + 2] - m[2]]
    const [u, v, h] = [dot(d, vectors[2]) / size, dot(d, vectors[1]) / size, dot(d, vectors[0])]
    return { f: [1, u, v, u * u, u * v, v * v], h }
  })
  for (const { f, h } of rows) for (let i = 0; i < 6; i++) {
    b[i] += f[i] * h
    for (let j = 0; j < 6; j++) A[i][j] += f[i] * f[j]
  }
  const x = solve(A, b)
  if (!x) return null
  let s = 0
  for (const { f, h } of rows) s += (h - f.reduce((t, v, i) => t + v * x[i], 0)) ** 2
  return Math.sqrt(s / (n - 6))
}

/**
 * The faces that read noisy: { faces (how many places), area (mm²), sigma, rest (mm: how far their points scatter, and
 * the scan's usual), at (the middle of the largest) }, or null; null too for a scan that does not say which way its points
 * face, by which a point's neighbours round an edge are told from those on its own face.
 */
export function noisyFaces({ positions: P, normals: N, count }) {
  if (!N) return null
  const sp = spacingOf(P, count)
  if (!(sp > 0)) return null
  const cell = Math.max(3, 15 * sp)
  const cells = new Map()
  for (let i = 0; i < count; i++) {
    const at = [0, 1, 2].map((a) => Math.floor(P[3 * i + a] / cell))
    const key = at.join()
    let c = cells.get(key)
    if (!c) cells.set(key, (c = { at, ids: [] }))
    c.ids.push(i)
  }
  const grid = new Grid(P, count, 2 * sp)
  const K = 24
  const idx = new Int32Array(K)
  const d2 = new Float64Array(K)
  const read = []
  for (const c of cells.values()) {
    if (c.ids.length < 20) continue
    const got = []
    const wide = []
    for (let k = 0; k < 9; k++) {
      const i = c.ids[Math.floor(((k + 0.5) / 9) * c.ids.length)]
      const m = grid.knn(i, K, idx, d2, 4)
      // The surface a point stands for, by how near its neighbours lie.
      if (m === K) wide.push((Math.PI * d2[K - 1]) / K)
      const v = roughness(P, [i, ...idx.subarray(0, m).filter((j) => N[3 * i] * N[3 * j] + N[3 * i + 1] * N[3 * j + 1] + N[3 * i + 2] * N[3 * j + 2] > ONE_FACE)])
      if (v !== null) got.push(v)
    }
    if (got.length < 5) continue
    c.sigma = got.sort((x, y) => x - y)[got.length >> 1]
    c.area = c.ids.length * (wide.sort((x, y) => x - y)[wide.length >> 1] ?? 0)
    read.push(c)
  }
  if (read.length < 20) return null
  const rest = read.map((c) => c.sigma).sort((x, y) => x - y)[read.length >> 1]
  const over = Math.max(NOISY_TIMES * rest, NOISY_MM)
  const bad = read.filter((c) => c.sigma >= over)
  const seen = new Set()
  const places = []
  for (const b of bad) {
    if (seen.has(b)) continue
    seen.add(b)
    const mine = []
    const heap = [b]
    while (heap.length) {
      const c = heap.pop()
      mine.push(c)
      for (let d = 0; d < 27; d++) {
        const z = cells.get([c.at[0] + (d % 3) - 1, c.at[1] + (Math.floor(d / 3) % 3) - 1, c.at[2] + Math.floor(d / 9) - 1].join())
        if (z?.sigma >= over && !seen.has(z)) {
          seen.add(z)
          heap.push(z)
        }
      }
    }
    const area = mine.reduce((s, c) => s + c.area, 0)
    if (mine.length >= 3 && area >= NOISY_MM2 && mine.reduce((s, c) => s + c.ids.length, 0) >= NOISY_SHARE * count) places.push({ mine, area })
  }
  if (!places.length) return null
  places.sort((x, y) => y.area - x.area)
  const big = places[0].mine.sort((x, y) => y.ids.length - x.ids.length)[0]
  const i = big.ids[big.ids.length >> 1]
  const sig = places.flatMap((p) => p.mine.map((c) => c.sigma)).sort((x, y) => x - y)
  return { faces: places.length, area: Math.round(places.reduce((s, p) => s + p.area, 0)), sigma: r3(sig[sig.length >> 1]), rest: r3(rest), at: [0, 1, 2].map((a) => r1(P[3 * i + a])) }
}

/**
 * The holes whose wall was seen but not where it ends: [{ dia, deep (mm of wall seen), at (where it stops), dir (into
 * the hole) }], the deepest for its width first. unseen: the side not seen (openSide's dir): a hole that ends there is
 * left out.
 */
export function deepHoles(cloud, unseen = null) {
  if (!cloud.normals) return []
  const { positions: P, normals: N, count } = cloud
  const sp = spacingOf(P, count)
  const out = []
  let grid = null
  for (const h of scanHoles(cloud)) {
    const deep = Math.hypot(...h.end.map((v, a) => v - h.start[a]))
    if (!(deep >= Math.max(1.5, 0.5 * h.radius))) continue
    const reach = 1.6 * h.radius + 2 * sp
    grid ??= new Grid(P, count, Math.max(2 * sp, 1))
    // What stops the hole at an end: a floor within it or a rim round it, facing out of that end.
    const ends = [
      { at: h.start, out: h.dir.map((v) => -v) },
      { at: h.end, out: h.dir },
    ].map(({ at, out: way }) => {
      let rim = 0
      let floor = 0
      grid.near(at[0], at[1], at[2], reach + Math.max(1, 0.4 * h.radius), (j) => {
        const d = [P[3 * j] - at[0], P[3 * j + 1] - at[1], P[3 * j + 2] - at[2]]
        const along = dot(d, way)
        const off = Math.sqrt(Math.max(0, dot(d, d) - along * along))
        const faces = N[3 * j] * way[0] + N[3 * j + 1] * way[1] + N[3 * j + 2] * way[2]
        if (Math.abs(along) > Math.max(1, 0.4 * h.radius)) return
        if (off > 0.95 * h.radius && off < reach && faces > 0.6) rim++
        else if (off < 0.85 * h.radius && faces < -0.6) floor++
      })
      return { at, way, rim, floor }
    })
    // As many points as a twentieth of its mouth would have.
    const enough = Math.max(6, (0.05 * Math.PI * h.radius ** 2) / (sp * sp))
    const open = ends.filter((e) => e.rim >= enough)
    const lost = ends.filter((e) => e.rim < enough && e.floor < enough)
    if (open.length !== 1 || lost.length !== 1) continue
    if (unseen && dot(lost[0].way, unseen) > SAME_WAY) continue
    out.push({ dia: r1(2 * h.radius), deep: r1(deep), at: lost[0].at.map(r1), dir: lost[0].way.map(r3) })
  }
  return out.sort((a, b) => b.deep / b.dia - a.deep / a.dia)
}

/** What a scan still lacks: [{ kind: 'side' | 'noisy' | 'deep', … }]. */
export function lacking(cloud) {
  const side = openSide(cloud)
  // A mesh is smoothed already: its noise is not the scanner's.
  const noisy = cloud.whole ? noisyFaces(cloud.whole) : null
  const holes = deepHoles(cloud, side?.dir)
  return [
    ...(side ? [{ kind: 'side', area: side.area, dir: side.dir, at: side.at }] : []),
    ...(noisy ? [{ kind: 'noisy', ...noisy }] : []),
    ...(holes.length ? [{ kind: 'deep', holes: holes.slice(0, MAX_HOLES), more: Math.max(0, holes.length - MAX_HOLES) }] : []),
  ]
}

/** The CAD part's surface as points, each with its face: { P, N, n, face, faces }. part: measured.js readFaces. */
export function partPoints(part, count = 40_000) {
  const total = part.faces.reduce((s, f) => s + f.area, 0) || 1
  const got = part.faces.map((f) => overSurface(part.soup.subarray(9 * f.tris[0], 9 * (f.tris[0] + f.tris[1])), Math.max(40, Math.round((count * f.area) / total))))
  const n = got.reduce((s, g) => s + g.n, 0)
  const out = { P: new Float32Array(3 * n), N: new Float32Array(3 * n), n, face: new Uint32Array(n), faces: part.faces.length }
  let o = 0
  got.forEach((g, k) => {
    out.P.set(g.P, 3 * o)
    out.N.set(g.N, 3 * o)
    out.face.fill(k, o, o + g.n)
    o += g.n
  })
  return out
}

/**
 * A scan laid on its CAD part: { T (the scan into the part's frame), on (the share of it that lies there), rms, alike
 * (it lies as well another way round), seen (Uint8Array: 1 for each of the part's points with scan by it) }, or null
 * where it lies on it nowhere.
 */
export function layOnPart(cloud, on) {
  const all = evenly({ P: cloud.positions, N: cloud.normals, n: cloud.count })
  // The part's own points come face by face: spread, as the fit reads the first of them.
  const cad = evenly({ P: on.P, N: on.N, n: on.n })
  const v = voxelFor(cad.P, cad.n, 4000)
  const src = prepareScan(all.P, all.n, v, { N: all.N, dense: FIT_ON })
  const dst = prepareScan(cad.P, cad.n, v, { N: cad.N, dense: 3 * FIT_ON })
  const fit = fitTwo(src, dst)
  if (!fit) return null
  const d = dst.dense
  const gate = Math.max(1.5 * v, 1)
  const fine = icp(src.dense.P, src.dense.n, fit.T, d.P, d.N, new Grid(d.P, d.n, gate), [gate, gate / 2, gate / 4], { NP: src.dense.N })
  if (fine.overlap < ON_PART && fit.overlap < ON_PART) return null
  const sp = spacingOf(all.P, all.n)
  const near = Math.max(3 * sp, 0.6)
  const P = new Float32Array(3 * all.n)
  for (let i = 0; i < all.n; i++) P.set(applyTo(fine.T, all.P[3 * i], all.P[3 * i + 1], all.P[3 * i + 2]), 3 * i)
  const grid = new Grid(P, all.n, near)
  const seen = new Uint8Array(on.n)
  const T = fine.T
  for (let i = 0; i < on.n; i++) {
    const n = [on.N[3 * i], on.N[3 * i + 1], on.N[3 * i + 2]]
    grid.near(on.P[3 * i], on.P[3 * i + 1], on.P[3 * i + 2], near, (j) => {
      if (seen[i]) return
      if (!all.N) return void (seen[i] = 1)
      const m = [all.N[3 * j], all.N[3 * j + 1], all.N[3 * j + 2]]
      if (n[0] * (T[0] * m[0] + T[4] * m[1] + T[8] * m[2]) + n[1] * (T[1] * m[0] + T[5] * m[1] + T[9] * m[2]) + n[2] * (T[2] * m[0] + T[6] * m[1] + T[10] * m[2]) >= FACING) seen[i] = 1
    })
  }
  return { T, on: r3(Math.max(fine.overlap, fit.overlap)), rms: r3(fine.rms), alike: fit.ambiguous, seen }
}

/** The faces seen, over what any of the scans saw: { unseen: [numbers from 1], partly: [numbers], faces, share }. */
export function facesSeen(on, seen) {
  const of = new Uint32Array(on.faces)
  const got = new Uint32Array(on.faces)
  let n = 0
  for (let i = 0; i < on.n; i++) {
    of[on.face[i]]++
    if (seen[i]) {
      got[on.face[i]]++
      n++
    }
  }
  const unseen = []
  const partly = []
  for (let k = 0; k < on.faces; k++) {
    const s = got[k] / of[k]
    if (s < FACE_UNSEEN) unseen.push(k + 1)
    else if (s < FACE_PARTLY) partly.push(k + 1)
  }
  return { unseen, partly, faces: on.faces, share: r3(n / on.n) }
}

/** Numbers as stretches: [12, 13, 14, 15, 20] → "12–15, 20". */
export function stretches(list) {
  const out = []
  for (const n of list) {
    const last = out.at(-1)
    if (last && n === last[1] + 1) last[1] = n
    else out.push([n, n])
  }
  return out.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ')
}

/** The whole of it, in the worker: { lacks, cad: null | { fits, on, rms, alike, seen, T } }. faces: the CAD part's faces.bin. */
export function seenFrom({ file, kind, faces = null }) {
  const cloud = readSeen(file, kind)
  const lacks = lacking(cloud)
  if (!faces) return { lacks, cad: null }
  const laid = layOnPart(cloud, partPoints(readFaces(faces)))
  return { lacks, cad: laid ? { fits: true, ...laid } : { fits: false } }
}

/** One hole in words. */
export const holeSay = (h, how) => lackSay({ kind: 'deep', holes: [h], more: 0 }, how)

/** What is lacking in words, for the page (key and its numbers) and the log. laser: scanned in laser lines. */
export function lackSay(f, { laser = false } = {}) {
  if (f.kind === 'side') return { key: mark('One side has not been seen, an opening of about {area} mm²: turn the part over and scan that side too.'), vars: { area: f.area } }
  if (f.kind === 'noisy') return { key: mark('Part of the surface reads noisy, about {area} mm²: its points scatter by {sigma} mm, the rest by {rest} mm. If it is shiny, dark or clear, a light coat of scanning spray helps.'), vars: { area: f.area, sigma: f.sigma, rest: f.rest } }
  const [h] = f.holes
  const n = f.holes.length + f.more
  const vars = { n, dia: h.dia, deep: h.deep }
  if (n === 1) return laser ? { key: mark('A hole of Ø{dia} mm was seen {deep} mm deep, not to its end: a single laser line held square to it reaches deeper than crossed lines.'), vars } : { key: mark('A hole of Ø{dia} mm was seen {deep} mm deep, not to its end: laser lines, a single one best, reach deeper.'), vars }
  return laser ? { key: mark('{n} holes were not seen to their ends, one of Ø{dia} mm only {deep} mm deep: a single laser line held square to them reaches deeper than crossed lines.'), vars } : { key: mark('{n} holes were not seen to their ends, one of Ø{dia} mm only {deep} mm deep: laser lines, a single one best, reach deeper.'), vars }
}
