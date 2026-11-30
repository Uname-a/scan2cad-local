// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Bent round bars — a pegboard hook, a handle, a wire form — read off the
// scan and swept (AUDIT Q5). The built-in route builds a part from profiles
// extruded along an axis: a round bar that bends up, across and out comes
// out of that as a stack of slabs, stepped where it should be round (the M12
// charger adapter's hooks, 1.8 mm off at worst). Here each bar is found and
// built as a designer would: a circle swept along its centreline.
//
// Found in three readings of the scan. The engine's segmentation gives the
// round surfaces (scan.segment curvedRuns): a cylinder of small radius is a
// bar's straight, its axis read off its strips. The engine's tube trace
// (scan.tube_trace) follows it and says its size — round, and how long. A bar
// bends tighter than a trace can follow (a hook's bend is about its own
// radius), so the bend is read from the scan cut through the bar's own plane:
// there the bar is a band 2r wide, each straight midway between two parallel
// sides, a chamfered bend a single side moved in by r. The centreline is
// walked from the bar's free end, straight to bend to straight, until it runs
// into the part (barCentreline). Then the stepped slabs round it are cleared
// (a sweep of twice its radius, cut) and the bar swept in their place,
// joined; the part read against the scan before and after, and everything
// taken back where it fits worse.

const add = (a, b) => a.map((x, i) => x + b[i])
const sub = (a, b) => a.map((x, i) => x - b[i])
const mul = (a, k) => a.map((x) => x * k)
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const len = (a) => Math.sqrt(dot(a, a))
const unit = (a) => mul(a, 1 / (len(a) || 1))
const perp = (d) => [-d[1], d[0]]
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0]
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d

/** A bar's straights within this angle are one line. */
const PARALLEL_DEG = 2
/** A bend turns by at least this much, degrees. */
const MIN_TURN_DEG = 10

/**
 * Where to look for bars: the round surfaces of the scan's segmentation
 * (scan.segment with curvedRuns) that are cylinders of radius minRadius to
 * maxRadius, each with a point on its axis — its strips' points moved in by
 * the radius against their normals, averaged — and its axis. Largest first.
 */
export function barSeeds(seg, { minRadius = 0.75, maxRadius = 6, maxSigma = 0.05 } = {}) {
  const regions = new Map((seg?.regions ?? []).map((r) => [r.id, r]))
  const out = []
  for (const run of seg?.curvedRuns ?? []) {
    const c = run.cylinder
    if (!c || !(c.radius >= minRadius && c.radius <= maxRadius) || !(c.sigma <= maxSigma)) continue
    const strips = (run.regions ?? []).map((id) => regions.get(id)).filter((r) => r && Array.isArray(r.point) && Array.isArray(r.normal))
    if (!strips.length) continue
    const centres = strips.map((r) => sub(r.point, mul(unit(r.normal), c.radius)))
    const point = mul(centres.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / centres.length)
    out.push({ point, dir: unit(c.axis), r: c.radius, area: run.area ?? 0 })
  }
  return out.sort((a, b) => b.area - a.area)
}

/**
 * A traced tube that is one round straight: its axis from end to end and its
 * radius, or null (a bend in it, an oval, nothing found).
 */
export function straightOf(trace, { roundness = 0.06 } = {}) {
  const pts = trace?.route?.points
  const run = trace?.runs?.[0]
  if (!Array.isArray(pts) || pts.length !== 2 || !run || !(run.major > 0) || !(run.minor > 0)) return null
  if ((run.major - run.minor) / run.major > roundness) return null
  return { a: pts[0], b: pts[1], r: round((run.major + run.minor) / 4, 4) }
}

/**
 * A traced tube that is one round bar bent in any planes — the engine's trace follows a bend as wide as the bar or wider,
 * whichever way it turns: { r, points: the straights' corners from end to end, turns: degrees per bend, bendRadius }, or
 * null (no bend, an oval, a branch, bends of different radii, or of less than the bar's own).
 */
export function tubeOf(trace, { roundness = 0.06 } = {}) {
  const runs = trace?.runs
  if (!Array.isArray(runs) || runs.length < 3 || runs.length % 2 === 0) return null
  if (!runs.every((x, i) => x?.kind === (i % 2 ? 'bend' : 'straight') && x.major > 0 && x.minor > 0 && (x.major - x.minor) / x.major <= roundness)) return null
  const radii = runs.map((x) => (x.major + x.minor) / 4)
  const r = radii.reduce((s, x) => s + x, 0) / radii.length
  if (radii.some((x) => Math.abs(x - r) > 0.05 * r)) return null
  const bends = runs.filter((x) => x.kind === 'bend')
  if (bends.some((x) => !Array.isArray(x.corner) || !(x.radius > 0))) return null
  const bendRadius = bends.reduce((s, x) => s + x.radius, 0) / bends.length
  if (!(bendRadius > 1.001 * r) || bends.some((x) => Math.abs(x.radius - bendRadius) > 0.1 * bendRadius)) return null
  const [first, last] = [runs[0].from, runs.at(-1).to]
  if (!Array.isArray(first) || !Array.isArray(last)) return null
  const points = [first, ...bends.map((x) => x.corner), last].map((p) => p.map((x) => round(x, 4)))
  const turns = []
  for (let i = 1; i < points.length - 1; i++) turns.push(round((Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(points[i], points[i - 1])), unit(sub(points[i + 1], points[i])))))) * 180) / Math.PI, 2))
  return { r: round(r, 4), points, turns, bendRadius: round(bendRadius, 3) }
}

/** The bent round bars the scan shows, as tubeOf has them: each round run of the scan traced, each bar once. */
export async function tracedBars({ tryCall, minRadius = 0.75, maxRadius = 15, maxSeeds = 12 }) {
  const seg = await whole((await tryCall('scan_segment', { minArea: 0.5, limit: 200 }, { quiet: true }))?.json)
  const out = []
  for (const seed of barSeeds(seg, { minRadius, maxRadius }).slice(0, maxSeeds)) {
    if (out.some((b) => distToRoute(seed.point, b.points) < b.r)) continue
    const tube = tubeOf(await whole((await tryCall('reverse_scan_tube_trace', { start: seed.point, dir: seed.dir, both: true }, { quiet: true }))?.json))
    if (tube) out.push(tube)
  }
  return out
}

/** The world point of [u, v] on a sketch's plane. */
export function toWorld(frame, uv) {
  return add(frame.origin, add(mul(frame.basisU, uv[0]), mul(frame.basisV, uv[1])))
}

/** A world point on a sketch's plane, as its [u, v]. */
export function toSheet(frame, p) {
  const d = sub(p, frame.origin)
  return [dot(d, frame.basisU), dot(d, frame.basisV)]
}

/**
 * The world-aligned planes through a straight bar's axis, as section.cut
 * takes them: across XY, XZ or YZ at an offset. Two for a bar along an axis,
 * fewer for one askew (none for a bar on no axis plane).
 */
export function barPlanes(a, b) {
  const d = unit(sub(b, a))
  const planes = []
  for (const [i, across] of [
    [2, 'XY'],
    [1, 'XZ'],
    [0, 'YZ'],
  ]) {
    if (Math.abs(d[i]) < Math.sin((PARALLEL_DEG * Math.PI) / 180)) planes.push({ across, offset: (a[i] + b[i]) / 2, i })
  }
  return planes
}

/** A direction in a world-aligned plane held to the axes or a 45° diagonal where it lies within maxDeg of one. */
export function snapDir(d, maxDeg = 0.5) {
  const deg = (Math.atan2(d[1], d[0]) * 180) / Math.PI
  const near = Math.round(deg / 45) * 45
  if (Math.abs(deg - near) > maxDeg) return d
  const t = (near * Math.PI) / 180
  return [Math.cos(t), Math.sin(t)].map((x) => (Math.abs(x) < 1e-12 ? 0 : x))
}

/** A line piece's two copies moved r to either side: { p, d, lo, hi, piece } with lo..hi its run along d from p. */
function offsetsOf(piece, r) {
  const d = unit(sub(piece.b, piece.a))
  const L = len(sub(piece.b, piece.a))
  const n = perp(d)
  return [1, -1].map((s) => ({ p: add(piece.a, mul(n, s * r)), d, lo: 0, hi: L, piece: piece.id, side: s }))
}

const along = (line, x) => dot(sub(x, line.p), line.d)
const off = (line, x) => Math.abs(cross2(line.d, sub(x, line.p)))
const at = (line, s) => add(line.p, mul(line.d, s))

/** Where two lines cross, or null for parallel ones. */
function meet(A, B) {
  const den = cross2(A.d, B.d)
  if (Math.abs(den) < 1e-9) return null
  const s = cross2(sub(B.p, A.p), B.d) / den
  return at(A, s)
}

/**
 * The centreline of a round bar in the scan cut through its own plane. The
 * cut's line pieces ([{ id, a: [u, v], b: [u, v] }] in the sketch's frame)
 * moved r to either side: where the copies of two pieces meet (parallel
 * within 2°, within tol of each other, side by side), the bar runs there with
 * both its sides seen — a straight. A chamfered bend shows one side only: its
 * copy is taken where it bridges two straights. From the seed straight (its
 * axis through `seed.p` along `seed.d`, both in [u, v]), the walk goes out
 * each way: one end is free (nothing beyond it, the bar's end), the other
 * turns into the next straight, and so on, until the bar runs into the part —
 * its two sides end there; it goes on r/2 inside. Returns { points: [[u, v],
 * …] from the end inside the part to the free end, turns: degrees per bend }
 * or null where no bend was found (a straight peg: an extrude models it).
 */
export function barCentreline(pieces, seed, r, { tol = Math.max(0.15, 0.1 * r), reach = 2 * r, isRound = () => true } = {}) {
  const { straights, singles } = barStraights(pieces, r, { tol })
  // The seed's straight: the one its axis runs along.
  const sd = unit(seed.d)
  const found = straights.filter((s) => Math.abs(cross2(s.d, sd)) <= Math.sin((5 * Math.PI) / 180) && off(s, seed.p) <= Math.max(tol, 0.25 * r)).sort((p, q) => off(p, seed.p) - off(q, seed.p))[0]
  if (!found) return null
  // The seed's axis is the tube trace's, read off dozens of stations: truer than
  // the cut's two sides (a tenth of a degree, not one), then held to the axes
  // or 45° within ±0.5°. Its runs measured along it again.
  const d0 = snapDir(sd)
  const d = dot(d0, found.d) >= 0 ? d0 : mul(d0, -1)
  const axis = { p: seed.p, d }
  const re = (u) => along(axis, at(found, u))
  const [lo, hi] = [re(found.lo), re(found.hi)].sort((x, y) => x - y)
  const [a0, a1] = [re(found.all[0]), re(found.all[1])].sort((x, y) => x - y)
  const first = { ...found, p: seed.p, d, lo, hi, all: [a0, a1], mid: at(axis, (lo + hi) / 2) }
  // The part itself can show as a band 2r wide (a plate as thick as the bar):
  // the walk goes on only into straights that are round (isRound, read off the scan).
  const bars = [first, ...straights.filter((s) => s !== found && isRound(s))]
  return walkBar({ first, straights: bars, singles, r, reach })
}

/**
 * The straights of a bar in the scan cut through its plane, and the single
 * sides that may be its chamfered bends — the cut's line pieces each moved r
 * to either side: two copies on one line, within tol, side by side, are a
 * straight seen from both its sides ({ p, d, lo, hi } both sides seen from lo
 * to hi along d, all: the run either side is seen, pieces, mid: its middle).
 */
export function barStraights(pieces, r, { tol = Math.max(0.15, 0.1 * r) } = {}) {
  const lines = (pieces ?? []).filter((x) => x?.kind === 'line' && Array.isArray(x.a) && Array.isArray(x.b) && len(sub(x.b, x.a)) >= 0.25 * r)
  const copies = lines.flatMap((x) => offsetsOf(x, r))
  const sinPar = Math.sin((PARALLEL_DEG * Math.PI) / 180)
  // Straights: two copies on one line, from opposite sides of the bar, side by side.
  const straights = []
  const paired = new Set()
  for (let i = 0; i < copies.length; i++) {
    for (let j = i + 1; j < copies.length; j++) {
      const A = copies[i]
      const B = copies[j]
      if (A.piece === B.piece || paired.has(i) || paired.has(j)) continue
      if (Math.abs(cross2(A.d, B.d)) > sinPar || off(A, B.p) > tol) continue
      const b0 = along(A, B.p)
      const b1 = along(A, at(B, B.hi))
      const [blo, bhi] = [Math.min(b0, b1), Math.max(b0, b1)]
      const lo = Math.max(A.lo, blo)
      const hi = Math.min(A.hi, bhi)
      if (hi - lo <= 0) continue
      // Both sides seen from lo to hi; one or the other from the lowest to the highest.
      // The bar's axis midway between its two sides, their directions averaged, held to the part's axes or 45° within ±0.5° (snap.js's rule).
      const toward = dot(A.d, B.d) >= 0 ? 1 : -1
      const d = snapDir(unit(add(A.d, mul(B.d, toward))))
      const foot = add(B.p, mul(B.d, dot(sub(A.p, B.p), B.d)))
      const p = mul(add(A.p, foot), 0.5)
      const L = { p, d }
      const ends = [at(A, A.lo), at(A, A.hi), B.p, at(B, B.hi)].map((x) => along(L, x))
      const [a0, a1] = [along(L, at(A, A.lo)), along(L, at(A, A.hi))].sort((x, y) => x - y)
      const [c0, c1] = [along(L, B.p), along(L, at(B, B.hi))].sort((x, y) => x - y)
      straights.push({ p, d, lo: Math.max(a0, c0), hi: Math.min(a1, c1), all: [Math.min(...ends), Math.max(...ends)], pieces: [A.piece, B.piece], two: true, mid: at(L, (Math.max(a0, c0) + Math.min(a1, c1)) / 2) })
      paired.add(i).add(j)
    }
  }
  const singles = copies.filter((_, i) => !paired.has(i)).map((c) => ({ ...c, d: snapDir(c.d), all: [c.lo, c.hi], pieces: [c.piece], two: false }))
  return { straights, singles }
}

/** The walk out from a bar's seed straight, both ways (barCentreline). */
function walkBar({ first, straights, singles, r, reach }) {
  const turnDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, Math.abs(dot(a, b))))) * 180) / Math.PI
  // From line L going way t (+1 or -1 along L.d), its front where its
  // support ends that way: the next line it turns into, its corner, and the way on.
  const step = (L, t, used, onlyStraights = false) => {
    const td = mul(L.d, t)
    const front = t > 0 ? (L.two ? L.hi : L.all[1]) : L.two ? L.lo : L.all[0]
    const F = at(L, front)
    // A straight turns at or past where its two sides stop (a hair behind, at most); a chamfer's one side runs on past its corners.
    const behind = L.two ? 0.25 * r : L.all[1] - L.all[0]
    const ahead = (N) => {
      if (used.has(N) || turnDeg(L.d, N.d) < MIN_TURN_DEG) return null
      const X = meet(L, N)
      if (!X) return null
      const s = dot(sub(X, F), td)
      if (s > reach || s < -behind) return null
      // The next line's own support near the corner.
      const u = along(N, X)
      const gap = u < N.all[0] ? N.all[0] - u : u > N.all[1] ? u - N.all[1] : 0
      if (gap > reach) return null
      // On along it, away from the corner: towards the middle of its support.
      const mid = (N.all[0] + N.all[1]) / 2
      const way = mid - u >= 0 ? 1 : -1
      return { N, X, s, way }
    }
    const twos = straights.map(ahead).filter(Boolean)
    // A chamfer, one side seen: only where it bridges L to another straight, ahead of it.
    const chords = onlyStraights
      ? []
      : singles
          .map(ahead)
          .filter(Boolean)
          .filter((c) => straights.some((M) => M !== L && !used.has(M) && step1(c, M)))
    const best = (xs) => xs.sort((p, q) => Math.abs(p.s) - Math.abs(q.s))[0]
    // The bend's first corner: a chord's, where there is one nearer than the next straight's.
    const two = best(twos)
    const chord = best(chords)
    return chord && (!two || Math.abs(chord.s) < Math.abs(two.s)) ? chord : two
  }
  // A chord c (from a corner X on along way) reaches straight M ahead of X, near M's support.
  const step1 = (c, M) => {
    if (turnDeg(c.N.d, M.d) < MIN_TURN_DEG) return false
    const Y = meet(c.N, M)
    if (!Y) return false
    const s = dot(sub(Y, c.X), mul(c.N.d, c.way))
    const chordLen = c.N.all[1] - c.N.all[0]
    if (s <= 0 || s > chordLen + reach) return false
    const u = along(M, Y)
    return u >= M.all[0] - reach && u <= M.all[1] + reach
  }
  const walk = (t) => {
    const used = new Set([first])
    const corners = []
    let L = first
    let way = t
    for (let k = 0; k < 8; k++) {
      const next = step(L, way, used)
      if (!next) break
      used.add(next.N)
      if (next.N.two) {
        corners.push(next.X)
        L = next.N
        way = next.way
        continue
      }
      // A chamfer is only a corner on the way to a straight: from it the walk goes on to straights only.
      const on = step(next.N, next.way, used, true)
      if (!on) break
      corners.push(next.X, on.X)
      used.add(on.N)
      L = on.N
      way = on.way
    }
    return { corners, L, way }
  }
  const up = walk(1)
  const down = walk(-1)
  // One way turns, the other is the free end; a bar turning both ways has no free end found here.
  const [bent, free, freeWay] = up.corners.length && !down.corners.length ? [up, first, -1] : down.corners.length && !up.corners.length ? [down, first, 1] : [null]
  if (!bent) return null
  const freeEnd = at(free, freeWay > 0 ? free.all[1] : free.all[0])
  // Into the part: the last straight's two sides end where it meets the part; on r/2 past that.
  const last = bent.L
  const rootAt = bent.way > 0 ? (last.two ? last.hi : last.all[1]) : last.two ? last.lo : last.all[0]
  const root = at(last, rootAt + bent.way * 0.5 * r)
  const points = [root, ...[...bent.corners].reverse(), freeEnd]
  // The turn from one leg to the next, the legs directed: turnDeg folds past 90° (it reads lines, which have no way), so a 120° bend read 60° (AUDIT-2026-11-30 V8).
  const legTurn = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI
  const turns = []
  for (let i = 1; i < points.length - 1; i++) turns.push(round(legTurn(unit(sub(points[i], points[i - 1])), unit(sub(points[i + 1], points[i]))), 2))
  return { points: points.map((p) => [round(p[0], 4), round(p[1], 4)]), turns, rootInside: 0.5 * r }
}

/**
 * The bend radius a route's straights take: about the bar's own radius and a
 * little over (a bend tighter than the bar folds in on itself), at most what
 * each straight between two bends holds. null where the straights are too
 * short for a bend wider than the bar.
 */
export function bendRadiusFor(points, r, { want = 1.05 * r } = {}) {
  const segs = points.slice(1).map((p, i) => len(sub(p, points[i])))
  const tanHalf = []
  for (let i = 1; i < points.length - 1; i++) {
    const a = unit(sub(points[i], points[i - 1]))
    const b = unit(sub(points[i + 1], points[i]))
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(a, b))))
    tanHalf.push(Math.tan(turn / 2))
  }
  let R = want
  for (let i = 0; i < segs.length; i++) {
    const t = (i > 0 ? tanHalf[i - 1] : 0) + (i < tanHalf.length ? tanHalf[i] : 0)
    if (t > 0) R = Math.min(R, (0.98 * segs[i]) / t)
  }
  return R > 1.001 * r ? round(R, 3) : null
}

/**
 * A tube trace read at a straight's middle says a round bar of radius r: a
 * station near its start round (major and minor within 15 % of 2r).
 */
export function isRoundAt(trace, r) {
  const ok = (x) => Math.abs(x - 2 * r) <= 0.15 * 2 * r
  return (trace?.stations ?? []).some((s) => s.s !== undefined && Math.abs(s.s) <= 2 * r && ok(s.major) && ok(s.minor))
}

/** How far a point lies from a route (a polyline in space). */
export function distToRoute(p, points) {
  let d = Infinity
  for (let i = 1; i < points.length; i++) d = Math.min(d, distToSegment(p, points[i - 1], points[i]))
  return d
}

/**
 * Of a slab sketch's regions (reverse.feature.list: key, inside, min, max in
 * its [u, v]), those the bar is: every corner of the region's box within
 * reach of the bar's route — the bar cut across, as the slab's section drew
 * it. Returns their keys.
 */
export function regionsOfBar(regions, frame, points, reach) {
  return (regions ?? [])
    .filter((r) => Array.isArray(r.min) && Array.isArray(r.max))
    .filter((r) =>
      [
        [r.min[0], r.min[1]],
        [r.min[0], r.max[1]],
        [r.max[0], r.min[1]],
        [r.max[0], r.max[1]],
      ].every((uv) => distToRoute(toWorld(frame, uv), points) <= reach),
    )
    .map((r) => r.key)
}

/** A big answer the engine wrote to a file instead (`truncated`), read whole. */
async function whole(json) {
  if (!json?.truncated || !json.file) return json
  const fs = await import('node:fs')
  try {
    return JSON.parse(fs.readFileSync(json.file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * The part's bent bars found and swept, on the part open in the engine.
 * body: the part's body; scoreOf(body) its share of the scan within ±T;
 * slabs: the extrudes it was built of, [{ feature, sketch }] — a bar's
 * regions are taken out of them (the bar cut across, stepped) and the bar
 * swept in their place. rounds: the fillets on it, each kept on the edges a
 * bar leaves it. Returns [{ r, points, bendRadius, turns }] for the
 * bars built.
 */
export async function sweepBars({ tryCall, body, slabs = [], rounds = [], T, scoreOf, log = () => {}, maxBars = 6, maxSeeds = 12, minRadius = 0.75, maxRadius = 6 }) {
  if (!slabs.length) return []
  const seg = await whole((await tryCall('scan_segment', { minArea: 0.5, limit: 200 }, { quiet: true }))?.json)
  const seeds = barSeeds(seg, { minRadius, maxRadius }).slice(0, maxSeeds)
  if (!seeds.length) return []
  const bars = []
  const seen = []
  const near = (p, r) => seen.some((s) => distToSegment(p, s.a, s.b) < r + s.r)
  for (const seed of seeds) {
    if (bars.length >= maxBars) break
    if (near(seed.point, seed.r)) continue
    const trace = await whole((await tryCall('reverse_scan_tube_trace', { start: seed.point, dir: seed.dir, both: true }, { quiet: true }))?.json)
    const st = straightOf(trace)
    if (!st || near(mid3(st.a, st.b), st.r)) continue
    seen.push(st)
    let found = null
    for (const plane of barPlanes(st.a, st.b)) {
      const name = `Bar cut ${bars.length + 1}`
      const sec = (await tryCall('section_cut', { across: plane.across, offset: plane.offset, name }, { quiet: true }))?.json?.section?.id
      if (!sec) continue
      // The cut fitted in a box round the straight, wide enough for a hook's bends.
      const pad = 3 * st.r + 4
      const lo = [0, 1, 2].map((k) => Math.min(st.a[k], st.b[k]) - pad)
      const hi = [0, 1, 2].map((k) => Math.max(st.a[k], st.b[k]) + pad)
      lo[plane.i] = plane.offset - 1
      hi[plane.i] = plane.offset + 1
      const sketch = `Bar sketch ${bars.length + 1}`
      const sk = await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: sketch, plane: { kind: 'section', id: sec }, sketch: { fit: { chains: 'all', closeGaps: 0.5, within: { world: { min: lo, max: hi } } } } }, detail: 'none' }, { quiet: true })
      const listed = sk ? (await tryCall('reverse_feature_list', { feature: sketch, detail: 'full' }, { quiet: true }))?.json : null
      if (sk) await tryCall('reverse_feature_remove', { feature: sketch, detail: 'none' }, { quiet: true })
      if (!listed?.frame) continue
      const frame = listed.frame
      const p0 = toSheet(frame, st.a)
      const p1 = toSheet(frame, st.b)
      const tol = Math.max(0.15, 0.1 * st.r, 2 * T)
      // Each straight of the cut read for roundness: the tube trace's stations
      // at its middle — a band 2r wide that is a plate, not a bar, is not round.
      const round_ = new Set()
      for (const s of barStraights(listed.sketch?.entities, st.r, { tol }).straights) {
        const mid = toWorld(frame, s.mid)
        if (distToSegment(mid, st.a, st.b) < st.r) continue
        const dir = add(mul(frame.basisU, s.d[0]), mul(frame.basisV, s.d[1]))
        const t = await whole((await tryCall('reverse_scan_tube_trace', { start: mid, dir, both: true, maxLengthMm: 4 * st.r }, { quiet: true }))?.json)
        if (isRoundAt(t, st.r)) round_.add(s.pieces.join(','))
      }
      const line = barCentreline(listed.sketch?.entities, { p: p0, d: sub(p1, p0) }, st.r, { tol, isRound: (s) => round_.has(s.pieces.join(',')) })
      if (!line) continue
      const points = line.points.map((uv) => toWorld(frame, uv).map((x) => round(x, 4)))
      const bendRadius = bendRadiusFor(points, st.r)
      if (!bendRadius) continue
      found = { r: round(st.r, 3), points, bendRadius, turns: line.turns, rootInside: line.rootInside }
      break
    }
    if (found) bars.push(found)
  }
  if (!bars.length) return []
  const was = (await scoreOf(body, { quiet: true })).withinT
  const mark = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
  if (!mark) return []
  const built = []
  // A bar takes away edges a round runs along: the round keeps the rest, rather than failing whole and refusing the bar.
  if (rounds.length) await tryCall('reverse_feature_update', { features: rounds.map((feature) => ({ feature, set: { skipFailing: true } })), detail: 'none' }, { quiet: true })
  // The features failed before: a bar that leaves another failed (the slabs' join come apart) is refused.
  const before = new Set(((await tryCall('reverse_feature_list', {}, { quiet: true }))?.json?.features ?? []).filter((f) => f.status && !['ok', 'suppressed', 'rolled back'].includes(f.status)).map((f) => f.name))
  const failed = (f) => {
    if (!f) return 'refused'
    const fresh = (f.json?.failed ?? []).filter((x) => !before.has(x.name))
    if (fresh.length) return `${fresh[0].name}: ${fresh[0].message}`
    return (f.json?.status ?? 'ok') !== 'ok' ? (f.json?.status ?? 'failed') : null
  }
  for (const [k, bar] of bars.entries()) {
    const n = k + 1
    const [first, next] = bar.points
    const t0 = unit(sub(next, first))
    // Where the bar's two sides meet the part, read off the scan.
    const meetAt = add(first, mul(t0, bar.rootInside))
    let root = first
    let points = bar.points
    const one = (await tryCall('history_checkpoint', {}, { quiet: true }))?.json?.checkpoint
    // The slabs' regions that are this bar cut across, stepped, taken out of them.
    const reach = 1.6 * bar.r + T
    const edits = []
    for (const slab of slabs) {
      const sk = (await tryCall('reverse_feature_list', { feature: slab.sketch, detail: 'full' }, { quiet: true }))?.json
      const ex = (await tryCall('reverse_feature_list', { feature: slab.feature, detail: 'full' }, { quiet: true }))?.json
      const picked = ex?.feature?.regions ?? ex?.regions
      if (!sk?.frame || !Array.isArray(picked)) continue
      const mine = new Set(regionsOfBar(sk.regions, sk.frame, bar.points, reach))
      if (!mine.size) continue
      const boxes = (sk.regions ?? []).filter((r) => mine.has(r.key))
      const inBar = (p) => {
        const at = Array.isArray(p) ? p : p?.at
        if (!Array.isArray(at)) return mine.has(p)
        return boxes.some((r) => at[0] >= r.min[0] && at[0] <= r.max[0] && at[1] >= r.min[1] && at[1] <= r.max[1])
      }
      const kept = picked.filter((p) => !inBar(p))
      // A slab that is all bar is left: the join of the slabs needs every one of them.
      if (kept.length && kept.length < picked.length) edits.push({ feature: slab.feature, set: { regions: kept } })
    }
    let why = edits.length ? null : 'no slab holds it on its own'
    if (!why) {
      const u = await tryCall('reverse_feature_update', { features: edits, detail: 'none' }, { quiet: true })
      if (!u || u.json?.stopped || !(u.json?.updated ?? []).every((x) => x.status === 'ok')) why = 'its slabs would not build without it'
      else why = failed(u)
    }
    // The part behind where the bar meets it, read along the bar's first
    // straight, back from just outside: the root carried to its skin and
    // into it, by half the bar's radius or half the material there, whichever
    // is less. Nothing behind it, or its skin far past where the scan put it,
    // and the bar would stand apart from the part: not swept.
    if (!why) {
      const ray = (await tryCall('reverse_body_probe', { rays: [{ from: add(meetAt, mul(t0, 0.3)), dir: mul(t0, -1) }] }, { quiet: true }))?.json?.rays?.[0]
      const hits = ray?.hits ?? []
      const enter = hits.find((h) => h.way === 'enter')
      const leave = enter ? hits.find((h) => h.way === 'leave' && h.t > enter.t) : null
      const depth = enter && leave ? leave.t - enter.t : 0
      const gap = enter ? enter.t - 0.3 : Infinity
      if (!enter || !(depth > 0.3) || gap > 2 * bar.r) why = !enter ? 'nothing of the part lies behind where it meets it' : gap > 2 * bar.r ? `the part's skin lies ${round(gap, 2)} mm past where the scan meets it` : 'the part is too thin where it meets it'
      else {
        root = add(meetAt, mul(t0, -(Math.max(0, gap) + Math.min(bar.r / 2, depth / 2))))
        points = [root.map((x) => round(x, 4)), ...bar.points.slice(1)]
      }
    }
    const solids = async () => ((await tryCall('reverse_body_check', {}, { quiet: true }))?.json?.bodies ?? []).length
    const before = why ? 0 : await solids()
    if (!why) {
      await tryCall('element_construct', { kind: 'plane', method: 'plane-coords', params: { nx: t0[0], ny: t0[1], nz: t0[2], px: root[0], py: root[1], pz: root[2] }, name: `Bar ${n} start` }, { quiet: true })
      await tryCall('reverse_feature_add', { feature: { kind: 'sketch', name: `Bar ${n} section`, plane: { kind: 'plane', name: `Bar ${n} start` }, sketch: { shapes: [{ kind: 'ellipse', world: true, center: root, a: bar.r, b: bar.r }] } }, detail: 'none' }, { quiet: true })
      why = failed(await tryCall('reverse_feature_add', { feature: { kind: 'sweep', name: `Bar ${n}`, profile: `Bar ${n} section`, route: { points, bendRadius: bar.bendRadius }, op: 'join' }, detail: 'none' }, { quiet: true }))
      // Joined into the part, not a body of its own beside it.
      if (!why && (await solids()) > before) why = 'it would stand apart from the part, a solid of its own'
    }
    if (why) {
      if (one) await tryCall('history_restore', { checkpoint: one }, { quiet: true })
      log(`A bent bar (Ø${round(2 * bar.r, 2)} mm) read off the scan was not swept: ${why}; left as the slabs model it`)
      continue
    }
    built.push({ ...bar, points })
  }
  const now = built.length ? (await scoreOf(body, { quiet: true })).withinT : was
  if (!built.length || now < was - 0.5) {
    await tryCall('history_restore', { checkpoint: mark }, { quiet: true })
    if (built.length) log(`The bent bars taken back: the part would fit the scan less well, ${now}% within ±${T} mm against ${was}%`)
    return []
  }
  for (const b of built) log(`A bent bar swept in place of its slabs: Ø${round(2 * b.r, 2)} mm, ${b.turns.length} bend${b.turns.length === 1 ? '' : 's'} (${b.turns.map((x) => `${round(x, 1)}°`).join(', ')}) at R${b.bendRadius}`)
  log(`The part with its bent bars swept: ${now}% within ±${T} mm, ${was}% before`)
  return built
}

const mid3 = (a, b) => mul(add(a, b), 0.5)

function distToSegment(p, a, b) {
  const ab = sub(b, a)
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)))
  return len(sub(p, add(a, mul(ab, t))))
}
