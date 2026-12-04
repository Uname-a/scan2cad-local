#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tracking bench on real scans (CAPTURE.md Y59): each saved Revo Scan
// project's markers, frame by frame, tracked by server/src/capture/track.js
// after being spoiled in each of the bench's ways, with Revo Scan's own stored
// poses as the truth. Reads the projects only (through a copy of the frames);
// prints figures and the projects' first eight characters, nothing else. Where a place is more than 1 mm from
// Revo Scan's, the frame's laser points say whose is wrong (Revo Scan misplaces frames too: Y71).
//
//   node scripts/tracking-bench.mjs [prefix ...] [--spoils clean,hand,...] [--max 3000] [--seed 7]
//
// With no prefix, every project in Revo Scan's folder whose frames carry markers.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defaultProjectsFolder } from '../server/src/capture/brands/revopoint/project.js'
import { openFrames } from '../server/src/capture/brands/revopoint/frames.js'
import { runBench, SPOILS } from '../server/src/capture/trackbench.js'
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
  const gridFor = (at) => {
    if (grids.has(at)) return grids.get(at)
    grids.clear() // one at a time: a grid holds some 600 frames' points
    const grid = new Map()
    for (let j = Math.max(0, at - 300); j < Math.min(scan.length, at + 300); j++) {
      if (Math.abs(j - at) < 3) continue
      const P = reader.frame(scan[j].id)?.points
      if (!P) continue
      const step = 3 * Math.max(1, Math.floor(P.length / 3 / 4000))
      for (let k = 0; k < P.length; k += step) {
        const w = apply(scan[j].truth, [P[k], P[k + 1], P[k + 2]])
        const key = w.map((x) => Math.floor(x)).join(',')
        let c = grid.get(key)
        if (!c) grid.set(key, (c = []))
        c.push(w)
      }
    }
    grids.set(at, grid)
    return grid
  }
  // The share of the frame's points within 0.2 mm of the surface, placed by pose; null with no points.
  const onSurface = (f, pose) => {
    const P = reader.frame(f.id)?.points
    if (!P?.length) return null
    const grid = gridFor(f.at)
    let on = 0, n = 0
    const step = 3 * Math.max(1, Math.floor(P.length / 3 / 2000))
    for (let k = 0; k < P.length; k += step) {
      const w = apply(pose, [P[k], P[k + 1], P[k + 2]])
      const c = w.map((x) => Math.floor(x))
      let best = Infinity
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) for (const q of grid.get(`${c[0] + a},${c[1] + b},${c[2] + e}`) ?? []) best = Math.min(best, Math.hypot(q[0] - w[0], q[1] - w[1], q[2] - w[2]))
      n++
      if (best < 0.2) on++
    }
    return n ? on / n : null
  }
  return ({ frame, pose }) => {
    const ours = onSurface(frame, pose), theirs = onSurface(frame, frame.truth)
    if (ours === null || theirs === null) return 'unsure'
    if (ours >= 0.5 && theirs < 0.2) return 'revo'
    if (theirs >= 0.5 && ours < 0.2) return 'ours'
    return 'unsure'
  }
}

function benchOne(name, scan, globalMap, reader) {
  const judge = surfaceJudge(scan, reader)
  for (const spoil of spoils) {
    const t0 = performance.now()
    const map = spoil === 'resume' && globalMap.length >= 4 ? globalMap : null
    const b = runBench(scan, spoil, { seed, map })
    const ms = (performance.now() - t0) / b.frames
    const verdicts = { ours: 0, revo: 0, unsure: 0 }
    for (const w of b.wrongFrames) verdicts[judge(w)]++
    const tot = totals.get(spoil) ?? { scans: 0, frames: 0, placed: 0, wrong: 0, ours: 0, revo: 0, unsure: 0, lost: 0, lookAlike: 0, worstP95: 0, movedRight: 0, movedTried: 0, retriedWrong: 0 }
    tot.scans++
    tot.frames += b.frames
    tot.placed += b.placed
    tot.wrong += b.wrong
    for (const k of ['ours', 'revo', 'unsure']) tot[k] += verdicts[k]
    tot.lost += b.lost
    tot.lookAlike += b.lookAlike
    tot.retriedWrong += b.retried.wrong
    tot.worstP95 = Math.max(tot.worstP95, b.error.p95 || 0)
    if (b.movedRight !== null) {
      tot.movedTried++
      if (b.movedRight) tot.movedRight++
    }
    totals.set(spoil, tot)
    const said = b.wrong ? ` (by the points: ours wrong ${verdicts.ours}, Revo Scan's ${verdicts.revo}, unsure ${verdicts.unsure})` : ''
    console.log(`${name.slice(0, 8)} ${spoil}${map ? ' (global map)' : ''}: ${b.placed}/${b.frames} placed, ${b.wrong} apart from Revo Scan's${said}, ${b.lost} lost, ${b.lookAlike} look-alike; off ${fmt(b.error.median)} / ${fmt(b.error.p95)} / worst ${fmt(b.error.worst)} mm; back after ${b.backAfter.join(',') || '-'}; moved named ${b.moved}${b.movedRight === null ? '' : b.movedRight ? ' (the one)' : ' (not the one)'}; afterwards ${b.retried.placed}/${b.retried.of} (${b.retried.wrong} apart); ${ms.toFixed(2)} ms a frame`)
  }
}
console.log('\nAll scans:')
for (const [spoil, t] of totals) console.log(`${spoil}: ${t.scans} scans, ${t.placed}/${t.frames} placed, ${t.wrong} apart from Revo Scan's (ours wrong ${t.ours}, Revo Scan's ${t.revo}, unsure ${t.unsure}), ${t.lost} lost, ${t.lookAlike} look-alike, worst scan's 95% ${fmt(t.worstP95)} mm${t.movedTried ? `, moved dot named in ${t.movedRight}/${t.movedTried}` : ''}, apart afterwards ${t.retriedWrong}`)
