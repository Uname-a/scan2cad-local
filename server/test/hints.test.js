// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Hints on the scan: kept in the file's coordinates, so they stay on the same
// spot in another run's axes or units; checked as placed; told to the model;
// the areas to ignore cut in the file's frame; the job store and the report.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { frameOf, makeHint, hintsInRun, hintFacts, ignoreRegions, toFile, toRun } from '../src/hints.js'
import { JobStore } from '../src/jobs.js'
import { renderReport } from '../src/report.js'

const close = (a, b, eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) < eps)
// A quarter turn about Z (x → y), moved by (10, -5, 2): p ↦ R·p + t, row-major.
const turned = { applied: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [10, -5, 2] } }

test('a run frame comes from the alignment answer; none is the file as it is', () => {
  assert.deepEqual(frameOf(null), { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 1 })
  assert.deepEqual(frameOf(turned, 25.4).translation, [10, -5, 2])
  // The whole alignment, when the answer gives it beside the step.
  assert.deepEqual(frameOf({ applied: turned.applied, appliedAlignment: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [1, 2, 3] } }).translation, [1, 2, 3])
})

test('a hint placed in one run stays on the same spot of the scan in another run’s axes and units', () => {
  const a = frameOf(turned, 1)
  const placed = [3, 4, 5]
  assert.ok(close(toRun(toFile(placed, a), a), placed))
  const h = makeHint({ kind: 'feature', text: 'a Ø8 bore, through', point: placed }, a)
  // The same file point: (x, y) = Rᵀ(p − t) = (4 + 5, −(3 − 10), 3).
  assert.ok(close(h.at, [9, 7, 3]))
  // Run again untouched by alignment, and in inches: the file point × 25.4.
  const b = frameOf(null, 25.4)
  assert.ok(close(hintsInRun([h], b)[0].point, [9 * 25.4, 7 * 25.4, 3 * 25.4], 1e-3))
  // Back in the first run's axes: where it was placed.
  assert.ok(close(hintsInRun([h], a)[0].point, placed, 1e-3))
})

test('a symmetry plane turns with the part; an area to ignore keeps its millimetres', () => {
  const a = frameOf(turned)
  const s = makeHint({ kind: 'symmetric', axis: 'x', point: [0, 0, 0] }, a)
  // Square to the run's X; in the file that is its −Y, since the turn took y to −x.
  assert.ok(close(s.normal, [0, -1, 0]))
  const back = hintsInRun([s], a)[0]
  assert.equal(back.axis, 'x')
  const g = makeHint({ kind: 'ignore', radius: 6, point: [10, -5, 2] }, frameOf(turned, 25.4))
  assert.ok(close(g.at, [0, 0, 0]))
  assert.deepEqual(ignoreRegions([g, s], 25.4), [{ id: g.id, sphere: { center: [0, 0, 0], radius: 6 } }])
})

test('hints are checked as placed', () => {
  const f = frameOf(null)
  assert.throws(() => makeHint({ kind: 'paint', point: [0, 0, 0] }, f), /one of feature, ignore, symmetric/)
  assert.throws(() => makeHint({ kind: 'feature', text: '', point: [0, 0, 0] }, f), /Say what the feature is/)
  assert.throws(() => makeHint({ kind: 'feature', text: 'x', point: [0, 'a', 0] }, f), /needs the point/)
  assert.throws(() => makeHint({ kind: 'ignore', radius: 500, point: [0, 0, 0] }, f), /0.5 to 60 mm/)
  assert.throws(() => makeHint({ kind: 'symmetric', axis: 'w', point: [0, 0, 0] }, f), /x, y or z/)
  assert.equal(makeHint({ kind: 'feature', text: 'a\u0007 bore\n', point: [0, 0, 0] }, f).text, 'a  bore')
})

test('the model is told the hints as facts, in the part’s axes', () => {
  const f = frameOf(null)
  const hints = hintsInRun([makeHint({ kind: 'feature', text: 'M5 thread', point: [1, 2, 3] }, f), makeHint({ kind: 'ignore', radius: 3, point: [0, 0, 0] }, f), makeHint({ kind: 'symmetric', axis: 'y', point: [0, 4, 0] }, f)], f)
  const facts = hintFacts(hints)
  assert.match(facts, /Take these as facts/)
  assert.match(facts, /1\. At \(1\.00, 2\.00, 3\.00\) mm, on the scan: "M5 thread"/)
  assert.match(facts, /2\. Ignore the scan within 3 mm/)
  assert.match(facts, /3\. The part is mirror-symmetric about the plane through \(0\.00, 4\.00, 0\.00\) mm with normal \(0\.00, 1\.00, 0\.00\) \(square to Y\)/)
  assert.equal(hintFacts([]), '')
})

test('the job store: hints need a run’s frame, go to the next run, and count as changed until it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-hints-'))
  const specs = []
  const s = new JobStore({
    dir,
    engine: null,
    settings: { get: () => ({}) },
    runners: {
      run: async (spec) => {
        specs.push(structuredClone(spec))
        return { status: 'not_done', frame: frameOf(turned), review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'agent', warnings: [] }
      },
      edit: async () => ({ status: 'not_done', warnings: [] }),
    },
  })
  const job = s.create({ name: 'p.stl' })
  fs.writeFileSync(s.inputPath(job.id, 'p.stl'), 'x')
  assert.throws(() => s.addHint(job.id, { kind: 'feature', text: 'bore', point: [0, 0, 0] }), /run the job first/)
  s.start(job.id)
  for (let i = 0; i < 100 && s.running; i++) await new Promise((r) => setTimeout(r, 5))
  const h = s.addHint(job.id, { kind: 'feature', text: 'bore', point: [3, 4, 5] })
  let sum = s.summary(s.get(job.id))
  assert.equal(sum.canHint, true)
  assert.equal(sum.hintsChanged, true)
  assert.ok(close(sum.hints[0].point, [3, 4, 5], 1e-3), 'shown where it was placed')
  s.start(job.id)
  for (let i = 0; i < 100 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(specs.at(-1).hints[0].id, h.id, 'the next run gets it')
  assert.equal(s.summary(s.get(job.id)).hintsChanged, false)
  s.removeHint(job.id, h.id)
  sum = s.summary(s.get(job.id))
  assert.deepEqual(sum.hints, [])
  assert.equal(sum.hintsChanged, true)
  assert.throws(() => s.removeHint(job.id, 'nope'), /No such hint/)
})

test('the report lists each hint and how it was taken', () => {
  const f = frameOf(null)
  const hints = hintsInRun([makeHint({ kind: 'feature', text: 'a | pipe', point: [1, 2, 3] }, f), makeHint({ kind: 'ignore', radius: 3, point: [0, 0, 0] }, f)], f)
  const base = { name: 'p', status: 'not_done', route: 'profile', prep: [], warnings: [], tolerance: { T: 0.2 }, review: {} }
  const md = renderReport({ ...base, hints: [hints[0], { ...hints[1], used: true }] })
  assert.match(md, /## Hints placed on the scan/)
  assert.match(md, /Feature at \(1\.00, 2\.00, 3\.00\) mm: "a \\\| pipe" \| not used: read by an AI model only/)
  assert.match(md, /Ignored: the scan within 3 mm .* \| cut out of the scan: omitted/)
  assert.match(renderReport({ ...base, route: 'agent', hints: [hints[0]] }), /told to the AI model as a fact/)
})
