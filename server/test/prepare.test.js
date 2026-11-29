// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Prepare the scan: the box kept in the file's coordinates and found again in
// another run's axes, the cuts it makes, the settings checked; the job store
// running to the axes check to show it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makePrepare, boxInRun, boxCuts, prepareInRun, describeBox, SMOOTH, smoothWords } from '../src/prepare.js'
import { frameOf } from '../src/hints.js'
import { JobStore } from '../src/jobs.js'
import { omittedOf } from '../src/provenance.js'

const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-3)
// A quarter turn about Z, moved: p ↦ R·p + t.
const turned = frameOf({ applied: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [10, -5, 2] } })

test('a box set in one run’s axes is the same stretch of scan in another’s', () => {
  const p = makePrepare({ box: { min: [-20, -10, 0], max: [20, 10, 8] }, smooth: 'light', fillHolesMm: 5 }, turned)
  assert.equal(p.box.length, 8)
  const back = boxInRun(p, turned)
  assert.ok(close(back.min, [-20, -10, 0]) && close(back.max, [20, 10, 8]))
  // The file's own axes: the quarter turn and the move undone — x and y swapped.
  const plain = boxInRun(p, frameOf(null))
  assert.ok(close(plain.min, [-5, -10, -2]) && close(plain.max, [15, 30, 6]))
  assert.deepEqual(prepareInRun(p, turned).smooth, 'light')
  assert.equal(prepareInRun(p, turned).fillHolesMm, 5)
  assert.equal(boxInRun({ box: null }, turned), null)
})

test('the settings are checked', () => {
  const f = frameOf(null)
  assert.throws(() => makePrepare({ box: { min: [0, 0, 0], max: [10, 10, 0] } }, f), /more than 0\.1 mm across/)
  assert.throws(() => makePrepare({ box: { min: [0, 0], max: [1, 1, 1] } }, f), /lowest and highest corners/)
  assert.throws(() => makePrepare({ smooth: 'lots' }, f), /Smoothing is one of none, light, medium/)
  assert.throws(() => makePrepare({ fillHolesMm: -1 }, f), /0 to 100 mm/)
  assert.deepEqual(makePrepare({}, f), { box: null, smooth: 'none', fillHolesMm: null })
})

test('smoothing a texture away takes bumps a few millimetres across and lets the edges go, and says so', () => {
  assert.equal(makePrepare({ smooth: 'texture' }, frameOf(null)).smooth, 'texture')
  // Kept, a logo's steep sides are edges and the texture stays: the texture level does not keep them.
  assert.deepEqual(SMOOTH.texture, { keepEdges: false, limit: 0.8, size: 3 })
  for (const level of ['light', 'medium']) assert.equal(SMOOTH[level].keepEdges, true)
  const t = smoothWords('texture')
  assert.match(t.step, /texture away \(bumps up to 3 mm across, no point moved more than 0\.8 mm\)/)
  assert.match(t.note, /sharp edges rounded off/)
  assert.deepEqual(smoothWords('light'), { step: 'smoothed the scan (light: no point moved more than 0.05 mm)', note: 'scatter evened out; sharp edges kept as scanned' })
  assert.equal(smoothWords('none'), null)
})

test('a box cuts only where its sides fall inside the scan', () => {
  const bounds = { min: [-50, -20, -2], max: [50, 20, 30] }
  assert.deepEqual(boxCuts({ min: [-60, -10, 0], max: [40, 25, 40] }, bounds), [
    { plane: 'YZ', offset: 40, keep: 'minus', cap: false },
    { plane: 'XZ', offset: -10, keep: 'plus', cap: false },
    { plane: 'XY', offset: 0, keep: 'plus', cap: false },
  ])
  assert.deepEqual(boxCuts({ min: [-60, -30, -5], max: [60, 30, 40] }, bounds), [], 'the whole scan inside: nothing to cut')
  assert.equal(describeBox({ min: [-1, 0, 2.25], max: [3, 4, 5] }), '(-1.0, 0.0, 2.3) to (3.0, 4.0, 5.0) mm')
  assert.deepEqual(omittedOf({ clip: { min: [0, 0, 0], max: [1, 1, 1] } }).map((o) => o.why), ['cut away in Prepare the scan'])
})

test('the job store: prepared in the last run’s axes, and run to the axes check to show it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-prep-'))
  const specs = []
  const s = new JobStore({
    dir,
    engine: null,
    settings: { get: () => ({}) },
    runners: {
      run: async (spec) => {
        specs.push(structuredClone(spec))
        if (spec.checkAxes && !spec.axesConfirmed) return { status: 'waiting', frame: turned, warnings: [] }
        return { status: 'not_done', frame: turned, review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'profile', warnings: [] }
      },
      edit: async () => ({ status: 'not_done', warnings: [] }),
    },
  })
  const settle = async () => {
    for (let i = 0; i < 200 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
  }
  const job = s.create({ name: 'p.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'p.stl'), 'x')
  assert.throws(() => s.setPrepare(job.id, { smooth: 'light' }), /run the job first/)
  s.start(job.id)
  await settle()
  assert.equal(s.get(job.id).status, 'not_done')
  // Prepared and shown: back to the axes check, the box going with the run.
  s.setPrepare(job.id, { box: { min: [-20, -10, 0], max: [20, 10, 8] }, smooth: 'medium' }, { preview: true })
  await settle()
  const j = s.get(job.id)
  assert.equal(j.status, 'waiting')
  assert.equal(specs.at(-1).prepare.smooth, 'medium')
  assert.equal(specs.at(-1).prepare.box.length, 8)
  const sum = s.summary(j)
  assert.ok(close(sum.prepare.box.min, [-20, -10, 0]))
  assert.equal(sum.prepareChanged, false, 'the run took it')
})
