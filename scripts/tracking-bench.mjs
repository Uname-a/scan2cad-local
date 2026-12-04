#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The tracking bench on real scans (CAPTURE.md Y59): each saved Revo Scan
// project's markers, frame by frame, tracked by server/src/capture/track.js
// after being spoiled in each of the bench's ways, with Revo Scan's own stored
// poses as the truth. Reads the projects only (through a copy of the frames);
// prints figures and the projects' first eight characters, nothing else.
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
  let globalMap
  try {
    const r = await openFrames(dir, { workDir })
    const ids = r.info.ids
    for (let i = 0; i < ids.length && scan.length < max; i++) {
      const f = r.frame(ids[i])
      if (!f?.pose) continue
      const markers = r.markers(ids[i])
      scan.push({ time: i, markers, truth: f.pose })
    }
    globalMap = r.globalMarkers()
    r.close()
  } catch (e) {
    console.log(`${name.slice(0, 8)}: not read (${e.message})`)
    continue
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      // Windows may hold a copy a moment longer; the temporary folder is left for the system to clear.
    }
  }
  if (scan.length < 50 || !scan.some((f) => f.markers.length >= 4)) continue
  for (const spoil of spoils) {
    const t0 = performance.now()
    const map = spoil === 'resume' && globalMap.length >= 4 ? globalMap : null
    const b = runBench(scan, spoil, { seed, map })
    const ms = (performance.now() - t0) / b.frames
    const tot = totals.get(spoil) ?? { scans: 0, frames: 0, placed: 0, wrong: 0, lost: 0, lookAlike: 0, worstP95: 0, movedRight: 0, movedTried: 0, retriedWrong: 0 }
    tot.scans++
    tot.frames += b.frames
    tot.placed += b.placed
    tot.wrong += b.wrong
    tot.lost += b.lost
    tot.lookAlike += b.lookAlike
    tot.retriedWrong += b.retried.wrong
    tot.worstP95 = Math.max(tot.worstP95, b.error.p95 || 0)
    if (b.movedRight !== null) {
      tot.movedTried++
      if (b.movedRight) tot.movedRight++
    }
    totals.set(spoil, tot)
    console.log(`${name.slice(0, 8)} ${spoil}${map ? ' (global map)' : ''}: ${b.placed}/${b.frames} placed, ${b.wrong} wrong, ${b.lost} lost, ${b.lookAlike} look-alike; off ${fmt(b.error.median)} / ${fmt(b.error.p95)} / worst ${fmt(b.error.worst)} mm; back after ${b.backAfter.join(',') || '-'}; moved named ${b.moved}${b.movedRight === null ? '' : b.movedRight ? ' (the one)' : ' (not the one)'}; afterwards ${b.retried.placed}/${b.retried.of} (${b.retried.wrong} wrong); ${ms.toFixed(2)} ms a frame`)
  }
}
console.log('\nAll scans:')
for (const [spoil, t] of totals) console.log(`${spoil}: ${t.scans} scans, ${t.placed}/${t.frames} placed, ${t.wrong} wrong, ${t.lost} lost, ${t.lookAlike} look-alike, worst scan's 95% ${fmt(t.worstP95)} mm${t.movedTried ? `, moved dot named in ${t.movedRight}/${t.movedTried}` : ''}, wrong afterwards ${t.retriedWrong}`)
