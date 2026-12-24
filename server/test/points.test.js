// SPDX-License-Identifier: AGPL-3.0-only
// Deviation at named points (CAPTURE.md Y48): a list told from a point cloud
// by its header; its points read with their normals and tolerances; each
// read off made-up scan vertices along its normal, the ball widened where too
// few lie in it; judged with the scanner's error; the part's verdict failed
// or left untold by them; the CSV beside the report; and the reports' table.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { isPointsList, measurePoints, pointVerdict, pointsCsv, pointsWords, readPoint, readPointsList } from '../src/points.js'
import { withMeasured } from '../src/measureset.js'
import { renderReport } from '../src/report.js'
import { tempDir, removeMade } from './revoproject.js'

after(removeMade)

const en = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]))

test('a list of named points is told from a point cloud by its header', () => {
  const dir = tempDir('s2c-points-')
  const write = (name, text) => (fs.writeFileSync(path.join(dir, name), text), path.join(dir, name))
  assert.equal(isPointsList(write('plan.csv', 'Name,X,Y,Z\nP1,0,0,0\n')), true)
  assert.equal(isPointsList(write('plan2.txt', 'label;x;y;z;nx;ny;nz;tol\nA;1,5;0;0;0;0;1;0,2\n')), true)
  assert.equal(isPointsList(write('cloud.csv', 'x,y,z\n0,0,0\n1,0,0\n')), false, 'a cloud with x, y, z alone')
  assert.equal(isPointsList(write('cloud2.csv', '0,0,0\n1,0,0\n')), false)
  assert.equal(isPointsList(write('scan.ply', 'name,x,y,z\n')), false)
  assert.equal(isPointsList(path.join(dir, 'gone.csv')), false)
})

test('its points read: normals made unit, tolerances, decimal commas; lines that are not points said', () => {
  const r = readPointsList('label;x;y;z;nx;ny;nz;tol\nA;1,5;0;0;0;0;2;0,2\nB;0;0;0;;;;\n;1;2;3\nC;x;0;0\nA;0;0;0\nD;0;0;0;0;0;0;500\n')
  assert.deepEqual(r.points, [
    { name: 'A', at: [1.5, 0, 0], normal: [0, 0, 1], tolMm: 0.2 },
    { name: 'B', at: [0, 0, 0], normal: null, tolMm: null },
    { name: 'D', at: [0, 0, 0], normal: null, tolMm: null },
  ])
  assert.deepEqual(
    r.skipped.map((x) => [x.line, x.why]),
    [
      [4, 'no name'],
      [5, 'x, y and z are not all numbers'],
      [6, 'A is named twice'],
    ],
  )
  assert.throws(() => readPointsList('x,y,z\n1,2,3'), (e) => e.code === 'points-unreadable')
})

/** Vertices of a plane z = h (tilted by slope along x) round [cx, cy], a grid of step s, normals up. */
function patch(cx, cy, h, { s = 0.25, r = 1, slope = 0 } = {}) {
  const positions = []
  const normals = []
  const nl = Math.hypot(slope, 1)
  for (let x = -r; x <= r; x += s) for (let y = -r; y <= r; y += s) if (Math.hypot(x, y) <= r) {
    positions.push([cx + x, cy + y, h + slope * (cx + x)])
    normals.push([-slope / nl, 0, 1 / nl])
  }
  return { positions, normals }
}

test('a point read off the scan along its normal: outward +, and how sure', () => {
  const v = patch(10, 5, 0.3)
  const up = readPoint({ at: [10, 5, 0], normal: [0, 0, 1] }, v.positions, v.normals)
  assert.deepEqual([up.deviationMm, up.actual, up.scatterMm], [0.3, [10, 5, 0.3], 0])
  // The CAD normal the other way: the scan lies inside, by as much.
  assert.equal(readPoint({ at: [10, 5, 0], normal: [0, 0, -1] }, v.positions, v.normals).deviationMm, -0.3)
  // No normal given: the scan's own.
  assert.equal(readPoint({ at: [10, 5, 0], normal: null }, v.positions, v.normals).deviationMm, 0.3)
  // A sloping face met along a tilted normal: where the line meets the plane, not straight below.
  const s = patch(0, 0, 0.5, { slope: 0.2 })
  const tilted = readPoint({ at: [0, 0, 0], normal: [0, 0, 1] }, s.positions, s.normals)
  assert.ok(Math.abs(tilted.deviationMm - 0.5) < 1e-3, `${tilted.deviationMm}`)
  // Too few vertices, or a face along the line: not read.
  assert.equal(readPoint({ at: [0, 0, 0], normal: [0, 0, 1] }, v.positions.slice(0, 3), v.normals.slice(0, 3)), null)
  assert.equal(readPoint({ at: [0, 0, 0], normal: [1, 0, 0] }, v.positions, v.normals), null)
})

test("each point judged at its tolerance with the scanner's error; the ball widened where the scan is thin", async () => {
  assert.equal(pointVerdict(0.05, 0.1), 'in')
  assert.equal(pointVerdict(-0.15, 0.1), 'out')
  assert.equal(pointVerdict(0.09, 0.1, 0.02), 'untold')
  assert.equal(pointVerdict(0.11, 0.1, 0.02), 'untold')
  assert.equal(pointVerdict(0.13, 0.1, 0.02), 'out')
  assert.equal(pointVerdict(0.07, 0.1, 0.02), 'in')
  assert.equal(pointVerdict(null, 0.1), 'none')
  // The scan: a face at z = 0.05 round A, at z = 0.4 round B, thin round C (seen only 3 mm out), nothing round D.
  const scan = [patch(0, 0, 0.05, { r: 1 }), patch(20, 0, 0.4, { r: 1 }), patch(40, 0, -0.02, { r: 3, s: 1 })]
  const asked = []
  const call = async (tool, args) => {
    assert.equal(tool, 'scan_query')
    asked.push(args.near.radius)
    const [cx, cy, cz] = args.near.at
    const positions = []
    const normals = []
    for (const v of scan)
      v.positions.forEach((p, i) => {
        if (Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) <= args.near.radius) {
          positions.push(p)
          normals.push(v.normals[i])
        }
      })
    return { json: { matched: positions.length, points: positions, normals } }
  }
  const list = [
    { name: 'A', at: [0, 0, 0], normal: [0, 0, 1], tolMm: null },
    { name: 'B', at: [20, 0, 0], normal: [0, 0, 1], tolMm: 0.5 },
    { name: 'C', at: [40, 0, 0], normal: [0, 0, 1], tolMm: null },
    { name: 'D', at: [60, 0, 0], normal: [0, 0, 1], tolMm: null },
  ]
  const r = await measurePoints(list, { call, T: 0.1 })
  assert.deepEqual(
    r.points.map((p) => [p.name, p.deviationMm ?? null, p.tolMm, p.verdict]),
    [
      ['A', 0.05, 0.1, 'in'],
      ['B', 0.4, 0.5, 'in'],
      ['C', -0.02, 0.1, 'in'],
      ['D', null, 0.1, 'none'],
    ],
  )
  assert.deepEqual([r.in, r.out, r.untold, r.none], [3, 0, 0, 1])
  assert.ok(asked.includes(4), 'widened to 4 mm where too few lay near')
  // At ±0.1 with an error of 0.06, A (0.05) can no longer be told, and B at the part's own 0.1 would be out.
  const strict = await measurePoints(list.map((p) => ({ ...p, tolMm: null })), { call, T: 0.1, e: 0.06 })
  assert.deepEqual(
    strict.points.map((p) => p.verdict),
    ['untold', 'out', 'in', 'none'],
  )
  assert.equal(pointsWords(strict, en), '4 named points: 1 within their tolerance; 1 outside it (B); 1 that cannot be told; 1 with no scan there to read')
})

test("the part's verdict with its points; the CSV beside the report; the report's table", () => {
  const pass = { pass: true, untold: false, words: 'Pass: 99.5 % of the scan within ±0.1 mm of the CAD part (the mark is 99 %).' }
  const pts = (verdicts) => ({ points: verdicts.map((v, i) => ({ name: `P${i + 1}`, nominal: [i, 0, 0], normal: [0, 0, 1], deviationMm: v === 'none' ? undefined : 0.01, tolMm: 0.1, verdict: v })), in: verdicts.filter((v) => v === 'in').length, out: verdicts.filter((v) => v === 'out').length, untold: verdicts.filter((v) => v === 'untold').length, none: verdicts.filter((v) => v === 'none').length })
  const withPoints = (verdict, points) => withMeasured(verdict, { points })
  const failed = withPoints(pass, pts(['in', 'out']))
  assert.deepEqual([failed.pass, failed.untold], [false, false])
  assert.equal(failed.words, 'Fail: 1 of the 2 named points outside their tolerance (P2). 99.5 % of the scan within ±0.1 mm of the CAD part (the mark is 99 %).')
  const untold = withPoints(pass, pts(['in', 'untold']))
  assert.deepEqual([untold.pass, untold.untold], [null, true])
  assert.match(untold.words, /^Cannot be told: 1 of the 2 named points within their own ± of a limit \(P2\)/)
  assert.equal(withPoints(pass, pts(['in', 'none'])), pass, 'a point with no scan under it changes nothing')
  assert.equal(withPoints(null, pts(['out'])), null)

  const csv = pointsCsv([{ name: 'hole, top', nominal: [1, 2, 3], normal: [0, 0, 1], actual: [1, 2, 3.05], deviationMm: 0.05, u: 0.02, tolMm: 0.1, verdict: 'in', n: 40, scatterMm: 0.01, from: 'csv' }, { name: 'D', nominal: [0, 0, 0], normal: null, tolMm: 0.1, verdict: 'none', from: 'typed' }])
  assert.equal(csv, 'name,x,y,z,nx,ny,nz,actual_x,actual_y,actual_z,deviation_mm,plus_minus_mm,tolerance_mm,verdict,points_read,scatter_mm,from\r\n"hole, top",1,2,3,0,0,1,1,2,3.05,0.05,0.02,0.1,in,40,0.01,csv\r\nD,0,0,0,,,,,,,,,0.1,none,,,typed\r\n')

  const md = renderReport({ name: 'plate', status: 'not_done', route: 'inspect', scanFile: 'plate.ply', tolerance: { T: 0.1 }, review: { withinT: 99.5 }, inspect: { reference: 'plate.step', verdict: failed, points: { file: 'plan.csv', ...pts(['in', 'out']) } }, warnings: [] })
  assert.match(md, /2 named points: 1 within their tolerance; 1 outside it \(P2\)\./)
  assert.match(md, /\| P2 \| 1, 0, 0 \| 0\.01 \| — \| 0\.1 \| outside \|/)
})
