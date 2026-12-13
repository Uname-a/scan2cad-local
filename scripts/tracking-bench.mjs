#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tracking bench on real scans (CAPTURE.md Y59): each saved Revo Scan
// project's markers, frame by frame, tracked by server/src/capture/track.js
// after being spoiled in each of the bench's ways, with Revo Scan's own stored
// poses as the truth. Reads the projects only (through a copy of the frames);
// prints figures and the projects' first eight characters, nothing else. Where a place is more than 1 mm from
// Revo Scan's, the frame's laser points say whose is wrong (Revo Scan misplaces frames too: Y71), except inside a block
// of such frames, where they cannot: there the seam where two blocks meet is measured instead, for a pause.
//
//   node scripts/tracking-bench.mjs [prefix ...] [--spoils clean,hand,...] [--max 3000] [--seed 7] [--solve] [--solve-once] [--thin] [--detail]
//
// --solve: the map also solved at the end (Y64), and the solved places' figures given beside the tracked ones.
// --solve-once: so, without pairing each frame's dots again on the solved map and solving a second time.
// --thin: three of the map's dots may hold a place frame to frame (track.js, thinHold).
// --detail: each frame apart from Revo Scan's on a line: how it was placed, how far off, what the laser points say.
//
// With no prefix, every project in Revo Scan's folder whose frames carry markers.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defaultProjectsFolder } from '../server/src/capture/brands/revopoint/project.js'
import { openFrames } from '../server/src/capture/brands/revopoint/frames.js'
import { runBench, SPOILS, quantiles } from '../server/src/capture/trackbench.js'
import { apply } from '../server/src/capture/track.js'

const args = process.argv.slice(2)
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`)
  if (i < 0) return dflt
  const v = args[i + 1]
  args.splice(i, 2)
  return v
}
const spoils = opt('spoils', Object.keys(SPOILS).join(',')).split(',')
const max = Number(opt('max', '3000'))
const seed = Number(opt('seed', '7'))
const flag = (name) => {
  const i = args.indexOf(`--${name}`)
  if (i >= 0) args.splice(i, 1)
  return i >= 0
}
const solve = flag('solve-once') ? { again: false } : flag('solve')
const thinHold = flag('thin')
const detail = flag('detail')
const root = defaultProjectsFolder()
const names = fs.readdirSync(root).filter((n) => !args.length || args.some((a) => n.startsWith(a)))

const fmt = (x) => (Number.isFinite(x) ? x.toFixed(3) : '-')
const totals = new Map()
for (const name of names) {
  const dir = path.join(root, name)
  if (!fs.existsSync(path.join(dir, 'cache', 'frames.dataset'))) continue
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-bench-'))
  const scan = []
  let r
  try {
    r = await openFrames(dir, { workDir })
    const ids = r.info.ids
    for (let i = 0; i < ids.length && scan.length < max; i++) {
      const f = r.frame(ids[i])
      if (!f?.pose) continue
      scan.push({ time: i, id: ids[i], at: scan.length, markers: r.markers(ids[i]), truth: f.pose })
    }
    if (scan.length >= 50 && scan.some((f) => f.markers.length >= 4)) benchOne(name, scan, r.globalMarkers(), r)
  } catch (e) {
    console.log(`${name.slice(0, 8)}: not read (${e.message})`)
  } finally {
    r?.close()
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      // Windows may hold a copy a moment longer; the temporary folder is left for the system to clear.
    }
  }
}

// A place "wrong" by Revo Scan's poses may be Revo Scan's own mistake (Y71 finds such frames). The frame's laser points
// decide: placed by each, how many lie on the surface the frames around it make (by Revo Scan's places).
function surfaceJudge(scan, reader) {
  const grids = new Map()
  // The surface around a frame: the points of the frames within 300 of it, each kept with its frame's number so the
  // frame itself and its nearest neighbours are left out when it is read. One grid serves frames within 50 of the one
  // it was drawn for (on a scan with thousands of frames apart from Revo Scan's, one a frame took hours).
  const gridFor = (at) => {
    for (const [k, g] of grids) if (Math.abs(k - at) <= 50) return g
    grids.clear() // one at a time: a grid holds some 600 frames' points
    const grid = new Map()
    for (let j = Math.max(0, at - 300); j < Math.min(scan.length, at + 300); j++) {
      const P = reader.frame(scan[j].id)?.points
      if (!P) continue
      const step = 3 * Math.max(1, Math.floor(P.length / 3 / 4000))
      for (let k = 0; k < P.length; k += step) {
        const w = apply(scan[j].truth, [P[k], P[k + 1], P[k + 2]])
        const key = w.map((x) => Math.floor(x)).join(',')
        let c = grid.get(key)
        if (!c) grid.set(key, (c = []))
        c.push([w[0], w[1], w[2], j])
      }
    }
    grids.set(at, grid)
    return grid
  }
  // How far the frame's points, placed by pose, lie from the surface: the median of each point's distance to the plane
  // through the surface points within 1 mm of it (eight at least); null when too few points find a surface. A plane,
  // not the nearest point, so that the spacing of the points does not hide a place a tenth of a millimetre off.
  const surfaceGap = (f, pose) => {
    const P = reader.frame(f.id)?.points
    if (!P?.length) return null
    const grid = gridFor(f.at)
    const gaps = []
    const step = 3 * Math.max(1, Math.floor(P.length / 3 / 1500))
    for (let k = 0; k < P.length; k += step) {
      const w = apply(pose, [P[k], P[k + 1], P[k + 2]])
      const c = w.map((x) => Math.floor(x))
      const nb = []
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) for (const q of grid.get(`${c[0] + a},${c[1] + b},${c[2] + e}`) ?? []) if (Math.abs(q[3] - f.at) >= 3 && Math.hypot(q[0] - w[0], q[1] - w[1], q[2] - w[2]) <= 1) nb.push(q)
      const g = planeGap(nb, w)
      if (g !== null) gaps.push(g)
    }
    if (gaps.length < 50) return null
    gaps.sort((x, y) => x - y)
    return gaps[gaps.length >> 1]
  }
  const judge = ({ frame, pose, truthJumps, inBlock }) => {
    judge.gaps = null
    // Revo Scan's place jumping away and back between neighbours ours agrees with: Revo Scan's (trackbench.js).
    if (truthJumps) return 'revo'
    // One of a block apart: the surface here is drawn by Revo Scan's places of the same block, so it always sides with
    // them. Only the seam where two blocks meet can say (seam below).
    if (inBlock) return 'block'
    // The surface is drawn by Revo Scan's places, so a tie goes to them; a place is called wrong only when its points
    // lie half as far again from the surface as the other's, and more than 0.06 mm (a sharp frame lies 0.02 to 0.04).
    const ours = surfaceGap(frame, pose), theirs = surfaceGap(frame, frame.truth)
    judge.gaps = [ours, theirs]
    if (ours === null || theirs === null) return 'unsure'
    if (theirs > 1.5 * ours && theirs > 0.06) return 'revo'
    if (ours > 1.5 * theirs && ours > 0.06) return 'ours'
    return 'unsure'
  }
  // Where the frames after a gap meet the surface the frames before it make, each set of places judged against a
  // surface drawn by its own: the median over the frames after it of each frame's median point-to-plane distance (mm),
  // and how many frames met it. Two blocks that hold together where they meet show it here, whoever's world they sit
  // in.
  judge.seam = (frames, poses, at) => {
    const grid = new Map()
    frames.forEach((f, i) => {
      if (i >= at || (at - i) % 3 || !poses[i]) return
      for (const w of pointsOf(f, poses[i], 4000)) {
        const key = w.map((x) => Math.floor(x)).join(',')
        let c = grid.get(key)
        if (!c) grid.set(key, (c = []))
        c.push(w)
      }
    })
    const medians = []
    frames.forEach((f, i) => {
      if (i < at || (i - at) % 10 || !poses[i]) return
      const gaps = []
      for (const w of pointsOf(f, poses[i], 1500)) {
        const c = w.map((x) => Math.floor(x))
        const nb = []
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) for (const q of grid.get(`${c[0] + a},${c[1] + b},${c[2] + e}`) ?? []) if (Math.hypot(q[0] - w[0], q[1] - w[1], q[2] - w[2]) <= 1) nb.push(q)
        const g = planeGap(nb, w)
        if (g !== null) gaps.push(g)
      }
      if (gaps.length >= 50) {
        gaps.sort((x, y) => x - y)
        medians.push(gaps[gaps.length >> 1])
      }
    })
    medians.sort((x, y) => x - y)
    return { gap: medians.length ? medians[medians.length >> 1] : NaN, frames: medians.length }
  }
  const pointsOf = (f, pose, most) => {
    const P = reader.frame(f.id)?.points
    if (!P) return []
    const out = []
    const step = 3 * Math.max(1, Math.floor(P.length / 3 / most))
    for (let k = 0; k < P.length; k += step) out.push(apply(pose, [P[k], P[k + 1], P[k + 2]]))
    return out
  }
  return judge
}

// The distance from w to the plane through the points nb (their least spread), or null with fewer than eight.
function planeGap(nb, w) {
  if (nb.length < 8) return null
  const c = [0, 1, 2].map((k) => nb.reduce((t, g) => t + g[k], 0) / nb.length)
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (const g of nb) for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) A[x][y] += (g[x] - c[x]) * (g[y] - c[y])
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 20; sweep++) for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
    if (Math.abs(A[p][q]) < 1e-15) continue
    const th = (A[q][q] - A[p][p]) / (2 * A[p][q])
    const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
    const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs
    for (let k = 0; k < 3; k++) {
      const a1 = A[k][p], a2 = A[k][q]
      A[k][p] = cs * a1 - sn * a2
      A[k][q] = sn * a1 + cs * a2
    }
    for (let k = 0; k < 3; k++) {
      const a1 = A[p][k], a2 = A[q][k]
      A[p][k] = cs * a1 - sn * a2
      A[q][k] = sn * a1 + cs * a2
    }
    for (let k = 0; k < 3; k++) {
      const a1 = v[k][p], a2 = v[k][q]
      v[k][p] = cs * a1 - sn * a2
      v[k][q] = sn * a1 + cs * a2
    }
  }
  let m = 0
  for (let i = 1; i < 3; i++) if (A[i][i] < A[m][m]) m = i
  return Math.abs(v[0][m] * (w[0] - c[0]) + v[1][m] * (w[1] - c[1]) + v[2][m] * (w[2] - c[2]))
}

function benchOne(name, scan, globalMap, reader) {
  const judge = surfaceJudge(scan, reader)
  for (const spoil of spoils) {
    const t0 = performance.now()
    const map = spoil === 'resume' && globalMap.length >= 4 ? globalMap : null
    const b = runBench(scan, spoil, { seed, map, solve, options: { thinHold } })
    const ms = (performance.now() - t0) / b.frames
    const verdicts = { ours: 0, revo: 0, unsure: 0, block: 0 }
    const lines = []
    for (const w of b.wrongFrames) {
      const v = judge(w)
      verdicts[v]++
      if (!detail) continue
      let line = `  frame ${w.frame.at ?? '?'}: ${w.state}${w.agree ? ` on ${w.agree}` : ''} of ${w.frame.markers.length} dots, ${fmt(w.off)} mm off (frames either side ${w.around.map(fmt).join(', ')}); laser points ${judge.gaps ? judge.gaps.map(fmt).join(' by ours, ') + " by Revo Scan's" : '-'}: ${v}`
      // Where the map solved at the end puts the same frame.
      const k = b.spoiled.indexOf(w.frame)
      if (b.solved && k >= 0) {
        const sp = b.solved.world[k]
        if (!sp) line += '; solved: not placed'
        else {
          const sv = judge({ frame: w.frame, pose: sp, truthJumps: w.truthJumps, inBlock: w.inBlock })
          line += `; solved ${fmt(b.solved.off[k])} mm off, laser points ${judge.gaps ? fmt(judge.gaps[0]) : '-'}: ${sv}`
        }
      }
      lines.push(line)
    }
    // The solved places still apart, judged the same way.
    const solvedVerdicts = { ours: 0, revo: 0, unsure: 0, block: 0 }
    if (b.solved) for (const w of b.solved.wrongFrames) solvedVerdicts[judge(w)]++
    const tot = totals.get(spoil) ?? { scans: 0, frames: 0, placed: 0, wrong: 0, ours: 0, revo: 0, unsure: 0, block: 0, lost: 0, lookAlike: 0, worstP95: 0, movedRight: 0, movedTried: 0, retriedWrong: 0 }
    tot.scans++
    tot.frames += b.frames
    tot.placed += b.placed
    tot.wrong += b.wrong
    for (const k of ['ours', 'revo', 'unsure', 'block']) tot[k] += verdicts[k]
    tot.lost += b.lost
    tot.lookAlike += b.lookAlike
    tot.retriedWrong += b.retried.wrong
    tot.worstP95 = Math.max(tot.worstP95, b.error.p95 || 0)
    if (b.movedRight !== null) {
      tot.movedTried++
      if (b.movedRight) tot.movedRight++
    }
    totals.set(spoil, tot)
    const said = b.wrong ? ` (by the points: ours wrong ${verdicts.ours}, Revo Scan's ${verdicts.revo}, unsure ${verdicts.unsure}${verdicts.block ? `, in a block ${verdicts.block}` : ''})` : ''
    // A pause: how well the two sides meet, by our places and by Revo Scan's, each against its own surface.
    let seamSaid = ''
    if (spoil === 'pause' && b.back.length === 1) {
      const ours = judge.seam(b.spoiled, b.poses, b.back[0]), theirs = judge.seam(b.spoiled, b.spoiled.map((f) => f.truth), b.back[0])
      seamSaid = `; the two sides meet within ${fmt(ours.gap)} mm by ours, ${fmt(theirs.gap)} by Revo Scan's (${ours.frames} frames)`
      if (Number.isFinite(ours.gap) && Number.isFinite(theirs.gap)) (tot.seams ??= []).push(ours.gap - theirs.gap)
    }
    const solvedSaid = b.solved ? `; solved: off ${fmt(b.solved.error.median)} / ${fmt(b.solved.error.p95)} / worst ${fmt(b.solved.error.worst)} mm, ${b.solved.wrong} apart${b.solved.wrong ? ` (ours wrong ${solvedVerdicts.ours}, Revo Scan's ${solvedVerdicts.revo}, unsure ${solvedVerdicts.unsure}${solvedVerdicts.block ? `, in a block ${solvedVerdicts.block}` : ''})` : ''}, sightings ${fmt(b.solved.rms?.before)} → ${fmt(b.solved.rms?.after)} mm, ${b.solved.paired} frames paired again, ${(b.solved.ms / 1000).toFixed(1)} s` : ''
    console.log(`${name.slice(0, 8)} ${spoil}${map ? ' (global map)' : ''}: ${b.placed}/${b.frames} placed, ${b.wrong} apart from Revo Scan's${said}, ${b.lost} lost, ${b.lookAlike} look-alike; off ${fmt(b.error.median)} / ${fmt(b.error.p95)} / worst ${fmt(b.error.worst)} mm; back after ${b.backAfter.join(',') || '-'}; moved named ${b.moved}${b.movedRight === null ? '' : b.movedRight ? ' (the one)' : ' (not the one)'}; afterwards ${b.retried.placed}/${b.retried.of} (${b.retried.wrong} apart); ${ms.toFixed(2)} ms a frame${seamSaid}${solvedSaid}`)
    for (const l of lines) console.log(l)
  }
}
console.log('\nAll scans:')
for (const [spoil, t] of totals) console.log(`${spoil}: ${t.scans} scans, ${t.placed}/${t.frames} placed, ${t.wrong} apart from Revo Scan's (ours wrong ${t.ours}, Revo Scan's ${t.revo}, unsure ${t.unsure}, in a block ${t.block}), ${t.lost} lost, ${t.lookAlike} look-alike, worst scan's 95% ${fmt(t.worstP95)} mm${t.movedTried ? `, moved dot named in ${t.movedRight}/${t.movedTried}` : ''}, apart afterwards ${t.retriedWrong}${t.seams ? `, the sides of the pause meet by ours ${fmt(quantiles(t.seams).median)} mm further apart than by Revo Scan's (median of ${t.seams.length} scans; worst ${fmt(quantiles(t.seams).worst)})` : ''}`)
