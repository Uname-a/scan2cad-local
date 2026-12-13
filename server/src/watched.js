// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The watched folder (CLEANUP.md K77): any scan that lands in a folder the
// person names is cleaned and meshed with a cleanup preset, without a press,
// as a scanner program's projects are by Y41's whole press.
//
// A folder of its own beside the inbox (inbox.js), not the inbox again. The
// inbox moves each scan it takes into processed/, and that move is how it
// knows a scan was taken. This folder is often one another program owns (a
// scanner program's export folder, a share), so its files are only read:
// never moved, renamed or written beside. What was taken is remembered
// instead, each file by its path, size and time, in a state file, so a
// restart does not take it again. A file changed after it was taken (saved
// again under its name) is a new scan, taken again.
//
// Only the folder itself is read, not the folders in it. A scan counts once
// its size has held still for a few seconds, as in the inbox; files that share
// a base name (an OBJ, its MTL and textures, a marker list) go into one job.
// Files already in the folder at start-up are taken, unless they were taken
// before; switched on in Settings with files there, the window asks first
// (skipExisting: only scans saved from now on).

import fs from 'node:fs'
import path from 'node:path'
import { CLOUD_EXT, MARKER_EXT, MESH_EXT, SIDECAR_EXT, ext, isPointText } from './meshprep.js'
import { cleanDefault, texturesOf } from './inbox.js'
import { presetNamed } from './cloud/cleanpresets.js'

const STABLE_MS = 4000
/** The most files remembered as taken: the oldest forgotten past it. */
const MAX_REMEMBERED = 5000

/** A scan a cleanup reads (cloud/cleanjobs.js scansIn): a cloud or a mesh, not a STEP. A .txt is looked into later. */
const isScan = (name) => CLOUD_EXT.has(ext(name)) || (MESH_EXT.has(ext(name)) && !['step', 'stp'].includes(ext(name)))
/** A file that goes into a job beside a scan of its base name. */
const isCompanion = (name) => SIDECAR_EXT.has(ext(name)) || MARKER_EXT.has(ext(name))
const keyOf = (f) => path.basename(f, path.extname(f)).toLowerCase()
/** A path as compared: whole, and without regard to case on Windows. */
const samePath = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === ''
/** A file as remembered: its whole path, in one case on Windows, so the folder typed otherwise finds it taken. */
const fileKey = (f) => (process.platform === 'win32' ? path.resolve(f).toLowerCase() : path.resolve(f))

/** The files in a folder now that would each be a scan to clean: [file] (a .txt only when it holds points). */
export function scansWaiting(folder) {
  let listed
  try {
    listed = fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
  return listed
    .filter((d) => d.isFile() && !d.name.startsWith('.') && isScan(d.name))
    .map((d) => path.join(folder, d.name))
    .filter((f) => ext(f) !== 'txt' || isPointText(f))
}

/**
 * The cleanup preset the folder's scans are cleaned with: the one named (watched.preset), else Settings' own for
 * unattended cleaning (cleaning.preset), else Standard. { preset, missing }: missing, a name given that is not there.
 */
export function watchedPreset(watched, cleaning) {
  const name = String(watched?.preset ?? '').trim()
  const named = name ? presetNamed(cleaning?.presets, name) : null
  return { preset: named ?? cleanDefault(cleaning), missing: name && !named ? name : null }
}

/** Whether a folder is the inbox's, or inside it, or holds it: the two would take the same files. */
export function overlaps(a, b) {
  if (!a || !b) return false
  const r1 = path.relative(path.resolve(a), path.resolve(b))
  const r2 = path.relative(path.resolve(b), path.resolve(a))
  const inside = (r) => r === '' || (!r.startsWith('..') && !path.isAbsolute(r))
  return inside(r1) || inside(r2)
}

export class WatchedFolder {
  /**
   * jobs: the job store; settings(): { watched, cleaning } as set now; stateFile: where the files taken are written down,
   * so a restart does not take them again (none: kept for this run alone).
   */
  constructor({ jobs, settings = () => ({}), log = () => {}, intervalMs = 2000, stableMs = STABLE_MS, stateFile = null }) {
    this.jobs = jobs
    this.settings = settings
    this.log = log
    this.intervalMs = intervalMs
    this.stableMs = stableMs
    this.stateFile = stateFile
    this.timer = null
    this.folder = null
    this.seen = new Map() // file → { size, mtime, since }: waiting to hold still
    this.taken = new Map() // file → { size, mtime }: taken, or set aside, as it was
    this.said = new Set() // what was said once of a folder or a preset, not every look
    for (const t of this.#readState()) this.taken.set(fileKey(t.file), { size: t.size, mtime: t.mtime })
  }

  get running() {
    return Boolean(this.timer)
  }

  /** Watch another folder (or none): files waiting to hold still are forgotten; those taken stay taken. */
  setFolder(folder) {
    const next = folder || null
    if (next && this.folder && samePath(next, this.folder)) return
    this.folder = next ? path.resolve(next) : null
    this.seen.clear()
    this.said.clear()
  }

  /** Settings as they are now: the folder followed, watched while switched on and named. */
  apply() {
    const w = this.settings().watched ?? {}
    this.setFolder(w.folder)
    if (w.enabled && this.folder) this.start()
    else this.stop()
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => {
      try {
        this.scan()
      } catch (e) {
        this.log(`Watched folder: ${e.message}`)
      }
    }, this.intervalMs)
    this.timer.unref?.()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = null
    this.seen.clear()
  }

  /** "Only scans saved from now on": every scan the folder holds now is marked taken as it is, and kept so past a restart. */
  skipExisting() {
    if (!this.folder) return 0
    const files = []
    for (const f of scansWaiting(this.folder)) {
      try {
        const st = fs.statSync(f)
        this.taken.set(fileKey(f), { size: st.size, mtime: st.mtimeMs })
        files.push(f)
      } catch {
        /* gone */
      }
    }
    this.#writeState()
    this.log(`Watched folder: ${files.length} scan${files.length === 1 ? '' : 's'} already in ${this.folder} left as they are; only scans saved from now on are cleaned`)
    return files.length
  }

  /** How many scans a folder holds now that were not taken yet: each would be cleaned once it is watched. */
  waiting(folder = this.folder) {
    if (!folder) return 0
    let n = 0
    for (const f of scansWaiting(folder)) {
      const was = this.taken.get(fileKey(f))
      let st
      try {
        st = fs.statSync(f)
      } catch {
        continue
      }
      if (!was || was.size !== st.size || was.mtime !== st.mtimeMs) n++
    }
    return n
  }

  /** One look at the folder: the jobs made, [id]. */
  scan(now = Date.now()) {
    if (!this.folder) return []
    let listed
    try {
      listed = fs.readdirSync(this.folder, { withFileTypes: true })
    } catch (err) {
      this.#sayOnce(`gone:${this.folder}`, `Watched folder: ${this.folder} cannot be read (${err.message}); looked at again until it can`)
      return []
    }
    this.said.delete(`gone:${this.folder}`)
    const names = listed.filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => d.name)
    // Every file of a group held still, so an OBJ is not taken before its MTL is written.
    const stamps = new Map()
    const still = new Set()
    for (const name of names) {
      if (!isScan(name) && !isCompanion(name)) continue
      const f = path.join(this.folder, name)
      let st
      try {
        st = fs.statSync(f)
      } catch {
        continue
      }
      stamps.set(f, { size: st.size, mtime: st.mtimeMs })
      const prev = this.seen.get(f)
      if (!prev || prev.size !== st.size || prev.mtime !== st.mtimeMs) {
        this.seen.set(f, { size: st.size, mtime: st.mtimeMs, since: now })
        continue
      }
      if (now - prev.since >= this.stableMs) still.add(f)
    }
    for (const f of this.seen.keys()) if (!stamps.has(f)) this.seen.delete(f)

    const groups = new Map()
    for (const f of stamps.keys()) {
      const k = keyOf(f)
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k).push(f)
    }
    const made = []
    let changed = false
    for (const files of groups.values()) {
      const scans = files.filter((f) => isScan(path.basename(f)))
      for (const scan of scans) {
        const st = stamps.get(scan)
        const was = this.taken.get(fileKey(scan))
        if (was && was.size === st.size && was.mtime === st.mtime) continue
        if (!files.every((f) => still.has(f))) continue
        // A .txt is taken only when it holds points: a README or notes in the folder are left alone.
        if (ext(scan) === 'txt' && !isPointText(scan)) {
          this.taken.set(fileKey(scan), st)
          changed = true
          this.log(`Watched folder: ${path.basename(scan)} is not a point cloud (lines of x y z): left alone`)
          continue
        }
        // Two scans of one base name (part.ply and part.stl) are two jobs; the companions go with each.
        const companions = files.filter((f) => !isScan(path.basename(f)))
        const all = [scan, ...companions, ...texturesOf(this.folder, [scan, ...companions])]
        const id = this.#take(scan, all)
        this.taken.set(fileKey(scan), st)
        changed = true
        if (id) made.push(id)
      }
    }
    if (changed) this.#writeState()
    return made
  }

  /** A scan made into a cleanup job, its files copied in and never touched: the job's id, or null when it could not be. */
  #take(scan, files) {
    const s = this.settings()
    const { preset, missing } = watchedPreset(s.watched, s.cleaning)
    if (missing) this.#sayOnce(`preset:${missing}`, `Watched folder: the cleanup preset "${missing.slice(0, 60)}" is not in Settings: its scans are cleaned with "${preset.name}"`)
    const name = path.basename(scan)
    const job = this.jobs.create({ name, source: 'watched', purpose: 'clean', cleanPreset: preset })
    try {
      for (const f of files) fs.copyFileSync(f, this.jobs.inputPath(job.id, path.basename(f)))
    } catch (err) {
      // Not copied (the disk full, a file locked): no half job, and the scan not tried again until it changes.
      this.log(`Watched folder: ${name} could not be copied into a job (${err.message}): tried again once it changes`)
      try {
        this.jobs.remove(job.id)
      } catch {
        /* the draft's folder stays; nothing runs */
      }
      return null
    }
    this.log(`Watched folder: ${name} → job ${job.id} (cleaned with ${preset.name})${files.length > 1 ? `, with ${files.slice(1).map((f) => path.basename(f)).join(', ')}` : ''}`)
    this.jobs.start(job.id)
    return job.id
  }

  #sayOnce(key, line) {
    if (this.said.has(key)) return
    this.said.add(key)
    this.log(line)
  }

  /** The files taken, from the state file: [{ file, size, mtime }]. */
  #readState() {
    if (!this.stateFile) return []
    try {
      const list = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')).taken
      return Array.isArray(list) ? list.filter((t) => t && typeof t.file === 'string' && Number.isFinite(t.size) && Number.isFinite(t.mtime)) : []
    } catch {
      return []
    }
  }

  /**
   * The files taken, written down. A file of the folder watched that is no longer there is forgotten; those of another
   * folder are kept, so a folder watched again later is not taken again whole.
   */
  #writeState() {
    if (this.folder) {
      for (const f of this.taken.keys()) {
        if (samePath(path.dirname(f), this.folder) && !fs.existsSync(f)) this.taken.delete(f)
      }
    }
    while (this.taken.size > MAX_REMEMBERED) this.taken.delete(this.taken.keys().next().value)
    if (!this.stateFile) return
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true })
      const tmp = `${this.stateFile}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ taken: [...this.taken].map(([file, t]) => ({ file, size: t.size, mtime: t.mtime })) }, null, 1))
      fs.renameSync(tmp, this.stateFile)
    } catch (err) {
      this.#sayOnce('state', `Watched folder: what was taken was not written down (${err.message}): after a restart it would be taken again`)
    }
  }
}
