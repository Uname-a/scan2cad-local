// SPDX-License-Identifier: AGPL-3.0-only
// Brushing away what is not the part: what the brush and the lasso take of the
// scan's points, undo, the marks kept with a job and carried to every point of
// the next run's scan, what the service refuses, and what a run does with them.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Marks, countOf, insideLasso, nearLine, packBits, packPoints, pickPoint, project, seenPoints, thinOutline, toBase64, unpackBits, unpackPoints, MAX_MARK_POINTS } from '../public/marks.js'
import { MARKS, MARK_POINTS, describeMarked, forgetScanPoints, keepMarks, labelsOf, leaveOutMarked, makeMarkPoints, markView, markedOf, noteScanPoints, nearestTree, readMarks, scanPrint, tooMuch, writeMarkPoints } from '../src/marks.js'
import { frameOf, toRun } from '../src/hints.js'
import { boxInRun, prepareInRun } from '../src/prepare.js'
import { markPointsApart, markViewApart } from '../src/scanwork.js'
import { JobStore } from '../src/jobs.js'
import { omittedOf } from '../src/provenance.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-marks-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))
const folder = () => fs.mkdtempSync(path.join(root, 'job-'))

/** A plate 40 × 30 × 4 as points 0.5 mm apart, both faces, with a lump 3 mm high in the middle of its top. */
function plate() {
  const P = []
  const N = []
  const lump = []
  for (let x = 0; x <= 40; x += 0.5) {
    for (let y = 0; y <= 30; y += 0.5) {
      const r = Math.hypot(x - 20, y - 15)
      lump.push(r < 4, false)
      P.push(x, y, r < 4 ? 4 + 3 * Math.cos((r / 4) * (Math.PI / 2)) : 4, x, y, 0)
      N.push(0, 0, 1, 0, 0, -1)
    }
  }
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), count: P.length / 3, lump }
}

/** Looking straight down on (20, 15) from z = 100, a 400 × 300 view: 10 pixels a mm at the plate's top. */
function lookDown() {
  const d = 96
  // Clip space of a pinhole: x and y over depth, 400 px = 40 mm and 300 px = 30 mm at depth 96.
  const m = [d / 20, 0, 0, 0, 0, d / 15, 0, 0, 0, 0, -1, -1, (-20 * d) / 20, (-15 * d) / 15, 100, 100]
  return { m, w: 400, h: 300, eye: [20, 15, 100], perPixel: (depth) => (depth / d) * 0.1 }
}
const seenFrom = (c, v, normals = c.normals) => {
  const projected = project(c.positions, v.m, v.w, v.h)
  return { projected, seen: seenPoints({ positions: c.positions, normals, spacing: 0.5, projected, w: v.w, h: v.h, perPixel: v.perPixel, eye: v.eye }) }
}

test('strokes: marked, taken back, undone one at a time, cleared', () => {
  const m = new Marks(5, [0, 1, 0, 0, 0])
  assert.equal(m.count, 1)
  assert.equal(m.canUndo, false)
  m.begin()
  for (const i of [0, 1, 2]) m.set(i, 1)
  assert.equal(m.commit(), true)
  m.begin()
  m.set(1, 0)
  m.commit()
  assert.deepEqual([...m.flags], [1, 0, 1, 0, 0])
  assert.equal(m.share, 0.4)
  m.undo()
  assert.deepEqual([...m.flags], [1, 1, 1, 0, 0])
  m.clear()
  assert.equal(m.count, 0)
  m.undo()
  assert.equal(m.count, 3)
  m.undo()
  assert.deepEqual([...m.flags], [0, 1, 0, 0, 0], 'what was marked before stays marked')
  assert.equal(m.undo(), false)
  const before = [...m.flags]
  assert.equal(m.redo(), true)
  assert.notDeepEqual([...m.flags], before)
  assert.equal(m.count, m.flags.reduce((n, x) => n + x, 0))
  m.undo()
  assert.deepEqual([...m.flags], before)
  assert.equal(m.changed, false, 'undone to where it began')
  m.begin()
  assert.equal(m.commit(), false, 'a stroke that changed nothing is no step')
  for (let i = 0; i < 205; i++) {
    m.begin()
    m.set(3, (i + 1) % 2)
    m.commit()
  }
  while (m.undo());
  assert.equal(m.changed, true, 'the first of very many strokes are past undoing')
})

test('what is seen: not the far face, by depth and by the way it faces; a scan with its normals wrong still works', () => {
  const c = plate()
  const v = lookDown()
  for (const [name, normals, share] of [
    ['right', c.normals, 1],
    ['inside out', c.normals.map((x) => -x), 1],
    ['none', null, 1],
    ['mixed up', Float32Array.from(c.normals, (x, i) => (Math.floor(i / 3) % 4 < 2 ? x : -x)), 1],
  ]) {
    const { seen } = seenFrom(c, v, normals)
    let top = 0
    let under = 0
    for (let i = 0; i < c.count; i++) if (seen[i]) i % 2 ? under++ : top++
    // The rim's last row lies on the view's own edge.
    assert.ok(top > 0.9 * share * (c.count / 2), `${name}: the face looked at is seen (${top})`)
    assert.ok(under < 0.02 * c.count, `${name}: the far face is not (${under})`)
  }
})

test('the brush takes what it is moved over, the lasso what it is drawn round: what is seen, or through the part', () => {
  const c = plate()
  const v = lookDown()
  const { projected, seen } = seenFrom(c, v)
  const i = pickPoint(c.positions, v.eye, [0, 0, -1], 0.75, seen)
  assert.deepEqual([...c.positions.subarray(3 * i, 3 * i + 3)], [20, 15, 7], 'the top of the lump is under the pointer')
  assert.equal(pickPoint(c.positions, [200, 15, 100], [0, 0, -1], 0.75), -1, 'beside the part: nothing')
  const brush = (r, mask) => {
    const got = []
    nearLine(c.positions, [17, 15, 5], [23, 15, 5], r, mask, (j) => got.push(j))
    return got
  }
  assert.ok(brush(4, seen).every((j) => j % 2 === 0), 'the underside, 4 mm below, is left alone')
  assert.ok(brush(5.5, null).some((j) => j % 2 === 1), 'through: the underside too')
  // A square round the lump, 10 px a mm.
  const outline = [[155, 105], [245, 105], [245, 195], [155, 195]]
  const lasso = (mask) => {
    const got = []
    insideLasso(projected, outline, mask, (j) => got.push(j))
    return got
  }
  const top = lasso(seen)
  assert.ok(c.lump.every((l, j) => !l || top.includes(j)), 'the whole lump')
  assert.ok(top.every((j) => j % 2 === 0))
  assert.ok(lasso(null).filter((j) => j % 2).length > 200)
  // Not the corners a wrong inside test would take.
  const notch = []
  insideLasso(projected, [[100, 50], [300, 50], [300, 250], [200, 60], [100, 250]], null, (j) => notch.push(j))
  assert.ok(!notch.some((j) => Math.hypot(c.positions[3 * j] - 20, c.positions[3 * j + 1] - 10) < 2 && c.positions[3 * j + 2] === 4))
  assert.deepEqual(thinOutline([[0, 0], [1, 0], [2, 0], [4, 0]]), [[0, 0], [4, 0]])
})

test('marks as sent and kept: a bit a point, whole or refused', () => {
  const flags = Uint8Array.from({ length: 37 }, (_, i) => (i % 3 === 0 ? 1 : 0))
  assert.deepEqual(unpackBits(Buffer.from(toBase64(packBits(flags)), 'base64'), 37), flags)
  const positions = Float32Array.from({ length: 111 }, (_, i) => i / 7)
  const file = path.join(root, 'p.bin')
  fs.writeFileSync(file, packPoints({ scan: 'ü' }, { positions, normals: new Int8Array(111).fill(-5), bits: packBits(flags) }))
  // From a Buffer out of Node's pool too, whose bytes start anywhere.
  for (const from of [fs.readFileSync(file), Buffer.concat([Buffer.from('x'), fs.readFileSync(file)]).subarray(1)]) {
    const back = unpackPoints(from)
    assert.equal(back.header.scan, 'ü')
    assert.deepEqual(back.positions, positions)
    assert.equal(back.normals[110], -5)
    assert.equal(countOf(unpackBits(back.bits, 37)), 13)
  }
  assert.throws(() => unpackPoints(fs.readFileSync(file).subarray(0, 100)), /not whole/)
  assert.throws(() => unpackPoints(Buffer.from([255, 255, 255, 255, 0])), /not whole/)
})

test('the nearest point, as looking at every one finds it', () => {
  let s = 1
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const P = Float32Array.from({ length: 3000 }, (_, i) => (i % 3 === 2 && i % 2 ? 0 : 20 * rand()))
  const near = nearestTree(P)
  for (let q = 0; q < 300; q++) {
    const at = [30 * rand() - 5, 30 * rand() - 5, 30 * rand() - 5]
    let best = Infinity
    for (let i = 0; i < 1000; i++) best = Math.min(best, Math.hypot(P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]))
    const i = near(...at)
    assert.ok(Math.abs(Math.hypot(P[3 * i] - at[0], P[3 * i + 1] - at[1], P[3 * i + 2] - at[2]) - best) < 1e-9)
  }
  // All in one place: found, and done.
  assert.ok(nearestTree(new Float32Array(3000))(1, 1, 1) >= 0)
  assert.equal(nearestTree(new Float32Array(0))(1, 1, 1), -1)
})

const SCAN = 'a'.repeat(32)
const sent = (flags, over = {}) => ({ scan: SCAN, points: flags.length, marks: toBase64(packBits(flags)), ...over })

test('the marks survive the units, the calipers and the calibration of another run, and a thinned scan', () => {
  const c = plate()
  const dir = folder()
  writeMarkPoints(path.join(dir, MARK_POINTS), c, { scan: SCAN })
  const kept = keepMarks(dir, sent(Uint8Array.from(c.lump, Number)))
  assert.equal(kept.marked, c.lump.filter(Boolean).length)
  assert.equal(kept.of, c.count)
  // The same file, in inches, scaled by calipers and stretched by a calibration: the same points left out.
  const K = [0.997, 1, 1.002]
  const mmPer = 25.4 * 0.98
  const other = { ...c, positions: c.positions.map((v, i) => v * mmPer * K[i % 3]) }
  const left = markedOf(dir, other, { mmPer, stretch: K })
  assert.deepEqual([...left], c.lump.flatMap((l, i) => (l ? [i] : [])))
  // Numbered another way round (a scan meshed again): found by where they lie.
  const back = { count: c.count, positions: new Float32Array(c.positions.length) }
  for (let i = 0; i < c.count; i++) back.positions.set(c.positions.subarray(3 * i, 3 * i + 3), 3 * (c.count - 1 - i))
  assert.deepEqual([...markedOf(dir, back)].map((i) => c.count - 1 - i).sort((a, b) => a - b), c.lump.flatMap((l, i) => (l ? [i] : [])))
  // Thinned to a third for the page: every point of the lump but some on its rim.
  const thin = folder()
  const n = writeMarkPoints(path.join(thin, MARK_POINTS), c, { scan: SCAN, max: Math.ceil(c.count / 3) })
  assert.ok(n <= Math.ceil(c.count / 3) + 1)
  const pts = unpackPoints(fs.readFileSync(path.join(thin, MARK_POINTS)))
  keepMarks(thin, sent(Uint8Array.from({ length: n }, (_, j) => Number(c.lump[j * pts.header.step]))))
  const got = new Set(markedOf(thin, c))
  const wrong = c.lump.reduce((k, l, i) => k + (l !== got.has(i) ? 1 : 0), 0)
  assert.ok(got.size > 0.8 * kept.marked && wrong < 0.25 * kept.marked, `${got.size} of ${kept.marked}, ${wrong} wrong`)
})

test('shown in a run’s axes, with the marks made before; far from the origin too', () => {
  const c = plate()
  const far = { ...c, positions: c.positions.map((v, i) => v + [400_000, 5_200_000, 100][i % 3]) }
  // Float32 that far out holds half a millimetre: the test asks only that no more is lost.
  const dir = folder()
  writeMarkPoints(path.join(dir, MARK_POINTS), far, { scan: SCAN, mmPer: 10, stretch: [1, 2, 1] })
  keepMarks(dir, sent(Uint8Array.from(c.lump, Number)))
  const frame = { ...frameOf({ applied: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [10, -5, 2] } }, 10), stretch: [1, 2, 1] }
  const v = unpackPoints(markView(dir, frame))
  assert.equal(v.header.scan, SCAN)
  assert.deepEqual(unpackBits(v.bits, c.count), Uint8Array.from(c.lump, Number))
  for (const i of [0, 7, c.count - 1]) {
    const want = toRun([far.positions[3 * i] / 10, far.positions[3 * i + 1] / 20, far.positions[3 * i + 2] / 10], frame)
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(v.positions[3 * i + k] - want[k]) < 0.5)
  }
  assert.deepEqual([...v.normals.subarray(0, 6)], [0, 0, 127, 0, 0, -127])
  // Marks of another scan: not shown, and said.
  writeMarkPoints(path.join(dir, MARK_POINTS), c, { scan: 'b'.repeat(32) })
  const other = unpackPoints(markView(dir, frame))
  assert.equal(other.header.cleared, true)
  assert.equal(countOf(unpackBits(other.bits, c.count)), 0)
  assert.equal(markView(folder(), frame), null)
})

test('the points to mark, made of a run’s own when they are asked for: back where the file lay, in its units', () => {
  const c = plate()
  const dir = folder()
  const frame = { ...frameOf({ applied: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [10, -5, 2] } }, 10), stretch: [1, 2, 1] }
  // The run's points: the plate as the file has it, in its axes.
  const inRun = { ...c, positions: Float32Array.from(c.positions) }
  for (let i = 0; i < c.count; i++) inRun.positions.set(toRun([...c.positions.subarray(3 * i, 3 * i + 3)], frame), 3 * i)
  inRun.normals = Float32Array.from(c.normals)
  const read = () => inRun
  // Neither the points nor the note alone is enough.
  assert.equal(makeMarkPoints(dir, read), false)
  fs.writeFileSync(path.join(dir, 'scan-points.ply'), 'ply')
  assert.equal(makeMarkPoints(dir, read), false)
  noteScanPoints(dir, { frame, scan: SCAN })
  assert.equal(makeMarkPoints(dir, read), true)
  const kept = unpackPoints(fs.readFileSync(path.join(dir, MARK_POINTS)))
  assert.deepEqual([kept.header.scan, kept.header.points, kept.header.total], [SCAN, c.count, c.count])
  for (let i = 0; i < kept.positions.length; i++) assert.ok(Math.abs(kept.positions[i] + kept.header.origin[i % 3] - c.positions[i]) < 1e-4)
  // Marked on them, the next run finds the lump on the scan it opens.
  keepMarks(dir, sent(Uint8Array.from(c.lump, Number)))
  const opened = { ...c, positions: c.positions.map((v, i) => v * [10, 20, 10][i % 3]) }
  const left = new Set(markedOf(dir, opened, { mmPer: 10, stretch: [1, 2, 1] }))
  assert.deepEqual(c.lump.map((l, i) => l === left.has(i)).filter((x) => !x), [])
  // Written anew: the old ones, their note and what was made of them go; the points of a run with marks stay.
  forgetScanPoints(dir, { marked: true })
  assert.deepEqual(fs.readdirSync(dir).sort(), [MARK_POINTS, MARKS].sort())
  forgetScanPoints(dir)
  assert.deepEqual(fs.readdirSync(dir), [MARKS])
  noteScanPoints(dir, { frame: null, scan: SCAN })
  assert.deepEqual(fs.readdirSync(dir), [MARKS])
})

test('what the page sends is checked: another scan, another count, too large, too much, not bits', () => {
  const c = plate()
  const dir = folder()
  const flags = Uint8Array.from(c.lump, Number)
  assert.throws(() => keepMarks(dir, sent(flags)), /not kept for this part/)
  writeMarkPoints(path.join(dir, MARK_POINTS), c, { scan: SCAN })
  const refused = (input, re, status = 400) => assert.throws(() => keepMarks(dir, input), (err) => re.test(err.message) && err.status === status)
  refused(sent(flags, { scan: 'b'.repeat(32) }), /another scan/, 409)
  refused(sent(flags.subarray(0, 800)), /another scan/, 409)
  refused(sent(flags, { points: MAX_MARK_POINTS + 1 }), /At most 750,000/)
  for (const points of [-1, 0, 1.5, '9', NaN, null]) refused(sent(flags, { points }), /count of points|At most/)
  for (const marks of ['', 'AAAA', `${sent(flags).marks}AAAA`, '!'.repeat(sent(flags).marks.length), 7, null, ['x']]) refused(sent(flags, { marks }), /a bit for each|and the marks/)
  for (const bad of ['x', [], 7, true]) refused(bad, /as the page sends|count of points/)
  refused(sent(new Uint8Array(c.count).fill(1)), /All of the scan/)
  const most = Uint8Array.from({ length: c.count }, (_, i) => (i % 25 ? 1 : 0))
  refused(sent(most), /95.9 % of the scan .* at most 95 %/)
  assert.equal(fs.existsSync(path.join(dir, MARKS)), false, 'nothing refused was kept')
  assert.ok(keepMarks(dir, sent(Uint8Array.from({ length: c.count }, (_, i) => (i % 10 ? 1 : 0)))), '90 % may go: a part on a large table')
  assert.equal(readMarks(dir).flags.length, c.count)
  // None marked, or cleared: no marks at all.
  assert.equal(keepMarks(dir, sent(new Uint8Array(c.count))), null)
  assert.equal(fs.existsSync(path.join(dir, MARKS)), false)
  assert.equal(keepMarks(dir, null), null)
  assert.equal(tooMuch(95, 100), null)
})

test('a scan’s print: its content, not its name; another scan of the same size is another', () => {
  const dir = folder()
  const bytes = Buffer.alloc(9_000_000, 3)
  const put = (name, b) => (fs.writeFileSync(path.join(dir, name), b), path.join(dir, name))
  const a = scanPrint([put('a.stl', bytes)])
  assert.equal(scanPrint([put('b.stl', bytes)]), a)
  for (const at of [0, 8_999_999]) {
    const changed = Buffer.from(bytes)
    changed[at] = 4
    assert.notEqual(scanPrint([put('c.stl', changed)]), a)
  }
  assert.notEqual(scanPrint([put('d.stl', bytes.subarray(1))]), a)
  assert.notEqual(scanPrint([put('e.stl', Buffer.alloc(0))]), a)
})

/** The engine's side of it: a scan of points, what is deleted by number, the numbers it answers with. */
function engineOf(c, { triangles = 2 * c.count, vertices = c.count, working = 'scan' } = {}) {
  const calls = []
  const ply = () => {
    const head = `ply\nformat binary_little_endian 1.0\nelement vertex ${c.count}\n${['x', 'y', 'z', 'nx', 'ny', 'nz'].map((p) => `property float ${p}`).join('\n')}\nend_header\n`
    const body = Buffer.alloc(24 * c.count)
    for (let i = 0; i < c.count; i++) for (let k = 0; k < 3; k++) {
      body.writeFloatLE(c.positions[3 * i + k], 24 * i + 4 * k)
      body.writeFloatLE(c.normals[3 * i + k], 24 * i + 12 + 4 * k)
    }
    return Buffer.concat([Buffer.from(head), body])
  }
  let left = triangles
  const call = async (tool, args) => {
    calls.push([tool, args])
    if (tool === 'export_cloud') fs.writeFileSync(args.path, ply())
    if (tool === 'mesh_inspect') return { json: { working, vertices, triangles } }
    if (tool === 'mesh_delete_marked') left -= 2 * args.region.vertices.length
    if (tool === 'session_state') return { json: { scan: { triangles: left } } }
    return { json: {} }
  }
  return { calls, call, tryCall: async (t, a) => call(t, a) }
}

test('a run: the points kept, the marked deleted by number, what went said', async () => {
  const c = plate()
  const dir = folder()
  const file = path.join(dir, 'scan.stl')
  fs.writeFileSync(file, 'the scan')
  const run = (prepare, e = engineOf(c), logs = []) => leaveOutMarked({ dir, files: [file], prepare, mmPer: 1, stretch: null, call: e.call, tryCall: e.tryCall, log: (m) => logs.push(m), work: markPointsApart })
  // Nothing marked: the engine is not asked for anything, and what an earlier run kept is gone.
  const plain = engineOf(c)
  fs.writeFileSync(path.join(dir, MARK_POINTS), 'of an earlier scan')
  assert.equal(await run(null, plain), null)
  assert.deepEqual(plain.calls, [])
  assert.deepEqual(fs.readdirSync(dir), ['scan.stl'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'the scan')
  // The points to mark are made when the page asks, of the run's own.
  plain.call('export_cloud', { path: path.join(dir, 'scan-points.ply') })
  noteScanPoints(dir, { frame: frameOf(null), scan: scanPrint([file]) })
  // Marked: deleted, and the copy without them in use.
  const scan = scanPrint([file])
  const view = unpackPoints(await markViewApart(dir, frameOf(null)))
  const marks = keepMarks(dir, { ...sent(Uint8Array.from(c.lump, Number)), scan: view.header.scan })
  assert.equal(marks.scan, scan)
  const e = engineOf(c)
  const logs = []
  const left = await run({ marks }, e, logs)
  const want = c.lump.flatMap((l, i) => (l ? [i] : []))
  assert.deepEqual(e.calls.find(([t]) => t === 'mesh_delete_marked')[1].region.vertices, want)
  assert.deepEqual(e.calls.map(([t]) => t).slice(-3), ['mesh_delete_marked', 'mesh_use_edited', 'session_state'])
  assert.deepEqual([left.points, left.of, left.triangles], [want.length, c.count, 2 * want.length])
  assert.match(logs.join('\n'), /marked as not the part left out/)
  assert.match(describeMarked(left).step, /^left out \d+ of the scan's [\d,]+ points \(2 %, \d+ triangles\), marked with the brush or lasso$/)
  assert.match(omittedOf({ marked: left })[0].what, /of the scan's/)
  assert.deepEqual(omittedOf({}), [])
  // Not followed where they cannot be: the part is never modelled with the putty on it.
  await assert.rejects(run({ marks }, engineOf(c, { vertices: 7 })), /could not be matched/)
  await assert.rejects(run({ marks }, engineOf(c, { working: 'edited' })), /could not be matched/)
  const deaf = { calls: [], call: async () => ({ json: {} }), tryCall: async () => null }
  await assert.rejects(run({ marks }, deaf), /could not be found/)
  assert.equal(await run(null, deaf), null, 'and without marks a run goes on without the points')
  const bin = fs.readFileSync(path.join(dir, MARKS))
  fs.writeFileSync(path.join(dir, MARKS), bin.subarray(0, 50))
  await assert.rejects(run({ marks }), /could not be found/)
  fs.writeFileSync(path.join(dir, MARKS), bin)
  // Another scan dropped in its place: the marks are dropped, said, and nothing is cut.
  fs.writeFileSync(file, 'another scan')
  const other = engineOf(c)
  assert.match((await run({ marks }, other)).dropped, /on another scan/)
  assert.ok(!other.calls.some(([t]) => t === 'mesh_delete_marked'))
})

test('kept with the job: a restart, a retry, a box set after, another model; gone with another scan', async () => {
  const dir = folder()
  const c = plate()
  const specs = []
  let drop = false
  const store = () =>
    new JobStore({
      dir,
      engine: null,
      settings: { get: () => ({}) },
      runners: {
        run: async (spec) => {
          specs.push(structuredClone(spec))
          writeMarkPoints(path.join(spec.dir, MARK_POINTS), c, { scan: SCAN })
          return { status: 'waiting', warnings: [], frame: frameOf(null), ...(drop ? { marksDropped: true } : {}) }
        },
      },
    })
  const until = async (s, id) => {
    while (['queued', 'running'].includes(s.get(id).status)) await new Promise((r) => setTimeout(r, 5))
  }
  let s = store()
  const job = s.create({ name: 'p.stl', checkAxes: true })
  fs.writeFileSync(s.inputPath(job.id, 'p.stl'), 'the scan')
  s.start(job.id)
  await until(s, job.id)
  assert.equal(specs[0].prepare, null)
  s.setPrepare(job.id, { marks: sent(Uint8Array.from(c.lump, Number)) })
  const marked = c.lump.filter(Boolean).length
  assert.deepEqual(s.summary(s.get(job.id)).prepare.marks, { marked, of: c.count }, 'the page is told the count, not the points')
  // The app started again: still there; a box set after says nothing of them, and keeps them.
  s = store()
  s.setPrepare(job.id, { box: { min: [0, 0, 0], max: [9, 9, 9] }, preview: true }, { preview: true })
  await until(s, job.id)
  assert.equal(specs[1].prepare.marks.marked, marked)
  assert.ok(boxInRun(specs[1].prepare, frameOf(null)))
  // Refused marks leave the job as it was.
  assert.throws(() => s.setPrepare(job.id, { marks: sent(new Uint8Array(c.count).fill(1)) }), /All of the scan/)
  assert.equal(s.get(job.id).prepare.marks.marked, marked)
  assert.ok(s.get(job.id).prepare.box)
  // Built again with another model: its marks with it, and no box, as before.
  const again = s.runAgain(job.id, { provider: 'none' })
  await until(s, again.id)
  assert.equal(specs[2].prepare.marks.marked, marked)
  assert.equal(specs[2].prepare.box, null)
  assert.ok(readMarks(path.join(dir, again.id)))
  // Cleared.
  s.setPrepare(job.id, { marks: null })
  assert.equal(s.get(job.id).prepare.marks, undefined)
  assert.equal(readMarks(path.join(dir, job.id)), null)
  assert.equal(prepareInRun(s.get(job.id).prepare, frameOf(null)).marks, null)
  // Another scan in its place: a run says so, and the marks go.
  drop = true
  s.start(again.id)
  await until(s, again.id)
  assert.equal(s.get(again.id).prepare.marks, undefined)
  assert.equal(readMarks(path.join(dir, again.id)), null)
})

test('the marks given a worker’s copy of the points label the same as here', async () => {
  const c = plate()
  const dir = folder()
  writeMarkPoints(path.join(dir, MARK_POINTS), c, { scan: SCAN })
  keepMarks(dir, sent(Uint8Array.from(c.lump, Number)))
  const kept = readMarks(dir)
  // A hair off every point: by the nearest, not by number.
  const places = Float64Array.from(c.positions, (v, i) => v + 0.05 * ((i % 5) - 2))
  assert.deepEqual(labelsOf(kept, places, { step: 1, total: c.count }), Uint8Array.from(c.lump, Number))
})

test('a stroke called off leaves the marks as they were, and nothing to undo (W64)', () => {
  const m = new Marks(5)
  m.begin()
  m.set(1, 1)
  m.commit()
  m.begin()
  m.set(1, 0)
  m.set(3, 1)
  assert.equal(m.drop(), true)
  assert.deepEqual([...m.flags], [0, 1, 0, 0, 0])
  assert.deepEqual([m.count, m.strokes.length, m.undone.length], [1, 1, 0])
  assert.equal(m.drop(), false)
})
