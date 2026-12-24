// SPDX-License-Identifier: AGPL-3.0-only
// Scan again where the model asks (CAPTURE.md Y91): on made parts with a patch
// cut out of the scan on purpose, each place is told as the scan's or the
// model's, with the side it is seen from.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MAX_AGAIN, againWords, askAgain, filled, placesToScan, sortPlaces } from '../src/scanagain.js'
import { overSurface } from '../src/cloud/placeadded.js'
import { Grid } from '../src/cloud/grid.js'
import { addedLines } from '../src/addedwords.js'
import { placesOf, scanAt } from '../public/places.js'

/** A box's triangles, nine numbers each; out: 1 facing out, −1 in (a pocket's walls). */
function box([x0, y0, z0], [x1, y1, z1], { out = 1, without = '' } = {}) {
  const sides = {
    '-z': [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]],
    '+z': [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    '-y': [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    '+y': [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
    '-x': [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    '+x': [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
  }
  return Object.entries(sides).filter(([k]) => k !== without).flatMap(([, [a, b, c, d]]) => (out > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat())
}
const BLOCK = Float32Array.from(box([0, 0, 0], [80, 50, 20]))
// The same with a pocket 10 × 10 mm, 15 mm deep, open above: its top face in four strips round it.
const POCKET = Float32Array.from([
  ...box([0, 0, 0], [80, 50, 20], { without: '+z' }),
  ...[[0, 0, 80, 20], [0, 30, 80, 50], [0, 20, 35, 30], [45, 20, 80, 30]].flatMap(([a, b, c, d]) => [[a, b, 20], [c, b, 20], [c, d, 20], [a, b, 20], [c, d, 20], [a, d, 20]].flat()),
  ...box([35, 20, 5], [45, 30, 20], { out: -1, without: '+z' }),
])

/** The engine's two sides of comparing a scan (points) with a part: over the part the distance to the nearest point, NaN past 2.5 mm; over the scan, off(p). */
function compared(soup, P, off = () => 0) {
  const n = P.length / 3
  const s = overSurface(soup, 30_000)
  const g = new Grid(P, n, 0.5)
  const out = [0]
  const values = new Float32Array(s.n)
  for (let i = 0; i < s.n; i++) {
    const k = g.closest(s.P[3 * i], s.P[3 * i + 1], s.P[3 * i + 2], 2.5, out)
    const d = k < 0 ? NaN : Math.hypot(...[0, 1, 2].map((a) => s.P[3 * i + a] - P[3 * k + a]))
    values[i] = d < 0.4 ? 0 : d
  }
  return { reference: { count: s.n, positions: s.P, values }, scan: { count: n, positions: P, values: Float32Array.from({ length: n }, (_, i) => off([P[3 * i], P[3 * i + 1], P[3 * i + 2]])) }, T: 0.1, soup }
}
/** A scan of a surface, evenly spread, without the points cut takes. */
function scanOf(soup, cut = () => false, count = 80_000) {
  const s = overSurface(soup, count)
  const keep = []
  for (let i = 0; i < s.n; i++) {
    const p = [s.P[3 * i], s.P[3 * i + 1], s.P[3 * i + 2]]
    if (!cut(p, i)) keep.push(...p)
  }
  return Float32Array.from(keep)
}
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`)

test('a whole scan asks for nothing; a patch cut out of it is asked for, with its side and its size', () => {
  assert.deepEqual(placesToScan(compared(BLOCK, scanOf(BLOCK))), { places: [], more: 0 })
  const cut = ([x, y, z]) => z > 19.9 && x > 30 && x < 42 && y > 10 && y < 22
  const { places } = placesToScan(compared(BLOCK, scanOf(BLOCK, cut)))
  assert.equal(places.length, 1)
  const [p] = places
  assert.deepEqual([p.why, p.side, p.inside], ['missing', 'top', false])
  near(p.area, 144, 30)
  near(p.at[0], 36, 1.5)
  near(p.at[1], 16, 1.5)
  assert.ok(p.dir[2] > 0.5)
  assert.match(againWords(p), /nothing was scanned at .* scan it again from above/)
})

test('the side it stood on, and a pocket too deep to see into: the one turned over, the other one place, seen from its mouth', () => {
  const under = placesToScan(compared(BLOCK, scanOf(BLOCK, ([, , z]) => z < 0.1))).places
  assert.deepEqual(under.map((p) => [p.why, p.side]), [['missing', 'bottom']])
  near(under[0].area, 4000, 200)
  assert.match(againWords(under[0]), /turn the part over/)
  const deep = placesToScan(compared(POCKET, scanOf(POCKET, ([x, y, z]) => z < 16 && z > 4.9 && x > 34.9 && x < 45.1 && y > 19.9 && y < 30.1))).places
  assert.equal(deep.length, 1, JSON.stringify(deep))
  assert.equal(deep[0].inside, true)
  assert.ok(deep[0].dir[2] > 0, 'looked at from above')
  assert.match(againWords(deep[0]), /single laser line/)
})

test('a thin patch is told apart from a missing one; a mesh of few large triangles is not called thin', () => {
  const { places } = placesToScan(compared(BLOCK, scanOf(BLOCK, ([x, y, z], i) => z > 19.9 && x > 20 && x < 45 && y > 10 && y < 35 && i % 12)))
  assert.deepEqual(places.map((p) => [p.why, p.side]), [['thin', 'top']])
  // Its corners alone and some of its edges: the engine reads the surface between them as there.
  const few = scanOf(BLOCK, ([x, y, z]) => ![x, y, z].filter((v, k) => v < 1.5 || v > [80, 50, 20][k] - 1.5)[1])
  const c = compared(BLOCK, few)
  c.reference.values.fill(0)
  assert.deepEqual(placesToScan(c).places, [])
})

test('where the scan shows otherwise than the part, it is the model that is wrong: nothing asked for', () => {
  // The scan has a pocket the part lacks: the part's face over it has no scan near, but the pocket's floor is scanned.
  const c = compared(BLOCK, scanOf(POCKET), ([x, y, z]) => (x > 34.9 && x < 45.1 && y > 19.9 && y < 30.1 && z > 4.9 && z < 19.8 ? z - 20 : 0))
  assert.deepEqual(placesToScan(c).places, [])
})

test('a noisy face is asked for too, a break is not; no more than the most are told', () => {
  const top = { min: [10, 10, 19.9], max: [40, 40, 20.1] }
  const c = compared(BLOCK, scanOf(BLOCK))
  const { places } = placesToScan({ ...c, noisy: [top] })
  assert.deepEqual(places.map((p) => [p.why, p.side, p.area]), [['noisy', 'top', null]])
  assert.match(againWords(places[0]), /reads noisy .* scanning spray/)
  const cut = compared(BLOCK, scanOf(BLOCK, ([x]) => x > 75))
  assert.equal(placesToScan({ ...cut, skip: [{ min: [70, -1, -1], max: [81, 51, 21] }] }).places.length, 0)
  const many = compared(BLOCK, scanOf(BLOCK, ([x, y, z]) => z > 19.9 && x % 16 < 8 && y % 16 < 8))
  const r = placesToScan(many)
  assert.equal(r.places.length, MAX_AGAIN)
  assert.ok(r.more > 0)
})

test('the review’s places are sorted: the scan’s where nothing is scanned or it is noisy, else the model’s', () => {
  const again = [{ why: 'missing', box: { min: [0, 0, 0], max: [10, 10, 0] } }, { why: 'noisy', box: { min: [20, 0, 0], max: [30, 10, 0] } }]
  const at = (x, kind = 'excess', more = {}) => ({ kind, at: [x, 5, 0], ...more })
  assert.deepEqual(sortPlaces([at(5), at(5, 'missing'), at(25, 'missing'), at(50, 'excess', { scan: 'thin' }), at(5, 'excess', { pastBreak: true })], again).map((p) => p.scan), ['missing', undefined, 'noisy', undefined, undefined])
})

test('how many of the places asked for a further scan filled', () => {
  const b = (x) => ({ min: [x, 0, 0], max: [x + 10, 10, 0] })
  const asked = [{ why: 'missing', area: 100, box: b(0) }, { why: 'thin', area: 100, box: b(20) }, { why: 'noisy', area: null, box: b(40) }]
  assert.deepEqual(filled(asked, []), { of: 2, seen: 2 })
  assert.deepEqual(filled(asked, [{ why: 'missing', area: 90, box: b(1) }, { why: 'thin', area: 20, box: b(20) }]), { of: 2, seen: 1 })
  assert.equal(filled([], []), null)
})

test('a finished part: the places put on its result, the review sorted, the scan added told what it filled; a checked CAD part asks for none', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-again-'))
  try {
    for (const side of ['reference', 'scan']) fs.writeFileSync(path.join(dir, `deviation-${side}.ply`), 'x')
    const box = (x) => ({ min: [x, 0, 0], max: [x + 10, 10, 0] })
    const place = { why: 'missing', at: [5, 5, 0], box: box(0), area: 100, side: 'top', inside: false, dir: [0, 0, 1] }
    const given = []
    const how = {
      dir,
      T: 0.1,
      tryCall: async (tool, a) => (fs.writeFileSync(a.path, 'x'), {}),
      run: async (task, args) => (given.push([task, args.noisy.length, args.skip.length]), { places: [place], more: 0 }),
    }
    const result = {
      frame: {},
      scanAdvice: [{ kind: 'noisy', boxes: [box(50)] }],
      review: { places: [{ kind: 'excess', at: [5, 5, 0], maxDepth: 2 }, { kind: 'missing', at: [80, 5, 0], box: box(75), pastBreak: true }] },
      addedScans: [{ file: 'u.stl', overlap: 0.4, rms: 0.02, freshArea: 10, places: [], asked: [place, { ...place, box: box(30) }] }],
    }
    await askAgain({ ...how, result })
    assert.deepEqual(given, [['scanAgain', 1, 1]])
    assert.deepEqual(result.scanAgain.places, [place])
    assert.deepEqual(result.review.places.map((p) => p.scan), ['missing', undefined])
    assert.deepEqual([result.addedScans[0].filled, result.addedScans[0].asked], [{ of: 2, seen: 1 }, undefined])
    assert.ok(addedLines(result).includes('Of the 2 places to scan again 1 is scanned now.'))
    assert.match(scanAt(placesOf(result.review)[0], (s) => s), /too little here/)
    assert.equal(scanAt(placesOf(result.review)[1], (s) => s), '')
    assert.equal(fs.existsSync(path.join(dir, 'scan-again.stl')), false)
    const checked = { frame: {}, inspect: {}, scanAgain: { places: [place], more: 0 } }
    await askAgain({ ...how, result: checked })
    assert.equal(checked.scanAgain, undefined)
    assert.equal(given.length, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
