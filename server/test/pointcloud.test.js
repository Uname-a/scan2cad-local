// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readPointCloud, nearest, estimateNormals, thin, cloudToSplats, writeSplatStl, orientNormals } from '../src/pointcloud.js'
import { readStl } from '../src/verify.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-pc-'))

/** A wavy-free grid on z = 0.1 x + 0.2 y: its normal is known. */
function planePoints(n = 40) {
  const pts = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) pts.push([i * 0.5, j * 0.5, 0.1 * i * 0.5 + 0.2 * j * 0.5])
  return pts
}

function writeBinaryPly(file, pts, normals) {
  const header = `ply\nformat binary_little_endian 1.0\ncomment test\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\n${normals ? 'property float nx\nproperty float ny\nproperty float nz\n' : ''}property uchar red\nend_header\n`
  const stride = (normals ? 24 : 12) + 1
  const body = Buffer.alloc(pts.length * stride)
  pts.forEach((p, i) => {
    p.forEach((v, a) => body.writeFloatLE(v, i * stride + a * 4))
    if (normals) normals[i].forEach((v, a) => body.writeFloatLE(v, i * stride + 12 + a * 4))
    body.writeUInt8(200, i * stride + stride - 1)
  })
  fs.writeFileSync(file, Buffer.concat([Buffer.from(header, 'latin1'), body]))
}

test('binary PLY: positions, normals and other properties skipped', () => {
  const pts = planePoints(12)
  const f = path.join(tmp, 'b.ply')
  writeBinaryPly(f, pts, pts.map(() => [0, 0, 1]))
  const c = readPointCloud(f)
  assert.equal(c.count, 144)
  assert.deepEqual([...c.positions.subarray(3, 6)].map((v) => +v.toFixed(3)), pts[1].map((v) => +v.toFixed(3)))
  assert.equal(c.normals[2], 1)
})

test('a PLY whose header promises more than the file holds is refused before room is made for it (PLAN SEC-6)', () => {
  const props = 'property float x\nproperty float y\nproperty float z\n'
  const f = path.join(tmp, 'huge.ply')
  const was = process.memoryUsage().arrayBuffers
  for (const [head, body, say] of [
    [`format binary_little_endian 1.0\nelement vertex 1000000000\n${props}`, Buffer.alloc(24), /shorter than its header says/],
    [`format binary_little_endian 1.0\nelement camera 2\nproperty float a\nelement vertex 1000000000\n${props}`, Buffer.alloc(24), /shorter than its header says/],
    [`format ascii 1.0\nelement vertex 1000000000\n${props}`, Buffer.from('1 2 3\n4 5 6\n'), /shorter than its header says/],
    [`format ascii 1.0\nelement vertex -4\n${props}`, Buffer.from('1 2 3\n'), /count that is not one/],
    [`format ascii 1.0\nelement vertex many\n${props}`, Buffer.from('1 2 3\n'), /count that is not one/],
    // A list's count below 0 would walk backwards for ever.
    [`format binary_little_endian 1.0\nelement face 9000000000000\nproperty list char int v\nelement vertex 1\n${props}`, Buffer.alloc(64, 0xff), /shorter than its header says/],
  ]) {
    fs.writeFileSync(f, Buffer.concat([Buffer.from(`ply\n${head}end_header\n`), body]))
    assert.throws(() => readPointCloud(f), say, head)
  }
  assert.ok(process.memoryUsage().arrayBuffers - was < 100e6)
  // One exactly as long as it says is read, in text with no end to its last line; so is one with an empty element before its points.
  const pts = planePoints(12)
  const text = pts.map((_, i) => `${i % 10} 2 3`).join('\n')
  fs.writeFileSync(f, `ply\nformat ascii 1.0\nelement vertex 144\n${props}end_header\n${text}`)
  assert.equal(readPointCloud(f).count, 144)
  const body = Buffer.alloc(144 * 12)
  pts.forEach((p, i) => p.forEach((v, k) => body.writeFloatLE(v, i * 12 + k * 4)))
  fs.writeFileSync(f, Buffer.concat([Buffer.from(`ply\nformat binary_little_endian 1.0\nelement empty 9000000000000\nelement vertex 144\n${props}end_header\n`), body]))
  assert.equal(readPointCloud(f).positions[3 * 143], 5.5)
})

test('ASCII PLY and text clouds; colour columns are not taken for normals', () => {
  const pts = planePoints(12)
  const ply = path.join(tmp, 'a.ply')
  fs.writeFileSync(ply, `ply\nformat ascii 1.0\nelement vertex ${pts.length}\nproperty float x\nproperty float y\nproperty float z\nend_header\n${pts.map((p) => p.join(' ')).join('\n')}\n`)
  assert.equal(readPointCloud(ply).normals, null)
  const asc = path.join(tmp, 'c.asc')
  fs.writeFileSync(asc, `# x y z r g b\n${pts.map((p) => `${p.join(' ')} 200 120 40`).join('\n')}\n`)
  const c = readPointCloud(asc)
  assert.equal(c.count, 144)
  assert.equal(c.normals, null, 'colours are not unit vectors')
  const xyz = path.join(tmp, 'n.xyz')
  fs.writeFileSync(xyz, pts.map((p) => `${p.join(' ')} 0 0 1`).join('\n'))
  assert.ok(readPointCloud(xyz).normals)
})

test('estimated normals on a plane are the plane’s normal (either sign)', () => {
  const pts = planePoints(30)
  const pos = Float32Array.from(pts.flat())
  const nrm = estimateNormals(pos, pts.length)
  const want = [-0.1, -0.2, 1].map((v) => v / Math.hypot(0.1, 0.2, 1))
  let worst = 1
  for (let i = 0; i < pts.length; i++) worst = Math.min(worst, Math.abs(nrm[i * 3] * want[0] + nrm[i * 3 + 1] * want[1] + nrm[i * 3 + 2] * want[2]))
  assert.ok(worst > 0.999, `worst |cos| ${worst}`)
})

test('thinning keeps at most the asked number of points', () => {
  const pts = planePoints(60)
  const c = thin({ positions: Float32Array.from(pts.flat()), normals: null, count: pts.length }, 900)
  assert.ok(c.count <= 900 && c.count > 300, `${c.count}`)
  assert.equal(c.thinnedFrom, 3600)
})

test('a cloud becomes one tangent triangle per point', () => {
  const pts = planePoints(20)
  const f = path.join(tmp, 'p.ply')
  writeBinaryPly(f, pts, null)
  const out = path.join(tmp, 'p.stl')
  const r = cloudToSplats(f, out)
  assert.equal(r.normals, 'estimated')
  const tris = readStl(fs.readFileSync(out))
  assert.equal(tris.length, 400)
  // Each triangle lies in the plane: its corners' heights match the plane at them.
  for (const t of tris.slice(0, 50)) for (let k = 0; k < 9; k += 3) assert.ok(Math.abs(t[k + 2] - (0.1 * t[k] + 0.2 * t[k + 1])) < 1e-3)
  // And reaches its neighbours: the grid is 0.5 apart, the circumradius at least that.
  const t = tris[0]
  assert.ok(Math.hypot(t[0] - t[3], t[1] - t[4], t[2] - t[5]) / Math.sqrt(3) >= 0.49)
})

test('per-point triangle sizes', () => {
  const out = path.join(tmp, 'r.stl')
  writeSplatStl(out, Float32Array.from([0, 0, 0, 10, 0, 0]), Float32Array.from([0, 0, 1, 0, 0, 1]), 2, Float32Array.from([1, 3]))
  const [a, b] = readStl(fs.readFileSync(out))
  assert.ok(Math.abs(Math.hypot(a[0], a[1]) - 1) < 1e-5)
  assert.ok(Math.abs(Math.hypot(b[0] - 10, b[1]) - 3) < 1e-5)
})

/** A PTX of one scan or several: each a grid of points on the wall x = d
 *  (metres) seen from the scanner, in its own frame, with its transform. */
function ptxScan({ columns, rows, d, matrix = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], hole = () => false }) {
  const lines = [String(columns), String(rows), matrix[3].slice(0, 3).join(' '), '1 0 0', '0 1 0', '0 0 1', ...matrix.map((r) => r.join(' '))]
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) lines.push(hole(c, r) ? '0 0 0 0.5' : `${d} ${(c * 0.01).toFixed(4)} ${(r * 0.01).toFixed(4)} 0.5 120 130 140`)
  }
  return lines
}

test('PTX: every scan through its transform, no-return points left out, its header no points', async () => {
  const { classifyInputs } = await import('../src/meshprep.js')
  const { chooseUnits } = await import('../src/units.js')
  const f = path.join(tmp, 'site.ptx')
  // The second scan moved 3 m up z.
  const lift = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 3, 1]]
  const lines = [...ptxScan({ columns: 12, rows: 10, d: 5, hole: (c, r) => c === 0 && r < 4 }), ...ptxScan({ columns: 10, rows: 10, d: 5, matrix: lift })]
  fs.writeFileSync(f, lines.join('\r\n') + '\r\n')
  const c = readPointCloud(f)
  assert.equal(c.count, 12 * 10 - 4 + 100)
  assert.equal(c.format, 'ptx, 2 scans')
  assert.equal(c.normals, null)
  let lifted = 0
  for (let i = 0; i < c.count; i++) {
    // Not one header number taken for a point: every point is on the wall.
    assert.ok(Math.abs(c.positions[i * 3] - 5) < 1e-5, `point ${i} at x ${c.positions[i * 3]}`)
    if (c.positions[i * 3 + 2] >= 3) lifted++
  }
  assert.equal(lifted, 100)
  // A PTX is a cloud, and in metres whatever the job says.
  assert.deepEqual(classifyInputs([f]).cloud, f)
  assert.deepEqual(chooseUnits(f, 'mm'), { units: 'm', from: 'a PTX file is in metres' })
  // Made splats like any cloud, in the file's metres.
  const r = cloudToSplats(f, path.join(tmp, 'site-points.stl'))
  assert.equal(r.points, c.count)
  assert.ok(r.bounds.max[2] > 3 && r.bounds.max[2] < 3.2)
})

test('PTX: a file cut off, or not a PTX, is said so', () => {
  const cut = path.join(tmp, 'cut.ptx')
  const lines = ptxScan({ columns: 12, rows: 10, d: 2 })
  fs.writeFileSync(cut, lines.slice(0, -5).join('\n'))
  assert.throws(() => readPointCloud(cut), /ends partway through scan 1: 115 of its 120 points/)
  const not = path.join(tmp, 'not.ptx')
  fs.writeFileSync(not, '1 2 3\n4 5 6\n')
  assert.throws(() => readPointCloud(not), /Not a PTX file this reads: a scan does not start with its columns and rows \(line 1\)/)
})

// ---- Estimated normals turned to face out (orientNormals)

/** The share of points whose normal faces as want(i) says (a vector it should run with). */
function facingShare(positions, normals, n, want) {
  let ok = 0
  for (let i = 0; i < n; i++) {
    const w = want(i)
    if (normals[3 * i] * w[0] + normals[3 * i + 1] * w[1] + normals[3 * i + 2] * w[2] > 0) ok++
  }
  return ok / n
}

test('estimated normals turned to face out: a sphere all over', () => {
  const pts = []
  let s = 3
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let i = 0; i < 6000; i++) {
    const z = 2 * rnd() - 1
    const t = 2 * Math.PI * rnd()
    const r = Math.sqrt(1 - z * z)
    pts.push(20 * r * Math.cos(t), 20 * r * Math.sin(t), 20 * z + 5)
  }
  const P = Float32Array.from(pts)
  const n = pts.length / 3
  const N = orientNormals(P, estimateNormals(P, n), n)
  assert.ok(facingShare(P, N, n, (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2] - 5]) > 0.995)
})

test('estimated normals turned to face out: a thick tube, its bore facing in toward the axis', () => {
  // Outer Ø40, bore Ø20, 30 long, its ends annuli: the material between the walls.
  const pts = []
  const add = (x, y, z) => pts.push(x, y, z)
  for (let a = 0; a < 240; a++) {
    const t = (a / 240) * 2 * Math.PI
    for (let h = 0; h <= 30; h += 0.5) {
      add(20 * Math.cos(t), 20 * Math.sin(t), h)
      if (a % 2 === 0) add(10 * Math.cos(t), 10 * Math.sin(t), h)
    }
    for (let r = 10.5; r < 20; r += 0.5) {
      add(r * Math.cos(t), r * Math.sin(t), 0)
      add(r * Math.cos(t), r * Math.sin(t), 30)
    }
  }
  const P = Float32Array.from(pts)
  const n = pts.length / 3
  const N = orientNormals(P, estimateNormals(P, n), n)
  // Out of the material: on the outer wall away from the axis, in the bore toward it, on the ends along ±Z.
  const want = (i) => {
    const x = P[3 * i]
    const y = P[3 * i + 1]
    const z = P[3 * i + 2]
    const r = Math.hypot(x, y)
    if (z < 0.01) return [0, 0, -1]
    if (z > 29.99) return [0, 0, 1]
    return r > 15 ? [x, y, 0] : [-x, -y, 0]
  }
  assert.ok(facingShare(P, N, n, want) > 0.99)
})

test('counts and sizes from a header are held to the file before room is made for them (AUDIT-2026-11-30 S11)', () => {
  const was = process.memoryUsage().arrayBuffers
  const f = path.join(tmp, 'tiny.pcd')
  const head = (data, extra = '') => `VERSION .7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH 40000000\nHEIGHT 1\nPOINTS 40000000\n${extra}DATA ${data}\n`
  const packed = Buffer.alloc(12)
  packed.writeUInt32LE(4, 0)
  packed.writeUInt32LE(12 * 40000000, 4)
  for (const [bytes, say] of [
    // 103 bytes that asked for 480 MB.
    [Buffer.from(head('binary')), /ends after 0 of its 40000000 points/],
    [Buffer.from(`${head('ascii')}1 2 3\n`), /ends after 1 of its 40000000 points/],
    [Buffer.concat([Buffer.from(head('binary_compressed')), packed]), /do not decompress/],
    [Buffer.from(head('binary').replace('SIZE 4 4 4', 'SIZE 0 0 0')), /not a count/],
  ]) {
    fs.writeFileSync(f, bytes)
    assert.throws(() => readPointCloud(f), say)
  }
  // A PLY list before the vertices whose count asks for 4 GB of a 16-byte body.
  const ply = path.join(tmp, 'list.ply')
  const body = Buffer.alloc(16)
  body.writeUInt32LE(0xfffffff0, 0)
  fs.writeFileSync(ply, Buffer.concat([Buffer.from('ply\nformat binary_little_endian 1.0\nelement face 1\nproperty list uint uchar v\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n'), body]))
  assert.throws(() => readPointCloud(ply), /shorter than its header says/)
  assert.ok(process.memoryUsage().arrayBuffers - was < 100e6)
})

test('a point that is not a number is left out whatever the reader; one stray far off does not size the neighbour grid (AUDIT-2026-11-30 S11)', async () => {
  const { nearest, bulkBounds } = await import('../src/pointcloud.js')
  const pts = planePoints(12)
  pts[5] = [NaN, 0, 0]
  pts[6] = [Infinity, 1, 1]
  const f = path.join(tmp, 'nan.ply')
  writeBinaryPly(f, pts)
  const c = readPointCloud(f)
  assert.equal(c.count, 142)
  assert.ok([...c.positions].every(Number.isFinite))
  // 20,000 points on a 100 mm plate, and one a kilometre away.
  const n = 20001
  const P = new Float32Array(n * 3)
  for (let i = 0; i < n - 1; i++) {
    P[3 * i] = (i % 200) * 0.5
    P[3 * i + 1] = Math.floor(i / 200) * 0.5
    P[3 * i + 2] = 0.01 * (i % 7)
  }
  P.set([1e6, 0, 0], 3 * (n - 1))
  const b = bulkBounds(P, n)
  assert.ok(b.max[0] < 200, `the grid sized by the plate, not the stray: ${b.max[0]}`)
  const k = 8
  const nb = nearest(P, n, k)
  // Every plate point's neighbours are its own, a millimetre or two away; the stray is put in the grid's edge cell.
  for (let i = 0; i < n - 1; i += 97) {
    for (let a = 0; a < k; a++) {
      const j = nb[i * k + a]
      assert.ok(j >= 0 && j !== n - 1)
      assert.ok(Math.hypot(P[3 * j] - P[3 * i], P[3 * j + 1] - P[3 * i + 1]) < 2.1)
    }
  }
  assert.equal(nb.length, n * k)
  // With no stray the whole box is kept.
  const plate = P.subarray(0, 3 * (n - 1))
  assert.deepEqual(bulkBounds(plate, n - 1).max.map((v) => +v.toFixed(3)), [99.5, 49.5, 0.06])
})

test('the nearest neighbours: those a search of every point finds, for every point or every so many', () => {
  // Points on two sheets, a stray far off among them; the neighbours checked where the search is sure to look that far.
  let r = 9
  const R = () => (r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296
  const n = 1500
  const P = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) P.set([30 * R(), 20 * R(), i % 2 ? 0.02 * R() : 4 + R()], 3 * i)
  P.set([400, 0, 0], 3 * 700)
  const k = 5
  const got = nearest(P, n, k)
  const far = (i, j) => (P[3 * i] - P[3 * j]) ** 2 + (P[3 * i + 1] - P[3 * j + 1]) ** 2 + (P[3 * i + 2] - P[3 * j + 2]) ** 2
  let sure = 0
  for (let i = 0; i < n; i++) {
    const want = Array.from({ length: n }, (_, j) => j).filter((j) => j !== i).sort((a, b) => far(i, a) - far(i, b)).slice(0, k)
    if (far(i, want[k - 1]) > 3) continue
    sure++
    assert.deepEqual([...got.subarray(k * i, k * i + k)].map((j) => far(i, j)), want.map((j) => far(i, j)), `point ${i}`)
  }
  assert.ok(sure > 1000, `${sure} checked`)
  const some = nearest(P, n, k, 7)
  for (let i = 0; i < n; i++) assert.deepEqual([...some.subarray(k * i, k * i + k)], i % 7 ? Array(k).fill(-1) : [...got.subarray(k * i, k * i + k)])
})
