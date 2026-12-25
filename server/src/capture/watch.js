// SPDX-License-Identifier: AGPL-3.0-only
// A scanner program's projects watched, for any brand's add-on (addons.js,
// CAPTURE.md Y11): its projects folder looked at every few seconds, and a cloud
// or mesh it adds to a project offered in the window once its file has held
// still. Only each project's stamp file (brand.projectStamp: Revo Scan's
// .revox) is looked at each time; a project is read again only when that file
// changes. Nothing in the folder is ever written to.
//
// What was there at the first look is listed but not new; what lands after it
// is new until the app starts again.

import fs from 'node:fs'
import path from 'node:path'

const STABLE_MS = 4000

export class ProjectWatch {
  /**
   * brand: the add-on (addons.js Brand); onScan({ project, scan }) for each scan that lands after the first look;
   * log(line) for the activity log.
   */
  constructor({ brand, folder, log = () => {}, onScan = () => {}, intervalMs = 3000, stableMs = STABLE_MS } = {}) {
    this.brand = brand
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
    this.projects = new Map() // id → { stampMtime, project }
    this.unread = new Set() // ids whose project file is there and could not be read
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
        this.log(`${this.brand.software}: ${e.message}`)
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
      const stamp = this.brand.projectStamp(dir)
      if (!stamp) continue
      seen.add(d.name)
      let mtime
      try {
        mtime = fs.statSync(path.join(dir, stamp)).mtimeMs
      } catch {
        continue
      }
      const had = this.projects.get(d.name)
      if (had && had.stampMtime === mtime) continue
      const project = this.brand.readProject(dir)
      if (!project) {
        // Being written, and read at a later look; or of a kind this app does not know (strange).
        this.unread.add(d.name)
        continue
      }
      this.unread.delete(d.name)
      this.projects.set(d.name, { stampMtime: mtime, project })
      for (const s of project.scans) {
        if (this.known.has(s.file) || this.pending.has(s.file)) continue
        if (this.first) this.known.add(s.file)
        else this.pending.set(s.file, { size: s.bytes, mtime: s.mtime, since: now, id: project.id })
      }
    }
    for (const id of this.projects.keys()) if (!seen.has(id)) this.projects.delete(id)
    for (const id of this.unread) if (!seen.has(id)) this.unread.delete(id)

    // A new scan counts once its file has held still: a program writes a large cloud slowly.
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
      const project = this.brand.readProject(dir) ?? this.projects.get(p.id)?.project
      const scan = project?.scans.find((s) => s.file === file)
      if (!scan) continue
      this.known.add(file)
      this.fresh.set(file, now)
      landed.push({ project, scan })
      this.log(`${this.brand.software}: ${project.name}: ${scan.kind === 'cloud' ? 'cloud' : 'mesh'} ${scan.name} landed (${scan.count ?? '?'} ${scan.kind === 'cloud' ? 'points' : 'vertices'})`)
      try {
        this.onScan({ project, scan })
      } catch (e) {
        this.log(`${this.brand.software}: ${e.message}`)
      }
    }
    this.first = false
    return landed
  }

  /**
   * The scans known, newest first, as the window shows them: [{ project: { id, name, version, known, preview, frames },
   * kind, name, rel, count, faces, spacing, bytes, mtime, fresh }]. Scans still being written are left out.
   */
  list({ limit = 30 } = {}) {
    const out = []
    for (const { project } of this.projects.values()) {
      for (const s of project.scans) {
        if (!this.known.has(s.file)) continue
        out.push({
          project: { id: project.id, name: project.name, version: project.version, known: project.known, preview: Boolean(project.preview), frames: Boolean(project.framesBytes), markers: Boolean(project.markers) },
          kind: s.kind,
          name: s.name,
          rel: s.rel,
          count: s.count,
          faces: s.faces,
          spacing: s.spacing,
          bytes: s.bytes,
          mtime: s.mtime,
          fresh: this.fresh.has(s.file),
          // The points as scanned, to clean in place of the fused ones (Y15).
          raw: project.raw?.rel ?? null,
        })
      }
    }
    out.sort((a, b) => b.mtime - a.mtime)
    return out.slice(0, limit)
  }

  /**
   * The projects this app does not know yet (Y17): { n, versions }, how many and of which versions of the program's
   * project file ('' for one that gives none or could not be read), or null for none.
   */
  strange() {
    const odd = [...this.projects.values()].filter(({ project }) => !project.known && project.lacks?.length).map(({ project }) => project.version)
    const n = odd.length + this.unread.size
    return n ? { n, versions: [...new Set([...odd, ...(this.unread.size ? [''] : [])])] } : null
  }

  /** A listed project read afresh, or null. */
  project(projectId) {
    if (!this.folder || typeof projectId !== 'string' || !/^[\w.-]+$/.test(projectId) || projectId.startsWith('.') || !this.projects.has(projectId)) return null
    return this.brand.readProject(path.join(this.folder, projectId))
  }

  /** A project and one of its scans, read afresh: { project, scan }, or null when either is not there (or not listed). */
  find(projectId, rel) {
    if (!this.folder || typeof projectId !== 'string' || !/^[\w.-]+$/.test(projectId) || projectId.startsWith('.')) return null
    const project = this.brand.readProject(path.join(this.folder, projectId))
    if (project?.raw && project.raw.rel === rel && this.projects.has(projectId)) return { project, scan: project.raw }
    const scan = project?.scans.find((s) => s.rel === rel)
    return scan && this.known.has(scan.file) ? { project, scan } : null
  }
}
