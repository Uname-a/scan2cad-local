// SPDX-License-Identifier: AGPL-3.0-only
// The regions corrected in Studio, read by a run (PARITY.md X4; handfaces.js):
// nothing changed where none is, a corrected one in place of what the run read
// there, wherever the run lays the part and in whatever units.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { PARTS, makeScan } from '../bench/parts.js'
import { pickMesh } from '../public/mesh/meshpick.js'
import { RegionWork } from '../public/studio/regionwork.js'
import { correctedByHand, fellByHand, withCorrected } from '../src/handfaces.js'
import { keepDraft, writeDraft } from '../src/studioregions.js'

const s = makeScan(PARTS.plate)
const P = new Float32Array(3 * s.triangles.length)
for (let i = 0; i < s.triangles.length; i++) for (let k = 0; k < 3; k++) P[3 * i + k] = s.positions[3 * s.triangles[i] + k]
const work = new RegionWork(pickMesh(P))
const list = work.segment({ fine: 0.5, T: 0.1 }).regions
const flats = list.filter((r) => r.kind === 'flat').sort((a, b) => b.area - a.area)
const bore = list.filter((r) => r.kind === 'round').sort((a, b) => b.r - a.r)[0]
/** The faces as a run would read them, the run's axes the file's. */
const read = () => ({
  noise: 0.01,
  faces: flats.map((r, i) => ({ id: `p${i + 1}`, kind: 'plane', normal: r.normal, point: r.at, tol: 0.05, area: r.area, box: r.box })),
  rounds: list.filter((r) => r.kind === 'round').map((r, i) => ({ id: `r${i + 1}`, kind: 'cylinder', side: r.out ? 'boss' : 'bore', axis: r.axis, centre: r.at, radius: r.r, tol: 0.05, area: r.area, box: r.box })),
  freeform: [],
  noisy: null,
})

test('with nothing corrected a run’s faces are the very same', () => {
  const regions = read()
  assert.equal(withCorrected(regions, [], null).regions, regions)
  assert.equal(withCorrected(regions, undefined, null).regions, regions)
  assert.equal(withCorrected(null, [{}], null).regions, null)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-hand-'))
  assert.equal(correctedByHand(dir, regions, null), regions)
  // Cut into regions and none corrected, or a draft not kept: the same.
  writeDraft(dir, { ...work.kept(), labels: 'x', corrected: work.corrected(null) })
  keepDraft(dir)
  assert.equal(correctedByHand(dir, regions, null), regions)
  work.edit({ do: 'kind', id: bore.id, kind: 'free' })
  writeDraft(dir, { ...work.kept(), labels: 'x', corrected: work.corrected(null) })
  assert.equal(correctedByHand(dir, regions, null), regions)
  keepDraft(dir)
  const said = []
  const got = correctedByHand(dir, regions, null, (l) => said.push(l))
  // How well the part fitted that they were corrected on is kept with them.
  const fit = { withinT: 99.2, T: 0.1 }
  writeDraft(dir, { ...work.kept(), labels: 'x', corrected: work.corrected(null), fit })
  keepDraft(dir)
  assert.deepEqual(correctedByHand(dir, regions, null).byHand.was, fit)
  work.undo()
  assert.equal(got.rounds.length, regions.rounds.length - 1)
  assert.equal(got.freeform.length, 1)
  assert.equal(said.length, 1)
  // What the run read itself goes with it, and what was corrected is told.
  assert.deepEqual(got.own.rounds, regions.rounds)
  assert.deepEqual(got.byHand, { regions: 1, inPlaceOf: 1 })
  fs.rmSync(dir, { recursive: true })
})

test('a part that fits less well for a corrected region is told so, one that does not is not', () => {
  const run = (withinT, more = {}) => ({ regions: { byHand: { regions: 1, inPlaceOf: 1, was: { withinT: 99.2, T: 0.1 } } }, review: { withinT }, ...more })
  assert.match(fellByHand(run(71.4), 0.1), /71\.4 % of the scan within ±0\.1 mm, against 99\.2 %.*the region corrected by hand/)
  assert.equal(fellByHand(run(98.6), 0.1), null)
  // Measured at another tolerance the two are not one number; nor is anything said with nothing corrected.
  assert.equal(fellByHand(run(71.4), 0.25), null)
  assert.equal(fellByHand({ regions: { faces: 6 }, review: { withinT: 10 } }, 0.1), null)
  assert.equal(fellByHand({ review: { withinT: 10 } }, 0.1), null)
})

test('a bore said to be another kind, and two faces made one, stand for what was read there', () => {
  const regions = read()
  work.edit({ do: 'kind', id: bore.id, kind: 'free' })
  const free = withCorrected(regions, work.corrected(null), null)
  work.undo()
  assert.equal(free.dropped, 1)
  assert.ok(!free.regions.rounds.some((r) => Math.abs(r.radius - 10) < 0.1))
  assert.equal(free.regions.freeform[0].byHand, true)
  assert.ok(free.regions.freeform[0].strips.length > 10)
  assert.deepEqual(free.regions.faces.length, regions.faces.length)

  const { id } = work.edit({ do: 'merge', ids: [flats[0].id, flats[1].id] })
  const one = withCorrected(regions, work.corrected(null), null)
  work.undo()
  assert.ok(id)
  assert.equal(one.dropped, 2)
  assert.equal(one.regions.faces.length + one.regions.freeform.length, regions.faces.length - 1)
  // A patch of a large face made a region of its own leaves the face.
  work.select({ sel: { kind: 'sphere', centre: flats[0].seed, radius: 4 } })
  work.edit({ do: 'new' })
  const patch = withCorrected(regions, work.corrected(null).filter((c) => c.area < 100), null)
  work.undo()
  assert.equal(patch.dropped, 0)
  assert.equal(patch.regions.faces.length, regions.faces.length + 1)
})

test('a corrected region follows the run’s axes and its units', () => {
  work.edit({ do: 'name', id: bore.id, name: 'The bore' })
  work.edit({ do: 'kind', id: bore.id, kind: 'round' })
  const mine = work.corrected(null)
  work.undo()
  work.undo()
  assert.equal(mine.length, 1)
  const frame = { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [1, 2, 3], mmPerUnit: 25.4 }
  const put = (p) => [-p[1] * 25.4 + 1, p[0] * 25.4 + 2, p[2] * 25.4 + 3]
  const { regions } = withCorrected({ faces: [], rounds: [], freeform: [], noise: 0.01 }, mine, frame, { mmPerUnit: 1 })
  const [r] = regions.rounds
  assert.equal(r.name, 'The bore')
  assert.equal(r.side, 'bore')
  assert.ok(Math.abs(r.radius - 254) < 0.5)
  assert.ok(put(bore.at).every((v, i) => Math.abs(v - r.centre[i]) < 0.01))
  assert.ok(Math.abs(r.axis[0] + bore.axis[1]) < 0.002)
})
