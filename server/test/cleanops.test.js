// SPDX-License-Identifier: AGPL-3.0-only
// "Clean the scan", phase 1 (CLEANUP.md K6–K14): each operation on a raw cloud
// whose every point's truth is known (bench/rawclouds.js), measured by what it
// takes of what it should and of what it should not; the selections that pick
// a piece or grow and shrink; the analyses; one click on a job.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LABEL, blockScene, moved, poseOf, rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff, rng, union } from '../bench/shapes.js'
import { Grid, spacingOf } from '../src/cloud/grid.js'
import { overlapMask, simplifyMask, smoothPoints, strandPoints, strayPoints } from '../src/cloud/filters.js'
import { BLOCK_MAX, baseMask, components, farMask, findBase, isolationMask, scorePieces } from '../src/cloud/clusters.js'
import { REVO_FILL, findDots, takeDots } from '../src/cloud/dots.js'
import { markersPlaced, writeMarkerFile } from '../src/cloud/markerfile.js'
import { OPS, checkStep } from '../src/cloud/ops.js'
import { countSet, selectionMask } from '../src/cloud/select.js'
import { CleanJobs, runClean } from '../src/cloud/cleanjobs.js'

const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-cleanops-'))

/** Of each label, how many the mask takes: { label: [taken, of] }. */
function tally(c, mask) {
  const out = {}
  for (const [name, l] of Object.entries(LABEL)) {
    let of = 0
    let took = 0
    for (let i = 0; i < c.count; i++) {
      if (c.labels[i] !== l) continue
      of++
      if (mask[i]) took++
    }
    out[name] = [took, of]
  }
  return out
}

const messy = rawCloud(plate, { spacing: 0.5, seed: 5, table: 'table', clamp: true, specks: 10, doubled: { share: 0.06, offset: 0.3 } })

test('the grid finds the k nearest and those within a radius as a search of every point does', () => {
  const c = rawCloud(plate, { spacing: 0.8, seed: 2, table: null })
  const g = new Grid(c.positions, c.count, 1.5)
  const P = c.positions
  const idx = new Int32Array(6)
  const d2 = new Float64Array(6)
  for (const i of [0, 17, 999, c.count - 1]) {
    const want = Array.from({ length: c.count }, (_, j) => j).filter((j) => j !== i).map((j) => [j, (P[3 * j] - P[3 * i]) ** 2 + (P[3 * j + 1] - P[3 * i + 1]) ** 2 + (P[3 * j + 2] - P[3 * i + 2]) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, 6)
    assert.equal(g.knn(i, 6, idx, d2, 8), 6)
    assert.deepEqual([...d2].map((x) => +x.toFixed(6)), want.map((w) => +w[1].toFixed(6)))
    let near = 0
    g.near(P[3 * i], P[3 * i + 1], P[3 * i + 2], 2, () => near++)
    assert.equal(near, want.length && Array.from({ length: c.count }, (_, j) => j).filter((j) => (P[3 * j] - P[3 * i]) ** 2 + (P[3 * j + 1] - P[3 * i + 1]) ** 2 + (P[3 * j + 2] - P[3 * i + 2]) ** 2 <= 4).length)
  }
  assert.ok(Math.abs(spacingOf(P, c.count) - 0.8) < 0.4)
})

test('isolation takes the loose specks and nothing of the part; a piece kept or taken by a point on it', () => {
  const r = isolationMask(messy, { rate: 15 })
  const t = tally(messy, r.mask)
  assert.deepEqual(t.speck, [t.speck[1], t.speck[1]], 'every speck')
  assert.equal(t.part[0] + t.table[0] + t.marker[0], 0)
  // The largest piece kept whatever the rate, by a point on it; a speck taken by one on it.
  const speck = Array.from({ length: messy.count }, (_, i) => i).find((i) => messy.labels[i] === LABEL.speck)
  const at = [...messy.positions.subarray(3 * speck, 3 * speck + 3)]
  const kept = isolationMask(messy, { rate: 15, keep: [at] })
  assert.ok(tally(messy, kept.mask).speck[0] < t.speck[0])
  const all = isolationMask(messy, { rate: 0, remove: [at] })
  assert.ok(tally(messy, all.mask).speck[0] > 0 && tally(messy, all.mask).part[0] === 0)
})

test('the base: found as the flat that runs out past the rest, taken with nothing of the part but its foot', () => {
  const b = findBase(messy)
  assert.ok(b, 'a base')
  assert.ok(Math.abs(b.normal[2]) > 0.999 && b.normal[2] > 0, 'the table, the part above it')
  assert.ok(b.tolerance < 0.2, `${b.tolerance}`)
  const t = tally(messy, baseMask(messy, b))
  assert.ok(t.table[0] / t.table[1] > 0.995, `table ${t.table}`)
  // The part's foot kept: its walls carry on above the band (the bottom 0.1 mm of every side went before).
  const flat = tally(messy, baseMask(messy, { ...b, keepWalls: false }))
  assert.ok(t.part[0] <= 2 && flat.part[0] > 5, `part ${t.part}, ${flat.part} by the plane alone`)
  // What of the table stays lies against a foot (the plate's or the clamp's): within a spacing, along the table, of
  // something standing on it. A speck hanging low may keep the odd point under it, which isolation takes after.
  const P = messy.positions
  const m = baseMask(messy, b)
  const standing = []
  for (let i = 0; i < messy.count; i++) if ((messy.labels[i] === LABEL.part || messy.labels[i] === LABEL.clamp) && P[3 * i + 2] < 3) standing.push(i)
  const left = []
  for (let i = 0; i < messy.count; i++) if (messy.labels[i] === LABEL.table && !m[i]) {
    let near = Infinity
    for (const j of standing) near = Math.min(near, Math.hypot(P[3 * j] - P[3 * i], P[3 * j + 1] - P[3 * i + 1]))
    left.push(near)
  }
  assert.ok(left.length < t.table[1] * 0.005, `${left.length} of the table left`)
  assert.ok(left.filter((d) => d > 0.5).length <= 2, `the farthest ${Math.max(...left)} mm from a foot`)
  // With normals, none of it: a point against the foot that faces as the base does is the base's (K80). Without them,
  // a strip stays.
  assert.ok(messy.normals)
  assert.ok(left.length <= 2, `${left.length} of the table left at the foot`)
  const bare = tally(messy, baseMask({ ...messy, normals: null }, b))
  assert.ok(bare.part[0] <= 2 && bare.table[1] - bare.table[0] > 20, `${bare.table[1] - bare.table[0]} left without normals`)
  // A part alone, its top face larger than anything: no base.
  assert.equal(findBase(rawCloud(plate, { spacing: 0.5, seed: 3, table: null })), null)
  // The pieces scored: the part largest (the clamp against it is joined to it: touching, they are one piece to a
  // rule), the specks loose.
  const s = scorePieces(messy)
  assert.equal(s.pieces[0].kind, 'part')
  assert.ok(s.pieces[0].count >= tally(messy, new Uint8Array(messy.count).fill(1)).part[1])
  assert.ok(s.pieces.filter((p) => p.kind === 'loose').length >= 8)
})

test('overlap: the doubled layer taken, the surface under it and everything else left', () => {
  const c = rawCloud(plate, { spacing: 0.4, seed: 5, table: null, doubled: { share: 0.06, offset: 0.3 } })
  const r = overlapMask(c, {})
  const t = tally(c, r.mask)
  assert.ok(t.doubled[0] / t.doubled[1] > 0.9, `doubled ${t.doubled}`)
  assert.equal(t.part[0], 0, `part ${t.part}`)
  // A clean scan has no doubled places.
  assert.equal(countSet(overlapMask(rawCloud(plate, { spacing: 0.5, seed: 8, table: null }), {}).mask), 0)
})

test('stray points: the specks go first, and light takes almost nothing of the part', () => {
  const light = tally(messy, strayPoints(messy, { sigma: 3 }).mask)
  const strong = tally(messy, strayPoints(messy, { sigma: 1.5 }).mask)
  assert.ok(light.part[0] / light.part[1] < 0.005, `light part ${light.part}`)
  // A speck of a few dozen points close together reads dense to itself: isolation is what takes those. Stronger takes more.
  assert.ok(strong.speck[0] > light.speck[0] && strong.speck[0] / strong.speck[1] > 5 * (strong.part[0] / strong.part[1]), `strong speck ${strong.speck}, part ${strong.part}`)
})

test('stray points: a scan’s open edge is not taken; a lone point off it and a speck are (K74)', () => {
  // A sheet 20 × 10 mm, points 0.5 mm apart a little jittered: its rim is an open edge, neighbours on one side.
  const r = rng(3)
  const P = []
  for (let y = 0; y <= 10; y += 0.5) for (let x = 0; x <= 20; x += 0.5) P.push(x + (r() - 0.5) * 0.1, y + (r() - 0.5) * 0.1, (r() - 0.5) * 0.02)
  const sheet = P.length / 3
  // A lone point 1.2 mm over it, and a speck: a ball of six points 3 mm over it.
  P.push(10, 5, 1.2)
  for (let k = 0; k < 6; k++) P.push(5 + (r() - 0.5) * 0.6, 5 + (r() - 0.5) * 0.6, 3 + (r() - 0.5) * 0.6)
  const c = { positions: Float32Array.from(P), count: P.length / 3 }
  const was = strayPoints(c, { sigma: 1.5, edges: false })
  const now = strayPoints(c, { sigma: 1.5 })
  let rimWas = 0
  let rimNow = 0
  for (let i = 0; i < sheet; i++) {
    rimWas += was.mask[i]
    rimNow += now.mask[i]
  }
  assert.ok(rimWas > 10, `the rim taken without the rule: ${rimWas}`)
  assert.equal(rimNow, 0)
  assert.equal(now.edges, rimWas)
  for (let i = sheet; i < c.count; i++) assert.equal(now.mask[i], 1, `point ${i - sheet} off the sheet kept`)
  // The strands rule (hair) reads the rim as the surface's edge too.
  const hair = strayPoints(c, { sigma: 1.5, hair: true })
  let rimHair = 0
  for (let i = 0; i < sheet; i++) rimHair += hair.mask[i]
  assert.equal(rimHair, 0)
  assert.equal(hair.strands, 0)
})

test('stray points with hair: the strands smeared off an open edge go, nothing of the part or its open foot (K6)', () => {
  // The plate seen from above, its foot an open edge, strands smeared down off it in the walls' plane, as Revo
  // Scan's fused clouds have them (59c08636): the stray test alone takes the sparse ends and leaves the rest.
  const c = rawCloud(plate, { spacing: 0.25, seed: 4, table: null, hair: { gap: [0.8, 1.6], length: [3, 12] } })
  const foot = (mask) => {
    let k = 0
    for (let i = 0; i < c.count; i++) if (c.labels[i] === LABEL.part && c.positions[3 * i + 2] < c.truth.bottomZ + 1) k += mask[i]
    return k
  }
  const was = strayPoints(c, { sigma: 1.5 })
  const now = strayPoints(c, { sigma: 1.5, hair: true })
  const tw = tally(c, was.mask)
  const tn = tally(c, now.mask)
  assert.equal(tn.part[0], 0, `part ${tn.part}`)
  assert.equal(foot(now.mask), 0)
  assert.ok(tn.hair[0] / tn.hair[1] > 0.7 && tn.hair[0] - tw.hair[0] > 0.1 * tn.hair[1], `strands ${tw.hair} → ${tn.hair}`)
  assert.equal(now.strands, tn.hair[0] - tw.hair[0])
  // By itself: about half the strands (the rest within 8 spacings of the wall, or in pieces too short), none of the part.
  const s = strandPoints(c)
  const ts = tally(c, s.mask)
  assert.equal(ts.part[0], 0)
  assert.ok(ts.hair[0] / ts.hair[1] > 0.4, `strands alone ${ts.hair}`)
  // As a step: a choice of its own, off unless asked, said in what it did.
  assert.equal(checkStep('strays', { strength: 'strong' }).hair, false)
  const step = OPS.strays.apply(c, checkStep('strays', { strength: 'strong', hair: true }))
  assert.equal(step.did.strands, now.strands)
})

test('stray points with hair: a surface scanned sparser than the rest, a hole through it, is not hair (K6)', () => {
  // A sheet 0.25 mm apart, beside it the same sheet up to 2.5 times sparser (a coarser pass merged in), a round hole
  // through both, the sparse side's far edge ragged: as sparse as a fringe and as far from the dense, but 2-D.
  for (const sparse of [1.6, 2, 2.5]) {
    const r = rng(1)
    const P = []
    const keep = (x, y) => Math.hypot(x - 20, y - 15) > 5 && !(x > 36 && r() < 0.3)
    const add = (x, y) => {
      const px = x + (r() - 0.5) * 0.1
      const py = y + (r() - 0.5) * 0.1
      if (keep(px, py)) P.push(px, py, (r() - 0.5) * 0.02)
    }
    for (let y = 0; y <= 30; y += 0.25) for (let x = 0; x <= 20; x += 0.25) add(x, y)
    const d = 0.25 * sparse
    for (let y = 0; y <= 30; y += d) for (let x = 20 + d; x <= 40; x += d * (0.6 + r() * 0.8)) add(x, y)
    const c = { positions: Float32Array.from(P), count: P.length / 3 }
    assert.equal(strandPoints(c).count, 0, `${sparse} times sparser`)
  }
})

test('smoothing moves no point past its limit, and brings a noisy face toward its plane', () => {
  const c = rawCloud(box([0, 0, 0], [30, 30, 5]), { spacing: 0.4, seed: 2, table: null, noise: 0.05 })
  const r = smoothPoints(c, { strength: 1, limit: 0.04 })
  assert.ok(r.maxMove <= 0.04 + 1e-6)
  let before = 0
  let after = 0
  let n = 0
  for (let i = 0; i < c.count; i++) {
    const z = c.positions[3 * i + 2]
    if (Math.abs(z - 5) > 0.3 || c.positions[3 * i] < 2 || c.positions[3 * i] > 28 || c.positions[3 * i + 1] < 2 || c.positions[3 * i + 1] > 28) continue
    before += (z - 5) ** 2
    after += (r.positions[3 * i + 2] - 5) ** 2
    n++
  }
  assert.ok(Math.sqrt(after / n) < 0.7 * Math.sqrt(before / n), `${Math.sqrt(before / n)} → ${Math.sqrt(after / n)}`)
})

test('simplify: to a share, evenly or keeping detail where the surface bends', () => {
  const c = rawCloud(plate, { spacing: 0.4, seed: 2, table: null })
  const u = simplifyMask(c, { ratio: 0.5 })
  const kept = countSet(u.mask)
  assert.ok(Math.abs(kept / c.count - 0.5) < 0.03, `${kept} of ${c.count}`)
  const g = simplifyMask(c, { method: 'geometric', ratio: 0.5 })
  // Near the bore's rim (the surface bends) the geometric keeps more than the uniform.
  const nearRim = (mask) => {
    let k = 0
    for (let i = 0; i < c.count; i++) if (mask[i] && Math.abs(Math.hypot(c.positions[3 * i] - 20, c.positions[3 * i + 1] - 20) - 4) < 0.6 && c.positions[3 * i + 2] > 7) k++
    return k
  }
  assert.ok(nearRim(g.mask) > nearRim(u.mask), `${nearRim(g.mask)} vs ${nearRim(u.mask)}`)
  // By point distance.
  assert.ok(simplifyMask(c, { spacing: 1 }).spacing === 1)
  // To a count of points (K12): met within 1 %; more than there are, all kept.
  const keptOf = (m) => m.reduce((x, v) => x + v, 0)
  const to = simplifyMask(c, { count: 5000 })
  assert.ok(Math.abs(keptOf(to.mask) - 5000) <= 50, `${keptOf(to.mask)} kept`)
  assert.equal(keptOf(simplifyMask(c, { count: c.count + 10 }).mask), c.count)
  assert.deepEqual([checkStep('simplify', { count: 5000, ratio: 0.3 }).count, checkStep('simplify', { count: 5000 }).ratio, checkStep('simplify', { spacing: 1, count: 5 }).count], [5000, null, null])
})

test('marker dots: raised stickers found by shape and colour and filled flat; removal holes filled; a drilled hole left', () => {
  const c = rawCloud(plate, { spacing: 0.3, seed: 5, table: null, markers: [{ d: 6, n: 4 }, { d: 3, n: 3 }] })
  const { dots } = findDots(c)
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  for (const m of c.truth.markers) assert.ok(dots.some((d) => near(d.centre, m.centre) < 1 && d.d === m.d), `the ${m.d} mm dot at ${m.centre}`)
  assert.equal(dots.length, c.truth.markers.length, 'nothing else')
  const r = takeDots(c, dots)
  assert.ok(Math.abs(r.filled - r.removed) < 0.1 * r.removed, `${r.filled} laid for ${r.removed}`)
  // Where each dot was: every point now on the face, none standing proud.
  for (const m of c.truth.markers) {
    for (let i = 0; i < r.cloud.count; i++) {
      const d = [0, 1, 2].map((a) => r.cloud.positions[3 * i + a] - m.centre[a])
      const along = d[0] * m.normal[0] + d[1] * m.normal[1] + d[2] * m.normal[2]
      const across = Math.hypot(...d.map((x, a) => x - along * m.normal[a]))
      if (across < m.d / 2 && Math.abs(along) < 1) assert.ok(Math.abs(along) < 0.1, `${along.toFixed(3)} mm off the face`)
    }
  }
  // Holes a scanner program left: found as holes, filled; the Ø8 bore in the plate never.
  const h = rawCloud(plate, { spacing: 0.3, seed: 5, table: null, markers: [{ d: 6, n: 3 }], markerHoles: true })
  const hd = findDots(h).dots
  assert.ok(hd.length >= 2 && hd.every((d) => d.how === 'hole'), hd.map((d) => d.how).join())
  assert.ok(hd.every((d) => near(d.centre, [20, 20, 8]) > 6), 'not the bore')
  // A clean plate: no dots.
  assert.equal(findDots(rawCloud(plate, { spacing: 0.3, seed: 6, table: null })).dots.length, 0)
  // No colour, but an intensity (K13): the same dots, by it, whatever its range (here 0 to 65535).
  const lumaOf = (C, i) => 0.299 * C[3 * i] + 0.587 * C[3 * i + 1] + 0.114 * C[3 * i + 2]
  const intensity = Float32Array.from({ length: c.count }, (_, i) => lumaOf(c.colors, i) * 257)
  const byI = findDots({ ...c, colors: null, intensity }).dots
  for (const m of c.truth.markers) assert.ok(byI.some((d) => near(d.centre, m.centre) < 1 && d.d === m.d && d.how.includes('intensity')), `the ${m.d} mm dot at ${m.centre}, by intensity`)
  assert.equal(byI.length, c.truth.markers.length)
})

test('the operations check their numbers, and each says what it did', () => {
  assert.equal(checkStep('strays', {}).strength, 'light')
  assert.throws(() => checkStep('strays', { strength: 'wild' }), /Strength/)
  assert.throws(() => checkStep('isolate', { rate: 200 }), /0 to 100/)
  assert.throws(() => checkStep('base', { points: [[0, 0, 0], [1, 1, 1], [2, 2, 2]] }), /on a line/)
  const flipped = checkStep('base', { points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], towards: [0, 0, -5] })
  assert.deepEqual(flipped.plane.normal.map((x) => Math.round(x) + 0), [0, 0, -1])
  assert.throws(() => checkStep('markers', { sizes: [40] }), /1 to 10/)
  assert.throws(() => checkStep('simplify', { spacing: -1 }), /0.01 to 50/)
  const r = OPS.base.apply(messy, checkStep('base', {}))
  assert.ok(r.did.found && r.did.removed > 0 && r.did.plane.normal[2] > 0.99)
  const s = OPS.smooth.apply(messy, checkStep('smooth', { limit: 0.02 }))
  assert.ok(s.did.moved.max <= 0.02 && s.cloud.count === messy.count)
})

test('walls and background far from the part go; what is near it, and the part, stay (K8)', () => {
  // The plate, a wall 40 mm behind it, and a block 3 to 6 mm beside it (kept: within the distance).
  const scene = rawCloud(union(plate, box([0, 80, 0], [60, 82, 15]), box([63, 10, 0], [66, 20, 5])), { spacing: 0.6, seed: 8, table: null })
  const P = scene.positions
  const where = (i) => (P[3 * i + 1] > 70 ? 'wall' : P[3 * i] > 62 ? 'block' : 'plate')
  const r = farMask(scene, { distance: 10 })
  const n = { wall: [0, 0], block: [0, 0], plate: [0, 0] }
  for (let i = 0; i < scene.count; i++) {
    n[where(i)][1]++
    if (r.mask[i]) n[where(i)][0]++
  }
  assert.deepEqual([n.wall[0], n.block[0], n.plate[0]], [n.wall[1], 0, 0], JSON.stringify(n))
  // The part named by a point on it: the wall kept as the part, the plate 40 mm off it taken.
  const w = farMask(scene, { distance: 10, keep: [[30, 81, 10]] })
  let plateTaken = 0
  for (let i = 0; i < scene.count; i++) if (w.mask[i] && where(i) === 'plate') plateTaken++
  assert.equal(plateTaken, n.plate[1])
  assert.equal(checkStep('far', {}).distance, 10)
  assert.throws(() => checkStep('far', { distance: 0 }), /0.5 to 1000/)
})

test('smoothing only a selection: the points outside it do not move (K34)', () => {
  const c = rawCloud(plate, { spacing: 0.5, seed: 9, table: null, noise: 0.05 })
  const selection = { kind: 'box', min: [0, 0, 7], max: [30, 40, 9] }
  const r = OPS.smooth.apply(c, checkStep('smooth', { strength: 1, selection }))
  const inside = selectionMask(selection, c)
  let movedOut = 0
  let movedIn = 0
  for (let i = 0; i < c.count; i++) {
    const moved = [0, 1, 2].some((a) => r.cloud.positions[3 * i + a] !== c.positions[3 * i + a])
    if (moved && !inside[i]) movedOut++
    if (moved && inside[i]) movedIn++
  }
  assert.equal(movedOut, 0)
  assert.ok(movedIn > 100)
})

test('marker blocks: a set of them, and two joined by their mat, told from the part, which is kept first even where the chain outnumbers it', () => {
  // What each piece holds, by the scene's labels.
  const holds = (sc, s, k) => {
    const c = { part: 0, block: 0 }
    for (let i = 0; i < sc.count; i++) if (s.labels[i] === k) sc.labels[i] === LABEL.part ? c.part++ : sc.labels[i] === LABEL.block && c.block++
    return c
  }
  for (const part of [cyl('z', [0, 0, 0], 20, 0, 30), plate]) {
    const sc = blockScene(part, { spacing: 0.5, seed: 3 })
    const s = scorePieces(sc)
    // The chain (two blocks on a strip of mat) outnumbers the part, and is no part.
    const chain = s.pieces.find((p) => p.kind === 'marker' && p.max.some((v, a) => v - p.min[a] > BLOCK_MAX))
    assert.ok(chain && chain.count > s.pieces[0].count, JSON.stringify(s.pieces.slice(0, 5)))
    assert.equal(s.pieces[0].kind, 'part')
    assert.equal(holds(sc, s, 0).block, 0)
    assert.equal(holds(sc, s, 0).part, sc.labels.filter((l) => l === LABEL.part).length)
    // Every block's points in a marker piece: the four blocks and the mat under two of them.
    const inMarker = s.pieces.filter((p) => p.kind === 'marker').reduce((n, p) => n + holds(sc, s, p.k).block, 0)
    assert.ok(inMarker > 0.95 * sc.labels.filter((l) => l === LABEL.block).length, `${inMarker} block points in marker pieces`)
  }
  // A part as small as the blocks, and of their shape: none is taken for one, joined by a mat or not.
  for (const chain of [0, 2]) {
    const s = scorePieces(blockScene(box([0, 0, 0], [22, 22, 22]), { spacing: 0.5, seed: 3, chain }))
    assert.equal(s.pieces.filter((p) => p.kind === 'marker').length, 0, `chain ${chain}`)
  }
  // No blocks round a part on its table: nothing is.
  assert.equal(scorePieces(rawCloud(plate, { spacing: 0.5, seed: 4, clamp: true, specks: 5 })).pieces.filter((p) => p.kind === 'marker').length, 0)
})

/** Clouds put together: positions and labels; normals only where every one has them. */
function joinClouds(...cs) {
  const count = cs.reduce((n, c) => n + c.count, 0)
  const positions = new Float32Array(3 * count)
  const labels = new Int32Array(count)
  let at = 0
  for (const c of cs) {
    positions.set(c.positions.subarray(0, 3 * c.count), 3 * at)
    labels.set(c.labels.subarray(0, c.count), at)
    at += c.count
  }
  return { positions, labels, count }
}

/**
 * Flat patches w × w mm, points `spacing` apart, at each of `at` ([x, y, z] corners) in the plane through them,
 * labelled; with lines, only a lattice of lines `lines` mm apart (a mat's printed grid, the white between unseen).
 */
function patches(at, { w = 14, spacing = 0.5, label = LABEL.block, seed = 5, axes = [[1, 0, 0], [0, 1, 0]], lines = 0 } = {}) {
  const r = rng(seed)
  const P = []
  const onLine = (u, v) => !lines || u % lines < 0.6 || v % lines < 0.6
  for (const c of at) for (let u = 0; u < w; u += spacing) for (let v = 0; v < w; v += spacing) {
    if (!onLine(u, v)) continue
    const j = [(r() - 0.5) * 0.2 * spacing, (r() - 0.5) * 0.2 * spacing]
    P.push(...[0, 1, 2].map((a) => c[a] + (u + j[0]) * axes[0][a] + (v + j[1]) * axes[1][a]))
  }
  return { positions: Float32Array.from(P), labels: new Int32Array(P.length / 3).fill(label), count: P.length / 3 }
}

test('a table apart from the part, no base found for it, is not taken for the part (K75)', () => {
  // A part 2 mm over a table larger than it, and past the table's edge, below it, something else (its far side, a
  // wall): with things on both sides the base finder refuses the table, and by size the table was the part.
  const part = moved(rawCloud(box([0, 0, 0], [30, 20, 10]), { spacing: 0.5, seed: 21, table: null }), poseOf([0, 0, 0], [45, 50, 2]))
  const r = rng(22)
  const P = Array.from(part.positions.subarray(0, 3 * part.count))
  for (let y = 0; y <= 120; y += 0.5) for (let x = 0; x <= 120; x += 0.5) P.push(x + (r() - 0.5) * 0.1, y + (r() - 0.5) * 0.1, (r() - 0.5) * 0.04)
  for (let y = 0; y <= 40; y += 0.5) for (let x = 140; x <= 180; x += 0.5) P.push(x, y, -20 + (r() - 0.5) * 0.04)
  const c = { positions: Float32Array.from(P), count: P.length / 3 }
  assert.equal(findBase(c), null)
  const s = scorePieces(c)
  assert.equal(s.pieces[0].kind, 'part')
  assert.ok(Math.abs(s.pieces[0].count - part.count) < 0.01 * part.count, `the part ${s.pieces[0].count} of ${part.count}`)
  const table = s.pieces.find((p) => p.kind === 'base')
  assert.ok(table?.apart && table.count > 50000)
  assert.ok(s.tableApart.normal[2] > 0.99, JSON.stringify(s.tableApart))
  // A plate with a boss on its face is one piece: its face is not a table.
  assert.equal(scorePieces(rawCloud(union(box([0, 0, 0], [80, 80, 3]), cyl('z', [40, 40, 0], 6, 0, 12)), { spacing: 0.5, seed: 23, table: null })).tableApart, undefined)
})

test('the marker mat: in pieces in a plane of its own, taken; a plate’s own pieces in its plane, kept; blocks on a tilted base', () => {
  const part = rawCloud(cyl('z', [0, 0, 0], 20, 0, 30), { spacing: 0.5, seed: 6, table: null })
  // A lattice of the mat's lines, seen in four pieces off to one side, upright (a plane the part is not on).
  const side = [[60, -30, 0], [60, -10, 5], [60, 8, -6], [60, 25, 2]]
  const sc = joinClouds(part, patches(side, { axes: [[0, 1, 0], [0, 0, 1]], lines: 3 }))
  const s = scorePieces(sc)
  assert.equal(s.pieces[0].kind, 'part')
  const mat = s.pieces.filter((p) => p.kind === 'marker')
  assert.equal(mat.length, 4, JSON.stringify(s.pieces.slice(0, 6)))
  assert.ok(mat.every((p) => p.mat))
  // A plate with three bits of its own top face apart from it: they lie in its plane, and stay as they were.
  const plateCloud = rawCloud(box([0, 0, 0], [60, 40, 3]), { spacing: 0.5, seed: 7, table: null })
  const own = scorePieces(joinClouds(plateCloud, patches([[70, 0, 3], [70, 20, 3], [-25, 10, 3]], { w: 10, label: LABEL.part })))
  assert.equal(own.pieces.filter((p) => p.kind === 'marker').length, 0, JSON.stringify(own.pieces.slice(0, 5)))
  // Blocks on a table, the whole tilted 35° and 20°: measured on the table, each is found.
  const onTable = (radius) => {
    const blocks = blockScene(cyl('z', [0, 0, 0], radius, 0, 30), { spacing: 0.5, seed: 3, chain: 0, ring: 75 })
    const table = patches([[-130, -130, -0.05]], { w: 260, spacing: 0.8, label: LABEL.table })
    const tilted = moved(joinClouds(blocks, table), poseOf([35, 20, 0], [0, 0, 0]))
    return scorePieces({ positions: tilted.positions, count: tilted.count })
  }
  const t = onTable(25)
  assert.ok(t.base, 'the table found')
  assert.equal(t.pieces.filter((p) => p.kind === 'marker' && !p.mat).length, 4, JSON.stringify(t.pieces.slice(0, 6)))
  assert.equal(t.pieces[0].kind, 'part')
  assert.ok(t.pieces[0].count > 1.5 * t.pieces[1].count)
  // A part 40 mm across, faceted as the scan sees a cylinder, reads as a block too: then none is taken.
  assert.equal(onTable(20).pieces.filter((p) => p.kind === 'marker').length, 0)
})

test('selections: a piece by a point on it; a selection grown and shrunk', () => {
  const c = rawCloud(plate, { spacing: 0.5, seed: 4, table: null, specks: 3 })
  const speck = Array.from({ length: c.count }, (_, i) => i).find((i) => c.labels[i] === LABEL.speck)
  const one = selectionMask({ kind: 'connected', point: [...c.positions.subarray(3 * speck, 3 * speck + 3)] }, c)
  const t = tally(c, one)
  assert.ok(t.speck[0] > 0 && t.speck[0] < t.speck[1] && t.part[0] === 0)
  const part = selectionMask({ kind: 'connected', point: [30, 20, 8] }, c)
  assert.equal(tally(c, part).part[0], tally(c, part).part[1])
  const sphere = { kind: 'sphere', centre: [30, 20, 8], radius: 3 }
  const s = countSet(selectionMask(sphere, c))
  const grown = countSet(selectionMask({ kind: 'grow', of: sphere, by: 1 }, c))
  const shrunk = countSet(selectionMask({ kind: 'shrink', of: sphere, by: 1 }, c))
  // On a flat face the area goes as the radius squared: 4² and 2² against 3².
  assert.ok(Math.abs(grown / s - 16 / 9) < 0.25 && Math.abs(shrunk / s - 4 / 9) < 0.15, `${shrunk} ${s} ${grown}`)
  assert.equal(components(c, 2).sizes[0], tally(c, part).part[1])
})

test('one click on a job: the scan checked, its steps added together and undone together', async () => {
  const dir = path.join(tmp, 'tidy')
  fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
  const raw = rawCloud(plate, { spacing: 0.5, seed: 11, table: 'turntable', specks: 6, markers: [{ d: 6, n: 3 }] })
  writeCloudPly(path.join(dir, 'input', 'plate.ply'), raw)
  await runClean({ dir, name: 'plate' }, { log: () => {}, stage: () => {} })
  const clean = new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name: 'plate' }), dirOf: () => dir, log: () => {} })
  const check = await clean.analyse('j', 'check')
  assert.ok(check.base && check.dots >= 3 && check.pieces > 1, JSON.stringify(check))
  assert.deepEqual(check.steps.map((s) => s.op), ['base', 'isolate', 'markers', 'strays'])
  const v = await clean.tidy('j')
  assert.equal(v.steps.length, 4)
  assert.ok(v.steps.every((s) => s.by === 'app'))
  const part = raw.labels.filter((l) => l === LABEL.part || l === LABEL.marker).length
  assert.ok(v.current.count > 0.95 * part && v.current.count < 1.08 * part, `${v.current.count} left of the part's ${part}`)
  const back = await clean.undo('j')
  assert.equal(back.steps.length, 0, 'one undo takes the lot')
  const pieces = await clean.analyse('j', 'pieces', { first: 1000 })
  assert.equal(pieces.first.length, 1000)
  assert.equal(pieces.pieces[0].kind, 'part')
})

test('the scan check: too noisy to fix is said, and a clean scan is not (K14)', async () => {
  const check = async (name, opts) => {
    const dir = path.join(tmp, name)
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'out'), { recursive: true })
    writeCloudPly(path.join(dir, 'input', 'p.ply'), rawCloud(plate, { spacing: 0.5, seed: 12, table: null, ...opts }))
    await runClean({ dir, name }, { log: () => {}, stage: () => {} })
    return new CleanJobs({ get: () => ({ id: 'j', purpose: 'clean', status: 'done', name }), dirOf: () => dir, log: () => {} }).analyse('j', 'check')
  }
  const noisy = await check('noisy', { noise: 0.25 })
  assert.equal(noisy.tooNoisy, true, JSON.stringify(noisy))
  assert.ok(noisy.words.some((w) => /^too noisy to fix: [\d.]+ mm of scatter/.test(w)))
  assert.equal(noisy.steps.at(-1).params.strength, 'medium')
  const fine = await check('fine', { noise: 0.01 })
  assert.equal(fine.tooNoisy, false)
  assert.ok(!fine.words.some((w) => /too noisy/.test(w)))
})

test('a Revo marker: its flat disc on a curved part found by none of the searches, taken from its marker file and the surface put back (K52)', () => {
  // A cylinder 40 mm in radius, its top along y; where the marker was, Revo's flat disc 11 mm across at the top's height.
  const R = 40
  const pts = []
  for (let y = -15; y <= 15; y += 0.25) {
    for (let x = -15; x <= 15; x += 0.25) {
      if (Math.hypot(x, y) < REVO_FILL / 2) continue
      pts.push(x, y, Math.sqrt(R * R - x * x) - R)
    }
  }
  for (let y = -5.5; y <= 5.5; y += 0.25) for (let x = -5.5; x <= 5.5; x += 0.25) if (Math.hypot(x, y) < REVO_FILL / 2) pts.push(x, y, 0)
  const cloud = { count: pts.length / 3, positions: Float32Array.from(pts) }
  const off = (P, i) => Math.abs(Math.hypot(P[3 * i], P[3 * i + 2] + R) - R)
  const worst = (c) => {
    let w = 0
    for (let i = 0; i < c.count; i++) if (Math.hypot(c.positions[3 * i], c.positions[3 * i + 1]) < 5) w = Math.max(w, off(c.positions, i))
    return w
  }
  assert.ok(worst(cloud) > 0.25, `the disc lies ${worst(cloud)} mm off the part`)
  assert.equal(findDots(cloud).dots.length, 0)
  const p = OPS.markers.check({})
  const r = OPS.markers.apply(cloud, p, { markers: [{ k: 0, centre: [0, 0, 0], normal: [0, 0, 1] }] })
  assert.equal(r.did.fromFiles, 1)
  assert.equal(r.did.taken, 1)
  assert.ok(worst(r.cloud) < 0.05, `filled ${worst(r.cloud)} mm off the part`)
  // Without its file, or told not to read it, the disc stays.
  assert.equal(OPS.markers.apply(cloud, p).did.taken, 0)
  assert.equal(OPS.markers.apply(cloud, OPS.markers.check({ files: false }), { markers: [{ k: 0, centre: [0, 0, 0], normal: [0, 0, 1] }] }).did.taken, 0)
  // A scan's own marker file read where the scan stands; a frame's (of no scan's name) left to the alignment.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k52-'))
  try {
    fs.mkdirSync(path.join(dir, 'input'))
    fs.writeFileSync(path.join(dir, 'input', 'part.mkf'), writeMarkerFile([[1, 2, 3]]))
    fs.writeFileSync(path.join(dir, 'input', 'fuse.mkf'), writeMarkerFile([[0, 0, 0], [5, 5, 5]]))
    const pose = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]
    const got = markersPlaced(dir, [{ k: 0, name: 'part.ply', pose }])
    assert.equal(got.length, 1)
    assert.deepEqual(got[0].centre.map((x) => +x.toFixed(6)), [8, 1, 3])
    assert.deepEqual(got[0].normal, [0, 0, 1])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a Revo marker cut out and its place left empty: the hole filled from its marker file, not one at the scan’s edge (K52)', () => {
  // The same cylinder, 11 mm empty at the middle and at its edge.
  const R = 40
  const pts = []
  for (let y = -15; y <= 15; y += 0.25) for (let x = -15; x <= 15; x += 0.25) if (Math.hypot(x, y) >= REVO_FILL / 2 && Math.hypot(x, y - 15) >= REVO_FILL / 2) pts.push(x, y, Math.sqrt(R * R - x * x) - R)
  const cloud = { count: pts.length / 3, positions: Float32Array.from(pts) }
  assert.equal(findDots(cloud).dots.length, 0, 'wider than any sticker the search by shape looks for')
  const markers = [[0, 0, 0], [0, 15, 0]].map((centre) => ({ k: 0, centre, normal: [0, 0, 1] }))
  const r = OPS.markers.apply(cloud, OPS.markers.check({}), { markers })
  assert.deepEqual([r.did.fromFiles, r.did.taken], [1, 1])
  const P = r.cloud.positions
  let filled = 0
  for (let i = 0; i < r.cloud.count; i++) {
    if (Math.hypot(P[3 * i], P[3 * i + 1]) >= 5) continue
    filled++
    assert.ok(Math.abs(Math.hypot(P[3 * i], P[3 * i + 2] + R) - R) < 0.05)
  }
  assert.ok(filled > 800, `${filled} points in the hole`)
  // Its place alone, no normal in the file: the surface's round it.
  assert.equal(OPS.markers.apply(cloud, OPS.markers.check({}), { markers: markers.map((m) => ({ ...m, normal: null })) }).did.taken, 1)
})

test('the nearest point found ring by ring is the one a search of every cell within reach finds, ties and all', () => {
  let r = 77
  const R = () => (r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296
  const n = 900
  const spread = (span, step) => Float64Array.from({ length: 3 * n }, () => Math.round((span * R()) / step) * step)
  const clouds = {
    strewn: [spread(20, 1e-6), 1.5],
    'on a lattice, many as far as others and in one place': [spread(9, 0.5), 1],
    // Its box of cells is too large to keep: the table's own search.
    'two lumps far apart': [spread(8, 0.25).map((v, i) => v + (i % 2 ? 0 : 9000)), 0.9],
  }
  let found = 0
  let none = 0
  for (const [name, [P, cell]] of Object.entries(clouds)) {
    const N = Float64Array.from({ length: 3 * n }, () => R() - 0.5)
    const grid = new Grid(P, n, cell)
    for (let q = 0; q < 1500; q++) {
      const i = Math.floor(R() * n)
      const off = q % 5 ? 4 : 40
      const at = [0, 1, 2].map((a) => P[3 * i + a] + (q % 3 ? off * (R() - 0.5) : Math.round(2 * (R() - 0.5)) / 2))
      const reach = [0.5, 1, 2.75, 7][q % 4]
      const way = q % 2 ? [R() - 0.5, R() - 0.5, R() - 0.5] : null
      let want = -1
      let bd = reach * reach
      grid.near(...at, reach, (j, d2) => {
        if (d2 < bd && (!way || N[3 * j] * way[0] + N[3 * j + 1] * way[1] + N[3 * j + 2] * way[2] > 0)) {
          bd = d2
          want = j
        }
      })
      const out = [0]
      const got = way ? grid.closest(...at, reach, out, N, ...way) : grid.closest(...at, reach, out)
      assert.deepEqual([got, out[0]], [want, bd], `${name}, search ${q}`)
      if (want < 0) none++
      else found++
    }
  }
  assert.ok(found > 1000 && none > 300, `${found} found, ${none} with nothing in reach`)
})

test('the pieces found cell by cell are those of every pair of points tried, numbered by size, then by their lowest point', () => {
  let r = 5
  const R = () => (r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296
  const plain = ({ positions: P, count: n }, gap, only) => {
    const of = Array.from({ length: n }, (_, i) => (only && !only[i] ? -1 : i))
    const seen = new Uint8Array(n)
    const groups = []
    for (let i = 0; i < n; i++) {
      if (of[i] < 0 || seen[i]) continue
      const group = [i]
      seen[i] = 1
      for (const a of group) {
        for (let b = 0; b < n; b++) {
          if (of[b] < 0 || seen[b]) continue
          const [x, y, z] = [0, 1, 2].map((k) => P[3 * a + k] - P[3 * b + k])
          if (x * x + y * y + z * z > gap * gap) continue
          seen[b] = 1
          group.push(b)
        }
      }
      groups.push(group)
    }
    groups.sort((a, b) => b.length - a.length || a[0] - b[0])
    const labels = new Int32Array(n).fill(-1)
    groups.forEach((g, k) => g.forEach((i) => (labels[i] = k)))
    return { labels, sizes: groups.map((g) => g.length) }
  }
  const n = 700
  const cloudOf = (at) => ({ count: n, positions: Float32Array.from({ length: 3 * n }, (_, i) => at(Math.floor(i / 3), i % 3)) })
  const clouds = {
    strewn: cloudOf(() => 12 * R()),
    'on a lattice': cloudOf(() => Math.round(9 * R())),
    'a sheet and lumps': cloudOf((i, a) => (i % 3 ? (a === 2 ? 0.1 * R() : 20 * R()) : 4 * (i % 5) + R())),
    'strays far off': cloudOf((i, a) => (i % 50 ? 10 * R() : 1e6 * (i % 7) * (a + 1) - 3e6)),
    'a broken file\'s strays': cloudOf((i) => (i % 90 ? 10 * R() : 3e9 * (1 + (i % 4)))),
  }
  const some = Uint8Array.from({ length: n }, () => (R() < 0.6 ? 1 : 0))
  let many = 0
  for (const [name, cloud] of Object.entries(clouds)) {
    for (const gap of [0.4, 1, 1.5, 4]) {
      for (const only of [null, some]) {
        const got = components(cloud, gap, only)
        assert.deepEqual(got, plain(cloud, gap, only), `${name}, ${gap} mm${only ? ', some of the points' : ''}`)
        if (got.sizes.length > 5) many++
      }
    }
  }
  assert.ok(many > 15, `${many} in several pieces`)
  assert.deepEqual(components(clouds.strewn, 1, new Uint8Array(n)), { labels: new Int32Array(n).fill(-1), sizes: [] })
})
