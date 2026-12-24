// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's scans placed on one another (CLEANUP.md phase 3): what the page
// asks — fit them by shape, by three or more pairs of points, by their marker
// dots — worked out on the cleaned points (the table and the specks gone, not
// yet merged), and answered as a proposal: where each scan would stand. Nothing
// is changed until the person keeps it (clean.js setPoses), and the merge uses
// the poses kept, not a fit made again (K29). And the gaps between the scans,
// for the view to colour.

import { readCloud } from './store.js'
import { playedScans, playStep } from './scanlist.js'
import { applyPose, loadScans, pointsInBox, resultFile, scanFile, stepContext } from './clean.js'
import { Grid, spacingOf } from './grid.js'
import { IDENTITY, compose, fitAll, fitDots, fitOnto, fitsBudget, fitSteady, intrusion, invert, measure, pairsPose, prepareScan, voxelFor } from './register.js'
import { DOT_SIZES, findDotsOffBase } from './dots.js'
import { markerFilesIn } from './markerfile.js'

/** Each scan's place in the list, by its number (k). */
const placesOf = (scans) => {
  const at = new Int16Array(256).fill(-1)
  scans.forEach((s, i) => (at[s.k] = i))
  return at
}

/** At most this many points of a scan go into its fit: an even sample. */
const PER_SCAN = 300_000

/**
 * The cloud the scans are fitted on: the result, the steps played — but where a merge step is on, the steps played
 * again without it, here and not kept: the overlap a merge takes away is what the fit needs.
 */
export function alignInput(jobDir, state) {
  // asRead: the state is a trial (placescans.js placeAdded), the result not of it.
  const merging = state.asRead || state.steps.some((s) => s.enabled && s.op === 'merge')
  if (!merging) return readCloud(resultFile(jobDir), { only: ['positions', 'normals', 'scan'] })
  let cloud = loadScans(jobDir, playedScans(state))
  const ctx = stepContext(jobDir, state)
  for (const step of state.steps) {
    if (!step.enabled || step.op === 'merge') continue
    try {
      cloud = playStep(cloud, step, ctx).cloud
    } catch {
      /* a step that cannot be applied is left out, as replay does */
    }
  }
  return cloud
}

/**
 * Each scan's points in the cloud (cloud.scan: its k), in the list's order, at most max of each, evenly: [{ P, n, N }], N
 * their normals where the cloud has them (null otherwise).
 */
function byScan(cloud, scans, max = PER_SCAN) {
  const place = placesOf(scans)
  const count = scans.map(() => 0)
  for (let i = 0; i < cloud.count; i++) count[cloud.scan ? place[cloud.scan[i]] : 0]++
  const take = count.map((c) => Math.min(c, max))
  const out = take.map((m) => ({ P: new Float32Array(m * 3), n: 0, N: cloud.normals ? new Float32Array(m * 3) : null }))
  for (let i = 0; i < cloud.count; i++) {
    const k = cloud.scan ? place[cloud.scan[i]] : 0
    const o = out[k]
    if (!o || o.n >= take[k]) continue
    o.P[3 * o.n] = cloud.positions[3 * i]
    o.P[3 * o.n + 1] = cloud.positions[3 * i + 1]
    o.P[3 * o.n + 2] = cloud.positions[3 * i + 2]
    if (o.N) for (let a = 0; a < 3; a++) o.N[3 * o.n + a] = cloud.normals[3 * i + a]
    o.n++
  }
  return out
}

const r4 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(4))
const pose6 = (m) => m.map((x) => +x.toFixed(9))

/**
 * Automatic alignment (K25): the scans asked (their k; all shown ones by default) fitted together by shape, the locked
 * ones held still (the largest where none is). Returns { scans: [{ k, name, placed, fixed, from, overlap, rms,
 * ambiguous, why, delta, pose, doubt, byMarkers }], spacing }: delta the move from where it stands, pose where it would stand;
 * byMarkers, for a scan its shape left open and its markers placed (K70), how many of them matched (0 otherwise).
 * doubt, for a scan not placed for a doubt (its fit passes through the others, or another is nearly as good): that
 * fit, { from, overlap, rms, inside, delta, pose }, shown for the person to keep or not; null otherwise.
 */
export function alignAuto(jobDir, state, { which = null, log = () => {}, seed = 1 } = {}) {
  const chosen = state.scans.map((s, idx) => ({ s, idx })).filter(({ s }) => (which ? which.includes(s.k) : s.visible !== false))
  if (chosen.length < 2) throw new Error('Two scans at least, shown, to align.')
  const cloud = alignInput(jobDir, state)
  const pts = byScan(cloud, state.scans)
  const used = chosen.filter(({ idx }) => pts[idx].n >= 50)
  const empty = chosen.filter(({ idx }) => pts[idx].n < 50)
  if (used.length < 2) throw new Error('Too few points left in the scans to align them: the steps took nearly all.')
  let big = used[0]
  for (const u of used) if (pts[u.idx].n > pts[big.idx].n) big = u
  const v = voxelFor(pts[big.idx].P, pts[big.idx].n, used.length <= 4 ? 8000 : 5000)
  log(`Aligning ${used.length} scans by their shape, on points ${v.toFixed(2)} mm apart`)
  const prepared = used.map(({ idx }) => prepareScan(pts[idx].P, pts[idx].n, v, { N: pts[idx].N }))
  const fixed = used.map((u, i) => (u.s.locked ? i : -1)).filter((i) => i >= 0)
  // Each scan's markers where it stands (its marker file, else dots found on its points), asked only where the shape
  // leaves a scan open (K70: the cup's turn, a sheet's far side).
  const files = markerFilesIn(jobDir, state.scans)
  const markers = (i) => {
    const m = markersOf(jobDir, used[i].s, files)
    return m.length ? m : null
  }
  const fits = fitAll(prepared, { fixed, log, seed, markers })
  const out = used.map(({ s }, i) => {
    const f = fits[i]
    const d = f.doubt
    const doubt = d ? { from: used[d.from].s.k, overlap: r4(d.overlap), rms: r4(d.rms), inside: r4(d.inside), delta: pose6(d.T), pose: pose6(compose(d.T, s.pose)) } : null
    return { k: s.k, name: s.name, placed: f.placed, fixed: f.fixed, from: f.from === null ? null : used[f.from].s.k, overlap: r4(f.overlap), rms: r4(f.rms), ambiguous: f.ambiguous, why: f.why, delta: pose6(f.T), pose: pose6(compose(f.T, s.pose)), doubt, byMarkers: f.byMarkers ?? 0 }
  })
  for (const { s } of empty) out.push({ k: s.k, name: s.name, placed: false, fixed: false, from: null, overlap: 0, rms: null, ambiguous: false, why: 'empty', delta: [...IDENTITY], pose: s.pose, doubt: null })
  return { scans: out, spacing: r4(v) }
}

/**
 * Three-point alignment (K26): the scan `move` placed by pairs of points picked on it (from) and on the others as they
 * stand (to), then, with fine, fitted closely to the others from there — kept only where it lays more on them. Returns
 * { k, delta, pose, errors (each pair's, mm), rms, fine: { overlap, rms, used } | null }.
 */
export function alignPairs(jobDir, state, { move, pairs, fine = true }) {
  const s = state.scans.find((x) => x.k === move)
  if (!s) throw new Error('No such scan.')
  if (s.locked) throw new Error(`${s.name} is locked: unlock it to move it.`)
  if (!Array.isArray(pairs)) throw new Error('Pairs: [{ from: [x, y, z], to: [x, y, z] }].')
  const p = pairsPose(
    pairs.map((x) => x.from),
    pairs.map((x) => x.to),
  )
  const { delta, fine: fineOut } = fine ? closeFit(jobDir, state, s, p.pose, 2 * p.rms) : { delta: p.pose, fine: null }
  return { k: s.k, delta: pose6(delta), pose: pose6(compose(delta, s.pose)), errors: p.errors.map(r4), rms: r4(p.rms), fine: fineOut }
}

/**
 * The scan s, moved by delta, fitted closely onto the other scans shown, from start mm apart at least; the fit kept
 * only where it lays more of the scan on them, counted on points facing its way. Returns { delta, fine: { overlap,
 * rms, used } | null } (null where there is too little to fit).
 */
function closeFit(jobDir, state, s, delta, start) {
  const cloud = alignInput(jobDir, state)
  const pts = byScan(cloud, state.scans)
  const idx = state.scans.indexOf(s)
  const others = state.scans.map((x, i) => i).filter((i) => i !== idx && pts[i].n >= 50 && state.scans[i].visible !== false)
  if (pts[idx].n < 50 || !others.length) return { delta, fine: null }
  const v = voxelFor(pts[idx].P, pts[idx].n, 4000)
  const me = prepareScan(pts[idx].P, pts[idx].n, v, { N: pts[idx].N })
  const them = others.map((i) => ({ scan: prepareScan(pts[i].P, pts[i].n, v, { N: pts[i].N }), T: [...IDENTITY] }))
  const f = fitOnto(me, delta, them, { start: Math.max(start, 3 * me.dense.spacing) })
  // The same measure for the pose it came with: the fine fit kept where it lays more of the scan on the others.
  const u = them.map((t) => t.scan.dense)
  const all = new Float32Array(u.reduce((a, d) => a + d.n * 3, 0))
  const N = new Float32Array(all.length)
  let o = 0
  for (const d of u) {
    all.set(d.P.subarray(0, d.n * 3), o)
    N.set(d.N.subarray(0, d.n * 3), o)
    o += d.n * 3
  }
  const gate = 3 * me.dense.spacing
  const grid = new Grid(all, all.length / 3, Math.max(gate, 1e-4))
  const before = measure(me.dense.P, me.dense.n, delta, all, N, grid, gate, 1, me.dense.N)
  const after = measure(me.dense.P, me.dense.n, f.T, all, N, grid, gate, 1, me.dense.N)
  const used = after.overlap >= before.overlap * 0.98 && after.on >= 20
  const m = used ? after : before
  return { delta: used ? f.T : delta, fine: { overlap: r4(m.overlap), rms: r4(m.rms), used } }
}

/** A pick within this (mm) of one of its scan's markers lands on the marker's centre (K69). */
const PICK_SNAP = 3
/** Once placed by the markers picked, any other marker of the scan within this (mm) of one of the other's is matched. */
const PICK_MORE = 1

/**
 * Markers picked by hand (K69): three or more clicked on the scan `move` (from) and on the scan `onto` (to), as they
 * stand, in any order and not as many on each. Each pick lands on its scan's marker near it (from its marker file,
 * else a dot found on its points); the picks are matched by the distances among them, the scan placed by them, then by
 * every other marker that lands on one of the other's, and with fine fitted closely by shape from there. For where
 * the automatic match (K27) is refused or wrong. Returns { k, delta, pose, picked, snapped: [on move, on onto],
 * matched (markers the pose rests on), errors (the picks matched, mm), rms, fine }.
 */
export function alignPicked(jobDir, state, { move, onto, from, to, fine = true, sizes = DOT_SIZES }) {
  const s = state.scans.find((x) => x.k === move)
  const o = state.scans.find((x) => x.k === onto)
  if (!s || !o || s === o) throw new Error('Two scans: one to move, one to place it on.')
  if (s.locked) throw new Error(`${s.name} is locked: unlock it to move it.`)
  const ok = (l) => Array.isArray(l) && l.length >= 3 && l.every((p) => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(Number(v))))
  if (!ok(from) || !ok(to)) throw new Error('Three markers at least, picked on each scan.')
  const files = markerFilesIn(jobDir, state.scans)
  const mine = markersOf(jobDir, s, files, sizes)
  const theirs = markersOf(jobDir, o, files, sizes)
  const snap = (list, markers) =>
    list.map((p) => {
      const q = p.map(Number)
      let best = null
      let bd = PICK_SNAP
      for (const c of markers) {
        const d = Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2])
        if (d < bd) {
          bd = d
          best = c
        }
      }
      return { at: best ?? q, snapped: Boolean(best) }
    })
  const a = snap(from, mine)
  const b = snap(to, theirs)
  const A = a.map((x) => x.at)
  const B = b.map((x) => x.at)
  // Matched by their distances; picked in the same order on each, as pairs, where the distances do not tell.
  const tol = a.every((x) => x.snapped) && b.every((x) => x.snapped) ? 0.4 : 1.5
  let T0 = null
  const byDist = fitDots(A, B, { tol })
  if (byDist && !byDist.ambiguous && byDist.matched >= 3) T0 = byDist.T
  else if (A.length === B.length) {
    const p = pairsPose(A, B)
    if (p.rms <= 2 * tol) T0 = p.pose
  }
  if (!T0) throw new Error(byDist?.ambiguous ? 'The markers picked match more than one way: pick a fourth, not in line with the others.' : 'The markers picked on the two scans do not match by the distances among them: pick the same markers on each, three or more, spread out.')
  // Every marker of the scan that lands on one of the other's: the pose fitted on them all.
  const pa = []
  const pb = []
  for (const c of mine) {
    const p = applyTo16(T0, c)
    let best = null
    let bd = PICK_MORE
    for (const d of theirs) {
      const e = Math.hypot(d[0] - p[0], d[1] - p[1], d[2] - p[2])
      if (e < bd) {
        bd = e
        best = d
      }
    }
    if (best) {
      pa.push(c)
      pb.push(best)
    }
  }
  const T1 = pa.length >= 3 && pa.length >= A.length ? pairsPose(pa, pb).pose : T0
  const errors = A.map((p) => {
    const q = applyTo16(T1, p)
    let bd = Infinity
    for (const d of B) bd = Math.min(bd, Math.hypot(d[0] - q[0], d[1] - q[1], d[2] - q[2]))
    return bd
  })
  const rms = Math.sqrt(errors.reduce((t, e) => t + e * e, 0) / errors.length)
  const { delta, fine: fineOut } = fine ? closeFit(jobDir, state, s, T1, 2 * rms) : { delta: T1, fine: null }
  return {
    k: s.k,
    delta: pose6(delta),
    pose: pose6(compose(delta, s.pose)),
    picked: Math.min(A.length, B.length),
    snapped: [a.filter((x) => x.snapped).length, b.filter((x) => x.snapped).length],
    matched: pa.length >= 3 && pa.length >= A.length ? pa.length : 0,
    errors: errors.map(r4),
    rms: r4(rms),
    fine: fineOut,
  }
}

/**
 * A scan's markers where it stands: from its marker file (Revo Scan cuts them out of its points), else the marker dots
 * found on its points as read. [[x, y, z]].
 */
function markersOf(jobDir, s, files, sizes = DOT_SIZES) {
  const listed = files.byScan.get(s.k)
  if (listed) return listed.map((c) => applyTo16(s.pose, c))
  const cloud = applyPose(readCloud(scanFile(jobDir, s.k)), s.pose)
  return findDotsOffBase(cloud, { sizes })
    .dots.filter((d) => !d.doubtful)
    .map((d) => d.centre)
}

/**
 * Scans fitted closely onto others from where they stand (K76: after their markers placed them, which place the mat,
 * not the part: on Revo's Merge_02 a scan stood 2.5 mm off). move, onto: scans by k. Each is fitted alone onto the
 * onto scans as they stand, from start mm apart at first, and the fit kept where it lays as much of it on them.
 * Returns [{ k, pose, overlap, rms, used, spread, settled }]: spread, how far apart the fit landed from starts a little
 * off (mm; null where the fit was not kept), settled where that is within SETTLED_WITHIN.
 */
export function alignFine(jobDir, state, { move, onto, start = 5 }) {
  const cloud = alignInput(jobDir, state)
  const pts = byScan(cloud, state.scans)
  const idxOf = (k) => state.scans.findIndex((x) => x.k === k)
  const targets = onto.map(idxOf).filter((i) => i >= 0 && pts[i].n >= 50)
  return move.map((k) => {
    const idx = idxOf(k)
    const s = state.scans[idx]
    const others = targets.filter((i) => i !== idx)
    if (!s || pts[idx].n < 50 || !others.length) return { k, pose: s?.pose ?? null, overlap: null, rms: null, used: false }
    const v = voxelFor(pts[idx].P, pts[idx].n, 4000)
    const me = prepareScan(pts[idx].P, pts[idx].n, v, { N: pts[idx].N })
    const them = others.map((i) => ({ scan: prepareScan(pts[i].P, pts[i].n, v, { N: pts[i].N }), T: [...IDENTITY] }))
    // From start mm apart, then again from close: the first pass gathers the scan in, the second lays it down.
    const run = (T0, from = start, s = me) => fitOnto(s, fitOnto(s, T0, them, { start: Math.max(from, 3 * s.dense.spacing) }).T, them, { start: 3 * s.dense.spacing })
    const f = run([...IDENTITY])
    const u = them.map((t) => t.scan.dense)
    const all = new Float32Array(u.reduce((a, d) => a + d.n * 3, 0))
    const N = new Float32Array(all.length)
    let o = 0
    for (const d of u) {
      all.set(d.P.subarray(0, d.n * 3), o)
      N.set(d.N.subarray(0, d.n * 3), o)
      o += d.n * 3
    }
    const gate = 3 * me.dense.spacing
    const grid = new Grid(all, all.length / 3, Math.max(gate, 1e-4))
    // Counted on points facing its way only (K70): a sheet seen from both sides, its two faces laid near each other,
    // is not read as lying on the other.
    const before = measure(me.dense.P, me.dense.n, [...IDENTITY], all, N, grid, gate, 1, me.dense.N)
    const after = measure(me.dense.P, me.dense.n, f.T, all, N, grid, gate, 1, me.dense.N)
    const used = after.overlap >= before.overlap * 0.98 && after.on >= 20
    const m = used ? after : before
    // Settled (K70): fitted again from starts a little off, each lands where the fit did, or the shape does not hold
    // the scan where it lays it. Revo's Merge_01, a sheet seen from each side, slid: the fit moved it 7 mm from where
    // its 29 markers put it (0.007 mm apart), and from 1.5 mm off it landed up to 0.64 mm from there; Merge_02's
    // landed within 0.005 mm each time.
    // On a quarter of its points (an even sample first): the tries cost no more than the fit.
    const light = { ...me, dense: { ...me.dense, n: Math.min(me.dense.n, SETTLE_POINTS) } }
    const spread = used ? spreadOf(me.dense, f.T, SETTLE_FROM.map((d) => run(d, 2 * SETTLE_OFF, light).T)) : null
    const settled = spread === null || spread <= Math.max(SETTLED_WITHIN, me.dense.spacing)
    return { k, pose: pose6(used ? compose(f.T, s.pose) : s.pose), overlap: r4(m.overlap), rms: r4(m.rms), used, spread: r4(spread), settled }
  })
}

/** Markers within this (mm) of one another, the scans placed by shape, are the same marker (alignShape). */
const SAME_MARKER = 1

/**
 * The shape's own word on scans placed another way (K76: by their markers, which place the mat, not the part). Each
 * scan in move fitted by shape alone with the onto scans as they stand, from nothing (fitSteady, each way round): where
 * the better fit lays it, against where it stands. Returns [{ k, pose (where the shape lays it), apart (mm, how far that
 * is from where it stands, on average over its points), here and there ({ overlap, inside, score }: where it stands,
 * where the shape lays it, judged alike both ways), ambiguous, spacing (of the points fitted, mm), markers (its own),
 * shared (its markers on the others' where the shape lays it) }], pose null where nothing fitted.
 */
export function alignShape(jobDir, state, { move, onto, seed = 1 }) {
  const cloud = alignInput(jobDir, state)
  const pts = byScan(cloud, state.scans)
  const files = markerFilesIn(jobDir, state.scans)
  const idxOf = (k) => state.scans.findIndex((x) => x.k === k)
  const targets = onto.map(idxOf).filter((i) => i >= 0 && pts[i].n >= 50)
  return move.map((k) => {
    const idx = idxOf(k)
    const s = state.scans[idx]
    const others = targets.filter((i) => i !== idx)
    if (!s || pts[idx].n < 50 || !others.length) return { k, pose: null }
    // The others as one cloud, as they stand.
    const n = others.reduce((a, i) => a + pts[i].n, 0)
    const P = new Float32Array(3 * n)
    const N = pts[idx].N && others.every((i) => pts[i].N) ? new Float32Array(3 * n) : null
    let o = 0
    for (const i of others) {
      P.set(pts[i].P.subarray(0, 3 * pts[i].n), o)
      if (N) N.set(pts[i].N.subarray(0, 3 * pts[i].n), o)
      o += 3 * pts[i].n
    }
    const big = pts[idx].n >= n ? [pts[idx].P, pts[idx].n] : [P, n]
    const v = voxelFor(...big, 8000)
    const src = prepareScan(pts[idx].P, pts[idx].n, v, { N: pts[idx].N })
    const dst = prepareScan(P, n, v, { N })
    const S = src.vox
    // A place judged both ways (as K70's fits): the share of the scan it lays on the others, on points facing its way,
    // and the most either passes through the other; scored as fitTwo scores (an overlap less twenty times that).
    const judge = (T) => {
      const overlap = measure(S.P, S.n, T, dst.vox.P, dst.vox.N, dst.grid, 1.5 * v, 1, S.N).overlap
      const inside = Math.max(intrusion(src, T, dst, 1.5 * v, 6 * v), intrusion(dst, invert(T), src, 1.5 * v, 6 * v))
      return { overlap: r4(overlap), inside: r4(inside), score: r4(overlap - 20 * inside) }
    }
    // Fitted each way round, the scan onto the others and they onto it: the points matched differ, and on Revo's
    // Merge_02 only the second found the plate's true place (the first laid it turned over, 2 % through the other).
    const fits = [fitSteady(src, dst, { seed }), fitSteady(dst, src, { seed })]
      .map((x, i) => x && { T: i ? invert(x.T) : x.T, ambiguous: x.ambiguous })
      .filter(Boolean)
      .map((x) => ({ ...x, ...judge(x.T) }))
      .sort((a, b) => b.score - a.score)
    const f = fits[0]
    if (!f) return { k, pose: null }
    let sum = 0
    let m = 0
    for (let i = 0; i < S.n; i += Math.max(1, Math.floor(S.n / 2000)), m++) {
      const p = applyTo16(f.T, [S.P[3 * i], S.P[3 * i + 1], S.P[3 * i + 2]])
      sum += Math.hypot(p[0] - S.P[3 * i], p[1] - S.P[3 * i + 1], p[2] - S.P[3 * i + 2])
    }
    const pose = compose(f.T, s.pose)
    // Its markers where the shape lays it, on the others' where they stand.
    const mine = markersOf(jobDir, { ...s, pose }, files)
    const theirs = others.flatMap((i) => markersOf(jobDir, state.scans[i], files))
    const shared = mine.filter((p) => theirs.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= SAME_MARKER)).length
    return { k, pose: pose6(pose), apart: r4(m ? sum / m : 0), here: judge([...IDENTITY]), there: { overlap: f.overlap, inside: f.inside, score: f.score }, ambiguous: f.ambiguous, spacing: r4(v), markers: mine.length, shared }
  })
}

/** The starts a close fit is tried again from: SETTLE_OFF mm off along each axis, either way. */
const SETTLE_OFF = 0.5
const SETTLE_POINTS = 10_000
const SETTLE_FROM = [0, 1, 2].flatMap((a) =>
  [SETTLE_OFF, -SETTLE_OFF].map((d) => {
    const T = [...IDENTITY]
    T[12 + a] = d
    return T
  }),
)

/** A close fit is settled where each try lands within this (mm) of it, or a spacing of the scan's points. */
export const SETTLED_WITHIN = 0.1

/** The furthest any of the points (every few) stands between T and each of the poses tried (mm). */
function spreadOf(d, T, tries) {
  let worst = 0
  for (let i = 0; i < d.n; i += 5) {
    const x = d.P[3 * i]
    const y = d.P[3 * i + 1]
    const z = d.P[3 * i + 2]
    const p = applyTo16(T, [x, y, z])
    for (const U of tries) {
      const q = applyTo16(U, [x, y, z])
      worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))
    }
  }
  return worst
}

/**
 * On a marker frame, this many markers in common at least. Three can match by chance among the hundred and more of a
 * mat: a Revo scan of another setup matched 3 to 7 of a mat's 150 markers at 0.2–0.4 mm, some not ambiguous; scans
 * made on it matched 28 to 95.
 */
const FRAME_MIN = 6

/**
 * Marker alignment (K27): each scan's marker dots — from Revo Scan's list for it (its .mkf, by the scan's name;
 * Revo Scan cuts the dots out of the points it fuses), else found on its points as read (before any step took them
 * away) — in the frame it stands in, and the scans placed one by one on those already placed — the locked, or the
 * one with most dots — by the distances among their dots. With a marker frame (an .mkf of no scan's name: a global-
 * marker project's fuse.mkf), the frame is placed first, on the locked scans or on the scan that fits it best, and
 * the others are fitted onto it as well as onto each other, FRAME_MIN markers in common at least. Returns { scans:
 * [{ k, name, dots, listed, placed, fixed, matched, rms, ambiguous, why, delta, pose }], frame: { name, markers, used,
 * on } | null, bad: [marker files not read] }.
 */
export function alignMarkers(jobDir, state, { sizes = DOT_SIZES, which = null, log = () => {} } = {}) {
  const chosen = state.scans.filter((s) => (which ? which.includes(s.k) : s.visible !== false))
  if (chosen.length < 2) throw new Error('Two scans at least, shown, to align.')
  const files = markerFilesIn(jobDir, state.scans)
  for (const name of files.bad) log(`${name}: not a Revo Scan marker file, left out`)
  const dots = chosen.map((s) => {
    const listed = files.byScan.get(s.k)
    if (listed) {
      log(`${s.name}: ${listed.length} marker${listed.length === 1 ? '' : 's'}, from its marker file`)
      return listed.map((c) => applyTo16(s.pose, c))
    }
    const cloud = applyPose(readCloud(scanFile(jobDir, s.k)), s.pose)
    const found = findDotsOffBase(cloud, { sizes }).dots.filter((d) => !d.doubtful)
    log(`${s.name}: ${found.length} marker dot${found.length === 1 ? '' : 's'}`)
    return found.map((d) => d.centre)
  })
  const out = chosen.map((s, i) => ({ k: s.k, name: s.name, dots: dots[i].length, listed: files.byScan.has(s.k), placed: false, fixed: false, matched: 0, rms: null, ambiguous: false, why: null, T: [...IDENTITY] }))
  let start = chosen.map((s, i) => (s.locked ? i : -1)).filter((i) => i >= 0)
  // The work of all these fits together is bounded (AUDIT-2026-11-30 F5).
  const budget = fitsBudget()
  // The frame placed first, where the scans held still stand, or on the scan that fits it best, which is then held.
  let frameDots = []
  const frame = files.frame ? { name: files.frame.name, markers: files.frame.markers.length, used: false, on: null } : null
  if (frame) {
    const F = files.frame.markers
    const good = (f) => f && !f.ambiguous && f.matched >= FRAME_MIN
    let T = null
    if (start.length) {
      const f = fitDots(F, start.flatMap((i) => dots[i]), { budget })
      if (good(f)) T = f.T
    } else {
      let best = null
      for (let i = 0; i < dots.length; i++) {
        const f = fitDots(dots[i], F, { budget })
        if (good(f) && (!best || f.matched > best.f.matched)) best = { i, f }
      }
      if (best) {
        start = [best.i]
        T = invert(best.f.T)
      }
    }
    if (T) {
      frameDots = F.map((c) => applyTo16(T, c))
      Object.assign(frame, { used: true, on: chosen[start[0]].k })
    }
    log(T ? `The marker frame ${frame.name}: ${F.length} markers, placed on ${chosen[start[0]].name}` : `The marker frame ${frame.name}: ${F.length} markers, but no scan held still fits it (${FRAME_MIN} in common at least): left out`)
  }
  if (!start.length) start = [dots.reduce((b, d, i) => (d.length > dots[b].length ? i : b), 0)]
  for (const i of start) Object.assign(out[i], { placed: true, fixed: true })
  for (;;) {
    const placedDots = [...frameDots, ...out.flatMap((o, i) => (o.placed ? dots[i].map((c) => applyTo16(o.T, c)) : []))]
    let best = null
    for (let i = 0; i < out.length; i++) {
      if (out[i].placed) continue
      let f = fitDots(dots[i], placedDots, { budget })
      // Among a frame's many markers a few match by chance: more are asked.
      const few = Boolean(f && frameDots.length && f.matched < FRAME_MIN)
      if (few) f = null
      if (f && !f.ambiguous && (!best || f.matched > best.f.matched)) best = { i, f }
      if (!f) out[i].why = few ? 'frame' : 'markers'
      else if (f.ambiguous) Object.assign(out[i], { why: 'ambiguous', ambiguous: true })
    }
    if (!best) break
    Object.assign(out[best.i], { placed: true, T: best.f.T, matched: best.f.matched, rms: best.f.rms, why: null, ambiguous: false })
  }
  // Markers place the mat, not the part (K59): each scan placed by them, how much of it lies on the others.
  const on = onOthers(jobDir, state, chosen, out)
  return {
    frame,
    bad: files.bad,
    scans: out.map((o, i) => ({ k: o.k, name: o.name, dots: o.dots, listed: o.listed, placed: o.placed, fixed: o.fixed, matched: o.matched, rms: r4(o.rms), ambiguous: o.ambiguous, why: o.placed ? null : o.why ?? 'markers', delta: pose6(o.T), pose: pose6(compose(o.T, chosen[i].pose)), onOthers: on[i], moved: on[i] !== null && on[i] < MOVED_UNDER })),
  }
}

/** Under this share of a scan on the others after a marker fit, the part was moved on its mat (CLEANUP.md K59). */
export const MOVED_UNDER = 0.2

/**
 * For each scan placed by markers and not held still, the share of its points (a sample) within three spacings of the
 * other placed scans' as they would be placed; null for the others. On the Revo scans, the cap turned over between
 * scans matched its markers and lay 4.6 % on the other scan; Merge_01's two scans, the part left where it was, 55 %.
 */
function onOthers(jobDir, state, chosen, out) {
  const res = out.map(() => null)
  const placed = out.map((o, i) => i).filter((i) => out[i].placed)
  if (placed.length < 2 || !out.some((o) => o.placed && !o.fixed)) return res
  const pts = byScan(alignInput(jobDir, state), state.scans, 40000)
  const posed = (i) => {
    const d = pts[state.scans.indexOf(chosen[i])]
    const P = new Float32Array(d.n * 3)
    for (let j = 0; j < d.n; j++) P.set(applyTo16(out[i].T, [d.P[3 * j], d.P[3 * j + 1], d.P[3 * j + 2]]), 3 * j)
    return P
  }
  const all = new Map(placed.map((i) => [i, posed(i)]))
  for (const i of placed) {
    if (out[i].fixed) continue
    const me = all.get(i)
    const n = me.length / 3
    const others = placed.filter((j) => j !== i).map((j) => all.get(j))
    const Q = new Float32Array(others.reduce((a, q) => a + q.length, 0))
    let o = 0
    for (const q of others) {
      Q.set(q, o)
      o += q.length
    }
    if (n < 50 || Q.length < 150) continue
    const gate = 3 * (spacingOf(me, n) || 0.2)
    const grid = new Grid(Q, Q.length / 3, Math.max(gate, 1e-4))
    res[i] = r4(measure(me, n, [...IDENTITY], Q, null, grid, gate).overlap)
  }
  return res
}

const applyTo16 = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]

/**
 * The gaps between the scans (K29), for the view: for each point it shows (the result's first `first`, or with box
 * the first inside it, as the points route gave them), how far the nearest point of another scan lies (mm; NaN where
 * none within reach), and for each scan the share of it lying on the others and the middle gap there. Returns { values:
 * Float32Array, gate, reach, scans: [{ k, overlap, gap }] }.
 */
export function scanGaps(jobDir, state, { first = 600000, box = null } = {}) {
  const ref = alignInput(jobDir, state)
  const R = Math.min(ref.count, 2_000_000)
  const P = ref.positions
  const S = ref.scan ?? new Uint8Array(ref.count)
  const spacing = spacingOf(P, R) || 0.2
  const gate = 3 * spacing
  const reach = 8 * spacing
  const grid = new Grid(P, R, reach / 2)
  const gapAt = (x, y, z, k) => {
    let bd = reach * reach
    let hit = false
    grid.near(x, y, z, reach, (j, d2) => {
      if (S[j] !== k && d2 < bd) {
        bd = d2
        hit = true
      }
    })
    return hit ? Math.sqrt(bd) : NaN
  }
  const shown = box ? pointsInBox(jobDir, box, first) : readCloud(resultFile(jobDir), { first, only: ['positions', 'scan'] })
  const values = new Float32Array(shown.count)
  for (let i = 0; i < shown.count; i++) values[i] = gapAt(shown.positions[3 * i], shown.positions[3 * i + 1], shown.positions[3 * i + 2], shown.scan ? shown.scan[i] : 0)
  // Each scan's share on the others, on an even 200,000 of the reference.
  const step = Math.max(1, Math.floor(R / 200000))
  const place = placesOf(state.scans)
  const per = state.scans.map(() => ({ seen: 0, on: 0, gaps: [] }))
  for (let i = 0; i < R; i += step) {
    const a = per[place[S[i]]]
    if (!a) continue
    a.seen++
    const g = gapAt(P[3 * i], P[3 * i + 1], P[3 * i + 2], S[i])
    if (g <= gate) {
      a.on++
      a.gaps.push(g)
    }
  }
  const scans = state.scans.map((s, i) => {
    const a = per[i]
    a.gaps.sort((x, y) => x - y)
    return { k: s.k, overlap: a.seen ? r4(a.on / a.seen) : 0, gap: a.gaps.length ? r4(a.gaps[a.gaps.length >> 1]) : null }
  })
  return { values, gate: r4(gate), reach: r4(reach), spacing: r4(spacing), scans }
}
