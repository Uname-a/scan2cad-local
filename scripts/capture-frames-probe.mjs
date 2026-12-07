#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The test of CAPTURE.md items Y6 and Y18 (docs/capture-frames-file.md), on a real project: each frame of a Revo
// Scan 6 project, read by the service's reader (server/src/capture/brands/revopoint/frames.js) and placed by its stored pose, is
// measured against Revo Scan's own fused cloud. Not shipped; nothing in the app uses it.
//
//   node scripts/capture-frames-probe.mjs <project folder> [--every N] [--sample N]
//
// Give it a copy of a project, as the plan asks. The reader copies the frames file into a temporary folder and
// opens the copy; the project folder is only read. Decided 2 December 2026 (CAPTURE.md, decision 1): for the
// user's own use; nothing built on what it shows goes to a client before the lawyer's read (Y2).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openFrames, placePoints } from '../server/src/capture/brands/revopoint/frames.js'

const args = process.argv.slice(2)
const dir = args.find((a) => !a.startsWith('--'))
const opt = (name, d) => {
  const i = args.indexOf(name)
  return i >= 0 ? Number(args[i + 1]) : d
}
const every = opt('--every', 1)
const sampleN = opt('--sample', 300)
if (!dir) {
  console.error('usage: node scripts/capture-frames-probe.mjs <project folder> [--every N] [--sample N]')
  process.exit(2)
}

/** Revo Scan's first fused cloud, as the yardstick: positions and normals. */
function fusedCloud(projectDir) {
  const name = fs.readdirSync(projectDir).find((f) => f.endsWith('.revox'))
  const entry = JSON.parse(fs.readFileSync(path.join(projectDir, name), 'utf8')).point_clouds?.[0]
  if (!entry) throw new Error('this project has no fused cloud to compare with')
  const buf = fs.readFileSync(path.join(projectDir, entry.file))
  const end = buf.indexOf('end_header\n') + 11
  const head = buf.subarray(0, end).toString('latin1')
  const n = Number(/element vertex (\d+)/.exec(head)[1])
  const props = head.split('\n').filter((l) => l.startsWith('property'))
  if (!props.every((p) => p.startsWith('property float'))) throw new Error('only float PLY handled here')
  const s = props.length
  const P = new Float64Array(3 * n)
  const N = new Float64Array(3 * n)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 3; j++) {
      P[3 * i + j] = buf.readFloatLE(end + 4 * (s * i + j))
      N[3 * i + j] = buf.readFloatLE(end + 4 * (s * i + 3 + j))
    }
  return { P, N, n, file: entry.file }
}

const F = fusedCloud(dir)
const grid = new Map()
const key = (a, b, c) => `${a},${b},${c}`
for (let i = 0; i < F.n; i++) {
  const k = key(Math.floor(F.P[3 * i]), Math.floor(F.P[3 * i + 1]), Math.floor(F.P[3 * i + 2]))
  if (!grid.has(k)) grid.set(k, [])
  grid.get(k).push(i)
}
/** The distance along the normal of the nearest fused point within 1 mm, or null. */
function toSurface(x, y, z) {
  const gx = Math.floor(x)
  const gy = Math.floor(y)
  const gz = Math.floor(z)
  let best = -1
  let bd = 1
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (let c = -1; c <= 1; c++)
        for (const i of grid.get(key(gx + a, gy + b, gz + c)) || []) {
          const d = Math.hypot(F.P[3 * i] - x, F.P[3 * i + 1] - y, F.P[3 * i + 2] - z)
          if (d < bd) {
            bd = d
            best = i
          }
        }
  if (best < 0) return null
  return Math.abs((x - F.P[3 * best]) * F.N[3 * best] + (y - F.P[3 * best + 1]) * F.N[3 * best + 1] + (z - F.P[3 * best + 2]) * F.N[3 * best + 2])
}
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1]

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frames-probe-'))
let r
try {
  r = await openFrames(dir, { workDir })
  const { kind, count, posed, lineType, scanMode, version } = r.info
  console.log(`frames file version ${version}; ${count} frames with ${kind ?? 'no points or depth'}, ${posed} poses; scan mode ${scanMode}, line type ${lineType}`)
  if (kind) measure(r)
} finally {
  r?.close()
  fs.rmSync(workDir, { recursive: true, force: true })
}

function measure(r) {
  console.log(`yardstick: ${F.file} (${F.n} points)`)
  let on = 0
  let off = 0
  const perFrame = []
  for (const f of r.frames({ every })) {
    const n = f.points.length / 3
    if (!n) continue
    const m = Math.min(sampleN, n)
    const sample = new Float32Array(3 * m)
    for (let s = 0; s < m; s++) sample.set(f.points.subarray(3 * Math.floor((s * n) / m), 3 * Math.floor((s * n) / m) + 3), 3 * s)
    const w = placePoints(sample, f.pose)
    const d = []
    for (let i = 0; i < w.length; i += 3) {
      const q = toSurface(w[i], w[i + 1], w[i + 2])
      if (q !== null) d.push(q)
    }
    if (d.length) {
      on++
      perFrame.push(median(d))
    } else off++
  }
  console.log(`frames tried: ${on + off}; on the fused cloud: ${on}; with no point within 1 mm of it: ${off}`)
  if (perFrame.length) {
    const s = [...perFrame].sort((a, b) => a - b)
    console.log(`per-frame median distance to Revo Scan's surface: median ${median(s).toFixed(4)} mm, 90th percentile ${s[Math.floor(0.9 * (s.length - 1))].toFixed(4)} mm`)
  }
  console.log(`global markers: ${r.globalMarkers().length}; markers in the first frame: ${r.markers(r.info.ids[0]).length}`)
}
