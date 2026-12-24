// SPDX-License-Identifier: AGPL-3.0-only
// A copy of a part at another scale, to print (CLEANUP.md K90, SCANRULER-0.15.md
// SR9): its file says so by its name and, an STL, in its header, so a scan
// taken in can be told for one though it was given another name. It is not the
// part's true size, and nothing is to be measured against it unnoticed.

import fs from 'node:fs'

const MARK = 'Scan2CAD Local: a copy at '
/** The scale as its name and its header write it, in per cent: 50, 33.33. */
const pct = (factor) => String(+(100 * factor).toFixed(2))

/** What such a copy's file is called: <base>_scaled_50pct. */
export const scaledName = (base, factor) => `${base}_scaled_${pct(factor)}pct`

/** The scale said in a binary STL's header, its triangles left as they are; an STL in text is left alone. */
export function markScaled(file, factor) {
  const fd = fs.openSync(file, 'r+')
  try {
    const head = Buffer.alloc(84)
    if (fs.readSync(fd, head, 0, 84, 0) < 84 || fs.fstatSync(fd).size !== 84 + 50 * head.readUInt32LE(80)) return false
    const said = Buffer.alloc(80)
    said.write(`${MARK}${pct(factor)} % of the part's size`, 'latin1')
    fs.writeSync(fd, said, 0, 80, 0)
    return true
  } finally {
    fs.closeSync(fd)
  }
}

const factorOf = (words) => (Number(words) > 0 && Number(words) !== 100 ? Number(words) / 100 : null)

/** The scale of a file that says it is a copy at another: by its header or its name; null for any other. */
export function scaleOf(file) {
  const named = factorOf(/_scaled_(\d+(?:\.\d+)?)pct/i.exec(file)?.[1])
  if (!/\.stl$/i.test(file)) return named
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const head = Buffer.alloc(80)
      fs.readSync(fd, head, 0, 80, 0)
      const said = head.toString('latin1')
      return (said.startsWith(MARK) && factorOf(/^([\d.]+) %/.exec(said.slice(MARK.length))?.[1])) || named
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return named
  }
}
