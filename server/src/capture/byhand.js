// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scan's frames left out or put back by hand (CAPTURE.md Y119): Revo Scan's
// "Key Frames Edit", on top of what the frames check proposes (Y71, mend.js).
// The frames along the scanner's path are picked in the window, in 3D or by a
// stretch of numbers, and left out or put back. Shared by every scanner add-on
// whose brand reads its program's frames (addons.js Brand openFrames), whose
// frame ids stay the same from one opening to the next.
//
// Each project's choice is two lists of frame ids, kept as stretches:
//  - out: left out by hand, whatever the check says;
//  - kept: put back by hand where the check proposes leaving them out, so they
//    are fused as the program placed them.
// A frame left out by hand and put back again is simply taken off `out`.
//
// The choice is kept in a file of the app's (the bridge's handFile), so it
// stands after a restart, and can be changed at any time. Fusion takes it with
// the check's steps (handMending): the frames the steps leave out, less those
// kept, and those left out by hand; the steps' new places, but for frames left
// out.

import fs from 'node:fs'
import path from 'node:path'

/** The most frames one stretch may span: more than any scan has, few enough to list. */
export const MAX_SPAN = 200000
/** The most stretches a list may hold. */
export const MAX_STRETCHES = 5000

const fail = (message) => Object.assign(new Error(message), { status: 400 })

/** Frame ids as stretches [[first, last], ...], in order, each id once. */
export function toStretches(ids) {
  const s = [...new Set(ids)].filter(Number.isInteger).sort((a, b) => a - b)
  const out = []
  for (const id of s) {
    const last = out.at(-1)
    if (last && id === last[1] + 1) last[1] = id
    else out.push([id, id])
  }
  return out
}

/** The ids stretches name, as a Set. */
export function idsOf(stretches) {
  const out = new Set()
  for (const [a, b] of stretches ?? []) for (let id = a; id <= b; id++) out.add(id)
  return out
}

/** How many frames stretches name. */
export const countOf = (stretches) => (stretches ?? []).reduce((n, [a, b]) => n + b - a + 1, 0)

/**
 * Stretches as asked for ([[first, last]] or single ids, either way round), checked: whole numbers, none spanning more
 * than MAX_SPAN, no more than MAX_STRETCHES. Throws { status: 400 } when they are not.
 */
export function checkStretches(list, what = 'frames') {
  if (list == null) return []
  if (!Array.isArray(list) || list.length > MAX_STRETCHES) throw fail(`The ${what}: a list of frame numbers, or of stretches [first, last].`)
  return list.map((x) => {
    const [a, b] = Array.isArray(x) ? x : [x, x]
    if (!Number.isInteger(a) || !Number.isInteger(b ?? a)) throw fail(`The ${what}: whole frame numbers.`)
    const lo = Math.min(a, b ?? a)
    const hi = Math.max(a, b ?? a)
    if (hi - lo >= MAX_SPAN) throw fail(`A stretch of more than ${MAX_SPAN.toLocaleString('en')} frames.`)
    return [lo, hi]
  })
}

/**
 * A choice changed: { out, kept } (stretches) with leave (stretches left out), back (put back) and clear (everything
 * put back as the check has it) applied, in that order: clear, leave, back. checkOut: the ids the check proposes leaving
 * out (a Set), where the project was checked: a frame among them put back is kept. known: the project's frame ids (a
 * Set), where known: frames not among them are passed over. Returns the new { out, kept }.
 */
export function changeHand(hand, { leave = [], back = [], clear = false } = {}, { checkOut = new Set(), known = null } = {}) {
  const out = clear ? new Set() : idsOf(hand?.out)
  const kept = clear ? new Set() : idsOf(hand?.kept)
  const ok = (id) => !known || known.has(id)
  for (const id of idsOf(leave)) {
    if (!ok(id)) continue
    out.add(id)
    kept.delete(id)
  }
  for (const id of idsOf(back)) {
    if (!ok(id)) continue
    out.delete(id)
    if (checkOut.has(id)) kept.add(id)
  }
  return { out: toStretches([...out]), kept: toStretches([...kept]) }
}

/**
 * The check's steps switched on (mend.js mendingOf: { skip, poses }, or null for none) and a project's hand choice
 * together, as fusion takes them: { skip, poses, left (frames left out), placed (frames placed again), byHand (frames
 * left out by hand) }, or null where nothing changes.
 */
export function handMending(mending, hand) {
  const out = idsOf(hand?.out)
  const kept = idsOf(hand?.kept)
  const skip = new Set()
  for (const id of mending?.skip ?? []) if (!kept.has(id)) skip.add(id)
  for (const id of out) skip.add(id)
  const poses = new Map()
  for (const [id, pose] of mending?.poses ?? []) if (!skip.has(id)) poses.set(id, pose)
  if (!skip.size && !poses.size) return null
  return { skip, poses, left: skip.size, placed: poses.size, byHand: out.size }
}

/**
 * The choices kept in a file: { get(key) → { out, kept, at } | null, set(key, { out, kept }) → the same, all() }. key:
 * `${brand}/${project}`. file null: kept in memory only (tests). A file that cannot be read is said once and started
 * afresh; it is written whole each time, through a file beside it.
 */
export function handStore(file, { log = () => {} } = {}) {
  let all = {}
  if (file) {
    try {
      const got = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (got && typeof got.projects === 'object') all = got.projects
    } catch (err) {
      if (err.code !== 'ENOENT') log(`The frames left out by hand could not be read from ${file} (${err.message}): started afresh`)
    }
  }
  const save = () => {
    if (!file) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, projects: all }, null, 1))
    fs.renameSync(tmp, file)
  }
  const clean = (x) => (x && Array.isArray(x.out) && Array.isArray(x.kept) ? { out: x.out, kept: x.kept, at: x.at ?? null } : null)
  return {
    get: (key) => clean(all[key]),
    set(key, { out, kept }) {
      if (!out.length && !kept.length) delete all[key]
      else all[key] = { out, kept, at: new Date().toISOString() }
      save()
      return clean(all[key]) ?? { out: [], kept: [], at: null }
    },
    all: () => ({ ...all }),
  }
}
