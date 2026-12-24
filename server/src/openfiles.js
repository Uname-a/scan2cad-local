// SPDX-License-Identifier: AGPL-3.0-only
// Scans opened from outside the app — double-clicked, "Open with", dropped on
// its icon, or named on its command line: each one a job, started at once,
// with the files beside it that belong to it (an OBJ's MTL and textures). No
// AI model was in sight as it was opened: a paid one is asked about first
// (jobs.js start, STUDIO.md W77).

import fs from 'node:fs'
import path from 'node:path'
import { MESH_EXT, CLOUD_EXT, SIDECAR_EXT, ext } from './meshprep.js'

/** Whether a file is a scan the app opens (a mesh or a point cloud). */
export const isScan = (f) => MESH_EXT.has(ext(f)) || CLOUD_EXT.has(ext(f))

/** The scans among a process's arguments: existing files, not switches; a relative one is in cwd, the folder it was named in. */
export function scansIn(argv, cwd = process.cwd()) {
  return argv
    .filter((a) => typeof a === 'string' && !a.startsWith('-') && isScan(a))
    .map((a) => path.resolve(cwd, a))
    .filter((f) => fs.existsSync(f) && fs.statSync(f).isFile())
}

/** The scan and its sidecars: files of the same base name, and the images an MTL names. */
export function filesOf(scan) {
  const dir = path.dirname(scan)
  const base = path.basename(scan, path.extname(scan)).toLowerCase()
  const out = [scan]
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f)
    if (full === scan || !SIDECAR_EXT.has(ext(f)) || path.basename(f, path.extname(f)).toLowerCase() !== base) continue
    out.push(full)
    if (ext(f) === 'mtl') {
      for (const m of fs.readFileSync(full, 'utf8').matchAll(/map_\w+\s+(.+)/g)) {
        const img = path.join(dir, path.basename(m[1].trim()))
        if (fs.existsSync(img) && !out.includes(img)) out.push(img)
      }
    }
  }
  return out
}

/** Each scan a job of its own, its files copied in and the job started. Returns the job ids. */
export function openScans(jobs, scans, { log = () => {}, source = 'opened' } = {}) {
  const ids = []
  for (const scan of scans) {
    const job = jobs.create({ name: path.basename(scan), source })
    for (const f of filesOf(scan)) fs.copyFileSync(f, jobs.inputPath(job.id, path.basename(f)))
    jobs.start(job.id)
    log(`Opened ${scan} → job ${job.id}`)
    ids.push(job.id)
  }
  return ids
}
