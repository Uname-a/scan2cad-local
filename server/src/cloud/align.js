// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleanup's scans placed on one another (CLEANUP.md phase 3): what the page
// asks — fit them by shape, by three or more pairs of points, by their marker
// dots — worked out on the cleaned points (the table and the specks gone, not
// yet merged), and answered as a proposal: where each scan would stand. Nothing
// is changed until the person keeps it (clean.js setPoses), and the merge uses
// the poses kept, not a fit made again (K29). And the gaps between the scans,
// for the view to colour.

import { readCloud } from './store.js'
import { OPS } from './ops.js'
import { applyPose, loadScans, pointsInBox, resultFile, scanFile } from './clean.js'
import { Grid, spacingOf } from './grid.js'
import { IDENTITY, compose, fitAll, fitDots, fitOnto, measure, pairsPose, prepareScan, voxelFor } from './register.js'
import { DOT_SIZES, findDotsOffBase } from './dots.js'

/** At most this many points of a scan go into its fit: an even sample. */
const PER_SCAN = 300_000

/**
 * The cloud the scans are fitted on: the result, the steps played — but where a merge step is on, the steps played
 * again without it, here and not kept: the overlap a merge takes away is what the fit needs.
 */
export function alignInput(jobDir, state) {
  const merging = state.steps.some((s) => s.enabled && s.op === 'merge')
  if (!merging) return readCloud(resultFile(jobDir), { only: ['positions', 'normals', 'scan'] })
  let cloud = loadScans(jobDir, state.scans)
  for (const step of state.steps) {
    if (!step.enabled || step.op === 'merge') continue
    try {
      cloud = OPS[step.op].apply(cloud, step.params).cloud
    } catch {
      /* a step that cannot be applied is left out, as replay does */
    }
  }
  return cloud
}

/** Each scan's points in the cloud (its place in the list: cloud.scan), at most max of each, evenly: [{ P, n }]. */
function byScan(cloud, scans, max = PER_SCAN) {
  const count = scans.map(() => 0)
  for (let i = 0; i < cloud.count; i++) count[cloud.scan ? cloud.scan[i] : 0]++
  const take = count.map((c) => Math.min(c, max))
  const out = take.map((m) => ({ P: new Float32Array(m * 3), n: 0 }))
  for (let i = 0; i < cloud.count; i++) {
    const k = cloud.scan ? cloud.scan[i] : 0
    const o = out[k]
    if (!o || o.n >= take[k]) continue
    o.P[3 * o.n] = cloud.positions[3 * i]
    o.P[3 * o.n + 1] = cloud.positions[3 * i + 1]
    o.P[3 * o.n + 2] = cloud.positions[3 * i + 2]
    o.n++
  }
  return out
}

const r4 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : +x.toFixed(4))
const pose6 = (m) => m.map((x) => +x.toFixed(9))

/**
 * Automatic alignment (K25): the scans asked (their k; all shown ones by default) fitted together by shape, the locked
 * ones held still (the largest where none is). Returns { scans: [{ k, name, placed, fixed, from, overlap, rms,
 * ambiguous, why, delta, pose }], spacing }: delta the move from where it stands, pose where it would stand.
 */
export function alignAuto(jobDir, state, { which = null, log = () => {} } = {}) {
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
  const prepared = used.map(({ idx }) => prepareScan(pts[idx].P, pts[idx].n, v))
  const fixed = used.map((u, i) => (u.s.locked ? i : -1)).filter((i) => i >= 0)
  const fits = fitAll(prepared, { fixed, log })
  const out = used.map(({ s }, i) => {
    const f = fits[i]
    return { k: s.k, name: s.name, placed: f.placed, fixed: f.fixed, from: f.from === null ? null : used[f.from].s.k, overlap: r4(f.overlap), rms: r4(f.rms), ambiguous: f.ambiguous, why: f.why, delta: pose6(f.T), pose: pose6(compose(f.T, s.pose)) }
  })
  for (const { s } of empty) out.push({ k: s.k, name: s.name, placed: false, fixed: false, from: null, overlap: 0, rms: null, ambiguous: false, why: 'empty', delta: [...IDENTITY], pose: s.pose })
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
  let delta = p.pose
  let fineOut = null
  if (fine) {
    const cloud = alignInput(jobDir, state)
    const pts = byScan(cloud, state.scans)
    const idx = state.scans.indexOf(s)
    const others = state.scans.map((x, i) => i).filter((i) => i !== idx && pts[i].n >= 50 && state.scans[i].visible !== false)
    if (pts[idx].n >= 50 && others.length) {
      const v = voxelFor(pts[idx].P, pts[idx].n, 4000)
      const me = prepareScan(pts[idx].P, pts[idx].n, v)
      const them = others.map((i) => ({ scan: prepareScan(pts[i].P, pts[i].n, v), T: [...IDENTITY] }))
      const f = fitOnto(me, delta, them, { start: Math.max(2 * p.rms, 3 * me.dense.spacing) })
      // The same measure for the pairs' pose: the fine fit kept where it lays more of the scan on the others.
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
      const before = measure(me.dense.P, me.dense.n, delta, all, N, grid, gate)
      const after = measure(me.dense.P, me.dense.n, f.T, all, N, grid, gate)
      const used = after.overlap >= before.overlap * 0.98 && after.on >= 20
      if (used) delta = f.T
      fineOut = { overlap: r4((used ? after : before).overlap), rms: r4((used ? after : before).rms), used }
    }
  }
  return { k: s.k, delta: pose6(delta), pose: pose6(compose(delta, s.pose)), errors: p.errors.map(r4), rms: r4(p.rms), fine: fineOut }
}

/**
 * Marker alignment (K27): each scan's marker dots found on its points as read (before any step took them away), in
 * the frame it stands in, and the scans placed one by one on those already placed — the locked, or the one with most
 * dots — by the distances among their dots. Returns { scans: [{ k, name, dots, placed, fixed, matched, rms, ambiguous,
 * why, delta, pose }] }.
 */
export function alignMarkers(jobDir, state, { sizes = DOT_SIZES, which = null, log = () => {} } = {}) {
  const chosen = state.scans.filter((s) => (which ? which.includes(s.k) : s.visible !== false))
  if (chosen.length < 2) throw new Error('Two scans at least, shown, to align.')
  const dots = chosen.map((s) => {
    const cloud = applyPose(readCloud(scanFile(jobDir, s.k)), s.pose)
    const found = findDotsOffBase(cloud, { sizes }).dots.filter((d) => !d.doubtful)
    log(`${s.name}: ${found.length} marker dot${found.length === 1 ? '' : 's'}`)
    return found.map((d) => d.centre)
  })
  const out = chosen.map((s, i) => ({ k: s.k, name: s.name, dots: dots[i].length, placed: false, fixed: false, matched: 0, rms: null, ambiguous: false, why: null, T: [...IDENTITY] }))
  let start = chosen.map((s, i) => (s.locked ? i : -1)).filter((i) => i >= 0)
  if (!start.length) start = [dots.reduce((b, d, i) => (d.length > dots[b].length ? i : b), 0)]
  for (const i of start) Object.assign(out[i], { placed: true, fixed: true })
  for (;;) {
    const placedDots = out.flatMap((o, i) => (o.placed ? dots[i].map((c) => applyTo16(o.T, c)) : []))
    let best = null
    for (let i = 0; i < out.length; i++) {
      if (out[i].placed) continue
      const f = fitDots(dots[i], placedDots)
      if (f && !f.ambiguous && (!best || f.matched > best.f.matched)) best = { i, f }
      if (!f) out[i].why = 'markers'
      else if (f.ambiguous) Object.assign(out[i], { why: 'ambiguous', ambiguous: true })
    }
    if (!best) break
    Object.assign(out[best.i], { placed: true, T: best.f.T, matched: best.f.matched, rms: best.f.rms, why: null, ambiguous: false })
  }
  return {
    scans: out.map((o, i) => ({ k: o.k, name: o.name, dots: o.dots, placed: o.placed, fixed: o.fixed, matched: o.matched, rms: r4(o.rms), ambiguous: o.ambiguous, why: o.placed ? null : o.why ?? 'markers', delta: pose6(o.T), pose: pose6(compose(o.T, chosen[i].pose)) })),
  }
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
  const per = state.scans.map(() => ({ seen: 0, on: 0, gaps: [] }))
  for (let i = 0; i < R; i += step) {
    const a = per[S[i]]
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
