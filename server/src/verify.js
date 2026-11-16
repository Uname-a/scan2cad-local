// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// An independent check of the exported STL, in plain JavaScript: every edge
// shared by exactly two triangles (watertight and manifold) and the volume it
// encloses — compared with the STEP body's volume by the pipeline. Nothing
// here trusts the engine that wrote the file.

import fs from 'node:fs'

export function readStl(buf) {
  const isAscii = buf.slice(0, 5).toString('latin1').toLowerCase() === 'solid' && /facet\s+normal/i.test(buf.slice(0, 2048).toString('latin1'))
  const tris = []
  if (isAscii) {
    const nums = []
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g
    const text = buf.toString('latin1')
    let m
    while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3])
    for (let i = 0; i + 8 < nums.length; i += 9) tris.push(nums.slice(i, i + 9))
  } else {
    if (buf.length < 84) throw new Error('STL file too short')
    const n = buf.readUInt32LE(80)
    if (84 + n * 50 > buf.length) throw new Error('Binary STL counts more triangles than it holds')
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12
      const t = new Array(9)
      for (let k = 0; k < 9; k++) t[k] = buf.readFloatLE(o + k * 4)
      tris.push(t)
    }
  }
  return tris
}

export function checkStl(file) {
  const tris = readStl(fs.readFileSync(file))
  // Weld by coordinates rounded to 1 µm, so float32 jitter does not split a vertex.
  const ids = new Map()
  const vid = (x, y, z) => {
    const k = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`
    let id = ids.get(k)
    if (id === undefined) {
      id = ids.size
      ids.set(k, id)
    }
    return id
  }
  const edges = new Map()
  let volume = 0
  let degenerate = 0
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const t of tris) {
    const a = vid(t[0], t[1], t[2])
    const b = vid(t[3], t[4], t[5])
    const c = vid(t[6], t[7], t[8])
    for (let k = 0; k < 9; k++) {
      const axis = k % 3
      if (t[k] < min[axis]) min[axis] = t[k]
      if (t[k] > max[axis]) max[axis] = t[k]
    }
    if (a === b || b === c || a === c) {
      degenerate++
      continue
    }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const k = p < q ? `${p}_${q}` : `${q}_${p}`
      edges.set(k, (edges.get(k) ?? 0) + 1)
    }
    // Signed volume of the tetrahedron with the origin.
    volume += (t[0] * (t[4] * t[8] - t[5] * t[7]) - t[1] * (t[3] * t[8] - t[5] * t[6]) + t[2] * (t[3] * t[7] - t[4] * t[6])) / 6
  }
  let boundary = 0
  let nonManifold = 0
  for (const n of edges.values()) {
    if (n === 1) boundary++
    else if (n > 2) nonManifold++
  }
  return {
    triangles: tris.length,
    vertices: ids.size,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    degenerate,
    manifold: tris.length > 0 && boundary === 0 && nonManifold === 0,
    volume: Math.abs(volume),
    bounds: tris.length ? { min, max } : null,
  }
}
