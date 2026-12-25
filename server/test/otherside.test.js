// SPDX-License-Identifier: AGPL-3.0-only
// The side a scanner did not see brought across the mirror plane (src/cloud/otherside.js, CLEANUP.md K91): a side
// unseen is filled, a hole or a boss of one side alone is not given to the other.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { meshSettings, readState } from '../src/cloud/clean.js'
import { runClean } from '../src/cloud/cleanjobs.js'
import { reportHtml, reportOf } from '../src/cloud/cleanreport.js'
import { buildMesh } from '../src/cloud/meshing.js'
import { mirrorPlane, mirrorPlanes, otherSide, planeAsked, withOtherSide } from '../src/cloud/otherside.js'
import { rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, compile, cyl, diff, rng, sampleSurface, union } from '../bench/shapes.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-otherside-'))
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const PLANE = { point: [0, 0, 0], normal: [2, 0, 0] }
/** The part's surface as points (shuffled, as a scan read is), those unseen left out; noise along the normal, mm. */
function scan(part, { unseen = () => false, spacing = 0.5, noise = 0.02, normals = true } = {}) {
  const s = sampleSurface(part, spacing, 3)
  const r = rng(9)
  const order = [...s.points.keys()].filter((i) => !unseen(s.points[i], s.normals[i]))
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const positions = new Float32Array(3 * order.length)
  const N = new Float32Array(3 * order.length)
  order.forEach((i, k) => {
    const d = noise * (r() + r() - 1)
    for (let a = 0; a < 3; a++) {
      positions[3 * k + a] = s.points[i][a] + d * s.normals[i][a]
      N[3 * k + a] = s.normals[i][a]
    }
  })
  return { positions, count: order.length, ...(normals ? { normals: N } : {}) }
}
/** A block 60 × 30 × 20, a round boss on top at each end, the same on both sides of x = 0. */
const PART = union(box([-30, -15, 0], [30, 15, 20]), cyl('z', [-18, 0], 6, 20, 28), cyl('z', [18, 0], 6, 20, 28))
const worst = (F, r) => {
  let w = 0
  for (let i = 0; i < r.count; i++) w = Math.max(w, Math.abs(F(r.positions[3 * i], r.positions[3 * i + 1], r.positions[3 * i + 2])))
  return w
}

test('the end face and half of a side unseen are brought from the other end, on the part, facing out', () => {
  const unseen = (p, n) => n[0] > 0.9 || (n[1] > 0.9 && p[0] > 5)
  for (const normals of [true, false]) {
    const c = scan(PART, { unseen, normals })
    const r = otherSide(c, PLANE)
    const F = compile(PART)
    assert.ok(worst(F, r) < 0.1, `on the part: ${worst(F, r)} mm`)
    // As many as there are on the other end, less what lies at the rim by the scan's own.
    const there = scan(PART).count - c.count
    assert.ok(r.count > 0.85 * there && r.count < 1.1 * there, `${r.count} of ${there}`)
    assert.equal(Boolean(r.normals), normals)
    if (normals) for (let i = 0; i < r.count; i++) assert.ok(r.normals[3 * i] > 0.9 || r.normals[3 * i + 1] > 0.9 || r.normals[3 * i + 0] ** 2 + r.normals[3 * i + 1] ** 2 > 0.9)
    assert.deepEqual(r.left, { nothing: 0, mouths: 0 })
  }
})

test('nothing is brought to a part seen all round', () => {
  assert.equal(otherSide(scan(PART), PLANE).count, 0)
})

test('a hole of one side alone keeps open: through, blind, and in the side', () => {
  const holes = {
    through: cyl('z', [0, 0], 4, -1, 21),
    blind: cyl('z', [0, 0], 4, 8, 21),
  }
  for (const [name, h] of Object.entries(holes)) {
    // Off the middle, on the right alone.
    const at = { cyl: { ...h.cyl, at: [8, 8] } }
    const part = diff(union(box([-30, -15, 0], [30, 15, 20])), at)
    const r = otherSide(scan(part), PLANE)
    assert.equal(r.count, 0, `${name}: ${r.count} brought, ${JSON.stringify(r.left)}`)
    assert.ok(r.left.mouths + r.left.nothing >= 1, name)
  }
  const side = diff(box([-30, -15, 0], [30, 15, 20]), cyl('y', [14, 10], 5, 5, 16))
  // cyl's place across y is z, x
  const zx = diff(box([-30, -15, 0], [30, 15, 20]), cyl('y', [10, 14], 5, 5, 16))
  for (const part of [side, zx]) assert.equal(otherSide(scan(part), PLANE).count, 0)
})

test('a boss of one side alone is not given to the other, where the scan has the face it would stand on', () => {
  const part = union(box([-30, -15, 0], [30, 15, 20]), cyl('z', [18, 0], 6, 20, 28))
  const r = otherSide(scan(part), PLANE)
  assert.equal(r.count, 0, `${r.count} brought, ${JSON.stringify(r.left)}`)
})

test('beside a side unseen, a hole seen on this side still keeps open', () => {
  const part = diff(PART, cyl('z', [0, 10], 3, -1, 21), cyl('z', [8, -9], 3, 10, 21))
  const c = scan(part, { unseen: (p, n) => n[0] > 0.9 && p[0] > 29.9 })
  const r = otherSide(c, PLANE)
  assert.ok(r.patches === 1 && r.count > 0, JSON.stringify([r.count, r.patches, r.left]))
  let off = 0
  for (let i = 0; i < r.count; i++) if (r.positions[3 * i] < 29) off++
  assert.ok(off < 0.02 * r.count, `${off} of ${r.count} not of the end face`)
})

test('the plane: what is asked is checked, the engine\'s taken where the two sides agree, one picked kept where not', async () => {
  assert.equal(planeAsked(null), null)
  assert.deepEqual(planeAsked({ find: true, more: 1 }), { find: true })
  assert.deepEqual(planeAsked({ point: [1, 2, 3], normal: [0, 0, 4] }), { point: [1, 2, 3], normal: [0, 0, 1] })
  for (const bad of [{}, 'yes', { point: [1, 2], normal: [0, 0, 1] }, { point: [0, 0, 0], normal: [0, 0, 0] }]) assert.throws(() => planeAsked(bad), /The other side/)
  const engine = (symmetry, normal = [1, 0, 0]) => {
    const calls = []
    const call = async (tool, args) => {
      calls.push([tool, args.method, args.seed])
      return { json: args.method === 'plane-coords' ? { element: { id: 7 } } : { element: { id: 8, fit: { kind: 'plane', center: [0.1, 0, 0], normal } }, symmetry } }
    }
    return { call, calls }
  }
  const good = { rms: 0.03, matched: 80, sampled: 100 }
  const a = engine(good)
  assert.deepEqual(await mirrorPlane(a.call, { find: true }), { point: [0.1, 0, 0], normal: [1, 0, 0], rms: 0.03, matched: 0.8, from: 'found' })
  assert.deepEqual(a.calls, [['element_construct', 'plane-symmetry', undefined]])
  // Picked: the search begins there; it stands as picked where the search ends on another plane, or on none.
  const picked = { point: [0, 0, 0], normal: [0.999, 0.0447, 0] }
  const b = engine(good)
  assert.equal((await mirrorPlane(b.call, picked)).from, 'refined')
  assert.equal(b.calls[1][2], 7)
  assert.deepEqual(await mirrorPlane(engine(good, [0, 1, 0]).call, picked), { ...picked, from: 'picked' })
  assert.deepEqual(await mirrorPlane(engine({ rms: 0.4, matched: 80, sampled: 100 }).call, picked), { ...picked, from: 'picked' })
  // Not symmetric: said, and no plane.
  assert.match((await mirrorPlane(engine({ rms: 0.4, matched: 80, sampled: 100 }).call, { find: true })).error, /0\.400 mm off each other/)
  assert.match((await mirrorPlane(engine({ rms: 0.03, matched: 30, sampled: 100 }).call, { find: true })).error, /over 30 %/)
  assert.match((await mirrorPlane(async () => { throw new Error('no symmetry') }, { find: true })).error, /no symmetry/)
  await assert.rejects(mirrorPlane(async () => { throw new Error('gone') }, picked, { fatal: () => true }), /gone/)
})

test('a plane that slid along the faces beside it is put back in the middle, or not used', () => {
  // The end and the boss beside it unseen: nothing that looks along x is there on both sides.
  const c = scan(PART, { unseen: (p) => p[0] > 10 && (p[2] > 19.9 || p[0] > 29.9) })
  const slid = { point: [-1.65, 0, 0], normal: [1, 0, 0], rms: 0.01, from: 'found' }
  let wrote = null
  const r = withOtherSide(c, [slid], 'x.ply', (file, cloud) => (wrote = cloud))
  assert.equal(r.ends, true)
  assert.ok(Math.abs(r.point[0]) < 0.12, `${r.point[0]} mm off the middle`)
  const F = compile(PART)
  let w = 0
  for (let i = 0; i < wrote.count; i++) w = Math.max(w, Math.abs(F(wrote.positions[3 * i], wrote.positions[3 * i + 1], wrote.positions[3 * i + 2])))
  assert.ok(w < 0.35, `${w} mm`)
  // One picked is the person's word for it.
  const picked = { point: [0.2, 0, 0], normal: [1, 0, 0], from: 'picked' }
  assert.deepEqual(withOtherSide(c, [{ ...slid, from: 'refined', was: picked }], 'x.ply', () => {}).point, picked.point)
  // Both bosses seen, they say where it is: the engine's plane stands.
  const seen = withOtherSide(scan(PART, { unseen: (p) => p[0] > 29.9 }), [{ ...slid, point: [0.01, 0, 0] }], 'x.ply', () => {})
  assert.equal(seen.ends, undefined)
  assert.deepEqual(seen.point, [0.01, 0, 0])
  // A flat sheet's rim torn off at a slant says nothing across it.
  const sheet = scan(box([-30, -15, 0], [30, 15, 1]), { unseen: (p, n) => n[2] < 0.9 || p[0] > 12 + p[1] || p[0] < -20 + p[1] })
  const none = withOtherSide(sheet, [{ point: [5, 0, 0], normal: [1, 0, 0], from: 'found' }], 'x.ply', () => {})
  assert.match(none.error, /says where the middle of the part lies/)
  assert.equal(none.points, 0)
})

test('a part with two mirror planes: the one that has something to bring, not the one that fits best', async () => {
  const c = scan(PART, { unseen: (p, n) => n[0] > 0.9 && p[0] > 29.9 })
  // The engine's best is the plane both sides of which were scanned; begun on another, it stays there.
  let seed = null
  const call = async (tool, args) => {
    if (args.method === 'plane-coords') {
      seed = [args.params.nx, args.params.ny, args.params.nz]
      return { json: { element: { id: 7 } } }
    }
    const k = args.seed === undefined ? 1 : [0, 1, 2].reduce((a, b) => (Math.abs(seed[b]) > Math.abs(seed[a]) ? b : a))
    return { json: { element: { fit: { center: [0, 0, 0], normal: [0, 1, 2].map((a) => (a === k ? 1 : 0)) } }, symmetry: k === 2 ? { rms: 0.4, matched: 60, sampled: 100 } : { rms: 0.02, matched: 90, sampled: 100 } } }
  }
  const planes = await mirrorPlanes(call, { find: true }, c)
  assert.deepEqual(planes.map((p) => [p.normal, p.from]), [[[0, 1, 0], 'found'], [[1, 0, 0], 'found']])
  let wrote = null
  const r = withOtherSide(c, planes, 'x.ply', (file, cloud) => (wrote = cloud))
  assert.deepEqual(r.normal, [1, 0, 0])
  assert.ok(r.points > 1800 && wrote.count === c.count + r.points, String(r.points))
  // Not its own mirror image by the engine's best plane: not asked three times more.
  let asked = 0
  const none = await mirrorPlanes(async () => (asked++, { json: { element: { fit: { center: [0, 0, 0], normal: [0, 0, 1] } }, symmetry: { rms: 2.6, matched: 83, sampled: 100 } } }), { find: true }, c)
  assert.match(none[0].error, /2\.600 mm off each other over 83 %/)
  assert.equal(asked, 1)
  // Picked, no other is looked for.
  assert.equal((await mirrorPlanes(call, { point: [0, 0, 0], normal: [0, 1, 0] }, c)).length, 1)
})

test('a mesh with the underside from the top: made with it, counted, amber, said in the report; made again without', async () => {
  const dir = path.join(tmp, 'job')
  for (const d of ['input', 'out']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  writeCloudPly(path.join(dir, 'input', 'block.ply'), rawCloud(box([0, 0, 0], [20, 15, 6]), { spacing: 0.5, seed: 3, table: null }))
  await runClean({ dir, name: 'block' }, { log: () => {}, stage: () => {} })
  let opened = null
  // A stand-in engine: it finds no plane, so the one picked stands.
  const engine = {
    ensurePage: async () => {},
    async call(tool, args) {
      if (tool === 'scan_open') opened = args.path
      if (tool === 'mesh_export' || tool === 'export_stl') fs.copyFileSync(opened, args.path)
      if (tool === 'mesh_inspect') return { json: { triangles: 1000, vertices: 500, open: 0 } }
      if (tool === 'mesh_doctor') return { json: { faults: 0 } }
      return { json: {} }
    },
  }
  const make = async (otherSide) => {
    const s = meshSettings(readState(dir), { method: 'open', wanted: true, otherSide })
    const r = await buildMesh({ dir, name: 'block', mesh: s.mesh, engine, settings: { spacing: 0.5 }, log: () => {} })
    return { ...r, state: { ...s, mesh: { ...s.mesh, raw: r.raw, current: r.current } } }
  }
  const without = await make(null)
  assert.equal(without.current.otherSide, null)
  const r = await make({ point: [10, 7.5, 3], normal: [0, 0, 1] })
  assert.notEqual(r.raw.key, without.raw.key)
  assert.equal(r.current.otherSide.from, 'picked')
  assert.equal(r.current.otherSide.patches, 1)
  // 20 × 15 mm of 1,020 mm² in all, points half a millimetre apart.
  assert.ok(r.current.otherSide.points > 900 && r.current.otherSide.points < 1400, String(r.current.otherSide.points))
  assert.ok(r.current.area > without.current.area + 200, `${without.current.area} → ${r.current.area} mm²`)
  assert.ok(r.current.madeUp.share > 0.2 && r.current.madeUp.share < 0.35, String(r.current.madeUp.share))
  const report = reportOf(r.state, { name: 'block' })
  assert.equal(report.mesh.otherSide.points, r.current.otherSide.points)
  assert.match(reportHtml(report), /points brought from the part’s other side, across its mirror plane/)
  // Not symmetric by the engine, and none picked: made as the scan has it, and said.
  const none = await make({ find: true })
  assert.match(none.current.otherSide.error, /No mirror plane found/)
  assert.equal(none.current.area, without.current.area)
})
