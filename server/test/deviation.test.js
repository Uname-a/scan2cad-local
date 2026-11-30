// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { packReadings, readDeviationPly } from '../src/deviation.js'
import { SCALE, colourOf, defaultRange, readingGrid, refine, shares, surfaceArea } from '../public/deviation.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-dev-'))

/** A deviation PLY as Banana Scan's deviation.export writes it. */
function writeDeviationPly(file, rows, searchDistance = 2.5) {
  const header =
    'ply\nformat binary_little_endian 1.0\ncomment Banana Scan deviation: test, mm\n' +
    `element vertex ${rows.length}\nproperty float x\nproperty float y\nproperty float z\nproperty float deviation\nproperty uchar measured\nend_header\n`
  const head = Buffer.from(header, 'latin1')
  const body = Buffer.alloc(rows.length * 17)
  rows.forEach(([x, y, z, d], i) => {
    body.writeFloatLE(x, i * 17)
    body.writeFloatLE(y, i * 17 + 4)
    body.writeFloatLE(z, i * 17 + 8)
    body.writeFloatLE(d, i * 17 + 12)
    body.writeUInt8(Number.isFinite(d) && Math.abs(d) <= searchDistance ? 1 : 0, i * 17 + 16)
  })
  fs.writeFileSync(file, Buffer.concat([head, body]))
}

test('a deviation PLY reads back, a reading that does not count as NaN', () => {
  const f = path.join(tmp, 'd.ply')
  writeDeviationPly(f, [
    [0, 0, 0, 0.1],
    [1, 2, 3, -0.3],
    [4, 5, 6, NaN],
    [7, 8, 9, 3.5], // past the search distance
  ])
  const r = readDeviationPly(f)
  assert.equal(r.count, 4)
  assert.deepEqual([...r.positions.subarray(3, 6)], [1, 2, 3])
  assert.ok(Math.abs(r.values[1] + 0.3) < 1e-6)
  assert.ok(Number.isNaN(r.values[2]))
  assert.ok(Number.isNaN(r.values[3]))
})

test('readings taken on the part are turned round, and many are thinned', () => {
  const r = { count: 10, positions: new Float32Array(30).map((_, i) => i), values: new Float32Array(10).fill(0.5) }
  const all = packReadings(r, { flip: true })
  assert.equal(all.length, 40)
  assert.equal(all[3], -0.5)
  assert.deepEqual([...all.subarray(4, 7)], [3, 4, 5])
  assert.equal(packReadings(r, { max: 4 }).length / 4, 4) // every third
})

test('another PLY is refused', () => {
  const f = path.join(tmp, 'cloud.ply')
  fs.writeFileSync(f, 'ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n' + '\0'.repeat(12))
  assert.throws(() => readDeviationPly(f), /unexpected properties/)
})

test('the colour scale: green within tolerance, warm outside, cool inside, grey unread', () => {
  const round = (c) => c.map((v) => +v.toFixed(2))
  assert.deepEqual(colourOf(0.15, 0.2, 1), SCALE.within)
  assert.deepEqual(colourOf(-0.2, 0.2, 1), SCALE.within)
  assert.deepEqual(round(colourOf(0.2001, 0.2, 1)), SCALE.outNear)
  assert.deepEqual(round(colourOf(5, 0.2, 1)), SCALE.outFar)
  assert.deepEqual(round(colourOf(-5, 0.2, 1)), SCALE.inFar)
  assert.deepEqual(colourOf(NaN, 0.2, 1), SCALE.none)
})

test('no scan reads apart from within tolerance by its brightness too, not by its hue alone (AUDIT-2026-11-30 U14)', () => {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const [a, b] = [luminance(SCALE.within), luminance(SCALE.none)].sort((x, y) => y - x)
  assert.ok((a + 0.05) / (b + 0.05) >= 1.8, `contrast ${((a + 0.05) / (b + 0.05)).toFixed(2)} : 1`)
})

test('a reading near a point is found, an unread place says NaN', () => {
  // Readings on a 0.5 mm grid in the plane z = 0: d = x / 10, none past x = 5.
  const rows = []
  for (let x = 0; x <= 10; x += 0.5) for (let y = 0; y <= 4; y += 0.5) rows.push(x, y, 0, x > 5 ? NaN : x / 10)
  const grid = readingGrid(new Float32Array(rows), 0.8)
  assert.ok(Math.abs(grid.at(2, 2, 0.01) - 0.2) < 0.02)
  assert.ok(Number.isNaN(grid.at(8, 2, 0)))
  assert.ok(Number.isNaN(grid.at(30, 30, 30)))
})

test('the part is split fine enough to carry the colours, its area kept', () => {
  const pos = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0])
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])
  const fine = refine(pos, nrm, 1)
  const n = fine.positions.length / 9
  assert.ok(n > 100 && n < 1000, `${n} triangles`)
  assert.ok(Math.abs(surfaceArea(fine.positions) - 50) < 1e-6)
  for (let i = 0; i < fine.positions.length; i += 9) {
    const p = fine.positions
    for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) assert.ok(Math.hypot(p[i + a] - p[i + b], p[i + a + 1] - p[i + b + 1], p[i + a + 2] - p[i + b + 2]) <= 1 + 1e-6)
  }
  assert.deepEqual([...fine.normals.subarray(0, 3)], [0, 0, 1])
  assert.ok(refine(pos, nrm, 0.01, 500).positions.length / 9 <= 500)
  // At the cap the whole surface is as fine as it got, not its first triangle fine and the rest as they came.
  const two = Float32Array.from([0, 0, 0, 40, 0, 0, 0, 40, 0, 100, 0, 0, 140, 0, 0, 100, 40, 0])
  const capped = refine(two, Float32Array.from({ length: 18 }, (_, i) => (i % 3 === 2 ? 1 : 0)), 0.1, 400)
  const longest = [0, 0]
  for (let o = 0; o < capped.positions.length; o += 9) {
    const p = capped.positions.subarray(o, o + 9)
    const l = Math.max(...[0, 1, 2].map((k) => Math.hypot(p[3 * k] - p[(3 * k + 3) % 9], p[3 * k + 1] - p[(3 * k + 4) % 9])))
    const side = p[0] > 70 ? 1 : 0
    longest[side] = Math.max(longest[side], l)
  }
  assert.ok(longest[1] <= 2.1 * longest[0] && longest[0] <= 2.1 * longest[1], `${longest}`)
  assert.ok(Math.abs(surfaceArea(capped.positions) - 1600) < 0.01)
})

test('shares and the default range', () => {
  const v = new Float32Array([0.1, -0.1, 0.5, NaN])
  const s = shares(v, 0.2)
  assert.ok(Math.abs(s.within - 66.67) < 0.01)
  assert.equal(s.unread, 25)
  assert.equal(defaultRange(new Float32Array([0.01, 0.02]), 0.2), 0.4) // at least 2T
  assert.equal(defaultRange(new Float32Array(100).fill(50), 0.2), 2) // at most 10T
})
