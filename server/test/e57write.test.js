// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A cleaned cloud written as E57 (CLEANUP.md K22): read back the same by the
// app's own reader — positions to a micrometre, colour, intensity — over
// several packets and many pages, each page's CRC-32C right.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { crc32c, writeE57 } from '../src/cloud/e57write.js'
import { writeCloudAs } from '../src/cloud/files.js'
import { readPointCloud } from '../src/pointcloud.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-e57w-'))

function cloudOf(n, seed = 1) {
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const positions = new Float32Array(3 * n)
  const colors = new Uint8Array(3 * n)
  const intensity = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    positions[3 * i] = rnd() * 120 - 20
    positions[3 * i + 1] = rnd() * 80
    positions[3 * i + 2] = rnd() * 15 + 2
    for (let c = 0; c < 3; c++) colors[3 * i + c] = Math.floor(rnd() * 256)
    intensity[i] = rnd() * 1000
  }
  return { count: n, positions, colors, intensity, normals: null }
}

test('written and read back: positions to a micrometre, colour and intensity, the order kept', () => {
  const c = cloudOf(20000)
  const file = path.join(tmp, 'c.e57')
  const r = writeE57(file, c, { name: 'plate' })
  assert.equal(r.points, c.count)
  const back = readPointCloud(file)
  assert.equal(back.count, c.count)
  let worst = 0
  for (let i = 0; i < c.count * 3; i++) worst = Math.max(worst, Math.abs(back.positions[i] * 1000 - c.positions[i]))
  assert.ok(worst < 0.002, `${worst} mm`)
  assert.deepEqual([...back.colors.subarray(0, 30)], [...c.colors.subarray(0, 30)])
  assert.ok(Math.abs(back.intensity[123] - c.intensity[123]) < 1e-3)
  // Every page's last four bytes: the CRC-32C of its 1020, big-endian.
  const buf = fs.readFileSync(file)
  assert.equal(buf.length % 1024, 0)
  assert.equal(Number(buf.readBigUInt64LE(16)), buf.length, 'the header gives the file’s length')
  for (let p = 0; p < buf.length / 1024; p++) assert.equal(buf.readUInt32BE(p * 1024 + 1020), crc32c(buf.subarray(p * 1024, p * 1024 + 1020)), `page ${p}`)
  // Each coordinate's field in the prototype holds a value within its own bounds: one left out reads as 0, which
  // libE57Format (pye57, CloudCompare) refused, the cloud's z all above 0 (checked with pye57, 2 December).
  const pages = Buffer.concat(Array.from({ length: buf.length / 1024 }, (_, p) => buf.subarray(p * 1024, p * 1024 + 1020))).toString('latin1')
  for (const a of 'XYZ') {
    const m = pages.match(new RegExp(`<cartesian${a} type="ScaledInteger" minimum="(-?\\d+)" maximum="(-?\\d+)"[^>]*>(-?\\d+)</cartesian${a}>`))
    assert.ok(m, `cartesian${a} with a value`)
    assert.ok(+m[1] <= +m[3] && +m[3] <= +m[2], m[0])
  }
})

test('as one of the cleanup’s cloud formats; no colour, no intensity; an empty cloud', () => {
  const c = { ...cloudOf(3000, 4), colors: null, intensity: null }
  const file = path.join(tmp, 'plain.e57')
  writeCloudAs(file, c, 'e57')
  const back = readPointCloud(file)
  assert.equal(back.count, 3000)
  assert.equal(back.colors, null)
  assert.ok(Math.abs(back.positions[3] * 1000 - c.positions[3]) < 0.002)
  assert.equal(fs.readdirSync(tmp).filter((f) => f.endsWith('.tmp')).length, 0, 'nothing left beside it')
  writeE57(path.join(tmp, 'none.e57'), { count: 0, positions: new Float32Array(0) })
  assert.equal(fs.readFileSync(path.join(tmp, 'none.e57')).toString('latin1', 0, 8), 'ASTM-E57')
})
