// SPDX-License-Identifier: AGPL-3.0-only
// A scan cleaned before a CAD run models it (CLEANUP.md decision 5,
// cloud/beforerun.js): only what is not the part taken away, a cloud kept a
// cloud and a mesh its own triangles, and the copies the run made of the scans
// told from the scans as given.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LABEL, blockScene, rawCloud, writeCloudPly } from '../bench/rawclouds.js'
import { box, cyl, diff } from '../bench/shapes.js'
import { BASE_REACH, ISOLATE_RATE, RUN_PRESET, cleanForRun, describeCleaned } from '../src/cloud/beforerun.js'
import { scanTriangles } from '../src/scanfile.js'
import { madeByRun } from '../src/pipeline.js'
import { DEFAULTS } from '../src/settings.js'
import { JobStore } from '../src/jobs.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan2cad-beforerun-'))
const plate = diff(box([0, 0, 0], [60, 40, 8]), cyl('z', [20, 20, 0], 4, -1, 9))

/** A binary PLY cloud's points: [x, y, z] each. */
function plyPoints(file) {
  const buf = fs.readFileSync(file)
  const end = buf.indexOf('end_header\n') + 'end_header\n'.length
  const head = buf.subarray(0, end).toString('latin1')
  const n = Number(/element vertex (\d+)/.exec(head)[1])
  const sizes = { float: 4, uchar: 1 }
  const stride = [...head.matchAll(/property (\w+) \w+/g)].reduce((s, m) => s + sizes[m[1]], 0)
  const out = []
  for (let i = 0; i < n; i++) out.push([0, 1, 2].map((a) => buf.readFloatLE(end + i * stride + 4 * a)))
  return out
}

test('a cloud on its table, with a clamp, specks and a doubled layer: the table, the specks and the layer taken, the part kept', () => {
  const messy = rawCloud(plate, { spacing: 0.5, seed: 5, table: 'table', clamp: true, specks: 10, doubled: { share: 0.06, offset: 0.3 } })
  const file = path.join(tmp, 'plate.ply')
  writeCloudPly(file, messy)
  const out = path.join(tmp, 's2c-cleaned-plate.ply')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work'), out })
  assert.equal(r.used, true)
  assert.equal(r.points, messy.count)
  assert.ok(r.kept < r.points)
  assert.ok(!fs.existsSync(path.join(tmp, 'work')), 'the folder it was cleaned in is gone')
  const ops = r.steps.map((s) => s.op)
  assert.ok(ops.includes('base'))
  // Only the base, the specks and doubled layers: dots are the run's own step, and strays by distance took the part's
  // edges.
  assert.deepEqual(ops.filter((o) => !['base', 'isolate', 'overlap'].includes(o)), [])
  const pts = plyPoints(out)
  assert.equal(pts.length, r.kept)
  // Each point kept told by its label: nothing moves a point, so it is where it was read, to the bit.
  const labelAt = new Map()
  const P = Float32Array.from(messy.positions)
  for (let i = 0; i < messy.count; i++) labelAt.set(`${P[3 * i]},${P[3 * i + 1]},${P[3 * i + 2]}`, messy.labels[i])
  const kept = {}
  for (const p of pts) {
    const l = labelAt.get(p.join(','))
    kept[l] = (kept[l] ?? 0) + 1
  }
  const of = {}
  for (let i = 0; i < messy.count; i++) of[messy.labels[i]] = (of[messy.labels[i]] ?? 0) + 1
  // The part whole; the table, the specks and the doubled layer all but gone. The clamp, which touches the part, stays
  // with it, as in Clean a scan's one click.
  assert.ok(kept[LABEL.part] > 0.995 * of[LABEL.part], `${kept[LABEL.part]} of the part's ${of[LABEL.part]}`)
  assert.ok((kept[LABEL.table] ?? 0) < 0.01 * of[LABEL.table], `${kept[LABEL.table]} of the table's ${of[LABEL.table]}`)
  assert.equal(kept[LABEL.speck] ?? 0, 0)
  assert.ok((kept[LABEL.doubled] ?? 0) < 0.1 * of[LABEL.doubled], `${kept[LABEL.doubled]} of the layer's ${of[LABEL.doubled]}`)
  assert.ok(r.steps.find((s) => s.op === 'base').plane, 'the base it took')
  const told = describeCleaned(r)
  assert.match(told.step, /^cleaned the scan first/)
  assert.match(told.step, /the base \(/)
})

test('a cloud among marker blocks: the blocks and the two on their mat taken, the part kept whole', () => {
  const sc = blockScene(cyl('z', [0, 0, 0], 20, 0, 30), { spacing: 0.5, seed: 3 })
  const file = path.join(tmp, 'among blocks.ply')
  writeCloudPly(file, sc)
  const out = path.join(tmp, 's2c-cleaned-among blocks.ply')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work6'), out })
  assert.equal(r.used, true, r.why)
  assert.ok(r.found.some((w) => /^\d+ marker blocks round the part$/.test(w)), JSON.stringify(r.found))
  const labelAt = new Map()
  const P = Float32Array.from(sc.positions)
  for (let i = 0; i < sc.count; i++) labelAt.set(`${P[3 * i]},${P[3 * i + 1]},${P[3 * i + 2]}`, sc.labels[i])
  const kept = {}
  for (const p of plyPoints(out)) {
    const l = labelAt.get(p.join(','))
    kept[l] = (kept[l] ?? 0) + 1
  }
  assert.equal(kept[LABEL.part], sc.labels.filter((l) => l === LABEL.part).length)
  assert.equal(kept[LABEL.block] ?? 0, 0)
  assert.match(describeCleaned(r).step, /marker blocks and loose pieces \(/)
})

test('a part standing off its table on something unseen: the base trusted where the marker blocks stand on it', () => {
  // fc8168ec: the cup 14.3 mm over the turntable, the blocks on it. Here the part raised 14 mm over the table.
  const sc = blockScene(cyl('z', [0, 0, 0], 25, 0, 30), { spacing: 0.5, seed: 3, chain: 0, ring: 75 })
  const P = []
  for (let i = 0; i < sc.count; i++) P.push(sc.positions[3 * i], sc.positions[3 * i + 1], sc.positions[3 * i + 2] + (sc.labels[i] === LABEL.part ? 14 : 0))
  const L = [...sc.labels.subarray(0, sc.count)]
  for (let x = -130; x < 130; x += 0.8) for (let y = -130; y < 130; y += 0.8) {
    P.push(x, y, -0.05)
    L.push(LABEL.table)
  }
  const file = path.join(tmp, 'standing off.ply')
  writeCloudPly(file, { positions: Float32Array.from(P), count: L.length })
  const log = []
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work-off'), out: path.join(tmp, 's2c-cleaned-standing off.ply') }, (l) => log.push(l))
  assert.equal(r.used, true, r.why)
  assert.ok(r.found.some((w) => /^4 marker blocks round the part$/.test(w)), JSON.stringify(r.found))
  assert.ok(log.some((l) => /stands 14\.\d mm off the base, but the marker blocks stand on it/.test(l)), log.join(' | '))
  assert.equal(r.kept, L.filter((l) => l === LABEL.part).length)
})

/** Sheets, n × n squares of h mm (0.3 unless said), at [x, y, z] each, as a binary STL: the triangles of each. joined: every sheet's
 *  rim tied to the first's corner by triangles of its own, as a finished mesh's far corners are. */
function sheets(file, list, { joined = false } = {}) {
  const v = []
  const t = []
  const each = []
  for (const [n, [x, y, z], h = 0.3] of list) {
    const o = v.length
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push([x + i * h, y + j * h, z + 0.01 * Math.sin(i * 1.7 + j * 2.3)])
    const q = (i, j) => o + j * (n + 1) + i
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) t.push([q(i, j), q(i + 1, j), q(i + 1, j + 1)], [q(i, j), q(i + 1, j + 1), q(i, j + 1)])
    if (joined && o) for (let i = 0; i < n; i++) t.push([q(i, 0), q(i + 1, 0), 0], [q(i, n), q(i + 1, n), 0], [q(0, i), q(0, i + 1), 0], [q(n, i), q(n, i + 1), 0])
    each.push(t.length - each.reduce((a, b) => a + b, 0))
  }
  const buf = Buffer.alloc(84 + t.length * 50)
  buf.writeUInt32LE(t.length, 80)
  t.forEach((tri, k) => tri.forEach((q, c) => v[q].forEach((x, a) => buf.writeFloatLE(x, 84 + k * 50 + 12 + c * 12 + a * 4))))
  fs.writeFileSync(file, buf)
  return each
}

test('a mesh keeps its own triangles, less the table under it', () => {
  // A 60 × 60 mm table, and on it, 3 mm up, a 9 × 9 mm part.
  const file = path.join(tmp, 'sheet.stl')
  const [, main] = sheets(file, [[100, [0, 0, 0], 0.6], [30, [25, 25, 3]]])
  const out = path.join(tmp, 's2c-cleaned-sheet.stl')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work2'), out, mesh: true })
  assert.equal(r.used, true, r.why)
  assert.ok(r.steps.some((s) => s.op === 'base' && s.removed > 0), JSON.stringify(r.steps))
  const read = scanTriangles(out)
  const n = read.triangles.length / 3
  assert.equal(n, r.triangles.kept)
  // The table gone, the part whole: its own triangles, at their own corners.
  assert.equal(n, main)
  let low = 0
  for (let i = 2; i < read.positions.length; i += 3) if (read.positions[i] < 2) low++
  assert.equal(low, 0)
  assert.ok(describeCleaned(r).note.includes('own triangles'))
  // A piece of a part in pieces is named in the report's line.
  assert.match(describeCleaned(r, 'underside.ply').step, /^cleaned underside\.ply first/)
})

test('a mesh’s loose piece is left: the run’s own steps judge it by its triangles', () => {
  // A 30 × 30 mm sheet, and a 3 × 3 mm one 10 mm off its edge.
  const file = path.join(tmp, 'beside.stl')
  sheets(file, [[100, [0, 0, 0]], [10, [40, 0, 0]]])
  const out = path.join(tmp, 's2c-cleaned-beside.stl')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work5'), out, mesh: true })
  assert.equal(r.used, false)
  assert.equal(r.why, 'nothing to take away')
  assert.ok(!fs.existsSync(out))
})

test('a mesh’s flat bits apart by their points: a mat’s pieces where they are shells of their own, the part where triangles join them', () => {
  const list = [[100, [0, 0, 10]], [12, [40, 0, 0]], [12, [40, 10, 0]], [12, [40, 20, 0]]]
  const file = path.join(tmp, 'mat.stl')
  const out = path.join(tmp, 's2c-cleaned-mat.stl')
  const [main] = sheets(file, list)
  const apart = cleanForRun({ file, workDir: path.join(tmp, 'work6'), out, mesh: true })
  assert.equal(apart.used, true, apart.why)
  assert.equal(apart.triangles.kept, main)
  fs.rmSync(out)
  sheets(file, list, { joined: true })
  const log = []
  const joined = cleanForRun({ file, workDir: path.join(tmp, 'work7'), out, mesh: true }, (l) => log.push(l))
  assert.equal(joined.used, false, JSON.stringify(joined.steps))
  assert.ok(log.some((l) => /joined to it by the mesh’s own triangles/.test(l)), log.join(' | '))
  assert.ok(!fs.existsSync(out))
})

test('a plate alone: nothing to take away, the scan goes on as it is, and no copy is left', () => {
  const c = rawCloud(plate, { spacing: 0.8, seed: 9, table: null, noise: 0 })
  const file = path.join(tmp, 'clean.ply')
  writeCloudPly(file, c)
  const out = path.join(tmp, 's2c-cleaned-clean.ply')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work3'), out })
  assert.equal(r.used, false)
  assert.equal(r.why, 'nothing to take away')
  assert.equal(r.kept, r.points)
  assert.ok(!fs.existsSync(out))
})

test('a flat part read as a table under a small one: not trusted, the scan goes on as it is', () => {
  // The sheet with a smaller one 20 mm above it: the check takes the sheet for the base the other stood on.
  const file = path.join(tmp, 'above.stl')
  sheets(file, [[100, [0, 0, 0]], [20, [10, 10, 20]]])
  const out = path.join(tmp, 's2c-cleaned-above.stl')
  const r = cleanForRun({ file, workDir: path.join(tmp, 'work4'), out, mesh: true })
  assert.equal(r.used, false)
  assert.match(r.why, /^what it took for a base is (19\.\d|20\.0) mm from the rest/)
  assert.ok(19 > BASE_REACH)
  assert.ok(!fs.existsSync(out))
})

test('the preset it plays takes only what is not the part', () => {
  assert.ok(ISOLATE_RATE <= 1)
  assert.equal(RUN_PRESET.markers, false)
  assert.equal(RUN_PRESET.strays, 'off')
  assert.equal(RUN_PRESET.smooth, 0)
  assert.equal(RUN_PRESET.simplify, 0)
  assert.equal(RUN_PRESET.mesh, false)
})

test('off unless chosen, and the copies a run made are not taken for scans', () => {
  assert.equal(DEFAULTS.cleaning.beforeRuns, false)
  assert.equal(madeByRun('s2c-cleaned-plate.ply'), true)
  assert.equal(madeByRun('s2c-calibrated-plate.stl'), true)
  assert.equal(madeByRun('plate.ply'), false)
})

test('a scan taken whole from a scanner is cleaned first, a cleanup never; told to the run', () => {
  const dir = path.join(tmp, 'jobs')
  const store = new JobStore({ dir, engine: null, settings: { get: () => ({}) }, runners: { run: async () => ({}), edit: async () => ({}) } })
  assert.equal(store.create({ name: 'a', purpose: 'cad', cleanFirst: true }).cleanFirst, true)
  assert.equal(store.create({ name: 'b', purpose: 'clean', cleanFirst: true }).cleanFirst, undefined)
  assert.equal(store.create({ name: 'c', purpose: 'cad' }).cleanFirst, undefined)
})

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
