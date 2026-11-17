// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A file written whole or not at all: to a temporary name beside it, then
// renamed over it. A crash or a power cut mid-write leaves the old file, never
// half a new one — what settings, a job's record and its checkpoint rely on.

import fs from 'node:fs'
import path from 'node:path'

let seq = 0

/** Windows refuses a rename for a moment while another program (a virus scanner, an indexer) has the file open: try again, briefly. */
function renameRetrying(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1))
    }
  }
}

/** Write data (a string or a Buffer) to file atomically. opts: fs.writeFileSync's (mode, encoding). */
export function writeFileAtomic(file, data, opts) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${++seq}.tmp`)
  try {
    fs.writeFileSync(tmp, data, opts)
    renameRetrying(tmp, file)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  }
}

/** Copy a file atomically: the copy appears whole or not at all. */
export function copyFileAtomic(from, to) {
  const tmp = path.join(path.dirname(to), `.${path.basename(to)}.${process.pid}.${++seq}.tmp`)
  try {
    fs.copyFileSync(from, tmp)
    renameRetrying(tmp, to)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  }
}
