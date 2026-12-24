// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { boreEnds, fillScanHoles } from '../src/holes.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { makeScan } from '../bench/parts.js'

const cloudOf = (pts) => ({ positions: Float32Array.from(pts.flatMap((p) => p[0])), normals: Float32Array.from(pts.flatMap((p) => p[1])), count: pts.length })

test('a bore\'s wall round a hole is a bore end; a face round a hole is not', () => {
  const wall = []
  for (let z = 0; z <= 6; z += 0.25) for (let a = 0; a < 64; a++) {
    const t = (a / 64) * 2 * Math.PI
    wall.push([[3.3 * Math.cos(t), 3.3 * Math.sin(t), z], [-Math.cos(t), -Math.sin(t), 0]])
  }
  const face = []
  for (let x = -10; x <= 10; x += 0.3) for (let y = -10; y <= 10; y += 0.3) if (Math.hypot(x, y) > 3) face.push([[x, y, 0], [0, 0, 1]])
  const [b] = boreEnds([[0, 0, 0]], cloudOf(wall))
  assert.equal(b.bore, true)
  assert.ok(Math.abs(b.radius - 3.3) < 0.05)
  const [f] = boreEnds([[0, 0, 0]], cloudOf(face))
  assert.equal(f.bore, false)
  assert.ok(f.radial < 0.1)
  // A pin-prick on a face, or a hole with no scan near: filled.
  assert.equal(boreEnds([[50, 50, 50]], cloudOf(face))[0].bore, false)
})

test('a wide hole in a dense scan: its rim read, no stack overflow (AUDIT-2026-11-30 V9)', () => {
  // 400,000 points on a face round a hole of radius 10, all within the 15 mm searched: once spread into Math.min, past what a call takes.
  const count = 400000
  const positions = new Float32Array(3 * count)
  const normals = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) {
    const t = (i * 2.399963) % (2 * Math.PI)
    const r = 10 + (4.9 * i) / count
    positions[3 * i] = r * Math.cos(t)
    positions[3 * i + 1] = r * Math.sin(t)
    normals[3 * i + 2] = 1
  }
  const [h] = boreEnds([[0, 0, 0]], { positions, normals, count })
  assert.ok(Math.abs(h.radius - 10) < 0.01, `radius ${h.radius}`)
  assert.equal(h.bore, false)
})

test('a hole in a shaft\'s side is not taken for a bore end', () => {
  const side = []
  for (let z = -10; z <= 10; z += 0.25) for (let a = 0; a < 200; a++) {
    const t = (a / 200) * 2 * Math.PI
    const p = [10 * Math.cos(t), 10 * Math.sin(t), z]
    if (Math.hypot(p[0] - 10, p[1], p[2]) > 2) side.push([p, [Math.cos(t), Math.sin(t), 0]])
  }
  assert.equal(boreEnds([[10, 0, 0]], cloudOf(side))[0].bore, false)
})

test('on a made scan of a plate stood on the table: its holes\' ends are bores, a missing patch is not', () => {
  const def = {
    part: diff(box([-20, -12, 0], [20, 12, 5]), cyl('z', [-12, 0, 0], 3.3, -1, 6), cyl('z', [12, 0, 0], 3.3, -1, 6)),
    bounds: [[-20, -12, 0], [20, 12, 5]],
    cell: 0.3,
    hidden: [{ normal: [0, 0, -1], minDot: 0.9 }, { box: { min: [0, 3, 4.9], max: [4, 7, 5.1] } }],
    markers: [],
    pose: { rotate: [0, 0, 0], move: [0, 0, 0] },
    seed: 5,
  }
  const s = makeScan(def)
  const ends = boreEnds([[-12, 0, 0], [12, 0, 0], [2, 5, 5]], { positions: s.positions, normals: s.normals, count: s.positions.length / 3 })
  assert.deepEqual(ends.map((e) => e.bore), [true, true, false])
})

test('filling: every hole at once when none is known to be a bore end, nothing when there are none', async () => {
  const calls = []
  const answers = { mesh_inspect: { holes: { holes: 2, centres: [[0, 0, 0], [9, 9, 9]] } } }
  const tryCall = async (name, args) => {
    calls.push([name, args])
    return name in answers ? { json: answers[name] } : { json: {} }
  }
  // No cloud exported (the file is never written): every hole filled at once.
  const r = await fillScanHoles({ dir: '.', size: 8, tryCall })
  assert.equal(r.filled, 2)
  assert.deepEqual(calls.filter((c) => c[0] === 'mesh_fill_holes').map((c) => c[1]), [{ size: 8, patch: 'curved' }])
  answers.mesh_inspect = { holes: { holes: 0, centres: [] } }
  assert.equal(await fillScanHoles({ dir: '.', size: 8, tryCall }), null)
})

test('an engine that lists every hole by its number: all but the bores\' ends in one call', async () => {
  const def = {
    part: diff(box([-20, -12, 0], [20, 12, 5]), cyl('z', [-12, 0, 0], 3.3, -1, 6)),
    bounds: [[-20, -12, 0], [20, 12, 5]],
    cell: 0.4,
    hidden: [{ normal: [0, 0, -1], minDot: 0.9 }],
    markers: [],
    pose: { rotate: [0, 0, 0], move: [0, 0, 0] },
    seed: 5,
  }
  const scan = makeScan(def)
  const n = scan.positions.length / 3
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-holes-'))
  const rims = Array.from({ length: 270 }, (_, i) => ({ number: i + 1, centre: [-18 + (i % 30) * 1.2, 4 + Math.floor(i / 30), 5], fill: true }))
  rims.push({ number: 271, centre: [-12, 0, 0], fill: true }, { number: 272, centre: [0, 0, 0], fill: false })
  const calls = []
  const said = []
  let whole = true
  const tryCall = async (name, args) => {
    calls.push([name, args])
    if (name === 'mesh_fill_holes_preview') return { json: { list: rims } }
    if (name === 'mesh_inspect') return { json: { holes: { holes: 0, centres: [] } } }
    if (name === 'mesh_fill_holes') return whole ? { json: {} } : null
    if (name === 'export_cloud') {
      const rows = Array.from({ length: n }, (_, i) => [...scan.positions.slice(3 * i, 3 * i + 3), ...scan.normals.slice(3 * i, 3 * i + 3)].join(' '))
      fs.writeFileSync(args.path, `ply\nformat ascii 1.0\nelement vertex ${n}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((k) => `property float ${k}`).join('\n')}\nend_header\n${rows.join('\n')}\n`)
    }
    return { json: {} }
  }
  try {
    const r = await fillScanHoles({ dir, size: 8, tryCall, log: (x) => said.push(x) })
    const fills = calls.filter((c) => c[0] === 'mesh_fill_holes')
    assert.equal(fills.length, 1)
    assert.deepEqual(fills[0][1].holes, Array.from({ length: 270 }, (_, i) => i + 1), 'neither the bore nor the wide opening')
    assert.deepEqual([r.holes, r.filled, r.bores.length], [271, 270, 1])
    assert.match(said[1], /271 under 8 mm in the scan, filling 270 of them in one go/)
    // Refused as a whole, the way of an engine without the list.
    whole = false
    assert.equal(await fillScanHoles({ dir, size: 8, tryCall, log: (x) => said.push(x) }), null)
    assert.ok(calls.some((c) => c[0] === 'mesh_inspect'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('filling beside bores: the holes narrower than any bore in one call, the bores left open, the rest one by one (D22)', async () => {
  // A plate with two Ø6.6 bores whose ends were not scanned, and a scan with many holes about.
  const def = {
    part: diff(box([-20, -12, 0], [20, 12, 5]), cyl('z', [-12, 0, 0], 3.3, -1, 6), cyl('z', [12, 0, 0], 3.3, -1, 6)),
    bounds: [[-20, -12, 0], [20, 12, 5]],
    cell: 0.4,
    hidden: [{ normal: [0, 0, -1], minDot: 0.9 }],
    markers: [],
    pose: { rotate: [0, 0, 0], move: [0, 0, 0] },
    seed: 5,
  }
  const scan = makeScan(def)
  const n = scan.positions.length / 3
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-holes-'))
  /** An engine that keeps its holes: it lists 40, and fills those under a size, or the one nearest a point. */
  const run = async (others) => {
    let open = [...others, { at: [-12, 0, 0], span: 6.6, bore: true }, { at: [12, 0, 0], span: 6.6, bore: true }]
    const fills = []
    const tryCall = async (name, args) => {
      if (name === 'export_cloud') {
        const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((k) => `property float ${k}`).join('\n')}\nend_header\n`
        const body = Buffer.alloc(n * 24)
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
          body.writeFloatLE(scan.positions[3 * i + k], 24 * i + 4 * k)
          body.writeFloatLE(scan.normals[3 * i + k], 24 * i + 12 + 4 * k)
        }
        fs.writeFileSync(args.path, Buffer.concat([Buffer.from(head), body]))
        return { json: {} }
      }
      if (name === 'mesh_inspect') {
        const under = open.filter((h) => h.span < args.holeSize)
        return { json: { holes: { holes: under.length, centres: under.slice(0, 40).map((h) => h.at) } } }
      }
      if (name === 'mesh_fill_holes') {
        fills.push(args)
        if (args.at) {
          const d = (h) => Math.hypot(...h.at.map((v, k) => v - args.at[k]))
          const near = open.reduce((a, b) => (d(b) < d(a) ? b : a))
          open = open.filter((h) => h !== near)
        } else open = open.filter((h) => !(h.span < args.size))
      }
      return { json: {} }
    }
    const r = await fillScanHoles({ dir, size: 8, tryCall })
    return { r, fills, open }
  }
  try {
    // Thirty small ones and one wide: two calls for all but the wide one.
    const small = Array.from({ length: 30 }, (_, i) => ({ at: [-18 + i * 1.2, 8, 5], span: i % 3 ? 2 : 1 }))
    const a = await run([...small, { at: [0, -8, 5], span: 7 }])
    assert.deepEqual(a.open.map((h) => h.bore), [true, true], 'the bores, and only they, are open')
    assert.equal(a.r.filled, 31)
    assert.equal(a.r.bores.length, 2)
    assert.equal(a.fills.length, 3, JSON.stringify(a.fills))
    assert.deepEqual(a.fills.map((f) => Boolean(f.at)), [false, false, true])
    assert.ok(a.fills[1].size > 5 && a.fills[1].size < 6.6)
    // More holes than the engine lists, the bores among those it does not: none of them capped.
    const b = await run([...small, ...Array.from({ length: 30 }, (_, i) => ({ at: [-18 + i * 1.2, -8, 5], span: 3 }))])
    assert.equal(b.open.filter((h) => h.bore).length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
