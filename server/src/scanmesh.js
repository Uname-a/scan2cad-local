// SPDX-License-Identifier: AGPL-3.0-only
// The prepared scan's triangles for the sketch editor (STUDIO.md W67): the
// scan shown shaded under the sketch, in the part's axes. The engine holds that
// scan while the part is open in it, live (live.js) or in Studio (studio.js),
// so it writes it out as it stands there; the triangles are thinned to what a
// page draws, off the service's thread, and kept with the session's files.
//
// A scan that came as points has no triangles of its own to show: the editor
// draws its points (scan-points), which need no engine.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { lookScans, thinMesh } from './look.js'
import { stlCorners } from './verify.js'

/** The most triangles the editor is given. */
export const MAX_SHEET_TRIANGLES = 400_000
const FILE = 'scan-mesh.bin'

/** Whether a part's scan came as a mesh, by its input folder. */
export const scanIsMesh = (jobDir, job = {}) => lookScans(path.join(jobDir, 'input'), job).kind === 'mesh'

/** An STL's triangles, at most about max, into file: float32 x y z, three corners a triangle. How many there are. */
export function writeScanMesh({ stl, file, max = MAX_SHEET_TRIANGLES }) {
  const P = stlCorners(fs.readFileSync(stl))
  const T = new Uint32Array(P.length / 3 - ((P.length / 3) % 3))
  for (let i = 0; i < T.length; i++) T[i] = i
  const { soup } = thinMesh(P, T, { max })
  writeFileAtomic(file, Buffer.from(soup.buffer, soup.byteOffset, soup.byteLength))
  return { triangles: soup.length / 9 }
}

/**
 * The open session's scan as such a file, made once a session: its path. dir: the session's folder; then: the
 * session's queue, (fn({ call })) → its answer; write: writeScanMesh off the thread. The engine is held for the
 * writing out alone. edit: the number of its mesh's last edit there (studio.js), another file each.
 */
export async function sessionScanMesh({ dir, then, write, edit = 0 }) {
  const file = path.join(dir, edit ? `${edit}-${FILE}` : FILE)
  if (fs.existsSync(file)) return file
  const stl = path.join(dir, 'scan-mesh.stl')
  try {
    await then(async ({ call }) => {
      fs.mkdirSync(dir, { recursive: true })
      await call('export_stl', { path: stl })
    })
    await write({ stl, file })
    return file
  } finally {
    fs.rmSync(stl, { force: true })
  }
}
