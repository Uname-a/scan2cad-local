// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Loose sheets of scan over a part's surface (strays.js): one lying over a
// closed face is taken, a piece of the part the scan left apart beside an
// open rim is kept, and so is a second part standing clear of the first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { STRAY_SHARE, removeStrays, strayPieces } from '../src/strays.js'

// A grid of n × n squares over a rectangle, two triangles each: corner o, sides u and v.
function sheet(o, u, v, n, { flip = false, skip = () => false } = {}) {
  const at = (i, j) => [0, 1, 2].map((k) => o[k] + (u[k] * i) / n + (v[k] * j) / n)
  const out = []
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (skip(i, j)) continue
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      for (const t of flip ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]) out.push(...t.flat())
    }
  }
  return out
}

// A closed box s across, its faces gridded n × n; skip(face, i, j) leaves squares out (a hole).
function box(s, n, skip = () => false) {
  const f = (k, o, u, v, flip) => sheet(o, u, v, n, { flip, skip: (i, j) => skip(k, i, j) })
  return [
    ...f(0, [0, 0, 0], [0, s, 0], [s, 0, 0]), ...f(1, [0, 0, s], [s, 0, 0], [0, s, 0]),
    ...f(2, [0, 0, 0], [s, 0, 0], [0, 0, s]), ...f(3, [0, s, 0], [0, 0, s], [s, 0, 0]),
    ...f(4, [0, 0, 0], [0, 0, s], [0, s, 0]), ...f(5, [s, 0, 0], [0, s, 0], [0, 0, s]),
  ]
}

const corners = (...parts) => Float32Array.from(parts.flat())

test('a loose sheet lying over the closed surface is a stray, and the size between it and the part is given', () => {
  // A 60 mm box in 2 mm squares, and a 9 mm sheet 2 mm above its top (z = 60).
  const r = strayPieces(corners(box(60, 30), sheet([20, 20, 62], [9, 0, 0], [0, 9, 0], 6)))
  assert.ok(r)
  assert.equal(r.strays.length, 1)
  assert.equal(r.strays[0].triangles, 72)
  assert.ok(Math.abs(r.strays[0].size - Math.hypot(9, 9)) < 1e-3)
  assert.deepEqual(r.strays[0].centre, [24.5, 24.5, 62])
  assert.ok(r.cut > r.strays[0].size && r.cut < 60)
  assert.ok(r.strays[0].triangles / r.triangles < STRAY_SHARE)
})

test('a piece of the part the scan left apart beside an open rim stays', () => {
  // The top has a hole 10 mm square; the patch sits 2 mm over it, as a bore's wall cut off by the rim not scanned.
  const holed = box(60, 30, (k, i, j) => k === 1 && i >= 10 && i < 15 && j >= 10 && j < 15)
  assert.equal(strayPieces(corners(holed, sheet([21, 21, 62], [8, 0, 0], [0, 8, 0], 4))), null)
})

test('one piece, or a second part standing clear of the first, is no stray', () => {
  assert.equal(strayPieces(corners(box(60, 30))), null)
  // A 9 mm sheet 20 mm off the box: further than the scan's surface lies from a sheet.
  assert.equal(strayPieces(corners(box(60, 30), sheet([20, 20, 80], [9, 0, 0], [0, 9, 0], 6))), null)
})

test('sheets holding more than their share of the scan are not taken as strays', () => {
  // A 60 mm box in 6 mm squares, and a sheet as fine as the box is coarse: more than STRAY_SHARE of the triangles.
  const r = strayPieces(corners(box(60, 10), sheet([20, 20, 62], [9, 0, 0], [0, 9, 0], 20)))
  assert.equal(r, null)
})

test('a smaller piece that is no sheet leaves the sheets in place, said, as removing by size would take it', () => {
  // The sheet over the top, and a 3 mm cube clear of the box: removing every piece under the sheet's size takes the cube.
  const cube = box(3, 1).map((x, i) => x + [100, 100, 100][i % 3])
  const r = strayPieces(corners(box(60, 30), sheet([20, 20, 62], [9, 0, 0], [0, 9, 0], 6), cube))
  assert.equal(r.strays.length, 1)
  assert.equal(r.cut, null)
})

test('a scan of more specks than a call takes arguments: read, no stack overflow (AUDIT-2026-11-30 V9)', () => {
  // The box, the sheet over its top, and 200,000 specks of one triangle each, well clear of the box.
  const n = 200000
  const specks = new Float32Array(9 * n)
  for (let i = 0; i < n; i++) {
    const x = 1000 + (i % 500) * 0.5
    const y = 1000 + Math.floor(i / 500) * 0.5
    specks.set([x, y, 0, x + 0.1, y, 0, x, y + 0.1, 0], 9 * i)
  }
  const c = corners(box(60, 30), sheet([20, 20, 62], [9, 0, 0], [0, 9, 0], 6))
  const all = new Float32Array(c.length + specks.length)
  all.set(c)
  all.set(specks, c.length)
  const r = strayPieces(all)
  assert.ok(r)
  assert.equal(r.strays.length, 1)
  // The specks are smaller than the sheet and no sheet: removing by size would take them, so no cut.
  assert.equal(r.cut, null)
})

// The scan written as the engine would: an 80-byte header, the count, and 50 bytes a triangle.
function writeStl(file, c) {
  const n = c.length / 9
  const buf = Buffer.alloc(84 + 50 * n)
  buf.writeUInt32LE(n, 80)
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) buf.writeFloatLE(c[9 * t + k], 84 + 50 * t + 12 + 4 * k)
  fs.writeFileSync(file, buf)
}

test('removing the strays reads the scan as it stands and takes them in one call at the size between', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strays-'))
  try {
    const c = corners(box(60, 30), sheet([20, 20, 62], [9, 0, 0], [0, 9, 0], 6))
    const calls = []
    const tryCall = async (name, args) => {
      calls.push([name, args])
      if (name === 'export_stl' || name === 'mesh_export') writeStl(args.path, c)
      return { json: {} }
    }
    const readBack = (file) => {
      const b = fs.readFileSync(file)
      const n = b.readUInt32LE(80)
      const out = new Float32Array(9 * n)
      for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[9 * t + k] = b.readFloatLE(84 + 50 * t + 12 + 4 * k)
      return out
    }
    const read = async (file) => strayPieces(readBack(file))
    const logs = []
    const r = await removeStrays({ dir, edited: false, tryCall, read, log: (m) => logs.push(m) })
    assert.ok(r?.removed)
    assert.deepEqual(calls.map(([n]) => n), ['export_stl', 'mesh_remove_islands'])
    assert.equal(calls[1][1].size, r.cut)
    assert.match(logs[0], /^Strays: removed 1 loose sheet of scan lying within 3\.153 mm of the surface \(12\.728 mm across\)$/)
    // The scan written out to read is not left in the job's folder.
    assert.deepEqual(fs.readdirSync(dir), [])
    // An edited copy is read as it stands.
    calls.length = 0
    await removeStrays({ dir, edited: true, tryCall, read })
    assert.deepEqual(calls[0], ['mesh_export', { part: 'edited', path: path.join(dir, 'strays-scan.stl') }])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
