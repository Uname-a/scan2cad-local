// SPDX-License-Identifier: AGPL-3.0-only
// Scan advice in plain words (ROADMAP B5): where the scan reads noisy or is
// missing, and the usual causes — a shiny, dark or clear surface scattering
// the scanner's light (a light coat of spray helps, its thickness then taken
// off), a side the part stood on, a hole too deep to see into. The findings
// are numbers here; the page words them in the app's language.

/** A face reads noisy past this many times the scan's usual scatter, and at least NOISY_MM. */
export const NOISY_TIMES = 2.5
export const NOISY_MM = 0.02
/** Of the part's surface, the share with no scan near it past which it is said. */
export const MISSING_PCT = 5

const r3 = (v) => Math.round(v * 1000) / 1000
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}

/** The area-weighted median of faces' scatter: the scatter half the area reads under. */
function areaMedian(faces) {
  const total = faces.reduce((t, r) => t + r.area, 0)
  let acc = 0
  return [...faces].sort((x, y) => x.sigma - y.sigma).find((r) => (acc += r.area) >= total / 2)?.sigma ?? null
}

/**
 * The flat faces that may read noisy (scan_segment's regions: { sigma, area,
 * box, curved }): a face's scatter about its plane past NOISY_TIMES that of
 * the other flat faces (their area-weighted median, the face itself left out:
 * a noisy face the largest would otherwise set the measure) and NOISY_MM, at
 * minShare of the flat area at least. A face's scatter is also its curve — a
 * shallow dome cut into flat pieces reads the same — so each is checked on
 * the points themselves (localScatter) before it is said, against others:
 * the largest faces not taken for noisy, read the same way. Returns { rest,
 * faces: [{ area, sigma, box }], others: [{ area, box }] } or null.
 */
export function noisyCandidates(seg, { minShare = 0.01, minArea = 20, others = 3 } = {}) {
  const flat = (seg?.regions ?? []).filter((r) => !r.curved && Number(r.sigma) > 0 && Number(r.area) > 0)
  if (flat.length < 2) return null
  const total = flat.reduce((t, r) => t + r.area, 0)
  const picked = flat.filter((r) => {
    const rest = areaMedian(flat.filter((o) => o !== r))
    return rest > 0 && r.sigma >= Math.max(NOISY_TIMES * rest, NOISY_MM) && r.area >= Math.max(minArea, minShare * total) && r.box
  })
  if (!picked.length) return null
  const quiet = flat.filter((r) => !picked.includes(r) && r.box).sort((x, y) => y.area - x.area)
  return {
    rest: r3(areaMedian(quiet.length ? quiet : flat)),
    faces: picked
      .sort((x, y) => y.area - x.area)
      .slice(0, 12)
      .map((r) => ({ area: Math.round(r.area), sigma: r3(r.sigma), box: r.box })),
    others: quiet.slice(0, others).map((r) => ({ area: Math.round(r.area), box: r.box })),
  }
}

/**
 * The spread of points about the plane that fits them best: the square root
 * of their covariance's least eigenvalue (the mean squared distance to that
 * plane), by the trigonometric solution for a symmetric 3 × 3. P: positions,
 * ids: which. mm.
 */
export function planeSpread(P, ids) {
  const n = ids.length
  const m = [0, 1, 2].map((k) => ids.reduce((s, j) => s + P[3 * j + k], 0) / n)
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0
  for (const j of ids) {
    const x = P[3 * j] - m[0]
    const y = P[3 * j + 1] - m[1]
    const z = P[3 * j + 2] - m[2]
    a += x * x
    b += y * y
    c += z * z
    d += x * y
    e += y * z
    f += x * z
  }
  ;[a, b, c, d, e, f] = [a, b, c, d, e, f].map((v) => v / n)
  const off = d * d + e * e + f * f
  const q = (a + b + c) / 3
  const p2 = (a - q) ** 2 + (b - q) ** 2 + (c - q) ** 2 + 2 * off
  if (!(p2 > 0)) return Math.sqrt(Math.max(0, q))
  const p = Math.sqrt(p2 / 6)
  const B = [(a - q) / p, d / p, f / p, d / p, (b - q) / p, e / p, f / p, e / p, (c - q) / p]
  const det = B[0] * (B[4] * B[8] - B[5] * B[7]) - B[1] * (B[3] * B[8] - B[5] * B[6]) + B[2] * (B[3] * B[7] - B[4] * B[6])
  const phi = Math.acos(Math.min(1, Math.max(-1, det / 2))) / 3
  // The three eigenvalues are q + 2p cos(phi + 2πk/3); the least is k = 1.
  const least = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3)
  return Math.sqrt(Math.max(0, least))
}

/**
 * The scan's own scatter inside a box, where a curve does not count: for up
 * to samples points there, the spread of their neighbours within radius mm
 * about the plane that fits them best (a shallow curve bends a
 * millimetre-wide patch by microns). cloud: { count, positions }. Returns
 * the median spread, mm, or null where too few points.
 */
export function localScatter(cloud, box, { radius = 1, samples = 200, minNeighbours = 8 } = {}) {
  const P = cloud?.positions
  if (!P || !box) return null
  const inside = []
  for (let i = 0; i < cloud.count; i++) {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    if (x >= box.min[0] - radius && x <= box.max[0] + radius && y >= box.min[1] - radius && y <= box.max[1] + radius && z >= box.min[2] - radius && z <= box.max[2] + radius) inside.push(i)
  }
  if (inside.length < minNeighbours * 4) return null
  // A grid of radius-sized cells: each point's neighbours from its cell and the 26 round it.
  const key = (i) => `${Math.floor(P[3 * i] / radius)},${Math.floor(P[3 * i + 1] / radius)},${Math.floor(P[3 * i + 2] / radius)}`
  const grid = new Map()
  for (const i of inside) {
    const k = key(i)
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  }
  const inBox = (i) => [0, 1, 2].every((k) => P[3 * i + k] >= box.min[k] && P[3 * i + k] <= box.max[k])
  const centres = inside.filter(inBox)
  const step = Math.max(1, Math.floor(centres.length / samples))
  const spreads = []
  const r2 = radius * radius
  for (let c = 0; c < centres.length; c += step) {
    const i = centres[c]
    const [cx, cy, cz] = [0, 1, 2].map((k) => Math.floor(P[3 * i + k] / radius))
    const near = []
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
      const d = [0, 1, 2].map((k) => P[3 * j + k] - P[3 * i + k])
      if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] <= r2) near.push(j)
    }
    if (near.length < minNeighbours) continue
    spreads.push(planeSpread(P, near))
  }
  return spreads.length ? median(spreads) : null
}

/**
 * The faces that read noisy, said: candidates (noisyCandidates); scatters,
 * the local scatter (localScatter) of its faces then of its others, in that
 * order, null where unread; noise: the scan's own (scan_qa's median scatter
 * of small plane fits), the measure where no other face was read. A face
 * counts where its scatter is past NOISY_TIMES the others' (their median) and
 * 0.01 mm more. Returns { faces, area, sigma (their median scatter), rest
 * (the others'), boxes } or null.
 */
export function noisySummary(candidates, scatters, noise) {
  if (!candidates?.faces?.length) return null
  const nf = candidates.faces.length
  const theirs = (scatters ?? []).slice(nf).filter(Number.isFinite)
  const base = theirs.length ? median(theirs) : Number(noise) > 0 ? Number(noise) : candidates.rest
  if (!(base > 0)) return null
  const kept = candidates.faces.map((f, k) => ({ ...f, local: scatters?.[k] })).filter((f) => Number.isFinite(f.local) && f.local >= Math.max(NOISY_TIMES * base, base + 0.01))
  if (!kept.length) return null
  return { faces: kept.length, area: kept.reduce((t, f) => t + f.area, 0), sigma: r3(median(kept.map((f) => f.local))), rest: r3(base), boxes: kept.slice(0, 6).map((f) => f.box) }
}

/** The sides of the part in its run axes: "-z" its side facing −Z. Which one stood on the table the axes do not say. */
export const SIDES = ['-x', '+x', '-y', '+y', '-z', '+z']

/**
 * The sides no scan showed as a face (profile.js faceExtents: { lo, hi, from:
 * ['face' | 'bounds', …] } along X, Y, Z): "-z" for the low end along Z not
 * seen. Returns the list, in SIDES' order.
 */
export function unseenSides(ends) {
  const out = []
  for (const [i, a] of ['x', 'y', 'z'].entries()) {
    const from = ends?.[i]?.from
    if (!Array.isArray(from)) continue
    if (from[0] !== 'face') out.push(`-${a}`)
    if (from[1] !== 'face') out.push(`+${a}`)
  }
  return out
}

/**
 * The advice, as numbers for the page to word: [{ kind: 'noisy', faces,
 * area, sigma, rest, sprayed, boxes } | { kind: 'missing', pct, unseen }]. noisy:
 * noisySummary's; inferredPct: the part's surface with no scan near it
 * (provenance.js); unseen: unseenSides's; sprayMm: the spray the job was
 * given.
 */
export function scanAdvice({ noisy = null, inferredPct = null, unseen = [], sprayMm = null } = {}) {
  const out = []
  if (noisy) out.push({ kind: 'noisy', faces: noisy.faces, area: noisy.area, sigma: noisy.sigma, rest: noisy.rest, sprayed: Number(sprayMm) > 0, ...(noisy.boxes?.length ? { boxes: noisy.boxes } : {}) })
  if (Number(inferredPct) >= MISSING_PCT) out.push({ kind: 'missing', pct: Math.round(inferredPct), unseen: (unseen ?? []).filter((s) => SIDES.includes(s)) })
  return out
}
