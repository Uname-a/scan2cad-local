// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The sample part for "Try it with a sample part": the bench's synthetic
// machined plate (bench/parts.js), made as a MetroY would scan it, so a new
// client sees a whole run before they scan anything. Made when asked (about
// two seconds), not shipped as a 7 MB file; no one's part, no one's scan.

export const SAMPLE = {
  file: 'sample-plate.stl',
  name: 'Sample part: machined plate.stl',
  description: 'Sample part: a machined aluminium plate, 80 × 50 × 6 mm, four Ø6.6 through holes and a Ø20 bore; marker dots on top; the underside was not scanned.',
}

/** Write the sample plate's scan, an STL, to file. */
export async function writeSample(file) {
  const { PARTS, makeScan } = await import('../bench/parts.js')
  const { writeStl } = await import('../bench/make.mjs')
  writeStl(file, makeScan(PARTS.plate))
}
