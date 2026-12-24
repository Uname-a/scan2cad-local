// SPDX-License-Identifier: AGPL-3.0-only
// The inbox: a folder watched for scans. Point Revo Scan's export at it (or
// drop files in) and each scan becomes a job by itself. A file counts once its
// size has held still for a few seconds — Revo Scan writes large files
// slowly — and files that share a base name (an OBJ, its MTL and textures)
// go into one job. Processed files move to inbox/processed/.
// Details for a scan saved unattended (presets.js, AUDIT F4): a subfolder
// named after a preset gives its scans that preset's details (processed files
// move to its own processed/), and a details file beside a scan — part.json
// beside part.stl — gives that scan its own, over the folder's.
// Scans to clean, not model (CLEANUP.md K39): a subfolder named Clean takes
// them, each cleaned unattended with the cleanup preset Settings give
// (cleaning.preset, else Standard), and a folder inside it named after a
// cleanup preset (Clean/Fine detail) with that one. A details file can say
// { "clean": "Draft" } for one scan too.
// Photos of the part for the AI model (photos.js, ROADMAP.md A10): pictures beside a scan named after it (part.jpg,
// part 2.jpg, part before.jpg) go with it, and so do those in a folder of its name; "before" in a name says it shows
// the part before it broke. Not beside a scan that may have pictures of its own as its textures (an OBJ, a PLY).
// Scans to measure by a plan (plans.js, CAPTURE.md Y49): a folder in Plans
// named after it, or { "plan": "<its name>" } in a details file.

import fs from 'node:fs'
import path from 'node:path'
import { ACCEPTED_EXT, MESH_EXT, CLOUD_EXT, ext, isMarkerText, isPointText } from './meshprep.js'
import { jobDetails, presetNamed, readDetailsFile } from './presets.js'
import { fieldsOf } from './partfields.js'
import { presetNamed as cleanPresetNamed } from './cloud/cleanpresets.js'
import { MAX_PHOTOS, isPhotoName, mayBeTextured } from './photos.js'
import { photosFromFiles } from './photoroutes.js'

const STABLE_MS = 4000

/** A path in dir for name that nothing holds yet: name, else "name (2).ext", "name (3).ext" … */
export function freeName(dir, name) {
  const stem = path.basename(name, path.extname(name))
  const extension = path.extname(name)
  let candidate = path.join(dir, name)
  for (let i = 2; fs.existsSync(candidate); i++) candidate = path.join(dir, `${stem} (${i})${extension}`)
  return candidate
}

/** The folder for scans to clean, not model (CLEANUP.md K39): Clean, whatever its case. */
const CLEAN_FOLDER = 'clean'
/** The folder whose folders are named after measuring plans (plans.js, CAPTURE.md Y49): Plans, whatever its case. */
const PLANS_FOLDER = 'plans'
const isStep = (f) => ext(f) === 'step' || ext(f) === 'stp'

/** The cleanup preset a scan in the Clean folder (or the watched folder, watched.js) gets: Settings' (cleaning.preset), else Standard. */
export function cleanDefault(cleaning) {
  return (cleaning?.preset && cleanPresetNamed(cleaning.presets, cleaning.preset)) || cleanPresetNamed([], 'standard')
}

/**
 * The folders an inbox watches: [{ dir, preset, clean }] — the folder; each subfolder named after a preset (preset its
 * name); Clean, and each folder in it named after a cleanup preset (clean: the cleanup preset, CLEANUP.md K39); each
 * folder in Plans named after a measuring plan (plan: that plan). planNamed(name): the plan, or null.
 */
export function placesIn(folder, presets = [], cleaning = null, planNamed = null) {
  const out = [{ dir: folder, preset: null, clean: null }]
  let subs
  try {
    subs = fs.readdirSync(folder, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.toLowerCase() !== 'processed')
  } catch {
    return out
  }
  for (const d of subs) {
    const dir = path.join(folder, d.name)
    if (d.name.toLowerCase() === CLEAN_FOLDER) {
      out.push({ dir, preset: null, clean: cleanDefault(cleaning) })
      let inner = []
      try {
        inner = fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory() && x.name.toLowerCase() !== 'processed')
      } catch {
        /* gone */
      }
      for (const x of inner) {
        const c = cleanPresetNamed(cleaning?.presets, x.name)
        if (c) out.push({ dir: path.join(dir, x.name), preset: null, clean: c })
      }
      continue
    }
    if (planNamed && d.name.toLowerCase() === PLANS_FOLDER) {
      let inner = []
      try {
        inner = fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory() && x.name.toLowerCase() !== 'processed')
      } catch {
        /* gone */
      }
      for (const x of inner) {
        const plan = planNamed(x.name)
        if (plan) out.push({ dir: path.join(dir, x.name), preset: null, clean: null, plan })
      }
      continue
    }
    const p = presets?.length ? presetNamed(presets, d.name) : null
    if (p) out.push({ dir, preset: p.name, clean: null })
  }
  return out
}

/** The scan files in an inbox folder and its preset subfolders now: each would become a job (a .txt only when it holds points). */
export function scanFilesIn(folder, presets = [], cleaning = null, planNamed = null) {
  const out = []
  for (const { dir, plan } of placesIn(folder, presets, cleaning, planNamed)) {
    let listed
    try {
      listed = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const d of listed) {
      const f = path.join(dir, d.name)
      if (!d.isFile() || d.name.startsWith('.') || !(MESH_EXT.has(ext(d.name)) || CLOUD_EXT.has(ext(d.name)))) continue
      if (plan && isStep(f)) continue
      if ((ext(d.name) === 'txt' || ext(d.name) === 'csv') && (isMarkerText(f) || !isPointText(f))) continue
      out.push(f)
    }
  }
  return out
}

/** An OBJ's textures, which may carry other names: the image files in dir its MTL files name, not among files already. */
export function texturesOf(dir, files) {
  const extra = []
  for (const mtl of files.filter((f) => ext(f) === 'mtl')) {
    let text
    try {
      text = fs.readFileSync(mtl, 'utf8')
    } catch {
      continue
    }
    for (const m of text.matchAll(/map_\w+\s+(.+)/g)) {
      const img = path.join(dir, path.basename(m[1].trim()))
      if (fs.existsSync(img) && !files.includes(img) && !extra.includes(img)) extra.push(img)
    }
  }
  return extra
}

/**
 * The photos of a scan in the folder it lies in: pictures named after it ("part.jpg", "part 2.jpg", "part_before.png"),
 * and those in a folder of its name. others: the other scans' stems there, a longer one of which has its own first.
 */
export function photosBeside(dir, scan, others = []) {
  if (mayBeTextured([path.basename(scan)])) return []
  const stem = path.basename(scan, path.extname(scan)).toLowerCase()
  const of = (name, s) => name.startsWith(s) && !/^[\p{L}\p{N}]/u.test(name.slice(s.length))
  const own = (name) => of(name, stem) && !others.some((o) => o.length > stem.length && of(name, o))
  const list = (d, keep) => {
    try {
      return fs.readdirSync(d, { withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.') && isPhotoName(f.name) && keep(path.basename(f.name, path.extname(f.name)).toLowerCase())).map((f) => path.join(d, f.name)).sort()
    } catch {
      return []
    }
  }
  return [...list(dir, own), ...list(path.join(dir, path.basename(scan, path.extname(scan))), () => true)].slice(0, MAX_PHOTOS)
}

/** What a photo shows by a word in its name, as a person names one: before it broke, a side the scan missed, else as it is. */
export const showsByName = (name) => (/before|whole|original/i.test(name) ? 'before' : /side|under|back|missing/i.test(name) ? 'side' : 'now')

/** How many scans an inbox folder holds now (PLAN COST-3): asked about before it is watched, as each would be a run. */
export const scansWaiting = (folder, presets = [], cleaning = null, planNamed = null) => scanFilesIn(folder, presets, cleaning, planNamed).length

export class Inbox {
  /**
   * presets(): the presets as set now (settings.presets). stateFile: where the scans made into a job but not moved
   * away (held open elsewhere, the share read-only for them) are written down, so a restart does not build them again
   * (AUDIT-2026-11-30 J5); none: kept for this run alone. plans: the measuring plans, { named(name), ready(plan),
   * job(plan, { name, files, steps, details }) } (service.js), or null.
   */
  constructor({ jobs, folder, log = () => {}, intervalMs = 2000, presets = () => [], cleaning = () => null, stateFile = null, plans = null }) {
    this.jobs = jobs
    this.plans = plans
    this.presets = presets
    this.cleaning = cleaning
    this.folder = folder
    this.log = log
    this.intervalMs = intervalMs
    this.seen = new Map() // file -> { size, mtime, since }
    this.taken = new Set() // files copied into a job but not movable (still open elsewhere)
    // Files set aside, by path, as they were (size, mtime): a .txt that is not a point cloud, a group that could not be
    // copied into a job. Looked at again only once the file changes, so a full disk makes one failed job, not one every scan.
    this.passed = new Map()
    this.timer = null
    this.stateFile = stateFile
    // Made into a job at an earlier start but never moved away: set aside until they change.
    for (const t of this.#readState()) this.passed.set(t.file, { size: t.size, mtime: t.mtime })
  }

  /**
   * "Only scans saved from now on" (PLAN COST-3): every file the folder holds now is set aside as it is, and taken
   * only once it changes; a scan saved into the folder after this is taken as usual.
   */
  skipExisting() {
    let n = 0
    for (const { dir } of this.#places()) {
      let listed
      try {
        listed = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const d of listed) {
        if (!d.isFile() || !ACCEPTED_EXT.has(ext(d.name))) continue
        const f = path.join(dir, d.name)
        try {
          const st = fs.statSync(f)
          this.passed.set(f, { size: st.size, mtime: st.mtimeMs })
          n++
        } catch {
          /* gone */
        }
      }
    }
    this.log(`Inbox: ${n} file${n === 1 ? '' : 's'} already in ${this.folder} left where they are; only scans saved from now on are taken`)
    return n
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
    const made = []
    for (const place of this.#places()) made.push(...this.#scanFolder(place, now))
    return made
  }

  /** The folders watched (placesIn): the inbox, each subfolder named after a preset, and Clean with its presets' folders. */
  #places() {
    return placesIn(this.folder, this.presets() ?? [], this.cleaning(), this.plans?.named)
  }

  #scanFolder({ dir, preset, clean, plan = null }, now) {
    let listed
    try {
      listed = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const entries = listed.filter((d) => d.isFile() && ACCEPTED_EXT.has(ext(d.name)) && !d.name.startsWith('.') && !this.taken.has(path.join(dir, d.name)))
    // Details files, by the name of the scan they go with.
    const detailFiles = new Map(listed.filter((d) => d.isFile() && ext(d.name) === 'json').map((d) => [path.basename(d.name, path.extname(d.name)).toLowerCase(), path.join(dir, d.name)]))
    const ready = []
    for (const d of entries) {
      const f = path.join(dir, d.name)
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
      if (now - prev.since < STABLE_MS) continue
      const was = this.passed.get(f)
      if (was && was.size === st.size && was.mtime === st.mtimeMs) continue
      this.passed.delete(f)
      // A .txt or .csv is taken only when it holds points: a README or notes in the inbox is left alone.
      if ((ext(f) === 'txt' || ext(f) === 'csv') && (isMarkerText(f) || !isPointText(f))) {
        this.passed.set(f, { size: st.size, mtime: st.mtimeMs })
        this.log(`Inbox: ${d.name} is not a point cloud (lines of x y z): left where it is.`)
        continue
      }
      ready.push(f)
    }
    // A plan's folder: a CAD part in it is held against the plan's, with each scan, and is never one itself. One still being written: waited for.
    const steps = plan ? entries.filter((d) => isStep(d.name)).map((d) => path.join(dir, d.name)) : []
    if (steps.some((f) => !ready.includes(f))) return []
    // Group by base name; a group needs a scan (mesh or cloud), sidecars alone wait.
    const groups = new Map()
    for (const f of ready) {
      const key = path.basename(f, path.extname(f)).toLowerCase()
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(f)
    }
    const made = []
    for (const [key, files] of groups) {
      const scan = files.find((f) => (MESH_EXT.has(ext(f)) || CLOUD_EXT.has(ext(f))) && !(plan && isStep(f)))
      if (!scan) continue
      const detailsFile = detailFiles.get(key) ?? null
      const details = this.#details(scan, detailsFile, preset)
      if (details.plan === false) {
        this.#setAside(files)
        continue
      }
      const measuredBy = details.plan ?? plan
      // Held at a part that did not pass, or the last one not done yet where it would be: the scan waits here.
      if (measuredBy && !this.plans.ready(measuredBy)) continue
      // To clean, not model: its folder's cleanup preset, or the one its details file names (CLEANUP.md K39).
      const cleanWith = details.clean ?? clean
      // Its photos for the AI model, no files of the scan: nor of one that is cleaned or measured, which no model makes.
      const photos = cleanWith || measuredBy ? [] : photosBeside(dir, scan, [...groups.keys()].filter((k) => groups.get(k).some((f) => MESH_EXT.has(ext(f)) || CLOUD_EXT.has(ext(f)))))
      // One still being written: waited for, as its scan would be.
      if (photos.some((f) => path.dirname(f) === dir && !ready.includes(f) && ACCEPTED_EXT.has(ext(f)))) continue
      const all = [...files.filter((f) => !photos.includes(f)), ...texturesOf(dir, files)]
      // processed/ made before the job (AUDIT-2026-11-30 J5): on a share that cannot have it, a draft job was left at
      // every look, every two seconds. The scan is set aside instead until it changes, as one that cannot be copied.
      const processed = path.join(dir, 'processed')
      try {
        fs.mkdirSync(processed, { recursive: true })
      } catch (err) {
        this.log(`Inbox: ${path.basename(scan)} is left in the inbox: the folder for processed scans, ${processed}, could not be made (${err.message}).`)
        this.#setAside(all)
        continue
      }
      const given = { name: path.basename(scan), source: 'inbox', description: details.description, tolerance: details.tolerance, fields: details.fields }
      let job
      try {
        job = measuredBy ? this.plans.job(measuredBy, { ...given, steps: steps.filter((f) => !all.includes(f)) }) : this.jobs.create({ ...given, ...(cleanWith ? { purpose: 'clean', cleanPreset: cleanWith } : {}) })
      } catch (err) {
        if (!measuredBy) throw err
        this.log(`Inbox: ${path.basename(scan)} could not be measured by the plan “${measuredBy.name}” (${err.message}): left in the inbox until it changes.`)
        this.#setAside(all)
        continue
      }
      if (details.preset) this.jobs.markPreset?.(job, details.preset)
      try {
        for (const f of all) fs.copyFileSync(f, this.jobs.inputPath(job.id, path.basename(f)))
      } catch (err) {
        // Not copied (the disk full, a file locked): no half job, and these files are not tried again until they change.
        this.log(`Inbox: ${path.basename(scan)} could not be copied into a job (${err.message}): left in the inbox until it changes.`)
        try {
          this.jobs.remove(job.id)
        } catch {
          /* the draft's folder stays; nothing runs */
        }
        this.#setAside(all)
        continue
      }
      let photosSaid = ''
      for (const f of photos) {
        const { kept, refused } = photosFromFiles(this.jobs, job.id, [f], { shows: showsByName(path.basename(f, path.extname(f))) })
        if (kept) photosSaid = `, ${this.jobs.get(job.id).photos.length} photo${this.jobs.get(job.id).photos.length === 1 ? '' : 's'} for the AI model`
        for (const r of refused) this.log(`Inbox: ${r.name} does not go with ${path.basename(scan)}: ${r.why}`)
      }
      const stuck = []
      for (const f of [...all, ...photos.filter((x) => path.dirname(x) === dir), ...(detailsFile ? [detailsFile] : [])]) {
        try {
          // A name already in processed/ is kept: this one is numbered beside it.
          fs.renameSync(f, freeName(processed, path.basename(f)))
        } catch {
          this.taken.add(f) // in use: left where it is, but never taken twice
          stuck.push(f)
        }
        this.seen.delete(f)
      }
      // Remembered past a restart too (AUDIT-2026-11-30 J5): it was built, and paid for, again at every start.
      if (stuck.length) this.#remember(stuck)
      this.log(`Inbox: ${path.basename(scan)} → job ${job.id}${measuredBy ? ` (measured by the plan “${measuredBy.name}”)` : cleanWith ? ` (cleaned with ${cleanWith.name})` : ''}${details.preset ? ` (preset ${details.preset})` : ''}${detailsFile ? `, details from ${path.basename(detailsFile)}` : ''}${photosSaid}`)
      // Nobody pressed a button: a paid AI model is asked about first (jobs.js start, STUDIO.md W77).
      this.jobs.start(job.id)
      made.push(job.id)
    }
    return made
  }

  /** Files set aside as they are now: looked at again only once they change. */
  #setAside(files) {
    for (const f of files) {
      try {
        const st = fs.statSync(f)
        this.passed.set(f, { size: st.size, mtime: st.mtimeMs })
      } catch {
        /* gone */
      }
    }
  }

  /** The files made into a job but not moved away, from the state file: [{ file, size, mtime }], those still as they were. */
  #readState() {
    if (!this.stateFile) return []
    let list
    try {
      list = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')).taken
    } catch {
      return []
    }
    if (!Array.isArray(list)) return []
    return list.filter((t) => {
      try {
        const st = fs.statSync(t.file)
        return st.isFile() && st.size === t.size && st.mtimeMs === t.mtime
      } catch {
        return false
      }
    })
  }

  /** Files made into a job that could not be moved away, kept in the state file as they are now. */
  #remember(files) {
    if (!this.stateFile) return
    const list = this.#readState().filter((t) => !files.includes(t.file))
    for (const f of files) {
      try {
        const st = fs.statSync(f)
        list.push({ file: f, size: st.size, mtime: st.mtimeMs })
      } catch {
        /* gone */
      }
    }
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true })
      fs.writeFileSync(this.stateFile, JSON.stringify({ taken: list }, null, 1))
    } catch (err) {
      this.log(`Inbox: what could not be moved away was not written down (${err.message}): after a restart it would be taken again.`)
    }
  }

  /** A scan's details: its details file's over its folder's preset. What cannot be used is said in the log. */
  #details(scan, detailsFile, preset) {
    let given = {}
    if (detailsFile) {
      const read = readDetailsFile(detailsFile)
      if (read.error) this.log(`Inbox: ${path.basename(detailsFile)} was not read as details for ${path.basename(scan)} (${read.error}): the scan goes in without them.`)
      else given = read
    }
    const d = jobDetails(this.presets() ?? [], { preset: preset ?? undefined, ...given })
    d.fields = fieldsOf({ ...given, material: d.material, process: d.process })
    if (d.unknown) this.log(`Inbox: ${path.basename(scan)} names the preset "${d.unknown}", which is not in Settings: its other details are used.`)
    // { "plan": "<measuring plan>" }: measured by it. One that is not there: the scan is not modelled in its place (false).
    if (given.plan && this.plans) {
      d.plan = this.plans.named(given.plan) ?? false
      if (!d.plan) this.log(`Inbox: ${path.basename(scan)} names the measuring plan “${String(given.plan).slice(0, 60)}”, which is not there: left in the inbox until it changes.`)
    }
    // { "clean": "<cleanup preset>" } (or true, for Settings' own): the scan cleaned, not modelled.
    if (given.clean) {
      const c = given.clean === true ? cleanDefault(this.cleaning()) : cleanPresetNamed(this.cleaning()?.presets, given.clean)
      if (c) d.clean = c
      else {
        // Asked to be cleaned, it is cleaned: modelled, a name mistyped would start a paid run (K49 C7).
        d.clean = cleanDefault(this.cleaning())
        this.log(`Inbox: ${path.basename(scan)} names the cleanup preset "${String(given.clean).slice(0, 60)}", which is not in Settings: it is cleaned with ${d.clean?.name ? `"${d.clean.name}"` : 'the default'}.`)
      }
    }
    return d
  }
}
