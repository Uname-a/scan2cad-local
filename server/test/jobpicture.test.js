// SPDX-License-Identifier: AGPL-3.0-only
// A sliced job drawn from its G-code (src/jobpicture.js, ROADMAP D7): the lines it lays down, however the slicer
// says them, and a picture of them.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bedOutline, kindOf, pictureOf, readLines } from '../src/jobpicture.js'
import { readPng } from '../src/thumbnail.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scanlocal-jobpicture-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const job = (lines) => {
  const f = path.join(tmp, 'job.gcode')
  fs.writeFileSync(f, lines.join('\n'))
  return f
}
const read = (lines) => {
  const r = readLines(job(lines))
  return Array.from({ length: r.n }, (_, i) => [...r.lines.subarray(6 * i, 6 * i + 6)].map((v) => Math.round(v * 1000) / 1000))
}

test('the lines laid down: moves without filament are none, nor what is printed before the slicer’s own', () => {
  const body = ['G1 X10 Y0 F600', 'G1 X20 Y0 E1', 'G1 X20 Y0 E-0.8', 'G1 X30 Y0', 'G1 E0.8', 'G1 X30 Y5 E.5 ; wall']
  const want = [[10, 0, 20, 0, 0.2, 0], [30, 0, 30, 5, 0.2, 0]]
  assert.deepEqual(read(['G90', 'M83', 'G1 Z0.2', 'G1 X99 E9', ';TYPE:Custom', 'G1 X0 Y0 E9', ';TYPE:Outer wall', ...body]), want)
  // Nothing named: all of it is the part. Windows line ends too.
  assert.deepEqual(read(['G90', 'M83', 'G1 Z0.2', ...body].map((l) => `${l}\r`)), want)
  // The filament's place in place of its step, begun again now and then; and places as steps.
  assert.deepEqual(read(['M82', 'G1 Z0.2', 'G1 X10 Y0', 'G1 X20 Y0 E5', 'G92 E0', 'G1 X30 Y0', 'G1 X30 Y5 E1', 'G1 X40 E1']), want)
  assert.deepEqual(read(['G91', 'G1 Z0.2', 'G1 X10', 'G1 X10 E1', 'G1 X10', 'G1 Y5 E1']), want)
})

test('an arc is its own way round, a whole circle too', () => {
  const [a, b] = [read(['M83', 'G1 X10 Y0', 'G2 X-10 Y0 I-10 J0 E1']), read(['M83', 'G1 X10 Y0', 'G3 X-10 Y0 I-10 J0 E1'])]
  assert.ok(a.every((l) => l[3] <= 0) && b.every((l) => l[3] >= 0))
  assert.deepEqual([a.at(-1)[2], b.at(-1)[2]], [-10, -10])
  const whole = read(['M83', 'G1 X10 Y0', 'G3 X10 Y0 I-10 J0 E1'])
  assert.ok(Math.abs(whole.reduce((s, l) => s + Math.hypot(l[2] - l[0], l[3] - l[1]), 0) - 20 * Math.PI) < 0.2)
})

test('what a slicer calls its lines', () => {
  assert.deepEqual(['Outer wall', 'Support interface', 'Support material', 'Brim', 'Skirt/Brim', 'Prime tower', 'Custom'].map(kindOf), [0, 1, 1, 2, 2, 2, null])
})

test('a bed as each slicer tells it', () => {
  assert.deepEqual(bedOutline(['0x0', '200x0', '200x100', '0x100']), [[0, 0], [200, 0], [200, 100], [0, 100]])
  assert.deepEqual(bedOutline({ type: 'Rectangle', width: 200, height: 100, origin: '[100, 0]' }), [[-100, 0], [100, 0], [100, 100], [-100, 100]])
  assert.equal(bedOutline({ type: 'Circle', diameter: 200 }).length, 72)
  for (const none of [null, undefined, [], ['x'], {}]) assert.equal(bedOutline(none), null)
})

test('the picture: the part where it stands on the bed, its supports in their own colour', () => {
  const lines = ['G90', 'M83']
  for (let z = 0.2; z < 4; z += 0.2) lines.push(`G1 Z${z.toFixed(2)}`, z < 2 ? '; FEATURE: Support' : '; FEATURE: Outer wall', 'G1 X10 Y10', 'G1 X30 Y10 E1', 'G1 X30 Y30 E1', 'G1 X10 Y30 E1', 'G1 X10 Y10 E1')
  const out = path.join(tmp, 'job.png')
  assert.deepEqual(pictureOf(job(lines), out, ['0x0', '100x0', '100x100', '0x100']), { supports: true })
  const img = readPng(fs.readFileSync(out))
  const seen = { blue: 0, orange: 0, right: [] }
  for (let i = 0; i < img.width * img.height; i++) {
    const [r, , b, a] = img.data.subarray(4 * i, 4 * i + 4)
    if (a < 200 || Math.abs(r - b) < 40) continue
    seen[b > r ? 'blue' : 'orange']++
    if (i % img.width > img.width / 2) seen.right.push([i % img.width, Math.floor(i / img.width)])
  }
  assert.ok(seen.blue > 200 && seen.orange > 200, JSON.stringify([seen.blue, seen.orange]))
  // From above, X to the right and Y up: the part lies in the bed's near left quarter.
  assert.ok(seen.right.length > 50 && seen.right.every(([x, y]) => x < img.width * 0.75 && y > img.height / 2))
  assert.equal(pictureOf(job(['; nothing', 'G1 X1 Y1']), out), null)
})
