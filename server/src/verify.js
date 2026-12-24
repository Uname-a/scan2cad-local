// SPDX-License-Identifier: AGPL-3.0-only
// An independent check of the exported STL, in plain JavaScript: every edge
// shared by exactly two triangles (watertight and manifold) and the volume it
// encloses — compared with the STEP body's volume by the pipeline. Nothing
// here trusts the engine that wrote the file.

import fs from 'node:fs'

/** The triangles as arrays of nine numbers each — for the bench and the
 *  tests, which read a few at a time. checkStl reads a scan's millions of
 *  them flat (stlCorners). */
export function readStl(buf) {
  const corners = stlCorners(buf)
  const tris = []
  for (let i = 0; i < corners.length; i += 9) tris.push(Array.from(corners.subarray(i, i + 9)))
  return tris
}

const isAsciiStl = (buf) => buf.slice(0, 5).toString('latin1').toLowerCase() === 'solid' && /facet\s+normal/i.test(buf.slice(0, 2048).toString('latin1'))

/**
 * Every triangle's three corners, nine numbers each, in one array: a binary
 * STL's float32s read straight off the buffer (a Float32Array), an ASCII
 * one's numbers as written (a Float64Array, as precise as the text).
 */
export function stlCorners(buf) {
  if (isAsciiStl(buf)) {
    const nums = []
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g
    const text = buf.toString('latin1')
    let m
    while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3])
    return Float64Array.from(nums.slice(0, nums.length - (nums.length % 9)))
  }
  if (buf.length < 84) throw new Error('STL file too short')
  const n = buf.readUInt32LE(80)
  if (84 + n * 50 > buf.length) throw new Error('Binary STL counts more triangles than it holds')
  const out = new Float32Array(n * 9)
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  for (let i = 0, o = 96; i < n; i++, o += 50) {
    const at = i * 9
    for (let k = 0; k < 9; k++) out[at + k] = view.getFloat32(o + k * 4, true)
  }
  return out
}

/**
 * Vertices welded by their coordinates rounded to 1 µm, so float32 jitter does
 * not split one: an open-addressing table over the rounded coordinates, which
 * are held as doubles and so stay exact for any part a scanner can see.
 * Returns each corner's vertex number and how many vertices there are.
 */
function weld(corners) {
  const count = corners.length / 3
  let size = 1
  while (size < count * 2) size <<= 1
  const mask = size - 1
  const slot = new Int32Array(size).fill(-1)
  const keys = new Float64Array(count * 3)
  const ids = new Uint32Array(count)
  let vertices = 0
  for (let c = 0; c < count; c++) {
    const x = Math.round(corners[c * 3] * 1000)
    const y = Math.round(corners[c * 3 + 1] * 1000)
    const z = Math.round(corners[c * 3 + 2] * 1000)
    let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) & mask
    for (;;) {
      const v = slot[h]
      if (v < 0) {
        slot[h] = vertices
        keys[vertices * 3] = x
        keys[vertices * 3 + 1] = y
        keys[vertices * 3 + 2] = z
        ids[c] = vertices++
        break
      }
      if (keys[v * 3] === x && keys[v * 3 + 1] === y && keys[v * 3 + 2] === z) {
        ids[c] = v
        break
      }
      h = (h + 1) & mask
    }
  }
  return { ids, vertices }
}

/** The sides, along the axes, of the box round the corners put through a row-major 4×4. */
function sidesUnder(corners, m) {
  return [0, 4, 8].map((r) => {
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < corners.length; i += 3) {
      const v = m[r] * corners[i] + m[r + 1] * corners[i + 1] + m[r + 2] * corners[i + 2]
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    return hi - lo
  })
}

/** Below 2²⁶ vertices an edge is one exact double: its lower end × 2²⁶ plus its higher. */
const EDGE = 2 ** 26

/** toRun: the 4×4 (row-major) back to the run's axes of a file in the scanner's: its sides there too, as runSize, for the page. */
export function checkStl(file, toRun = null) {
  const corners = stlCorners(fs.readFileSync(file))
  const triangles = corners.length / 9
  const { ids, vertices } = weld(corners)
  if (vertices >= EDGE) throw new Error(`The STL has ${vertices} vertices: more than the check counts edges for.`)

  const edges = new Float64Array(triangles * 3)
  let edgeCount = 0
  let volume = 0
  let degenerate = 0
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let t = 0; t < triangles; t++) {
    const o = t * 9
    for (let k = 0; k < 9; k++) {
      const v = corners[o + k]
      const axis = k % 3
      if (v < min[axis]) min[axis] = v
      if (v > max[axis]) max[axis] = v
    }
    const a = ids[t * 3]
    const b = ids[t * 3 + 1]
    const c = ids[t * 3 + 2]
    if (a === b || b === c || a === c) {
      degenerate++
      continue
    }
    edges[edgeCount++] = a < b ? a * EDGE + b : b * EDGE + a
    edges[edgeCount++] = b < c ? b * EDGE + c : c * EDGE + b
    edges[edgeCount++] = c < a ? c * EDGE + a : a * EDGE + c
    // Signed volume of the tetrahedron with the origin.
    const x0 = corners[o], y0 = corners[o + 1], z0 = corners[o + 2]
    const x1 = corners[o + 3], y1 = corners[o + 4], z1 = corners[o + 5]
    const x2 = corners[o + 6], y2 = corners[o + 7], z2 = corners[o + 8]
    volume += (x0 * (y1 * z2 - z1 * y2) - y0 * (x1 * z2 - z1 * x2) + z0 * (x1 * y2 - y1 * x2)) / 6
  }

  // Each edge's triangles: the runs of equal keys once sorted.
  const sorted = edges.subarray(0, edgeCount).sort()
  let boundary = 0
  let nonManifold = 0
  for (let i = 0; i < edgeCount; ) {
    let j = i + 1
    while (j < edgeCount && sorted[j] === sorted[i]) j++
    const n = j - i
    if (n === 1) boundary++
    else if (n > 2) nonManifold++
    i = j
  }
  return {
    triangles,
    vertices,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    degenerate,
    manifold: triangles > 0 && boundary === 0 && nonManifold === 0,
    volume: Math.abs(volume),
    bounds: triangles ? { min, max } : null,
    ...(toRun && triangles ? { runSize: sidesUnder(corners, toRun) } : {}),
  }
}
