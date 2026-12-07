// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Even triangles (CLEANUP.md K72), as Shining's "Mesh Optimization": the mesh
// made again of triangles of one size, smaller where the surface turns.
// Botsch and Kobbelt's way, a few rounds of: edges longer than 4/3 of the size
// split, shorter than 4/5 collapsed, edges flipped toward six at each vertex,
// each vertex slid toward its ring's middle along the surface; every vertex
// that moves is put back on the mesh as it was (the nearest point of it), so
// the surface keeps its place and only the triangles change.
//
// What stays: a crease (faces meeting at over FEATURE_DEG) keeps its line:
// its vertices do not slide, it is split and collapsed only along itself, and
// its edges are neither flipped nor crossed; a corner of creases, a rim's vertices (an open mesh's edge) and a
// vertex the mesh is not a surface at (non-manifold) keep their place. The
// size where the surface turns: the chord of a circle as round as the surface
// there that strays SAG mm from it, between a fifth of the size and the size.
// Where the old surface still lies more than WITHIN from the new after, the
// size there is halved and two rounds more played, TIGHTEN times at most.
// How far the result lies from the mesh as it was is measured after, from
// the old vertices to the new surface: said as simplifying says it.
import fs from 'node:fs'
import { weldStl } from './spikes.js'
import { writeMeshStl } from '../closecloud.js'

/** Faces meeting at more than this, degrees, make a crease. */
const FEATURE_DEG = 45
/** Where the surface turns: a triangle's edge strays at most this far from it, mm. */
const SAG = 0.02
/** Rounds of split, collapse, flip, slide. */
const ROUNDS = 5
/** Where the old surface lies further than this from the new, mm, the triangles there are made smaller. */
const WITHIN = 0.08
/** At most this many times. */
const TIGHTEN = 3
/** How far a collapse or a flip may move the surface, mm. */
const KEEP = 0.02
/** The smallest size where the surface turns, of the size asked. */
const LEAST = 0.2

// Vertex flags.
const RIM = 1
const CORNER = 2
const CREASE = 4
const ODD = 8 // the mesh is not a surface here: never touched
const DEAD = 16
// Half-edge flags.
const FEATURE = 1
const GONE = 2

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a) => Math.hypot(a[0], a[1], a[2])

/** The nearest point of a triangle to p (Ericson's): [x, y, z]. */
export function nearestOnTriangle(p, a, b, c) {
  const ab = sub(b, a)
  const ac = sub(c, a)
  const ap = sub(p, a)
  const d1 = dot(ab, ap)
  const d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b)
  const d3 = dot(ab, bp)
  const d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]
  }
  const cp = sub(p, c)
  const d5 = dot(ab, cp)
  const d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]
  }
  const den = 1 / (va + vb + vc)
  const v = vb * den
  const w = vc * den
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]
}

/**
 * A fixed mesh's triangles in cells, to find the nearest point of it: { nearest(p) → { at, t, d } | null }. Cells
 * `cell` mm wide, each triangle in every cell its box meets; the search widens ring by ring until what is found is
 * nearer than the cells not yet looked in.
 */
export function triangleGrid(P, T, cell) {
  const n = T.length / 3
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      if (P[i + a] < min[a]) min[a] = P[i + a]
      if (P[i + a] > max[a]) max[a] = P[i + a]
    }
  }
  const dims = [0, 1, 2].map((a) => Math.max(1, Math.floor((max[a] - min[a]) / cell) + 1))
  const cellOf = (v, a) => Math.max(0, Math.min(dims[a] - 1, Math.floor((v - min[a]) / cell)))
  // Each triangle's cells, lowest and highest along each axis.
  const CI = new Int32Array(6 * n)
  let pairs = 0
  for (let t = 0; t < n; t++) {
    for (let a = 0; a < 3; a++) {
      const x = P[3 * T[3 * t] + a]
      const y = P[3 * T[3 * t + 1] + a]
      const z = P[3 * T[3 * t + 2] + a]
      CI[6 * t + a] = cellOf(Math.min(x, y, z), a)
      CI[6 * t + 3 + a] = cellOf(Math.max(x, y, z), a)
    }
    pairs += (CI[6 * t + 3] - CI[6 * t] + 1) * (CI[6 * t + 4] - CI[6 * t + 1] + 1) * (CI[6 * t + 5] - CI[6 * t + 2] + 1)
  }
  // Cells: an open-addressed table from a cell to its slot, then the triangles of each slot in one array.
  let size = 16
  while (size < 2 * pairs + 16) size *= 2
  const kx = new Int32Array(size).fill(-1)
  const ky = new Int32Array(size)
  const kz = new Int32Array(size)
  const slotOf = new Int32Array(size)
  let slots = 0
  const find = (x, y, z, make) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1)
    while (kx[h] !== -1 && !(kx[h] === x && ky[h] === y && kz[h] === z)) h = (h + 1) & (size - 1)
    if (kx[h] === -1) {
      if (!make) return -1
      kx[h] = x
      ky[h] = y
      kz[h] = z
      slotOf[h] = slots++
    }
    return slotOf[h]
  }
  const counts = new Int32Array(pairs + 1)
  const each = (t, fn) => {
    for (let z = CI[6 * t + 2]; z <= CI[6 * t + 5]; z++) for (let y = CI[6 * t + 1]; y <= CI[6 * t + 4]; y++) for (let x = CI[6 * t]; x <= CI[6 * t + 3]; x++) fn(x, y, z)
  }
  for (let t = 0; t < n; t++) each(t, (x, y, z) => counts[find(x, y, z, true)]++)
  const start = new Int32Array(slots + 1)
  for (let s = 0; s < slots; s++) start[s + 1] = start[s] + counts[s]
  const fill = start.slice(0, slots)
  const list = new Int32Array(start[slots])
  for (let t = 0; t < n; t++) each(t, (x, y, z) => (list[fill[find(x, y, z, false)]++] = t))
  const corner = (t, k) => {
    const i = 3 * T[3 * t + k]
    return [P[i], P[i + 1], P[i + 2]]
  }
  const seen = new Int32Array(n).fill(-1)
  let stamp = 0
  return {
    nearest(p, most = 4) {
      const c = [0, 1, 2].map((a) => Math.floor((p[a] - min[a]) / cell))
      // How far the point lies inside its own cell: a cell r rings off is at least r - 1 cells and this away.
      let inside = Infinity
      for (let a = 0; a < 3; a++) {
        const o = p[a] - min[a] - c[a] * cell
        inside = Math.min(inside, o, cell - o)
      }
      inside = Math.max(0, inside)
      let best = null
      stamp++
      for (let r = 0; r <= most; r++) {
        for (let z = c[2] - r; z <= c[2] + r; z++) {
          if (z < 0 || z >= dims[2]) continue
          for (let y = c[1] - r; y <= c[1] + r; y++) {
            if (y < 0 || y >= dims[1]) continue
            for (let x = c[0] - r; x <= c[0] + r; x++) {
              if (x < 0 || x >= dims[0]) continue
              // Only the shell of this ring: the inside was looked in before.
              if (r > 0 && Math.max(Math.abs(x - c[0]), Math.abs(y - c[1]), Math.abs(z - c[2])) < r) continue
              const s = find(x, y, z, false)
              if (s < 0) continue
              for (let j = start[s]; j < start[s + 1]; j++) {
                const t = list[j]
                if (seen[t] === stamp) continue
                seen[t] = stamp
                const cs = [corner(t, 0), corner(t, 1), corner(t, 2)]
                const q = nearestOnTriangle(p, cs[0], cs[1], cs[2])
                const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
                // atCorner: the nearest point is a corner of the old mesh, which many points near a bump all reach.
                if (!best || d < best.d) best = { at: q, t, d, atCorner: cs.includes(q) }
              }
            }
          }
        }
        // Every cell not yet looked in lies r cells and the point's depth in its own away, or more.
        if (best && best.d <= r * cell + inside) break
      }
      return best
    },
  }
}

/**
 * The size each vertex of the mesh asks for: `size` where it is flat, down to LEAST of it where it turns, the chord
 * of its roundness that strays SAG from it. Roundness from the normals smoothed over a few rings (a scan's noise is
 * not roundness), the sizes then kept from changing faster than half the distance between vertices.
 */
export function sizesOf(P, T, size) {
  const nv = P.length / 3
  const N = new Float64Array(3 * nv)
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]]
    const n = cross(sub([P[3 * b], P[3 * b + 1], P[3 * b + 2]], [P[3 * a], P[3 * a + 1], P[3 * a + 2]]), sub([P[3 * c], P[3 * c + 1], P[3 * c + 2]], [P[3 * a], P[3 * a + 1], P[3 * a + 2]]))
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * v + k] += n[k]
  }
  const norm = () => {
    for (let v = 0; v < nv; v++) {
      const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1
      for (let k = 0; k < 3; k++) N[3 * v + k] /= l
    }
  }
  norm()
  for (let pass = 0; pass < 4; pass++) {
    const S = new Float64Array(3 * nv)
    for (let t = 0; t < T.length; t += 3) {
      const s = [0, 1, 2].map((k) => N[3 * T[t] + k] + N[3 * T[t + 1] + k] + N[3 * T[t + 2] + k])
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) S[3 * T[t + j] + k] += s[k]
    }
    N.set(S)
    norm()
  }
  const L = new Float32Array(nv).fill(size)
  const least = LEAST * size
  for (let t = 0; t < T.length; t += 3) {
    for (let j = 0; j < 3; j++) {
      const a = T[t + j]
      const b = T[t + ((j + 1) % 3)]
      const d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
      if (!(d > 0)) continue
      const cos = Math.max(-1, Math.min(1, N[3 * a] * N[3 * b] + N[3 * a + 1] * N[3 * b + 1] + N[3 * a + 2] * N[3 * b + 2]))
      const k = Math.acos(cos) / d
      if (!(k > 0)) continue
      const want = Math.max(least, Math.min(size, Math.sqrt((8 * SAG) / k)))
      if (want < L[a]) L[a] = want
      if (want < L[b]) L[b] = want
    }
  }
  return grade(P, T, L)
}

/** Sizes kept from changing faster than half the distance between vertices (in place): L. */
function grade(P, T, L) {
  for (let pass = 0; pass < 6; pass++) {
    let changed = false
    for (let t = 0; t < T.length; t += 3) {
      for (let j = 0; j < 3; j++) {
        const a = T[t + j]
        const b = T[t + ((j + 1) % 3)]
        const d = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
        if (L[a] > L[b] + 0.5 * d) {
          L[a] = L[b] + 0.5 * d
          changed = true
        } else if (L[b] > L[a] + 0.5 * d) {
          L[b] = L[a] + 0.5 * d
          changed = true
        }
      }
    }
    if (!changed) break
  }
  return L
}

/** A half-edge mesh that grows: built from welded triangles, edited in place, read back as triangles. */
class Edges {
  constructor(P, T) {
    const nv = P.length / 3
    const nf = T.length / 3
    this.capV = Math.max(16, 2 * nv)
    this.capH = Math.max(48, 6 * nf)
    this.capF = Math.max(16, 2 * nf)
    this.VP = new Float64Array(3 * this.capV)
    this.VP.set(P)
    this.VH = new Int32Array(this.capV).fill(-1)
    this.VF = new Uint8Array(this.capV)
    this.VL = new Float32Array(this.capV)
    this.VV = new Int32Array(this.capV)
    this.HV = new Int32Array(this.capH)
    this.HN = new Int32Array(this.capH)
    this.HO = new Int32Array(this.capH).fill(-1)
    this.HF = new Int32Array(this.capH)
    this.HE = new Uint8Array(this.capH)
    this.FH = new Int32Array(this.capF)
    this.FD = new Uint8Array(this.capF)
    this.nv = nv
    this.nh = 0
    this.nf = 0
    const faces = new Int32Array(nv)
    for (let t = 0; t < nf; t++) {
      const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]]
      if (a === b || b === c || c === a) continue
      const f = this.nf++
      const h = this.nh
      this.nh += 3
      const vs = [a, b, c]
      for (let k = 0; k < 3; k++) {
        this.HV[h + k] = vs[(k + 1) % 3]
        this.HN[h + k] = h + ((k + 1) % 3)
        this.HF[h + k] = f
        this.VH[vs[k]] = h + k
        faces[vs[k]]++
      }
      this.FH[f] = h
    }
    // Opposites: each edge's half-edges found by its two vertices; an edge with other than two, or two the same way,
    // is no surface's: left unpaired, its vertices untouched.
    const nh = this.nh
    let size = 1
    while (size < 2 * nh) size *= 2
    const table = new Int32Array(size).fill(-1)
    const sA = new Int32Array(nh)
    const sB = new Int32Array(nh)
    const sFirst = new Int32Array(nh)
    const sCount = new Uint8Array(nh)
    const sBad = new Uint8Array(nh)
    const slotOfH = new Int32Array(nh)
    let slots = 0
    for (let h = 0; h < nh; h++) {
      const from = this.from(h)
      const to = this.HV[h]
      const lo = Math.min(from, to)
      const hi = Math.max(from, to)
      let i = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & (size - 1)
      while (table[i] >= 0 && !(sA[table[i]] === lo && sB[table[i]] === hi)) i = (i + 1) & (size - 1)
      if (table[i] < 0) {
        const s = slots++
        table[i] = s
        sA[s] = lo
        sB[s] = hi
        sFirst[s] = h
      } else {
        const s = table[i]
        if (this.from(sFirst[s]) === from) sBad[s] = 1
      }
      const s = table[i]
      if (sCount[s] < 255) sCount[s]++
      slotOfH[h] = s
    }
    for (let h = 0; h < nh; h++) {
      const s = slotOfH[h]
      if (sCount[s] === 2 && !sBad[s]) {
        if (h !== sFirst[s]) {
          this.HO[h] = sFirst[s]
          this.HO[sFirst[s]] = h
        }
      } else if (sCount[s] > 1) {
        this.VF[this.from(h)] |= ODD
        this.VF[this.HV[h]] |= ODD
      }
    }
    // Rims, valences, and a vertex whose faces are not one fan (two cones touching at a point): untouched.
    for (let h = 0; h < nh; h++) {
      this.VV[this.from(h)]++
      if (this.HO[h] < 0) {
        this.VF[this.from(h)] |= RIM
        this.VF[this.HV[h]] |= RIM
        this.VV[this.HV[h]]++
        this.VH[this.from(h)] = h
      }
    }
    for (let v = 0; v < nv; v++) {
      if (this.VH[v] < 0) {
        this.VF[v] |= DEAD
        continue
      }
      let n = 0
      let g = this.VH[v]
      do {
        n++
        g = this.HO[this.prev(g)]
      } while (g >= 0 && g !== this.VH[v] && n <= faces[v])
      if (n !== faces[v]) this.VF[v] |= ODD
    }
    // Creases: the faces either side turned by more than FEATURE_DEG.
    const cosF = Math.cos((FEATURE_DEG * Math.PI) / 180)
    const featureCount = new Uint8Array(nv)
    for (let h = 0; h < nh; h++) {
      const o = this.HO[h]
      if (o < h) continue
      const n1 = this.faceNormal(this.HF[h])
      const n2 = this.faceNormal(this.HF[o])
      if (dot(n1, n2) < cosF * len(n1) * len(n2)) {
        this.HE[h] |= FEATURE
        this.HE[o] |= FEATURE
        for (const v of [this.from(h), this.HV[h]]) if (featureCount[v] < 255) featureCount[v]++
      }
    }
    for (let v = 0; v < nv; v++) {
      if (featureCount[v] === 2) this.VF[v] |= CREASE
      else if (featureCount[v]) this.VF[v] |= CORNER
    }
  }

  prev(h) {
    return this.HN[this.HN[h]]
  }

  from(h) {
    return this.HV[this.HN[this.HN[h]]]
  }

  pos(v) {
    return [this.VP[3 * v], this.VP[3 * v + 1], this.VP[3 * v + 2]]
  }

  faceNormal(f) {
    const h = this.FH[f]
    const a = this.pos(this.from(h))
    return cross(sub(this.pos(this.HV[h]), a), sub(this.pos(this.HV[this.HN[h]]), a))
  }

  /** The half-edges out of v, in turn: [] where its fan cannot be walked. */
  outOf(v) {
    const out = []
    const s = this.VH[v]
    if (s < 0) return out
    let g = s
    do {
      out.push(g)
      g = this.HO[this.prev(g)]
      if (out.length > 200) return []
    } while (g >= 0 && g !== s)
    return out
  }

  grow() {
    const more = (A, cap, k = 1) => {
      const B = new A.constructor(cap * k)
      B.set(A)
      return B
    }
    if (this.nv + 2 > this.capV) {
      this.capV *= 2
      this.VP = more(this.VP, this.capV, 3)
      const vh = more(this.VH, this.capV)
      vh.fill(-1, this.nv)
      this.VH = vh
      this.VF = more(this.VF, this.capV)
      this.VL = more(this.VL, this.capV)
      this.VV = more(this.VV, this.capV)
    }
    if (this.nh + 8 > this.capH) {
      this.capH *= 2
      this.HV = more(this.HV, this.capH)
      this.HN = more(this.HN, this.capH)
      const ho = more(this.HO, this.capH)
      ho.fill(-1, this.nh)
      this.HO = ho
      this.HF = more(this.HF, this.capH)
      this.HE = more(this.HE, this.capH)
    }
    if (this.nf + 4 > this.capF) {
      this.capF *= 2
      this.FH = more(this.FH, this.capF)
      this.FD = more(this.FD, this.capF)
    }
  }

  /** The vertex's place along its edges' middle and the size asked of it, for a new vertex. */
  split(h) {
    this.grow()
    const { HV, HN, HO, HF, HE, FH, VH, VF, VV, VL, VP } = this
    const hn = HN[h]
    const hp = HN[hn]
    const a = HV[hp]
    const b = HV[h]
    const c = HV[hn]
    const o = HO[h]
    const m = this.nv++
    for (let k = 0; k < 3; k++) VP[3 * m + k] = (VP[3 * a + k] + VP[3 * b + k]) / 2
    VL[m] = (VL[a] + VL[b]) / 2
    const feature = HE[h] & FEATURE
    VF[m] = (feature ? CREASE : 0) | (o < 0 ? RIM : 0)
    const f1 = HF[h]
    const f3 = this.nf++
    const e1 = this.nh++
    const e2 = this.nh++
    const e3 = this.nh++
    HV[h] = m
    HV[e1] = c
    HN[h] = e1
    HN[e1] = hp
    HN[hp] = h
    HF[e1] = f1
    HV[e2] = b
    HV[e3] = m
    HN[e2] = hn
    HN[hn] = e3
    HN[e3] = e2
    HF[e2] = f3
    HF[hn] = f3
    HF[e3] = f3
    HO[e1] = e3
    HO[e3] = e1
    HE[e1] = 0
    HE[e3] = 0
    HE[e2] = feature
    FH[f1] = h
    FH[f3] = e2
    this.FD[f3] = 0
    VH[m] = e2
    VV[m] = 3
    VV[c]++
    if (o >= 0) {
      const on = HN[o]
      const op = HN[on]
      const d = HV[on]
      const f2 = HF[o]
      const f4 = this.nf++
      const e4 = this.nh++
      const e5 = this.nh++
      const e6 = this.nh++
      // o: m → a now; a → d (on); d → m (e4).
      HN[on] = e4
      HV[e4] = m
      HN[e4] = o
      HF[e4] = f2
      // f4: b → m (e5), m → d (e6), d → b (op).
      HV[e5] = m
      HV[e6] = d
      HN[e5] = e6
      HN[e6] = op
      HN[op] = e5
      HF[e5] = f4
      HF[e6] = f4
      HF[op] = f4
      HO[e2] = e5
      HO[e5] = e2
      HO[e4] = e6
      HO[e6] = e4
      HE[e4] = 0
      HE[e6] = 0
      HE[e5] = feature
      FH[f2] = o
      FH[f4] = e5
      this.FD[f4] = 0
      if (VH[b] === o) VH[b] = e5
      VV[m] = 4
      VV[d]++
    } else {
      HO[e2] = -1
    }
    return m
  }

  /** Whether u and w share an edge. */
  joined(u, w) {
    for (const g of this.outOf(u)) if (this.HV[g] === w) return true
    for (const g of this.outOf(w)) if (this.HV[g] === u) return true
    return false
  }

  flip(h) {
    const { HV, HN, HO, HF, FH, VH, VV } = this
    const o = HO[h]
    const h1 = HN[h]
    const h2 = HN[h1]
    const o1 = HN[o]
    const o2 = HN[o1]
    const a = HV[h2]
    const b = HV[h]
    const c = HV[h1]
    const d = HV[o1]
    const f1 = HF[h]
    const f2 = HF[o]
    HN[o1] = h
    HN[h] = h2
    HN[h2] = o1
    HV[h] = c
    HF[o1] = f1
    HN[h1] = o
    HN[o] = o2
    HN[o2] = h1
    HV[o] = d
    HF[h1] = f2
    FH[f1] = h
    FH[f2] = o
    if (VH[a] === h) VH[a] = o1
    if (VH[b] === o) VH[b] = h1
    VV[a]--
    VV[b]--
    VV[c]++
    VV[d]++
  }

  /** v's neighbours: its out-going half-edges' ends, and on a rim the one its last face's rim edge comes from. */
  ring(v) {
    const fan = this.outOf(v)
    const out = fan.map((g) => this.HV[g])
    if (fan.length && this.VF[v] & RIM) out.push(this.from(this.prev(fan.at(-1))))
    return out
  }

  /** v given out-going half-edge g, walked back to the one on its rim where v is on one. */
  settle(v, g) {
    if (g < 0 || this.HE[g] & GONE) return
    if (this.VF[v] & RIM) {
      const s = g
      let n = 0
      while (this.HO[g] >= 0 && n++ < 200) {
        g = this.HN[this.HO[g]]
        if (g === s) break
      }
    }
    this.VH[v] = g
  }

  /** a (from) taken into b (to) along h, b put at `at`: the two faces on the edge gone, their other edges joined. */
  collapse(h, at) {
    const { HV, HN, HO, HE, VH, VF, VV, VP } = this
    const o = HO[h]
    const h1 = HN[h]
    const h2 = HN[h1]
    const o1 = HN[o]
    const o2 = HN[o1]
    const a = HV[h2]
    const b = HV[h]
    const c = HV[h1]
    const d = HV[o1]
    const fan = this.outOf(a)
    for (const g of fan) HV[this.prev(g)] = b
    const join = (x, y, flag) => {
      if (x >= 0) {
        HO[x] = y
        HE[x] |= flag
      }
      if (y >= 0) {
        HO[y] = x
        HE[y] |= flag
      }
    }
    const p1 = HO[h1]
    const p2 = HO[h2]
    join(p1, p2, (HE[h1] | HE[h2]) & FEATURE)
    const q1 = HO[o1]
    const q2 = HO[o2]
    join(q1, q2, (HE[o1] | HE[o2]) & FEATURE)
    for (const g of [h, h1, h2, o, o1, o2]) HE[g] |= GONE
    this.FD[this.HF[h]] = 1
    this.FD[this.HF[o]] = 1
    VF[a] |= DEAD
    for (let k = 0; k < 3; k++) VP[3 * b + k] = at[k]
    VV[b] = VV[a] + VV[b] - 4
    VV[c]--
    VV[d]--
    // Each vertex the gone faces held, given an out-going half-edge still there (on its rim where it has one).
    const live = (g) => g >= 0 && !(HE[g] & GONE)
    const outFrom = (v, list) => list.find((g) => live(g) && this.from(g) === v) ?? -1
    this.settle(b, outFrom(b, [p2, q1 >= 0 ? HN[q1] : -1, p1 >= 0 ? HN[p1] : -1, q2, ...fan.filter(live)]))
    this.settle(c, outFrom(c, [p1, p2 >= 0 ? HN[p2] : -1]))
    this.settle(d, outFrom(d, [q1, q2 >= 0 ? HN[q2] : -1]))
    if (VH[b] < 0 || !live(VH[b])) VF[b] |= ODD
  }

  /** The mesh's live triangles and the vertices they use: { positions, triangles }. */
  triangles() {
    const map = new Int32Array(this.nv).fill(-1)
    const T = []
    const P = []
    for (let f = 0; f < this.nf; f++) {
      if (this.FD[f]) continue
      const h = this.FH[f]
      for (const g of [h, this.HN[h], this.HN[this.HN[h]]]) {
        const v = this.from(g)
        if (map[v] < 0) {
          map[v] = P.length / 3
          P.push(this.VP[3 * v], this.VP[3 * v + 1], this.VP[3 * v + 2])
        }
        T.push(map[v])
      }
    }
    return { positions: Float32Array.from(P), triangles: Uint32Array.from(T) }
  }
}

/**
 * The mesh made again of even triangles about `size` mm, smaller where it turns (adaptive), each new vertex on the
 * mesh as it was; without adaptive, one size everywhere (and less near the old surface where it turns sharply).
 * mesh: { positions, triangles } (welded). Returns { positions, triangles, did: { from, to, size, rounds, tightened } }.
 */
export function remesh(mesh, { size, adaptive = true, rounds = ROUNDS } = {}) {
  const P0 = mesh.positions
  const T0 = mesh.triangles
  if (!(size > 0)) throw new Error('Even triangles: a size, mm.')
  const L0 = adaptive ? sizesOf(P0, T0, size) : new Float32Array(P0.length / 3).fill(size)
  const grid = triangleGrid(P0, T0, Math.max(size, meanEdge(P0, T0)))
  // The size asked on the old triangle t: its corners' least (a corner's turn reaches its triangles).
  const sizeAt = (t) => Math.min(L0[T0[3 * t]], L0[T0[3 * t + 1]], L0[T0[3 * t + 2]])
  const m = new Edges(P0, T0)
  for (let v = 0; v < m.nv; v++) m.VL[v] = L0[v]
  const fixed = RIM | CORNER | ODD | DEAD
  // A vertex put on the old surface where that is a short step (most, mm): further, it would land on another part of
  // it (across a sharp turn, onto a sheet near by) and the edge made would be the one split again. Returns whether.
  const put = (v, most) => {
    const hit = grid.nearest(m.pos(v))
    if (!hit || !(hit.d <= most) || (hit.atCorner && hit.d > 1e-9)) return false
    for (let k = 0; k < 3; k++) m.VP[3 * v + k] = hit.at[k]
    m.VL[v] = sizeAt(hit.t)
    return true
  }
  const edgeLen = (h) => {
    const a = m.from(h)
    const b = m.HV[h]
    return Math.hypot(m.VP[3 * a] - m.VP[3 * b], m.VP[3 * a + 1] - m.VP[3 * b + 1], m.VP[3 * a + 2] - m.VP[3 * b + 2])
  }
  const asked = (h) => (m.VL[m.from(h)] + m.VL[m.HV[h]]) / 2
  const once = (h) => !(m.HE[h] & GONE) && !m.FD[m.HF[h]] && (m.HO[h] < 0 || h < m.HO[h])
  const odd = (h) => (m.VF[m.from(h)] | m.VF[m.HV[h]]) & ODD
  const roundsOf = (count) => {
    for (let round = 0; round < count; round++) {
      // Split what is too long (new vertices put on the old surface; a crease's stay on its line, a rim's on it): the
      // edges there were when the round began, the new ones next round.
      const had = m.nh
      for (let h = 0; h < had; h++) {
        if (!once(h) || odd(h)) continue
        if (edgeLen(h) > (4 / 3) * asked(h)) {
          const was = edgeLen(h)
          const v = m.split(h)
          if (!(m.VF[v] & (RIM | CREASE))) put(v, 0.4 * was)
        }
      }
      // Collapse what is too short, where nothing folds, no edge comes out too long, and the shape keeps its creases.
      for (let h = 0; h < m.nh; h++) {
        if (!once(h) || odd(h) || m.HO[h] < 0) continue
        const want = asked(h)
        if (edgeLen(h) >= 0.8 * want) continue
        for (const g of [h, m.HO[h]]) {
          if (tryCollapse(m, g, want, fixed)) break
        }
      }
      // Flip toward six edges at each vertex (four on a rim), where the two faces lie nearly flat.
      for (let h = 0; h < m.nh; h++) {
        if (!once(h) || odd(h) || m.HO[h] < 0 || m.HE[h] & FEATURE) continue
        tryFlip(m, h)
      }
      // Slide each free vertex toward its ring's middle along the surface, then onto the old surface again.
      slide(m, put)
      // Slivers made fat: flipped where the angles facing an edge add to more than half a turn.
      for (let h = 0; h < m.nh; h++) {
        if (!once(h) || odd(h) || m.HO[h] < 0 || m.HE[h] & FEATURE) continue
        tryFlip(m, h, true)
      }
    }
  }
  roundsOf(rounds)
  // Where the old surface still lies further than WITHIN from the new, the size there halved and two rounds more.
  let out = m.triangles()
  let tightened = 0
  for (let pass = 0; pass < TIGHTEN; pass++) {
    const near = triangleGrid(out.positions, out.triangles, Math.max(size, 0.05))
    let far = 0
    for (let v = 0; v < L0.length; v++) {
      const hit = near.nearest([P0[3 * v], P0[3 * v + 1], P0[3 * v + 2]], 8)
      if (hit && hit.d > WITHIN && L0[v] > LEAST * size) {
        L0[v] = Math.max(LEAST * size, L0[v] / 2)
        far++
      }
    }
    if (!far) break
    tightened += far
    grade(P0, T0, L0)
    for (let v = 0; v < m.nv; v++) {
      if (m.VF[v] & DEAD) continue
      const hit = grid.nearest(m.pos(v))
      if (hit) m.VL[v] = sizeAt(hit.t)
    }
    roundsOf(2)
    out = m.triangles()
  }
  return { ...out, did: { from: T0.length / 3, to: out.triangles.length / 3, size, rounds, tightened } }
}

function meanEdge(P, T) {
  let s = 0
  const n = Math.min(T.length / 3, 20000)
  for (let t = 0; t < n; t++) {
    const [a, b] = [T[3 * t], T[3 * t + 1]]
    s += Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
  }
  return n ? s / n : 1
}

function tryCollapse(m, h, want, fixed) {
  const { HV, HN, HO, HE, VF } = m
  const a = m.from(h)
  const b = HV[h]
  if (VF[a] & fixed) return false
  if (VF[b] & ODD) return false
  // A crease's vertex goes only along its crease, into the next of it.
  if (VF[a] & CREASE && (!(HE[h] & FEATURE) || !(VF[b] & (CREASE | CORNER)))) return false
  if (!(VF[a] & CREASE) && HE[h] & FEATURE) return false
  const c = HV[HN[h]]
  const d = HV[HN[HO[h]]]
  // Three neighbours or fewer at any of the four: the collapse would double a face.
  if (m.VV[a] <= 3 || m.VV[b] <= 3 || m.VV[c] <= 3 || m.VV[d] <= 3) return false
  const fanA = m.outOf(a)
  const fanB = m.outOf(b)
  if (!fanA.length || !fanB.length) return false
  // The link condition: a and b share only c and d.
  const nbA = new Set(m.ring(a))
  let shared = 0
  for (const w of m.ring(b)) if (nbA.has(w)) shared++
  if (shared !== 2) return false
  // Where b goes: halfway where both are free to move, else where b is.
  const free = !(VF[b] & (RIM | CORNER | CREASE))
  const halfway = free && !(VF[a] & CREASE)
  const at = halfway ? m.pos(a).map((x, k) => (x + m.VP[3 * b + k]) / 2) : m.pos(b)
  const most = (4 / 3) * want
  // No face round a or b folds over, and no edge to where b goes comes out too long.
  const check = (fan) => {
    for (const g of fan) {
      const f = m.HF[g]
      if (f === m.HF[h] || f === m.HF[HO[h]]) continue
      const g1 = HN[g]
      const g2 = HN[g1]
      const ps = [g, g1, g2].map((x) => m.from(x))
      const old = ps.map((v) => m.pos(v))
      const now = ps.map((v) => (v === a || v === b ? at : m.pos(v)))
      const n0 = cross(sub(old[1], old[0]), sub(old[2], old[0]))
      const n1 = cross(sub(now[1], now[0]), sub(now[2], now[0]))
      const l1 = len(n1)
      if (!(l1 > 1e-12) || dot(n0, n1) < 0.5 * len(n0) * l1) return false
      for (let k = 0; k < 3; k++) if ((ps[k] === a || ps[k] === b) && (len(sub(now[k], now[(k + 1) % 3])) > most || len(sub(now[k], now[(k + 2) % 3])) > most)) return false
    }
    return true
  }
  if (!check(fanA) || !check(fanB)) return false
  // Nor does the surface move: a, and b where it moves, lie within KEEP of the faces they leave.
  const faces = []
  for (const g of [...fanA, ...fanB]) {
    const f = m.HF[g]
    if (f === m.HF[h] || f === m.HF[HO[h]]) continue
    const g1 = HN[g]
    faces.push([g, g1, HN[g1]].map((x) => m.from(x)).map((v) => (v === a || v === b ? at : m.pos(v))))
  }
  const off = (p) => faces.reduce((d, [x, y, z]) => Math.min(d, len(sub(nearestOnTriangle(p, x, y, z), p))), Infinity)
  if (off(m.pos(a)) > KEEP || (halfway && off(m.pos(b)) > KEEP)) return false
  m.collapse(h, at)
  return true
}

/**
 * Flip h where it brings the four vertices nearer six edges each (four on a rim), or with delaunay, where the two
 * angles facing it add to more than half a turn (a sliver made fat).
 */
function tryFlip(m, h, delaunay = false) {
  const { HV, HN, HO, VF, VV } = m
  const o = HO[h]
  const a = m.from(h)
  const b = HV[h]
  const c = HV[HN[h]]
  const d = HV[HN[o]]
  if (c === d || (VF[a] | VF[b] | VF[c] | VF[d]) & ODD) return false
  if (VV[a] <= 3 || VV[b] <= 3) return false
  const [pa, pb, pc, pd] = [a, b, c, d].map((v) => m.pos(v))
  if (delaunay) {
    const at = (p, q, r) => Math.acos(Math.max(-1, Math.min(1, dot(sub(q, p), sub(r, p)) / (len(sub(q, p)) * len(sub(r, p)) || 1))))
    if (at(pc, pa, pb) + at(pd, pa, pb) <= Math.PI + 1e-9) return false
  } else {
    const goal = (v) => (VF[v] & RIM ? 4 : 6)
    const off = (v, k) => Math.abs(VV[v] + k - goal(v))
    if (off(a, -1) + off(b, -1) + off(c, 1) + off(d, 1) >= off(a, 0) + off(b, 0) + off(c, 0) + off(d, 0)) return false
  }
  // The two faces nearly flat (for valence), and both new ones facing the same way as they did.
  const n1 = cross(sub(pb, pa), sub(pc, pa))
  const n2 = cross(sub(pa, pb), sub(pd, pb))
  if (!delaunay && dot(n1, n2) < Math.cos((20 * Math.PI) / 180) * len(n1) * len(n2)) return false
  const n = [n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]]
  const m1 = cross(sub(pd, pa), sub(pc, pa))
  const m2 = cross(sub(pc, pb), sub(pd, pb))
  if (dot(m1, n) <= 0 || dot(m2, n) <= 0) return false
  // The surface stays: the old edge's middle within KEEP of the new faces, the new edge's of the old.
  const mid = (p, q) => p.map((x, k) => (x + q[k]) / 2)
  const away = (p, tris) => tris.reduce((dd, [x, y, z]) => Math.min(dd, len(sub(nearestOnTriangle(p, x, y, z), p))), Infinity)
  if (away(mid(pa, pb), [[pa, pd, pc], [pb, pc, pd]]) > KEEP || away(mid(pc, pd), [[pa, pb, pc], [pb, pa, pd]]) > KEEP) return false
  if (m.joined(c, d)) return false
  m.flip(h)
  return true
}

function slide(m, put) {
  const moves = []
  for (let v = 0; v < m.nv; v++) {
    const f = m.VF[v]
    // A rim, a corner, a crease (its line kept by splits and collapses along it) and what is no surface stay put.
    if (f & (RIM | CORNER | CREASE | ODD | DEAD)) continue
    const fan = m.outOf(v)
    if (fan.length < 3) continue
    const p = m.pos(v)
    const nrm = [0, 0, 0]
    const mid = [0, 0, 0]
    let w = 0
    for (const g of fan) {
      const q = m.pos(m.HV[g])
      const r = m.pos(m.HV[m.HN[g]])
      const n = cross(sub(q, p), sub(r, p))
      const area = len(n)
      for (let k = 0; k < 3; k++) {
        nrm[k] += n[k]
        mid[k] += ((p[k] + q[k] + r[k]) / 3) * area
      }
      w += area
    }
    if (!(w > 0)) continue
    const nl = len(nrm) || 1
    const step = mid.map((x, k) => x / w - p[k])
    const along = dot(step, nrm) / nl
    moves.push([v, step.map((x, k) => p[k] + x - (along * nrm[k]) / nl)])
  }
  for (const [v, q] of moves) {
    const was = m.pos(v)
    for (let k = 0; k < 3; k++) m.VP[3 * v + k] = q[k]
    // Back where it was if the surface is not a short step from where it slid.
    // And back if it landed on a neighbour.
    if (!put(v, 0.5 * len(sub(q, was)) + KEEP) || m.ring(v).some((w) => len(sub(m.pos(w), m.pos(v))) < 1e-4)) for (let k = 0; k < 3; k++) m.VP[3 * v + k] = was[k]
  }
}

/**
 * How far the old surface lies from the new: the old vertices' distances to it (at most `most` of them, spread
 * evenly): { max, p999, rms } mm.
 */
export function strayOf(oldMesh, newMesh, { most = 200000 } = {}) {
  const grid = triangleGrid(newMesh.positions, newMesh.triangles, Math.max(meanEdge(newMesh.positions, newMesh.triangles), 0.05))
  const P = oldMesh.positions
  const n = P.length / 3
  const step = Math.max(1, Math.floor(n / most))
  const ds = []
  for (let v = 0; v < n; v += step) {
    const hit = grid.nearest([P[3 * v], P[3 * v + 1], P[3 * v + 2]], 8)
    if (hit) ds.push(hit.d)
  }
  ds.sort((x, y) => x - y)
  const r3 = (x) => +x.toFixed(3)
  const rms = Math.sqrt(ds.reduce((s, d) => s + d * d, 0) / Math.max(1, ds.length))
  return { max: r3(ds.at(-1) ?? 0), p999: r3(ds[Math.min(ds.length - 1, Math.floor(0.999 * ds.length))] ?? 0), rms: r3(rms) }
}

/** An STL made again of even triangles, written to another: { from, to, size, deviation, ms }. */
export function remeshStl(inFile, outFile, { size = null, adaptive = true } = {}) {
  const t0 = Date.now()
  const mesh = weldStl(fs.readFileSync(inFile))
  const s = size > 0 ? size : +meanEdge(mesh.positions, mesh.triangles).toFixed(3)
  const r = remesh(mesh, { size: s, adaptive })
  writeMeshStl(outFile, r)
  return { ...r.did, adaptive, deviation: strayOf(mesh, r), ms: Date.now() - t0 }
}
