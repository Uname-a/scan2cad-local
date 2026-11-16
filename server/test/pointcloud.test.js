// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readPointCloud, estimateNormals, thin, cloudToSplats, writeSplatStl } from '../src/pointcloud.js'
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
