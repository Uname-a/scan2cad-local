// SPDX-License-Identifier: AGPL-3.0-only
// The fin check (fins.js): walls of the part a hair thick that the scan does not have.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FINS_MOST, FIN_HAIR_MM, FIN_MM, FIN_SAME_MM, RAY_START, finCause, finCauseWords, finProbed, finSame, finWords, finsOf, ownWall, thinSpots } from '../src/fins.js'

/** A box's twelve triangles, each wound to look out of it; without: a side left open (0 its −z, 1 its +z, …). */
function box(lo, hi, without = -1) {
  const [x0, y0, z0] = lo
  const [x1, y1, z1] = hi
  const quads = [
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], // −z
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], // +z
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], // −y
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], // +y
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], // −x
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], // +x
  ]
  return quads.filter((q, i) => i !== without).flatMap(([a, b, c, d]) => [a, b, c, a, c, d]).flat()
}
const mesh = (...parts) => Float32Array.from(parts.flat())

/** Readings on a grid over the two broad faces of a plate standing at y = y0 and y1, each with the value given. */
function plateReadings({ x, z, ys, value, step = 0.2 }) {
  const positions = []
  const values = []
  for (const y of ys) {
    for (let a = x[0] + step / 2; a < x[1]; a += step) {
      for (let b = z[0] + step / 2; b < z[1]; b += step) {
        positions.push(a, y, b)
        values.push(value(a, y, b))
      }
    }
  }
  return { count: values.length, positions: Float32Array.from(positions), values: Float32Array.from(values) }
}

test('a block has no thin spot; a plate a tenth thick is thin all over its two broad faces, each from the other', () => {
  assert.deepEqual(thinSpots(mesh(box([0, 0, 0], [20, 10, 5]))), [])
  const spots = thinSpots(mesh(box([0, 0, 0], [8, 0.1, 2])))
  assert.ok(spots.length > 100)
  assert.ok(spots.every((s) => Math.abs(s.t - 0.1) < 1e-6 && Math.abs(Math.abs(s.n[1]) - 1) < 1e-9), JSON.stringify(spots[0]))
  // Both skins, the whole of each: 2 × 16 mm².
  assert.ok(Math.abs(spots.reduce((a, s) => a + s.area, 0) - 32) < 1e-6)
  // Thicker than the limit it is a wall.
  assert.deepEqual(thinSpots(mesh(box([0, 0, 0], [8, FIN_MM + 0.05, 2]))), [])
  assert.equal(thinSpots(mesh(box([0, 0, 0], [8, 0.35, 2])), { limit: 0.5 }).length > 0, true)
  // No mesh: nothing.
  assert.deepEqual(thinSpots(new Float32Array(0)), [])
})

test("a fin standing on a block is found with its size, its thickness and where it is; a block's own edges and a steep wedge's tip are none", () => {
  // A block 20 × 10 × 3 with a fin 8.6 × 0.1 × 2 standing on its top along x, at y 4 to 4.1 (its foot one with the block).
  const part = mesh(box([0, 0, 0], [20, 10, 3]), box([5, 4, 3], [13.6, 4.1, 5], 0))
  const [fin, ...rest] = finsOf(part, null)
  assert.equal(rest.length, 0)
  assert.deepEqual(fin.sizeMm, [8.6, 2])
  assert.ok(Math.abs(fin.areaMm2 - 17.2) < 0.2, `area ${fin.areaMm2}`)
  assert.deepEqual(fin.thickMm, [0.1, 0.1])
  assert.ok(Math.abs(fin.at[0] - 9.3) < 0.05 && Math.abs(fin.at[1] - 4.05) < 0.03 && Math.abs(fin.at[2] - 4) < 0.05, fin.at.join(', '))
  assert.equal(fin.scan, undefined)
  // Rays for the engine: from just outside one skin straight through, square to it.
  assert.ok(fin.rays.length >= 3 && fin.rays.length <= 5)
  for (const r of fin.rays) {
    assert.ok(Math.abs(Math.abs(r.dir[1]) - 1) < 1e-9 && Math.abs(r.dir[0]) < 1e-9)
    assert.ok(Math.abs(r.from[1] - (r.dir[1] < 0 ? 4.1 + RAY_START : 4 - RAY_START)) < 1e-6, JSON.stringify(r))
  }
  // A wedge at 45°: thin at its tips, but its skins face 45° apart there — an edge, no fin.
  const prism = (h) => {
    // A triangle in the yz plane — (0,0), (h,0), (0,h) — swept 10 mm along x.
    const tri = [[0, 0], [h, 0], [0, h]]
    const at = (x, [y, z]) => [x, y, z]
    const out = []
    out.push(at(0, tri[0]), at(0, tri[2]), at(0, tri[1]), at(10, tri[0]), at(10, tri[1]), at(10, tri[2]))
    for (let e = 0; e < 3; e++) {
      const [p, q] = [tri[e], tri[(e + 1) % 3]]
      out.push(at(0, p), at(0, q), at(10, q), at(0, p), at(10, q), at(10, p))
    }
    return Float32Array.from(out.flat())
  }
  assert.deepEqual(finsOf(prism(3), null), [])
})

test('the scan on both skins makes a thin wall the part\'s own; the scan missing or off makes it a fin, said with the shares', () => {
  const part = mesh(box([0, 0, 0], [20, 10, 3]), box([5, 4, 3], [13.6, 4.1, 5], 0))
  const on = (value) => plateReadings({ x: [5, 13.6], z: [3, 5], ys: [4, 4.1], value })
  // Within T on both skins: a blade, a sheet — left out.
  assert.deepEqual(finsOf(part, on(() => 0.02), { T: 0.1 }), [])
  // No scan in reach on either: a fin.
  const [bare] = finsOf(part, on(() => NaN), { T: 0.1 })
  assert.deepEqual(bare.scan, { read: 1, within: 0, none: 1 })
  // The scan 0.4 mm off one skin and none on the other: a fin.
  const [off] = finsOf(part, on((x, y) => (y < 4.05 ? 0.4 : NaN)), { T: 0.1 })
  assert.equal(off.scan.within, 0)
  assert.ok(Math.abs(off.scan.none - 0.5) < 0.05, JSON.stringify(off.scan))
  // On under half of it: still a fin; on over half: the part's own.
  assert.equal(finsOf(part, on((x) => (x < 8.5 ? 0 : NaN)), { T: 0.1 }).length, 1)
  assert.equal(finsOf(part, on((x) => (x < 11 ? 0 : NaN)), { T: 0.1 }).length, 0)
  // Readings elsewhere only: none on it, and it is listed.
  const [unread] = finsOf(part, plateReadings({ x: [0, 4], z: [0, 3], ys: [0], value: () => 0 }), { T: 0.1 })
  assert.deepEqual(unread.scan, { read: 0, within: 0, none: 0 })
  assert.match(finWords(unread), /; no reading of the scan on it$/)
})

test('two faces in one place, back to back, are a wall of no thickness; the largest fins come first, FINS_MOST at most', () => {
  // A square at y = 0 told twice, once looking each way.
  const sheet = (x0) => [
    [x0, 0, 0], [x0 + 3, 0, 0], [x0 + 3, 0, 2], [x0, 0, 0], [x0 + 3, 0, 2], [x0, 0, 2],
    [x0, 0, 0], [x0 + 3, 0, 2], [x0 + 3, 0, 0], [x0, 0, 0], [x0, 0, 2], [x0 + 3, 0, 2],
  ].flat()
  const [flat] = finsOf(Float32Array.from(sheet(0)), null)
  assert.deepEqual([flat.thickMm, flat.sizeMm], [[0, 0], [3, 2]])
  assert.match(finWords(flat), /^3 × 2 mm, 0 mm thick, at 1\.5, 0, 1$/)
  const many = finsOf(mesh(...Array.from({ length: FINS_MOST + 2 }, (_, i) => box([60 * i, 0, 0], [60 * i + 1 + i, 0.1, 2]))), null)
  assert.equal(many.length, FINS_MOST)
  assert.deepEqual(many.slice(0, 3).map((f) => f.sizeMm[0]), [FINS_MOST + 2, FINS_MOST + 1, FINS_MOST])
})

test('a skin too thin to be any wall is one though the scan lies on both its sides, as over a hole closed when it was mended; a thin wall the scan has is not', () => {
  // The bench flange's: 1.1 µm, over a hole; the scan's own mended mesh runs over it.
  const on = (t, more = {}) => finsOf(mesh(box([0, 0, 0], [8, t, 6])), plateReadings({ x: [0, 8], z: [0, 6], ys: [0, t], value: () => 0.005 }), { T: 0.1, ...more })
  const [skin, ...none] = on(0.0011)
  assert.equal(none.length, 0)
  assert.deepEqual([skin.hair, skin.thickMm, skin.sizeMm, skin.scan.within], [true, [0.001, 0.001], [8, 6], 1])
  assert.ok(Math.abs(Math.abs(skin.dir[1]) - 1) < 1e-6, String(skin.dir))
  assert.equal(on(FIN_HAIR_MM - 0.01)[0].hair, true)
  assert.deepEqual(on(FIN_HAIR_MM + 0.02), [], 'a sheet the scan has on both sides')
  // Beside a thin wall that is the part's own, and one patch with it: the skin alone is told.
  const both = mesh(box([0, 0, 0], [10, 0.2, 6]), box([10.1, 0.19, 0], [14, 0.2, 6]))
  const [alone, ...rest] = finsOf(both, plateReadings({ x: [0, 14], z: [0, 6], ys: [0, 0.2], value: () => 0 }), { T: 0.1 })
  assert.equal(rest.length, 0)
  assert.ok(alone.hair && alone.at[0] > 11 && alone.sizeMm[0] < 6.2, JSON.stringify(alone))
  // What narrows to an edge is that thin along it: a blade 10° at its tip, the scan on both its sides, is the part's.
  const [w, h] = [6, 6 * Math.tan((10 * Math.PI) / 180)]
  const [a, b, c, d, e, f] = [[0, 0, 0], [w, 0, 0], [w, h, 0], [0, 0, 6], [w, 0, 6], [w, h, 6]]
  const blade = [a, c, b, d, e, f, a, b, e, a, e, d, b, c, f, b, f, e, a, d, f, a, f, c].flat()
  assert.deepEqual(finsOf(Float32Array.from(blade), null, { limit: FIN_HAIR_MM }).filter((x) => x.hair), [])
})

test('a part as thin itself — a foil, a film’s shell — is no skin where no cut left it and the scan is on it', () => {
  // A 60 × 40 sheet 0.03 mm thick; and a skin over a Ø6 hole of a plate that size.
  const foil = finsOf(mesh(box([0, 0, 0], [60, 0.03, 40])), plateReadings({ x: [0, 60], z: [0, 40], ys: [0, 0.03], step: 0.5, value: () => 0.004 }), { T: 0.1 })
  assert.deepEqual([foil.length, foil[0].hair, foil[0].share], [1, true, 1])
  assert.deepEqual([ownWall(foil[0], { cut: false }), ownWall(foil[0], { cut: true })], [true, false])
  const skin = { hair: true, share: 0.01, scan: { read: 1, within: 1, none: 0 } }
  assert.equal(ownWall(skin, { cut: false }), false, 'a spot of the part')
  // The scan elsewhere, or none in reach: not its own. The scan not read, as in the mend: by the part alone.
  assert.equal(ownWall({ ...foil[0], scan: { read: 1, within: 0.1, none: 0 } }, { cut: false }), false)
  assert.equal(ownWall({ ...foil[0], scan: { read: 1, within: undefined, none: 1 } }, { cut: false }), false)
  assert.equal(ownWall({ ...foil[0], scan: undefined }, { cut: false }), true)
  // A wall of 0.06 to 0.3 mm the scan has is no fin at all, whoever made it.
  for (const t of [0.08, 0.15, 0.28]) assert.deepEqual(finsOf(mesh(box([0, 0, 0], [60, t, 40])), plateReadings({ x: [0, 60], z: [0, 40], ys: [0, t], step: 0.5, value: () => 0.004 }), { T: 0.1 }), [])
})

test("the engine's rays through a fin give its exact thickness and the two faces it stands between; the later feature is the cut that stops short", () => {
  const fin = { at: [61.53, 2.25, 4], sizeMm: [8.6, 2.2], areaMm2: 17, thickMm: [0.006, 0.122], spots: 707, scan: { read: 1, within: 0.05, none: 0.79 } }
  const blank = { index: 34, kind: 'cylinder', madeBy: { id: 2, name: 'Scale blank' } }
  const recess = { index: 73, kind: 'plane', madeBy: { id: 10, name: 'Tip recess' } }
  const body = { id: 2, name: 'Part' }
  const ray = (a, b, t0, t1, more = []) => ({ hits: [{ t: t0, way: 'enter', body, face: a }, { t: t1, way: 'leave', body, face: b }, ...more] })
  const rays = [ray(blank, recess, 0.048, 0.056, [{ t: 3.44, way: 'enter', body, face: { index: 56, kind: 'plane', madeBy: { name: 'Tip recess' } } }]), ray(recess, blank, 0.05, 0.172), ray(recess, blank, 0.05, 0.1214), ray(recess, blank, 0.05, 0.14)]
  const read = finProbed(fin, rays)
  assert.deepEqual([read.thickMm, read.probed], [[0.006, 0.122], 4])
  // The skin most rays enter by first.
  assert.deepEqual(read.faces, [{ index: 73, kind: 'plane', feature: 'Tip recess' }, { index: 34, kind: 'cylinder', feature: 'Scale blank' }])
  assert.equal(finWords(read, { T: 0.1 }), '8.6 × 2.2 mm, 0.006–0.122 mm thick, at 61.53, 2.25, 4 between a plane of Tip recess (face 73) and a cylinder of Scale blank (face 34); the scan within ±0.1 mm on 5 % of it, none in reach on 79 %')
  assert.deepEqual(finCause(read, ['Scale master outline', 'Scale blank', 'Upper bevel trim', 'Tip recess outline', 'Tip recess']), { cut: 'Tip recess', short: 'Scale blank' })
  assert.deepEqual(finCause({ faces: [{ feature: 'Scale blank' }, { feature: 'Tip recess' }] }, ['Scale blank', 'Tip recess']), { cut: 'Tip recess', short: 'Scale blank' })
  // One feature's two faces, a feature not in the tree, faces not known: no cause said.
  assert.equal(finCause({ faces: [{ feature: 'Rib' }, { feature: 'Rib' }] }, ['Rib']), null)
  assert.equal(finCauseWords({ ...read, cause: { cut: 'Tip recess', short: 'Scale blank' } }), 'Tip recess stops short of the face Scale blank made there')
  assert.equal(finCauseWords({ thickMm: [0, 0], cause: { cut: 'Cove undercut', short: 'Lip stock' } }), 'Cove undercut ends exactly on the face Lip stock made there')
  assert.equal(finCauseWords(read), '')
  assert.equal(finCause(read, ['Scale blank']), null)
  // Two readings of one fin: in the same place, whatever their size or thickness.
  assert.equal(finSame(read, { ...fin, at: [61.5, 2.3, 4.5] }), true)
  assert.equal(finSame(read, { ...fin, at: [61.53 + FIN_SAME_MM + 0.1, 2.25, 4] }), false)
  assert.equal(finCause(fin, ['Scale blank', 'Tip recess']), null)
  // A wall of no thickness: the ray enters and leaves in one place, or only touches.
  const flat = finProbed({ ...fin, thickMm: [0, 0] }, [{ hits: [{ t: 0.05, way: 'touch', body, face: recess }] }, ray(recess, blank, 0.05, 0.05)])
  assert.deepEqual([flat.thickMm, flat.probed], [[0, 0], 1])
  // Rays that find the part thick there, start inside it or miss it: the fin stays as the mesh has it, unread.
  for (const none of [[ray(recess, blank, 0.05, 4.2)], [{ hits: [{ t: 0.9, way: 'leave', body, face: blank }] }], [{ hits: [] }], [], undefined]) {
    const same = finProbed(fin, none)
    assert.deepEqual([same.thickMm, same.probed, same.faces], [[0.006, 0.122], undefined, undefined])
  }
})
