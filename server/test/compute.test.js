// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The graphics card held to the processor (CAPTURE.md Y55): the same frames
// binned by the helper on the card and by fuse.js's Cells must give the same
// cells, the same frame counts, and sums equal but for the order they were
// added in; the fused clouds agree to 0.001 mm. Where there is no helper built
// or no NVIDIA card, the card's tests are skipped and say so; the choice of
// "GPU, CPU or Auto" is tested everywhere.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { Cells, fuseFrames } from '../src/capture/fuse.js'
import { openFrames } from '../src/capture/brands/revopoint/frames.js'
import { cardCells, cardCentres, cardInfo, chooseCells, helperPath } from '../src/capture/compute.js'
import { lineCentres } from '../src/capture/centres.js'
import { readCalibration } from '../src/capture/brands/revopoint/calibration.js'
import { laserPictures } from '../src/capture/brands/revopoint/lines.js'
import { makeParam, renderFrame, planeLine, surface, step, CROSS17 } from './revorig.js'
import { Grid } from '../src/cloud/grid.js'
import { poseOf, depthBlob, pointsBlob, makeProject, tempDir, removeMade } from './revoproject.js'

after(removeMade)

const helper = helperPath()
const card = await cardInfo(helper)
const noCard = card ? false : helper ? 'no NVIDIA card the helper can use' : 'the helper is not built (scripts/build-capture-helper.mjs)'

/** A pose turned about all three axes, then shifted. */
function turned(a, b, c, t) {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]
  const r = [cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc, cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc, -sb, sa * cb, ca * cb]
  return [r[0], r[1], r[2], t[0], r[3], r[4], r[5], t[1], r[6], r[7], r[8], t[2], 0, 0, 0, 1]
}

/** Frames of seeded random points, some with weights, some put exactly on cells' edges. */
function frames(spacing, count = 6, n = 40000) {
  let seed = 7
  const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296)
  const out = []
  for (let f = 0; f < count; f++) {
    const pts = new Float32Array(3 * n)
    for (let i = 0; i < 3 * n; i++) pts[i] = (rand() - 0.5) * 60 + (i % 3 === 2 ? 300 : 0)
    // A few hundred points on edges of the grid (in the frame's own camera, so placed they need not stay there).
    for (let i = 0; i < 300; i++) pts[3 * i] = Math.round(pts[3 * i] / spacing) * spacing
    const weights = f % 2 ? Float32Array.from({ length: n }, () => (rand() < 0.05 ? 0 : 0.5 + rand())) : null
    out.push({ pts, weights, pose: f === 0 ? poseOf(0) : turned(rand() * 0.3, rand() * 0.3, rand() * 0.3, [rand() * 5, rand() * 5, rand() * 5]) })
  }
  return out
}

/** Sums sorted by cell, so two tables filled in different orders can be compared. */
function byCell(s) {
  const order = Array.from({ length: s.count }, (_, i) => i)
  const k = s.key
  order.sort((a, b) => k[3 * a] - k[3 * b] || k[3 * a + 1] - k[3 * b + 1] || k[3 * a + 2] - k[3 * b + 2])
  return order
}

test('the card bins the same cells, frames and sums as the processor', { skip: noCard }, async () => {
  for (const spacing of [0.05, 0.3]) {
    const cpu = new Cells(spacing)
    const gpu = await cardCells(spacing, { helper })
    for (const [i, f] of frames(spacing).entries()) {
      cpu.add(f.pts, f.weights, f.pose, i)
      await gpu.add(f.pts, f.weights, f.pose, i)
    }
    const a = cpu.sums()
    const b = await gpu.sums()
    await gpu.close()
    assert.equal(b.count, a.count, `at ${spacing} mm the same number of cells`)
    const oa = byCell(a)
    const ob = byCell(b)
    let worst = 0
    for (let j = 0; j < a.count; j++) {
      const i = oa[j]
      const k = ob[j]
      for (let d = 0; d < 3; d++) assert.equal(b.key[3 * k + d], a.key[3 * i + d])
      assert.equal(b.frames[k], a.frames[i])
      const close = (x, y) => (worst = Math.max(worst, Math.abs(x - y)))
      close(b.w[k], a.w[i])
      for (let d = 0; d < 3; d++) close(b.sum[3 * k + d], a.sum[3 * i + d])
      for (let d = 0; d < 6; d++) close(b.q[6 * k + d], a.q[6 * i + d])
      for (let d = 0; d < 3; d++) close(b.v[3 * k + d], a.v[3 * i + d])
    }
    // Only the order of adding differs: the sums agree to the last few bits of a double.
    assert.ok(worst < 1e-9, `at ${spacing} mm the sums differ by up to ${worst}`)
  }
})

test('a project fused on the card and on the processor gives the same cloud to 0.001 mm', { skip: noCard }, async () => {
  const poses = [poseOf(0), poseOf(8, [3, -2, 1.5]), poseOf(-15, [-6, 4, -2])]
  for (const project of [
    makeProject({ frames: poses.map((pose) => ({ pose, blob: depthBlob(pose, 1600, 1200, 13) })) }),
    makeProject({ kind: 'points', frames: poses.map((pose) => ({ pose, blob: pointsBlob(pose, 500) })), lineType: 2 }),
  ]) {
    const workDir = tempDir('s2c-compute-work-')
    const cpu = await fuseFrames(project, { open: openFrames, spacing: 0.2, workDir, makeCells: (await chooseCells('cpu')).makeCells })
    const gpu = await fuseFrames(project, { open: openFrames, spacing: 0.2, workDir, makeCells: (await chooseCells('gpu', { helper })).makeCells })
    assert.equal(gpu.cloud.count, cpu.cloud.count)
    // The card's cells come back in another order: each matched to the processor's nearest point. Two cells' means
    // either side of an edge can round to one float32 position, so any processor point as near counts as the twin.
    const g = new Grid(cpu.cloud.positions, cpu.cloud.count, 0.2)
    let worst = 0
    for (let k = 0; k < gpu.cloud.count; k++) {
      let best = Infinity
      const near = []
      g.near(gpu.cloud.positions[3 * k], gpu.cloud.positions[3 * k + 1], gpu.cloud.positions[3 * k + 2], 0.05, (j, d2) => {
        near.push([j, d2])
        best = Math.min(best, d2)
      })
      assert.ok(near.length, 'every point of the card has its twin within 0.05 mm')
      worst = Math.max(worst, Math.sqrt(best))
      const twins = near.filter(([, d2]) => d2 <= best + 1e-12).map(([j]) => cpu.cloud.frames[j])
      assert.ok(twins.includes(gpu.cloud.frames[k]), `the card's point seen by ${gpu.cloud.frames[k]} frames, its twin by ${twins}`)
    }
    assert.ok(worst < 0.001, `the card's points lie up to ${worst} mm from the processor's`)
  }
})

test('the card says plainly when a distance is too fine for it, and when it cannot finish', { skip: noCard }, async () => {
  const gpu = await cardCells(0.05, { helper, maxCells: 1000 })
  const f = frames(0.05, 1)[0]
  await assert.rejects(
    (async () => {
      await gpu.add(f.pts, null, f.pose, 0)
      await gpu.sums()
    })(),
    (e) => e.code === 'fuse-too-fine' && /larger point distance/.test(e.message),
  )
  await gpu.close()
  const bad = await cardCells(-1, { helper })
  await assert.rejects(
    (async () => {
      await bad.add(f.pts, null, f.pose, 0)
      await bad.sums()
    })(),
    (e) => e.code === 'card-failed' && /did not begin as this helper knows it/.test(e.message),
  )
  await bad.close()
})

test("the card finds the laser lines' centres the processor finds, to the last bit", { skip: noCard }, async () => {
  const cal = readCalibration(makeParam())
  const frames = [surface(300, 0.1, -0.05), step(200, 420, 10)].map((on) => laserPictures(renderFrame(cal, { family: 0, lines: CROSS17.map(planeLine), on })))
  // And a picture of noise with bright patches and blooms: every branch of the finder, a great many ridges a row.
  let seed = 3
  const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296)
  const noise = new Uint8Array(1600 * 1200).map((_, i) => (i % 1600 < 900 ? Math.floor(rand() * 256) : 20 + (Math.floor(i / 40) % 7 === 0 ? 235 : 0)))
  for (const opts of [{ rowFrom: 2 }, { rowFrom: 5, rowTo: 1100, step: 3, level: 0.2, maxWidth: 12 }]) {
    const card = await cardCentres(1600, 1200, opts)
    try {
      for (const pics of [...frames.map((f) => [f.left, f.right]), [noise]]) {
        const got = await card.centres(pics)
        pics.forEach((pic, k) => {
          const want = lineCentres(pic, 1600, 1200, opts)
          for (let y = 0; y < 1200; y++) {
            if (want[y] === null) { assert.equal(got[k][y], null, `row ${y} not looked at`); continue }
            assert.deepEqual(Array.from(got[k][y]), Array.from(want[y]), `picture ${k} row ${y}`)
            assert.deepEqual(Array.from(got[k].widths[y]), Array.from(want.widths[y]), `picture ${k} row ${y} widths`)
          }
        })
      }
    } finally {
      await card.close()
    }
  }
})

test('GPU, CPU or Auto: the processor when asked or when there is no card, the card refused in plain words', async () => {
  const none = path.join(tempDir('s2c-compute-'), 'no-helper.exe')
  assert.equal((await chooseCells('cpu')).where, 'cpu')
  assert.equal((await chooseCells('auto', { helper: null })).where, 'cpu')
  assert.equal((await chooseCells('auto', { helper: none })).where, 'cpu')
  await assert.rejects(chooseCells('gpu', { helper: null }), (e) => e.code === 'card-unavailable' && /not here/.test(e.message))
  await assert.rejects(cardCells(0.1, { helper: null }), { code: 'card-unavailable' })
  if (card) {
    const c = await chooseCells('auto', { helper })
    assert.equal(c.where, 'gpu')
    assert.match(c.card.name, /NVIDIA|GeForce|RTX|Quadro|Tesla/i)
  }
})
