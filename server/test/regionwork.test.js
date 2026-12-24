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
import { pickMesh } from '../public/clean/meshpick.js'
import { packed, unpacked } from '../public/studio/labels.js'
import { RegionWork } from '../public/studio/regionwork.js'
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
