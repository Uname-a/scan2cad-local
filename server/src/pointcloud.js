// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Point clouds into meshes, with nothing to install. Revo Scan can export a
// scan as points only (a PLY with no faces, or ASC/XYZ text); Banana Scan opens
// meshes. Here: read the points (and their normals, when the file has them),
// thin a very dense cloud, estimate normals where there are none (a plane
// fitted to each point's neighbours), and write each point as a small triangle
// lying in that plane. Banana Scan then opens the triangles and wraps one
// closed skin round them (mesh.wrap rolls a ball round anything that has
// triangles, and only their distance counts), which the pipeline measures and
// models like any scan.

import fs from 'node:fs'
import path from 'node:path'

// ---------------------------------------------------------------- reading

const PLY_TYPES = {
  char: ['getInt8', 1], int8: ['getInt8', 1], uchar: ['getUint8', 1], uint8: ['getUint8', 1],
  short: ['getInt16', 2], int16: ['getInt16', 2], ushort: ['getUint16', 2], uint16: ['getUint16', 2],
  int: ['getInt32', 4], int32: ['getInt32', 4], uint: ['getUint32', 4], uint32: ['getUint32', 4],
  float: ['getFloat32', 4], float32: ['getFloat32', 4], double: ['getFloat64', 8], float64: ['getFloat64', 8],
}
const NORMAL_NAMES = [['nx', 'ny', 'nz'], ['normal_x', 'normal_y', 'normal_z']]

function plyHeaderOf(buf) {
  const head = buf.subarray(0, Math.min(buf.length, 65536)).toString('latin1')
  if (!head.startsWith('ply')) throw new Error('Not a PLY file')
  const m = head.match(/end_header\r?\n/)
  if (!m) throw new Error('PLY header has no end_header')
  const lines = head.slice(0, m.index).split(/\r?\n/)
  let format = null
  const elements = []
  for (const line of lines) {
    const p = line.trim().split(/\s+/)
    if (p[0] === 'format') format = p[1]
    else if (p[0] === 'element') elements.push({ name: p[1], count: Number(p[2]), props: [] })
    else if (p[0] === 'property') {
      const el = elements[elements.length - 1]
      if (!el) throw new Error('PLY property before any element')
      if (p[1] === 'list') el.props.push({ list: true, countType: p[2], type: p[3], name: p[4] })
      else el.props.push({ type: p[1], name: p[2] })
    }
  }
  return { format, elements, dataStart: m.index + m[0].length }
}

function readPly(buf) {
  const { format, elements, dataStart } = plyHeaderOf(buf)
  const vi = elements.findIndex((e) => e.name === 'vertex')
  if (vi < 0) throw new Error('PLY has no vertex element')
  const v = elements[vi]
  const idx = (n) => v.props.findIndex((p) => p.name === n)
  const ix = ['x', 'y', 'z'].map(idx)
  if (ix.some((i) => i < 0)) throw new Error('PLY vertices have no x, y, z')
  const nset = NORMAL_NAMES.map((names) => names.map(idx)).find((s) => s.every((i) => i >= 0)) ?? null
  const n = v.count
  const positions = new Float32Array(n * 3)
  const normals = nset ? new Float32Array(n * 3) : null

  if (format === 'ascii') {
    const text = buf.subarray(dataStart).toString('latin1')
    let pos = 0
    const nextLine = () => {
      const end = text.indexOf('\n', pos)
      const line = text.slice(pos, end < 0 ? text.length : end)
      pos = end < 0 ? text.length : end + 1
      return line
    }
    // Elements before the vertices (rare) are skipped line by line.
    for (let e = 0; e < vi; e++) for (let k = 0; k < elements[e].count; k++) nextLine()
    for (let i = 0; i < n; i++) {
      const f = nextLine().trim().split(/\s+/)
      for (let a = 0; a < 3; a++) positions[i * 3 + a] = Number(f[ix[a]])
      if (normals) for (let a = 0; a < 3; a++) normals[i * 3 + a] = Number(f[nset[a]])
    }
  } else if (format === 'binary_little_endian' || format === 'binary_big_endian') {
    const little = format === 'binary_little_endian'
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    let off = dataStart
    const skipElement = (el) => {
      for (let k = 0; k < el.count; k++) {
        for (const p of el.props) {
          if (p.list) {
            const [cg, cs] = PLY_TYPES[p.countType]
            const c = dv[cg](off, little)
            off += cs + c * PLY_TYPES[p.type][1]
          } else off += PLY_TYPES[p.type][1]
        }
      }
    }
    for (let e = 0; e < vi; e++) skipElement(elements[e])
    if (v.props.some((p) => p.list)) throw new Error('PLY vertices carry lists; not a point cloud this reads')
    const offs = []
    let stride = 0
    for (const p of v.props) {
      if (!PLY_TYPES[p.type]) throw new Error(`Unsupported PLY type ${p.type}`)
      offs.push(stride)
      stride += PLY_TYPES[p.type][1]
    }
    if (off + stride * n > buf.length) throw new Error('PLY file is shorter than its header says')
    const getter = (i) => PLY_TYPES[v.props[i].type][0]
    const g = ix.map(getter)
    const gn = nset?.map(getter)
    for (let i = 0; i < n; i++, off += stride) {
      for (let a = 0; a < 3; a++) positions[i * 3 + a] = dv[g[a]](off + offs[ix[a]], little)
      if (normals) for (let a = 0; a < 3; a++) normals[i * 3 + a] = dv[gn[a]](off + offs[nset[a]], little)
    }
  } else throw new Error(`Unsupported PLY format ${format}`)
  return { positions, normals: usableNormals(normals, n), count: n, format: `ply ${format}` }
}

/** ASC, XYZ, PTS, TXT: a point a line, x y z first; then either normals (unit vectors) or anything else. */
function readText(buf) {
  const text = buf.toString('latin1')
  const rows = []
  for (const line of text.split(/\r?\n/)) {
    const f = line.trim().split(/[\s,;]+/)
    if (f.length < 3) continue // PTS's count line, blank lines
    const nums = f.slice(0, 6).map(Number)
    if (nums.slice(0, 3).some((x) => !Number.isFinite(x))) continue // a header line
    rows.push(nums)
  }
  const n = rows.length
  const positions = new Float32Array(n * 3)
  // Columns 4–6 are normals only when they are unit vectors (not colours).
  const sample = rows.slice(0, 200)
  const hasNormals = n > 0 && sample.every((r) => r.length >= 6 && r.slice(3, 6).every(Number.isFinite) && Math.abs(Math.hypot(r[3], r[4], r[5]) - 1) < 0.05)
  const normals = hasNormals ? new Float32Array(n * 3) : null
  rows.forEach((r, i) => {
    positions.set(r.slice(0, 3), i * 3)
    if (normals) normals.set(r.slice(3, 6), i * 3)
  })
  return { positions, normals, count: n, format: 'text' }
}

/**
 * PTX, a long-range laser scanner's export (Leica Cyclone, FARO SCENE, Trimble
 * RealWorks): one scan or several, each its columns, its rows, the scanner's
 * position, its three axes and a 4 × 4 transform (a point [x y z 1] times it,
 * the translation on the last row), then columns × rows points of x y z
 * intensity [r g b] in the scanner's frame. A point the beam got nothing back
 * for is 0 0 0. The points come out through their scan's transform, in metres
 * as written: chooseUnits (units.js) opens a PTX in metres. Read a line at a
 * time off the bytes, so a file past the longest string still reads.
 */
export function readPtx(buf) {
  let positions = new Float32Array(1 << 16)
  let n = 0
  const push = (x, y, z) => {
    if (n * 3 + 3 > positions.length) {
      const bigger = new Float32Array(Math.ceil(positions.length * 1.5) + 3)
      bigger.set(positions)
      positions = bigger
    }
    positions[n * 3] = x
    positions[n * 3 + 1] = y
    positions[n * 3 + 2] = z
    n++
  }
  let header = []
  let scan = null
  let scans = 0
  let lineNo = 0
  const fail = (why) => {
    throw new Error(`Not a PTX file this reads: ${why} (line ${lineNo})`)
  }
  for (let at = 0; at < buf.length; ) {
    let end = buf.indexOf(10, at)
    if (end < 0) end = buf.length
    const line = buf.toString('latin1', at, end).trim()
    at = end + 1
    lineNo++
    if (scan === null) {
      if (line === '' && header.length === 0) continue
      const nums = line.split(/\s+/).map(Number)
      if (header.length < 2 && !(nums.length === 1 && Number.isInteger(nums[0]) && nums[0] > 0)) fail('a scan does not start with its columns and rows')
      header.push(nums)
      if (header.length === 10) {
        const shape = [1, 1, 3, 3, 3, 3, 4, 4, 4, 4]
        if (header.some((h, i) => h.length < shape[i] || h.slice(0, shape[i]).some((v) => !Number.isFinite(v)))) fail('a scan’s header is not its position, axes and transform')
        scan = { points: header[0][0] * header[1][0], read: 0, m: header.slice(6, 10).flatMap((r) => r.slice(0, 4)) }
        header = []
      }
      continue
    }
    const f = line.split(/\s+/)
    const x = Number(f[0])
    const y = Number(f[1])
    const z = Number(f[2])
    if (f.length < 3 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) fail('a point is not x y z')
    if (x !== 0 || y !== 0 || z !== 0) {
      const m = scan.m
      push(x * m[0] + y * m[4] + z * m[8] + m[12], x * m[1] + y * m[5] + z * m[9] + m[13], x * m[2] + y * m[6] + z * m[10] + m[14])
    }
    if (++scan.read === scan.points) {
      scan = null
      scans++
    }
  }
  if (scan !== null) throw new Error(`PTX file ends partway through scan ${scans + 1}: ${scan.read} of its ${scan.points} points are there`)
  if (header.length > 0) throw new Error(`PTX file ends partway through the header of scan ${scans + 1}`)
  return { positions: positions.slice(0, n * 3), normals: null, count: n, format: `ptx, ${scans} scan${scans === 1 ? '' : 's'}` }
}

/** Normals all zero (or missing) are no normals. */
function usableNormals(normals, n) {
  if (!normals) return null
  let ok = 0
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 1000))) {
    if (Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) > 0.5) ok++
  }
  return ok > 0 ? normals : null
}

export function readPointCloud(file) {
  const buf = fs.readFileSync(file)
  const cloud = buf.subarray(0, 3).toString('latin1') === 'ply' ? readPly(buf) : path.extname(file).toLowerCase() === '.ptx' ? readPtx(buf) : readText(buf)
  if (cloud.count < 100) throw new Error(`${path.basename(file)} has only ${cloud.count} points: not a scan`)
  return cloud
}

// ---------------------------------------------------------------- geometry

function bounds(positions, n) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i * 3 + a]
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  }
  return { min, max, size: max.map((m, a) => m - min[a]) }
}

/** Typical spacing between neighbouring points on the surface. */
function spacingOf(b, n) {
  const [x, y, z] = b.size.map((s) => Math.max(s, 1e-6))
  const area = 2 * (x * y + y * z + z * x) // the box's skin: a rough upper bound on the surface
  return Math.sqrt(area / n)
}

/** Average the points (and normals) in each cell of a grid fine enough to keep ≤ maxPoints. */
export function thin(cloud, maxPoints) {
  const { positions, normals, count: n } = cloud
  if (n <= maxPoints) return cloud
  const b = bounds(positions, n)
  let cell = spacingOf(b, maxPoints)
  for (;;) {
    const K = 2 ** 20
    const cells = new Map()
    for (let i = 0; i < n; i++) {
      const key = Math.floor((positions[i * 3] - b.min[0]) / cell) + Math.floor((positions[i * 3 + 1] - b.min[1]) / cell) * K + Math.floor((positions[i * 3 + 2] - b.min[2]) / cell) * K * K
      let c = cells.get(key)
      if (!c) cells.set(key, (c = [0, 0, 0, 0, 0, 0, 0]))
      c[0] += positions[i * 3]
      c[1] += positions[i * 3 + 1]
      c[2] += positions[i * 3 + 2]
      if (normals) {
        c[3] += normals[i * 3]
        c[4] += normals[i * 3 + 1]
        c[5] += normals[i * 3 + 2]
      }
      c[6]++
    }
    if (cells.size > maxPoints) {
      cell *= 1.25
      continue
    }
    const m = cells.size
    const p = new Float32Array(m * 3)
    const q = normals ? new Float32Array(m * 3) : null
    let j = 0
    for (const c of cells.values()) {
      p[j * 3] = c[0] / c[6]
      p[j * 3 + 1] = c[1] / c[6]
      p[j * 3 + 2] = c[2] / c[6]
      if (q) {
        const l = Math.hypot(c[3], c[4], c[5]) || 1
        q[j * 3] = c[3] / l
        q[j * 3 + 1] = c[4] / l
        q[j * 3 + 2] = c[5] / l
      }
      j++
    }
    return { ...cloud, positions: p, normals: q, count: m, thinnedFrom: n }
  }
}

/** The k nearest neighbours of every point, through a uniform grid. Returns Int32Array(n*k), -1 where fewer. */
export function nearest(positions, n, k) {
  const b = bounds(positions, n)
  const cell = spacingOf(b, n) * 2
  const dims = b.size.map((s) => Math.max(1, Math.floor(s / cell) + 1))
  const key = (x, y, z) => x + y * dims[0] + z * dims[0] * dims[1]
  const cellOf = new Int32Array(n * 3)
  const counts = new Map()
  for (let i = 0; i < n; i++) {
    const cx = Math.min(dims[0] - 1, Math.floor((positions[i * 3] - b.min[0]) / cell))
    const cy = Math.min(dims[1] - 1, Math.floor((positions[i * 3 + 1] - b.min[1]) / cell))
    const cz = Math.min(dims[2] - 1, Math.floor((positions[i * 3 + 2] - b.min[2]) / cell))
    cellOf[i * 3] = cx
    cellOf[i * 3 + 1] = cy
    cellOf[i * 3 + 2] = cz
    const kk = key(cx, cy, cz)
    counts.set(kk, (counts.get(kk) ?? 0) + 1)
  }
  // Points sorted by cell: each cell a [start, end) range.
  const start = new Map()
  let s = 0
  for (const [kk, c] of counts) {
    start.set(kk, s)
    s += c
  }
  const fill = new Map(start)
  const order = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const kk = key(cellOf[i * 3], cellOf[i * 3 + 1], cellOf[i * 3 + 2])
    const at = fill.get(kk)
    order[at] = i
    fill.set(kk, at + 1)
  }
  const out = new Int32Array(n * k).fill(-1)
  const bestD = new Float64Array(k)
  const bestI = new Int32Array(k)
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3]
    const py = positions[i * 3 + 1]
    const pz = positions[i * 3 + 2]
    let found = 0
    // 3×3×3 cells first; widen to 5×5×5 where that holds too few.
    for (let r = 1; r <= 2 && found < k; r++) {
      found = 0
      bestD.fill(Infinity)
      for (let dz = -r; dz <= r; dz++) {
        const z = cellOf[i * 3 + 2] + dz
        if (z < 0 || z >= dims[2]) continue
        for (let dy = -r; dy <= r; dy++) {
          const y = cellOf[i * 3 + 1] + dy
          if (y < 0 || y >= dims[1]) continue
          for (let dx = -r; dx <= r; dx++) {
            const x = cellOf[i * 3] + dx
            if (x < 0 || x >= dims[0]) continue
            const kk = key(x, y, z)
            const st = start.get(kk)
            if (st === undefined) continue
            const en = st + counts.get(kk)
            for (let t = st; t < en; t++) {
              const j = order[t]
              if (j === i) continue
              const d = (positions[j * 3] - px) ** 2 + (positions[j * 3 + 1] - py) ** 2 + (positions[j * 3 + 2] - pz) ** 2
              if (d >= bestD[k - 1]) continue
              // Insert into the sorted top-k.
              let p = k - 1
              while (p > 0 && bestD[p - 1] > d) {
                bestD[p] = bestD[p - 1]
                bestI[p] = bestI[p - 1]
                p--
              }
              bestD[p] = d
              bestI[p] = j
              if (found < k) found++
            }
          }
        }
      }
    }
    for (let a = 0; a < found; a++) out[i * k + a] = bestI[a]
  }
  return out
}

/** The eigenvector of the smallest eigenvalue of a symmetric 3×3 (Jacobi). */
function smallestEigenvector(c) {
  const a = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]]
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 12; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-14) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const cs = 1 / Math.sqrt(t * t + 1)
      const sn = t * cs
      for (let r = 0; r < 3; r++) {
        const arp = a[r][p]
        const arq = a[r][q]
        a[r][p] = cs * arp - sn * arq
        a[r][q] = sn * arp + cs * arq
      }
      for (let r = 0; r < 3; r++) {
        const apr = a[p][r]
        const aqr = a[q][r]
        a[p][r] = cs * apr - sn * aqr
        a[q][r] = sn * apr + cs * aqr
      }
      for (let r = 0; r < 3; r++) {
        const vrp = v[r][p]
        const vrq = v[r][q]
        v[r][p] = cs * vrp - sn * vrq
        v[r][q] = sn * vrp + cs * vrq
      }
    }
  }
  const m = [0, 1, 2].reduce((best, i) => (a[i][i] < a[best][best] ? i : best), 0)
  return [v[0][m], v[1][m], v[2][m]]
}

/**
 * Normals for a cloud without: the direction of least spread among each
 * point's k nearest neighbours — the normal of the plane fitted there. The
 * sign is left as it falls: the triangles made from them lie in that plane
 * either way, and the wrap reads only their distance.
 */
export function estimateNormals(positions, n, { k = 16 } = {}) {
  const nb = nearest(positions, n, k)
  const normals = new Float32Array(n * 3)
  const cov = new Float64Array(6)
  for (let i = 0; i < n; i++) {
    let cnt = 1
    let mx = positions[i * 3]
    let my = positions[i * 3 + 1]
    let mz = positions[i * 3 + 2]
    for (let a = 0; a < k; a++) {
      const j = nb[i * k + a]
      if (j < 0) break
      mx += positions[j * 3]
      my += positions[j * 3 + 1]
      mz += positions[j * 3 + 2]
      cnt++
    }
    mx /= cnt
    my /= cnt
    mz /= cnt
    cov.fill(0)
    for (let a = -1; a < k; a++) {
      const j = a < 0 ? i : nb[i * k + a]
      if (j < 0) break
      const dx = positions[j * 3] - mx
      const dy = positions[j * 3 + 1] - my
      const dz = positions[j * 3 + 2] - mz
      cov[0] += dx * dx
      cov[1] += dx * dy
      cov[2] += dx * dz
      cov[3] += dy * dy
      cov[4] += dy * dz
      cov[5] += dz * dz
    }
    const e = cnt >= 3 ? smallestEigenvector(cov) : [0, 0, 1]
    const l = Math.hypot(e[0], e[1], e[2]) || 1
    normals[i * 3] = e[0] / l
    normals[i * 3 + 1] = e[1] / l
    normals[i * 3 + 2] = e[2] / l
  }
  return normals
}

/** The median distance from a point to its nearest neighbour (a sample of points). */
export function medianSpacing(positions, n) {
  const nb = nearest(positions, n, 1)
  const d = []
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 20000))) {
    const j = nb[i]
    if (j >= 0) d.push(Math.hypot(positions[j * 3] - positions[i * 3], positions[j * 3 + 1] - positions[i * 3 + 1], positions[j * 3 + 2] - positions[i * 3 + 2]))
  }
  d.sort((a, b) => a - b)
  return d.length ? d[Math.floor(d.length / 2)] : 0
}

/** Per point: the distance to its k-th nearest neighbour, at least the median spacing. */
export function localRadii(positions, n, k) {
  const nb = nearest(positions, n, k)
  const med = medianSpacing(positions, n)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let far = 0
    for (let a = k - 1; a >= 0; a--) {
      const j = nb[i * k + a]
      if (j < 0) continue
      far = Math.hypot(positions[j * 3] - positions[i * 3], positions[j * 3 + 1] - positions[i * 3 + 1], positions[j * 3 + 2] - positions[i * 3 + 2])
      break
    }
    out[i] = Math.max(med * 1.2, far)
  }
  return out
}

/** Each point as an equilateral triangle in its tangent plane, circumradius r (a number, or one per point), as a binary STL. */
export function writeSplatStl(file, positions, normals, n, r) {
  const radiusOf = typeof r === 'number' ? () => r : (i) => r[i]
  const buf = Buffer.alloc(84 + n * 50)
  buf.write('Scan2CAD Local: point cloud as tangent triangles', 0, 'latin1')
  buf.writeUInt32LE(n, 80)
  for (let i = 0; i < n; i++) {
    const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2]
    const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2]
    // u, v: an orthonormal pair in the tangent plane.
    const ax = Math.abs(nx) < 0.9 ? 1 : 0
    const ay = ax ? 0 : 1
    let ux = ny * 0 - nz * ay, uy = nz * ax - nx * 0, uz = nx * ay - ny * ax
    const lu = Math.hypot(ux, uy, uz) || 1
    ux /= lu; uy /= lu; uz /= lu
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux
    const o = 84 + i * 50
    buf.writeFloatLE(nx, o); buf.writeFloatLE(ny, o + 4); buf.writeFloatLE(nz, o + 8)
    for (let t = 0; t < 3; t++) {
      const ri = radiusOf(i)
      const c = Math.cos((2 * Math.PI * t) / 3) * ri, sn = Math.sin((2 * Math.PI * t) / 3) * ri
      buf.writeFloatLE(px + c * ux + sn * vx, o + 12 + t * 12)
      buf.writeFloatLE(py + c * uy + sn * vy, o + 16 + t * 12)
      buf.writeFloatLE(pz + c * uz + sn * vz, o + 20 + t * 12)
    }
  }
  fs.writeFileSync(file, buf)
}

/**
 * A point-cloud file as an STL of tangent triangles, for Banana Scan to wrap.
 * Returns what the pipeline reports: points read and kept, where the normals
 * came from, the spacing, the triangles' size, the cloud's bounds.
 */
export function cloudToSplats(input, outFile, { maxPoints = 1_500_000, log = () => {} } = {}) {
  let cloud = readPointCloud(input)
  log(`Point cloud: ${cloud.count.toLocaleString('en')} points (${cloud.format})${cloud.normals ? ', with normals' : ', no normals'}`)
  cloud = thin(cloud, maxPoints)
  if (cloud.thinnedFrom) log(`Thinned to ${cloud.count.toLocaleString('en')} points`)
  let normalsFrom = 'file'
  if (!cloud.normals) {
    log('Estimating normals')
    cloud = { ...cloud, normals: estimateNormals(cloud.positions, cloud.count) }
    normalsFrom = 'estimated'
  }
  const spacing = medianSpacing(cloud.positions, cloud.count)
  // Each triangle as wide as the distance to its sixth-nearest neighbour, so it
  // reaches its neighbours' triangles wherever the points lie: a cloud taken
  // from a simplified mesh is dense at curves and millimetres apart on flats,
  // and one size for all leaves the flats full of holes the wrap falls through.
  const radii = localRadii(cloud.positions, cloud.count, 6)
  writeSplatStl(outFile, cloud.positions, cloud.normals, cloud.count, radii)
  // The points themselves too: closecloud.js closes them here when the engine's wrap cannot.
  return { file: outFile, points: cloud.count, read: cloud.thinnedFrom ?? cloud.count, normals: normalsFrom, spacing, bounds: bounds(cloud.positions, cloud.count), data: { positions: cloud.positions, normals: cloud.normals, count: cloud.count } }
}
