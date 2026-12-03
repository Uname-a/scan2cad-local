// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Revo Scan's projects watched (CAPTURE.md Y11, the bridge): the Projects
// folder looked at every few seconds, and a fused cloud or mesh that Revo Scan
// adds to a project offered in the window once its file has held still. Only
// .revox times are read at each look; a project is read again only when its
// .revox changes. Nothing in the folder is ever written to.
//
// What was there at the first look is listed but not new; what lands after it
// is new until the app starts again.

import fs from 'node:fs'
import path from 'node:path'
import { readProject, revoxIn } from './revoproject.js'

const STABLE_MS = 4000

export class RevoWatch {
  /** onScan({ project, scan }) for each scan that lands after the first look; log(line) for the activity log. */
  constructor({ folder, log = () => {}, onScan = () => {}, intervalMs = 3000, stableMs = STABLE_MS } = {}) {
    this.log = log
    this.onScan = onScan
    this.intervalMs = intervalMs
    this.stableMs = stableMs
    this.timer = null
    this.setFolder(folder)
  }

  /** Watch another folder (or none): what was known of the last is forgotten, and its first look lists without offering. */
  setFolder(folder) {
    this.folder = folder || null
    this.projects = new Map() // id → { revoxMtime, project }
    this.pending = new Map() // file → { size, mtime, since }
    this.known = new Set() // scan files listed already
    this.fresh = new Map() // file → when it landed
    this.first = true
    this.found = false
  }

  start() {
    if (this.timer) return
    this.look()
    this.timer = setInterval(() => {
      try {
        this.look()
      } catch (e) {
        this.log(`Revo Scan: ${e.message}`)
      }
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
  }

  get running() {
    return Boolean(this.timer)
  }

  /** One look at the folder: the scans that landed in it since the last, [{ project, scan }]. */
  look(now = Date.now()) {
    const landed = []
    let dirs
    try {
      dirs = this.folder ? fs.readdirSync(this.folder, { withFileTypes: true }).filter((d) => d.isDirectory()) : []
      this.found = Boolean(this.folder)
    } catch {
      this.found = false
      dirs = []
    }
    const seen = new Set()
    for (const d of dirs) {
      const dir = path.join(this.folder, d.name)
      const revox = revoxIn(dir)
      if (!revox) continue
      seen.add(d.name)
      let mtime
      try {
        mtime = fs.statSync(path.join(dir, revox)).mtimeMs
      } catch {
        continue
      }
      const had = this.projects.get(d.name)
      if (had && had.revoxMtime === mtime) continue
      const project = readProject(dir)
      if (!project) continue
      this.projects.set(d.name, { revoxMtime: mtime, project })
      for (const s of project.scans) {
        if (this.known.has(s.file) || this.pending.has(s.file)) continue
        if (this.first) this.known.add(s.file)
        else this.pending.set(s.file, { size: s.bytes, mtime: s.mtime, since: now, id: project.id })
      }
    }
    for (const id of this.projects.keys()) if (!seen.has(id)) this.projects.delete(id)

    // A new scan counts once its file has held still: Revo Scan writes a large cloud slowly.
    for (const [file, p] of this.pending) {
      let st
      try {
        st = fs.statSync(file)
      } catch {
        this.pending.delete(file)
        continue
      }
      if (st.size !== p.size || st.mtimeMs !== p.mtime) {
        this.pending.set(file, { ...p, size: st.size, mtime: st.mtimeMs, since: now })
        continue
      }
      if (now - p.since < this.stableMs) continue
      this.pending.delete(file)
      // The project read again, so the scan carries the file as it now is.
      const dir = path.join(this.folder, p.id)
      const project = readProject(dir) ?? this.projects.get(p.id)?.project
      const scan = project?.scans.find((s) => s.file === file)
      if (!scan) continue
      this.known.add(file)
      this.fresh.set(file, now)
      landed.push({ project, scan })
      this.log(`Revo Scan: ${project.name}: ${scan.kind === 'cloud' ? 'cloud' : 'mesh'} ${scan.name} landed (${scan.count ?? '?'} ${scan.kind === 'cloud' ? 'points' : 'vertices'})`)
      try {
        this.onScan({ project, scan })
      } catch (e) {
        this.log(`Revo Scan: ${e.message}`)
      }
    }
    this.first = false
    return landed
  }

  /**
   * The scans known, newest first, as the window shows them: [{ project: { id, name, version, known, preview },
   * kind, name, rel, count, faces, spacing, bytes, mtime, fresh }]. Scans still being written are left out.
   */
  list({ limit = 30 } = {}) {
    const out = []
    for (const { project } of this.projects.values()) {
      for (const s of project.scans) {
        if (!this.known.has(s.file)) continue
        out.push({
          project: { id: project.id, name: project.name, version: project.version, known: project.known, preview: Boolean(project.preview) },
          kind: s.kind,
          name: s.name,
          rel: s.rel,
          count: s.count,
          faces: s.faces,
          spacing: s.spacing,
          bytes: s.bytes,
          mtime: s.mtime,
          fresh: this.fresh.has(s.file),
        })
      }
    }
    out.sort((a, b) => b.mtime - a.mtime)
    return out.slice(0, limit)
  }

  /** A project and one of its scans, read afresh: { project, scan }, or null when either is not there (or not listed). */
  find(projectId, rel) {
    if (!this.folder || typeof projectId !== 'string' || !/^[\w.-]+$/.test(projectId) || projectId.startsWith('.')) return null
    const project = readProject(path.join(this.folder, projectId))
    const scan = project?.scans.find((s) => s.rel === rel)
    return scan && this.known.has(scan.file) ? { project, scan } : null
  }
}
