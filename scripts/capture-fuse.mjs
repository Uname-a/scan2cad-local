#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// The trial of CAPTURE.md Y19 on a real project: a Revo Scan 6 project's
// saved frames fused by the service (server/src/capture/fuse.js) and laid over
// Revo Scan's own fused cloud. Not shipped; nothing in the app uses it.
//
//   node scripts/capture-fuse.mjs <project folder> [--spacing mm] [--every N] [--compute auto|gpu|cpu] [--stored] [--out file.ply]
//
// --stored fuses half-size depth frames at their stored places, not placed on
// each other first (Y19).
//
// The spacing defaults to the project's own point distance. Give it a copy of a
// project, as the plan asks: the frames file is copied again into a temporary
// folder and only the copy is opened. Decided 2 December 2026 (CAPTURE.md,
// decision 1): for the user's own use; nothing built on it goes to a client
// before the lawyer's read (Y2).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fuseFrames, fusedPly } from '../server/src/capture/fuse.js'
import { openFrames } from '../server/src/capture/brands/revopoint/frames.js'
import { placeAgain, reading, sampleOf } from '../server/src/capture/mend.js'
import { chooseCells } from '../server/src/capture/compute.js'
import { Grid } from '../server/src/cloud/grid.js'

const args = process.argv.slice(2)
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')))
const opt = (name, d) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : d
}
if (!dir) {
  console.error('usage: node scripts/capture-fuse.mjs <project folder> [--spacing mm] [--every N] [--compute auto|gpu|cpu] [--stored] [--out file.ply]')
  process.exit(2)
}

/** Revo Scan's first fused cloud: positions and normals, and its file's name. */
function theirCloud(projectDir) {
  const name = fs.readdirSync(projectDir).find((f) => f.endsWith('.revox'))
  const revox = JSON.parse(fs.readFileSync(path.join(projectDir, name), 'utf8'))
  const entry = revox.point_clouds?.[0]
  if (!entry) return null
  const buf = fs.readFileSync(path.join(projectDir, entry.file))
  const end = buf.indexOf('end_header\n') + 11
  const head = buf.subarray(0, end).toString('latin1')
  const n = Number(/element vertex (\d+)/.exec(head)[1])
  const props = head.split('\n').filter((l) => l.startsWith('property'))
  if (!props.every((p) => p.startsWith('property float'))) throw new Error('only float PLY handled here')
  const s = props.length
  const P = new Float32Array(3 * n)
  const N = new Float32Array(3 * n)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 3; j++) {
      P[3 * i + j] = buf.readFloatLE(end + 4 * (s * i + j))
      N[3 * i + j] = buf.readFloatLE(end + 4 * (s * i + 3 + j))
    }
  return { P, N, n, file: entry.file, pitch: revox.param_template?.postProcessParam?.pointPitch }
}

/** Index and distance of the nearest point of grid g to (x, y, z) within r, or null. */
function nearest(g, x, y, z, r) {
  let best = -1
  let bd = r * r
  g.near(x, y, z, r, (j, d2) => {
    if (d2 < bd) {
      bd = d2
      best = j
    }
  })
  return best < 0 ? null : { j: best, d: Math.sqrt(bd) }
}

const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * (a.length - 1)))]
const theirs = theirCloud(dir)
const spacing = Number(opt('--spacing', theirs?.pitch ?? 0.1))
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-fuse-'))
let last = 0
const use = await chooseCells(opt('--compute', 'auto'))
try {
  const { cloud, info } = await fuseFrames(dir, {
    open: openFrames,
    spacing,
    makeCells: use.makeCells,
    every: Number(opt('--every', 1)),
    workDir,
    settle: !args.includes('--stored'),
    onProgress: ({ done, total }) => {
      if (Date.now() - last > 5000) {
        last = Date.now()
        console.log(`  ${done} of ${total} frames`)
      }
    },
  })
  console.log(`fused ${info.frames} ${info.kind === 'points' ? 'laser' : 'depth'} frames, ${info.points.toLocaleString('en')} points, into ${cloud.count.toLocaleString('en')} at ${spacing} mm in ${(info.ms / 1000).toFixed(1)} s (reading and binning on the ${use.where === 'gpu' ? `card, ${use.card.name}` : 'processor'}: ${(info.binMs / 1000).toFixed(1)} s)`)
  for (const w of info.warnings) console.log(`warning: ${w}`)
  const fr = [...cloud.frames].sort((a, b) => a - b)
  const sc = [...cloud.scatter].sort((a, b) => a - b)
  console.log(`frames a point: median ${pct(fr, 0.5)}, 90th percentile ${pct(fr, 0.9)}; scatter along the normal: median ${pct(sc, 0.5).toFixed(4)} mm, 90th percentile ${pct(sc, 0.9).toFixed(4)} mm`)
  const out = opt('--out')
  if (out) {
    fs.writeFileSync(out, fusedPly(cloud))
    console.log(`written: ${out}`)
  }
  if (!theirs) {
    console.log('this project has no fused cloud of Revo Scan\'s to compare with')
  } else {
    console.log(`Revo Scan's cloud: ${theirs.file}, ${theirs.n.toLocaleString('en')} points at ${theirs.pitch} mm`)
    // Ours against theirs: each of a sample of our points, along their normal, where they have a point within 1 mm.
    const gT = new Grid(theirs.P, theirs.n, 1)
    const d = []
    const byFrames = { 'seen by 1 frame': [], 'seen by 2 to 3': [], 'seen by 4 or more': [] }
    let away = 0
    const step = Math.max(1, Math.floor(cloud.count / 200000))
    for (let i = 0; i < cloud.count; i += step) {
      const x = cloud.positions[3 * i]
      const y = cloud.positions[3 * i + 1]
      const z = cloud.positions[3 * i + 2]
      const m = nearest(gT, x, y, z, 1)
      if (!m) {
        away++
        continue
      }
      const j = m.j
      const e = Math.abs((x - theirs.P[3 * j]) * theirs.N[3 * j] + (y - theirs.P[3 * j + 1]) * theirs.N[3 * j + 1] + (z - theirs.P[3 * j + 2]) * theirs.N[3 * j + 2])
      d.push(e)
      const f = cloud.frames[i]
      byFrames[f === 1 ? 'seen by 1 frame' : f <= 3 ? 'seen by 2 to 3' : 'seen by 4 or more'].push(e)
    }
    d.sort((a, b) => a - b)
    for (const [k, a] of Object.entries(byFrames)) {
      a.sort((p, q) => p - q)
      if (a.length) console.log(`  ${k}: ${a.length} points, median ${pct(a, 0.5).toFixed(4)} mm, 90th percentile ${pct(a, 0.9).toFixed(4)} mm`)
    }
    const tried = d.length + away
    console.log(`our points with one of theirs within 1 mm: ${((100 * d.length) / tried).toFixed(1)}% (the rest: what Revo Scan's cleanup cut, or frames it did not keep)`)
    if (d.length) console.log(`  distance to their surface: median ${pct(d, 0.5).toFixed(4)} mm, 90th percentile ${pct(d, 0.9).toFixed(4)} mm`)
    // The same with ours brought onto theirs by one rigid move: what is left is shape, not where the whole lies.
    const seen = []
    for (let i = 0; i < cloud.count; i++) if (cloud.frames[i] >= 4) seen.push(cloud.positions[3 * i], cloud.positions[3 * i + 1], cloud.positions[3 * i + 2])
    const some = sampleOf(Float32Array.from(seen), 20000)
    const surface = {
      near: (x, y, z) => {
        const m = nearest(gT, x, y, z, 1)
        return m && { q: theirs.P.subarray(3 * m.j, 3 * m.j + 3), n: theirs.N.subarray(3 * m.j, 3 * m.j + 3) }
      },
    }
    const as = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const onto = placeAgain(some, as, surface, { rounds: 30, reach: 1 })
    const [a, b] = [as, onto?.pose ?? as].map((m) => reading(some, m, surface))
    if (a.off !== null) console.log(`  points four frames or more saw: median ${a.off.toFixed(4)} mm (${(100 * a.lands).toFixed(0)}% near), brought onto theirs by one rigid move ${b.off.toFixed(4)} mm (${(100 * b.lands).toFixed(0)}%)`)
    // Theirs covered by ours: each of a sample of their points with one of ours within twice the spacing.
    const gO = new Grid(cloud.positions, cloud.count, Math.max(1, 2 * spacing))
    let covered = 0
    let asked = 0
    const r = Math.max(2 * spacing, 2 * (theirs.pitch || 0))
    for (let i = 0; i < theirs.n; i += Math.max(1, Math.floor(theirs.n / 100000))) {
      asked++
      if (nearest(gO, theirs.P[3 * i], theirs.P[3 * i + 1], theirs.P[3 * i + 2], r)) covered++
    }
    console.log(`their points with one of ours within ${r.toFixed(2)} mm: ${((100 * covered) / asked).toFixed(1)}%`)
  }
} finally {
  fs.rmSync(workDir, { recursive: true, force: true })
}
