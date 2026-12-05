// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The marker map solved as a whole (CAPTURE.md Y64): every placed frame's
// places and every dot's together, so that error does not pile up along a
// scan. Each sighting says the dot, seen at a in the camera, lies at pose · a;
// the dots and the places are moved together until the sightings agree best
// (Gauss-Newton, sightings far off weighed down). The places are taken out
// first, frame by frame, leaving a system in the dots alone, which are few
// beside the frames.
//
// A frame: { pose (4 x 4, row by row, world = pose · p), obs: [[a, dot index]],
// held? }. A dot: [x, y, z]. A held frame (the first, say) and held dots (a
// global marker map) do not move; at least one or the other must be given.

const huber = (e, k) => (e <= k ? 1 : k / e)

// Rotation by the vector w (its length the angle), as a 3 x 3 row by row.
function rodrigues(w) {
  const th = Math.hypot(w[0], w[1], w[2])
  if (th < 1e-12) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1]
  const k = [w[0] / th, w[1] / th, w[2] / th]
  const c = Math.cos(th), s = Math.sin(th), v = 1 - c
  return [
    c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s,
    k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s,
    k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v,
  ]
}

// Cholesky in place of a symmetric positive n x n (row by row); false when it is not.
function cholesky(A, n) {
  for (let j = 0; j < n; j++) {
    let s = A[j * n + j]
    for (let k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k]
    if (!(s > 0)) return false
    const d = Math.sqrt(s)
    A[j * n + j] = d
    for (let i = j + 1; i < n; i++) {
      let t = A[i * n + j]
      const ri = i * n, rj = j * n
      for (let k = 0; k < j; k++) t -= A[ri + k] * A[rj + k]
      A[ri + j] = t / d
    }
  }
  return true
}

// Solves L Lᵀ x = b in place of b, L from cholesky.
function cholSolve(L, n, b) {
  for (let i = 0; i < n; i++) {
    let s = b[i]
    for (let k = 0; k < i; k++) s -= L[i * n + k] * b[k]
    b[i] = s / L[i * n + i]
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * b[k]
    b[i] = s / L[i * n + i]
  }
  return b
}

/**
 * Solves the map. frames, dots as above; heldDots: a set (or array) of dot indices that do not move. rounds: most
 * Gauss-Newton rounds (each ends early once nothing moves more than `still` mm). k: mm past which a sighting is weighed
 * down. Returns { poses, dots, rms (before, after: mm, over the sightings), rounds, ms } and leaves the inputs as they
 * were.
 */
export function solveMap(frames, dots, { heldDots = [], rounds = 8, k = 0.15, still = 1e-4, damping = 1e-6 } = {}) {
  const t0 = performance.now()
  const held = new Set(heldDots)
  const P = frames.map((f) => Float64Array.from(f.pose))
  const D = dots.map((p) => [p[0], p[1], p[2]])
  // Only dots with a sighting are solved; the rest stay where they are.
  const used = new Set()
  for (const f of frames) for (const [, d] of f.obs) used.add(d)
  const free = [...used].filter((d) => !held.has(d))
  const col = new Map(free.map((d, i) => [d, i]))
  const n = 3 * free.length
  if (!frames.some((f) => f.held) && held.size === 0) throw new Error('solveMap: nothing held, so nothing fixes the map in place.')
  const rmsNow = () => {
    let s = 0, c = 0
    frames.forEach((f, j) => {
      const p = P[j]
      for (const [a, d] of f.obs) {
        const q = D[d]
        const x = p[0] * a[0] + p[1] * a[1] + p[2] * a[2] + p[3] - q[0]
        const y = p[4] * a[0] + p[5] * a[1] + p[6] * a[2] + p[7] - q[1]
        const z = p[8] * a[0] + p[9] * a[1] + p[10] * a[2] + p[11] - q[2]
        s += x * x + y * y + z * z
        c++
      }
    })
    return c ? Math.sqrt(s / c) : 0
  }
  const before = rmsNow()
  let done = 0
  for (let round = 0; round < rounds; round++) {
    done++
    const S = new Float64Array(n * n)
    const g = new Float64Array(n)
    const keep = [] // per moving frame: { j, Ui (6 x 6 inverse, as its Cholesky), gf, dots: [col], W: [6 x 3 per dot] }
    for (let j = 0; j < frames.length; j++) {
      const f = frames[j], p = P[j]
      const moving = !f.held
      const U = new Float64Array(36), gf = new Float64Array(6)
      const per = new Map() // col → W (6 x 3, row by row)
      for (const [a, d] of f.obs) {
        const ra = [p[0] * a[0] + p[1] * a[1] + p[2] * a[2], p[4] * a[0] + p[5] * a[1] + p[6] * a[2], p[8] * a[0] + p[9] * a[1] + p[10] * a[2]]
        const q = D[d]
        const r = [ra[0] + p[3] - q[0], ra[1] + p[7] - q[1], ra[2] + p[11] - q[2]]
        const w = huber(Math.hypot(r[0], r[1], r[2]), k)
        const c = col.get(d)
        if (c !== undefined) {
          // V += w I, g_d += w r.
          for (let a3 = 0; a3 < 3; a3++) {
            S[(3 * c + a3) * n + 3 * c + a3] += w
            g[3 * c + a3] += w * r[a3]
          }
        }
        if (!moving) continue
        // J (3 x 6) = [ -[ra]x | I ]: the turn about the camera's own centre, then the shift.
        const J = [
          [0, ra[2], -ra[1], 1, 0, 0],
          [-ra[2], 0, ra[0], 0, 1, 0],
          [ra[1], -ra[0], 0, 0, 0, 1],
        ]
        for (let x = 0; x < 6; x++) {
          for (let y = 0; y < 6; y++) U[6 * x + y] += w * (J[0][x] * J[0][y] + J[1][x] * J[1][y] + J[2][x] * J[2][y])
          gf[x] -= w * (J[0][x] * r[0] + J[1][x] * r[1] + J[2][x] * r[2])
        }
        if (c !== undefined) {
          let W = per.get(c)
          if (!W) per.set(c, (W = new Float64Array(18)))
          for (let x = 0; x < 6; x++) for (let y = 0; y < 3; y++) W[3 * x + y] -= w * J[y][x]
        }
      }
      if (!moving) continue
      // Each by its own size: the turns' terms are some 10^5 the shifts' (points 300 mm out), and a damping scaled to
      // their mean held the shifts back for dozens of rounds.
      for (let x = 0; x < 6; x++) U[7 * x] = U[7 * x] * (1 + damping) + 1e-12
      if (!cholesky(U, 6)) continue
      const cols = [...per.keys()], Ws = cols.map((c) => per.get(c))
      // X = U⁻¹ W, per dot; then S -= Wᵀ X and g -= Wᵀ U⁻¹ gf.
      const X = Ws.map((W) => {
        const out = new Float64Array(18)
        for (let y = 0; y < 3; y++) {
          const b = new Float64Array(6)
          for (let x = 0; x < 6; x++) b[x] = W[3 * x + y]
          cholSolve(U, 6, b)
          for (let x = 0; x < 6; x++) out[3 * x + y] = b[x]
        }
        return out
      })
      const ug = cholSolve(U, 6, Float64Array.from(gf))
      for (let s1 = 0; s1 < cols.length; s1++) {
        const c1 = cols[s1], W1 = Ws[s1]
        for (let y = 0; y < 3; y++) {
          let t = 0
          for (let x = 0; x < 6; x++) t += W1[3 * x + y] * ug[x]
          g[3 * c1 + y] -= t
        }
        for (let s2 = 0; s2 < cols.length; s2++) {
          const c2 = cols[s2], X2 = X[s2]
          for (let y1 = 0; y1 < 3; y1++) for (let y2 = 0; y2 < 3; y2++) {
            let t = 0
            for (let x = 0; x < 6; x++) t += W1[3 * x + y1] * X2[3 * x + y2]
            S[(3 * c1 + y1) * n + 3 * c2 + y2] -= t
          }
        }
      }
      keep.push({ j, U, gf, cols, Ws })
    }
    let delta = new Float64Array(n)
    if (n) {
      for (let i = 0; i < n; i++) S[i * n + i] *= 1 + damping
      if (!cholesky(S, n)) break // a dot that only one held place fixes, or none: leave the map as it is
      delta = cholSolve(S, n, g)
    }
    let most = 0
    for (const [d, c] of col) for (let a3 = 0; a3 < 3; a3++) {
      D[d][a3] += delta[3 * c + a3]
      most = Math.max(most, Math.abs(delta[3 * c + a3]))
    }
    for (const { j, U, gf, cols, Ws } of keep) {
      // ξ = U⁻¹ (gf - Σ W δ).
      const b = Float64Array.from(gf)
      cols.forEach((c, s1) => {
        const W = Ws[s1]
        for (let x = 0; x < 6; x++) b[x] -= W[3 * x] * delta[3 * c] + W[3 * x + 1] * delta[3 * c + 1] + W[3 * x + 2] * delta[3 * c + 2]
      })
      cholSolve(U, 6, b)
      const R = rodrigues([b[0], b[1], b[2]])
      const p = P[j]
      const old = [p[0], p[1], p[2], p[4], p[5], p[6], p[8], p[9], p[10]]
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) p[4 * r + c] = R[3 * r] * old[c] + R[3 * r + 1] * old[3 + c] + R[3 * r + 2] * old[6 + c]
      p[3] += b[3]
      p[7] += b[4]
      p[11] += b[5]
      most = Math.max(most, Math.abs(b[3]), Math.abs(b[4]), Math.abs(b[5]), 300 * Math.hypot(b[0], b[1], b[2]))
    }
    if (most < still) break
  }
  return { poses: P, dots: D, rms: { before, after: rmsNow() }, rounds: done, ms: performance.now() - t0 }
}
