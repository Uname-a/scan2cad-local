// SPDX-License-Identifier: AGPL-3.0-only
// Edits not yet sent, kept beside the part (STUDIO.md W54): the numbers typed
// under Features, the features suppressed, deleted or rolled back, the
// sketches changed and the one open in the sketch editor, as the page writes
// them while they are made, and as it asks for them when the part is next
// shown. The service only keeps them: what they come to is the page's
// (public/unsent.js), and planEdits checks them when they are sent.
//
//   GET /api/jobs/:id/unsent   { finished, kept: [{ slot, at, state }] }, the newest first
//   PUT /api/jobs/:id/unsent   { slot, finished, state, instead } → { ok, at }
//
// They belong to the part as it stood: its features' ids and numbers. So each
// is kept with when that run finished (result.finished, as versions.js tells
// the states of a part apart), and only those of the part as it stands are
// given. Gone back to an earlier version, the later one's stay in the file
// for when it is gone forward to again; a part made anew takes them all away.
//
// Each showing of a part in a window writes a slot of its own, so two windows
// on one part, or edits begun before the ones kept were answered, never write
// over each other: both are kept, and both offered.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'

export const UNSENT_FILE = 'unsent-edits.json'
/** The most slots a part keeps: past it the oldest goes. */
const MAX_SLOTS = 5
/** The most one slot holds, characters: a sketch's steps are the long ones. */
const MAX_CHARS = 1.5e6

const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x)
const stepList = (x) => Array.isArray(x) && x.every(plain)

/** Whether a state is one the page can take up again: each thing in it of its kind. */
export function soundState(s) {
  if (!plain(s)) return false
  if (!plain(s.numbers) || !Object.values(s.numbers).every((v) => typeof v === 'string')) return false
  if (!plain(s.asked)) return false
  if (!Array.isArray(s.sketches) || !s.sketches.every((x) => Array.isArray(x) && x.length === 2 && Number.isInteger(x[0]) && stepList(x[1]))) return false
  if (!Array.isArray(s.drawn) || !s.drawn.every((n) => plain(n) && plain(n.plane) && plain(n.extrude) && stepList(n.ops))) return false
  if (!stepList(s.faces)) return false
  return s.editor === null || (plain(s.editor) && stepList(s.editor.ops) && (Number.isInteger(s.editor.sketch) || (plain(s.editor.about) && plain(s.editor.about.plane) && plain(s.editor.about.extrude))))
}
const soundSlot = (k) => plain(k) && typeof k.slot === 'string' && typeof k.finished === 'string' && !Number.isNaN(Date.parse(k.at)) && soundState(k.state)

/** When the part as it stands was made, or null: nothing finished. */
function standing(dir) {
  try {
    const { finished } = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'))
    return typeof finished === 'string' ? finished : null
  } catch {
    return null
  }
}

/** All that is kept, whatever version it is of. A damaged file, or slot, is left out and said. */
function readKept(dir, log) {
  const file = path.join(dir, UNSENT_FILE)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') log(`The edits kept for a part could not be read (${file}): ${err.message}`)
    return []
  }
  let kept
  try {
    ;({ kept } = JSON.parse(text))
  } catch {
    kept = null
  }
  const good = Array.isArray(kept) ? kept.filter(soundSlot) : []
  if (!Array.isArray(kept) || good.length < kept.length) log(`Edits kept for a part are damaged and left out: ${file}`)
  return good
}

function writeKept(dir, kept) {
  const file = path.join(dir, UNSENT_FILE)
  if (kept.length) writeFileAtomic(file, JSON.stringify({ kept }))
  else fs.rmSync(file, { force: true })
}

/** What is kept for the part as it stands, the newest first. */
export function unsentOf(dir, { log = () => {} } = {}) {
  const finished = standing(dir)
  const kept = finished ? readKept(dir, log).filter((k) => k.finished === finished) : []
  return { finished, kept: kept.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map(({ slot, at, state }) => ({ slot, at, state })) }
}

/**
 * A slot written, or taken away (state null). finished: the part it was made on, refused with code 'changed' where that
 * is not the part as it stands. instead: a slot this one has taken up, or let go: gone in the same writing.
 */
export function keepUnsent(dir, { slot, finished, state = null, instead = null } = {}, { log = () => {}, now = new Date() } = {}) {
  if (typeof slot !== 'string' || !/^[\w-]{1,64}$/.test(slot)) throw new Error('Kept edits need the name of their slot.')
  if (state !== null && !soundState(state)) throw new Error('These edits cannot be kept: something in them is not of its kind.')
  if (state !== null && JSON.stringify(state).length > MAX_CHARS) throw new Error('These edits are too many to be kept.')
  if (finished !== standing(dir) || !finished) throw Object.assign(new Error('The part has changed since these edits were made.'), { code: 'changed' })
  const had = readKept(dir, log)
  const others = had.filter((k) => k.slot !== slot && k.slot !== instead)
  const at = now.toISOString()
  if (state === null && others.length === had.length) return { ok: true, at }
  writeKept(dir, state === null ? others : [...others, { slot, finished, at, state }].slice(-MAX_SLOTS))
  return { ok: true, at }
}

/** The part was made anew (changed, or built again): what was kept for the ones before it goes. A try leaves the part as it was, and its edits. */
export function dropOldUnsent(dir, { log = () => {} } = {}) {
  if (!fs.existsSync(path.join(dir, UNSENT_FILE))) return
  const finished = standing(dir)
  try {
    writeKept(dir, readKept(dir, log).filter((k) => k.finished === finished))
  } catch (err) {
    log(`The edits kept for a part could not be taken away: ${err.message}`)
  }
}
