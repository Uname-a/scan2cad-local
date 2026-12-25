// SPDX-License-Identifier: AGPL-3.0-only
// The part's mesh written closed. The engine meshes a solid face by face, and
// where two edges run nearer each other than its chord — a seam between two
// slabs a hundredth of a millimetre apart — a face comes out bare or drawn over
// itself, and the STL is open though the solid is not. At another chord it may
// close: the others are tried, and the first that does is kept.
//
// A face that meshes to slivers can hold the CAD kernel far past its limit at a
// finer chord, and a request it does not answer in time is let go while the
// kernel works on: every request after it waits behind it and fails in turn. So
// the usual file is kept aside, the finer chords are not tried on a mesh already
// huge, and the first request not answered ends the trying: the usual file is
// put back from the copy, with no request to the kernel.

import fs from 'node:fs'

/** How finely the mesh is written, in the order tried. */
export const RESOLUTIONS = ['normal', 'fine', 'finest', 'draft']

/** The resolutions finer than the usual one: some four and some twenty times its triangles. */
const FINER = new Set(['fine', 'finest'])

/** Past this many triangles at one resolution those finer than it are not tried (a part's usual mesh is well under it). */
export const FINER_TRIANGLES = 300_000

/** Whether an export failed because the kernel did not answer it in time (reClient.ts, workerRpc.ts), not because it was refused. */
export const notAnswered = (err) => err?.code === 'timeout' || /did not answer/.test(err?.message ?? '')

/**
 * The STL written (write(resolution), to file) and checked (check(file), verify.js checkStl): as finely as it closes at,
 * the first of RESOLUTIONS, or 'normal' where it closes at none. Resolves to the resolution of the file left there, and
 * `stalled`, the resolution the kernel did not answer at (null where it answered all): the kernel may be busy with it yet.
 */
export async function exportClosed({ file, write, check, log = () => {} }) {
  const usual = RESOLUTIONS[0]
  const kept = `${file}.${usual}`
  const open = []
  let left = null
  let stalled = null
  let tooMany = false
  try {
    for (const resolution of RESOLUTIONS) {
      if (tooMany && FINER.has(resolution)) continue
      try {
        await write(resolution)
      } catch (err) {
        // The usual one must be written; another refused is not the export failing, and one not answered ends the trying.
        if (resolution === usual) throw err
        if (notAnswered(err)) {
          stalled = resolution
          break
        }
        continue
      }
      left = resolution
      const v = await check(file)
      if (v?.manifold) {
        if (open.length) log(`The STL written at the ${resolution} resolution: at ${open.join(' and ')} its mesh was open`)
        return { resolution, stalled: null }
      }
      open.push(resolution)
      if (resolution === usual) fs.copyFileSync(file, kept)
      // The next finer one has several times as many: a body of patches held the kernel for the whole of its limit there.
      if (!tooMany && resolution !== RESOLUTIONS.at(-1) && v?.triangles > FINER_TRIANGLES) {
        tooMany = true
        if (resolution !== 'finest') log(`The STL's mesh is open at ${v.triangles} triangles: the finer resolutions are not tried`)
      }
    }
    if (left !== usual) fs.copyFileSync(kept, file)
  } finally {
    fs.rmSync(kept, { force: true })
  }
  if (stalled) log(`The CAD kernel did not answer the STL at the ${stalled} resolution: the STL is the ${usual} one, open`)
  else log(`The STL is open at every resolution tried (${open.join(', ')})`)
  return { resolution: usual, stalled }
}
