// SPDX-License-Identifier: AGPL-3.0-only
// The plane a scan mirrors itself about (PARITY.md X7, By symmetry), found in
// the window's worker from its triangles: a few thousand places are mirrored
// about each likely plane, each finds the surface beside it that looks its way,
// and the plane is moved to where those lie nearest. A place whose image finds
// nothing (a hole in the scan, a lug on one side) counts against the plane and
// does not move it.

import { across, cross, dot, eigen, unit } from './surfit.js'
import { quantile } from './meshgraph.js'

const DEG = Math.PI / 180
/** Places the likely planes are judged by, and the last is settled and told by. */
const FEW = 700
const MANY = 4000
/** Places of the scan that the images look for: at first, and at last. */
const ROUGH = 24000
const WHOLE = 250000
/** How far an image may lie from the scan at first, as a share of its size. */
const REACH = 0.03
/** The likely ones gone on with: after the first look, and to the end. */
const GO_ON = 8
const LAST = 2
/** A mirror image this far off, mm at the root of the mean square, is no mirror image, and so few of the places finding theirs no symmetry: what the engine holds a plane to. */
export const MOST_OFF = 0.5
export const LEAST_SHARE = 0.5

/** Triangles spread evenly over the surface, so many at most: their numbers. */
function evenly(area, most) {
  let whole = 0
  for (const a of area) whole += a
  const step = whole / most
  const out = []
  let sum = step / 2
  for (let t = 0; t < area.length; t++) {
    sum += area[t]
    if (sum < step) continue
    sum %= step
    out.push(t)
  }
  return { list: out, apart: Math.sqrt(step) }
}

/** Places of the scan to be found from beside them: near(x, y, z, the way it looks, reach) → its number, or −1. */
function finder({ at, N }, { list, apart }) {
  const n = list.length
  const cell = 1.5 * apart
  let size = 1024
  while (size < 2 * n) size *= 2
  const first = new Int32Array(size).fill(-1)
  const next = new Int32Array(n)
  const slot = (i, j, k) => ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 0) & (size - 1)
  for (let a = 0; a < n; a++) {
    const o = 3 * list[a]
    const h = slot(Math.floor(at[o] / cell), Math.floor(at[o + 1] / cell), Math.floor(at[o + 2] / cell))
    next[a] = first[h]
    first[h] = a
  }
  return (x, y, z, m, reach) => {
    let best = -1
    let d2 = reach * reach
    const [i, j, k] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)]
    // Shell by shell: none further out can lie nearer.
    for (let r = 0; r === 0 || (r - 1) * cell < Math.sqrt(d2); r++) {
      for (let a = -r; a <= r; a++) {
        for (let b = -r; b <= r; b++) {
          const rim = Math.abs(a) === r || Math.abs(b) === r
          for (let c = -r; c <= r; c += rim || r === 0 ? 1 : 2 * r) {
            for (let q = first[slot(i + a, j + b, k + c)]; q >= 0; q = next[q]) {
              const o = 3 * list[q]
              const d = (at[o] - x) ** 2 + (at[o + 1] - y) ** 2 + (at[o + 2] - z) ** 2
              if (d >= d2 || N[o] * m[0] + N[o + 1] * m[1] + N[o + 2] * m[2] < 0.5) continue
              d2 = d
              best = list[q]
            }
          }
        }
      }
    }
    return best
  }
}

/** The likely planes: the ways the scan's bulk lies and its faces look, and between two, each through where the scan balances best along it: [{ n, h }], the plane n · p = h. */
function likely({ at, N, area }, list, dirs) {
  const mean = [0, 0, 0]
  for (const t of list) for (let k = 0; k < 3; k++) mean[k] += at[3 * t + k] / list.length
  const S = [0, 0, 0, 0, 0, 0]
  for (const t of list) {
    const [x, y, z] = [0, 1, 2].map((k) => at[3 * t + k] - mean[k])
    for (const [i, v] of [x * x, x * y, x * z, y * y, y * z, z * z].entries()) S[i] += v
  }
  const ways = []
  const put = (d, least = 0.9994) => {
    if (!ways.some((w) => Math.abs(dot(w, d)) > least)) ways.push(d)
  }
  for (const e of eigen(S)) put(e.vector)
  for (const d of dirs) put(unit(d))
  // The ways most of the surface looks: taken from the largest share on.
  const left = new Set(list)
  for (let k = 0; k < 6 && left.size > list.length / 20; k++) {
    let best = []
    for (const t of [...left].filter((_, i, all) => i % Math.ceil(all.length / 60) === 0)) {
      const same = [...left].filter((s) => Math.abs(N[3 * s] * N[3 * t] + N[3 * s + 1] * N[3 * t + 1] + N[3 * s + 2] * N[3 * t + 2]) > 0.995)
      if (same.length > best.length) best = same
    }
    if (best.length < list.length / 50) break
    const sum = [0, 0, 0]
    const o = 3 * best[0]
    for (const s of best) {
      const sign = N[3 * s] * N[o] + N[3 * s + 1] * N[o + 1] + N[3 * s + 2] * N[o + 2] < 0 ? -1 : 1
      for (let i = 0; i < 3; i++) sum[i] += sign * N[3 * s + i]
      left.delete(s)
    }
    put(unit(sum))
  }
  // Midway between two of them, and square to both: a part whose faces lean alike to either side.
  const main = ways.slice()
  for (const [i, a] of main.entries()) {
    for (const b of main.slice(i + 1)) {
      const c = Math.abs(dot(a, b))
      if (c > 0.02) put(unit(a.map((v, k) => v + b[k]))), put(unit(a.map((v, k) => v - b[k])))
      if (c < 0.98) put(unit(cross(a, b)))
    }
  }
  const out = []
  for (const n of ways) {
    // The scan's surface by its height along n, and the heights it looks the same up and down from.
    const H = list.map((t) => at[3 * t] * n[0] + at[3 * t + 1] * n[1] + at[3 * t + 2] * n[2])
    const [lo, hi] = [Math.min(...H), Math.max(...H)]
    const bins = 120
    const by = (bins - 1e-6) / (hi - lo || 1)
    const h = new Float64Array(bins)
    for (const v of H) h[Math.floor((v - lo) * by)] += 1
    // Seen a little blurred: a face may lie on the line between two.
    const soft = h.map((v, i) => 0.25 * (h[i - 1] ?? 0) + 0.5 * v + 0.25 * (h[i + 1] ?? 0))
    const score = []
    for (let c = 0.3 * bins; c <= 0.7 * bins; c += 0.5) {
      let [s, all] = [0, 0]
      for (let i = 0; i < bins; i++) {
        const j = Math.round(2 * c - 1 - i)
        const v = j >= 0 && j < bins ? soft[j] : 0
        s += Math.min(soft[i], v)
        all += soft[i]
      }
      score.push({ c, s: s / all })
    }
    score.sort((a, b) => b.s - a.s)
    const took = []
    for (const x of score) {
      if (took.length === 3) break
      if (!took.some((y) => Math.abs(y.c - x.c) < 4)) took.push(x)
    }
    for (const x of took) out.push({ n, h: lo + x.c / by })
  }
  return out
}

/** How the mirror images of the places lie to the scan: each one's distance along the surface it finds, that surface's way and the place itself, for those that find one. */
function images(sheet, near, places, { n, h }, reach, apart) {
  const { at, N } = sheet
  const out = []
  for (const t of places) {
    const o = 3 * t
    const s = at[o] * n[0] + at[o + 1] * n[1] + at[o + 2] * n[2] - h
    const y = [at[o] - 2 * s * n[0], at[o + 1] - 2 * s * n[1], at[o + 2] - 2 * s * n[2]]
    const c = 2 * (N[o] * n[0] + N[o + 1] * n[1] + N[o + 2] * n[2])
    const q = near(...y, [N[o] - c * n[0], N[o + 1] - c * n[1], N[o + 2] - c * n[2]], reach)
    if (q < 0) continue
    const m = [N[3 * q], N[3 * q + 1], N[3 * q + 2]]
    const d = [y[0] - at[3 * q], y[1] - at[3 * q + 1], y[2] - at[3 * q + 2]]
    const off = dot(d, m)
    // Past an edge of the scan the nearest place lies to the side: nothing is there.
    if (Math.sqrt(Math.max(0, dot(d, d) - off * off)) > 2.5 * apart) continue
    out.push({ off, m, x: [at[o], at[o + 1], at[o + 2]], s })
  }
  return out
}

/** The places' misses in one number, those that find nothing with the whole reach. */
const missOf = (got, count, reach) => Math.sqrt((got.reduce((a, g) => a + Math.min(g.off * g.off, reach * reach), 0) + (count - got.length) * reach * reach) / count)
/** Beyond this an image has found no surface of its own: three times the middle miss. */
const roomOf = (got) => 3 * quantile(got.map((g) => Math.abs(g.off)), 0.5) + 1e-6

/** The plane moved to where the images lie nearest the surfaces they found, or null where that says nothing. */
function moved({ n, h }, got) {
  const [u, v] = across(n)
  const room = roomOf(got)
  const A = Array.from({ length: 3 }, () => [0, 0, 0])
  const b = [0, 0, 0]
  // The turn is taken about the middle of the places, where it moves them least.
  const mid = [0, 0, 0]
  for (const g of got) for (let k = 0; k < 3; k++) mid[k] += g.x[k] / got.length
  const base = dot(mid, n) - h
  const on = mid.map((x, k) => x - base * n[k])
  let kept = 0
  for (const g of got) {
    if (Math.abs(g.off) > room) continue
    kept++
    const nm = dot(n, g.m)
    const w = [g.x[0] - on[0], g.x[1] - on[1], g.x[2] - on[2]]
    // How the miss goes with a turn towards u, towards v, and a move along n.
    const J = [-2 * (dot(w, u) * nm + g.s * dot(u, g.m)), -2 * (dot(w, v) * nm + g.s * dot(v, g.m)), 2 * nm]
    for (let i = 0; i < 3; i++) {
      b[i] -= J[i] * g.off
      for (let j = 0; j < 3; j++) A[i][j] += J[i] * J[j]
    }
  }
  if (kept < 20) return null
  // A turn of a thousandth moves a place by its distance: held a little, for a part the turn does nothing to.
  const size = A[0][0] + A[1][1] + A[2][2]
  const x = solved(A.map((r, i) => r.map((a, j) => (i === j ? a + 1e-9 * size + 1e-12 : a))), b)
  if (!x) return null
  const m = unit(n.map((k, i) => k + x[0] * u[i] + x[1] * v[i]))
  return { n: m, h: dot(m, on.map((p, i) => p + x[2] * n[i])), turn: Math.hypot(x[0], x[1]), move: Math.abs(x[2]) }
}
function solved(A, b) {
  const det = (M) => dot(M[0], cross(M[1], M[2]))
  const all = det(A)
  if (!(Math.abs(all) > 1e-300)) return null
  return [0, 1, 2].map((k) => det(A.map((r, i) => r.map((a, j) => (j === k ? b[i] : a)))) / all)
}

function settled(sheet, near, places, plane, reach, apart, { rounds, least }) {
  let now = plane
  for (let k = 0; k < rounds; k++) {
    const got = images(sheet, near, places, now, reach, apart)
    if (got.length < 0.2 * places.length) break
    const next = moved(now, got)
    if (!next || next.turn > 10 * DEG) break
    now = { n: next.n, h: next.h }
    if (next.turn < least.turn && next.move < least.move) break
    // What matched lay so near: the next need not look much further.
    reach = Math.min(reach, Math.max(3 * apart, 4 * roomOf(got)))
  }
  return now
}

/**
 * The plane a scan mirrors itself about: { normal, at, rms (mm, between the images and the scan, for those that find it),
 * share (of the places that do) }, or null where none is likely. sheet: meshgraph.js; dirs: ways its faces are known to look.
 * Whether it is a symmetry is mirrors() to say.
 */
export function mirrorPlane(sheet, dirs = []) {
  const few = evenly(sheet.area, FEW).list
  if (few.length < 100) return null
  const box = [0, 1, 2].map((k) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (let i = k; i < sheet.at.length; i += 3) (lo = Math.min(lo, sheet.at[i])), (hi = Math.max(hi, sheet.at[i]))
    return hi - lo
  })
  const size = Math.hypot(...box)
  const rough = evenly(sheet.area, Math.min(ROUGH, sheet.count))
  const near = finder(sheet, rough)
  const reach = Math.max(REACH * size, 3 * rough.apart)
  const judge = (p, list = few) => ({ ...p, miss: missOf(images(sheet, near, list, p, reach, rough.apart), list.length, reach) })
  const best = (list, n) => list.sort((a, b) => a.miss - b.miss).slice(0, n)
  const first = best(likely(sheet, evenly(sheet.area, 3 * FEW).list, dirs).map((p) => judge(p)), GO_ON)
  const some = first.map((p) => judge(settled(sheet, near, few, p, reach, rough.apart, { rounds: 6, least: { turn: 1e-3, move: 1e-4 * size } })))
  const many = evenly(sheet.area, MANY).list
  const whole = evenly(sheet.area, Math.min(WHOLE, sheet.count))
  const fine = finder(sheet, whole)
  let won = null
  for (const p of best(some, LAST)) {
    const q = settled(sheet, fine, many, p, Math.min(reach, Math.max(6 * whole.apart, 4 * p.miss)), whole.apart, { rounds: 12, least: { turn: 1e-7, move: 1e-6 } })
    const got = images(sheet, fine, many, q, reach, whole.apart)
    const room = roomOf(got)
    const kept = got.filter((g) => Math.abs(g.off) <= room)
    const told = { ...q, miss: missOf(got, many.length, reach), rms: Math.sqrt(kept.reduce((a, g) => a + g.off * g.off, 0) / Math.max(1, kept.length)), share: kept.length / many.length }
    if (!won || told.miss < won.miss) won = told
  }
  if (!won) return null
  const { n, h, rms, share } = won
  const mid = [0, 1, 2].map((k) => few.reduce((s, t) => s + sheet.at[3 * t + k], 0) / few.length)
  const off = dot(mid, n) - h
  return { normal: n, at: mid.map((v, k) => v - off * n[k]), rms, share }
}

/** Whether a plane found is one the part mirrors itself about. */
export const mirrors = (p) => Boolean(p) && p.rms <= MOST_OFF && p.share >= LEAST_SHARE
