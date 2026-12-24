// SPDX-License-Identifier: AGPL-3.0-only
// A cleanup's mesh as its steps left it, kept, so that a change to the list plays only what is new (STUDIO.md W76): a
// stroke of the Smooth brush on the mesh as it stands, an Undo by the mesh it goes back to, with nothing played and
// nothing asked of the engine. Each mesh made is kept under a name worked out from all that made it: the mesh from the
// points and how it was shaped, then each step in turn. The latest is the file in out/ under a second name (a hard
// link), which takes no room of its own; of those before it a few are kept, while they take little.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { writeFileAtomic } from '../atomic.js'

/** How many are kept, and how many bytes those but the latest may take together. */
const MOST = 4
const MOST_BYTES = 500e6
const LIST = 'mesh-played.json'

const hash = (...parts) => crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16)

/** The names of the mesh as made and after each of the steps: made: all that decides it but the steps; steps: what decides each. */
export function playedKeys(made, steps) {
  const keys = [hash(made)]
  for (const s of steps) keys.push(hash(keys.at(-1), s))
  return keys
}

const stampOf = (file) => {
  const st = fs.statSync(file)
  return { size: st.size, mtimeMs: Math.round(st.mtimeMs) }
}
const whole = (dir, e) => {
  try {
    return JSON.stringify(stampOf(path.join(dir, e.file))) === JSON.stringify(e.stamp)
  } catch {
    return false
  }
}
function listOf(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, LIST), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
/** The marks of what is made up, kept beside a mesh. */
const marksOf = (file) => file.replace(/stl$/, 'bin')

/**
 * The mesh kept that is furthest along the keys, in dir: { at (how many of the steps it has), file, marks (a byte a
 * triangle, madeup.js), record (keepPlayed) }, or null. One whose file is gone or was changed since is none. may(at,
 * record): whether the steps left can go on from it.
 */
export function playedMesh(dir, keys, may = () => true) {
  const list = listOf(dir)
  for (let at = keys.length - 1; at >= 0; at--) {
    const e = list.find((x) => x.key === keys[at] && whole(dir, x))
    if (!e || !may(at, e.record)) continue
    try {
      return { at, file: path.join(dir, e.file), marks: fs.readFileSync(path.join(dir, marksOf(e.file))), record: e.record }
    } catch {
      /* its marks gone: as if it were not there */
    }
  }
  return null
}

/** The mesh in stl kept in dir under key, with its marks and record (what the run says of it), and the oldest let go. */
export function keepPlayed(dir, { key, stl, marks, record }) {
  const file = `mesh-played-${key}.stl`
  const to = path.join(dir, file)
  const kept = listOf(dir).filter((e) => e.key !== key && whole(dir, e))
  if (path.resolve(stl) !== path.resolve(to)) {
    fs.rmSync(to, { force: true })
    try {
      fs.linkSync(stl, to)
    } catch {
      // A disk without links: a copy.
      fs.copyFileSync(stl, to)
    }
  }
  fs.writeFileSync(path.join(dir, marksOf(file)), marks)
  const list = [{ key, file, stamp: stampOf(to), record }]
  let bytes = 0
  for (const e of kept) {
    bytes += e.stamp.size
    if (list.length < MOST && bytes <= MOST_BYTES) list.push(e)
  }
  writeFileAtomic(path.join(dir, LIST), JSON.stringify(list))
  const names = new Set(list.flatMap((e) => [e.file, marksOf(e.file)]))
  for (const f of fs.readdirSync(dir)) if (/^mesh-played-.*\.(stl|bin)$/.test(f) && !names.has(f)) fs.rmSync(path.join(dir, f), { force: true })
}
