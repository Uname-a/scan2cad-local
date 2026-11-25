// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The part's mesh written closed. The engine meshes a solid face by face, and
// where two edges run nearer each other than its chord — a seam between two
// slabs a hundredth of a millimetre apart — a face comes out bare or drawn over
// itself, and the STL is open though the solid is not. At another chord it may
// close: the others are tried, and the first that does is kept.

/** How finely the mesh is written, in the order tried. */
export const RESOLUTIONS = ['normal', 'fine', 'finest', 'draft']

/**
 * The STL written (write(resolution), to file) and checked (check(file), verify.js checkStl): as finely as it closes at,
 * the first of RESOLUTIONS, or 'normal' where it closes at none. Resolves to the resolution of the file left there.
 */
export async function exportClosed({ file, write, check, log = () => {} }) {
  const open = []
  for (const resolution of RESOLUTIONS) {
    try {
      await write(resolution)
    } catch (err) {
      // The usual one must be written; another refused is not the export failing.
      if (resolution === RESOLUTIONS[0]) throw err
      continue
    }
    const v = await check(file)
    if (v?.manifold) {
      if (open.length) log(`The STL written at the ${resolution} resolution: at ${open.join(' and ')} its mesh was open`)
      return resolution
    }
    open.push(resolution)
  }
  await write(RESOLUTIONS[0])
  log(`The STL is open at every resolution tried (${open.join(', ')})`)
  return RESOLUTIONS[0]
}
