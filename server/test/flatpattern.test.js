// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A bent sheet's flat pattern (flatpattern.js): its bends read off the faces,
// each bend's line on the pattern and the skin it lies on, the skin corrected
// to the blank by the K-factor, and the DXF with its bend lines.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULTS, checkValues } from '../src/settings.js'
import { bendLine, bendSamples, blankOf, dxfLoops, flatDxf, flatPattern, flatWords, kFactor, lineOn, loopArea, sheetBends, skinSeeds, toEdges } from '../src/flatpattern.js'

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`)

// An L, 2 mm thick, its inside radius 2 mm, 50 mm wide along x: the base under z = 0..2, the upright
// outside at y = −20.5, the bend about the axis through [0, −16.5, 4]. Its outer bend found as a boss;
// the inner one not (as a scan's tight inside radius often is); a hole's bore beside them.
const box = (min, max) => ({ min, max })
const L = {
  noise: 0.02,
  faces: [
    { id: 'p1', normal: [0, 0, -1], point: [0, 1.5, 0], area: 1800, box: box([-25, -16.5, -0.05], [25, 20.5, 0.05]) },
    { id: 'p2', normal: [0, 0, 1], point: [0, 1.5, 2], area: 1790, box: box([-25, -16.5, 1.95], [25, 20.5, 2.05]) },
    { id: 'p3', normal: [0, -1, 0], point: [0, -20.5, 17], area: 1310, box: box([-25, -20.55, 4], [25, -20.45, 31]) },
    { id: 'p4', normal: [0, 1, 0], point: [0, -18.5, 17], area: 1300, box: box([-25, -18.55, 4], [25, -18.45, 31]) },
    { id: 'p5', normal: [1, 0, 0], point: [25, -8, 7], area: 105, box: box([24.95, -20.5, 0], [25.05, 20.5, 31]) },
  ],
  rounds: [
    { id: 'r1', kind: 'cylinder', side: 'boss', axis: [1, 0, 0], centre: [0, -16.5, 4], radius: 4, area: 314, box: box([-25, -20.5, 0], [25, -16.5, 4]) },
    { id: 'r2', kind: 'cylinder', side: 'bore', axis: [0, 0, 1], centre: [10, 5, 1], radius: 2.75, area: 34, box: box([7.25, 2.25, 0], [12.75, 7.75, 2]) },
  ],
}

test('the K-factor by DIN 6935’s rule of thumb: a third at an inside radius of a thickness, a half from five', () => {
  assert.equal(kFactor(1, 1), 0.325)
  assert.equal(kFactor(2, 1), 0.4)
  assert.equal(kFactor(5, 1), 0.5)
  assert.equal(kFactor(20, 1), 0.5)
  assert.equal(kFactor(0.1, 1), 0.25, 'held at a quarter for a bend sharper than its thickness')
  assert.equal(kFactor(2, 0), 0.5)
})

test('a bend is a round with a flange tangent to it either side: its angle, radii and middle; a hole’s bore is not one', () => {
  const bends = sheetBends(L, 2)
  assert.equal(bends.length, 1)
  const [b] = bends
  assert.equal(b.id, 'r1')
  assert.equal(b.angleDeg, 90)
  assert.equal(b.ro, 4)
  assert.equal(b.ri, 2)
  near(b.mid[1], -Math.SQRT1_2, 1e-4, 'middle y')
  near(b.mid[2], -Math.SQRT1_2, 1e-4, 'middle z')
  assert.deepEqual(b.span, [-25, 25])
  assert.deepEqual(b.flanges.map((f) => f.faces.map((x) => x.id)), [['p1', 'p2'], ['p3', 'p4']])
  // Found by its inner skin instead, a bore of the inside radius: the same bend.
  const inner = { ...L, rounds: [{ ...L.rounds[0], side: 'bore', radius: 2 }] }
  const [bi] = sheetBends(inner, 2)
  assert.equal(bi.ro, 4)
  assert.equal(bi.angleDeg, 90)
  // Both found: one bend.
  assert.equal(sheetBends({ ...L, rounds: [L.rounds[0], { ...L.rounds[0], id: 'r3', side: 'bore', radius: 2, area: 100 }] }, 2).length, 1)
  // With one flange only, a round is no bend; nor is anything without a thickness.
  assert.equal(sheetBends({ ...L, faces: L.faces.filter((f) => !['p3', 'p4'].includes(f.id)) }, 2).length, 0)
  assert.equal(sheetBends(L, 0).length, 0)
})

test('the skin is grown from the largest outer flange: its middle first, then halfway to its corners on its plane', () => {
  const seeds = skinSeeds(L, sheetBends(L, 2))
  assert.equal(seeds[0].face, 'p1')
  assert.deepEqual(seeds[0].at, [0, 1.5, 0])
  assert.equal(seeds.length, 10)
  assert.ok(seeds.slice(1, 5).every((s) => s.face === 'p1' && s.at[2] === 0 && Math.abs(s.at[0]) === 12.5), JSON.stringify(seeds.slice(1, 5)))
  assert.equal(seeds[5].face, 'p3')
})

test('points along the middle of a bend’s round, on its outer skin and its inner', () => {
  const [b] = sheetBends(L, 2)
  const s = bendSamples(b, 5)
  assert.equal(s.outer.length, 5)
  assert.deepEqual(s.outer[0], [-24.7, Number((-16.5 - 4 * Math.SQRT1_2).toFixed(4)), Number((4 - 4 * Math.SQRT1_2).toFixed(4))])
  assert.deepEqual(s.inner[4], [24.7, Number((-16.5 - 2 * Math.SQRT1_2).toFixed(4)), Number((4 - 2 * Math.SQRT1_2).toFixed(4))])
})

test('a bend’s line on the pattern: the skin whose points lie on it, its ends and how straight', () => {
  const on = Array.from({ length: 9 }, (_, k) => ({ uv: [30 + (k % 2) * 0.02, 1 + 6 * k], off: 0.03 }))
  const off = Array.from({ length: 9 }, (_, k) => ({ uv: [30, 1 + 6 * k], off: 1.9 }))
  const r = bendLine(on, off, 0.35)
  assert.equal(r.skin, 'outer')
  near(r.line.straight, 0.01, 0.002, 'straightness')
  near(Math.abs(r.line.dir[1]), 1, 1e-4, 'along v')
  near(Math.min(r.line.a[1], r.line.b[1]), 1, 0.01, 'one end')
  near(Math.max(r.line.a[1], r.line.b[1]), 49, 0.01, 'the other')
  assert.equal(bendLine(off, on, 0.35).skin, 'inner')
  assert.equal(bendLine(off, [...on.slice(0, 2), { uv: null, off: 3 }], 0.35), null, 'fewer than three on the sheet: none')
  assert.equal(lineOn([], 1), null)
})

test('the outer skin of an L corrected to its blank: the bend’s band pressed to its neutral length, the far flange moved with it', () => {
  // The outer skin laid out: 37 + π/2·4 + 27 = 70.283 mm by 50, a hole on the far flange, the bend line in the middle of its arc.
  const arc = (Math.PI / 2) * 4
  const skin = [
    [
      [0, 0],
      [27 + arc + 37, 0],
      [27 + arc + 37, 50],
      [0, 50],
    ],
    [
      [54, 14],
      [56, 14],
      [56, 16],
      [54, 16],
    ],
  ]
  const at = 27 + arc / 2
  const bends = [{ line: { a: [at, 0.5], b: [at, 49.5], dir: [0, 1] }, skin: 'outer', angleDeg: 90, ro: 4, ri: 2, K: 0.326 }]
  const blank = blankOf(skin, bends, 2)
  const neutral = (Math.PI / 2) * (2 + 0.326 * 2)
  const xs = blank.loops[0].map((p) => p[0])
  near(Math.max(...xs) - Math.min(...xs), 27 + neutral + 37, 1e-9, 'blank length')
  near(blank.lines[0][0][0], 27 + neutral / 2, 1e-9, 'bend line')
  near(blank.loops[1][0][0], 54 - (arc - neutral), 1e-9, 'the hole beyond it')
  near(loopArea(blank.loops[1]), 4, 1e-9, 'the hole kept its size')
  // A Z: the skin is outer at one bend and inner at the other; the inner band stretches.
  const z = blankOf([[[0, 0], [100, 0], [100, 20], [0, 20]]], [bends[0], { ...bends[0], line: { a: [70, 0], b: [70, 20], dir: [0, -1] }, skin: 'inner' }], 2)
  const zx = z.loops[0].map((p) => p[0])
  near(Math.max(...zx), 100 - (arc - neutral) + (neutral - Math.PI), 1e-9, 'Z blank')
  // Bends at angles to each other: no blank without the flange it was grown from.
  assert.equal(blankOf(skin, [bends[0], { ...bends[0], line: { a: [0, 25], b: [60, 25], dir: [1, 0] } }], 2), null)
})

test('a tray’s sides corrected to the blank: bends at angles to each other, each from the base, the corners left apart', () => {
  // A 40 × 30 base, a 10 mm side (laid out with its arc) off its right edge and one off its top, corners notched.
  const arc = (Math.PI / 2) * 4
  const [W, H, S] = [40, 30, 10 + arc]
  const skin = [
    [
      [0, 0],
      [W, 0],
      [W + S, 0],
      [W + S, H],
      [W, H],
      [W, H + S],
      [0, H + S],
      [0, H],
    ],
    [
      [W + S - 4, 10],
      [W + S - 2, 10],
      [W + S - 2, 12],
      [W + S - 4, 12],
    ],
  ]
  const bend = { skin: 'outer', angleDeg: 90, ro: 4, ri: 2, K: 0.326 }
  const right = { ...bend, line: { a: [W + arc / 2, 0.3], b: [W + arc / 2, H - 0.3], dir: [0, 1] } }
  const top = { ...bend, line: { a: [0.3, H + arc / 2], b: [W - 0.3, H + arc / 2], dir: [1, 0] } }
  assert.equal(blankOf(skin, [right, top], 2), null, 'no base, no blank')
  const blank = blankOf(skin, [right, top], 2, { base: [W / 2, H / 2] })
  const d = (Math.PI / 2) * (2 + 0.326 * 2) - arc
  const [outline, hole] = blank.loops
  const xs = outline.map((p) => p[0])
  const ys = outline.map((p) => p[1])
  near(Math.max(...xs) - Math.min(...xs), W + S + d, 1e-9, 'across the right side')
  near(Math.max(...ys) - Math.min(...ys), H + S + d, 1e-9, 'up the top side')
  // The base's corners stay; the right side's far edge moved right only, the top's up only.
  assert.deepEqual(outline[0], [0, 0])
  near(outline[2][0], W + S + d, 1e-9, 'right side, far edge')
  near(outline[2][1], 0, 1e-9, 'right side, not moved up')
  near(outline[5][1], H + S + d, 1e-9, 'top side, far edge')
  near(outline[5][0], W, 1e-9, 'top side, not moved across')
  near(hole[0][0], W + S - 4 + d, 1e-9, 'the hole on the right side moved with it')
  near(loopArea(hole), 4, 1e-9, 'and kept its size')
  near(blank.lines[0][0][0], W + arc / 2 + d / 2, 1e-9, 'right bend line')
  near(blank.lines[1][0][1], H + arc / 2 + d / 2, 1e-9, 'top bend line')
})

test('a bend line run out to the outline’s edges', () => {
  const outline = [
    [0, 0],
    [70, 0],
    [70, 50],
    [0, 50],
  ]
  assert.deepEqual(toEdges([[30, 1], [30, 49]], outline), [
    [30, 0],
    [30, 50],
  ])
  assert.deepEqual(toEdges([[30, 1], [30, 49]], []), [
    [30, 1],
    [30, 49],
  ])
})

test('the DXF: outline, openings, bend lines and their notes, read back', () => {
  const loops = [
    [
      [0, 0],
      [70, 0],
      [70, 50],
      [0, 50],
    ],
    [
      [10, 10],
      [12, 10],
      [12, 12],
    ],
  ]
  const dxf = flatDxf(loops, [{ a: [30, 0], b: [30, 50], up: false, angleDeg: 90, ri: 2 }])
  assert.match(dxf, /AC1009/)
  for (const layer of ['OUTLINE', 'OPENINGS', 'BEND', 'BEND_NOTES']) assert.match(dxf, new RegExp(`\\r\\n8\\r\\n${layer}\\r\\n`))
  assert.match(dxf, /DOWN 90%%d R2/)
  assert.equal((dxf.match(/\r\nPOLYLINE\r\n/g) ?? []).length, 2)
  assert.equal((dxf.match(/\r\nSEQEND\r\n/g) ?? []).length, 2)
  // The engine's own pattern DXF (LWPOLYLINEs, closed) read as loops; an open one left out.
  const engine = ['0', 'LWPOLYLINE', '8', 'edges', '90', '4', '70', '1', '10', '0', '20', '0', '10', '5', '20', '0', '10', '5', '20', '5', '10', '0', '20', '5', '0', 'LWPOLYLINE', '70', '0', '10', '0', '20', '0', '10', '1', '20', '1', '10', '2', '20', '2', '0', 'EOF'].join('\r\n')
  assert.deepEqual(dxfLoops(engine), [
    [
      [0, 0],
      [5, 0],
      [5, 5],
      [0, 5],
    ],
  ])
})

test('the flat pattern through the engine: laid out, its bend placed, the blank written beside the part', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flat-'))
  const outDir = path.join(dir, 'out')
  fs.mkdirSync(outDir)
  const calls = []
  const arc = (Math.PI / 2) * 4
  const lengthOut = 27 + arc + 37
  // The skin as the engine lays it out: x along the blank from the upright's end, y across it (the part's x + 25).
  const tryCall = async (tool, args) => {
    calls.push(tool)
    if (tool === 'mesh_flatten') {
      // The first seed lands in a hole: a skin of a few square millimetres.
      if (calls.filter((c) => c === 'mesh_flatten').length === 1) return { json: { pattern: { width: 2, height: 2, area: 3, holes: [] }, distortion: { flipped: 0 } } }
      return { json: { pattern: { width: lengthOut, height: 50, area: lengthOut * 50, holes: [{}] }, distortion: { lengthPercent: { mean: 0.3, max: 2.1 }, flipped: 0 } } }
    }
    if (tool === 'mesh_pattern_points') {
      const half = args.points.length / 2
      return { json: { points: args.points.map((p, i) => ({ uv: [27 + arc / 2 + (i < half ? 0 : 0.4), p[0] + 25], off: i < half ? 0.02 : 2 })) } }
    }
    if (tool === 'mesh_export_pattern') {
      const loop = [
        [0, 0],
        [lengthOut, 0],
        [lengthOut, 50],
        [0, 50],
      ]
      const body = loop.flatMap(([x, y]) => ['10', String(x), '20', String(y)])
      fs.writeFileSync(args.path, ['0', 'SECTION', '0', 'LWPOLYLINE', '8', 'edges', '90', '4', '70', '1', ...body, '0', 'ENDSEC', '0', 'EOF'].join('\r\n'))
      return { json: { written: args.path } }
    }
    return null
  }
  const f = await flatPattern({ tryCall, dir, outDir, file: 'part_flat.dxf', regions: L, t: 2 })
  assert.equal(f.file, 'part_flat.dxf')
  assert.ok(fs.existsSync(path.join(outDir, 'part_flat.dxf')))
  assert.deepEqual(calls, ['mesh_flatten', 'mesh_flatten', 'mesh_pattern_points', 'mesh_export_pattern'], 'the seed in a hole passed over')
  assert.equal(f.bends.length, 1)
  const [b] = f.bends
  assert.equal(b.skin, 'outer')
  assert.equal(b.up, false)
  assert.equal(b.K, 0.325)
  near(b.correction, (Math.PI / 2) * (2 + 0.65) - arc, 1e-3, 'correction')
  near(f.blank.size[0], 27 + 37 + (Math.PI / 2) * 2.65, 0.01, 'blank length')
  assert.match(flatWords(f), /^blank 68\.16 × 50 mm, from the outer skin's 70\.28 × 50; 1 bend \(90° down, inside R2, K 0\.325\); 1 hole; the layout stretched 0\.3 % on average, 2\.1 % at most$/)
  // The bend line in the file runs edge to edge.
  const text = fs.readFileSync(path.join(outDir, 'part_flat.dxf'), 'utf8')
  const line = text.match(/\r\nLINE\r\n8\r\nBEND\r\n10\r\n([\d.]+)\r\n20\r\n([\d.]+)\r\n30\r\n0\r\n11\r\n([\d.]+)\r\n21\r\n([\d.]+)\r\n/)
  assert.ok(line, 'a bend line')
  assert.deepEqual([Number(line[2]), Number(line[4])].sort((p, q) => p - q), [0, 50])
  near(Number(line[1]), 27 + (Math.PI / 4) * 2.65, 1e-3, 'where it folds')
  // A flat part: no bend, nothing asked of the engine.
  calls.length = 0
  const plate = await flatPattern({ tryCall, dir, outDir, file: 'plate_flat.dxf', regions: { ...L, rounds: [] }, t: 2 })
  assert.match(plate.refused, /no bend/)
  assert.deepEqual(calls, [])
  // No bend on the skin laid out: refused, nothing written, so the cutter's DXF is made instead (AUDIT-2026-11-30 V7).
  calls.length = 0
  const offSkin = async (tool, args) => (tool === 'mesh_pattern_points' ? { json: { points: args.points.map(() => ({ uv: null, off: 5 })) } } : tryCall(tool, args))
  const none = await flatPattern({ tryCall: offSkin, dir, outDir, file: 'none_flat.dxf', regions: L, t: 2 })
  assert.match(none.refused, /none of the 1 bend read off the scan could be placed/)
  assert.equal(none.file, undefined)
  assert.ok(!fs.existsSync(path.join(outDir, 'none_flat.dxf')))
  assert.ok(!calls.includes('mesh_export_pattern'))
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a flat pattern in words with no stretch from the engine: nothing said of it, never NaN (V7)', () => {
  const f = { bends: [{ skin: 'outer', angleDeg: 90, up: false, ri: 2, K: 0.325 }], pattern: { width: 70.28, height: 50, holes: 0 }, distortion: { mean: NaN, max: NaN }, blank: { size: [68.16, 50] } }
  const w = flatWords(f)
  assert.doesNotMatch(w, /NaN|stretched/)
  assert.match(w, /; 0 holes$/)
})

test('a K-factor set in Settings: kept from 0.1 to 0.5, anything else by the bend', () => {
  const kept = (v) => checkValues({ ...structuredClone(DEFAULTS), pipeline: { ...DEFAULTS.pipeline, kFactor: v } }).pipeline.kFactor
  assert.deepEqual([0.42, null, 0.05, 2, 'x'].map(kept).map((k) => (typeof k === 'number' ? k : null)), [0.42, null, null, null, null])
})
