// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Banana Scan's deviation readings (deviation.export, binary PLY: float x, y,
// z, deviation and uchar measured per reading) read back for the results
// page's colour map.

import fs from 'node:fs'

const LAYOUT = ['float x', 'float y', 'float z', 'float deviation', 'uchar measured']

/**
 * The readings of a deviation PLY: positions (x, y, z per reading) and
 * values, NaN where a reading does not count (no scan within the search
 * distance). Throws on any other layout.
 */
export function readDeviationPly(file) {
  const buf = fs.readFileSync(file)
  const end = buf.indexOf('end_header\n')
  if (end < 0) throw new Error('Not a deviation PLY: no end_header.')
  const header = buf.subarray(0, end).toString('latin1').split(/\r?\n/)
  if (header[0] !== 'ply' || !header.includes('format binary_little_endian 1.0')) throw new Error('Not a binary little-endian PLY.')
  const count = Number(header.find((l) => l.startsWith('element vertex '))?.split(' ')[2])
  const props = header.filter((l) => l.startsWith('property ')).map((l) => l.slice('property '.length))
  if (!Number.isInteger(count) || props.join('|') !== LAYOUT.join('|')) throw new Error('Not a deviation PLY: unexpected properties.')
  const body = end + 'end_header\n'.length
  const stride = 17
  if (buf.length < body + count * stride) throw new Error('The deviation PLY is cut short.')
  const view = new DataView(buf.buffer, buf.byteOffset + body, count * stride)
  const positions = new Float32Array(count * 3)
  const values = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const o = i * stride
    positions[3 * i] = view.getFloat32(o, true)
    positions[3 * i + 1] = view.getFloat32(o + 4, true)
    positions[3 * i + 2] = view.getFloat32(o + 8, true)
    values[i] = view.getUint8(o + 16) ? view.getFloat32(o + 12, true) : NaN
  }
  return { count, positions, values }
}

/**
 * Readings packed for the page: x, y, z, d as float32 per reading, every
 * step-th one when there are more than `max`. Positive d always means the
 * scan stands outside the part: the readings taken on the part (positive
 * where the part stands outside the scan) are turned round.
 */
export function packReadings({ positions, values, count }, { max = Infinity, flip = false } = {}) {
  const step = Math.max(1, Math.ceil(count / max))
  const n = Math.ceil(count / step)
  const out = new Float32Array(n * 4)
  for (let i = 0, j = 0; i < count; i += step, j++) {
    out[4 * j] = positions[3 * i]
    out[4 * j + 1] = positions[3 * i + 1]
    out[4 * j + 2] = positions[3 * i + 2]
    out[4 * j + 3] = flip ? -values[i] : values[i]
  }
  return out
}
