// SPDX-License-Identifier: AGPL-3.0-only
// The trash looked into and deleted from for good (docs/licensing-plan.md,
// section 11): what the week's wait would take (jobs.js TRASH_DAYS), taken now.
// Only what the person was shown and confirmed goes: the entries named, each a
// folder directly inside the trash. A link in it is taken away itself and never
// followed: what it points to is not the part's to delete.

import fs from 'node:fs'
import path from 'node:path'
import { DELETED_AT, moveFolder, TRASH } from './jobs.js'
import { sizeOf } from './storage.js'

/** An entry of the trash: a deleted part's folder by its id, or a part's working files the clean-up took ("<id>~cleaned-<when>"). */
const ENTRY = /^([\w-]+)(~cleaned-[\w-]+)?$/
/** On its way out: moved out of the entries' names first, so a folder half deleted is never brought back. */
const GOING = '~going'

const gone = (msg) => Object.assign(new Error(msg), { status: 404 })
const busy = (msg) => Object.assign(new Error(msg), { status: 409 })

/** A folder of its own, no link to one. */
function realFolder(p) {
  try {
    const st = fs.lstatSync(p)
    return st.isDirectory() && !st.isSymbolicLink()
  } catch {
    return false
  }
}

function whenDeleted(folder) {
  try {
    const at = Date.parse(fs.readFileSync(path.join(folder, DELETED_AT), 'utf8'))
    if (!Number.isNaN(at)) return at
  } catch {
    /* dated by the folder */
  }
  return fs.statSync(folder).mtimeMs
}

/**
 * What the trash in `dir` (the parts' folder) holds, the latest first: [{ id, part, kind, name, deleted, bytes }].
 * kind: 'part', a deleted part whole; 'files', working files the clean-up took from a part that may still be there.
 * nameOf(id): the name of a part still in the list, for its working files.
 */
export function trashEntries(dir, { nameOf = () => null } = {}) {
  const bin = path.join(dir, TRASH)
  if (!realFolder(bin)) return []
  const out = []
  for (const id of fs.readdirSync(bin)) {
    const m = ENTRY.exec(id)
    const folder = path.join(bin, id)
    if (!m || !realFolder(folder)) continue
    let name = null
    if (m[2]) name = nameOf(m[1])
    try {
      name ??= JSON.parse(fs.readFileSync(path.join(m[2] ? path.join(bin, m[1]) : folder, 'job.json'), 'utf8')).name
    } catch {
      /* its id says it */
    }
    out.push({ id, part: m[1], kind: m[2] ? 'files' : 'part', name: name ?? m[1], deleted: new Date(whenDeleted(folder)).toISOString(), bytes: sizeOf(folder) })
  }
  return out.sort((a, b) => b.deleted.localeCompare(a.deleted))
}

/** One file, or one link itself. A file marked read-only is Windows' to refuse once: unmarked, then taken. */
function removeOne(p) {
  try {
    fs.unlinkSync(p)
  } catch (err) {
    if (err.code === 'ENOENT') return
    if (!['EPERM', 'EACCES'].includes(err.code)) throw err
    if (fs.lstatSync(p).isSymbolicLink()) return fs.rmdirSync(p)
    fs.chmodSync(p, 0o600)
    fs.unlinkSync(p)
  }
}

/** A folder and what is in it. Symbolic links and Windows' junctions are taken away as links, never gone into. */
export function removeTree(p) {
  if (!realFolder(p)) return removeOne(p)
  for (const name of fs.readdirSync(p)) removeTree(path.join(p, name))
  fs.rmdirSync(p)
}

/**
 * The entries named (`ids`, as trashEntries gave them) deleted at once and for good. All are looked up before any goes:
 * one that is no longer there refuses the call, as the list the person confirmed was another. Returns [{ id, name }].
 */
export function deleteForGood(dir, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== 'string' || !ENTRY.test(id))) {
    throw Object.assign(new Error('Say what is to go: { "ids": […] }, entries of the trash.'), { status: 400 })
  }
  const bin = path.join(dir, TRASH)
  const there = new Map(trashEntries(dir).map((e) => [e.id, e]))
  if (ids.some((id) => !there.has(id))) throw gone('The trash has changed since: look at it again.')
  const done = []
  for (const id of new Set(ids)) {
    const going = path.join(bin, `${id}${GOING}`)
    if (fs.existsSync(going)) removeTree(going)
    // Whole or not at all: a file of it open in another program keeps it all, as with a delete (jobs.js remove).
    if (!moveFolder(path.join(bin, id), going)) throw busy(`A file of “${there.get(id).name}” is open in another program: close it there, then delete it again.`)
    removeTree(going)
    done.push({ id, name: there.get(id).name })
  }
  return done
}
