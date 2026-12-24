// SPDX-License-Identifier: AGPL-3.0-only
// A scan's triangles as a sheet: which meet along an edge, how large each is,
// and which way the surface looks there with the scan's noise smoothed away
// (PARITY.md X3, X4). Flood goes by it, and so does the segmenting
// (segment.js). Read once a mesh.

/** The triangle over each edge: three a triangle, -1 where there is none or more than one. corners: meshpick.js weld. */
export function neighboursOf({ of }, count) {
  const over = new Int32Array(3 * count).fill(-1)
  let size = 1024
  while (size < 4.5 * count) size *= 2
  const table = new Int32Array(size).fill(-1)
  for (let e = 0; e < 3 * count; e++) {
    const t = (e / 3) | 0
    const a = of[e]
    const b = of[3 * t + ((e + 1) % 3)]
    if (a === b) continue
    const [lo, hi] = a < b ? [a, b] : [b, a]
    let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0
    h = (h ^ (h >>> 15)) & (size - 1)
    for (let f = table[h]; ; h = (h + 1) & (size - 1), f = table[h]) {
      if (f < 0) {
        table[h] = e
        break
      }
      const s = (f / 3) | 0
      const c = of[f]
      const d = of[3 * s + ((f + 1) % 3)]
      if (!((c === lo && d === hi) || (c === hi && d === lo))) continue
      if (over[f] === -1) {
        over[f] = t
        over[e] = s
      } else {
        // A third one on the edge: it is no sheet there, and nothing is walked over.
        if (over[f] >= 0) {
          const g = over[f]
          for (let k = 0; k < 3; k++) if (over[3 * g + k] === s) over[3 * g + k] = -2
          over[f] = -2
        }
        over[e] = -2
      }
      break
    }
  }
  for (let e = 0; e < over.length; e++) if (over[e] === -2) over[e] = -1
  return over
}

/** Each triangle's normal and area as it stands. */
function facing(P, count) {
  const N = new Float32Array(3 * count)
  const area = new Float32Array(count)
  for (let t = 0; t < count; t++) {
    const o = 9 * t
    const ax = P[o + 3] - P[o]
    const ay = P[o + 4] - P[o + 1]
    const az = P[o + 5] - P[o + 2]
    const bx = P[o + 6] - P[o]
    const by = P[o + 7] - P[o + 1]
    const bz = P[o + 8] - P[o + 2]
    const x = ay * bz - az * by
    const y = az * bx - ax * bz
    const z = ax * by - ay * bx
    const l = Math.sqrt(x * x + y * y + z * z)
    area[t] = l / 2
    if (l > 0) {
      N[3 * t] = x / l
      N[3 * t + 1] = y / l
      N[3 * t + 2] = z / l
    }
  }
  return { N, area }
}

/** Neighbours turned from each other by less than this, degrees, are smoothed into one another; what turns more is an edge of the part. Six of the scan's own middle turn, at first at most the most. */
const GATE = { least: 24, most: 70, turns: 6 }
/** The middle turn between neighbours that is smooth enough, degrees; and the most rounds of smoothing spent on it. */
const SMOOTH_DEG = 1.2
const MOST_ROUNDS = 14

/** A value the given share of the way up a sample's order. */
export function quantile(values, share) {
  const s = Float64Array.from(values).sort()
  return s.length ? s[Math.min(s.length - 1, Math.floor(share * s.length))] : 0
}

/** The middle turn between neighbours, degrees, over a sample of them. */
function turnOf(N, over, count) {
  const step = Math.max(1, Math.floor(count / 20000))
  const turns = []
  for (let t = 0; t < count; t += step) {
    for (let k = 0; k < 3; k++) {
      const s = over[3 * t + k]
      if (s < 0) continue
      const d = N[3 * t] * N[3 * s] + N[3 * t + 1] * N[3 * s + 1] + N[3 * t + 2] * N[3 * s + 2]
      turns.push((Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI)
    }
  }
  return quantile(turns, 0.5)
}

/**
 * The mesh as a sheet: { count, over, area, N (the smoothed normals), middles, step (a triangle's width, mm), noise
 * (mm, one sigma: how far its places lie off the surface smoothed) }. mesh: meshpick.js pickMesh.
 */
export function sheetOf(mesh) {
  const { count, positions: P } = mesh
  const over = neighboursOf(mesh.corners, count)
  const { N: raw, area } = facing(P, count)
  let N = raw.slice()
  let turn = turnOf(N, over, count)
  for (let k = 0; k < MOST_ROUNDS && (k < 1 || turn > SMOOTH_DEG); k++, turn = turnOf(N, over, count)) {
    const gate = Math.cos((Math.max(GATE.least, Math.min(GATE.most, GATE.turns * turn)) * Math.PI) / 180)
    const M = new Float32Array(3 * count)
    for (let t = 0; t < count; t++) {
      const o = 3 * t
      const w = area[t]
      let x = w * N[o]
      let y = w * N[o + 1]
      let z = w * N[o + 2]
      for (let e = 0; e < 3; e++) {
        const s = over[o + e]
        if (s < 0) continue
        const q = 3 * s
        if (N[o] * N[q] + N[o + 1] * N[q + 1] + N[o + 2] * N[q + 2] < gate) continue
        const v = area[s]
        x += v * N[q]
        y += v * N[q + 1]
        z += v * N[q + 2]
      }
      const l = Math.sqrt(x * x + y * y + z * z)
      if (l > 0) {
        M[o] = x / l
        M[o + 1] = y / l
        M[o + 2] = z / l
      }
    }
    N = M
  }
  const { at } = mesh.middles
  const step = Math.sqrt(2 * quantile(sample(area, 20000), 0.5)) || 1
  return { count, over, area, N, at, step, noise: noiseOf(P, N, over, at, count) }
}
const sample = (A, most) => {
  const by = Math.max(1, Math.floor(A.length / most))
  return Array.from({ length: Math.floor(A.length / by) }, (_, i) => A[i * by])
}

/** How far a triangle's middle lies off the plane of its neighbours', the middle one of a sample, as one sigma of the places themselves. */
function noiseOf(P, N, over, at, count) {
  const by = Math.max(1, Math.floor(count / 20000))
  const off = []
  for (let t = 0; t < count; t += by) {
    const [a, b, c] = [over[3 * t], over[3 * t + 1], over[3 * t + 2]]
    if (a < 0 || b < 0 || c < 0) continue
    let d = 0
    for (let k = 0; k < 3; k++) d += (at[3 * t + k] - (at[3 * a + k] + at[3 * b + k] + at[3 * c + k]) / 3) * N[3 * t + k]
    off.push(Math.abs(d))
  }
  // A middle is the mean of three corners; a neighbour's shares two of them: what is left is (p − q)/3 a corner, as noise 0.47 of one place's. And the middle one of a normal's sizes is 0.6745 sigma.
  return quantile(off, 0.5) / 0.6745 / 0.47
}

/** A triangle this small beside the rest, by its area, looks any way at all: the noise of its corners turns it. */
const SLIVER = 0.2

/**
 * Everything joined to the triangle whose surface turns less than deg from one triangle to the next: { mask, count }. A
 * sliver is passed over: what lies beyond it is held to the triangle before it.
 */
export function flood(sheet, from, deg) {
  const { count, over, N, area, step } = sheet
  const mask = new Uint8Array(count)
  if (!(from >= 0 && from < count)) return { mask, count: 0 }
  const least = Math.cos((deg * Math.PI) / 180)
  const thin = (SLIVER * step * step) / 2
  const queue = new Uint32Array(count)
  /** The triangle whose way each one's neighbours are held to. */
  const by = new Uint32Array(count)
  let tail = 0
  const put = (t, way) => {
    mask[t] = 1
    by[t] = way
    queue[tail++] = t
  }
  put(from, wayAt(sheet, from, thin))
  for (let head = 0; head < tail; head++) {
    const t = queue[head]
    const w = 3 * by[t]
    for (let e = 0; e < 3; e++) {
      const s = over[3 * t + e]
      if (s < 0 || mask[s]) continue
      if (area[s] < thin) put(s, by[t])
      else if (N[w] * N[3 * s] + N[w + 1] * N[3 * s + 1] + N[w + 2] * N[3 * s + 2] >= least) put(s, s)
    }
  }
  return { mask, count: tail }
}

/** The triangle that says best which way the surface looks about a place: of those a few steps round it the one the others agree with most. */
function wayAt({ over, N, area }, from, thin) {
  const near = [from]
  for (let i = 0; i < near.length && near.length < 24; i++) for (let e = 0; e < 3; e++) if (over[3 * near[i] + e] >= 0 && !near.includes(over[3 * near[i] + e])) near.push(over[3 * near[i] + e])
  let best = from
  let most = -Infinity
  for (const t of near) {
    if (area[t] < thin) continue
    let sum = 0
    for (const s of near) sum += area[s] * Math.max(0, N[3 * t] * N[3 * s] + N[3 * t + 1] * N[3 * s + 1] + N[3 * t + 2] * N[3 * s + 2] - 0.9)
    if (sum > most) (most = sum), (best = t)
  }
  return best
}
