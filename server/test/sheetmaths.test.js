// SPDX-License-Identifier: AGPL-3.0-only
// An open surface seen beside the scan (public/studio/sheetmaths.js, src/studiosheet.js, PARITY.md X24).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { colouredSheet, readSheet, smoothNormals } from '../public/studio/sheetmaths.js'
import { sheetStl } from '../src/studiosheet.js'

/** A flat sheet of 20 × 20 mm at height 0, facing up, in squares of 2 mm; bend: folded up at x = 10 so many degrees. */
function flat(bend = 0) {
  const out = []
  const at = (x, y) => (x <= 10 ? [x, y, 0] : [10 + (x - 10) * Math.cos(bend), y, (x - 10) * Math.sin(bend)])
  for (let x = 0; x < 20; x += 2) for (let y = 0; y < 20; y += 2) for (const c of [[0, 0], [2, 0], [2, 2], [0, 0], [2, 2], [0, 2]]) out.push(...at(x + c[0], y + c[1]))
  return Float32Array.from(out)
}

test('the scan is read off a surface with its side, and points past its rim are not', () => {
  const r = readSheet(flat(), Float32Array.from([5, 5, 0.2, 12, 12, -0.3, 21, 5, 0.1, 5, 5, 400]))
  assert.equal(r.length, 8)
  assert.ok(Math.abs(r[3] - 0.2) < 1e-6 && Math.abs(r[7] + 0.3) < 1e-6)
  assert.deepEqual([...r.slice(0, 3)], [5, 5, 0])
})

test('its colour is the scan’s miss where the scan was read, and none where it was not', () => {
  const P = []
  for (let x = 0.5; x < 10; x += 0.5) for (let y = 0.5; y < 20; y += 0.5) P.push(x, y, 0.15)
  const { positions, normals, d } = colouredSheet(flat(), Float32Array.from(P))
  assert.equal(d.length, positions.length / 3)
  assert.equal(normals.length, positions.length)
  const [on, off] = [[], []]
  d.forEach((v, i) => (positions[3 * i] < 9 ? on : positions[3 * i] > 15 ? off : []).push(v))
  assert.ok(on.length && on.every((v) => Math.abs(v - 0.15) < 1e-3))
  assert.ok(off.length && off.every(Number.isNaN))
})

test('a sharp fold stays sharp to the eye and a gentle one is smooth', () => {
  const atFold = (deg) => {
    const P = flat((deg * Math.PI) / 180)
    const N = smoothNormals(P)
    const all = []
    for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i] - 10) < 1e-6 && P[i + 2] < 1e-6) all.push(N[i + 2])
    return Math.max(...all) - Math.min(...all)
  }
  assert.ok(atFold(10) < 0.01)
  assert.ok(atFold(80) > 0.5)
})

test('one surface is asked of the engine by itself and its file does not stay', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')), 'out')
  const asked = []
  const call = async (tool, args) => {
    asked.push([tool, { ...args, path: path.basename(args.path) }])
    fs.writeFileSync(args.path, 'solid')
  }
  assert.equal(String(await sheetStl({ body: 7, dir, call })), 'solid')
  assert.deepEqual(asked, [['reverse_export_stl', { path: 'sheet-7.stl', bodies: [7], surfaces: true, resolution: 'normal' }]])
  assert.deepEqual(fs.readdirSync(dir), [])
  await assert.rejects(sheetStl({ body: 8, dir, call: async () => { throw new Error('no such body') } }), /no such body/)
  fs.rmSync(path.dirname(dir), { recursive: true })
})
