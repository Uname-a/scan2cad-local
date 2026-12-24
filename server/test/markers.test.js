// SPDX-License-Identifier: AGPL-3.0-only
// MetroY marker dots: found on planes and curved faces, at both sizes, and
// nothing taken that is not a dot — a bump of a dot's height (O3: the Artec
// scans' cast surfaces), a disc of another size, a dot alone. Then taken off
// the scan in one cut and one fill, not two whole-mesh edits a dot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findMarkerDots, searchMarkerDots, dotVertices, removeMarkerDots, MIN_DOTS } from '../src/markers.js'

/** A seeded normal noise, so every run sees the same scan. */
function noise(seed = 1) {
  let s = seed
  const uni = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296
  return (sigma) => sigma * Math.sqrt(-2 * Math.log(uni())) * Math.cos(2 * Math.PI * uni())
}

/** A flat scan, step mm apart, with bumps: z = bump(x, y) + noise. */
function plane(bump = () => 0, { sigma = 0.008, half = 20, halfY = half, step = 0.25 } = {}) {
  const n = noise(7)
  const pos = []
  const nrm = []
  for (let x = -half; x <= half + 1e-9; x += step)
    for (let y = -halfY; y <= halfY + 1e-9; y += step) {
      pos.push(x, y, bump(x, y) + n(sigma))
      nrm.push(0, 0, 1)
    }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), count: pos.length / 3 }
}
const search = (scan, opts) => searchMarkerDots(scan.positions, scan.normals, scan.count, opts)

/** A disc of diameter d standing h proud at (cx, cy), its edge e wide. */
const disc =
  (cx, cy, d, h, e = 0.15) =>
  (x, y) => {
    const r = Math.hypot(x - cx, y - cy)
    return r <= d / 2 - e ? h : r <= d / 2 ? (h * (d / 2 - r)) / e : 0
  }
/** A bump: the height falling off smoothly from the middle, as on a cast face. */
const bump = (cx, cy, h, spread) => (x, y) => h * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * spread * spread))
const sum =
  (...fs) =>
  (x, y) =>
    fs.reduce((s, f) => s + f(x, y), 0)

/** A plate as a MetroY scan of a part sees it: four 6 mm dots and three 3 mm ones, at the real sizes. */
const SIX = [
  [-28, 15],
  [-8, -14],
  [14, 12],
  [30, -10],
]
const THREE = [
  [-20, -3],
  [3, 2],
  [22, 3],
]
const dotted = (opts) => plane(sum(...SIX.map(([x, y]) => disc(x, y, 6, 0.12)), ...THREE.map(([x, y]) => disc(x, y, 3, 0.08))), { half: 40, halfY: 25, ...opts })

test('a dotted plate at the real sizes: every dot found, where it is, and nothing else', () => {
  for (const [step, sigma, edge] of [
    [0.25, 0.008, 0.15],
    [0.5, 0.012, 0.4],
  ]) {
    const scan = plane(sum(...SIX.map(([x, y]) => disc(x, y, 6, 0.12, edge)), ...THREE.map(([x, y]) => disc(x, y, 3, 0.08, edge))), { half: 40, halfY: 25, step, sigma })
    const t0 = Date.now()
    const { dots, verdict } = search(scan)
    const ms = Date.now() - t0
    assert.equal(dots.length, 7, `${step} mm apart: ${verdict} ${JSON.stringify(dots)}`)
    for (const [d, at] of [
      [6, SIX],
      [3, THREE],
    ])
      for (const [x, y] of at) {
        const f = dots.find((k) => k.diameter === d && Math.hypot(k.center[0] - x, k.center[1] - y) < 0.3)
        assert.ok(f, `${d} mm dot at ${x}, ${y} (${step} mm apart)`)
        assert.ok(Math.abs(f.height - (d === 6 ? 0.12 : 0.08)) < 0.02, `its height ${f.height}`)
        assert.ok(Math.abs(f.measuredDiameter - d) < 0.5, `its rim ${f.measuredDiameter} mm across`)
      }
    assert.ok(ms < 15000, `${ms} ms for ${scan.count} points`)
  }
})

test('a dot on a curved face (a 25 mm radius cylinder) is found against the curve', () => {
  const R = 25
  const n = noise(3)
  const pos = []
  const nrm = []
  for (let a = -0.8; a <= 0.8; a += 0.25 / R)
    for (let y = -15; y <= 15; y += 0.25) {
      const along = a * R
      const r = Math.hypot(along - 2, y - 1)
      const h = r <= 2.85 ? 0.1 : r <= 3 ? (0.1 * (3 - r)) / 0.15 : 0
      const rr = R + h + n(0.008)
      pos.push(rr * Math.sin(a), y, rr * Math.cos(a))
      nrm.push(Math.sin(a), 0, Math.cos(a))
    }
  const scan = { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), count: pos.length / 3 }
  // One dot alone is not taken (dots come in numbers); asked to take one, it is this.
  assert.equal(search(scan).dots.length, 0)
  const dots = findMarkerDots(scan.positions, scan.normals, scan.count, { minDots: 1 })
  assert.equal(dots.length, 1, JSON.stringify(dots))
  assert.equal(dots[0].diameter, 6)
  assert.ok(Math.abs(dots[0].height - 0.1) < 0.02)
})

test('nothing that is not a dot is taken: a plain face, a strip, a boss, a dimple, a dot cut by the edge', () => {
  const none = (scan, what) => assert.equal(search(scan, { minDots: 1 }).dots.length, 0, what)
  none(plane(), 'plain noisy face')
  none(
    plane((x) => (Math.abs(x) < 3 ? 0.12 : 0)),
    'a raised strip 6 mm wide',
  )
  none(plane(disc(0, 0, 6, 1.5)), 'a 6 mm boss 1.5 mm tall is a feature')
  none(plane(disc(0, 0, 6, -0.12)), 'a dimple')
  none(plane(disc(19, 0, 6, 0.12)), 'a dot at the edge of the face, its ring broken')
})

test('bumps of a dot’s height are not dots, however many (O3: the Artec scans’ cast faces)', () => {
  // As the 21 on the gear, the compressor and the bracket: 0.06–0.5 mm high,
  // falling off over 2–4 mm with no flat top and no rim.
  const places = [
    [-28, 15],
    [-8, -14],
    [14, 12],
    [30, -10],
    [-20, -3],
    [3, 2],
  ]
  const shapes = [
    [0.12, 1.0],
    [0.2, 1.4],
    [0.25, 1.8],
    [0.1, 0.7],
    [0.3, 1.6],
    [0.15, 1.2],
  ]
  const scan = plane(sum(...places.map(([x, y], i) => bump(x, y, ...shapes[i]))), { half: 40, halfY: 25, sigma: 0.02 })
  const s = search(scan, { minDots: 1 })
  assert.equal(s.dots.length, 0, `${s.verdict}: ${JSON.stringify(s.dots)}`)
  // They pass the first look (a raised core over its ring), and the profile turns them down.
  assert.ok(s.candidates.length >= 4, `${s.candidates.length} looked at`)
  for (const c of s.candidates) assert.match(c.why, /rim|raised|flat/, JSON.stringify(c))
})

test('a flat disc of another size is not a dot: 4.5 mm and 9 mm', () => {
  const places = [
    [-25, 0],
    [0, 0],
    [25, 0],
  ]
  for (const d of [4.5, 9]) {
    const s = search(plane(sum(...places.map(([x, y]) => disc(x, y, d, 0.12))), { half: 40, halfY: 15 }))
    assert.equal(s.dots.length, 0, `${d} mm: ${JSON.stringify(s.dots)}`)
    if (d === 4.5) assert.ok(s.candidates.length === 3 && s.candidates.every((c) => /not 6 mm/.test(c.why)), JSON.stringify(s.candidates))
  }
})

test(`dots come in numbers: fewer than ${MIN_DOTS} of a size on the scan are left`, () => {
  const two = plane(sum(disc(-10, 0, 6, 0.12), disc(10, 0, 6, 0.12)), { half: 25, halfY: 12 })
  const s = search(two)
  assert.equal(s.dots.length, 0)
  assert.equal(s.candidates.length, 2)
  assert.match(s.candidates[0].why, /only 2 6 mm dots/)
  assert.match(s.verdict, /no marker dots/)
  assert.equal(search(two, { minDots: 2 }).dots.length, 2)
})

test('dotVertices: the points within a dot and a margin, facing its way, each once', () => {
  const scan = plane(disc(0, 0, 6, 0.12), { half: 8 })
  // A point under the dot facing the other way is not cut.
  scan.normals[3 * 0 + 2] = -1
  const dot = { center: [0, 0, 0.12], normal: [0, 0, 1], diameter: 6 }
  const v = dotVertices(scan.positions, scan.normals, scan.count, [dot, dot])
  assert.ok(v.length > 0)
  assert.equal(new Set(v).size, v.length)
  for (const i of v) assert.ok(Math.hypot(scan.positions[3 * i], scan.positions[3 * i + 1], scan.positions[3 * i + 2] - 0.12) <= 3.6 + 1e-6)
  let inside = 0
  for (let i = 0; i < scan.count; i++) if (Math.hypot(scan.positions[3 * i], scan.positions[3 * i + 1], scan.positions[3 * i + 2] - 0.12) <= 3.6) inside++
  assert.ok(v.length >= inside - 1, `${v.length} of ${inside}`)
})

/** A scan to hand removeMarkerDots: export_cloud writes it, the rest answers as the engine would. */
function fakeEngine(scan, { working = 'scan', vertices = scan.count, holes = 0, fail = [], rims = null } = {}) {
  const calls = []
  const tryCall = async (tool, args) => {
    calls.push({ tool, args })
    if (fail.includes(tool)) return null
    if (tool === 'export_cloud') {
      const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${scan.count}\nproperty float x\nproperty float y\nproperty float z\nproperty float nx\nproperty float ny\nproperty float nz\nend_header\n`
      const body = Buffer.alloc(24 * scan.count)
      for (let i = 0; i < scan.count; i++)
        for (let k = 0; k < 3; k++) {
          body.writeFloatLE(scan.positions[3 * i + k], 24 * i + 4 * k)
          body.writeFloatLE(scan.normals[3 * i + k], 24 * i + 12 + 4 * k)
        }
      fs.writeFileSync(args.path, Buffer.concat([Buffer.from(head), body]))
      return { json: {} }
    }
    if (tool === 'mesh_fill_holes_preview') return { json: { list: rims } }
    if (tool === 'mesh_inspect') return { json: { working, vertices, holes: { size: args.holeSize, holes } } }
    return { json: {} }
  }
  return { calls, tryCall, call: tryCall }
}

test('removeMarkerDots: every dot in one cut by its vertices and one fill — two edits, not two a dot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markers-'))
  try {
    const scan = dotted()
    const eng = fakeEngine(scan)
    const out = await removeMarkerDots({ dir, ...eng })
    assert.equal(out.found.length, 7)
    assert.equal(out.removed.length, 7)
    assert.ok(out.removed.every((r) => r.filled))
    const edits = eng.calls.filter((c) => c.tool === 'mesh_delete_marked' || c.tool === 'mesh_fill_holes')
    assert.deepEqual(
      edits.map((c) => c.tool),
      ['mesh_delete_marked', 'mesh_fill_holes'],
    )
    const cut = edits[0].args.region.vertices
    assert.ok(Array.isArray(cut) && cut.length > 7 * 50)
    for (const i of cut) assert.ok(i >= 0 && i < scan.count)
    assert.equal(edits[1].args.size, 10)
    assert.equal(edits[1].args.at, undefined)
    assert.ok(!fs.existsSync(path.join(dir, 'markers-scan.ply')), 'the exported points are not left behind')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('removeMarkerDots: the scan has holes of its own — the cuts\' own rims filled in one call, by number (GP25)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markers-'))
  try {
    const scan = dotted()
    const cuts = [...SIX.map(([x, y]) => [x, y, 7]), ...THREE.map(([x, y]) => [x, y, 4])].map(([x, y, across]) => ({ across, centre: [x + 0.2, y, 0] }))
    // Two holes of the scan's own: one far from every dot, one beside a dot; and the last dot's cut left no rim.
    const all = [{ across: 5, centre: [0, 22, 0] }, ...cuts.slice(0, 6), { across: 2, centre: [-28, 10.5, 0] }]
    const eng = fakeEngine(scan, { holes: 2, rims: all.map((r, i) => ({ number: i + 1, ...r })) })
    const out = await removeMarkerDots({ dir, ...eng })
    const fills = eng.calls.filter((c) => c.tool === 'mesh_fill_holes')
    assert.equal(fills.length, 1)
    assert.deepEqual([...fills[0].args.holes].sort((a, b) => a - b), [2, 3, 4, 5, 6, 7])
    const left = out.removed.filter((r) => !r.filled)
    assert.equal(left.length, 1)
    assert.ok(Math.hypot(left[0].center[0] - THREE[2][0], left[0].center[1] - THREE[2][1]) < 0.5)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('removeMarkerDots: a dot at a time where one cut or one fill would not be right', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markers-'))
  try {
    const scan = dotted()
    const tools = (eng) => eng.calls.map((c) => c.tool).filter((t) => t.startsWith('mesh_') && t !== 'mesh_inspect')
    // An edited copy numbers its vertices anew: a sphere a dot; no hole of that size before, one fill.
    let eng = fakeEngine(scan, { working: 'edited copy' })
    await removeMarkerDots({ dir, ...eng })
    assert.deepEqual(tools(eng), [...Array(7).fill('mesh_delete_marked'), 'mesh_fill_holes'])
    assert.ok(eng.calls.find((c) => c.tool === 'mesh_delete_marked').args.region.sphere)
    // The scan has holes that size of its own, and the engine lists no rims: a fill at each dot, to leave them open.
    eng = fakeEngine(scan, { holes: 2 })
    const out = await removeMarkerDots({ dir, ...eng })
    assert.deepEqual(tools(eng), ['mesh_delete_marked', 'mesh_fill_holes_preview', ...Array(7).fill('mesh_fill_holes')])
    assert.ok(eng.calls.filter((c) => c.tool === 'mesh_fill_holes').every((c) => c.args.at))
    assert.equal(out.removed.length, 7)
    // No dots: nothing but the export.
    eng = fakeEngine(plane(sum(bump(0, 0, 0.2, 1.4), bump(10, 5, 0.15, 1.2), bump(-10, -5, 0.25, 1.8))))
    const none = await removeMarkerDots({ dir, ...eng })
    assert.deepEqual(none.removed, [])
    assert.deepEqual(
      eng.calls.map((c) => c.tool),
      ['export_cloud'],
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
