// SPDX-License-Identifier: AGPL-3.0-only
// Studio's scan cut into regions, selected and corrected by hand (PARITY.md X3 to X5): segment.js, meshgraph.js, surfit.js,
// regionwork.js on bench scans, whose faces are known; and the regions kept beside a part (studioregions.js).

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { PARTS, makeScan } from '../bench/parts.js'
import { applyRot, rotationOf } from '../bench/shapes.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { packed, unpacked } from '../public/studio/labels.js'
import { RegionWork } from '../public/studio/regionwork.js'
import { ringOf, roundOf } from '../public/studio/surfit.js'
import { dropDraft, hasDraft, keepDraft, readStudioRegions, writeDraft } from '../src/studioregions.js'

const DEG = Math.PI / 180
const scans = new Map()
/** A bench part's scan as the window has it, and where its own axes lie in it. */
function scanOf(name) {
  if (!scans.has(name)) {
    const part = PARTS[name]
    const s = makeScan(part)
    const P = new Float32Array(3 * s.triangles.length)
    for (let i = 0; i < s.triangles.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = s.positions[3 * s.triangles[i] + k]
    scans.set(name, { P, R: rotationOf(part.pose.rotate), move: part.pose.move })
  }
  return scans.get(name)
}
const fresh = (name) => new RegionWork(pickMesh(scanOf(name).P.slice()))
const placed = (name, p) => applyRot(scanOf(name).R, p).map((v, i) => v + scanOf(name).move[i])
const angle = (a, b) => Math.acos(Math.min(1, Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)))) / DEG
const areaIn = (list, kinds) => list.regions.filter((r) => kinds.includes(r.kind)).reduce((s, r) => s + r.area, 0) / list.all

test('a plate is cut into its faces, and its bore and holes read to size', () => {
  const list = fresh('plate').segment({ fine: 0.5, T: 0.1 })
  assert.ok(areaIn(list, ['flat', 'round']) > 0.95, `${areaIn(list, ['flat', 'round'])}`)
  const top = list.regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0]
  assert.ok(angle(top.normal, applyRot(scanOf('plate').R, [0, 0, 1])) < 0.05)
  const rounds = list.regions.filter((r) => r.kind === 'round').sort((a, b) => b.r - a.r)
  assert.ok(Math.abs(rounds[0].r - 10) < 0.02 && !rounds[0].out, JSON.stringify(rounds[0]))
  assert.ok(rounds.slice(1, 5).every((r) => Math.abs(r.r - 3.3) < 0.03))
  // The bore meets the top at a crease of a right angle, an outer edge.
  const meet = top.near.find((m) => m.id === rounds[0].id)
  assert.ok(meet && Math.abs(meet.angleDeg - 90) < 6, JSON.stringify(meet))
})

test('a stepped shaft is steps turned about one axis', () => {
  const list = fresh('shaft').segment({ fine: 0.5, T: 0.1 })
  const run = list.runs.find((r) => r.kind === 'turned')
  assert.ok(run?.regions.length >= 3)
  assert.ok(angle(run.axis, applyRot(scanOf('shaft').R, [0, 0, 1])) < 0.1)
  const at = placed('shaft', [0, 0, 20])
  const w = at.map((v, i) => v - run.at[i])
  const h = w.reduce((t, v, i) => t + v * run.axis[i], 0)
  assert.ok(Math.hypot(...w.map((v, i) => v - h * run.axis[i])) < 0.02)
})

test('a moulded housing’s walls are pulled one way, with their draft', () => {
  const list = fresh('housing').segment({ fine: 0.5, T: 0.1 })
  const run = list.runs.filter((r) => r.kind === 'pulled').sort((a, b) => b.regions.length - a.regions.length)[0]
  assert.ok(run?.regions.length >= 4)
  assert.ok(angle(run.dir, applyRot(scanOf('housing').R, [0, 0, 1])) < 0.2, JSON.stringify(run))
  assert.ok(Math.abs(run.draftDeg - 1.5) < 0.1)
})

test('a flood takes the face clicked and stops at its creases; the wheel begins it again', () => {
  const w = fresh('bracket')
  const list = w.segment({ fine: 0.5, T: 0.1 })
  for (const face of list.regions.filter((r) => r.kind === 'flat' && r.area > 60)) {
    const got = w.select({ sel: { kind: 'flood', point: face.seed, deg: 5 } })
    assert.ok(got.area > 0.85 * face.area && got.area < 1.07 * face.area, `${got.area} of ${face.area}`)
  }
  w.select({ sel: { kind: 'none' } })
  const [a, b] = list.regions.filter((r) => r.kind === 'flat').sort((p, q) => q.area - p.area)
  const one = w.select({ how: 'add', sel: { kind: 'flood', point: a.seed, deg: 5 } })
  const two = w.select({ how: 'add', sel: { kind: 'flood', point: b.seed, deg: 0.01 } })
  const three = w.select({ how: 'add', again: true, sel: { kind: 'flood', point: b.seed, deg: 5 } })
  const none = w.select({ how: 'add', again: true, sel: { kind: 'flood', point: b.seed, deg: 0.01 } })
  assert.ok(one.count < two.count && two.count < three.count)
  assert.equal(none.count, two.count)
  assert.ok(w.select({ how: 'remove', sel: { kind: 'flood', point: a.seed, deg: 5 } }).count < two.count)
})

test('regions corrected by hand: split, merged, set, kept through another cut, undone', () => {
  const w = fresh('plate')
  const first = w.segment({ fine: 0.5, T: 0.1 })
  const top = first.regions.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)[0]
  const label = w.label.slice()
  assert.equal(w.edit({ do: 'new' }).why, 'none')
  // A patch of the top split off it by the selection.
  w.select({ sel: { kind: 'sphere', centre: top.seed, radius: 4 } })
  const cut = w.edit({ do: 'split', id: top.id })
  const patch = cut.regions.find((r) => r.id === cut.id)
  assert.ok(patch.own && patch.kind === 'flat' && Math.abs(patch.area - Math.PI * 16) < 8)
  assert.equal(cut.regions.length, first.regions.length + 1)
  // Cut again, the two corrected stay as they are.
  const again = w.segment({ fine: 0.4 })
  assert.equal(again.regions.find((r) => r.id === patch.id).triangles, patch.triangles)
  const set = w.edit({ do: 'kind', id: patch.id, kind: 'free' })
  assert.equal(set.regions.find((r) => r.id === patch.id).kind, 'free')
  const one = w.edit({ do: 'merge', ids: [patch.id, top.id] })
  assert.equal(one.id, top.id)
  assert.equal(one.regions.find((r) => r.id === top.id).triangles, top.triangles)
  for (let i = 0; i < 4; i++) w.undo()
  assert.deepEqual(w.label, label)
  assert.equal(w.list().undo, 1)
  for (let i = 0; i < 4; i++) w.redo()
  assert.equal(w.list().regions.find((r) => r.id === top.id).triangles, top.triangles)
  assert.equal(w.redo(), null)
})

/** The part seen along a direction of its own, as the page gives a camera: a square of so many mm round a place. */
function seenAlong(look, up, at, half) {
  const unit = (v) => v.map((x) => x / Math.hypot(...v))
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const z = unit(look).map((v) => -v)
  const x = unit(cross(up, z))
  const y = cross(z, x)
  const dot = (a) => a[0] * at[0] + a[1] * at[1] + a[2] * at[2]
  return { matrix: [x[0] / half, y[0] / half, -z[0] / 500, 0, x[1] / half, y[1] / half, -z[1] / 500, 0, x[2] / half, y[2] / half, -z[2] / 500, 0, -dot(x) / half, -dot(y) / half, dot(z) / 500, 1], viewport: [800, 800] }
}

test('the engine’s numbers of what is selected: found by the places themselves, in whatever order the engine has them', () => {
  // A sheet of 6 × 6 squares, two triangles each.
  const at = (i, j) => [i - 3, j - 3, 0.1 * i * j]
  const mesh = pickMesh(Float32Array.from(Array.from({ length: 36 }, (_, n) => [n % 6, Math.floor(n / 6)]).flatMap(([i, j]) => [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]).flat()))
  const work = new RegionWork(mesh)
  const places = [...new Map(Array.from({ length: mesh.positions.length / 3 }, (_, i) => [...mesh.positions.subarray(3 * i, 3 * i + 3)].map((v) => v + 0)).map((p) => [p.join(), p])).values()].reverse()
  // The engine may write a zero with its sign.
  const cloud = Float32Array.from(places.flat(), (v) => (v === 0 ? -0 : v))
  work.mask.fill(0)
  work.mask[3] = work.mask[8] = 1
  const got = work.vertices(null, cloud)
  const of = (t) => [0, 1, 2].map((k) => [...mesh.positions.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3)].map((v) => v + 0).join())
  assert.deepEqual(got.map((v) => places[v].join()), [...new Set([...of(3), ...of(8)])])
  work.mask.fill(1)
  assert.equal(work.vertices(null, cloud, 10).length, 10)
  assert.equal(new Set(work.vertices(null, cloud, 1e6)).size, places.length)
  // A place the engine does not have is left out.
  assert.equal(work.vertices(null, cloud.subarray(0, 30), 1e6).length, 10)
})

test('a region is split along a line drawn over it, only where the line goes', () => {
  const w = fresh('shaft')
  const list = w.segment({ fine: 0.5, T: 0.1 })
  const step = list.regions.filter((r) => r.kind === 'round').sort((a, b) => b.area - a.area)[0]
  const side = [0, 1, 2].map((k) => (step.axis[(k + 1) % 3] || 0) - (step.axis[(k + 2) % 3] || 0))
  const across = seenAlong(side, step.axis, step.seed, 60)
  // Across the shaft: the line reads the step's height, up the axis from the seed's.
  const cut = w.edit({ do: 'split', id: step.id, line: { points: [[-1, 0.02], [1, 0.02]], ...across } })
  const two = [cut.id, step.id].map((id) => cut.regions.find((r) => r.id === id))
  assert.equal(cut.regions.length, list.regions.length + 1)
  assert.ok(two.every((r) => r.own && r.kind === 'round' && Math.abs(r.r - step.r) < 0.05), JSON.stringify(two))
  assert.ok(Math.abs(two[0].area + two[1].area - step.area) < 1e-6 && two[0].area <= two[1].area)
  // Each on its own side of the height drawn, 1.2 mm up the axis from the seed.
  const up = (t) => [0, 1, 2].reduce((s, k) => s + (w.sheet.at[3 * t + k] - step.seed[k]) * step.axis[k], 0)
  const ways = [cut.id, step.id].map((id) => new Set([...w.label.keys()].filter((t) => w.label[t] === id).map((t) => up(t) > 1.2)))
  assert.ok(ways[0].size === 1 && ways[1].size === 1 && [...ways[0]][0] !== [...ways[1]][0])
  w.undo()
  // One that stops short of its edge is carried on; one beside the region parts nothing.
  const short = w.edit({ do: 'split', id: step.id, line: { points: [[-0.05, 0.02], [0.05, 0.02]], ...across } })
  assert.equal(short.regions.find((r) => r.id === short.id).triangles, two[0].triangles)
  w.undo()
  assert.equal(w.edit({ do: 'split', id: step.id, line: { points: [[-1, 0.99], [1, 0.995]], ...across } }).why, 'beside')
  assert.equal(w.list().regions.length, list.regions.length)
})

test('regions kept beside the part: a draft until it is updated, and taken up only by the mesh they are of', async () => {
  const w = fresh('bracket')
  w.segment({ fine: 0.5, T: 0.1 })
  const big = w.list().regions.sort((a, b) => b.area - a.area)[0]
  w.edit({ do: 'name', id: big.id, name: 'Base' })
  w.edit({ do: 'grow', id: big.id })
  const pose = { r: [0, -1, 0, 1, 0, 0, 0, 0, 1], t: [5, 0, 0] }
  const doc = { ...w.kept(), labels: await packed(w.label), corrected: w.corrected(pose) }
  assert.equal(doc.corrected.length, 1)
  // In the scan file's own axes: turned back and moved back.
  const c = doc.corrected[0]
  const [x, y] = w.list().regions.find((r) => r.id === big.id).at
  assert.ok(Math.abs(c.at[0] - y) < 1e-4 && Math.abs(c.at[1] - (5 - x)) < 1e-4)

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-regions-'))
  assert.equal(readStudioRegions(dir), null)
  assert.throws(() => writeDraft(dir, { key: 'a' }), /regions are/)
  writeDraft(dir, doc)
  assert.ok(hasDraft(dir))
  keepDraft(dir)
  assert.ok(!hasDraft(dir))
  writeDraft(dir, { ...doc, regions: [], labels: 'x' })
  dropDraft(dir)
  const had = readStudioRegions(dir)
  const other = fresh('bracket')
  assert.ok(other.take(had, await unpacked(had.labels)))
  assert.deepEqual(other.label, w.label)
  assert.equal(other.list().regions.find((r) => r.id === big.id).name, 'Base')
  assert.ok(!fresh('plate').take(had, await unpacked(had.labels)))
  fs.rmSync(dir, { recursive: true })
})

test('a cylinder, a cone and a ring are found from a patch of them with noise on it', () => {
  const axis = [0.36, 0.48, 0.8]
  const u = [0.8, -0.6, 0]
  const v = [axis[1] * u[2] - axis[2] * u[1], axis[2] * u[0] - axis[0] * u[2], axis[0] * u[1] - axis[1] * u[0]]
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02
  /** Places on a third of the turn: (a, h) gives how far out, how far along, and the normal's shares out and along. */
  const patch = (at) => {
    const [P, N] = [[], []]
    for (let i = 0; i < 20; i++)
      for (let j = 0; j < 20; j++) {
        const a = (i / 19) * (2 * Math.PI) / 3
        const { rho, h, out, up } = at(j / 19)
        const n = [0, 1, 2].map((k) => out * (Math.cos(a) * u[k] + Math.sin(a) * v[k]) + up * axis[k])
        const e = noise()
        for (let k = 0; k < 3; k++) P.push(5 + rho * (Math.cos(a) * u[k] + Math.sin(a) * v[k]) + h * axis[k] + e * n[k])
        N.push(...n)
      }
    return [Float64Array.from(P), Float64Array.from(N)]
  }
  const near = (x, y, by, what) => assert.ok(Math.abs(x - y) < by, `${what}: ${x} for ${y}`)
  const round = roundOf(...patch((t) => ({ rho: 12, h: 10 * t, out: 1, up: 0 })))
  near(round.r, 12, 0.02, 'cylinder')
  near(angle(round.axis, axis), 0, 0.1, 'its axis')
  const k = 15 * DEG
  const cone = roundOf(...patch((t) => ({ rho: 8 + 10 * t * Math.tan(k), h: 10 * t, out: Math.cos(k), up: -Math.sin(k) })), { cone: true })
  near(cone.halfAngle, 15, 0.15, 'cone')
  near(angle(cone.axis, axis), 0, 0.15, 'its axis')
  const ring = ringOf(...patch((t) => ({ rho: 20 + 3 * Math.cos(1.5 * t), h: 3 * Math.sin(1.5 * t), out: Math.cos(1.5 * t), up: Math.sin(1.5 * t) })))
  near(ring.R, 20, 0.05, 'ring')
  near(ring.r, 3, 0.05, 'its tube')
  near(angle(ring.axis, axis), 0, 0.15, 'its axis')
})

test('the regions in a window drawn over the view: seen in it, or all of them in it', () => {
  const w = fresh('plate')
  const { regions } = w.segment({ fine: 0.5 })
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const unit = (a) => a.map((v) => v / Math.hypot(...a))
  const { positions: P } = w.mesh
  const mid = [0, 1, 2].map((k) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (let i = k; i < P.length; i += 3) (lo = Math.min(lo, P[i])), (hi = Math.max(hi, P[i]))
    return (lo + hi) / 2
  })
  // Looked at square to the largest face, from outside, without perspective: 100 mm to the half view.
  const top = regions.filter((r) => r.kind === 'flat').reduce((a, b) => (a.area > b.area ? a : b))
  const z = top.normal
  const x = unit(cross(Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], z))
  const y = cross(z, x)
  const rows = [x, y, z.map((v) => -v)].map((d) => [...d.map((v) => v / 100), -d.reduce((s, v, i) => s + v * mid[i], 0) / 100])
  const sel = (points) => ({ kind: 'screen', shape: 'rect', points, matrix: Array.from({ length: 16 }, (_, i) => (rows[i % 4] ?? [0, 0, 0, 1])[Math.floor(i / 4)]), viewport: [800, 800] })
  const all = w.within(sel([[-1, -1], [1, 1]]), true)
  assert.ok(all.includes(top.id), 'the face looked at')
  // Its underside is not seen, however far the window goes.
  const under = regions.find((r) => r.kind === 'flat' && r.normal.reduce((s, v, i) => s + v * z[i], 0) < -0.99)
  assert.ok(!under || !all.includes(under.id), 'nothing from behind')
  const [u, v] = [x, y].map((d) => d.reduce((s, c, i) => s + c * (top.seed[i] - mid[i]), 0) / 100)
  const small = sel([[u - 0.02, v - 0.02], [u + 0.02, v + 0.02]])
  assert.deepEqual(w.within(small, true), [], 'a corner of a face is not the face')
  assert.ok(w.within(small, false).includes(top.id), 'but it is touched')
})

test('a large mesh is cut roughly at first: colours alone, and a cut overtaken by the next comes to nothing', async () => {
  const work = fresh('housing')
  assert.ok(work.large && !fresh('plate').large)
  const list = work.segment({ fine: 0.5, T: 0.1 })
  const label = work.label.slice()
  assert.ok(work.glance({ fine: 0.8, T: 0.1 }, {}))
  assert.deepEqual(work.label, label)
  let turns = 0
  assert.equal(await work.segmentUnless(() => ++turns > 2, { fine: 0.8, T: 0.1 }), null)
  assert.deepEqual(work.label, label)
  // In slices it comes to the same as at once.
  const again = await work.segmentUnless(() => false, { fine: 0.5, T: 0.1 })
  assert.deepEqual(work.label, label)
  assert.equal(again.regions.length, list.regions.length)
})

test('a side of an edge to be sharpened: the flat face alone, what a flood took of the rounding left out; a round wall whole (PARITY.md X35)', () => {
  // A flat face 10 wide that goes over into a quarter round of 2, in ten steps.
  const at = [...Array.from({ length: 11 }, (_, i) => [i, 0]), ...Array.from({ length: 10 }, (_, i) => ((i + 1) * Math.PI) / 20).map((a) => [10 + 2 * Math.sin(a), 2 * Math.cos(a) - 2])]
  const P = []
  for (let i = 0; i + 1 < at.length; i++) for (let y = 0; y < 10; y++) {
    const [a, b, c, d] = [[at[i], y], [at[i + 1], y], [at[i + 1], y + 1], [at[i], y + 1]].map(([[x, z], v]) => [x, v, z])
    P.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  const work = new RegionWork(pickMesh(Float32Array.from(P)))
  const cloud = Float32Array.from(at.flatMap(([x, z]) => Array.from({ length: 11 }, (_, y) => [x, y, z]).flat()))
  const widest = (vertices) => Math.max(...vertices.map((v) => cloud[3 * v]))
  work.mask.fill(1)
  assert.equal(work.vertices(null, cloud, 1e9).length, 21 * 11)
  assert.ok(widest(work.vertices(null, cloud, 1e9, true)) < 10.4)
  // The quarter round alone is no flat face.
  for (let t = 0; t < 200; t++) work.mask[t] = 0
  assert.equal(work.vertices(null, cloud, 1e9, true).length, 11 * 11)
})

test('regions over an edit of the scan’s mesh: the same triangles moved keep them; with some gone the others do; another part’s are refused (PARITY.md X34)', () => {
  const P = scanOf('plate').P
  const before = fresh('plate')
  const list = before.segment({ fine: 0.5, T: 0.1 })
  const had = { meta: before.kept(), labels: before.label.slice(), P: P.slice() }

  // Smoothed: every triangle still there, moved a little.
  const smoothed = new RegionWork(pickMesh(P.map((v, i) => v + 0.01 * Math.sin(i))))
  assert.equal(smoothed.carry(had), true)
  assert.deepEqual(smoothed.label, before.label)
  assert.deepEqual(smoothed.list().regions.map((r) => r.id), list.regions.map((r) => r.id))

  // As the engine lays them after an edit: moved, and in another order.
  const n = P.length / 9
  const mixed = Array.from({ length: n }, (_, i) => (i * 7919) % n)
  assert.equal(new Set(mixed).size, n)
  const turned = new RegionWork(pickMesh(Float32Array.from(mixed.flatMap((i) => [...P.subarray(9 * i, 9 * i + 9)]))))
  assert.equal(turned.take(had.meta, had.labels), false, 'not by the number alone')
  assert.equal(turned.carry(had), true)
  assert.deepEqual([...turned.label], mixed.map((i) => before.label[i]))
  // And opened again, by the middles kept.
  const again = new RegionWork(pickMesh(Float32Array.from(mixed.flatMap((i) => [...P.subarray(9 * i, 9 * i + 9)]))))
  assert.equal(again.carry({ meta: had.meta, labels: had.labels, middles: Float32Array.from(before.middles(null), (v) => v / 100) }), true)
  const right = mixed.filter((i, k) => again.label[k] === before.label[i]).length
  assert.ok(right > 0.999 * n, `${right} of ${n}`)

  // One triangle in ten taken out: each left has the region it had.
  const kept = Array.from({ length: P.length / 9 }, (_, i) => i).filter((i) => i % 10)
  const cut = new RegionWork(pickMesh(Float32Array.from(kept.flatMap((i) => [...P.subarray(9 * i, 9 * i + 9)]))))
  assert.equal(cut.carry(had), true)
  const same = kept.filter((i, k) => cut.label[k] === before.label[i]).length
  assert.ok(same > 0.999 * kept.length, `${same} of ${kept.length}`)

  assert.equal(fresh('shaft').carry(had), false)

  // None left after an edit: kept as none, and of this mesh as it is opened again.
  const none = JSON.parse(JSON.stringify(new RegionWork(pickMesh(P)).kept()))
  assert.deepEqual(none.regions, [])
  const bare = new RegionWork(pickMesh(P))
  assert.equal(bare.take(none, new Int32Array(P.length / 9)), true)
  assert.deepEqual(bare.list().regions, [])
})
