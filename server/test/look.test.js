// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scan looked at before it runs: what is read of its file to show it, a
// large mesh thinned, when the tools that mark it can be used, and the job
// store keeping a box, a hint and the brush's marks in the file's own axes
// until the person starts the run.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LOOK_FACTS, LOOK_SHAPE, boundsOf, dropLook, keptLook, lookFrame, lookScans, lookTools, lookUnits, lookView, readLook, thinMesh, thinPoints } from '../src/look.js'
import { frameOf } from '../src/hints.js'
import { JobStore } from '../src/jobs.js'
import { keepMarks, markedOf, scanPrint } from '../src/marks.js'
import { runPipeline } from '../src/pipeline.js'
import { makePrepare } from '../src/prepare.js'
import { lookApart, lookMarkViewApart } from '../src/scanwork.js'
import { packBits, toBase64, unpackPoints } from '../public/marks.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-look-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))
const folder = () => {
  const dir = fs.mkdtempSync(path.join(root, 'job-'))
  fs.mkdirSync(path.join(dir, 'input'))
  return dir
}
const close = (a, b, eps = 1e-3) => a.every((x, i) => Math.abs(x - b[i]) < eps)

/** A sheet of n × n squares over w × w at height z, two triangles a square: { P, T }. */
function sheet(n, w = 40, z = 0, at = [0, 0]) {
  const P = []
  const T = []
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) P.push(at[0] + (w * i) / n, at[1] + (w * j) / n, z)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * (n + 1) + j
      const b = a + n + 1
      T.push(a, b, b + 1, a, b + 1, a + 1)
    }
  }
  return { P: Float32Array.from(P), T: Uint32Array.from(T) }
}

/** A mesh written as a binary STL: every triangle its own three corners. */
function writeStl(file, { P, T }) {
  const n = T.length / 3
  const buf = Buffer.alloc(84 + 50 * n)
  buf.writeUInt32LE(n, 80)
  for (let t = 0, o = 84; t < n; t++, o += 50) {
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) buf.writeFloatLE(P[3 * T[3 * t + k] + a], o + 12 + 12 * k + 4 * a)
  }
  fs.writeFileSync(file, buf)
}

test('a mesh small enough is drawn whole; a large one is thinned, its outline kept', () => {
  const small = sheet(4)
  const whole = thinMesh(small.P, small.T, { max: 1000 })
  assert.equal(whole.thinned, false)
  assert.equal(whole.triangles, 32)
  assert.equal(whole.soup.length, 9 * 32)
  // The first triangle's corners, as the file has them.
  assert.ok(close([...whole.soup.subarray(0, 9)], [0, 0, 0, 10, 0, 0, 10, 10, 0]))
  // Drawn from an origin: a scan far from its own is shown from its corner.
  assert.ok(close([...thinMesh(small.P, small.T, { origin: [5, 5, 1] }).soup.subarray(0, 3)], [-5, -5, -1]))
  // A corner the file does not have, or not a number: its triangle is left out, the rest drawn.
  const torn = thinMesh(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, NaN, 0, 0]), Uint32Array.from([0, 1, 2, 0, 1, 3, 0, 1, 9]))
  assert.equal(torn.soup.length, 9)

  const big = sheet(200)
  const thin = thinMesh(big.P, big.T, { max: 5000 })
  assert.equal(thin.thinned, true)
  assert.equal(thin.triangles, 80000)
  const kept = thin.soup.length / 9
  assert.ok(kept > 1500 && kept <= 7500, `${kept} triangles drawn for some 5000 asked`)
  // It still spans the sheet, to within a cell of its edges, and stays flat.
  const b = boundsOf(thin.soup)
  assert.ok(b.min[0] < 1.5 && b.min[1] < 1.5 && b.max[0] > 38.5 && b.max[1] > 38.5, JSON.stringify(b))
  assert.ok(Math.abs(b.min[2]) < 1e-6 && Math.abs(b.max[2]) < 1e-6)
  assert.deepEqual(thinMesh(new Float32Array(0), new Uint32Array(0)), { soup: new Float32Array(0), triangles: 0, thinned: false })
})

test('points are taken evenly, those that are no number left out', () => {
  const P = new Float32Array(3 * 1000)
  for (let i = 0; i < 1000; i++) P.set([i, 2 * i, 0], 3 * i)
  P[3 * 500] = NaN
  const out = thinPoints(P, 1000, { max: 100 })
  assert.equal(out.length / 3, 99, 'every tenth, less the one that is no number')
  assert.deepEqual([...out.subarray(3, 6)], [10, 20, 0])
  assert.equal(thinPoints(P, 10, { max: 100 }).length / 3, 10)
  assert.deepEqual(boundsOf(Float32Array.from([1, 2, 3, NaN, 0, 0, -1, 5, 3])), { min: [-1, 2, 3], max: [1, 5, 3] })
  assert.equal(boundsOf(new Float32Array(0)), null)
})

test('a scan’s file is read once for a look, and again when the file changes', async () => {
  const dir = folder()
  const input = path.join(dir, 'input')
  const file = path.join(input, 'plate.stl')
  writeStl(file, sheet(10))
  // In a worker, as the service reads it (scanwork.js).
  const facts = await lookApart({ dir, inputDir: input, job: {} })
  assert.equal(facts.kind, 'mesh')
  assert.equal(facts.file, 'plate.stl')
  assert.equal(facts.triangles, 200)
  assert.deepEqual(facts.shown, { kind: 'mesh', count: 200, thinned: false })
  assert.deepEqual(facts.bounds, { min: [0, 0, 0], max: [40, 40, 0] })
  assert.equal(facts.far, false)
  assert.equal(facts.unitsFixed, false, 'an STL does not say its units: the person’s choice is taken')
  assert.equal(fs.statSync(path.join(dir, LOOK_SHAPE)).size, 200 * 9 * 4)
  assert.deepEqual(keptLook(dir, input, {}), facts)
  // What the page gets: the size in the units chosen, and that it may be in inches where they were only assumed.
  const mm = lookView(facts, {})
  assert.deepEqual([mm.units, mm.mmPerUnit, mm.sizeMm], ['mm', 1, [40, 40, 0]])
  assert.deepEqual(mm.tools, { mark: true, brush: true, why: null })
  const inches = lookView(facts, { units: 'in' })
  assert.deepEqual([inches.units, inches.unitsFrom, inches.mmPerUnit, inches.sizeMm], ['in', 'as chosen', 25.4, [1016, 1016, 0]])
  assert.equal(inches.unitsHint, null)

  // Another file of that name: read again.
  writeStl(file, sheet(3, 2))
  assert.equal(keptLook(dir, input, {}), null)
  const small = readLook({ dir, inputDir: input, job: {} })
  assert.equal(small.triangles, 18)
  const hint = lookView(small, {}).unitsHint
  assert.deepEqual(hint.sizeMm, [2, 2, 0])
  assert.deepEqual(hint.ifInches, [50.8, 50.8, 0])
  assert.equal(lookView(small, { units: 'mm' }).unitsHint, null, 'chosen, not assumed: nothing to ask')

  dropLook(dir)
  assert.equal(fs.existsSync(path.join(dir, LOOK_FACTS)) || fs.existsSync(path.join(dir, LOOK_SHAPE)), false)
  assert.equal(keptLook(dir, input, {}), null)
})

test('a point cloud is shown as points; a STEP, an empty folder and a broken file are said, not shown', () => {
  const cloud = folder()
  fs.writeFileSync(path.join(cloud, 'input', 'c.xyz'), Array.from({ length: 500 }, (_, i) => `${i} ${i % 7} ${i % 3}`).join('\n'))
  const c = readLook({ dir: cloud, inputDir: path.join(cloud, 'input'), job: {} })
  assert.equal(c.kind, 'cloud')
  assert.equal(c.points, 500)
  assert.deepEqual(c.shown, { kind: 'points', count: 500, thinned: false })
  assert.equal(fs.statSync(path.join(cloud, LOOK_SHAPE)).size, 500 * 3 * 4)
  // Too few points to be a scan (pointcloud.js): said as the run will say it, nothing drawn.
  fs.writeFileSync(path.join(cloud, 'input', 'c.xyz'), '0 0 0\n1 1 1\n')
  const few = readLook({ dir: cloud, inputDir: path.join(cloud, 'input'), job: {} })
  assert.deepEqual([few.shown, few.why], [null, 'unread'])
  assert.match(few.error, /not a scan/)
  assert.equal(fs.existsSync(path.join(cloud, LOOK_SHAPE)), false, 'the shape of the file before is not left behind')

  const step = folder()
  fs.writeFileSync(path.join(step, 'input', 'part.step'), 'ISO-10303-21;')
  const s = readLook({ dir: step, inputDir: path.join(step, 'input'), job: {} })
  assert.deepEqual([s.kind, s.shown, s.why], ['step', null, 'step'])
  assert.equal(fs.existsSync(path.join(step, LOOK_SHAPE)), false)
  assert.deepEqual(lookView(s, {}).tools, { mark: false, brush: false, why: 'none' })

  // A STEP beside a scan is the part the scan is checked against, not a scan.
  writeStl(path.join(step, 'input', 'scan.stl'), sheet(2))
  const found = lookScans(path.join(step, 'input'), {})
  assert.deepEqual([found.kind, found.reference, found.scans.map((f) => path.basename(f))], ['mesh', 'part.step', ['scan.stl']])
  assert.equal(readLook({ dir: step, inputDir: path.join(step, 'input'), job: {} }).reference, 'part.step')

  const none = folder()
  assert.deepEqual([readLook({ dir: none, inputDir: path.join(none, 'input'), job: {} }).why, lookScans(path.join(none, 'gone'), {}).kind], ['none', null])

  const broken = folder()
  fs.writeFileSync(path.join(broken, 'input', 'b.stl'), 'solid nothing\nendsolid nothing\n')
  const b = readLook({ dir: broken, inputDir: path.join(broken, 'input'), job: {} })
  assert.equal(b.shown, null)
  assert.equal(b.why, 'unread')
})

test('a scan far from its file’s origin is drawn from its corner, its tools left for after the run', () => {
  const dir = folder()
  writeStl(path.join(dir, 'input', 'far.stl'), sheet(4, 10, 0, [500000, 200000]))
  const f = readLook({ dir, inputDir: path.join(dir, 'input'), job: {} })
  assert.equal(f.far, true)
  assert.deepEqual(f.origin, [500000, 200000, 0])
  const bytes = fs.readFileSync(path.join(dir, LOOK_SHAPE))
  const shape = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  // To the file's own 32-bit numbers, coarse this far out.
  assert.ok(close([...boundsOf(shape).max], [10, 10, 0], 0.1), JSON.stringify(boundsOf(shape)))
  assert.deepEqual(lookView(f, {}).tools, { mark: false, brush: false, why: 'far' })
})

test('the tools that mark a scan before it runs: off where the file’s axes are not the run’s', () => {
  const facts = { shown: { kind: 'mesh' }, pieces: false, far: false, unread: false, unitsAuto: { units: 'mm', from: 'assumed' }, unitsFixed: false }
  assert.deepEqual(lookTools(facts), { mark: true, brush: true, why: null })
  assert.deepEqual(lookTools(null), { mark: false, brush: false, why: 'none' })
  assert.deepEqual(lookTools({ ...facts, shown: null }), { mark: false, brush: false, why: 'none' })
  assert.equal(lookTools(facts, { purpose: 'clean' }).why, 'clean')
  assert.equal(lookTools({ ...facts, pieces: true }).why, 'pieces')
  assert.equal(lookTools({ ...facts, far: true }).why, 'far')
  // Cleaned into millimetres first: only a file already in millimetres keeps its numbers.
  assert.equal(lookTools(facts, { cleanedFirst: true, units: 'in' }).why, 'cleaned')
  assert.equal(lookTools(facts, { cleanedFirst: true, units: 'mm' }).mark, true)
  // A file the engine is given as a copy (glTF, FBX): the brush's marks could not be bound to it.
  assert.deepEqual(lookTools({ ...facts, unread: true }), { mark: true, brush: false, why: null })

  assert.deepEqual(lookUnits(facts, 'in'), { units: 'in', from: 'as chosen' })
  assert.deepEqual(lookUnits(facts, null), { units: 'mm', from: 'assumed' })
  assert.deepEqual(lookUnits({ ...facts, unitsFixed: true, unitsAuto: { units: 'mm', from: 'the file' } }, 'in'), { units: 'mm', from: 'the file' }, 'a file that says its units is read in them')
  assert.deepEqual(lookFrame('in'), { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], mmPerUnit: 25.4 })
  assert.equal(lookFrame('furlongs').mmPerUnit, 1)
})

test('the brush before a run: the file’s own points, its marks found again on the scan the run opens', async () => {
  const dir = folder()
  const file = path.join(dir, 'input', 'p.stl')
  const mesh = sheet(20, 2)
  writeStl(file, mesh)
  // Read as inches: the page marks in millimetres, the marks are kept in the file's numbers.
  const view = unpackPoints(await lookMarkViewApart(dir, file, lookFrame('in')))
  assert.equal(view.header.scan, scanPrint([file]))
  assert.equal(view.header.points, 2400, 'an STL’s corners, three a triangle')
  assert.ok(close([...boundsOf(view.positions).max], [50.8, 50.8, 0]))
  // Marked: every point in the file's first quarter (x under 0.5 of 2).
  const flags = new Uint8Array(view.header.points)
  for (let i = 0; i < flags.length; i++) flags[i] = view.positions[3 * i] < 12.7 - 1e-3 ? 1 : 0
  const marks = keepMarks(dir, { scan: view.header.scan, points: view.header.points, marks: toBase64(packBits(flags)) })
  assert.equal(marks.scan, scanPrint([file]))
  // The run opens the scan in millimetres, its vertices its own: those the marks leave out are the same stretch.
  const opened = { positions: Float32Array.from(mesh.P, (v) => v * 25.4), count: mesh.P.length / 3 }
  const left = new Set(markedOf(dir, opened, { mmPer: 25.4 }))
  for (let i = 0; i < opened.count; i++) assert.equal(left.has(i), mesh.P[3 * i] < 0.5 - 1e-6, `vertex ${i} at x ${mesh.P[3 * i]}`)
})

test('the job store: a scan looked at is marked in its own axes, kept, and started with all of it', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'jobs-'))
  const turned = frameOf({ applied: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [10, -5, 2] } })
  const specs = []
  const s = new JobStore({
    dir,
    engine: null,
    settings: { get: () => ({}) },
    runners: {
      run: async (spec) => {
        specs.push(structuredClone(spec))
        return { status: 'not_done', frame: turned, review: { withinT: 80 }, tolerance: { T: 0.2 }, route: 'profile', warnings: [] }
      },
      edit: async () => ({ status: 'not_done', warnings: [] }),
    },
  })
  const settle = async () => {
    for (let i = 0; i < 200 && (s.running || s.queue.length); i++) await new Promise((r) => setTimeout(r, 5))
  }
  const job = s.create({ name: 'p.stl', purpose: 'cad' })
  writeStl(s.inputPath(job.id, 'p.stl'), sheet(10))
  const sum = () => s.summary(s.get(job.id))
  assert.equal(sum().look, true)
  // Until its scan is read there is nothing to place a hint on.
  assert.equal(sum().canHint, false)
  assert.throws(() => s.addHint(job.id, { kind: 'feature', text: 'bore', point: [0, 0, 0] }), /run the job first/)
  const facts = readLook({ dir: s.dirOf(job.id), inputDir: path.join(s.dirOf(job.id), 'input'), job: s.get(job.id) })
  s.setLook(job.id, facts)
  assert.equal(sum().canHint, true)

  // What it is to be, changed before it runs; a purpose only among the CAD ones.
  s.setDetails(job.id, { units: 'in', description: 'a bracket', tolerance: 0.05, checkAxes: true, purpose: 'print', sprayMm: 9 })
  s.setDetails(job.id, { purpose: 'clean', tolerance: -1 })
  assert.deepEqual((({ units, description, tolerance, checkAxes, purpose, sprayMm }) => [units, description, tolerance, checkAxes, purpose, sprayMm])(sum()), ['in', 'a bracket', null, true, 'print', 0.2])

  // Placed in millimetres as shown, kept in the file's numbers: read in inches, an inch is 25.4 of them.
  const h = s.addHint(job.id, { kind: 'feature', text: 'bore', point: [25.4, 50.8, 0] })
  assert.ok(close(h.at, [1, 2, 0]))
  s.setPrepare(job.id, { box: { min: [0, 0, -25.4], max: [254, 508, 25.4] }, smooth: 'light' }, { preview: true })
  assert.equal(specs.length, 0, 'kept, not run: there is no run to go back to and show')
  assert.equal(s.get(job.id).status, 'draft')
  assert.equal(s.get(job.id).prepare.boxFrame, 'file')
  assert.ok(close(sum().prepare.box.max, [254, 508, 25.4]))
  // Read in millimetres after all: the same stretch of the file, and the same place on it.
  s.setDetails(job.id, { units: 'mm', checkAxes: false })
  assert.ok(close(sum().prepare.box.max, [10, 20, 1]))
  assert.ok(close(sum().hints[0].point, [1, 2, 0]))

  s.start(job.id)
  await settle()
  const spec = specs.at(-1)
  assert.deepEqual([spec.units, spec.description, spec.purpose, spec.checkAxes, spec.hints.length, spec.prepare.boxFrame, spec.prepare.smooth], ['mm', 'a bracket', 'print', false, 1, 'file', 'light'])
  assert.equal(s.get(job.id).look, undefined)
  assert.equal(sum().look, false)
  assert.equal(fs.existsSync(path.join(s.dirOf(job.id), LOOK_FACTS)), false, 'the look is put away: the run has its own points to show')
  assert.throws(() => s.setDetails(job.id, { units: 'in' }), (err) => err.status === 409 && /has run/.test(err.message))

  // After the run the box is shown squared to its axes. Sent back as shown with something else changed, it stays
  // the box drawn on the file; moved, it is this run's.
  const drawn = structuredClone(s.get(job.id).prepare.box)
  const shown = sum().prepare.box
  s.setPrepare(job.id, { box: shown, smooth: 'medium' })
  assert.equal(s.get(job.id).prepare.boxFrame, 'file')
  assert.deepEqual(s.get(job.id).prepare.box, drawn)
  s.setPrepare(job.id, { box: { min: shown.min, max: shown.max.map((v) => v + 5) }, smooth: 'medium' })
  assert.equal(s.get(job.id).prepare.boxFrame, undefined)
})

test('the job store: only a part not yet run is looked at', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'jobs-'))
  const s = new JobStore({ dir, engine: null, settings: { get: () => ({ cleaning: { beforeRuns: true } }) }, runners: { run: async () => ({ status: 'not_done', warnings: [] }), edit: async () => ({ status: 'not_done', warnings: [] }) } })
  const job = s.create({ name: 'p.stl' })
  assert.equal(s.canLook(s.get(job.id)), true)
  assert.equal(s.canLook(null), false)
  assert.equal(s.canLook({ status: 'draft', frame: {} }), false)
  assert.equal(s.canLook({ status: 'cancelled', interrupted: { cancelled: true } }), false, 'cancelled with a checkpoint: picked up, not looked at')
  assert.equal(s.canLook({ status: 'cancelled' }), true)
  assert.equal(s.canLook({ status: 'failed' }), false)
  // Every scan cleaned before it is modelled: a file in inches is turned to millimetres first, so nothing is placed on it yet.
  const facts = { key: 'k', shown: { kind: 'mesh' }, pieces: false, far: false, unread: false, unitsAuto: { units: 'mm', from: 'assumed' }, unitsFixed: false }
  s.setLook(job.id, facts)
  assert.deepEqual(s.frameFor(s.get(job.id)), lookFrame('mm'))
  s.setDetails(job.id, { units: 'in' })
  assert.equal(s.frameFor(s.get(job.id)), null)
  assert.equal(s.summary(s.get(job.id)).canHint, false)
  // A cleanup's preset is its own; a part's purpose is not turned into a cleanup.
  const clean = s.create({ name: 'c.ply', purpose: 'clean' })
  s.setDetails(clean.id, { cleanPreset: { name: 'Fine detail', steps: [] }, purpose: 'cad' })
  assert.deepEqual([s.summary(s.get(clean.id)).cleanPreset, s.get(clean.id).purpose], ['Fine detail', 'clean'])
  s.setDetails(clean.id, { cleanPreset: null })
  assert.equal(s.summary(s.get(clean.id)).cleanPreset, null)
})

/** An engine that answers the scan's preparation, and stops the run when it comes to align it. */
function preparingEngine(seen, bounds) {
  const json = (j) => ({ json: j })
  return {
    ensurePage: async () => {},
    call: async (tool, args) => {
      seen.push({ tool, args })
      if (['session_reset', 'export_cloud', 'mesh_use_edited', 'mesh_cut'].includes(tool)) return json({})
      if (tool === 'scan_open') return json({ scan: { triangles: 20000, size: 120 } })
      if (tool === 'scan_qa') return json({ noise: { median: 0.007, p90: 0.02 } })
      if (tool === 'mesh_inspect') return json({ islands: { islands: 0 }, holes: { holes: 0 } })
      if (tool === 'session_state') return json({ scan: { triangles: 20000, bounds } })
      throw Object.assign(new Error('stop here'), { code: 'cancelled' })
    },
  }
}

test('a run: a box drawn on the scan before it ran is cut in the file’s axes, before the scan is aligned', async () => {
  const run = async (name, units, prepare) => {
    const dir = path.join(root, name)
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'input', 'part.stl'), Buffer.alloc(84))
    const seen = []
    const logs = []
    const settings = { get: () => ({ pipeline: { maxTriangles: 400000, removeMarkers: false, removeIslands: false, fillHolesUnderMm: 0 } }) }
    // The engine has the scan in millimetres: 100 × 80 × 20 of them, a table under it down to z = −5.
    const engine = preparingEngine(seen, { min: [-50, -40, -5], max: [50, 40, 20] })
    await assert.rejects(runPipeline({ id: name, name: 'part', dir, units, prepare }, { engine, settings, log: (m) => logs.push(m), stage: () => {} }), /stop here/)
    return { seen, logs, tools: seen.map((x) => x.tool) }
  }
  // Drawn while looked at, in millimetres: everything under z = 0 left out, and the far end past x = 30.
  const drawn = makePrepare({ box: { min: [-60, -45, 0], max: [30, 45, 25] } }, lookFrame('mm'))
  const { seen, tools, logs } = await run('early', null, { ...drawn, boxFrame: 'file' })
  assert.deepEqual(seen.filter((x) => x.tool === 'mesh_cut').map((x) => x.args), [
    { plane: 'YZ', offset: 30, keep: 'minus', cap: false },
    { plane: 'XY', offset: 0, keep: 'plus', cap: false },
  ])
  assert.ok(tools.lastIndexOf('mesh_cut') < tools.indexOf('mesh_use_edited'), 'the scan as cut is the one in use')
  assert.ok(tools.indexOf('align_auto') < 0 || tools.lastIndexOf('mesh_cut') < tools.indexOf('align_auto'), tools.join(' '))
  assert.ok(logs.some((l) => /cut to the box .* in its file's axes \(2 sides\)/.test(l)), logs.join('\n'))

  // A file read in inches: the box, kept in the file's numbers, is cut in the millimetres the engine has it in.
  const inches = makePrepare({ box: { min: [-60, -45, 0], max: [25.4, 45, 25] } }, lookFrame('in'))
  const inch = await run('inches', 'in', { ...inches, boxFrame: 'file' })
  assert.deepEqual(inch.seen.filter((x) => x.tool === 'mesh_cut').map((x) => x.args), [
    { plane: 'YZ', offset: 25.4, keep: 'minus', cap: false },
    { plane: 'XY', offset: 0, keep: 'plus', cap: false },
  ])

  // A box set after a run is that run's: nothing is cut before the alignment.
  const late = await run('late', null, drawn)
  assert.equal(late.tools.includes('mesh_cut'), false)
})
