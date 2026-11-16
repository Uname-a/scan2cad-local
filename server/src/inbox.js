// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The inbox: a folder watched for scans. Point Revo Scan's export at it (or
// drop files in) and each scan becomes a job by itself. A file counts once its
// size has held still for a few seconds — Revo Scan writes large files
// slowly — and files that share a base name (an OBJ, its MTL and textures)
// go into one job. Processed files move to inbox/processed/.

import fs from 'node:fs'
import path from 'node:path'
import { ACCEPTED_EXT, MESH_EXT, CLOUD_EXT, ext } from './meshprep.js'

const STABLE_MS = 4000

export class Inbox {
  constructor({ jobs, folder, log = () => {}, intervalMs = 2000 }) {
    this.jobs = jobs
    this.folder = folder
    this.log = log
    this.intervalMs = intervalMs
    this.seen = new Map() // file -> { size, mtime, since }
    this.taken = new Set() // files copied into a job but not movable (still open elsewhere)
    this.timer = null
  }

  setFolder(folder) {
    this.folder = folder
    this.seen.clear()
  }

  start() {
    if (this.timer) return
    fs.mkdirSync(this.folder, { recursive: true })
    this.timer = setInterval(() => this.scan().catch((e) => this.log(`Inbox: ${e.message}`)), this.intervalMs)
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
  }

  async scan(now = Date.now()) {
    if (!fs.existsSync(this.folder)) return []
    const entries = fs
      .readdirSync(this.folder, { withFileTypes: true })
      .filter((d) => d.isFile() && ACCEPTED_EXT.has(ext(d.name)) && !d.name.startsWith('.') && !this.taken.has(path.join(this.folder, d.name)))
    const ready = []
    for (const d of entries) {
      const f = path.join(this.folder, d.name)
      let st
      try {
        st = fs.statSync(f)
      } catch {
        continue
      }
      const prev = this.seen.get(f)
      if (!prev || prev.size !== st.size || prev.mtime !== st.mtimeMs) {
        this.seen.set(f, { size: st.size, mtime: st.mtimeMs, since: now })
        continue
      }
      if (now - prev.since >= STABLE_MS) ready.push(f)
    }
    // Group by base name; a group needs a scan (mesh or cloud), sidecars alone wait.
    const groups = new Map()
    for (const f of ready) {
      const key = path.basename(f, path.extname(f)).toLowerCase()
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(f)
    }
    const made = []
    for (const [, files] of groups) {
      const scan = files.find((f) => MESH_EXT.has(ext(f)) || CLOUD_EXT.has(ext(f)))
      if (!scan) continue
      // An OBJ's textures may carry other names: take the image files the MTL names.
      const extra = []
      for (const mtl of files.filter((f) => ext(f) === 'mtl')) {
        for (const m of fs.readFileSync(mtl, 'utf8').matchAll(/map_\w+\s+(.+)/g)) {
          const img = path.join(this.folder, path.basename(m[1].trim()))
          if (fs.existsSync(img) && !files.includes(img)) extra.push(img)
        }
      }
      const all = [...files, ...extra]
      const job = this.jobs.create({ name: path.basename(scan), source: 'inbox' })
      const processed = path.join(this.folder, 'processed')
      fs.mkdirSync(processed, { recursive: true })
      for (const f of all) {
        fs.copyFileSync(f, this.jobs.inputPath(job.id, path.basename(f)))
        try {
          fs.renameSync(f, path.join(processed, path.basename(f)))
        } catch {
          this.taken.add(f) // in use: left where it is, but never taken twice
        }
        this.seen.delete(f)
      }
      this.log(`Inbox: ${path.basename(scan)} → job ${job.id}`)
      this.jobs.start(job.id)
      made.push(job.id)
    }
    return made
  }
}
